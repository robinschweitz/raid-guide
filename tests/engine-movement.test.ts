import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit, run } from "../src/engine/world.ts";
import { movement } from "../src/engine/movement.ts";
import { aggroRange, meleeRange } from "../src/engine/combat.ts";
import { dist } from "../src/engine/geometry.ts";

test("a boss chasing a standing tank stops at the sum of the hitboxes plus contact (22.25 yd)", () => {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const boss = addUnit(w, { kind: "boss", name: "Lord Marrowgar", level: 83, pos: { x: -401.4, y: 2211.1 }, combatReach: 20.25, runSpeed: 8.5 });
  const tank = addUnit(w, { kind: "player", name: "Tank", pos: { x: -350, y: 2211.1 } });
  boss.move = { kind: "chase", target: tank.id, moving: false };
  run(w, 10000, [movement]);
  assert.ok(Math.abs(dist(boss.pos, tank.pos) - 22.25) < 0.01, `stood ${dist(boss.pos, tank.pos)} yd off`);
});

test("a chased target inside melee range does not make him move", () => {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const boss = addUnit(w, { kind: "boss", name: "B", level: 83, pos: { x: 0, y: 0 }, combatReach: 20.25, runSpeed: 8.5 });
  const tank = addUnit(w, { kind: "player", name: "T", pos: { x: 13.6, y: 0 } });
  boss.move = { kind: "chase", target: tank.id, moving: false };
  run(w, 3000, [movement]);
  assert.deepEqual(boss.pos, { x: 0, y: 0 });
});

test("a point move arrives, stops, and reports its id", () => {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const boss = addUnit(w, { kind: "boss", name: "B", pos: { x: 0, y: 0 } });
  boss.move = { kind: "point", to: { x: 25, y: 0 }, speed: 25, id: 1337 };
  run(w, 1050, [movement]);
  assert.deepEqual(boss.pos, { x: 25, y: 0 });
  assert.equal(boss.ai.arrived, 1337);
  assert.ok(w.events.some((e) => e.e === "stop" && e.unit === boss.id));
});

test("melee range and aggro range as AzerothCore computes them", () => {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const boss = addUnit(w, { kind: "boss", name: "B", level: 83, pos: { x: 0, y: 0 }, combatReach: 20.25 });
  const p = addUnit(w, { kind: "player", name: "P", level: 80, pos: { x: 0, y: 0 } });
  assert.ok(Math.abs(meleeRange(boss, p) - (20.25 + 1.5 + 4 / 3)) < 1e-9);
  assert.equal(aggroRange(boss, p), 23);
});
