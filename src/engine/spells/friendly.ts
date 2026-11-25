// Friendly targets (stage S3a1): the raid of a run is every player unit of the world (scenario.ts builds one raid from the playbook; no
// pets, no second group). IsInRaidWith is that; IsInPartyWith is the same raid subgroup (Unit.group, scenario.ts). IsValidAssistTarget
// (Object.cpp, WorldObject::_IsValidAssistTarget) for the raid's players: a player of the raid, not hostile; the dead are the caller's
// check (CheckTarget SI l.1806–1807). The friendly maximum range: GetSpellMaxRangeForTarget (O l.3974–3986).

import type { Unit, World } from "../types.ts";
import type { SpellInfo } from "./data.ts";
import { bossOf } from "../bosses/index.ts";
import { inWorld } from "../world.ts";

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
 * WorldObject::IsValidAssistTarget for the runner: a raid player. No PvP and no duels here; a player under one of the boss module's
 * charms (BossModule.charms: Deathwhisper's Dominate Mind) fights for the boss and is hostile, which is not built: an error.
 */
export function isValidAssistTarget(world: World, caster: Unit, target: Unit): boolean {
  if (world.boss && target.kind === "player" && bossOf(world.boss).charms.some((spell) => target.auras.some((a) => a.spell === spell)))
    throw new Error(`${target.name} is charmed: assisting a charmed player (IsValidAssistTarget) is not built`);
  return isInRaidWith(caster, target);
}

/** GetSpellMaxRangeForTarget (O l.3974–3986): the friendly maximum at a friendly target (not hostile: a raid player), else the hostile one. */
export const maxRangeFor = (caster: Unit, target: Unit, spell: SpellInfo): number =>
  isInRaidWith(caster, target) && caster !== target ? spell.cast.rangeFriendly : spell.cast.range;
