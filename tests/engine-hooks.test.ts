import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { damageHooks } from "../src/engine/hooks.ts";
import { BOSSES } from "../src/engine/bosses/index.ts";

test("a boss module's damage hook decides what lands (DamageTaken); without one the damage lands as dealt", () => {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const player = addUnit(w, { kind: "player", name: "P", pos: { x: 0, y: 0 } });
  const boss = addUnit(w, { kind: "boss", name: "B", pos: { x: 1, y: 0 }, maxHp: 1000 });
  dealDamage(w, player, boss, 0, 100);
  assert.equal(boss.hp, 900);
  w.boss = "hook-test";
  damageHooks["hook-test"] = (_world, _source, unit, amount) => (unit.kind === "boss" ? amount / 2 : amount);
  try {
    dealDamage(w, player, boss, 0, 100);
    assert.equal(boss.hp, 850);
    const last = w.events.at(-1)!;
    assert.deepEqual(last.e === "damage" ? last.amount : null, 50);
  } finally {
    delete damageHooks["hook-test"];
  }
});

test("the registry puts every module's damage hook in the table", () => {
  for (const module of Object.values(BOSSES)) assert.equal(damageHooks[module.id], module.hooks?.damage);
});

test("a unit that keeps its health (npc_training_dummy's DamageTaken) logs the whole hit, and its health does not move", () => {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const player = addUnit(w, { kind: "player", name: "P", pos: { x: 0, y: 0 } });
  const dummy = addUnit(w, { kind: "boss", name: "D", pos: { x: 1, y: 0 }, maxHp: 1000, keepsHealth: true });
  dealDamage(w, player, dummy, 42833, 500, { crit: true });
  assert.equal(dummy.hp, 1000);
  assert.ok(dummy.alive);
  const hit = w.events.at(-1)!;
  assert.deepEqual(hit.e === "damage" ? [hit.amount, hit.crit] : null, [500, true]);
  // As for every unit, what the log counts never exceeds the health (no overkill).
  dealDamage(w, player, dummy, 42833, 5000);
  const big = w.events.at(-1)!;
  assert.deepEqual([big.e === "damage" ? big.amount : null, dummy.hp, dummy.alive], [1000, 1000, true]);
});
