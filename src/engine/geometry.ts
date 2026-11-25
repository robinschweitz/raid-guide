// Plane geometry for the engine. Heights are optional (Unit.z): ranges use dist3, which is this plane
// distance while either is unknown.

export interface Vec { x: number; y: number }

/** A point with its height (feet of the map) as Unit.z has one: when the room has a floor; absent in a flat room. */
export interface Point extends Vec { z?: number }

export const dist = (a: Vec, b: Vec): number => Math.hypot(b.x - a.x, b.y - a.y);

export const angleTo = (from: Vec, to: Vec): number => Math.atan2(to.y - from.y, to.x - from.x);

/** One step of at most `step` yards from `from` towards `to`. */
export function moveTowards(from: Vec, to: Vec, step: number): Vec {
  const d = dist(from, to);
  if (d <= step) return { x: to.x, y: to.y };
  return { x: from.x + ((to.x - from.x) / d) * step, y: from.y + ((to.y - from.y) / d) * step };
}

/** The point `distance` yards from `from` in direction `angle` (radians, 0 = +x). */
export const offset = (from: Vec, angle: number, distance: number): Vec => ({
  x: from.x + Math.cos(angle) * distance,
  y: from.y + Math.sin(angle) * distance,
});

/**
 * The distance in 3D when both heights are known, else in the plane: AzerothCore's ranges are 3D
 * (Unit::IsWithinCombatRange, Unit.cpp:774–786; IsWithinMeleeRange, 790–804; Spell::CheckRange,
 * Spell.cpp:7347, calls them). Without heights this is exactly `dist`.
 */
export function dist3(a: Vec, az: number | undefined, b: Vec, bz: number | undefined): number {
  const flat = dist(a, b);
  return az === undefined || bz === undefined ? flat : Math.hypot(flat, bz - az);
}
