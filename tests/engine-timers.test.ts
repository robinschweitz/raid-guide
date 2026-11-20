import { test } from "node:test";
import assert from "node:assert/strict";
import { createRng } from "../src/engine/rng.ts";
import { schedule, due, cancel, timeUntil, type Timer } from "../src/engine/timers.ts";

test("schedule with a range, run in due order, repeat and cancel", () => {
  const timers: Timer[] = [];
  const rng = createRng(1);
  schedule(timers, rng, 0, 5, 45000, 50000); // EVENT_WARN_BONE_STORM 45–50 s
  schedule(timers, rng, 0, 3, 5000);         // EVENT_SPELL_COLDFLAME 5 s
  const storm = timeUntil(timers, 0, 5)!;
  assert.ok(storm >= 45000 && storm <= 50000);
  assert.equal(due(timers, 4999), null);
  assert.equal(due(timers, 5000), 3);
  schedule(timers, rng, 5000, 3, 5000);
  assert.equal(timeUntil(timers, 5000, 3), 5000);
  cancel(timers, 5);
  assert.equal(timeUntil(timers, 0, 5), null);
});

test("events due at the same time run in the order they were scheduled, as EventMap's multimap", () => {
  const timers: Timer[] = [];
  const rng = createRng(1);
  schedule(timers, rng, 0, 1, 100);
  schedule(timers, rng, 0, 2, 100);
  assert.equal(due(timers, 100), 1);
  assert.equal(due(timers, 100), 2);
});
