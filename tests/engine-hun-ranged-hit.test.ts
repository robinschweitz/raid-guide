// S8a1 Task 3: a ranged weapon spell (Aimed Shot 49050) — RANGED_ATTACK (S l.629–640), its hit roll (U l.3362–3420: no dodge or parry),
// its crit (U l.8938–8975, l.9152–9156), its weapon damage (SE l.3545–3897 with UNIT_MOD_DAMAGE_RANGED), MeleeDamageBonusDone (U l.9993–10018).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spellInfo } from "../src/engine/spells/data.ts";
import { attackTypeOf, meleeSpellCritChance, meleeSpellHit, weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { drawFor, scripted, shareOf } from "./scripted-rng.ts";
import { hunterLab } from "./hunter-helpers.ts";

const AIMED = 49050;

test("Aimed Shot is RANGED_ATTACK", () => {
  assert.equal(attackTypeOf(spellInfo(AIMED)), 2);
});

test("Aimed Shot's damage: (k + int32(408 × 1.05)) × 1.12 Barrage, k on 2162–2435", () => {
  const l = hunterLab();
  const spell = spellInfo(AIMED);
  const at = (k: number) => weaponEffectDamage(l.world, l.hunter, l.dummy, spell, { spell: AIMED, applied: [] }, scripted([drawFor(2162, 2435, k)]));
  assert.equal(at(2162), 2900);
  assert.equal(at(2435), 3206);
});

test("the ranged hit table: never dodged or parried; the miss chance capped at 0 by 9.16 hit", () => {
  const l = hunterLab();
  const spell = spellInfo(AIMED);
  const result = (rng: ReturnType<typeof scripted>) => meleeSpellHit(l.world, rng, l.hunter, l.dummy, spell);
  assert.equal(shareOf(result, "hit"), 1);
});

test("the ranged crit reads the ranged crit percentage, not the melee one", () => {
  const l = hunterLab();
  const spell = spellInfo(AIMED);
  const sheet = l.hunter.sheet!;
  const before = meleeSpellCritChance(l.world, l.hunter, l.dummy, spell);
  // Moving the melee percentage leaves a ranged shot's chance alone; moving the ranged one moves it 1:1.
  l.hunter.sheet = { ...sheet, meleeCrit: sheet.meleeCrit + 10 };
  assert.ok(Math.abs(meleeSpellCritChance(l.world, l.hunter, l.dummy, spell) - before) < 1e-9);
  l.hunter.sheet = { ...sheet, rangedCrit: sheet.rangedCrit + 10 };
  assert.ok(Math.abs(meleeSpellCritChance(l.world, l.hunter, l.dummy, spell) - (before + 10)) < 1e-4);
});
