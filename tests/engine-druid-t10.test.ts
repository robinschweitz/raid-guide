// S3a2 Task 18: the T10 Restoration 4P bonus, a Rejuvenation 70691 at another raid member (D l.1152–1194, l.1859–1899).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState, type Decider } from "../src/engine/spells/runner.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { druidLab } from "./druid-helpers.ts";

const REJUVENATION = 48441, T10_REJUVENATION = 70691, T10_4P = 70664;

/** Rejuvenation at each lab id in `targets`, in turn, whenever that unit holds none of the druid's: a recast resets the tick timer. */
const rejuvenationsAt = (targets: readonly number[]): Decider => (w, u) => {
  const target = targets.find((id) => !w.units[id]!.auras.some((a) => a.spell === REJUVENATION && a.source === u.id));
  return target === undefined ? null : { spell: REJUVENATION, target };
};

test("the T10 4P: 2 % of Rejuvenation's ticks cast 70691 with the tick's heal at the lowest raid member without a Rejuvenation (D l.1152–1194, l.1859–1899)", () => {
  let ticks = 0, procs = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const lab = druidLab(rejuvenationsAt([1]), { enable: true, seed, keep: [T10_4P] });
    const { world, druid, tank, mage, systems } = lab;
    mage.hp = Math.trunc(mage.maxHp * 0.3); // the lowest by percent; Valdris holds Rejuvenation; Khaonan is full
    run(world, 19_000, systems);
    const log = casterState(druid)!.heals;
    ticks += log.filter((h) => h.spell === REJUVENATION && h.tick && h.target === tank.id).length;
    procs += world.events.filter((e) => e.e === "aura" && e.spell === T10_REJUVENATION && e.on).length;
    for (const a of mage.auras.filter((x) => x.spell === T10_REJUVENATION)) {
      // Its tick amount is the triggering tick's heal (BASE_POINT0; SPELL_ATTR3_IGNORE_CASTER_MODIFIERS, SIC l.1270–1274: no done step at apply).
      assert.ok(log.some((h) => h.spell === REJUVENATION && h.tick && h.heal === a.periodic!.amount), "the tick's heal");
      // Its duration takes Nature's Splendor's +3 s: SPELLMOD_DURATION ignores IGNORE_CASTER_MODIFIERS (SI l.1356–1361).
      assert.equal(a.until - a.since!, Math.trunc(applyModF(druid, spellInfo(T10_REJUVENATION), OP.DURATION, 15_000)));
      assert.equal(a.until - a.since!, 18_000);
    }
    assert.ok(!tank.auras.some((a) => a.spell === T10_REJUVENATION), "not on a unit with a druid's Rejuvenation");
    assert.ok(!druid.auras.some((a) => a.spell === T10_REJUVENATION), "not on the full druid");
  }
  // n ≈ 150 seeds × 6 ticks.
  assert.ok(ticks >= 800, `${ticks} ticks`);
  const p = 0.02, sd = Math.sqrt(ticks * p * (1 - p));
  assert.ok(Math.abs(procs - ticks * p) < 4 * sd, `${procs} of ${ticks}`);
  assert.ok(procs > 0);
});

test("the T10 4P with nobody to take it (everyone holds a Rejuvenation): FinishCast(SPELL_FAILED_DONT_REPORT), nothing cast", () => {
  // Valdris, the mage and Khaonan each under the druid's Rejuvenation: FilterTargets finds none (D l.1176–1181).
  let cast = 0, ticks = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const lab = druidLab(rejuvenationsAt([1, 2, 0]), { enable: true, seed, keep: [T10_4P] });
    run(lab.world, 19_000, lab.systems);
    ticks += casterState(lab.druid)!.heals.filter((h) => h.spell === REJUVENATION && h.tick).length;
    cast += lab.world.events.filter((e) => (e.e === "aura" || e.e === "spell") && e.spell === T10_REJUVENATION).length;
  }
  assert.ok(ticks > 500, `${ticks} ticks`);
  assert.equal(cast, 0);
});
