import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { casterView } from "../src/engine/spells/view.ts";
import { defineSpellForTest, POWER, recordOf, spellInfo, type SpellRecord } from "../src/engine/spells/data.ts";
import { baseCooldown, checkRuneCost, convertRune, exitCombat, graceOf, RUNE, runeJustUsed, takeRunePower } from "../src/engine/spells/runes.ts";
import { dkLab } from "./dk-helpers.ts";
import type { TestContext } from "node:test";

// A made-up rune spell on Fireball's record: only its cost is the test's (the rules under test are AzerothCore's).
function runeSpell(t: TestContext, id: number, runeCost: [number, number, number, number]) {
  const fireball = recordOf(42833)!;
  t.after(defineSpellForTest(id, { ...fireball, family: 15, familyFlags: [0, 0, 0], cast: { ...fireball.cast!, powerType: POWER.RUNE, manaCost: 0, manaCostPct: 0, castTime: 0, runeCost } } as SpellRecord));
  return spellInfo(id);
}
function lab(inCombat = true) {
  const l = dkLab(() => null, { enable: true });
  if (!inCombat) l.world.combatStart = null;
  return { ...l, state: casterState(l.dk)!, runes: casterState(l.dk)!.runes! };
}

test("six ready runes in AzerothCore's slot order: blood, blood, unholy, unholy, frost, frost (P l.13819–13827); runic power from 0 to 1000", () => {
  const { dk, runes } = lab();
  assert.deepEqual(runes.runes.map((r) => [r.base, r.type, r.readyAt]), [[0, 0, 0], [0, 0, 0], [1, 1, 0], [1, 1, 0], [2, 2, 0], [2, 2, 0]]);
  assert.deepEqual([dk.power, dk.maxPower], [0, 1000]);
});

test("a blood rune spell takes the ready blood slots in index order; a third is refused; a hit gives its runic power", (t) => {
  const { world, dk, state, runes } = lab();
  const s = runeSpell(t, 990701, [1, 0, 0, 100]);
  takeRunePower(world, dk, state, s, true, 0);
  assert.deepEqual(runes.runes.map((r) => r.readyAt), [10_000, 0, 0, 0, 0, 0]);
  takeRunePower(world, dk, state, s, true, 0);
  assert.equal(runes.runes[1]!.readyAt, 10_000);
  assert.equal(checkRuneCost(dk, runes, s, 0), false);
  assert.equal(dk.power, 200);
});

test("grace: a rune off cooldown in combat for 1 s comes back 751 ms sooner; at most 2 250 sooner (P l.1815–1833, l.13742–13757)", (t) => {
  const { world, dk, state, runes } = lab();
  const s = runeSpell(t, 990702, [1, 0, 0, 0]);
  takeRunePower(world, dk, state, s, true, 0);
  // The first use: the rune never came off a cooldown, so no grace.
  assert.equal(runes.runes[0]!.readyAt, 10_000);
  takeRunePower(world, dk, state, s, true, 0);
  takeRunePower(world, dk, state, s, true, 11_000);
  // Grace 1 at 10 000, 1 001 at 11 000: 10 000 − 751.
  assert.equal(runes.runes[0]!.readyAt, 11_000 + 9249);
  // Slot 0 again (index order): its grace is capped at 2 500 by 30 000: 10 000 − 2 250.
  takeRunePower(world, dk, state, s, true, 30_000);
  assert.equal(runes.runes[0]!.readyAt, 30_000 + 7750);
});

test("out of combat no grace starts; leaving combat clears it (AtExitCombat PU l.1571–1578); haste never changes a rune", (t) => {
  const out = lab(false);
  const s = runeSpell(t, 990703, [1, 0, 0, 0]);
  takeRunePower(out.world, out.dk, out.state, s, true, 0);
  takeRunePower(out.world, out.dk, out.state, s, true, 12_000);
  assert.equal(out.runes.runes[0]!.readyAt, 22_000);
  const inside = lab();
  takeRunePower(inside.world, inside.dk, inside.state, s, true, 0);
  assert.equal(graceOf(inside.world, inside.runes.runes[0]!, 12_000), 2001);
  exitCombat(inside.runes, 12_000);
  inside.world.combatStart = null;
  assert.equal(graceOf(inside.world, inside.runes.runes[0]!, 12_000), 0);
  inside.dk.sheet = { ...inside.dk.sheet!, meleeHaste: 50, spellHaste: 50 };
  assert.equal(baseCooldown(inside.dk, inside.runes.runes[0]!, 0), 10_000);
});

test("leaving combat: a rune still cooling down starts a grace when it comes off its cooldown in a fight entered again; a ready one does not (P l.1823–1824, PU l.1571–1578)", (t) => {
  const { world, dk, state, runes } = lab();
  const s = runeSpell(t, 990710, [1, 0, 0, 0]);
  takeRunePower(world, dk, state, s, true, 0); // slot 0: ready at 10 000
  takeRunePower(world, dk, state, s, true, 5000); // slot 1: ready at 15 000
  world.combatStart = null;
  exitCombat(runes, 11_000);
  assert.deepEqual(runes.runes.slice(0, 2).map((r) => [r.grace, r.cycled]), [[0, false], [0, true]]);
  world.combatStart = 12_000;
  assert.equal(graceOf(world, runes.runes[0]!, 16_000), 0);
  // Grace 1 at 15 000 in the new fight, 1 001 at 16 000.
  assert.equal(graceOf(world, runes.runes[1]!, 16_000), 1001);
});

