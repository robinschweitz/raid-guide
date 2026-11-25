import { test } from "node:test";
import assert from "node:assert/strict";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { checkCritBuilt, critDoneChance } from "../src/engine/spells/rolls.ts";
import { defineSpellForTest, recordOf, spellInfo, type SpellRecord } from "../src/engine/spells/data.ts";
import { dkLab, dkSheet } from "./dk-helpers.ts";

const f = Math.fround;

test("the premade learns Will of the Necropolis's absorb 52286 from its talent and holds Rune Strike's 56816; not the talent 50150", () => {
  const sheet = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false });
  assert.ok(sheet.auras.includes(52286));
  assert.ok(sheet.auras.includes(56816));
  assert.ok(!sheet.auras.includes(50150));
});

test("PLAYER_SPELL_CRIT_PERCENTAGE1 + school (SS l.840–863): 0 for physical, the fire one is the sheet's spellCrit", () => {
  for (const [cls, role] of [["mage", "ranged"], ["deathknight", "tank"]] as const) {
    const sheet = sheetOf({ cls, role, race: 1, icc: false });
    assert.equal(sheet.spellCritBySchool[0], 0);
    assert.equal(sheet.spellCritBySchool[2], sheet.spellCrit);
  }
  // The premade has no MOD_SPELL_CRIT_CHANCE_SCHOOL aura: frost and shadow equal fire.
  const dk = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false });
  assert.equal(dk.spellCritBySchool[4], dk.spellCrit);
  assert.equal(dk.spellCritBySchool[5], dk.spellCrit);
});

test("a frost spell crits with the frost school's chance; checkCritBuilt lets magic schools other than fire through", (t) => {
  const { dk } = dkLab(() => null);
  const frost = 990901;
  t.after(defineSpellForTest(frost, { ...structuredClone(recordOf(42833)!), school: 16 } as SpellRecord));
  dk.sheet = { ...dk.sheet!, spellCritBySchool: dk.sheet!.spellCritBySchool.map((c, i) => (i === 4 ? 33 : c)) };
  checkCritBuilt(spellInfo(frost));
  // The base chance only: the premade holds no CRITICAL_CHANCE mod of family 3.
  assert.equal(critDoneChance(dk, spellInfo(frost)), f(33));
});

test("dkSheet is the full premade; with `keep` it keeps the auras asked for and leaves the rest of the procs and scripts out", () => {
  assert.ok(dkSheet().auras.includes(52286));
  assert.ok(!dkSheet([]).auras.includes(52286));
  assert.ok(dkSheet([52286]).auras.includes(52286));
});
