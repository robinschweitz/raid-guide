// Friendly targets (stage S3a1): the raid of a run is every player unit of the world (scenario.ts builds one raid from the playbook; no
// second group) and their pets (S8a2 Task 5: a pet's raid and party are its owner's, GetCharmerOrOwnerOrSelf). IsInRaidWith is that; IsInPartyWith is the same raid subgroup (Unit.group, scenario.ts). IsValidAssistTarget
// (Object.cpp, WorldObject::_IsValidAssistTarget) for the raid's players: a player of the raid, not hostile; the dead are the caller's
// check (CheckTarget SI l.1806–1807). The friendly maximum range: GetSpellMaxRangeForTarget (O l.3974–3986).

import type { Unit, World } from "../types.ts";
import type { SpellInfo } from "./data.ts";
import { bossOf } from "../bosses/index.ts";
import { inWorld } from "../world.ts";
import { pointDistSq } from "./area.ts";
import { isAttackable } from "../units.ts";
import { registeredOwner } from "../petOwners.ts";
import { samePhase } from "../phase.ts";

const f = Math.fround;

/**
 * A unit of the raid's side: a player, or a player's pet (S8a2 Task 5; pet.ts summonPet makes only a player's). Unit::IsInRaidWith
 * (U l.14758–14778) compares GetCharmerOrOwnerOrSelf, so a pet is in raid with its owner's raid.
 */
/** So does a creature with TREAT_AS_RAID_UNIT for a player (l.14773–14775: Valithria Dreamwalker, Unit.raidUnit). */
const raidSide = (u: Unit): boolean => u.kind === "player" || (u.kind === "pet" && u.owner !== undefined) || u.raidUnit === true;
/**
 * A shaman's totem as the caster of an ally check (totems.ts, 17 Dec 2026): its owner. IsInRaidWith and IsInPartyWith compare
 * GetCharmerOrOwnerOrSelf (U l.14735–14778), the totem's owner, and the totem has its owner's faction (Minion::InitStats, TemporarySummon.cpp
 * l.371–376), so its reactions are the owner's. [I] A totem is never the target of the raid's ally checks: Totem::IsImmunedToSpellEffect
 * (Totem.cpp l.182–217) makes it immune to every positive spell not at TARGET_UNIT_CASTER, and its being picked by an ally area or chain
 * (then immune) is not built.
 */
const casterSide = (u: Unit): Unit => (u.kind === "totem" ? registeredOwner(u) : u);
/** Unit::IsInRaidWith: both of the world's one raid, its players and their pets (a unit with itself too); `a` a totem: its owner's. */
export const isInRaidWith = (a: Unit, b: Unit): boolean => raidSide(casterSide(a)) && raidSide(b);

/** Player::GetGroup: a player is in the world's raid when the world holds another player (scenario.ts builds one raid); a pet has no group. */
export const inGroup = (world: World, unit: Unit): boolean => unit.kind === "player" && inWorld(world).some((u) => u !== unit && u.kind === "player");

/**
 * Unit::IsInPartyWith (U l.14735–14747): the same raid subgroup (Group::SameSubGroup); a unit with itself. A pet stands for its owner
 * (GetCharmerOrOwnerOrSelf, l.14740–14743: a pet with its owner is in party; else the owners' groups decide), 13 Dec 2026 (the bot hunter's
 * wolf in a party aura's reach). Units without a group: an error.
 */
