// S2c2, the off-GCD decision timing (runner.ts head, "Decision timing"): while a caster waits for the GCD its own decision
// started, the runner's offGcd decider is asked at each step's time for a spell the GCD does not hold, as mod-playerbots' engine
// runs at each AI update (PB Bot/PlayerbotAI.cpp l.253–447) and CheckCast's GCD test reads the spell's StartRecoveryCategory
// (S l.5924).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { canCast, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const ICY_TOUCH = 49909, BLOOD_TAP = 45529, PLAGUE_STRIKE = 49921;

/** Asks recorded; Blood Tap when castable. */
function bloodTapAsks(): { asks: number[]; decider: Decider } {
  const asks: number[] = [];
  return { asks, decider: (w, u, at) => { asks.push(at); return canCast(w, u, { spell: BLOOD_TAP, target: u.id }, at) === null ? { spell: BLOOD_TAP, target: u.id } : null; } };
}

test("an off-GCD spell is cast during the GCD, at the next step's time, not at the GCD's end (one decision per step, as one action per AI update)", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  const { asks, decider } = bloodTapAsks();
  const systems = [spellRunner(castSequence([ICY_TOUCH, PLAGUE_STRIKE]), decider), expireAuras];
  run(world, 2000, systems);
  const log = casterState(dk)!.log;
  // Icy Touch at 0 is the decision of the step that ends at 50; the next step's time is 100.
  assert.equal(log.find((l) => l.spell === BLOOD_TAP)!.launched, 100);
  const gcdEnd = log.find((l) => l.spell === PLAGUE_STRIKE)!.launched;
  assert.ok(gcdEnd > 1000, `Plague Strike at Icy Touch's GCD end (${gcdEnd})`);
  // Asked once per step during the GCD: at 100, then (Blood Tap on its cooldown) every step until the GCD's end; never at or after it
  // until the next GCD cast.
  assert.deepEqual(asks.slice(0, 3), [100, 150, 200]);
  assert.ok(asks.filter((t) => t < gcdEnd).every((t, i, a) => i === 0 || t - a[i - 1]! === 50));
  assert.ok(!asks.includes(gcdEnd));
});

test("without an offGcd decider the runner asks only at the GCD's end, as before", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  const systems = [spellRunner(castSequence([ICY_TOUCH, BLOOD_TAP])), expireAuras];
  run(world, 2000, systems);
  const log = casterState(dk)!.log;
  assert.equal(log.find((l) => l.spell === BLOOD_TAP)!.launched, casterState(dk)!.gcd[133], "at Icy Touch's GCD end");
});

test("a decider that waits (no cast) starts no off-GCD asks", () => {
  const { world } = dkLab(() => null, { enable: true });
  const { asks, decider } = bloodTapAsks();
  run(world, 500, [spellRunner(() => null, decider), expireAuras]);
  assert.deepEqual(asks, []);
});

test("an off-GCD cast during the GCD does not move the decider's ask at the GCD's end", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  const { decider } = bloodTapAsks();
  const main: number[] = [];
  const seq = castSequence([ICY_TOUCH, PLAGUE_STRIKE]);
  run(world, 2000, [spellRunner((w, u, at) => { main.push(at); return seq(w, u, at); }, decider), expireAuras]);
  const gcdEnd = casterState(dk)!.log.find((l) => l.spell === PLAGUE_STRIKE)!.launched;
  assert.deepEqual(main.slice(0, 2), [0, gcdEnd]);
});
