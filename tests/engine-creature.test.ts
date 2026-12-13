import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { addThreat } from "../src/engine/combat.ts";
import { endCast, melee, startCast, updateVictim } from "../src/engine/creature.ts";

function setup() {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const boss = addUnit(w, { kind: "boss", name: "Boss", pos: { x: 0, y: 0 }, maxHp: 1000 });
  const tank = addUnit(w, { kind: "player", name: "Tank", pos: { x: 3, y: 0 }, maxHp: 1000 });
  return { w, boss, tank };
}

test("a cast holds until its time, then goes off once with its target", () => {
  const { w, boss, tank } = setup();
  startCast(w, boss, 69076, 3000, tank.id);
  assert.deepEqual(w.events.at(-1), { t: 0, e: "cast", unit: boss.id, spell: 69076, target: tank.id, ms: 3000 });
  w.time = 2999; assert.equal(endCast(w, boss), null);
  w.time = 3000; assert.deepEqual(endCast(w, boss), { spell: 69076, target: tank.id });
  assert.deepEqual(w.events.at(-1), { t: 3000, e: "spell", unit: boss.id, spell: 69076, target: tank.id });
  assert.equal(boss.cast, null);
  assert.equal(endCast(w, boss), null);
});

test("the victim is the top of the threat list, none while passive; a change is a target event", () => {
  const { w, boss, tank } = setup();
  addThreat(boss, tank, 5);
  assert.equal(updateVictim(w, boss, false), tank.id);
  assert.deepEqual(w.events.at(-1), { t: 0, e: "target", unit: boss.id, target: tank.id });
  const count = w.events.length;
  updateVictim(w, boss, false);
  assert.equal(w.events.length, count, "no event without a change");
  assert.equal(updateVictim(w, boss, true), null);
});

test("melee swings when the swing is due and the target in reach, then waits its interval", () => {
  const { w, boss, tank } = setup();
  assert.equal(melee(w, boss, tank, 1000), true);
  assert.equal(boss.swingAt, 1000);
  w.time = 500; assert.equal(melee(w, boss, tank, 1000), false);
  w.time = 1000; assert.equal(melee(w, boss, tank, 1000), true);
});
