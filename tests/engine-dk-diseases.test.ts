import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageDone, damageTaken, diseasesByCaster, effectValue } from "../src/engine/spells/damage.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { startAttack, swingTime } from "../src/engine/spells/swing.ts";
import { auraHooks } from "../src/engine/spells/hooks.ts";
import { unitRng } from "../src/engine/rng.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const f = Math.fround;
const PLAGUE_STRIKE = 49921, ICY_TOUCH = 49909, BLOOD_PLAGUE = 55078, FROST_FEVER = 55095, ICY_TALONS = 50887, ICY_TALONS_BUFF = 58578;

/** The first seed whose casts all hit (their diseases on the dummy). */
function labWithHits(spells: number[], keep: number[] = []) {
  for (let seed = 1; seed <= 60; seed++) {
    const lab = dkLab(castSequence(spells), { seed, enable: true, keep });
    run(lab.world, 3000, lab.systems);
    if (spells.every((s) => !eventsOf(lab.world.events, "miss").some((e) => e.spell === s))) return lab;
  }
  throw new Error("60 seeds without every cast hitting");
}

test("Plague Strike and Icy Touch put their diseases on the target; GetDiseasesByCaster counts 2 (U l.5921–5975)", () => {
  const { dk, dummy } = labWithHits([PLAGUE_STRIKE, ICY_TOUCH]);
  assert.ok(dummy.auras.some((a) => a.spell === BLOOD_PLAGUE && a.source === dk.id));
  assert.ok(dummy.auras.some((a) => a.spell === FROST_FEVER && a.source === dk.id));
  assert.equal(diseasesByCaster(dummy, dk), 2);
});

test("a disease's tick: its base (level × RealPointsPerLevel) + ap_dot_bonus 0.06325 × the attack power, done as DOT (SAE l.556–575)", () => {
  const { world, dk, dummy } = labWithHits([PLAGUE_STRIKE]);
  const plague = dummy.auras.find((a) => a.spell === BLOOD_PLAGUE)!;
  const e = spellInfo(BLOOD_PLAGUE).effects[0]!;
  const value = effectValue(dk, spellInfo(BLOOD_PLAGUE), e, unitRng(world, dk));
  assert.equal(value, Math.trunc(f(79 * f(0.394))));
  assert.equal(plague.periodic!.amount, damageDone(world, dk, dummy, spellInfo(BLOOD_PLAGUE), 0, value, "dot"));
  // Epidemic's +6 s: 21 s, 7 ticks of 3 s.
  assert.deepEqual([plague.until - plague.since!, plague.periodic!.every, plague.periodic!.total], [21_000, 3000, 7]);
});

test("Icy Touch: 227–245 + 0.1 × AP, Improved Icy Touch's +15 % (U l.8519–8524) and Black Ice's +4 %", () => {
  const { world, dk, dummy } = labWithHits([ICY_TOUCH]);
  const hit = eventsOf(world.events, "damage").find((e) => e.spell === ICY_TOUCH)!;
  assert.ok(hit.amount > 0);
  // A plain hit (no crit, no partial resist) lies between the smallest and the largest roll, done and taken.
  const spell = spellInfo(ICY_TOUCH);
  const [min, max] = [227, 245].map((v) => damageTaken(dk, dummy, spell, damageDone(world, dk, dummy, spell, 0, v, "direct"), "direct"));
  void hit;
  // The done percent: the sheet's frost MOD_DAMAGE_PERCENT_DONE (Black Ice) × Improved Icy Touch's 1.15.
  const blackIce = dk.sheet!.auraEffects.filter((e) => e.aura === 79 && (e.misc & 16) !== 0).reduce((m, e) => m * (1 + e.amount / 100), 1);
  const slope = (damageDone(world, dk, dummy, spell, 0, 100_000, "direct") - damageDone(world, dk, dummy, spell, 0, 0, "direct")) / 100_000;
  assert.ok(Math.abs(slope - blackIce * 1.15) < 1e-4, `${slope} against ${blackIce} × 1.15`);
  for (let seed = 1; seed <= 60; seed++) {
    const lab = dkLab(castSequence([ICY_TOUCH]), { seed, enable: true });
    run(lab.world, 3000, lab.systems);
    const h = eventsOf(lab.world.events, "damage").find((e) => e.spell === ICY_TOUCH);
    if (!h || h.crit || h.resisted) continue;
    assert.ok(h.amount >= min! && h.amount <= max!, `${h.amount} not in ${min}–${max}`);
    return;
  }
  assert.fail("60 seeds without a plain Icy Touch hit");
});

test("Icy Talons: Frost Fever's hit casts 58578 with 20 (PROC_TRIGGER_SPELL_WITH_VALUE); the swing takes 100 / 120 of its time", () => {
  const { dk } = labWithHits([ICY_TOUCH], [ICY_TALONS]);
  const buff = dk.auras.find((a) => a.spell === ICY_TALONS_BUFF)!;
  assert.equal(buff.amounts![0], 20);
  const w = dk.sheet!.mainHand!;
  const by = f(100 / f(100 + 20));
  const pct = f(f(w.speedPct) * by), field = f(f(w.baseAttackTime) * by);
  // GetAttackTime = uint32(field / pct), the swing int32(GetAttackTime × pct) (Unit.h l.923–927, U l.769–772).
  assert.equal(swingTime(dk, 0), Math.trunc(f(Math.trunc(f(field / pct)) * pct)));
  assert.ok(swingTime(dk, 0) < w.swing);
});

test("a haste change rescales the running swing timer by its remaining share (U l.13136–13152)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true, keep: [ICY_TALONS] });
  startAttack(dk, dummy.id, 0);
  run(world, 1000, systems);
  const state = casterState(dk)!;
  const before = state.melee.main;
  const w = dk.sheet!.mainHand!;
  // Put 58578 on at 1 000 ms with 20, as the proc does, and call the hook applyAura calls for a new aura.
  dk.auras.push({ spell: ICY_TALONS_BUFF, until: 21_000, source: dk.id, since: 1000, amounts: { 0: 20 } });
  auraHooks.changed!(world, dk, dk.auras.at(-1)!, true, 1000);
  const oldPct = f(w.speedPct), newPct = f(oldPct * f(100 / f(100 + 20)));
  const oldTime = Math.trunc(f(f(w.baseAttackTime) / oldPct));
  const newTime = Math.trunc(f(f(f(w.baseAttackTime) * f(100 / f(100 + 20))) / newPct));
  const remaining = f(f(Math.max(before - 1000, 0)) / f(oldTime * oldPct));
  assert.equal(state.melee.main, 1000 + Math.trunc(f(f(newTime * newPct) * remaining)));
  // And its removal gives the share back at the old speed.
  const at = 1200, mid = state.melee.main;
  const held = dk.auras.at(-1)!;
  dk.auras.pop();
  auraHooks.changed!(world, dk, held, false, at);
  const share = f(f(Math.max(mid - at, 0)) / f(newTime * newPct));
  assert.equal(state.melee.main, at + Math.trunc(f(f(oldTime * oldPct) * share)));
});
