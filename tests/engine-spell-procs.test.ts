import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { canSpellTriggerProcOnEvent, HIT, PHASE, POSITIVITY_CHECKED, PROC, TYPE, type ProcEvent } from "../src/engine/spells/procs.ts";
import { castTriggered, queueCast } from "../src/engine/spells/cast.ts";
import { defineSpellForTest, EFFECT, procOf, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casts, lab } from "./spell-helpers.ts";

// The event's school is its spell's (ProcEventInfo::GetSchoolMask, U l.315–327) unless the test gives one.
const ev = (over: Partial<ProcEvent>): ProcEvent => {
  const spell = over.spell === undefined ? spellInfo(42833) : over.spell;
  return { actor: null!, target: null, typeMask: PROC.DONE_SPELL_MAGIC_DMG_CLASS_NEG, spellTypeMask: TYPE.DAMAGE,
    phase: PHASE.HIT, hitMask: HIT.CRITICAL, spell, school: spell?.school ?? 0, cast: { spell: 42833, applied: [] }, damage: 1000, at: 0, ...over };
};

test("Hot Streak's entry (SM l.887–957): a Fireball crit or hit yes; Pyroblast, a DoT tick, a miss no", () => {
  const p = procOf(44448)!;
  assert.ok(canSpellTriggerProcOnEvent(p, ev({})));
  assert.ok(canSpellTriggerProcOnEvent(p, ev({ hitMask: HIT.NORMAL })), "the counter sees non-crits (default hit mask)");
  assert.ok(!canSpellTriggerProcOnEvent(p, ev({ spell: spellInfo(42891) })), "Pyroblast is not in the family mask");
  assert.ok(!canSpellTriggerProcOnEvent(p, ev({ typeMask: PROC.DONE_PERIODIC })), "procFlags 0x10000 only");
  assert.ok(!canSpellTriggerProcOnEvent(p, ev({ hitMask: HIT.MISS, spellTypeMask: TYPE.NO_DMG_HEAL, damage: 0 })), "a miss is no damage");
});

test("Arcane Concentration: Clearcasting on about 10 % of the mage's damaging hits (procChance 10)", () => {
  // The mage runs out of mana and casts as it regenerates (about 400 hits in 3,000 s): 6,000 s for enough of them.
  const { world, mage, systems } = lab(casts(42833), { seed: 3 });
  run(world, 6_000_000, systems);
  const hits = eventsOf(world.events, "damage").filter((e) => e.source === mage.id && !e.tick).length;
  const procs = eventsOf(world.events, "aura").filter((e) => e.spell === 12536 && e.on).length;
  const p = 0.1, sd = Math.sqrt(hits * p * (1 - p));
  assert.ok(hits > 500, `${hits} hits`);
  assert.ok(Math.abs(procs - hits * p) < 4 * sd, `${procs} of ${hits}`);
});

test("Clearcasting makes the next cast begun after it free and goes at that cast's CAST phase (REQ_SPELLMOD, SA l.2315–2321)", () => {
  const { world, mage, systems } = lab(casts(42833));
  run(world, 1_000, systems);
  // Clearcasting while a Fireball is under way: that one began without it, so it pays and keeps it.
  castTriggered(world, mage, mage, 12536, world.time);
  const held = mage.auras.find((a) => a.spell === 12536)!;
  assert.equal(held.charges, 1);
  const before = mage.power!;
  const state = casterState(mage)!;
  run(world, state.casting!.ends - world.time + 50, systems);
  assert.ok(mage.power! < before, "the first Fireball cost mana");
  assert.ok(mage.auras.includes(held), "and did not consume Clearcasting");
  const second = state.casting!;
  assert.equal(second.cost, 0, "the next one, begun with it, costs nothing");
  run(world, second.ends - world.time + 50, systems);
  assert.ok(!mage.auras.includes(held), "consumed at its cast");
});

test("a triggered cast procs only auras that can proc from procs (SA l.2275–2286): Improved Scorch (no CAN_PROC_FROM_PROCS) ignores a triggered Scorch", () => {
  const { world, mage, dummy } = lab(() => null, { seed: 9 });
  for (let i = 0; i < 100; i++) castTriggered(world, mage, dummy, 42859, 0);
  assert.ok(!dummy.auras.some((a) => a.spell === 22959));
  const cast = lab(casts(42859), { seed: 9 });
  run(cast.world, 30_000, cast.systems);
  assert.ok(cast.dummy.auras.some((a) => a.spell === 22959), "cast Scorches do");
});

test("an aura whose AzerothCore script is not built is an error when it would proc", () => {
  // Focus Magic 54646's record and spell_proc row (its holder's magic crits: procFlags 0x15400, HitMask CRITICAL) under a script that is
  // not built (spell_mage_focus_magic itself is built since S5b Task 27, scripts/mage.ts).
  const undo = defineSpellForTest(54646, recordOf(54646)!, procOf(54646), undefined, ["spell_test_not_built"]);
  try {
    const { world, mage, systems } = lab(casts(42833));
    mage.auras.push({ spell: 54646, until: Infinity, source: mage.id, since: 0 });
    assert.throws(() => run(world, 60_000, systems), /spell_test_not_built is not built/);
  } finally { undo(); }
});

test("a triggered energize gives the mana and half the amount as threat on the creatures the mage threatens (EffectEnergize, EnergizeBySpell U l.8196–8206)", () => {
  const { world, mage, dummy } = lab(() => null);
  dummy.threat[mage.id] = 100;
  mage.power = 1_000;
  castTriggered(world, mage, mage, 29077, 0, { amounts: { 0: 500 } });
  const gain = eventsOf(world.events, "power").find((e) => e.spell === 29077)!;
  assert.equal(gain.amount, 500);
  assert.equal(mage.power, 1_500);
  assert.equal(dummy.threat[mage.id], 100 + 250, "no threat factor (ignoreModifiers)");
});

test("SPELL_EFFECT_TRIGGER_SPELL: the caster casts its trigger, triggered, in the launch phase (EffectTriggerSpell SpellEffects.cpp l.808–975, S l.8617–8628)", (t) => {
  // A made-up self spell whose one effect triggers Clearcasting; the rule under test is AzerothCore's.
  const record = recordOf(12536)!;
  t.after(defineSpellForTest(990001, { ...record, effects: [{ ...record.effects[0]!, effect: EFFECT.TRIGGER_SPELL, aura: 0, trigger: 12536 }] }));
  // Positive by _IsPositiveEffect: TRIGGER_SPELL at the caster, its trigger positive (SI l.3247–3259).
  POSITIVITY_CHECKED.add(990001);
  t.after(() => { POSITIVITY_CHECKED.delete(990001); });
  const { world, mage } = lab(() => null);
  castTriggered(world, mage, mage, 990001, 0);
  const spells = eventsOf(world.events, "spell").map((e) => e.spell);
  assert.deepEqual(spells, [12536, 990001], "the trigger in the launch phase, before the triggering spell's SPELL_GO (S l.4090–4093)");
  assert.ok(mage.auras.some((a) => a.spell === 12536));
});

test("a queued cast runs at its exact ms, triggered (Unit::m_Events)", () => {
  const { world, mage, systems } = lab(() => null);
  queueCast(mage, { at: 1_234, spell: 12536, target: mage.id });
  run(world, 1_200, systems);
  assert.ok(!mage.auras.some((a) => a.spell === 12536));
  run(world, 100, systems);
  const held = mage.auras.find((a) => a.spell === 12536)!;
  assert.equal(held.since, 1_234);
  assert.equal(casterState(mage)!.queue.length, 0);
});
