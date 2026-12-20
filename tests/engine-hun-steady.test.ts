// S8a1 Task 4: the cast time (SI l.2777–2792, O l.3502–3538), the combat timers under 0x20000 (U l.588–633), Steady Shot (SE l.593–632).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { castTimeOf, damageDone } from "../src/engine/spells/damage.ts";
import { steadyShotBonus } from "../src/engine/spells/melee.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { drawFor, scripted } from "./scripted-rng.ts";
import { hunterLab } from "./hunter-helpers.ts";

const STEADY = 49052;
const f = Math.fround;

// Multi-Shot's 413 ms and Arcane Shot's instant are tested where they join the kit (Task 6).
test("cast times: (entry + 500) × m_modAttackSpeedPct[RANGED_ATTACK] from the sheet's ranged haste", () => {
  const l = hunterLab();
  // Fable (6 Dec 2026): derived from the sheet's ranged haste (Object.cpp l.3532–3534), not pinned.
  const pct = l.hunter.sheet!.ranged!.speedPct;
  assert.equal(castTimeOf(l.hunter, spellInfo(STEADY)), Math.trunc(f(2000 * pct)));
  assert.equal(castTimeOf(l.hunter, spellInfo(STEADY)), 1653, "the hand computation: int32(2000 × 0.95098603 × 100 / 115)");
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

test("a 0x20000 cast holds a swinging player's melee timers (U l.592–624): a charmed hunter's Steady Shot", () => {
  // A dominated hunter swings (Player::UpdateCharmedAI's Attack, PU l.2072) and casts Steady Shot from its charm table: while the cast is
  // current, Unit::Update does not count BASE_ATTACK down; it runs on from the cast's end. (The ranged timer under a 0x20000 channel:
  // tests/engine-hun-volley.test.ts.)
  const l = hunterLab(() => null, { enable: true, keep: [] });
  l.systems[0] = spellRunner(castSequence([STEADY]));
  const state = casterState(l.hunter)!;
  startAttack(l.hunter, l.dummy.id, 0, { charm: true });
  // 1000 ms left on the main hand at the cast's start (the dummy stands 25 yd away: no swing comes).
  state.melee.main = 1000;
  run(l.world, 1000, l.systems);
  const time = castTimeOf(l.hunter, spellInfo(STEADY));
  assert.equal(state.melee.meleeHeld, 0, "held from the cast's start");
  run(l.world, 1500, l.systems);
  assert.equal(state.casting, null);
  assert.equal(state.melee.meleeHeld, undefined, "released at the cast's end");
  assert.equal(state.melee.main, 1000 + time, "the 1000 ms left run from the cast's end");
});
