import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { damageHooks } from "../src/engine/hooks.ts";
import { BOSSES } from "../src/engine/bosses/index.ts";

test("a boss module's damage hook decides what lands (DamageTaken); without one the damage lands as dealt", () => {
  const w = createWorld({ seed: 1, difficulty: "10n" });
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
