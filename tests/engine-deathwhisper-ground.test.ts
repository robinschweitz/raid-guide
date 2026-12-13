import { test } from "node:test";
import assert from "node:assert/strict";
import { ground } from "../src/engine/bosses/deathwhisper/ground.ts";
import { createWorld, addUnit } from "../src/engine/world.ts";
import { movePoint, movementWith } from "../src/engine/movement.ts";
import { STEP_UP } from "../src/engine/heightField.ts";

// AzerothCore's points (creature.sql guid 201129; boss_lady_deathwhisper.cpp's doors and upper point):
// server z sits up to half a yard above the client's floor.
const points: [string, number, number, number][] = [
  ["her spawn", -634.691, 2211.39, 51.9808],
  ["door 1", -578.7, 2154.2, 51.015], ["door 2", -598.9, 2155.0, 51.015], ["door 3", -619.3, 2154.5, 51.015],
  ["door 4", -578.7, 2269.9, 51.015], ["door 5", -599.0, 2269.3, 51.015], ["door 6", -619.4, 2268.5, 51.015],
  ["the landing", -524.248, 2211.92, 62.9096],
];

test("the field stands AzerothCore's points on the floor (within half a yard)", () => {
  for (const [name, x, y, z] of points) {
    const at = ground(x, y, z);
    assert.ok(at !== undefined && Math.abs(at - z) <= 0.5, `${name}: ${at} for ${z}`);
  }
});

// Walks from a point (feet at about `nearZ`, AzerothCore's height there) to another at 7 yd/s.
function walk(from: { x: number; y: number }, nearZ: number, to: { x: number; y: number }) {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const move = movementWith(ground);
  const walker = addUnit(w, { kind: "player", name: "Tank", pos: from, z: ground(from.x, from.y, nearZ)! });
  movePoint(w, walker, to, 7);
  const zs = [walker.z!];
  for (let i = 0; i < 400 && walker.move.kind === "point"; i++) {
    w.time += w.step; move(w);
    assert.notEqual(ground(walker.pos.x, walker.pos.y, walker.z!), undefined, `off the floor at ${walker.pos.x}, ${walker.pos.y}`);
    zs.push(walker.z!);
  }
  return { walker, zs };
}

test("a walker climbs from the middle of the floor up the stairs to the landing, a step at a time", () => {
  const { walker, zs } = walk({ x: -580, y: 2211 }, 50, { x: -524.248, y: 2211.92 });
  assert.deepEqual(walker.pos, { x: -524.248, y: 2211.92 });
  assert.ok(Math.abs(zs[0]! - 49.5) < 0.3, `starts at ${zs[0]}`);
  assert.ok(Math.abs(walker.z! - 62.9) < 0.3, `ends at ${walker.z}`);
  for (let i = 1; i < zs.length; i++) assert.ok(zs[i]! - zs[i - 1]! <= STEP_UP, `a rise of ${zs[i]! - zs[i - 1]!} at step ${i}`);
});

test("and walks back down to the floor", () => {
  const { walker } = walk({ x: -524.248, y: 2211.92 }, 62.9096, { x: -580, y: 2211 });
  assert.ok(Math.abs(walker.z! - 49.5) < 0.3, `ends at ${walker.z}`);
});
