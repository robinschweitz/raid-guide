// S2c1 Task 12, step 0: a rating aura held in the fight changes the player's avoidance through the sheet's own StatSystem
// path (spells/avoidance.ts: the aura as one more buff of sheetOf, UpdateDodgePercentage SS l.799–837 with its diminishing return).
import { test } from "node:test";
import assert from "node:assert/strict";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { avoidanceSheet } from "../src/engine/spells/avoidance.ts";
import { creatureTable } from "../src/engine/spells/melee.ts";
import { rollMelee } from "../src/engine/combat.ts";
import { dkLab } from "./dk-helpers.ts";

/** Precognition 71229: MOD_RATING of CR_DODGE (misc 4), 15 s, the Runestrike relic 71228's proc. */
const PRECOGNITION = 71229;

test("no held rating: the unit's own sheet", () => {
  const { dk } = dkLab();
  assert.equal(avoidanceSheet(dk), dk.sheet);
});

test("Precognition 71229 held: the dodge of sheetOf with it as a buff (the rating diminished), the parry and defence unchanged", () => {
  const { dk } = dkLab();
  const sheet = dk.sheet!;
  dk.auras.push({ spell: PRECOGNITION, source: dk.id, since: 0, until: 15000 });
  const held = avoidanceSheet(dk);
  const expected = sheetOf({ ...sheet.input, buffs: [...sheet.input.buffs!, PRECOGNITION] });
  assert.equal(held.realDodge, expected.realDodge);
  assert.ok(held.realDodge > sheet.realDodge, `${held.realDodge} > ${sheet.realDodge}`);
  // Less than the rating's undiminished percent: the diminishing return is applied (DODGE_CAP 88.129021 for a DK).
  const amount = expected.auraEffects.find((e) => e.spell === PRECOGNITION)!.amount;
  const undiminished = expected.dodge - sheet.dodge;
  assert.ok(held.realDodge - sheet.realDodge < undiminished, `${held.realDodge - sheet.realDodge} < ${undiminished} (${amount} rating)`);
  assert.equal(held.realParry, sheet.realParry);
  assert.equal(held.defense, sheet.defense);
  assert.equal(held.missFromDefense, sheet.missFromDefense);
});

test("the creature table reads it: the dummy's swing at Valdris has the larger dodge band", () => {
  const { world, dk, dummy } = dkLab();
  const before = creatureTable(world, dummy, dk, 0).dodge;
  dk.auras.push({ spell: PRECOGNITION, source: dk.id, since: 0, until: 15000 });
  const after = creatureTable(world, dummy, dk, 0).dodge;
  assert.equal(after - before, Math.trunc(Math.fround(Math.fround(avoidanceSheet(dk).realDodge) * 100)) - Math.trunc(Math.fround(Math.fround(dk.sheet!.realDodge) * 100)));
  assert.ok(after > before);
});

test("errors: another held amount (stacks, a caster's mods); a sheet changed from its input's", () => {
  const { dk } = dkLab();
  dk.auras.push({ spell: PRECOGNITION, source: dk.id, since: 0, until: 15000, amounts: { 0: 1000 } });
  assert.throws(() => avoidanceSheet(dk), /holds 1000/);
  dk.auras[dk.auras.length - 1] = { spell: PRECOGNITION, source: dk.id, since: 0, until: 15000 };
  dk.sheet = { ...dk.sheet!, realDodge: dk.sheet!.realDodge + 1 };
  assert.throws(() => avoidanceSheet(dk), /not its input's/);
});

test("two stacks: the folded buff holds twice the amount (AuraEffect::CalculateAmount, SAE l.580), more dodge than one", () => {
  const { dk } = dkLab();
  dk.auras.push({ spell: PRECOGNITION, source: dk.id, since: 0, until: 15000 });
  const one = avoidanceSheet(dk);
  dk.auras[dk.auras.length - 1] = { spell: PRECOGNITION, source: dk.id, since: 0, until: 15000, stacks: 2 };
  const two = avoidanceSheet(dk);
  const amountOf = (s: typeof one) => s.auraEffects.find((e) => e.spell === PRECOGNITION)!.amount;
  assert.equal(amountOf(two), 2 * amountOf(one));
  assert.ok(two.realDodge > one.realDodge);
});

test("a charmed player's [I] swing (combat.ts rollMelee) at a victim holding Precognition rolls on the folded sheet, no error", () => {
  const { world, dk, dummy } = dkLab();
  dk.auras.push({ spell: PRECOGNITION, source: dk.id, since: 0, until: 15000 });
  // The dummy stands in for the charmed player: rollMelee reads only the attacker's level.
  assert.doesNotThrow(() => { for (let i = 0; i < 50; i++) rollMelee(world, dummy, dk); });
});
