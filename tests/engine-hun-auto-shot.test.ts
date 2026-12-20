// S8a1 Task 5: Auto Shot (U l.3822–3879): the ranged timer (U l.769–772), casts with 0x20000 do not block it (U l.4049–4077), moving does
// not stop it, a failed check retries at the engine's next step (50 ms) [Q 1, Fable 6 Dec 2026: [I]]; a blocking cast's end comes before
// the shot at the same ms [Q 7]; DONE_RANGED_AUTO_ATTACK (S l.2322–2333); the minimum range (S l.7413–7421).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { canCast } from "../src/engine/spells/castable.ts";
import { classFlags, PROC } from "../src/engine/spells/procs.ts";
import { swingTime } from "../src/engine/spells/swing.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { castSequence } from "./dk-helpers.ts";
import { hunterLab } from "./hunter-helpers.ts";

const AUTO = 75, STEADY = 49052, DRAGONHAWK = 61847;
/** The lab without its held Aspect of the Dragonhawk (S8a1 Task 10): its Quick Shots proc (spell_proc 61847) would move the timer. */
function noAspect<T extends ReturnType<typeof hunterLab>>(l: T): T {
  const aura = l.hunter.auras.find((a) => a.spell === DRAGONHAWK)!;
  removeAuraEntry(l.world, l.hunter, aura, "cancel", 0);
  return l;
}
/** The shots launched from `from` on, exact ms (the runner's log: a missile's entry at its landing). */
const shotsOf = (l: ReturnType<typeof hunterLab>, from: number) =>
  casterState(l.hunter)!.log.filter((x) => x.spell === AUTO && x.launched >= from).map((x) => x.launched);

test("Auto Shot fires at once, then every int32(3000 × m_modAttackSpeedPct) = 2480 ms (the sheet's haste, 34082's 15 %)", () => {
  const l = noAspect(hunterLab(castSequence([AUTO]), { enable: true }));
  assert.equal(swingTime(l.hunter, 2), 2480);
  run(l.world, 7000, l.systems);
  assert.deepEqual(shotsOf(l, 0), [0, 2480, 4960]);
});

test("a Steady Shot cast (0x20000) does not delay the next shot", () => {
  const l = noAspect(hunterLab(castSequence([AUTO, STEADY]), { enable: true }));
  run(l.world, 6000, l.systems);
  assert.deepEqual(shotsOf(l, 0).slice(0, 2), [0, 2480]);
  assert.ok(casterState(l.hunter)!.log.some((x) => x.spell === STEADY && x.launched === 1653), "Steady Shot cast from 0 to 1653");
});

test("moving does not stop Auto Shot (U l.3838)", () => {
  const l = noAspect(hunterLab(castSequence([AUTO]), { enable: true }));
  run(l.world, 1000, l.systems);
  l.hunter.move = { kind: "point", to: { x: 0, y: 0 }, speed: 7, id: 1 };
  run(l.world, 3000, l.systems);
  assert.ok(casterState(l.hunter)!.autoRepeat, "still held");
  assert.deepEqual(shotsOf(l, 1000), [2480]);
});

test("out of range: no shot; it checks again at the next step (50 ms) and fires once back in range [Q 1]", () => {
  const l = hunterLab(castSequence([AUTO]), { enable: true, distance: 30 });
  run(l.world, 50, l.systems);
  l.dummy.pos = { x: 60, y: 0 };
  const from = l.world.time;
  run(l.world, 3000, l.systems);
  assert.deepEqual(shotsOf(l, from), []);
  assert.ok(casterState(l.hunter)!.autoRepeat, "Auto Shot is not interrupted (U l.3858–3866)");
  l.dummy.pos = { x: 30, y: 0 };
  const back = l.world.time;
  run(l.world, 1000, l.systems);
  const t = shotsOf(l, from)[0]!;
  assert.ok(t >= back && t <= back + 50, `${t} within 50 ms of ${back}`);
});

test("too close: a ranged shot inside the melee range is refused (S l.7413–7421)", () => {
  const l = hunterLab(() => null, { enable: true, distance: 2 });
  assert.notEqual(canCast(l.world, l.hunter, { spell: STEADY, target: l.dummy.id }, 0), null);
  const far = hunterLab(() => null, { enable: true, distance: 20 });
  assert.equal(canCast(far.world, far.hunter, { spell: STEADY, target: far.dummy.id }, 0), null);
});

test("Auto Shot's proc flags: DONE/TAKEN_RANGED_AUTO_ATTACK (S l.2322–2333)", () => {
  assert.deepEqual(classFlags(spellInfo(AUTO), false), [PROC.DONE_RANGED_AUTO_ATTACK, PROC.TAKEN_RANGED_AUTO_ATTACK]);
});
