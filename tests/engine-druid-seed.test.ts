// S3a2 Task 17: Living Seed, Revitalize, proc conditions, a model unit's taken procs (Fable's decision 5, 25 Nov 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { casterState, enableCaster, type Decider } from "../src/engine/spells/runner.ts";
import { auraScripts } from "../src/engine/spells/hooks.ts";
import { recordOf } from "../src/engine/spells/data.ts";
import { next, unitRng } from "../src/engine/rng.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { alwaysCrit, druidLab, druidSheet } from "./druid-helpers.ts";

const f = Math.fround;
const HEALING_TOUCH = 48378, REJUVENATION = 48441, SEED = 48504, SEED_HEAL = 48503, REVITALIZE_MANA = 48542;

/** Rejuvenation at the unit `target` (a lab id) whenever it holds none: a recast would reset the tick timer (SAE l.651–664). */
const rejuvenationAt = (target: number): Decider => (w, u) =>
  w.units[target]!.auras.some((a) => a.spell === REJUVENATION && a.source === u.id) ? null : { spell: REJUVENATION, target };

function plantSeed(opts: { tankOnRunner: boolean }) {
  const lab = druidLab(castSequence([{ spell: HEALING_TOUCH, target: 1 }]), { enable: true, sheet: alwaysCrit(druidSheet([48500])) });
  if (opts.tankOnRunner) enableCaster(lab.tank);
  run(lab.world, 3500, lab.systems);
  return lab;
}

test("Living Seed: a Healing Touch crit plants 30 % of the heal on Valdris (on the runner); his next hit blooms it (D l.722–762)", () => {
  const { world, druid, tank, dummy } = plantSeed({ tankOnRunner: true });
  const ht = casterState(druid)!.heals.find((h) => h.spell === HEALING_TOUCH)!;
  assert.ok(ht.crit);
  const seed = tank.auras.find((a) => a.spell === SEED)!;
  assert.ok(seed, "the seed");
  assert.equal(seed.source, druid.id);
  assert.equal(seed.amounts![0], Math.trunc(f(f(ht.heal * 30) / 100)));
  assert.equal(seed.until - seed.since!, 15_000);
  dealDamage(world, dummy, tank, 0, 1000); // a model's swing: the runner's taken path (spells/taken.ts moduleDamage) raises his procs
  assert.ok(!tank.auras.some((a) => a.spell === SEED), "its one charge went");
  const bloom = eventsOf(world.events, "heal").find((e) => e.spell === SEED_HEAL)!;
  assert.ok(bloom, "the bloom");
  assert.equal(bloom.unit, tank.id);
});

test("Living Seed on a model unit (Fable's decision 5): Valdris on the model blooms it at a model's hit too", () => {
  const { world, tank, dummy } = plantSeed({ tankOnRunner: false });
  const seed = tank.auras.find((a) => a.spell === SEED)!;
  assert.ok(seed, "the seed");
  const amount = seed.amounts![0]!;
  tank.hp = 1000;
  dealDamage(world, dummy, tank, 0, 500); // combat.ts dealDamage's model branch, then procModelVictim
  assert.ok(!tank.auras.some((a) => a.spell === SEED));
  const bloom = eventsOf(world.events, "heal").find((e) => e.spell === SEED_HEAL)!;
  assert.ok(bloom, "the bloom");
  assert.equal(bloom.unit, tank.id);
  assert.ok(bloom.amount > 0 && bloom.amount <= amount + Math.trunc(amount / 2), `${bloom.amount} of ${amount}`);
});

test("Living Seed: no crit, no seed (hit mask CRITICAL)", () => {
  const sheet = druidSheet([48500]);
  const lab = druidLab(castSequence([{ spell: HEALING_TOUCH, target: 1 }]), { enable: true, sheet: { ...sheet, spellCritBySchool: sheet.spellCritBySchool.map(() => 0) } });
  run(lab.world, 3500, lab.systems);
  assert.ok(casterState(lab.druid)!.heals.some((h) => h.spell === HEALING_TOUCH));
  assert.ok(!lab.tank.auras.some((a) => a.spell === SEED));
});

test("Revitalize: Rejuvenation ticks on the mage (on the runner) restore 1 % of her maximum mana at 15 % (D l.1579–1609, SE l.2029–2030)", () => {
  let ticks = 0, procs = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const lab = druidLab(rejuvenationAt(2), { enable: true, seed, keep: [48545] });
    enableCaster(lab.mage);
    lab.mage.power = 0;
    run(lab.world, 19_000, lab.systems);
    ticks += casterState(lab.druid)!.heals.filter((h) => h.spell === REJUVENATION && h.tick).length;
    const gains = eventsOf(lab.world.events, "power").filter((e) => e.spell === REVITALIZE_MANA);
    procs += gains.length;
    assert.ok(gains.every((e) => e.unit === lab.mage.id && e.amount === Math.trunc(f(f(lab.mage.maxPower! * 1) / 100))));
  }
  // n ≈ 40 × 6 ticks.
  assert.ok(ticks >= 200, `${ticks} ticks`);
  const p = 0.15, sd = Math.sqrt(ticks * p * (1 - p));
  assert.ok(Math.abs(procs - ticks * p) < 4 * sd, `${procs} of ${ticks}`);
});

test("Revitalize on Valdris (on the runner): runic power 48543", () => {
  let procs = 0;
  for (let seed = 1; seed <= 10 && !procs; seed++) {
    const lab = druidLab(rejuvenationAt(1), { enable: true, seed, keep: [48545] });
    enableCaster(lab.tank);
    run(lab.world, 19_000, lab.systems);
    procs += eventsOf(lab.world.events, "power").filter((e) => e.spell === 48543 && e.unit === lab.tank.id).length;
  }
  assert.ok(procs > 0);
});

test("Revitalize at a model unit (Fable's decision 5): the 15 % roll is drawn, then nothing is given", () => {
  const lab = druidLab(() => null, { enable: true, keep: [48545] });
  const { world, druid, mage } = lab;
  const record = recordOf(48545)!;
  const hook = auraScripts["spell_dru_revitalize"]!.effectProc![0]!;
  unitRng(world, druid);
  const before = { ...druid.rng! };
  for (let i = 0; i < 20; i++) {
    const ev = { actor: druid, target: mage, typeMask: 0x40000, spellTypeMask: 2, phase: 2, hitMask: 0x2000001, spell: null, school: 8, cast: null, damage: null, heal: 100, at: 0 };
    assert.equal(hook({ world, holder: druid, caster: druid, spell: 48545, record, held: null, ev, amount: () => 15 }), "prevent");
  }
  // One draw a call: druid.rng advanced exactly as 20 next() calls advance it.
  const once = { ...before };
  for (let i = 0; i < 20; i++) next(once);
  assert.deepEqual(druid.rng, once);
  assert.equal(eventsOf(world.events, "power").length, 0);
});

test("Revitalize's condition: no proc at a target holding Mutated Abomination 70405 (CONDITION_AURA negated, SA l.2323–2327)", () => {
  let procs = 0, ticks = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const lab = druidLab(rejuvenationAt(2), { enable: true, seed, keep: [48545] });
    enableCaster(lab.mage);
    lab.mage.auras.push({ spell: 70405, until: Infinity, source: lab.mage.id });
    run(lab.world, 19_000, lab.systems);
    ticks += casterState(lab.druid)!.heals.filter((h) => h.spell === REJUVENATION && h.tick).length;
    procs += eventsOf(lab.world.events, "power").filter((e) => e.spell === REVITALIZE_MANA).length;
  }
  assert.ok(ticks > 0);
  assert.equal(procs, 0);
});
