import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { dealDamage, expireAuras, hasAura, heal } from "../src/engine/combat.ts";
import { DEFENSIVES, useDefensive } from "../src/engine/defensives.ts";
import { MODEL_DEFENSIVES } from "../src/engine/defensiveModels.ts";
import type { World } from "../src/engine/types.ts";

function two(cls: string): { world: World; tank: ReturnType<typeof addUnit>; boss: ReturnType<typeof addUnit> } {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const tank = addUnit(world, { kind: "player", name: "Tank", role: "tank", cls, pos: { x: 0, y: 0 }, maxHp: 60000 });
  const boss = addUnit(world, { kind: "boss", name: "Boss", pos: { x: 2, y: 0 }, maxHp: 1e6 });
  return { world, tank, boss };
}

test("the defensives by class, from Spell.dbc: Vampiric Blood then Icebound Fortitude; Divine Protection", () => {
  assert.deepEqual(DEFENSIVES["deathknight"]!.map((d) => [d.spell, MODEL_DEFENSIVES[d.spell]!.duration, MODEL_DEFENSIVES[d.spell]!.cooldown]), [[55233, 10000, 60000], [48792, 12000, 120000]]);
  assert.deepEqual(DEFENSIVES["paladin"]!.map((d) => [d.spell, MODEL_DEFENSIVES[d.spell]!.duration, MODEL_DEFENSIVES[d.spell]!.cooldown]), [[498, 12000, 180000]]);
});

test("Divine Protection halves the damage taken (498: aura 87, −50 %)", () => {
  const { world, tank, boss } = two("paladin");
  assert.equal(useDefensive(world, tank), 498);
  dealDamage(world, boss, tank, 0, 10000);
  assert.equal(tank.hp, 55000);
});

test("Vampiric Blood: 15 % more maximum health while it lasts (spell_dk.cpp l.2350), 35 % more healing; taken back at its end", () => {
  const { world, tank, boss } = two("deathknight");
  dealDamage(world, boss, tank, 0, 20000);
  const hurt = tank.hp;
  assert.equal(useDefensive(world, tank), 55233);
  assert.equal(tank.maxHp, 69000);
  assert.equal(tank.hp, hurt + 9000);
  heal(world, tank, tank, 0, 1000);
  assert.equal(tank.hp, hurt + 9000 + 1350);
  world.time += 10000;
  expireAuras(world);
  assert.ok(!hasAura(tank, 55233));
  assert.equal(tank.maxHp, 60000);
  assert.ok(tank.hp <= 60000);
});

test("a used defensive waits for its cooldown; the next ready one of the class comes instead", () => {
  const { world, tank } = two("deathknight");
  assert.equal(useDefensive(world, tank), 55233);
  assert.equal(useDefensive(world, tank), 48792);
  assert.equal(useDefensive(world, tank), null);
  world.time += 60000;
  assert.equal(useDefensive(world, tank), 55233);
});

test("warrior and druid tanks: Last Stand then Shield Wall; Barkskin then Survival Instincts (Spell.dbc, their scripts' triggered auras)", () => {
  assert.deepEqual(DEFENSIVES["warrior"]!.map((d) => [d.spell, d.aura ?? d.spell, MODEL_DEFENSIVES[d.spell]!.duration, MODEL_DEFENSIVES[d.spell]!.cooldown]), [[12975, 12976, 20000, 180000], [871, 871, 12000, 300000]]);
  assert.deepEqual(DEFENSIVES["druid"]!.map((d) => [d.spell, d.aura ?? d.spell, MODEL_DEFENSIVES[d.spell]!.duration, MODEL_DEFENSIVES[d.spell]!.cooldown]), [[22812, 22812, 12000, 60000], [61336, 50322, 20000, 180000]]);
  const w = two("warrior");
  assert.equal(useDefensive(w.world, w.tank), 12975);
  assert.ok(hasAura(w.tank, 12976));
  assert.equal(w.tank.maxHp, 78000);
  assert.equal(useDefensive(w.world, w.tank), 871);
  dealDamage(w.world, w.boss, w.tank, 0, 10000);
  assert.equal(w.tank.hp, 78000 - 4000);
  const d = two("druid");
  assert.equal(useDefensive(d.world, d.tank), 22812);
  dealDamage(d.world, d.boss, d.tank, 0, 10000);
  assert.equal(d.tank.hp, 60000 - 8000);
});
