import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeHeightField, heightField, STEP_UP } from "../src/engine/heightField.ts";
import { STEP_UP_HEIGHT, STEP_SLACK } from "../src/world3d/Mover.ts";

const box = { map: 631, x0: 0, y0: 0, step: 0.5, nx: 4, ny: 2, zLow: 40, zHigh: 80 };

test("the engine's step is the client's: step-up height and snap slack", () => {
  assert.equal(STEP_UP, STEP_UP_HEIGHT + STEP_SLACK);
});

test("a cell answers its highest floor at most a step above the feet; none off the floor or out of the box", () => {
  // Row 0: empty, a floor at 51, a floor at 51 under a ledge at 62.9, a floor at 51; row 1: all at 49.5.
  const cells = [[], [51], [62.9, 51], [51], [49.5], [49.5], [49.5], [49.5]];
  const field = heightField(encodeHeightField(box, cells));
  assert.equal(field.at(0, 0, 60), undefined);         // an empty cell
  assert.equal(field.at(0.5, 0, 50.2), 51);             // a step up
  assert.equal(field.at(0.5, 0, 49.9), undefined);      // more than a step up
  assert.equal(field.at(1.0, 0, 52), 51);               // under the ledge
  assert.equal(field.at(1.0, 0, 62.5), 62.9);           // on the ledge
  assert.equal(field.at(1.2, 0.3, 50), 49.5);           // the nearest cell (1.0, 0.5)
  assert.equal(field.at(-1, 0, 50), undefined);         // out of the box
  assert.equal(field.at(0, 5, 50), undefined);
});

test("runs of equal cells are stored once: a flat floor is a few bytes", () => {
  const flat = { ...box, nx: 200, ny: 200 };
  const data = encodeHeightField(flat, Array.from({ length: 40000 }, () => [49.5]));
  assert.ok(data.runs.length < 16, `runs ${data.runs.length} chars`);
  assert.equal(heightField(data).at(50, 50, 50), 49.5);
});

test("heights are kept to a tenth of a yard; a wrong cell count is an error", () => {
  const field = heightField(encodeHeightField({ ...box, nx: 1, ny: 1 }, [[51.5514]]));
  assert.equal(field.at(0, 0, 51), 51.6);
  assert.throws(() => encodeHeightField(box, [[51]]), /8 cells/);
});