test("MOD_POWER_REGEN_PERCENT of misc POWER_RUNE and miscB the rune's base type shortens that type only", () => {
  const { dk, runes } = lab();
  dk.sheet = { ...dk.sheet!, auraEffects: [...dk.sheet!.auraEffects, { spell: 49410, i: 0, aura: 110, amount: 20, misc: POWER.RUNE, miscB: RUNE.BLOOD }] };
  assert.equal(baseCooldown(dk, runes.runes[0]!, 0), 8000);
  assert.equal(baseCooldown(dk, runes.runes[2]!, 0), 10_000);
});

test("a miss: its runes on 1 500 ms, no runic power, a death rune stays a death rune (S l.5689–5730)", (t) => {
  const { world, dk, state, runes } = lab();
  const s = runeSpell(t, 990704, [1, 0, 0, 100]);
  takeRunePower(world, dk, state, s, true, 0); // blood slot 0 on cooldown
  convertRune(world, dk, runes, 1, RUNE.DEATH, { key: "p:50034", passive: true, convertRune: false });
  takeRunePower(world, dk, state, s, false, 100);
  assert.deepEqual([runes.runes[1]!.type, runes.runes[1]!.readyAt, dk.power], [RUNE.DEATH, 1600, 100]);
  takeRunePower(world, dk, state, s, true, 2000);
  assert.deepEqual([runes.runes[1]!.type, dk.power], [RUNE.BLOOD, 200]);
});

test("death runes: first those of the cost's base type, then any (S l.5700–5729)", (t) => {
  const { world, dk, state, runes } = lab();
  const frost = runeSpell(t, 990705, [0, 0, 1, 0]);
  takeRunePower(world, dk, state, frost, true, 0);
  takeRunePower(world, dk, state, frost, true, 0); // both frost slots on cooldown
  runes.runes[4]!.readyAt = 0;
  convertRune(world, dk, runes, 0, RUNE.DEATH, { key: "x", passive: true, convertRune: false });
  convertRune(world, dk, runes, 4, RUNE.DEATH, { key: "x", passive: true, convertRune: false });
  takeRunePower(world, dk, state, frost, false, 10);
  // Slot 4 (base frost) before slot 0 (base blood), though 0 comes first.
  assert.deepEqual([runes.runes[0]!.readyAt, runes.runes[4]!.readyAt], [0, 1510]);
  takeRunePower(world, dk, state, frost, false, 20);
  assert.equal(runes.runes[0]!.readyAt, 1520);
});

test("the cost check: one missing rune covered by a ready death rune; two missing by one death rune refused", (t) => {
  const { world, dk, state, runes } = lab();
  const two = runeSpell(t, 990706, [0, 0, 2, 0]);
  const unholyFrost = runeSpell(t, 990707, [0, 1, 1, 0]);
  takeRunePower(world, dk, state, two, true, 0);
  convertRune(world, dk, runes, 0, RUNE.DEATH, { key: "x", passive: true, convertRune: false });
  assert.equal(checkRuneCost(dk, runes, unholyFrost, 0), true);
  assert.equal(checkRuneCost(dk, runes, two, 0), false);
});

test("runeJustUsed: a rune's cooldown equals its base cooldown at the ms of its use, not after (DK l.2706–2707)", (t) => {
  const { world, dk, state, runes } = lab();
  takeRunePower(world, dk, state, runeSpell(t, 990708, [1, 0, 0, 0]), true, 500);
  assert.equal(runeJustUsed(world, dk, runes, 0, 500), true);
  assert.equal(runeJustUsed(world, dk, runes, 0, 501), false);
  assert.equal(runeJustUsed(world, dk, runes, 1, 500), false);
});

test("runic power: out of combat −30 every 2 s of the regeneration clock; in combat it stays (P l.1951–1957)", () => {
  const out = lab(false);
  out.dk.power = 1000;
  run(out.world, 10_000, out.systems);
  assert.equal(out.dk.power, 1000 - 5 * 30);
  const inside = lab();
  inside.dk.power = 1000;
  run(inside.world, 10_000, inside.systems);
  assert.equal(inside.dk.power, 1000);
});

test("the view shows the runes as the client does: types and the ms until ready; runic power; no mana", (t) => {
  const { world, dk, dummy, state } = lab();
  takeRunePower(world, dk, state, runeSpell(t, 990709, [0, 1, 0, 100]), true, 0);
  const view = casterView(world, dk, dummy.id, 4000, []);
  assert.deepEqual(view.runes!.map((r) => r.remains), [0, 0, 6000, 0, 0, 0]);
  assert.deepEqual([view.runicPower, view.maxRunicPower, view.mana, view.maxMana], [100, 1000, 0, 0]);
});
