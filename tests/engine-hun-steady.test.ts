// S8a1 Task 4: the cast time (SI l.2777–2792, O l.3502–3538), the combat timers under 0x20000 (U l.588–633), Steady Shot (SE l.593–632).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { castTimeOf, damageDone } from "../src/engine/spells/damage.ts";
import { steadyShotBonus } from "../src/engine/spells/melee.ts";
import { checkCombatTimers } from "../src/engine/spells/swing.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";
import { drawFor, scripted } from "./scripted-rng.ts";
import { hunterLab } from "./hunter-helpers.ts";

const STEADY = 49052;
const f = Math.fround;

// Multi-Shot's 475 ms and Arcane Shot's instant are tested where they join the kit (Task 6).
test("cast times: (entry + 500) × m_modAttackSpeedPct[RANGED_ATTACK] from the sheet's ranged haste", () => {
  const l = hunterLab();
  // Fable (6 Dec 2026): derived from the sheet's ranged haste (Object.cpp l.3532–3534), not pinned.
  const pct = l.hunter.sheet!.ranged!.speedPct;
  assert.equal(castTimeOf(l.hunter, spellInfo(STEADY)), Math.trunc(f(2000 * pct)));
  assert.equal(castTimeOf(l.hunter, spellInfo(STEADY)), 1901, "the hand computation: int32(2000 × 0.95098603)");
});

test("Steady Shot's bonus: irand(688, 948) + int32(91.5 × 3000 × 0.001); no dazed part at an undazed target", () => {
  const l = hunterLab();
  assert.equal(steadyShotBonus(l.hunter, l.dummy, spellInfo(STEADY), scripted([drawFor(688, 948, 688)])), 688 + 274);
  assert.equal(steadyShotBonus(l.hunter, l.dummy, spellInfo(STEADY), scripted([drawFor(688, 948, 948)])), 948 + 274);
});

test("Steady Shot's done damage: (1214 + int32(0.1 × 5576)) × 1.05 = 1859, (1474 + 557) × 1.05 = 2132", () => {
  const l = hunterLab();
  const ctx = { spell: STEADY, applied: [] };
  assert.equal(damageDone(l.world, l.hunter, l.dummy, spellInfo(STEADY), 0, 1214, "direct", 1, ctx), 1859);
  assert.equal(damageDone(l.world, l.hunter, l.dummy, spellInfo(STEADY), 0, 1474, "direct", 1, ctx), 2132);
});

test("a Steady Shot cast starts, lasts its cast time, and hits (0x20000 no longer throws)", () => {
  const l = hunterLab(() => null, { enable: true, keep: [] });
  l.systems[0] = spellRunner(castSequence([STEADY]));
  const from = l.world.events.length;
  run(l.world, 2500, l.systems);
  const cast = eventsOf(l.world.events.slice(from), "cast").find((e) => e.spell === STEADY)!;
  assert.equal(cast.ms, castTimeOf(l.hunter, spellInfo(STEADY)));
  // The stream's t is the step's; the runner's log has the exact ms: begun at 0, launched at its cast time.
  const launched = casterState(l.hunter)!.log.find((x) => x.spell === STEADY)!;
  assert.equal(launched.launched, cast.ms);
  assert.ok(eventsOf(l.world.events.slice(from), "spell").some((e) => e.spell === STEADY));
  assert.equal(casterState(l.hunter)!.casting, null);
});

test("a 0x20000 channel holds the hunter's ranged timer (Volley, S8a2 Task 13: tests/engine-hun-volley.test.ts); a melee spec's swing timers under one are not built", () => {
  const l = hunterLab();
  assert.doesNotThrow(() => checkCombatTimers(l.hunter, spellInfo(STEADY), true));
  const { dk } = dkLab();
  assert.throws(() => checkCombatTimers(dk, spellInfo(STEADY), false), /U l\.588–633/);
});
