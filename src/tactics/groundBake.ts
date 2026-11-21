// Bakes a room's floor from the loaded map (dev builds only; spec decision 9): every cell's floors,
// top to bottom, as WorldView.groundAt finds them, into a height field (src/engine/heightField.ts)
// that the dev server writes to src/engine/bosses/<boss>/ground.json.

import { encodeHeightField, STEP_UP, type HeightFieldBox, type HeightFieldData } from "../engine/heightField.ts";

type GroundAt = (x: number, y: number, z: number) => number | undefined;

/**
 * The floors in a column between zLow and zHigh, highest first. groundAt finds the highest floor at
 * most a step above z, WMO faces down to 40 yd below and doodads only 4 yd: the search steps down
 * by 3 yd, and from a floor found within 4 yd to just beneath it.
 */
export function floorsAt(groundAt: GroundAt, x: number, y: number, zLow: number, zHigh: number): number[] {
  const out: number[] = [];
  for (let z = zHigh; z >= zLow - STEP_UP;) {
    const f = groundAt(x, y, z);
    if (f !== undefined && f >= zLow && f <= z + STEP_UP) {
      // A floor above the room (an ornament's top) is not kept, but it hides what is beneath it as any floor does.
      if (f <= zHigh && !out.some((each) => Math.abs(each - f) <= 0.05)) out.push(f);
      // Beneath a floor found within the doodads' reach; a floor further down may have a doodad above it.
      z = f >= z - 4 ? f - STEP_UP - 0.2 : z - 3;
    } else z -= 3;
  }
  return out.sort((a, b) => b - a);
}

/** Every cell of the box (row-major), encoded. */
export function bakeField(groundAt: GroundAt, box: HeightFieldBox): HeightFieldData {
  const cells: number[][] = [];
  for (let j = 0; j < box.ny; j++)
    for (let i = 0; i < box.nx; i++) cells.push(floorsAt(groundAt, box.x0 + i * box.step, box.y0 + j * box.step, box.zLow, box.zHigh));
  return encodeHeightField(box, cells);
}
