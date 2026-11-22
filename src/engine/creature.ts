// What every scripted creature does the same way (AzerothCore's CreatureAI and Unit): its victim from
// its threat list, a cast with a cast time and its go, and melee (chase, swing on its timer). Boss
// scripts (src/engine/bosses/<id>/script.ts) build their fights on these.

import type { Unit, World } from "./types.ts";
import { emit } from "./world.ts";
import { meleeRange, victim } from "./combat.ts";
import { dist } from "./geometry.ts";
import { chase } from "./movement.ts";

/** A cast with a cast time (SMSG_SPELL_START): the unit casts until `ms` have passed. */
export function startCast(world: World, unit: Unit, spell: number, ms: number, target: number | null): void {
  unit.cast = { spell, until: world.time + ms, target, started: world.time };
  emit(world, { e: "cast", unit: unit.id, spell, target, ms });
}

/** A cast whose time has come goes off (SMSG_SPELL_GO): it ends and is returned for its effect; else null. */
export function endCast(world: World, unit: Unit): { spell: number; target: number | null } | null {
  const cast = unit.cast;
  if (!cast || cast.until > world.time) return null;
  unit.cast = null;
  emit(world, { e: "spell", unit: unit.id, spell: cast.spell, target: cast.target });
  return { spell: cast.spell, target: cast.target };
}

/** UpdateVictim (CreatureAI.cpp l.350–380): the top of its threat list, none while passive; a change is a target event. */
export function updateVictim(world: World, unit: Unit, passive: boolean): number | null {
  const id = passive ? null : victim(world, unit);
  if (unit.target !== id) { unit.target = id; emit(world, { e: "target", unit: unit.id, target: id }); }
  return id;
}

/** Melee: it chases the target and swings when the swing is due and the target in reach (true), then waits `interval` ms. */
export function melee(world: World, unit: Unit, target: Unit, interval: number): boolean {
  chase(unit, target);
  if (world.time < unit.swingAt || dist(unit.pos, target.pos) > meleeRange(unit, target)) return false;
  unit.swingAt = world.time + interval;
  return true;
}
