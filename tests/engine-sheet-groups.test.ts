// S5a2 Task 6: rule 3 (SPELL_GROUP_STACK_RULE_EXCLUSIVE_SAME_EFFECT) in the sheet's sums and the runner's (U l.5998–6051).
import { test } from "node:test";
import assert from "node:assert/strict";
import { sheetOf, castAmounts } from "../src/engine/character/sheet.ts";
import { totalModifier, totalMultiplier, handlerGroupValue } from "../src/engine/spells/stacking.ts";
import { addPct } from "../src/engine/spells/mods.ts";

test("GetTotalAuraModifier: one rule-3 group counts its largest amount once; others add (U l.5998–6024)", () => {
  // Earth and Moon 60433 (+13, 1101) and Curse of the Elements' rank 1 1490 (1101): the larger counts. Savage Combat 58683 (1108, rule 4) adds.
  const effects = [{ spell: 60433, aura: 87, misc: 126, amount: 13 }, { spell: 1490, aura: 87, misc: 126, amount: 6 }, { spell: 58683, aura: 87, misc: 1, amount: 4 }];
  assert.equal(totalModifier(effects), 13 + 4);
});

test("GetTotalAuraMultiplier: the ungrouped ones in order, then each group's largest, groups ascending (U l.6026–6051)", () => {
  const effects = [{ spell: 60433, aura: 87, misc: 126, amount: 13 }, { spell: 1490, aura: 87, misc: 126, amount: 6 }, { spell: 58683, aura: 87, misc: 1, amount: 4 }];
  const f = Math.fround;
  assert.equal(totalMultiplier(effects, (m, a) => addPct(m, a), f(1)), addPct(addPct(f(1), 4), 13));
});

test("a negative group member: the largest by absolute value (SM l.812–816)", () => {
  assert.equal(totalModifier([{ spell: 55095, aura: 138, misc: 0, amount: -14 }, { spell: 68055, aura: 138, misc: 0, amount: -20 }]), -20);
});

test("the sheet: Arcane Brilliance and Fel Intelligence (1124) give the larger intellect, not both (HandleAuraModStat SAE l.4237)", () => {
  const base = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [] });
  const ab = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [43002] });
  const both = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [43002, 57567] });
  assert.ok(ab.stats[3]! > base.stats[3]!);
  assert.equal(both.stats[3], ab.stats[3], "Arcane Brilliance's 60 beats Fel Intelligence's 48");
  assert.ok(both.stats[4]! > ab.stats[4]!, "Fel Intelligence's spirit (1125) has no partner here and counts");
});

test("the four handlers find the other auras by their first rank (U l.4345 through SM l.728–743): a higher rank is found", () => {
  // 1059 lists Frost Fever 55095 and Judgements of the Just 68055 by id: found.
  assert.equal(handlerGroupValue({ spell: 68055, aura: 138, misc: 0 }, [{ spell: 55095, aura: 138, misc: 0, amount: -14 }]), -14);
  assert.equal(handlerGroupValue({ spell: 60433, aura: 87, misc: 126 }, [{ spell: 60433, aura: 87, misc: 126, amount: 13 }]), 0, "itself is skipped");
  // Infected Wounds' rank 3 58181 is listed in 1059 by its first rank 58179 only. IsSpellMemberOfSpellGroup (SM l.734–743) goes through
  // GetSpellSpellGroupMapBounds, which takes GetFirstSpellInChain (SM l.728–732): it is found, so the plan's own-id quirk does not exist.
  assert.equal(handlerGroupValue({ spell: 68055, aura: 138, misc: 0 }, [{ spell: 58181, aura: 138, misc: 0, amount: -20 }]), -20);
  // MOD_STAT checks the misc value (SAE l.4237: checkMiscValue true).
  assert.equal(handlerGroupValue({ spell: 43002, aura: 29, misc: 3 }, [{ spell: 57567, aura: 29, misc: 4, amount: 64 }], true), 0);
  assert.equal(handlerGroupValue({ spell: 43002, aura: 29, misc: 3 }, [{ spell: 57567, aura: 29, misc: 3, amount: 48 }], true), 48);
});

// S5a2 Task 7: a caster's amounts and an area aura's effects in range.
test("castAmounts: a buff's amounts with its caster's spell mods (CalcValue SI l.409–470): Improved Mark of the Wild on Gift of the Wild", () => {
  const druid = sheetOf({ cls: "druid", role: "healer", race: 4, icc: false, buffs: [] });
  const mage = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [] });
  const byDruid = castAmounts(druid, 48470), byMage = castAmounts(mage, 48470);
  assert.equal(byMage[1], 37, "the DBC's amount without a mod");
  assert.ok(byDruid[1]! > byMage[1]!, "the druid's talent raises the all-stats effect");
});

test("castAmounts of a debuff with a per-level part: Vindication's −46 − 8.8 a level above max(BaseLevel, SpellLevel) (CalcValue SI l.415–427)", () => {
  const paladin = sheetOf({ cls: "paladin", role: "tank", race: 1, icc: false, buffs: [] });
  // Level 80 is MaxLevel 80; less max(20, 20): int32(60 × −8.8f) = −528.
  assert.equal(castAmounts(paladin, 26017)[0], -46 - 528);
  // Improved Faerie Fire (Yegos's talent 33602: ADD_FLAT_MODIFIER on EFFECT3, +3) raises Faerie Fire's spell hit effect, its index 2:
  // the stronger application [Fable, 2 Dec 2026, decision 7].
  const balance = sheetOf({ cls: "druid", role: "ranged", race: 4, icc: false, buffs: [] }), resto = sheetOf({ cls: "druid", role: "healer", race: 4, icc: false, buffs: [] });
  assert.ok(Math.abs(castAmounts(balance, 770)[2]!) > Math.abs(castAmounts(resto, 770)[2]!));
});

test("buffAmounts replace the receiver's own modded amount; buffMasks keep only the effects in range", () => {
  const plain = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [48470] });
  const given = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [48470], buffAmounts: { 48470: { 0: 1050, 1: 52, 2: 75 } } });
  assert.ok(given.stats[3]! > plain.stats[3]!);
  const near = sheetOf({ cls: "rogue", role: "melee", race: 1, icc: false, buffs: [19506] });
  const far = sheetOf({ cls: "rogue", role: "melee", race: 1, icc: false, buffs: [19506], buffMasks: { 19506: 0b01 } });
  assert.ok(far.attackPower < near.attackPower, "beyond 45 yd Trueshot Aura's melee attack power (effect 1) is not received");
});

test("the sheet keeps its spell modifiers (Sheet.spellMods), as castAmounts reads them", () => {
  const s = sheetOf({ cls: "druid", role: "healer", race: 4, icc: false, buffs: [] });
  assert.ok(s.spellMods.some((m) => m.aura === 108 || m.aura === 107));
});
