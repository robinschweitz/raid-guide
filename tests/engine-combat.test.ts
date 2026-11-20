import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit, run } from "../src/engine/world.ts";
import { addThreat, victim, dealDamage, addAura, hasAura, expireAuras, heal } from "../src/engine/combat.ts";

test("the boss's victim is the highest threat among the living; damage kills at 0 and emits death", () => {
  const w = createWorld({ seed: 1, difficulty: "10n" });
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
  const w = createWorld({ seed: 1, difficulty: "10n" });
  const a = addUnit(w, { kind: "player", name: "A", pos: { x: 0, y: 0 }, maxHp: 100, hp: 90 });
  heal(w, a, a, 0, 50);
  assert.equal(a.hp, 100);
  addAura(w, a, 69065, 1000, a);
  assert.ok(hasAura(a, 69065));
  run(w, 1000, [expireAuras]);
  assert.ok(!hasAura(a, 69065));
  assert.ok(w.events.some((e) => e.e === "aura" && !e.on && e.spell === 69065));
});
