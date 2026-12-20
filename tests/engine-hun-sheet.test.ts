// S8a1 Task 2: the ranged weapon with ammunition (SS l.544–618, P l.7860–7882), the ranged attack time (U l.13136–13152, P l.5448–5475),
// weapon crit per attack type (P l.7249–7275) [Q 3], the ranged weapon skill (U l.3707–3745).
import { test } from "node:test";
import assert from "node:assert/strict";
import { weaponDamageRange } from "../src/engine/character/sheet.ts";
import { hunterSheet } from "./hunter-helpers.ts";

const f = Math.fround;

test("Fal'inrush in the ranged slot: 688–948, 3000 ms, ammo 91.5, × 1.05 (Ranged Weapon Specialization)", () => {
  const s = hunterSheet();
  const w = s.ranged!;
  assert.equal(w.entry, 49981);
  assert.deepEqual([w.min, w.max, w.delay, w.ammoDps], [688, 948, 3000, 91.5]);
  assert.equal(w.totalPct, f(1.05));
  assert.equal(w.attackTime, 3000);
  // 169 haste rating and Advantaged State 34082's 15 %: m_modAttackSpeedPct = f(100 / (100 + rating%)) × f(100 / 115); the swing int32(3000 × pct),
  // the reference server's 2480 (tests/fixtures/kits/hunter-hunter.json rangedAttackTime).
  assert.equal(s.ratings[18], 169);
  assert.ok(Math.abs(s.rangedHaste - 20.927) < 0.01, `${s.rangedHaste}`);
  assert.equal(w.swing, Math.trunc(f(3000 * w.speedPct)));
  assert.equal(w.swing, 2480, "int32(3000 × 100 / 105.154 × 100 / 115)");
});

test("the ranged damage range: AP / 14 × speed and ammo × speed on the weapon (unnormalized 3.0, normalized 2.8)", () => {
  const s = hunterSheet();
  const ranged = { attackPowerFields: s.rangedAttackPowerFields };
  assert.equal(s.rangedAttackPower, 5576);
  const [min3, max3] = weaponDamageRange(ranged, s.ranged!, f(3), true);
  assert.equal(Math.trunc(min3), 2265);
  assert.equal(Math.trunc(max3), 2538);
  const [min28, max28] = weaponDamageRange(ranged, s.ranged!, f(2.8), true);
  assert.equal(Math.trunc(min28), 2162);
  assert.equal(Math.trunc(max28), 2435);
  // The sheet's UNIT_FIELD_MINRANGEDDAMAGE / MAXRANGEDDAMAGE: the unnormalized range (UpdateDamagePhysical(RANGED_ATTACK)).
  assert.equal(Math.trunc(s.ranged!.minDamage), 2265);
});

test("the melee hands keep their ranges (no ammo)", () => {
  const s = hunterSheet();
  assert.equal(s.mainHand!.ammoDps, 0);
});

test("Lethal Shots fits the crossbow only: ranged crit 49.97, melee crit 44.97", () => {
  const s = hunterSheet();
  assert.ok(Math.abs(s.rangedCrit - 49.970213) < 1e-3, `${s.rangedCrit}`);
  assert.ok(Math.abs(s.meleeCrit - 44.970213) < 1e-3, `${s.meleeCrit}`);
});

test("the ranged weapon skill: 400 + the ratings (none on the premade)", () => {
  assert.equal(hunterSheet().weaponSkill[2], 400);
});
