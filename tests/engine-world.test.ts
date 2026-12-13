import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit, run, snapshot, restore, emit, type System } from "../src/engine/world.ts";
import { next } from "../src/engine/rng.ts";

// A system that uses the world's randomness, so a restored world must carry the generator's state.
const noise: System = (world) => {
  if (next(world.rng) < 0.1) emit(world, { e: "say", unit: 0, text: Math.floor(next(world.rng) * 100) });
};

test("fixed steps advance time; a snapshot restores an identical future", () => {
  const w = createWorld({ profile: "azerothcore", seed: 9, difficulty: "10n" });
  addUnit(w, { kind: "player", name: "A", pos: { x: 0, y: 0 } });
  run(w, 1000, [noise]);
  assert.equal(w.time, 1000);
  const snap = snapshot(w);
  run(w, 5000, [noise]);
  const tail = JSON.stringify(w.events.filter((e) => e.t > 1000));
  assert.ok(tail.length > 100);
  const back = restore(snap);
  run(back, 5000, [noise]);
  assert.equal(JSON.stringify(back.events.filter((e) => e.t > 1000)), tail);
});

test("a unit's id is its index, and spawning is in the stream", () => {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const a = addUnit(w, { kind: "player", name: "A", pos: { x: 1, y: 2 } });
  const b = addUnit(w, { kind: "boss", name: "B", pos: { x: 3, y: 4 } });
  assert.equal(a.id, 0);
  assert.equal(b.id, 1);
  assert.deepEqual(w.events.map((e) => e.e), ["spawn", "spawn"]);
});
