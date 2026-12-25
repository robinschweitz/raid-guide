// A unit's definition (entry, display, whether the raid fights it) from its kind through the world's
// boss module, so a unit carries no copy of it and the world stays plain data. Players have none.

import type { UnitDef } from "./boss.ts";
import type { Unit, World } from "./types.ts";
import { bossOf } from "./bosses/index.ts";

/** The definition of a creature of the world's boss; undefined for a player, a player's pet (S8a2: pet.ts) or outside a boss fight. */
export function unitDef(world: World, unit: Unit): UnitDef | undefined {
  // A shaman's totem (totems.ts) is no module's unit either: the raid does not fight it.
  if (unit.kind === "player" || unit.kind === "pet" || unit.kind === "totem" || !world.boss) return undefined;
  const module = bossOf(world.boss);
  const def = module.units[unit.kind];
  if (!def) throw new Error(`boss module "${module.id}" has no unit kind "${unit.kind}"`);
  return def;
}

/**
 * A creature the raid fights (it keeps a threat list; the spell runner's casters and the bots hit it). `ai.nonAttackable`: it carries
 * UNIT_FLAG_NON_ATTACKABLE (0x2) for now, set and taken by its module.
 */
export const isAttackable = (world: World, unit: Unit): boolean => unit.ai.nonAttackable !== true && (unitDef(world, unit)?.attackable ?? false);
