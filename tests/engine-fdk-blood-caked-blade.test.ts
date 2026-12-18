// S12a2 Task 4: Blood-Caked Blade −49219 (spell_dk_blood_caked_blade, DK l.608–646) and its strike 50463 (EffectWeaponDmg's Blood-Caked
// Strike case SE l.3758–3763; SPELL_ATTR3_SUPPRESS_CASTER_PROCS by SIC l.859–863).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { swing, weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { ATTR, hasAttr, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { auraScripts } from "../src/engine/spells/hooks.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import type { Aura } from "../src/engine/types.ts";
import { diseased, frostLab, frostSheet, scripted, without } from "./frost-helpers.ts";

const BCB = 49628, STRIKE = 50463, NECROSIS = 51465, NECROSIS_DAMAGE = 51460, AUTO_ATTACK = 6603, SHADOWMOURNE = 71903;
/** Without Merciless Combat and Tundra Stalker, whose 7277 percents would mix into the disease ratios (the S12a1 report, Task 2). */
const plain = () => without(without(frostSheet([]), 50130), 49538);

test("Blood-Caked Strike: + 50 % per disease of this caster, once (SE l.3758–3763; Fable, 6 Dec 2026)", () => {
  const strike = (n: 0 | 1 | 2) => {
    const lab = frostLab(() => null, { sheet: plain() });
    diseased(lab, n);
    return weaponEffectDamage(lab.world, lab.dk, lab.dummy, spellInfo(STRIKE), { spell: STRIKE, applied: [] }, scripted(0.5));
  };
  const [d0, d1, d2] = [strike(0), strike(1), strike(2)];
  assert.ok(Math.abs(d1 - d0 * 1.5) <= 1, `${d1} against ${d0} × 1.5`);
  assert.ok(Math.abs(d2 - d0 * 2) <= 1, `${d2} against ${d0} × 2`);
});

// n: 10 seeds × 120 s of swings of both hands (about 2000 damaging swings). A 4.5 sigma binomial band: a coarse check (owner, 23 Nov).
test("about 30 % of the damaging swings of both hands cast the strike at the target (spell_proc −49219 final SP 2026_02_18_01 l.534)", () => {
  let procs = 0, hits = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const lab = frostLab(() => null, { seed, keep: [BCB], enable: true });
    startAttack(lab.dk, lab.dummy.id, 0);
    run(lab.world, 120_000, lab.systems);
    hits += eventsOf(lab.world.events, "damage").filter((e) => e.spell === AUTO_ATTACK && e.source === lab.dk.id && e.amount > 0).length;
    procs += lab.world.events.filter((e) => (e.e === "damage" || e.e === "miss") && e.spell === STRIKE).length;
  }
  const p = 0.3, sd = Math.sqrt(hits * p * (1 - p));
  assert.ok(Math.abs(procs - hits * p) < 4.5 * sd, `procs ${procs} of ${hits} hits`);
});

test("an off-hand swing procs it too (no spell_gen_no_offhand_proc on −49219)", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const lab = frostLab(() => null, { seed, keep: [BCB], enable: true });
    swing(lab.world, lab.dk, lab.dummy, 1, 0);
    if (lab.world.events.some((e) => (e.e === "damage" || e.e === "miss") && e.spell === STRIKE)) return;
  }
  assert.fail("200 off-hand swings without a Blood-Caked Strike");
});

test("the strike raises no procs (SIC l.858–862 SUPPRESS_CASTER_PROCS): Necrosis follows the white swings only", () => {
  assert.ok(hasAttr(spellInfo(STRIKE), ATTR.SUPPRESS_CASTER_PROCS), "the correction is in the export (tools/character-data.ts CORRECTIONS)");
  const lab = frostLab(() => null, { seed: 3, keep: [BCB, NECROSIS], enable: true });
  startAttack(lab.dk, lab.dummy.id, 0);
  run(lab.world, 120_000, lab.systems);
  const swings = eventsOf(lab.world.events, "damage").filter((e) => e.spell === AUTO_ATTACK && e.source === lab.dk.id && e.amount > 0).length;
  assert.ok(lab.world.events.some((e) => e.e === "damage" && e.spell === STRIKE), "a strike happened");
  assert.equal(eventsOf(lab.world.events, "damage").filter((e) => e.spell === NECROSIS_DAMAGE).length, swings);
});

/** The hook's ProcCall for a main-hand swing of 1000 at the dummy. */
const callOf = (lab: ReturnType<typeof frostLab>) => ({ world: lab.world, holder: lab.dk, caster: lab.dk, spell: BCB, record: recordOf(BCB)!, held: null, amount: () => 0,
  ev: { actor: lab.dk, target: lab.dummy, typeMask: 0x4 | 0x400000, spellTypeMask: 1, phase: 2, hitMask: 1, spell: null, school: 1, cast: null, damage: 1000, hand: 0 as const, at: 0 } });

test("the script draws roll_chance_i(75) after the cast, on every proc (DK l.619–623)", () => {
  const draws = (hook: boolean) => {
    const lab = frostLab(() => null, { keep: [BCB], enable: true });
    lab.dk.rng = scripted(0.5, 64);
    if (hook) auraScripts["spell_dk_blood_caked_blade"]!.effectProc![0]!(callOf(lab));
    else castTriggered(lab.world, lab.dk, lab.dummy, STRIKE, 0, { triggeredBy: BCB });
    return 64 - lab.dk.rng!.script!.length;
  };
  assert.equal(draws(true), draws(false) + 1);
});

test("the Shadowmourne branch (DK l.622–636): a Soul Fragment when the actor holds 71903 and the roll passes (tests/engine-uhdk-shadowmourne.test.ts)", () => {
  const lab = frostLab(() => null, { keep: [BCB], enable: true });
  lab.dk.rng = scripted(0.5, 64);
  lab.dk.auras.push({ spell: SHADOWMOURNE, until: 60_000, source: lab.dk.id } as Aura);
  auraScripts["spell_dk_blood_caked_blade"]!.effectProc![0]!(callOf(lab));
  assert.ok(lab.dk.auras.some((a) => a.spell === 71905));
});
