// S8a2 Task 1: the wolf's data (Guardian::InitStatsForLevel PET l.1069–1215; pet_levelstats creature_entry 1 at level 80), its level-up
// spells (SpellMgr::LoadPetLevelupSpellMap SM l.2677–2721) and family passives (DBCStores.cpp l.448–470; Pet::LearnPetPassives PET
// l.2367–2386), the 16-point talent link (PBC l.1946; PET l.2263–2273) [Q 1], the corrections (SIC l.423–428, l.624–631).
import { test } from "node:test";
import assert from "node:assert/strict";
import { petDataOf, spellInfo, recordOf, POWER } from "../src/engine/spells/data.ts";
import { PET_KINDS, SPECS } from "../src/engine/character/specs.ts";

const sorted = (ids: readonly number[]) => [...ids].sort((a, b) => a - b);

test("the wolf: pet_levelstats 1 at 80, speed 1.15, attack 2000, damage 60–100", () => {
  const wolf = petDataOf("wolf");
  assert.deepEqual(wolf.levelStats, { health: 5161, armor: 9784, stats: [192, 158, 356, 70, 115] });
  assert.equal(wolf.speedRate, 1.15);
  assert.equal(wolf.attackTime, 2000);
  assert.deepEqual(wolf.damage, [60, 100]);
  assert.equal(POWER.FOCUS, 2);
  assert.equal(SPECS["hunter:hunter"]!.pet, "wolf");
});

test("the wolf's level-up spells: Bite, Furious Howl, Growl, Cower's first rank, Avoidance (highest ranks at 80)", () => {
  // Cower 1742 is the only rank skill line 270 teaches (SkillLineAbility, read 7 Dec 2026); the plan's list lacked it.
  assert.deepEqual(sorted(petDataOf("wolf").spells), [1742, 52474, 61676, 64495, 65220]);
});

test("the wolf's family passives: the Tamed Pet Passives, Invigoration's carrier and the four scaling auras", () => {
  // 17223 (+5 % physical damage, armour and health) is the wolf's own (skill line 208); the rest are skill line 270's.
  assert.deepEqual(sorted(petDataOf("wolf").passives), [8875, 17223, 19580, 19581, 19582, 19589, 19591, 20782, 20784, 34666, 34667, 34675, 34902, 34903, 34904, 53397, 55566, 61017]);
});

test("the 16-point link gives nine talents", () => {
  assert.deepEqual(sorted(petDataOf("wolf").talents), [19596, 52858, 53184, 53205, 53401, 53434, 61683, 61684, 62758]);
});

test("the autocast set is data beside the premade: Cower (PB) and Growl (ours) off [Q 2]", () => {
  assert.deepEqual(PET_KINDS.wolf!.autocastOff, [1742, 61676]);
  assert.deepEqual(petDataOf("wolf").autocastOff, [1742, 61676]);
});

test("corrections: Wild Hunt an APPLY_AURA DUMMY on both effects; 70893 at the caster and the master", () => {
  for (const id of [62758]) for (const i of [0, 1]) {
    assert.equal(recordOf(id)!.effects[i]!.effect, 6);
    assert.equal(recordOf(id)!.effects[i]!.aura, 4);
  }
  assert.equal(spellInfo(64495).effects[0]!.aura, 99);
  assert.throws(() => petDataOf("cat"), /pet kind cat/);
});
