import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { AURA, OP } from "../src/engine/spells/mods.ts";
import { POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import { castSpeedOf, castTimeOf, spellPowerShare } from "../src/engine/spells/damage.ts";
import { defineSpellForTest, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casts, lab } from "./spell-helpers.ts";

test("Siphoned Power 71605: +1074 spell power for 20 s, in Fireball's spell power share (U l.8847–8856)", () => {
  const { world, mage, systems } = lab(() => null);
  const before = spellPowerShare(mage, spellInfo(42833), 0, "direct");
  castTriggered(world, mage, mage, 71605, 0);
  const coefficient = before / Math.trunc(mage.sheet!.spellPower);
  assert.ok(Math.abs(spellPowerShare(mage, spellInfo(42833), 0, "direct") - before - 1074 * coefficient) <= 1);
  run(world, 20_050, systems);
  assert.equal(spellPowerShare(mage, spellInfo(42833), 0, "direct"), before);
});

test("a passive MOD_DAMAGE_DONE aura counts once: the sheet's spell power holds it, the held auras add only theirs", () => {
  const { mage } = lab(() => null);
  const before = spellPowerShare(mage, spellInfo(42833), 0, "direct");
  // The same buff as a passive aura of the sheet: its spell power is in sheet.spellPower already (sheet.ts l.377).
  mage.sheet = { ...mage.sheet!, auraEffects: [...mage.sheet!.auraEffects, { spell: 71605, i: 0, aura: 13, amount: 1074, misc: 126, miscB: 0 }] };
  assert.equal(spellPowerShare(mage, spellInfo(42833), 0, "direct"), before);
});

test("a held aura's amount takes the caster's EFFECT1 spell mod at apply (CalculateAmount SAE l.456 → ApplyEffectModifiers U l.11396–11415)", (t) => {
  // Made up: a family-3 Siphoned Power and a passive family-3 +100 EFFECT1 mod on its class mask. The rule is AzerothCore's.
  const buff = recordOf(71605)!, mask: [number, number, number] = [0, 0, 0x40000000];
  t.after(defineSpellForTest(990011, { ...buff, family: 3, familyFlags: mask }));
  t.after(defineSpellForTest(990010, { ...buff, family: 3, effects: [{ ...buff.effects[0]!, aura: AURA.ADD_FLAT_MODIFIER, misc: OP.EFFECT1, points: 100, classMask: mask }] }));
  // Positive by _IsPositiveEffect: MOD_DAMAGE_DONE of a positive amount on the caster (SI l.3057–3262), as 71605.
  POSITIVITY_CHECKED.add(990011);
  t.after(() => { POSITIVITY_CHECKED.delete(990011); });
  const { world, mage } = lab(() => null);
  mage.sheet = { ...mage.sheet!, auraEffects: [...mage.sheet!.auraEffects, { spell: 990010, i: 0, aura: AURA.ADD_FLAT_MODIFIER, amount: 100, misc: OP.EFFECT1, miscB: 0 }] };
  const before = spellPowerShare(mage, spellInfo(42833), 0, "direct");
  castTriggered(world, mage, mage, 990011, 0);
  const held = mage.auras.find((a) => a.spell === 990011)!;
  assert.equal(held.amounts![0], 1074 + 100, "EFFECT1 on effect 0");
  assert.equal(held.amounts![1], 1074, "not on effect 1 (EFFECT2)");
  const coefficient = before / Math.trunc(mage.sheet.spellPower);
  assert.ok(Math.abs(spellPowerShare(mage, spellInfo(42833), 0, "direct") - before - 1174 * coefficient) <= 1);
});

test("Surge of Power 71601: Surging Power at once and every 2 s, up to 10 stacks of 105; it ends with Surge of Power (SAE l.1346–1366)", () => {
  const { world, mage, systems } = lab(() => null);
  const base = spellPowerShare(mage, spellInfo(42833), 0, "direct");
  castTriggered(world, mage, mage, 71601, 0);
  assert.equal(mage.auras.find((a) => a.spell === 71600)?.stacks ?? 1, 1);
  run(world, 18_050, systems);
  assert.equal(mage.auras.find((a) => a.spell === 71600)!.stacks, 10);
  const stacks = eventsOf(world.events, "aura").filter((e) => e.spell === 71600 && e.on).map((e) => e.stacks);
  assert.deepEqual(stacks, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], "an aura event for every stack");
  assert.deepEqual(mage.auras.find((a) => a.spell === 71600)!.amounts, { 0: 1050, 1: 1050 }, "the amounts times the stacks (SAE l.580)");
  // 10 × 105 spell power in the share.
  const coefficient = base / Math.trunc(mage.sheet!.spellPower);
  assert.ok(Math.abs(spellPowerShare(mage, spellInfo(42833), 0, "direct") - base - 1050 * coefficient) <= 1);
  run(world, 10_000, systems);
  // CleanupTriggeredSpells: 71601's effect 0 triggers 71600, whose duration is unlimited, and 71601 lasts 20 s, not its
  // amplitude of 2 s: 71600 goes with it, at the same ms (the reference capture: 42 of 43 removals within 3 ms).
  const off = (spell: number) => eventsOf(world.events, "aura").filter((e) => e.spell === spell && !e.on).map((e) => e.t);
  assert.ok(!mage.auras.some((a) => a.spell === 71601 || a.spell === 71600), "both ended");
  assert.deepEqual(off(71600), off(71601));
  assert.equal(off(71601).length, 1);
  assert.equal(spellPowerShare(mage, spellInfo(42833), 0, "direct"), base);
});

