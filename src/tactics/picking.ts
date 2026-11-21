// The 3D view's floor: where a screen point's ray meets the floor plane (spec §3.4: a plane at the
// hall's floor, not the world's own ray, which stops at pillars and walls a drag must pass), and a
// dashed circle drawn as ground lines (the selection circles; GroundMarks draws solid rings only).

import { transformPoint, type Mat4 } from "../world3d/Matrix.ts";
import type { GroundLine, Rgba } from "../world3d/GroundMarks.ts";

/** The floor point under a screen point (normalised device coordinates -1..1, y up), or undefined above the horizon. */
export function floorPoint(inverse: Mat4, ndcX: number, ndcY: number, z: number): { x: number; y: number } | undefined {
  const near = transformPoint(inverse, [ndcX, ndcY, -1]);
  const far = transformPoint(inverse, [ndcX, ndcY, 1]);
  const dz = far[2]! - near[2]!;
  if (Math.abs(dz) < 1e-9) return undefined;
  const s = (z - near[2]!) / dz;
  if (s <= 0) return undefined;
  return { x: near[0]! + (far[0]! - near[0]!) * s, y: near[1]! + (far[1]! - near[1]!) * s };
}

/** A circle of `pieces` equal arcs as straight ground lines, every other one drawn (a dashed ring). */
export function dashedCircle(x: number, y: number, radius: number, z: number, color: Rgba, pieces = 36, width = 0.25): GroundLine[] {
  const lines: GroundLine[] = [];
  for (let i = 0; i < pieces; i += 2) {
    const a = (i / pieces) * Math.PI * 2, b = ((i + 1) / pieces) * Math.PI * 2;
    lines.push({ kind: "line", from: { x: x + Math.cos(a) * radius, y: y + Math.sin(a) * radius }, to: { x: x + Math.cos(b) * radius, y: y + Math.sin(b) * radius }, z, color, width });
  }
  return lines;
}