export function isInPartyWith(a: Unit, b: Unit, world: World): boolean {
  a = casterSide(a);
  if (a === b) return true;
  if (!isInRaidWith(a, b)) return false;
  // Valithria is in the raid, and in nobody's group (U l.14749–14753 wants TREAT_AS_RAID_UNIT for the party too, but her spells' area lists ask the group).
  if (a.raidUnit || b.raidUnit) return false;
  const ownerOf = (u: Unit): Unit => {
    if (u.kind !== "pet" || u.owner === undefined) return u;
    const owner = world.units[u.owner];
    if (!owner) throw new Error(`${u.name}: its owner ${u.owner} is not in the world`);
    return owner;
  };
  const u1 = ownerOf(a), u2 = ownerOf(b);
  if (u1 === u2) return true;
  if (u1.group === undefined || u2.group === undefined) throw new Error(`${u1.name} or ${u2.name} has no raid subgroup (Unit.group, scenario.ts)`);
  return u1.group === u2.group;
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
  caster = casterSide(caster);
  if (!samePhase(caster, target)) return false;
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

/**
 * Unit::_IsValidAttackTarget's reaction part for the runner (U l.10554–10684), from `by`'s side (a player or a player's pet):
 * - `by` uncharmed: a unit the raid fights (units.ts isAttackable) when it is a creature; a player only when a charm made him hostile (a
 *   charmed player has his charmer's faction and no affecting player: SetCharmedBy U l.14377–14378, GetAffectingPlayer O l.7541–7550, so
 *   GetReactionTo U l.6894–7012 falls to the factions: Lady Deathwhisper's faction template 21, hostile to the players both ways); a
 *   raid pet never (its affecting player is its owner, in the raid, l.6926–6937).
 * - `by` charmed: every raid player not under the same charmer (two under one charmer are friends, GetCharmerOrOwnerOrSelf l.6901) and
 *   every raid pet, his own too (the pet's GetCharmerOrOwnerOrSelf is its owner, his is the charmer, l.6901; the factions decide, faction
 *   template 21 against the players' templates); no creature: every creature of a charming module has its charmer's faction template
 *   (acore_world creature_template, read 7 Dec 2026: Lady Deathwhisper 36855 and her adds 37890, 37949, 38009, 38010, 38135, 38136 all
 *   21; the Vengeful Shade 38222 is 974 and is never attackable here), and a template is friendly to its own faction
 *   (FactionTemplateEntry::IsFriendlyTo, DBCStructure.h l.987–991).
 * - `by` a creature of the fight (20 Dec 2026: the actor of a hit on a vanished rogue, procs.ts stealthKept) at a raid player or raid pet: the
 *   factions again, hostile both ways, but friendly to a player under a charm, who has her faction (the same template 21; the Vengeful
 *   Shade's 974 at a charmed player is taken the same [I]). At another creature: not built (an error). A dead target is the callers' ("can't attack dead" unless
 * the spell IsAllowingDeadTarget, U l.10580–10582: checkCast's ALLOW_DEAD_TARGET, the areas' alive filter). Charmed runners Task 5.
 */
export function isEnemyOf(world: World, by: Unit, target: Unit): boolean {
  // A shaman's totem (totems.ts, 17 Dec 2026): Minion::InitStats gives it its owner's faction (TemporarySummon.cpp l.371–376) and its
  // affecting player is the owner (GetAffectingPlayer O l.7541–7550: GetCharmerOrOwnerPlayerOrPlayerItself), so its reactions are the
  // owner's; neither is an enemy of the other.
  if (by.kind === "totem") {
    const owner = by.owner === undefined ? undefined : world.units[by.owner];
    if (!owner) throw new Error(`isEnemyOf(${by.name}): a totem without its owner in the world`);
    return target !== owner && isEnemyOf(world, owner, target);
  }
  if (!samePhase(by, target)) return false;
  if (by.kind !== "player" && by.kind !== "pet" && raidSide(target)) return charmerOf(world, target) === null;
  if (by.kind !== "player" && by.kind !== "pet") throw new Error(`isEnemyOf(${by.name}): the reaction of a ${by.kind} caster is not built`);
  if (target === by) return false;
  const byCharmer = charmerOf(world, by);
  if (byCharmer !== null) return target.kind === "player" ? charmerOf(world, target) !== byCharmer : raidSide(target);
  if (target.kind === "player") return charmerOf(world, target) !== null;
  if (raidSide(target)) return false;
  return isAttackable(world, target);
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
 * S7a2 Task 2): not `obj`; a player or a player's pet (l.1552–1561; S8a2 Task 5) in its group (Group::IsMember, l.1568–1569: the whole raid, isInRaidWith
 * [Fable, 6 Dec 2026, correction 2]); alive, not hostile (IsHostileTo: among the raid's players the charm's reaction, as isValidAssistTarget
 * reads it), within IsWithinDistInMap(u, range) (O l.1386–1389 with its defaults: 3D, both object sizes, the combat reaches, strictly below,
 * l.1261–1293); missing at least `hp` and at least the best so far (`>=`, l.1572–1576), so among equals the last in raid order (unit id)
 * wins [I]: the grid's visiting order is not modelled.
 */
export function mostHpMissingInRaid(world: World, obj: Unit, range: number, hp: number): Unit | null {
  let best: Unit | null = null, bestMissing = hp;
  const from = { x: obj.pos.x, y: obj.pos.y, ...(obj.z !== undefined ? { z: obj.z } : {}) };
  for (const u of inWorld(world)) {
    if (u === obj || !isInRaidWith(obj, u)) continue;
    if (!u.alive || !isValidAssistTarget(world, obj, u)) continue;
    const max = f(f(f(range) + f(obj.combatReach)) + f(u.combatReach));
    if (!(pointDistSq(from, u.pos, u.z, `${obj.name} and ${u.name}`) < f(max * max))) continue;
    const missing = u.maxHp - u.hp;
    if (missing >= bestMissing) { best = u; bestMissing = missing; }
  }
  return best;
}
