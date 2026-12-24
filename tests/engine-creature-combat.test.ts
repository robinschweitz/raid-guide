// S2c1 Task 1: every module creature's combat data from creature_template (tools/character-data.ts), at each difficulty.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MODULE_ENTRIES } from "../src/engine/bosses/entries.ts";
import { creatureCombatOf } from "../src/engine/spells/data.ts";

/** The Mutated Abomination's model has a bounding radius of 0 in creature_model_info (its display's row; 24 Dec 2026). */
const NO_RADIUS = [37672];

test("every module entry has its combat data at every difficulty", () => {
  for (const entry of MODULE_ENTRIES) for (let d = 0; d < 4; d++) {
    const c = creatureCombatOf(entry, d);
    assert.ok(c.armor >= 0 && (c.boundingRadius > 0 || NO_RADIUS.includes(entry)) && c.type > 0, `${entry} difficulty ${d}`);
  }
});

test("the Heroic Training Dummy's export equals the values S1d wrote by hand", () => {
  // creature_template 31146: type_flags 4, type 9, flags_extra 0x40000; BaseArmor 10643 × ArmorModifier 1; BoundingRadius 0.75; basemana 0
  // for level 83 class 1 (S8a2 Task 15: GenerateMana).
  assert.deepEqual(creatureCombatOf(31146, 0), { worldBoss: true, type: 9, flagsExtra: 0x40000, armor: 10643, boundingRadius: 0.75, mana: 0 });
});

test("Lord Marrowgar and Deathbringer Saurfang are world bosses; a Cult Adherent is not", () => {
  assert.equal(creatureCombatOf(36612, 0).worldBoss, true);
  assert.equal(creatureCombatOf(37813, 0).worldBoss, true);
  assert.equal(creatureCombatOf(37949, 0).worldBoss, false);
});

test("a difficulty reads its own entry: Lord Marrowgar 25H is 37959 with CREATURE_FLAG_EXTRA_NO_PARRY_HASTEN", () => {
  // creature_template 37959 flags_extra 524297 = 0x80009 (0x8 NO_PARRY_HASTEN, CreatureData.h l.49); BoundingRadius 4.5 (model 31119).
  const c = creatureCombatOf(36612, 3);
  assert.equal(c.flagsExtra & 0x8, 0x8);
  assert.equal(c.boundingRadius, 4.5);
  // Coldflame 36672: model 11686 at DisplayScale 0.1, BoundingRadius 0.5 (Creature.cpp l.3599: × the scale, in float).
  assert.equal(creatureCombatOf(36672, 0).boundingRadius, Math.fround(Math.fround(0.5) * Math.fround(0.1)));
});

test("an entry outside the modules is an error", () => {
  assert.throws(() => creatureCombatOf(1, 0), /not in src\/engine\/bosses\/entries\.ts/);
});
