import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { healingDone, healingTaken } from "../src/engine/spells/heal.ts";
import { effectValue } from "../src/engine/spells/damage.ts";
import { unitRng } from "../src/engine/rng.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { auraProductF } from "../src/engine/spells/mods.ts";
import { auraDurations } from "../src/engine/spells/auras.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";

const REJUVENATION = 48441, REGROWTH = 48443;

test("Nature's Splendor in the premade: SPELLMOD_DURATION +3000 and +6000 ms: Rejuvenation 18 s, Regrowth's HoT 27 s (SA l.912–926)", () => {
  const { druid } = druidLab();
  assert.deepEqual([48441, 48443].map((id) => auraDurations(druid, spellInfo(id)).max), [18_000, 27_000]);
});

test("Rejuvenation: 6 ticks over its 18 s (Nature's Splendor), every 3000 ms whatever the haste (SAE l.645–650); each the amount at apply, taken DOT", () => {
  const lab = druidLab(castOnce(REJUVENATION, () => lab.tank), { enable: true });
  const { world, druid, tank, systems } = lab;
  // The premade's spell haste is 29.3 % (sheet.ts, read 25 Nov 2026; the plan's "above 30" was a guess): the ticks still go every 3000 ms.
  assert.ok(druid.sheet!.spellHaste > 25);
  run(world, 25_000, systems);
  const ticks = casterState(druid)!.heals.filter((h) => h.spell === REJUVENATION && h.tick);
  // 6 and no more: the run goes 7 s past the last (GetTotalTicks: 18 000 / 3000, SAE l.7094–7108).
  assert.deepEqual(ticks.map((h) => h.at), [3000, 6000, 9000, 12_000, 15_000, 18_000]);
  const value = effectValue(druid, spellInfo(REJUVENATION), spellInfo(REJUVENATION).effects[0]!, unitRng(world, druid));
  const amount = healingDone(druid, tank, spellInfo(REJUVENATION), 0, value, undefined, { kind: "dot", includeDonePct: false });
  // Each tick × the caster's MOD_HEALING_DONE_PERCENT (SAE l.6667–6668: Master Shapeshifter's 48422 in Tree form, S3a2 Task 10).
  const tick = Math.trunc(Math.fround(Math.fround(amount) * auraProductF(druid, 136)));
  assert.equal(ticks[0]!.heal, healingTaken(druid, tank, spellInfo(REJUVENATION), tick, { kind: "dot" }));
  assert.ok(ticks.every((h) => !h.crit));
  assert.ok(eventsOf(world.events, "heal").filter((e) => e.spell === REJUVENATION).every((e) => e.tick === true));
});

test("a recast refreshes Rejuvenation: its duration and its tick timer start again (SAE l.651–664; not a DoT)", () => {
  let n = 0;
  const lab = druidLab((_w, _u, at) => (n === 0 || (n === 1 && at >= 4000) ? (n++, { spell: REJUVENATION, target: lab.tank.id }) : null), { enable: true });
  const { world, druid, systems } = lab;
  run(world, 30_000, systems);
  const ticks = casterState(druid)!.heals.filter((h) => h.spell === REJUVENATION && h.tick).map((h) => h.at);
  // The first cast at 0 ticks at 3000; the recast at 4000 restarts the timer and the count (RefreshDuration's ResetTicks, SA l.956–959):
  // 7000, 10 000, …, 22 000, six more, and none after its 18 s.
  assert.deepEqual(ticks, [3000, 7000, 10_000, 13_000, 16_000, 19_000, 22_000]);
});

test("Regrowth: its direct heal at the hit, then its HoT every 3 s for 27 s (Nature's Splendor): 9 ticks", () => {
  const lab = druidLab(castOnce(REGROWTH, () => lab.tank), { enable: true });
  const { world, druid, systems } = lab;
  run(world, 40_000, systems);
  const heals = casterState(druid)!.heals.filter((h) => h.spell === REGROWTH);
  assert.equal(heals.filter((h) => !h.tick).length, 1);
  assert.equal(heals.filter((h) => h.tick).length, 9);
});

test("a HoT tick's threat: 0.5 × the gain to the healed unit's creatures, with the druid's modifiers (SAE l.6701–6705)", () => {
  const lab = druidLab(castOnce(REJUVENATION, () => lab.tank), { enable: true });
  const { world, druid, dummy, systems } = lab;
  run(world, 3100, systems);
  assert.ok((dummy.threat[druid.id] ?? 0) > 0);
});
