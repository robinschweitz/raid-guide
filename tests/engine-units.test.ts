import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { isAttackable, unitDef } from "../src/engine/units.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { dist, dist3 } from "../src/engine/geometry.ts";
import { movePoint, movement, movementWith } from "../src/engine/movement.ts";
import { inReach } from "../src/engine/models.ts";

function world() {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  w.boss = "marrowgar";
  return w;
}

test("Marrowgar's units: creature_template entries, creature_template_model displays, who is fought, how long the spike lies (boss_lord_marrowgar.cpp l.405)", () => {
  const units = bossOf("marrowgar").units;
  assert.deepEqual(units["boss"], { entry: 36612, display: 31119, attackable: true, staysDead: true });
  assert.deepEqual(units["spike"], { entry: 36619, display: 31124, vehicle: 533, attackable: true, staysDead: false, corpse: 0 });
  assert.deepEqual(units["coldflame"], { entry: 36672, attackable: false, staysDead: false });
});

test("a unit's definition comes from its kind; a player has none; an unknown kind is an error", () => {
  const w = world();
  const boss = addUnit(w, { kind: "boss", name: "Lord Marrowgar", pos: { x: 0, y: 0 } });
  const patch = addUnit(w, { kind: "coldflame", name: "Coldflame", pos: { x: 1, y: 0 } });
  const player = addUnit(w, { kind: "player", name: "Valdris", pos: { x: 2, y: 0 } });
  assert.equal(unitDef(w, boss)?.entry, 36612);
  assert.equal(unitDef(w, player), undefined);
  assert.equal(isAttackable(w, boss), true);
  assert.equal(isAttackable(w, patch), false);
  assert.equal(isAttackable(w, player), false);
  const odd = addUnit(w, { kind: "nobody" as "boss", name: "?", pos: { x: 3, y: 0 } });
  assert.throws(() => unitDef(w, odd), /boss module "marrowgar" has no unit kind "nobody"/);
});

test("dist3 is the plane distance while either height is unknown, else the 3D one", () => {
  const a = { x: 0, y: 0 }, b = { x: 3, y: 4 };
  assert.equal(dist3(a, undefined, b, 10), dist(a, b));
  assert.equal(dist3(a, 2, b, undefined), 5);
  assert.equal(dist3(a, 0, b, 12), 13);
});

test("a flier flies straight to a point and its height; a walker's height is untouched", () => {
  const w = world();
  const flier = addUnit(w, { kind: "player", name: "Healer", pos: { x: 0, y: 0 }, z: 50, fly: true });
  const walker = addUnit(w, { kind: "player", name: "Tank", pos: { x: 0, y: 5 }, z: 51 });
  movePoint(w, flier, { x: 6, y: 0 }, 7, 0, undefined, 58);
  movePoint(w, walker, { x: 6, y: 5 }, 7, 0, undefined, 70);
  for (let i = 0; i < 40; i++) { w.time += w.step; movement(w); }
  assert.deepEqual([flier.pos, flier.z], [{ x: 6, y: 0 }, 58]);
  assert.deepEqual([walker.pos, walker.z], [{ x: 6, y: 5 }, 51]);
});

test("reach is 3D once both heights are known (Unit::IsWithinCombatRange)", () => {
  const w = world();
  const bot = addUnit(w, { kind: "player", name: "Mage", role: "ranged", pos: { x: 0, y: 0 } });
  const add = addUnit(w, { kind: "spike", name: "Bone Spike", pos: { x: 30, y: 0 } });
  assert.equal(inReach(bot, add), true);
  bot.z = 0; add.z = 30;
  assert.equal(inReach(bot, add), false);
});

test("a unit without a height spawns, moves and stops without a z in the stream (the JSON stays as before)", () => {
  const w = world();
  const u = addUnit(w, { kind: "player", name: "Valdris", pos: { x: 0, y: 0 } });
  movePoint(w, u, { x: 1, y: 0 }, 7);
  for (let i = 0; i < 10; i++) { w.time += w.step; movement(w); }
  assert.ok(w.events.length >= 3);
  for (const event of w.events) assert.equal("z" in event, false, JSON.stringify(event));
  const h = addUnit(w, { kind: "player", name: "High", pos: { x: 0, y: 0 }, z: 62.9 });
  assert.equal(w.events.find((e) => e.e === "spawn" && e.unit === h.id && "z" in e && e.z === 62.9) !== undefined, true);
});

test("with a room floor, a walker's height follows it; a flier's does not", () => {
  // A room rising 1 yd per 10 yd east (a ramp).
  const onRamp = movementWith((x) => 50 + x / 10);
  const w = world();
  const walker = addUnit(w, { kind: "player", name: "Tank", pos: { x: 0, y: 0 }, z: 50 });
  const flier = addUnit(w, { kind: "player", name: "Healer", pos: { x: 0, y: 5 }, z: 60, fly: true });
  movePoint(w, walker, { x: 20, y: 0 }, 7);
  movePoint(w, flier, { x: 20, y: 5 }, 7, 0, undefined, 60);
  for (let i = 0; i < 80; i++) { w.time += w.step; onRamp(w); }
  assert.deepEqual([walker.pos, walker.z], [{ x: 20, y: 0 }, 52]);
  assert.equal(flier.z, 60);
});
