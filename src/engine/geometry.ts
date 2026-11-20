// Plane geometry for the engine. The fights of ICC and Ruby Sanctum happen on floors that are flat
// enough for the spike; height and line of sight come later from the map data.

export interface Vec { x: number; y: number }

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
