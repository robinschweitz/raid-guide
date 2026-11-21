import { test } from "node:test";
import assert from "node:assert/strict";
import { floorsAt } from "../src/tactics/groundBake.ts";
import { STEP_UP } from "../src/engine/heightField.ts";

// A column like the client's: a WMO floor at 51 and a landing at 62.9 (searched 40 yd down), a crate
// (a doodad) at 55 (searched only 4 yd down), the terrain far below at −85.
function groundAt(_x: number, _y: number, z: number): number | undefined {
  const top = z + STEP_UP;
  const wmo = [62.9, 51].filter((f) => f <= top && f >= z - 40);
  const doodad = [55].filter((f) => f <= top && f >= z - 4);
  const all = [...wmo, ...doodad, -85].filter((f) => f <= top);
  return Math.max(...all);
}

test("a column's floors, top to bottom, the doodads' too; nothing below the room", () => {
  assert.deepEqual(floorsAt(groundAt, 0, 0, 44, 76), [62.9, 55, 51]);
});

test("a floor just above the room hides none beneath it (an ornament over a ledge)", () => {
  const ornament = (_x: number, _y: number, z: number) => Math.max(...[76.5, 75.3, 63].filter((f) => f <= z + STEP_UP && f >= z - 40));
  assert.deepEqual(floorsAt(ornament, 0, 0, 44, 76), [75.3, 63]);
});

test("a column with no floor in the room has none", () => {
  assert.deepEqual(floorsAt(() => -85, 0, 0, 44, 76), []);
});
