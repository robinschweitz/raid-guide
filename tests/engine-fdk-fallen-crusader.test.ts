// S12a2 Task 6: the Rune of the Fallen Crusader 3368 on Kalexand's off hand: PPM 2 by the off hand's attack time (spell_enchant_proc_data
// base l.72; GetPPMProcChance U l.10288–10300), Unholy Strength 53365 (+15 % strength, held 137; a 3 % heal), and its script's crit re-roll
// (spell_dk_rune_of_the_fallen_crusader, DK l.569–587) [Fable, 6 Dec 2026, Q1].
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { playerCritPercentage, swing } from "../src/engine/spells/melee.ts";
import { enchantProcOf, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { ppmOfSpeed } from "../src/engine/spells/procs.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { spellScripts } from "../src/engine/spells/hooks.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { getAttackTime } from "../src/engine/spells/swing.ts";
import { frostLab, frostSheet, heldOf, scripted } from "./frost-helpers.ts";

const UNHOLY_STRENGTH = 53365, FALLEN_CRUSADER = 3368;
const enchanted = (seed = 1) => frostLab(() => null, { seed, enable: true, sheet: frostSheet([], { enhancements: true }) });

test("spell_enchant_proc_data 3368: PPM 2 (base l.72); the chance by the off hand's attack time (U l.10288–10300)", () => {
  assert.deepEqual(enchantProcOf(FALLEN_CRUSADER), { customChance: 0, ppm: 2, procEx: 0, attributes: 0 });
  const lab = enchanted();
  const speed = getAttackTime(lab.dk, 1);
  assert.equal(ppmOfSpeed(lab.dk, recordOf(UNHOLY_STRENGTH)!, speed, 2), Math.fround(Math.fround(speed * 2) / 600));
});

// n: 3000 off-hand swings; a 4.5 sigma binomial band (a coarse check, owner 23 Nov).
test("off-hand swings that deal damage apply Unholy Strength at that rate; main-hand swings never", () => {
  const lab = enchanted(5);
  const p = ppmOfSpeed(lab.dk, recordOf(UNHOLY_STRENGTH)!, getAttackTime(lab.dk, 1), 2) / 100;
  let hits = 0, procs = 0;
  for (let i = 0; i < 3000; i++) {
    const r = swing(lab.world, lab.dk, lab.dummy, 1, i * 10);
    if (r.damage + (r.absorbed ?? 0) > 0) hits++;
    const held = heldOf(lab.dk, UNHOLY_STRENGTH);
    if (held) { procs++; removeAuraEntry(lab.world, lab.dk, held, "default", i * 10); }
  }
  const sd = Math.sqrt(hits * p * (1 - p));
  assert.ok(Math.abs(procs - hits * p) < 4.5 * sd, `procs ${procs} of ${hits}, p ${p}`);
  for (let i = 0; i < 300; i++) swing(lab.world, lab.dk, lab.dummy, 0, 40_000 + i * 10);
  assert.equal(heldOf(lab.dk, UNHOLY_STRENGTH), undefined);
});

test("Unholy Strength: +15 % strength (137, held), gone after 15 s", () => {
  const lab = enchanted();
  const before = lab.dk.sheet!.stats[0]!;
  castTriggered(lab.world, lab.dk, lab.dk, UNHOLY_STRENGTH, 0);
  assert.ok(Math.abs(lab.dk.sheet!.stats[0]! - before * 1.15) <= 1);
  run(lab.world, 15_200, lab.systems);
  assert.equal(lab.dk.sheet!.stats[0], before);
});

/** Unholy Strength cast on Kalexand with every draw at `draw`, with or without the script's hook: the heal's crit and the draws used. */
const healCrit = (hook: boolean, draw = 0.2) => {
  const lab = enchanted();
  lab.dk.rng = scripted(draw, 64);
  lab.dk.hp = 1000;
  const script = spellScripts["spell_dk_rune_of_the_fallen_crusader"]!, own = script.onHitCrit;
  if (!hook) delete script.onHitCrit;
  try { castTriggered(lab.world, lab.dk, lab.dk, UNHOLY_STRENGTH, 0); } finally { if (own) script.onHitCrit = own; }
  return { crit: eventsOf(lab.world.events, "heal").find((e) => e.spell === UNHOLY_STRENGTH)!.crit === true, draws: 64 - lab.dk.rng!.script!.length };
};

test("spell_dk_rune_of_the_fallen_crusader re-rolls the heal's crit with PLAYER_CRIT_PERCENTAGE (DK l.575–580) [Fable Q1]", () => {
  assert.ok(playerCritPercentage(enchanted().dk) > 20, "the premade's melee crit is above 20 %");
  // Every draw 0.2: above the heal's own launch chance, below Kalexand's melee crit.
  assert.equal(healCrit(true).crit, true);
  assert.equal(healCrit(false).crit, false);
});

test("the launch's own crit roll is still drawn (S l.8757–8760), and the script's roll_chance_f always draws one more [Fable Q1]", () => {
  const without = healCrit(false), withHook = healCrit(true);
  assert.ok(without.draws >= 1, "the launch draws the heal's crit (DoAllEffectOnLaunchTarget)");
  assert.equal(withHook.draws, without.draws + 1);
  // A draw that fails the melee crit as well: still one more draw, and no crit.
  const high = healCrit(true, 0.99);
  assert.equal(high.draws, healCrit(false, 0.99).draws + 1);
  assert.equal(high.crit, false);
});

test("the script touches only the entry whose target is the caster: another target keeps its crit, no draw (DK l.575–580) [Fable Q1]", () => {
  const lab = enchanted();
  lab.dk.rng = scripted(0.2, 8);
  const hook = spellScripts["spell_dk_rune_of_the_fallen_crusader"]!.onHitCrit!;
  for (const crit of [false, true]) assert.equal(hook(lab.world, lab.dk, lab.dummy, spellInfo(UNHOLY_STRENGTH), crit, 0), crit);
  assert.equal(lab.dk.rng!.script!.length, 8);
});
