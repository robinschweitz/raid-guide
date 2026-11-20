import { test } from "node:test";
import assert from "node:assert/strict";
import { createRng, next, range, pick, shuffle } from "../src/engine/rng.ts";

test("the same seed gives the same sequence, and the state is plain data", () => {
  const a = createRng(7), b = createRng(7);
  const xs = [next(a), next(a), next(a)], ys = [next(b), next(b), next(b)];
  assert.deepEqual(xs, ys);
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  const copy = structuredClone(a);
  assert.equal(next(copy), next(a));
});

test("range is inclusive of both ends in whole steps; pick and shuffle use the generator", () => {
  const r = createRng(1);
  let low = false, high = false;
  for (let i = 0; i < 20000; i++) {
    const v = range(r, 45, 50);
    assert.ok(v >= 45 && v <= 50 && Number.isInteger(v));
    low ||= v === 45; high ||= v === 50;
  }
  assert.ok(low && high);
  assert.equal(pick(createRng(3), ["a", "b", "c"]), pick(createRng(3), ["a", "b", "c"]));
  assert.deepEqual(shuffle(createRng(4), [1, 2, 3, 4, 5]), shuffle(createRng(4), [1, 2, 3, 4, 5]));
  assert.deepEqual([...shuffle(createRng(4), [1, 2, 3, 4, 5])].sort(), [1, 2, 3, 4, 5]);
});
