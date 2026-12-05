// S5a1 Task 2: SpellInfo::LoadSpellSpecific (SI l.2080–2253) and the exclusivity tests (SI l.1405–1466).
import { test } from "node:test";
import assert from "node:assert/strict";
import { firstRankOf, recordOf } from "../src/engine/spells/data.ts";
import { SPELL_SPECIFIC, exclusiveBySpecific, exclusiveBySpecificPerCaster, spellSpecificOf } from "../src/engine/spells/spellSpecific.ts";

const of = (id: number) => spellSpecificOf({ id, firstRank: firstRankOf(id), ...recordOf(id)! });
const none = [0, 0, 0, 0, 0, 0, 0];

test("the enum is SpellInfo.h's (l.149–172): HAND 27, PRIEST_DIVINE_SPIRIT 26", () => {
  assert.equal(SPELL_SPECIFIC.PRIEST_DIVINE_SPIRIT, 26);
  assert.equal(SPELL_SPECIFIC.HAND, 27);
});

test("by family: a paladin aura, Arcane Brilliance, Prayer of Spirit, a presence", () => {
  assert.equal(of(48942), SPELL_SPECIFIC.AURA);
  assert.equal(of(43002), SPELL_SPECIFIC.MAGE_ARCANE_BRILLANCE);
  assert.equal(of(48074), SPELL_SPECIFIC.PRIEST_DIVINE_SPIRIT);
  assert.equal(of(48263), SPELL_SPECIFIC.PRESENCE);
  assert.equal(of(43046), SPELL_SPECIFIC.MAGE_ARMOR, "Molten Armor");
  assert.equal(of(48470), SPELL_SPECIFIC.NORMAL, "Gift of the Wild has none");
});

test("a warlock curse by Dispel, a hunter aspect by any word of HasFlag (Util.h flag96, l.459–462)", () => {
  assert.equal(spellSpecificOf({ id: 1, firstRank: 1, family: 5, familyFlags: [0, 0, 0], dispel: 2, attributesEx: none, effects: [] }), SPELL_SPECIFIC.CURSE);
  assert.equal(spellSpecificOf({ id: 1, firstRank: 1, family: 9, familyFlags: [0, 0, 0x1000], dispel: 0, attributesEx: none, effects: [] }), SPELL_SPECIFIC.ASPECT);
  assert.equal(of(61847), SPELL_SPECIFIC.ASPECT, "Aspect of the Dragonhawk");
});

test("a shaman shield by family flags word 0 0x400 needs SPELL_ATTR1_NO_THREAT (SI l.2215–2218)", () => {
  const shield = (ex1: number) => spellSpecificOf({ id: 1, firstRank: 1, family: 11, familyFlags: [0x400, 0, 0], dispel: 0, attributesEx: [ex1, 0, 0, 0, 0, 0, 0], effects: [] });
  assert.equal(shield(0x400), SPELL_SPECIFIC.ELEMENTAL_SHIELD);
  assert.equal(shield(0), SPELL_SPECIFIC.NORMAL);
});

test("exclusive by specific (SI l.1405–1445) for any caster; per caster (SI l.1447–1466) for auras, curses, judgements", () => {
  assert.ok(exclusiveBySpecific(SPELL_SPECIFIC.PRESENCE, SPELL_SPECIFIC.PRESENCE));
  assert.ok(!exclusiveBySpecific(SPELL_SPECIFIC.AURA, SPELL_SPECIFIC.AURA), "two paladins' auras stack");
  assert.ok(exclusiveBySpecificPerCaster(SPELL_SPECIFIC.AURA, SPELL_SPECIFIC.AURA), "one aura per paladin");
  assert.ok(exclusiveBySpecificPerCaster(SPELL_SPECIFIC.CURSE, SPELL_SPECIFIC.CURSE), "one curse per warlock");
  assert.ok(!exclusiveBySpecificPerCaster(SPELL_SPECIFIC.NORMAL, SPELL_SPECIFIC.NORMAL));
});

test("a family-0 regen aura or scroll needs AuraInterruptFlags, which the export lacks: an error (SI l.2084–2135)", () => {
  assert.throws(() => spellSpecificOf({ id: 1, firstRank: 1, family: 0, familyFlags: [0, 0, 0], dispel: 0, attributesEx: none, effects: [{ i: 0, effect: 6, aura: 84 }] }), /AuraInterruptFlags/);
  assert.throws(() => spellSpecificOf({ id: 33077, firstRank: 8099, family: 0, familyFlags: [0, 0, 0], dispel: 0, attributesEx: none, effects: [] }), /AuraInterruptFlags/, "a scroll by its first rank");
  assert.throws(() => spellSpecificOf({ id: 1, family: 0, familyFlags: [0, 0, 0], dispel: 0, attributesEx: none, effects: [] }), /first rank/);
  assert.equal(spellSpecificOf({ id: 1, firstRank: 1, family: 0, familyFlags: [0, 0, 0], dispel: 0, attributesEx: none, effects: [{ i: 0, effect: 6, aura: 29 }] }), SPELL_SPECIFIC.NORMAL);
});
