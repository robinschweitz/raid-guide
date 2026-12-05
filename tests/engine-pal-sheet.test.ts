import { test } from "node:test";
import assert from "node:assert/strict";
import { palSheet } from "./paladin-helpers.ts";

test("Touched by the Light: spell power and healing from 60 % of strength (U l.8865 and l.9614; aura 174 and 175, MiscValueB 0 = strength)", () => {
  const s = palSheet();
  const str = s.stats[0]!;
  const tbtl = s.auraEffects.filter((e) => e.spell === 53592);
  assert.deepEqual(tbtl.filter((e) => e.aura === 174 || e.aura === 175).map((e) => e.amount).sort(), [60, 60]);
  // Both read the strength's 60 %, truncated (Unit::SpellBaseDamageBonusDone's int32(CalculatePct)).
  assert.ok(s.spellPower >= Math.trunc(str * 0.6), `spell power ${s.spellPower}, strength ${str}`);
  assert.ok(s.healingPower >= Math.trunc(str * 0.6), `healing ${s.healingPower}, strength ${str}`);
});

test("the shield: block from UpdateBlockPercentage (SS l.633–656), block value with Redoubt's +30 % (P l.5275–5282)", () => {
  const s = palSheet();
  assert.ok(s.block > 5, `block ${s.block}`);
  const redoubt = s.auraEffects.find((e) => e.spell === 20135 && e.i === 1)!;
  assert.equal(redoubt.amount, 30);
  assert.ok(s.blockValue > 0);
});

test("the Dwarf's Mace Specialization counts with the Cudgel (RACIALS 59224: +5 expertise with maces)", () => {
  const s = palSheet();
  assert.ok(s.auraEffects.some((e) => e.spell === 59224));
});
