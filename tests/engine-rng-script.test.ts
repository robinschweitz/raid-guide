// S2b Task 2: the scripted random stream (Rng.script), so that a reference replay runs the engine's own rolls on the draws
// a logged result implies.

import { test } from "node:test";
import assert from "node:assert/strict";
import { next, range, type Rng } from "../src/engine/rng.ts";
import { rollChance } from "../src/engine/spells/rolls.ts";
import { chanceDraw, drawFor, scripted, shareOf } from "./scripted-rng.ts";

/** mulberry32's first draw of seed 42, printed before the stream was added. */
const FIRST_OF_42 = 0.6011037519201636;

test("a scripted stream returns its draws in order, then refuses", () => {
  const rng: Rng = scripted([0.25, 0.5]);
  assert.equal(next(rng), 0.25);
  assert.equal(next(rng), 0.5);
  assert.throws(() => next(rng), /scripted random stream is spent/);
});

test("a scripted draw outside [0, 1) is an error, never a value", () => {
  assert.throws(() => next(scripted([1])), /outside \[0, 1\)/);
  assert.throws(() => next(scripted([-0.1])), /outside \[0, 1\)/);
});

test("drawFor gives the draw that range() turns into that value", () => {
  for (const [min, max, v] of [[0, 10000, 0], [0, 10000, 10000], [1974, 2391, 2100], [20, 30, 27]] as const) {
    assert.equal(range(scripted([drawFor(min, max, v)]), min, max), v);
  }
});

test("chanceDraw: yes below any chance above 0, no below 100 %", () => {
  assert.equal(rollChance(scripted([chanceDraw(true)]), 0.01), true);
  assert.equal(rollChance(scripted([chanceDraw(false)]), 99.99), false);
});

test("shareOf reads an outcome's chance through the rolling code", () => {
  // (k + 0.5) / 10 001 × 100 < 25 for k = 0 … 2 499.
  assert.equal(shareOf((rng) => rollChance(rng, 25), true), 2500 / 10001);
  // The other draws of the call come from `rest`.
  assert.ok(Math.abs(shareOf((rng) => next(rng) < 0.5 && next(rng) < 0.5, true, [0.25]) - 0.5) < 1e-3);
});

test("a seeded stream is unchanged (the reference runs rely on it)", () => {
  const first = next({ s: 42 });
  assert.equal(next({ s: 42 }), first);
  assert.equal(first, FIRST_OF_42);
});
