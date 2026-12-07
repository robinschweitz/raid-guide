// S8a1 Task 7: the passive talents' effects on the shots, from their records (characters.json): crit, crit damage, cost.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spellInfo } from "../src/engine/spells/data.ts";
import { critFromSkillDiff, meleeSpellCritChance, meleeSpellDamageTaken } from "../src/engine/spells/melee.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { scripted } from "./scripted-rng.ts";
import { hunterLab } from "./hunter-helpers.ts";

const AIMED = 49050, STEADY = 49052, ARCANE = 49045, MULTI = 49048;
const f = Math.fround;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-4, `${a} vs ${b}`);

test("crit chances: Aimed and Multi-Shot + 12 (Improved Barrage); Steady and Arcane + 4 (Survival Instincts)", () => {
  const l = hunterLab();
  const base = f(l.hunter.sheet!.rangedCrit);
  const skill = critFromSkillDiff(l.world, l.hunter, l.dummy);
  near(meleeSpellCritChance(l.world, l.hunter, l.dummy, spellInfo(AIMED)), base + 12 + skill);
  near(meleeSpellCritChance(l.world, l.hunter, l.dummy, spellInfo(MULTI)), base + 12 + skill);
  near(meleeSpellCritChance(l.world, l.hunter, l.dummy, spellInfo(STEADY)), base + 4 + skill);
  near(meleeSpellCritChance(l.world, l.hunter, l.dummy, spellInfo(ARCANE)), base + 4 + skill);
});

test("a crit of Aimed Shot is × 2.4 before armour: Mortal Shots +30 % and Marked for Death's effect 1 +10 % on the bonus", () => {
  // The plan's × 2.3 left out Marked for Death 53246's effect 1, an unconditional PCT CRIT_DAMAGE_BONUS +10 on [0] 0x20800 (Aimed Shot's
  // 0x20000 among them, read from the export); only its effect 0 (the class script 7598) needs Hunter's Mark. The PCT mods add up
  // (Player::ApplySpellMod's totalmul, P l.10088–10092: additive but for DAMAGE and DOT), so the bonus is 1000 × 1.4.
  const l = hunterLab();
  const spell = { ...spellInfo(AIMED), school: 2 } as never; // a non-physical copy: no armour, no block roll
  const { damage } = meleeSpellDamageTaken(l.world, l.hunter, l.dummy, spell, 1000, true, scripted([]));
  assert.equal(damage, 2400);
});

test("Master Marksman: Aimed and Steady cost 75 % of their base", () => {
  const l = hunterLab();
  for (const id of [AIMED, STEADY]) {
    const s = spellInfo(id);
    const base = Math.trunc((s.cast.manaCostPct * l.hunter.sheet!.baseMana) / 100);
    assert.equal(powerCostOf(l.hunter, s), Math.trunc(f(base * f(0.75))));
  }
});
