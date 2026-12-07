// Melee reach and the distances it reads, after AzerothCore's floats: Unit::IsWithinMeleeRange and what it measures. A module of
// its own, with no engine imports, so combat.ts (the victim switch) reads the same reach as the runner's melee (melee.ts, cast.ts)
// without an import cycle.

import type { Unit } from "../types.ts";

const f = Math.fround;

/** Unit::isMoving: a point move, or a chase under way. */
export const isMoving = (unit: Unit): boolean => unit.move.kind === "point" || (unit.move.kind === "chase" && unit.move.moving) || (unit.move.kind === "follow" && unit.move.to !== undefined);

/** The squared distance as AzerothCore's floats hold it (Position::GetExactDistSq); the plane without heights. */
export function distSq(a: Unit, b: Unit): number {
  const dx = f(f(a.pos.x) - f(b.pos.x)), dy = f(f(a.pos.y) - f(b.pos.y));
  const dz = a.z === undefined || b.z === undefined ? 0 : f(f(a.z) - f(b.z));
  return f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz));
}

/** LEEWAY_BONUS_RANGE (ObjectDefines.h l.51). */
const LEEWAY = f(2.66);

/**
 * WorldObject::GetLeewayBonusRange (O l.1777–1789, GetLeewayBonusRangeForTargets l.1765–1775): 2.66 yd when a player is
 * one of the two and both move (not walking: the engine has no walking).
 */
export const leewayOf = (unit: Unit, target: Unit): number =>
  (unit.kind === "player" || target.kind === "player") && isMoving(unit) && isMoving(target) ? LEEWAY : 0;

/** Unit::GetMeleeRange (U l.807–811), a float: both combat reaches + 4/3, at least NOMINAL_MELEE_RANGE 5. */
export const meleeRangeF = (a: Unit, b: Unit): number => Math.max(f(f(f(a.combatReach) + f(b.combatReach)) + f(4 / 3)), 5);

/** Unit::IsWithinMeleeRange (U l.789–805): the 3D distance² below (dist + GetMeleeRange + the leeway)². */
export function withinMeleeRange(unit: Unit, target: Unit, dist = 0): boolean {
  const max = f(f(f(dist) + meleeRangeF(unit, target)) + leewayOf(unit, target));
  return distSq(unit, target) < f(max * max);
}
