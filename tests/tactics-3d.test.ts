import { test } from "node:test";
import assert from "node:assert/strict";
import { unitsAt } from "../src/tactics/frameUnits.ts";
import { dashedCircle, floorPoint } from "../src/tactics/picking.ts";
import { invert, lookAt, multiply, perspective } from "../src/world3d/Matrix.ts";
import type { Frame, FrameUnit, Recording } from "../src/engine/recording.ts";

const unit = (over: Partial<FrameUnit>): FrameUnit => ({ id: 1, kind: "player", name: "Valdris", slot: "mt", cls: "deathknight", x: 0, y: 0, facing: 0, hp: 100, maxHp: 100, alive: true, auras: [], auraEnds: [], ...over });
const frame = (t: number, units: FrameUnit[]): Frame => ({ t, stage: null, bossFrame: 0, focus: 0, units, orders: {}, marks: [] });
const run = (frames: Frame[]): Recording => ({ boss: "marrowgar", difficulty: "10n", frames, summary: {} as Recording["summary"], events: [], seconds: frames.at(-1)!.t / 1000 });

test("a unit halfway between two frames stands halfway, moving at the frames' speed", () => {
  const r = run([frame(0, [unit({ x: 0 })]), frame(250, [unit({ x: 1.75 })])]);
  const [u] = unitsAt(r, 125);
  assert.ok(Math.abs(u!.x - 0.875) < 1e-9);
  assert.ok(Math.abs(u!.speed - 7) < 1e-9);
  assert.equal(u!.shown, true);
});

test("facing turns the short way across ±π", () => {
  const r = run([frame(0, [unit({ facing: Math.PI - 0.1 })]), frame(250, [unit({ facing: -Math.PI + 0.1 })])]);
  const f = unitsAt(r, 125)[0]!.facing;
  assert.ok(Math.abs(Math.abs(f) - Math.PI) < 1e-9, String(f));
});

test("standing still is speed 0; the first and last moment are the first and last frame", () => {
  const r = run([frame(0, [unit({ x: 3 })]), frame(250, [unit({ x: 3 })])]);
  assert.equal(unitsAt(r, 0)[0]!.speed, 0);
  assert.equal(unitsAt(r, 250)[0]!.x, 3);
  assert.equal(unitsAt(r, 9999)[0]!.x, 3);
});

test("a spike shows only while it stands; a dead player still shows, dead", () => {
  const spike = (alive: boolean) => unit({ id: 7, kind: "spike", name: "Bone Spike", slot: null, cls: undefined, alive, hp: alive ? 10 : 0 });
  const r = run([
    frame(0, [unit({})]),
    frame(250, [unit({}), spike(true)]),
    frame(500, [unit({ alive: false, hp: 0 }), spike(false)]),
  ]);
  assert.equal(unitsAt(r, 0).find((u) => u.id === 7), undefined);
  assert.equal(unitsAt(r, 250).find((u) => u.id === 7)!.shown, true);
  assert.equal(unitsAt(r, 500).find((u) => u.id === 7)!.shown, false);
  const dead = unitsAt(r, 500).find((u) => u.id === 1)!;
  assert.equal(dead.shown, true);
  assert.equal(dead.alive, false);
});

test("a screen ray meets the floor plane: the screen's middle hits the point the camera looks at", () => {
  const vp = multiply(perspective(1, 1.5, 0.2, 1000), lookAt([10, 0, 52], [0, 0, 42], [0, 0, 1]));
  const hit = floorPoint(invert(vp)!, 0, 0, 42)!;
  assert.ok(Math.hypot(hit.x, hit.y) < 1e-3, JSON.stringify(hit));
  // A camera looking level: a ray above the screen's middle rises and meets no floor.
  const level = multiply(perspective(1, 1.5, 0.2, 1000), lookAt([0, 0, 52], [10, 0, 52], [0, 0, 1]));
  assert.equal(floorPoint(invert(level)!, 0, 0.5, 42), undefined);
});

test("a dashed circle is short line pieces on the circle, every other one left out", () => {
  const lines = dashedCircle(0, 0, 10, 42, [1, 0, 0, 1], 24);
  assert.equal(lines.length, 12);
  for (const l of lines) assert.ok(Math.abs(Math.hypot(l.from.x, l.from.y) - 10) < 1e-9);
});
