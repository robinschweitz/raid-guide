// S5a3 Task 10: the haste auras through the handlers (SAE l.4770–4857) and their group value (U l.4333–4355); MELEE_SLOW in the sheet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { handlerApplied } from "../src/engine/spells/stacking.ts";

test("handlerApplied: in one rule-3 group the larger replaces the smaller; a smaller or equal one after adds nothing (SAE l.4840–4857)", () => {
  // Frost Fever 55095 and Judgements of the Just 68055: MOD_MELEE_HASTE in group 1059 (rule 3).
  const ff = { spell: 55095, aura: 138, misc: 0, amount: -14 }, jotj = { spell: 68055, aura: 138, misc: 0, amount: -20 };
  assert.deepEqual(handlerApplied([ff, jotj]).map((e) => e.amount), [-20]);
  assert.deepEqual(handlerApplied([jotj, ff]).map((e) => e.amount), [-20]);
  // Outside any group each one applies.
  const it = { spell: 58578, aura: 138, misc: 0, amount: 20 };
  assert.deepEqual(handlerApplied([it, ff]).map((e) => e.amount), [20, -14]);
});

test("Improved Moonkin Form's MELEE_SLOW +3 speeds the casts: spell haste × 1.03 (HandleModCombatSpeedPct SAE l.4806–4828)", () => {
  const base = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [] });
  const imf = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [50172] });
  assert.ok(Math.abs((1 + imf.spellHaste / 100) / (1 + base.spellHaste / 100) - 1.03) < 1e-9);
  assert.ok(Math.abs((1 + imf.meleeHaste / 100) / (1 + base.meleeHaste / 100) - 1.03) < 1e-9);
});

test("Improved Icy Talons' MOD_MELEE_HASTE +20 shortens the Death Knight's swing (ApplyAttackTimePercentMod U l.13134–13151)", () => {
  const base = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false, buffs: [] });
  // A receiver holds the area effect 0 only (effect 1, MOD_MELEE_RANGED_HASTE +5 on TARGET_UNIT_CASTER, is the owner's).
  const iit = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false, buffs: [55610], buffMasks: { 55610: 0b1 } });
  assert.ok(iit.mainHand!.swing < base.mainHand!.swing);
  assert.ok(Math.abs(iit.mainHand!.swing - base.mainHand!.swing / 1.2) <= 2);
});

test("MELEE_SLOW of the received Improved Moonkin Form shortens the swing as well (HandleModCombatSpeedPct: all three attack times)", () => {
  const base = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false, buffs: [] });
  const imf = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false, buffs: [50172] });
  assert.ok(Math.abs(imf.mainHand!.swing - base.mainHand!.swing / 1.03) <= 2);
});
