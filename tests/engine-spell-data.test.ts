import { test } from "node:test";
import assert from "node:assert/strict";
import data from "../src/generated/characters.json" with { type: "json" };

// The kit spells' records as tools/character-data.ts exports them (Spell.dbc 3.3.5a 12340 and
// acore_world's spell_bonus_data, spell_threat).
const D = data as unknown as {
  spells: Record<string, { name: string; school: number; effects: { effect: number; aura: number; points: number; dieSides: number; amplitude: number; bonusMultiplier: number }[];
    cast?: { castTime: number; gcd: number; gcdCategory: number; duration: number; powerType: number; manaCostPct: number; range: number; speed: number; dmgClass: number } }>;
  spellBonus: Record<string, { direct: number; dot: number }>;
};

test("Fireball 42833: 3.5 s, the GCD's category 133, fire, magic, a missile, school damage and a periodic part", () => {
  const s = D.spells[42833]!;
  assert.equal(s.name, "Fireball");
  assert.equal(s.school, 4);
  assert.equal(s.cast!.castTime, 3500);
  assert.equal(s.cast!.gcd, 1500);
  assert.equal(s.cast!.gcdCategory, 133);
  assert.equal(s.cast!.dmgClass, 1);
  assert.equal(s.cast!.powerType, 0);
  assert.ok(s.cast!.manaCostPct > 0);
  assert.ok(s.cast!.speed > 0);
  assert.equal(s.effects[0]!.effect, 2);
  assert.ok(s.effects[0]!.dieSides > 1);
  assert.equal(s.effects[1]!.effect, 6);
  assert.equal(s.effects[1]!.aura, 3);
});

test("the kit's spell_bonus_data rows: Fireball 1.0, Pyroblast 1.15 / 0.05, Living Bomb 0.2 per tick, its explosion 0.4", () => {
  assert.deepEqual([D.spellBonus[42833]!.direct, D.spellBonus[42891]!.direct, D.spellBonus[42891]!.dot, D.spellBonus[55360]!.dot, D.spellBonus[55362]!.direct], [1, 1.15, 0.05, 0.2, 0.4]);
});

test("every kit spell has its cast record and a name", () => {
  for (const id of [42833, 42891, 42859, 42873, 55360, 55362]) {
    assert.ok(D.spells[id]?.cast, `cast record of ${id}`);
    assert.ok(D.spells[id]!.name.length > 0, `name of ${id}`);
  }
  assert.deepEqual([42891, 42859, 42873, 55360].map((id) => D.spells[id]!.name), ["Pyroblast", "Scorch", "Fire Blast", "Living Bomb"]);
});
