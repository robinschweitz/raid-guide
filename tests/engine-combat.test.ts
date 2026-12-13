import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit, run } from "../src/engine/world.ts";
import { addThreat, victim, dealDamage, addAura, hasAura, expireAuras, heal, addStack, stacksOf, removeAura } from "../src/engine/combat.ts";

test("the boss's victim is the highest threat among the living; damage kills at 0 and emits death", () => {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const boss = addUnit(w, { kind: "boss", name: "B", level: 83, pos: { x: 0, y: 0 }, combatReach: 20.25, maxHp: 1000 });
  const a = addUnit(w, { kind: "player", name: "A", pos: { x: 5, y: 0 }, maxHp: 100 });
  const b = addUnit(w, { kind: "player", name: "B2", pos: { x: 6, y: 0 }, maxHp: 100 });
  addThreat(boss, a, 10);
  addThreat(boss, b, 20);
  assert.equal(victim(w, boss), b.id);
  dealDamage(w, a, b, 0, 150);
  assert.equal(b.alive, false);
  assert.equal(b.hp, 0);
  assert.ok(w.events.some((e) => e.e === "damage" && e.unit === b.id && e.amount === 100));
  assert.ok(w.events.some((e) => e.e === "death" && e.unit === b.id));
  assert.equal(victim(w, boss), a.id);
});

test("healing stops at full health; auras run out with an aura-off event", () => {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const a = addUnit(w, { kind: "player", name: "A", pos: { x: 0, y: 0 }, maxHp: 100, hp: 90 });
  heal(w, a, a, 0, 50);
  assert.equal(a.hp, 100);
  addAura(w, a, 69065, 1000, a);
  assert.ok(hasAura(a, 69065));
  run(w, 1000, [expireAuras]);
  assert.ok(!hasAura(a, 69065));
  assert.ok(w.events.some((e) => e.e === "aura" && !e.on && e.spell === 69065));
});

test("an aura's stacks and its threat factor: −20 % per stack of Touch of Insignificance, at most 5", () => {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const boss = addUnit(w, { kind: "boss", name: "B", pos: { x: 0, y: 0 } });
  const tank = addUnit(w, { kind: "player", name: "T", pos: { x: 1, y: 0 } });
  addThreat(boss, tank, 100);
  for (let i = 0; i < 7; i++) addStack(w, tank, 71204, 30000, boss, 5, -20);
  assert.equal(stacksOf(tank, 71204), 5);
  addThreat(boss, tank, 100);
  assert.equal(boss.threat[tank.id], 100);
  removeAura(w, tank, 71204);
  addStack(w, tank, 71204, 30000, boss, 5, -20);
  addThreat(boss, tank, 100);
  assert.equal(boss.threat[tank.id], 180);
});
