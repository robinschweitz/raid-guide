// S8a2 Task 3: the wolf's sheet (SS l.1189–1400; PET l.1069–1215) and the hunter's scaling (HUN l.172–302; SG l.520–600).
// Ocnan's lab sheet: stamina 1733, armour 14163, RAP 5576, ranged hit 9.1604. The wolf's own passives count: the Tamed Pet Passive
// 17223 (+5 % physical damage, armour BASE_PCT and health TOTAL_PCT), Spiked Collar r3 (+9 % physical), Spider's Bite r3 (+9 % crit),
// Cobra Reflexes r2 (+30 % attack speed), Wild Hunt r1 (+20 % stamina share, +15 % AP and spell damage share).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { addPct } from "../src/engine/spells/mods.ts";
import { hunterLab } from "./hunter-helpers.ts";

const f = Math.fround;

test("the wolf's stats from Ocnan's", () => {
  const s = hunterLab(() => null, { pet: true }).pet!.sheet!;
  // Stamina 356 + CalculatePct(1733, AddPct(45, 20) = 54) = 356 + 935.
  assert.deepEqual(s.stats, [192, 158, 1291, 70, 115]);
  // (5161 + 935 × 10) × 1.05 (17223's MOD_INCREASE_HEALTH_PERCENT).
  assert.equal(s.maxHealth, Math.trunc(f(f(5161 + 9350) * f(1.05))));
  assert.equal(s.maxHealth, 15236);
  // 9784 × 1.05 (17223's MOD_BASE_RESISTANCE_PCT) + CalculatePct(14219, 35) = 4976 (34904's armour; the hunter's with
  // his gun's ArmorDamageModifier, Player::_ApplyItemBonuses P l.7053–7055).
  assert.equal(s.armor, 15249);
  // 2 × 192 − 20 = 364 base; CalculatePct(5576, AddPct(22, 15) = 25) = 1394 mods.
  assert.deepEqual(s.attackPowerFields, { base: 364, mods: 1394, multiplier: 0 });
  assert.equal(s.attackPower, 1758);
  // CalculatePct(5576, 12.87f AddPct 15 = 14.8005f): the magic schools' MOD_DAMAGE_DONE (misc 126).
  assert.equal(s.spellPower, 825);
  // 61017: m_modRangedHitChance / 8 × 8, × 17, × 26.
  assert.equal(s.meleeHit, 9);
  assert.equal(s.spellHit, 19);
  assert.equal(s.expertise, 29);
  // A creature's crit: 5 + 9 (Spider's Bite, MOD_WEAPON_CRIT_PERCENT).
  assert.equal(s.meleeCrit, 14);
  const w = s.mainHand!;
  const pct = addPct(addPct(1, 5), 9);
  assert.equal(w.totalPct, pct);
  const base = f(f(1758 / 14) * f(2000 / 1000));
  assert.equal(w.minDamage, f(f(f(base + 60) * pct) * f(1.25)));
  assert.equal(w.maxDamage, f(f(f(base + 100) * pct) * f(1.25)));
  // Cobra Reflexes: the swing 2000 × 100 / 130, GetAttackTime unhasted.
  assert.equal(w.attackTime, 2000);
  assert.equal(w.swing, 1538);
  // Dodge 5, block 5, parry 0 for a beast (U l.3547–3633).
  assert.deepEqual([s.dodge, s.parry, s.block], [5, 0, 5]);
});

test("the scaling follows the hunter every 2 s: +1000 RAP → +250 AP, at 2000 ms and not before", () => {
  const l = hunterLab(() => null, { pet: true, enable: true, autocast: false });
  // Focused Fire's area application (S8a2 Task 10) reaches Ocnan at the first map and folds his sheet again (character/held.ts): the
  // test's change comes after it.
  run(l.world, 50, l.systems);
  const o = l.hunter.sheet!;
  l.hunter.sheet = { ...o, rangedAttackPowerFields: { ...o.rangedAttackPowerFields, mods: o.rangedAttackPowerFields.mods + 1000 } };
  run(l.world, 1900, l.systems);
  assert.equal(l.pet!.sheet!.attackPower, 1758);
  run(l.world, 100, l.systems);
  // CalculatePct(6576, 25) = 1644.
  assert.equal(l.pet!.sheet!.attackPower, 364 + 1644);
});

test("a stamina change keeps the wolf's health, capped at the new maximum (HUN l.255–271)", () => {
  const l = hunterLab(() => null, { pet: true, enable: true });
  const o = l.hunter.sheet!;
  const before = l.pet!.maxHp;
  l.pet!.hp = before - 1000;
  l.hunter.sheet = { ...o, staminaParts: { ...o.staminaParts, total: o.staminaParts.total + 1000 } };
  run(l.world, 2050, l.systems);
  assert.ok(l.pet!.maxHp > before);
  assert.equal(l.pet!.hp, before - 1000);
});