test("CleanupTriggeredSpells' exception: a periodic trigger that lasts exactly its amplitude leaves its unlimited trigger (SAE l.1359–1362)", (t) => {
  // Made up: Surge of Power lasting its amplitude, 2 s. The rule is AzerothCore's ("needed for spell 43680").
  const surge = recordOf(71601)!;
  t.after(defineSpellForTest(990021, { ...surge, cast: { ...surge.cast!, duration: 2000, maxDuration: 2000 } }));
  POSITIVITY_CHECKED.add(990021);
  t.after(() => { POSITIVITY_CHECKED.delete(990021); });
  const { world, mage, systems } = lab(() => null);
  castTriggered(world, mage, mage, 990021, 0);
  run(world, 5_000, systems);
  assert.ok(!mage.auras.some((a) => a.spell === 990021), "the short Surge ended");
  assert.ok(mage.auras.some((a) => a.spell === 71600), "its Surging Power stays");
});

test("Pushing the Limit 70753: cast speed × 100 / 112 for 5 s (U l.13153–13163)", () => {
  const { world, mage, systems } = lab(() => null);
  const speed = castSpeedOf(mage), time = castTimeOf(mage, spellInfo(42833));
  castTriggered(world, mage, mage, 70753, 0);
  assert.ok(Math.abs(castSpeedOf(mage) - Math.fround(speed * Math.fround(100 / 112))) < 1e-6);
  assert.ok(castTimeOf(mage, spellInfo(42833)) < time);
  run(world, 5_050, systems);
  assert.equal(castTimeOf(mage, spellInfo(42833)), time);
});

test("the trinkets proc in a fight: Dislodged Foreign Object at a cast (Surging Power stacks), the Phylactery on Pyroblast's ticks", () => {
  // Pyroblast: the Glyph of Fireball takes Fireball's DoT away (auras.ts applyAura), so its ticks are Pyroblast's.
  const { world, mage, systems } = lab(casts(42891), { seed: 5 });
  run(world, 300_000, systems);
  const on = (spell: number): number => eventsOf(world.events, "aura").filter((e) => e.spell === spell && e.on && e.unit === mage.id).length;
  assert.ok(on(71601) >= 1, "Surge of Power");
  assert.ok(on(71600) >= 2, "Surging Power and its stacks");
  assert.ok(on(71605) >= 1, "Siphoned Power");
  // The proc cooldowns: 45 s and 100 s (spell_proc).
  assert.ok(on(71601) <= Math.ceil(300_000 / 45_000), `${on(71601)} Surges`);
  assert.ok(on(71605) <= Math.ceil(300_000 / 100_000), `${on(71605)} Siphons`);
});
