// S8a1 Task 12: Piercing Shots 53238 (spell_hun_piercing_shots HUN l.1621–1661): 30 % of a crit's damage over 63468's 8 ticks, the unticked
// rest of a running bleed added (Unit::CastDelayedSpellWithPeriodicAmount U l.15935–15960, shared with Ignite: scripts/delayedPeriodic.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { procHit } from "../src/engine/spells/procs.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";

const PIERCING = 53238, BLEED = 63468, AIMED = 49050, STEADY = 49052, ARCANE = 49045;
type Lab = ReturnType<typeof hunterLab>;
const hit = (l: Lab, spell: number, damage: number, crit: boolean, at: number) =>
  procHit(l.world, l.hunter, l.dummy, spellInfo(spell), { spell, applied: [] }, { damage, crit, miss: false }, at);
/** Each bleed tick before armour, resist and absorb: what the tick's damage event carries plus what was taken off. */
const ticks = (l: Lab) => eventsOf(l.world.events, "damage").filter((e) => e.spell === BLEED).map((e) => ({ t: e.t, value: e.amount + (e.resisted ?? 0) + (e.absorbed ?? 0) }));

test("an Aimed Shot crit of 6000: int32(CalculatePct(6000, 30)) / 8 = 225 a tick, 8 ticks, at the next 400 ms slot (U l.15957–15959)", () => {
  const l = hunterLab(() => null, { enable: true, keep: [PIERCING] });
  hit(l, AIMED, 6000, true, 0);
  run(l.world, 10_000, l.systems);
  const t = ticks(l);
  assert.equal(t.length, 8);
  assert.ok(t.every((x) => x.value === 225), JSON.stringify(t));
  assert.equal(t[0]!.t, 1_400, "cast at 400, first tick 1000 later");
  assert.equal(heldOf(l.dummy, BLEED, l.hunter), undefined, "gone after its 8 s");
});

test("a second crit adds the unticked rest: 225 × (8 − 4) / 8 = 112, + 4000 × 30 % / 8 = 150 → 262", () => {
  const l = hunterLab(() => null, { enable: true, keep: [PIERCING] });
  hit(l, AIMED, 6000, true, 0);
  run(l.world, 4_500, l.systems);
  assert.equal(ticks(l).length, 4);
  hit(l, STEADY, 4000, true, l.world.time);
  run(l.world, 10_000, l.systems);
  assert.deepEqual(ticks(l).slice(4).map((x) => x.value), Array(8).fill(262));
});

test("no crit, or a shot outside the family mask (Arcane Shot), no bleed (spell_proc −53234: hit mask CRITICAL; Aimed, Steady, Chimera)", () => {
  const l = hunterLab(() => null, { enable: true, keep: [PIERCING] });
  hit(l, AIMED, 6000, false, 0);
  hit(l, ARCANE, 6000, true, 0);
  run(l.world, 2_000, l.systems);
  assert.equal(ticks(l).length, 0);
});
