import { test } from "node:test";
import assert from "node:assert/strict";
import { sheetOf, totalAttackPower, weaponDamageRange } from "../src/engine/character/sheet.ts";

const f = Math.fround;
const dk = () => sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false, enhancements: false });

test("the Death Knight tank's main hand: Quel'Delar 769–1155, 3.6 s, physical, two-handed; no off-hand weapon", () => {
  const s = dk();
  const w = s.mainHand!;
  assert.deepEqual([w.entry, w.min, w.max, w.delay, w.school, w.inventoryType], [50048, 769, 1155, 3600, 1, 17]);
  assert.equal(s.offHand, null);
  // Two-Handed Weapon Specialization 55108: MOD_DAMAGE_PERCENT_DONE +4 physical with a two-handed weapon, TOTAL_PCT.
  assert.equal(w.totalPct, f(1.04));
  assert.equal(w.totalValue, 0);
});

test("the damage range is CalculateMinMaxDamage's: ((weapon + AP / 14 × GetAttackTime / 1000) × 1 + TOTAL_VALUE) × TOTAL_PCT", () => {
  const s = dk();
  const w = s.mainHand!;
  const base = f(f(totalAttackPower(s) / 14) * f(w.attackTime / 1000));
  assert.equal(w.minDamage, f(f(f(769 + base) + w.totalValue) * w.totalPct));
  assert.equal(w.maxDamage, f(f(f(1155 + base) + w.totalValue) * w.totalPct));
  assert.deepEqual(weaponDamageRange(s, w, f(w.attackTime / 1000), true), [w.minDamage, w.maxDamage]);
  // Without TOTAL_PCT (a non-physical weapon spell, SE l.3840–3843): the same range unscaled.
  assert.equal(weaponDamageRange(s, w, f(3.3), false)[0], f(f(769 + f(f(totalAttackPower(s) / 14) * f(3.3))) + w.totalValue));
});

test("the swing: melee haste shortens it (int32(GetAttackTime × m_modAttackSpeedPct)); GetAttackTime is the weapon's speed after the float round trip", () => {
  const w = dk().mainHand!;
  assert.ok(w.speedPct < 1, "the premade's haste rating hastes it");
  assert.ok(w.attackTime === 3600 || w.attackTime === 3599, `GetAttackTime ${w.attackTime}`);
  assert.equal(w.swing, Math.trunc(f(w.attackTime * w.speedPct)));
});

test("expertise: m_Expertise is a float (rating + MOD_EXPERTISE that fits the weapon); PLAYER_EXPERTISE is its int32", () => {
  const s = dk();
  assert.equal(s.expertise, Math.trunc(s.meleeExpertise[0]));
  assert.ok(s.meleeExpertise[0] > s.expertise, "the rating's fraction is kept");
});

test("weapon skill 400 at level 80 (0 for the empty off hand), armour penetration from the rating, runic power ×10 up to 1000", () => {
  const s = dk();
  // GetWeaponSkillValue returns 0 for an off hand without a weapon (U l.3714–3716): the two-hander leaves it empty.
  assert.deepEqual(s.weaponSkill, [400, 0, 0]);
  assert.ok(s.armorPenetration >= 0);
  assert.equal(s.maxRunicPower, 1000);
  assert.equal(sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false }).maxRunicPower, 0);
});
