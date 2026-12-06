// S7a1 Task 1: Stalorent's premade sheet (mod-playerbots' `disc pve`, PBC l.1996–1999), its talents' modifiers as the sheet reads them.
// The whole sheet against the reference server is tests/engine-sheet-parity.test.ts's `priest:healer` row (Paritypri).
import { test } from "node:test";
import assert from "node:assert/strict";
import { priestSheet } from "./priest-helpers.ts";

test("Inner Fire with Improved Inner Fire: spell power 120 × 1.45 = 174, armour 2440 × 1.45 (14771 ALL_EFFECTS +45 %)", () => {
  const s = priestSheet();
  const fire = s.auraEffects.filter((e) => e.spell === 48168);
  assert.ok(fire.some((e) => e.amount === 174), `Inner Fire's effects ${JSON.stringify(fire.map((e) => [e.aura, e.amount]))}`);
  assert.ok(fire.some((e) => e.amount === Math.trunc(2440 * 1.45)), `Inner Fire's effects ${JSON.stringify(fire.map((e) => [e.aura, e.amount]))}`);
});

test("Mental Strength +15 % intellect, Enlightenment +6 % spirit and +6 % spell haste, The Human Spirit +3 % spirit are on the sheet", () => {
  const s = priestSheet();
  for (const id of [18555, 34910, 20598]) assert.ok(s.auraEffects.some((e) => e.spell === id), `${id} on the sheet`);
});

test("Meditation: 50 % of the spirit regeneration while casting (14777, aura 134)", () => {
  const s = priestSheet();
  assert.equal(s.auraEffects.find((e) => e.spell === 14777 && e.aura === 134)?.amount, 50);
});
