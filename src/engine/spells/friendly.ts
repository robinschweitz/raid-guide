// Friendly targets (stage S3a1): the raid of a run is every player unit of the world (scenario.ts builds one raid from the playbook; no
// pets, no second group). IsInRaidWith is that; IsInPartyWith is the same raid subgroup (Unit.group, scenario.ts). IsValidAssistTarget
// (Object.cpp, WorldObject::_IsValidAssistTarget) for the raid's players: a player of the raid, not hostile; the dead are the caller's
// check (CheckTarget SI l.1806–1807). The friendly maximum range: GetSpellMaxRangeForTarget (O l.3974–3986).

import type { Unit, World } from "../types.ts";
import type { SpellInfo } from "./data.ts";
import { bossOf } from "../bosses/index.ts";
import { inWorld } from "../world.ts";
import { pointDistSq } from "./area.ts";

const f = Math.fround;

/** Unit::IsInRaidWith: both players of the world's one raid (a unit with itself too). */
export const isInRaidWith = (a: Unit, b: Unit): boolean => a.kind === "player" && b.kind === "player";

/** Player::GetGroup: a player is in the world's raid when the world holds another player (scenario.ts builds one raid). */
export const inGroup = (world: World, unit: Unit): boolean => unit.kind === "player" && inWorld(world).some((u) => u !== unit && isInRaidWith(unit, u));

/** Unit::IsInPartyWith: the same raid subgroup (Group::SameSubGroup); a unit with itself. Units without a group: an error. */
export function isInPartyWith(a: Unit, b: Unit): boolean {
  if (a === b) return true;
  if (!isInRaidWith(a, b)) return false;
  if (a.group === undefined || b.group === undefined) throw new Error(`${a.name} or ${b.name} has no raid subgroup (Unit.group, scenario.ts)`);
  return a.group === b.group;
}

/**
 * WorldObject::IsValidAssistTarget for the runner: a raid player. No PvP and no duels here. A charm (charmerOf below) on either side
 * (S3c1, reached by Wild Growth in heroic Deathwhisper): Unit::_IsValidAssistTarget (U l.10692–10745) refuses a target when both
 * reactions are below neutral (l.10742–10745; the caster is a player, not a TREAT_AS_RAID_UNIT creature). GetReactionTo (U l.6894–7012)
 * is friendly between units of the same GetCharmerOrOwnerOrSelf (l.6901: a player and its charmer, two under the same charmer); else a
 * charmed player has the charmer's faction (SetCharmedBy l.14378) and no affecting player (GetAffectingPlayer l.7541–7550: its charmer
 * is a creature), so the reaction is the factions' (GetFactionReactionTo l.7014–7056): Lady Deathwhisper's faction template 21 (Scourge,
 * acore_world 30 Nov 2026) is hostile to the raid's players both ways. So a charmed player assists only its charmer and those it charms.
 */
export function isValidAssistTarget(world: World, caster: Unit, target: Unit): boolean {
  const a = charmerOf(world, caster), b = charmerOf(world, target);
  // A charmed unit with itself: the same unit (l.10697).
  if (a !== null || b !== null) return (a ?? caster.id) === (b ?? target.id);
  return isInRaidWith(caster, target);
}

/**
 * Unit::GetCharmerOrOwnerOrSelf of a raid player under a boss module's charm (BossModule.charms: Deathwhisper's Dominate Mind): the charm
 * aura's source, else null (not charmed). IsInRaidWith (U l.14758–14778) and IsInPartyWith (l.14735–14756) compare these units: a player
 * and a creature are in raid only when the creature has CREATURE_TYPE_FLAG_TREAT_AS_RAID_UNIT 0x04000000 (l.14773–14775), which no module's
 * charmer has (Lady Deathwhisper 36855, 38106, 38296, 38297: type_flags 76, read from acore_world 30 Nov 2026). So a charmed player is
 * in raid with no other raid player, and two under the same charmer are (u1 == u2, l.14765). A charm without a source is an error.
 */
export function charmerOf(world: World, unit: Unit): number | null {
  if (!world.boss || unit.kind !== "player") return null;
  const charms = bossOf(world.boss).charms;
  const charm = unit.auras.find((a) => charms.includes(a.spell));
  if (!charm) return null;
  if (charm.source === undefined) throw new Error(`${unit.name}: the charm ${charm.spell} has no source (its charmer, GetCharmerOrOwnerOrSelf)`);
  return charm.source;
}

/** GetSpellMaxRangeForTarget (O l.3974–3986): the friendly maximum at a friendly target (not hostile: a raid player), else the hostile one. */
export const maxRangeFor = (caster: Unit, target: Unit, spell: SpellInfo): number =>
  isInRaidWith(caster, target) && caster !== target ? spell.cast.rangeFriendly : spell.cast.range;

/**
 * GetSpellMinRangeForTarget (O l.3988–3997; S8a1 Task 5): SpellRange.dbc's hostile minimum, or the friendly one at a target that is not hostile
 * (a raid player, as maxRangeFor reads it) when the two differ; absent: 0.
 */
export const minRangeFor = (caster: Unit, target: Unit, spell: SpellInfo): number =>
  (isInRaidWith(caster, target) && caster !== target ? spell.cast.minRangeFriendly : spell.cast.minRange) ?? 0;

/**
 * Acore::MostHPMissingGroupInRange (GN l.1538–1586) with UnitLastSearcher, for HandleRaidProcFromChargeWithValueAuraProc's jump (SAE l.7073–7076;
 * S7a2 Task 2): not `obj`; a player (a player's pet: none in a run) in its group (Group::IsMember, l.1568–1569: the whole raid, isInRaidWith
 * [Fable, 6 Dec 2026, correction 2]); alive, not hostile (IsHostileTo: among the raid's players the charm's reaction, as isValidAssistTarget
 * reads it), within IsWithinDistInMap(u, range) (O l.1386–1389 with its defaults: 3D, both object sizes, the combat reaches, strictly below,
 * l.1261–1293); missing at least `hp` and at least the best so far (`>=`, l.1572–1576), so among equals the last in raid order (unit id)
 * wins [I]: the grid's visiting order is not modelled.
 */
export function mostHpMissingInRaid(world: World, obj: Unit, range: number, hp: number): Unit | null {
  let best: Unit | null = null, bestMissing = hp;
  const from = { x: obj.pos.x, y: obj.pos.y, ...(obj.z !== undefined ? { z: obj.z } : {}) };
  for (const u of inWorld(world)) {
    if (u === obj || u.kind !== "player" || !isInRaidWith(obj, u)) continue;
    if (!u.alive || !isValidAssistTarget(world, obj, u)) continue;
    const max = f(f(f(range) + f(obj.combatReach)) + f(u.combatReach));
    if (!(pointDistSq(from, u.pos, u.z, `${obj.name} and ${u.name}`) < f(max * max))) continue;
    const missing = u.maxHp - u.hp;
    if (missing >= bestMissing) { best = u; bestMissing = missing; }
  }
  return best;
}
