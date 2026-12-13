// Charmed runners Task 9: MoveChase(target, dist) (ChaseRange(float) MotionMaster.cpp l.46; ChaseMovementGenerator::DoUpdate TMG
// l.252–256): sets off beyond dist + CONTACT_DISTANCE (0.5) + both combat reaches, stops at dist + both reaches.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chase, movement } from "../src/engine/movement.ts";
import { createWorld, addUnit, run } from "../src/engine/world.ts";

function pair(gap: number) {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const a = addUnit(world, { kind: "player", name: "A", level: 80, pos: { x: 0, y: 0 }, combatReach: 1.5, runSpeed: 7 });
  const b = addUnit(world, { kind: "player", name: "B", level: 80, pos: { x: gap, y: 0 }, combatReach: 1.5, runSpeed: 7 });
  return { world, a, b };
}

for (const range of [15, 4, 2]) {
  test(`chase at ${range} yd: stops at ${range} + 3 from the target's centre`, () => {
    const { world, a, b } = pair(40);
    chase(a, b, undefined, range);
    run(world, 10_000, [movement]);
    assert.ok(Math.abs(b.pos.x - a.pos.x - (range + 3)) < 0.01, `${b.pos.x - a.pos.x}`);
  });
  test(`chase at ${range} yd: does not set off within ${range} + 0.5 + 3`, () => {
    const { world, a, b } = pair(range + 3.4);
    chase(a, b, undefined, range);
    run(world, 1000, [movement]);
    assert.equal(a.pos.x, 0);
  });
}

test("a new range is a new chase (MoveChase replaces the generator); the same range keeps it", () => {
  const { a, b } = pair(40);
  chase(a, b, undefined, 15);
  const first = a.move;
  chase(a, b, undefined, 15);
  assert.equal(a.move, first);
  chase(a, b, undefined, 4);
  assert.notEqual(a.move, first);
  assert.equal(a.move.kind === "chase" && a.move.range, 4);
  chase(a, b);
  assert.equal(a.move.kind === "chase" && a.move.range, undefined);
});

test("a range with an angle is not built", () => {
  const { a, b } = pair(40);
  assert.throws(() => chase(a, b, { rel: Math.PI, tol: Math.PI / 4 }, 4), /not built/);
});
