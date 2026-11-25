import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { defineSpellForTest, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { canCast, checkShapeshift } from "../src/engine/spells/castable.ts";
import { auraProductF } from "../src/engine/spells/mods.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { druidLab } from "./druid-helpers.ts";

test("Master Shapeshifter in Tree form: 48422, MOD_HEALING_DONE_PERCENT +4 (SAE l.1602–1607)", () => {
  const { druid } = druidLab();
  assert.ok(druid.sheet!.auras.includes(48422));
  assert.equal(druid.sheet!.auraEffects.find((e) => e.spell === 48422 && e.i === 0)!.amount, 4);
  assert.equal(auraProductF(druid, 136), Math.fround(1.04));
});

test("the sheet's healing power and armour in Tree form match the reference server (Improved Tree of Life 48537)", () => {
  const fx = JSON.parse(readFileSync("tests/fixtures/sheets/druid-healer.json", "utf8"));
  const sheet = sheetOf({ cls: "druid", role: "healer", race: 4, icc: false, buffs: fx.buffs, enhancements: false });
  assert.equal(sheet.healingPower, fx.stats.heal);
  assert.equal(sheet.armor, fx.stats.armor);
  // The reference server's buff list holds 48422 too: one entry, with the talent's amount.
  assert.equal(sheet.auraEffects.filter((e) => e.spell === 48422).length, 1);
  assert.equal(sheet.auraEffects.find((e) => e.spell === 48422)!.amount, 4);
});

test("CheckShapeshift in Tree of Life (form 2, a stance by its flags): Healing Touch and Nourish pass; a spell whose StancesNot holds the form fails", (t) => {
  for (const id of [48378, 50464, 48441, 53251, 22812, 2782, 17116, 29166]) assert.equal(checkShapeshift(spellInfo(id), 2), null, String(id));
  const r = structuredClone(recordOf(48378)!);
  t.after(defineSpellForTest(991301, { ...r, stancesNot: 0x2 }));
  assert.equal(checkShapeshift(spellInfo(991301), 2), "shapeshift");
  // Stances that leave out the form, without SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED (SI l.1503–1508): the stance's ONLY_SHAPESHIFT.
  t.after(defineSpellForTest(991302, { ...r, stances: 0x1 }));
  assert.equal(checkShapeshift(spellInfo(991302), 2), "shapeshift");
  // No form: Stances without the attribute fail (needs a shapeshift), none pass.
  assert.equal(checkShapeshift(spellInfo(991302), 0), "shapeshift");
  assert.equal(checkShapeshift(spellInfo(48378), 0), null);
});

test("planCast refuses a spell the caster's form forbids: \"shapeshift\" (CheckCast S l.5943–5967)", (t) => {
  const r = structuredClone(recordOf(48378)!);
  t.after(defineSpellForTest(991303, { ...r, stancesNot: 0x2 }));
  const { world, druid, tank } = druidLab(() => null, { enable: true });
  assert.equal(canCast(world, druid, { spell: 991303, target: tank.id }, 0), "shapeshift");
  assert.equal(canCast(world, druid, { spell: 48378, target: tank.id }, 0), null);
});
