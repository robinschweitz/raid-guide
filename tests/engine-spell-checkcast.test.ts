// Spell::prepare's CheckCast for triggered casts (S l.3655): castTriggered's general check, through direct casts, a
// proc's trigger and a periodic trigger. The made-up spells change only the inputs; the rules are AzerothCore's.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { addUnit, run } from "../src/engine/world.ts";
import { kill } from "../src/engine/combat.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { AURA } from "../src/engine/spells/mods.ts";
import { POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import { casterState, type Decider } from "../src/engine/spells/runner.ts";
import { defineSpellForTest, recordOf, type SpellRecord } from "../src/engine/spells/data.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { lab } from "./spell-helpers.ts";

/** 43044 Molten Armor's damage: SCHOOL_DAMAGE at TARGET_UNIT_TARGET_ENEMY, RangeEntry 6 (100 yd), no ALLOW_CAST_WHILE_DEAD. */
const BOLT = 43044, MOLTEN_ARMOR = 43046;
const casts = (w: ReturnType<typeof lab>, spell: number) => eventsOf(w.world.events, "spell").filter((e) => e.spell === spell).length;

/** A made-up copy of a spell, negative (school damage or a periodic trigger at an enemy, SI l.3091–3105, l.3282). */
function define(t: TestContext, id: number, record: SpellRecord): void {
  t.after(defineSpellForTest(id, record));
  checked(t, id);
}
/** Marks a spell checked for one test; one the source already lists (43044 since the full kits, 17 Dec 2026) stays listed after it. */
function checked(t: TestContext, id: number): void {
  if (POSITIVITY_CHECKED.has(id)) return;
  POSITIVITY_CHECKED.add(id);
  t.after(() => { POSITIVITY_CHECKED.delete(id); });
}
function bolt(t: TestContext, id: number, over: { attributes?: number; ex2?: number; range?: number; rangeIndex?: number }): void {
  const base = recordOf(BOLT)!, cast = base.cast!;
  const attributesEx = [...cast.attributesEx];
  attributesEx[1] = (attributesEx[1] ?? 0) | (over.ex2 ?? 0);
  define(t, id, { ...base, attributes: over.attributes ?? base.attributes, attributesEx,
    cast: { ...cast, attributesEx, range: over.range ?? cast.range, rangeIndex: over.rangeIndex ?? cast.rangeIndex } });
}

test("a dead caster: fails with a triggering aura, unless ALLOW_CAST_WHILE_DEAD; goes without one (S l.5876–5878)", (t) => {
  checked(t, BOLT);
  bolt(t, 990_305, { attributes: recordOf(BOLT)!.attributes | 0x00800000 });
  const go = (spell: number, triggered: boolean): number => {
    const w = lab(() => null);
    kill(w.world, w.mage);
    castTriggered(w.world, w.mage, w.dummy, spell, 0, triggered ? { triggeredBy: MOLTEN_ARMOR } : {});
    return casts(w, spell);
  };
  assert.equal(go(BOLT, true), 0, "SPELL_FAILED_CASTER_DEAD");
  assert.equal(go(BOLT, false), 1, "triggered without a triggering aura");
  assert.equal(go(990_305, true), 1, "SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD");
});

test("the explicit target: dead fails unless ALLOW_DEAD_TARGET (SI l.1806); not attackable fails for an enemy spell (SI l.1884–1888); a self spell drops it (S l.773–783)", (t) => {
  checked(t, BOLT);
  bolt(t, 990_306, { ex2: 0x00000001 });
  const dead = (spell: number): number => {
    const w = lab(() => null);
    kill(w.world, w.dummy);
    castTriggered(w.world, w.mage, w.dummy, spell, 0);
    return casts(w, spell);
  };
  assert.equal(dead(BOLT), 0, "SPELL_FAILED_TARGETS_DEAD");
  assert.equal(dead(990_306), 1, "SPELL_ATTR2_ALLOW_DEAD_TARGET");
  const w = lab(() => null);
  const friend = addUnit(w.world, { kind: "player", name: "Friend", cls: "mage", role: "ranged", pos: { x: 5, y: 0 }, maxHp: 1 });
  castTriggered(w.world, w.mage, friend, BOLT, 0);
  assert.equal(casts(w, BOLT), 0, "SPELL_FAILED_BAD_TARGETS: not a valid attack target");
  // Clearcasting (TARGET_UNIT_CASTER) "at" a unit far out of any range: no unit target is kept, so no check runs.
  w.dummy.pos = { x: 500, y: 0 };
  castTriggered(w.world, w.mage, w.dummy, 12536, 0);
  assert.ok(w.mage.auras.some((a) => a.spell === 12536));
});

test("the range, strict, at a unit other than the caster; RangeEntry 1 exempt (S l.6252, l.7360–7361)", (t) => {
  checked(t, BOLT);
  bolt(t, 990_307, { rangeIndex: 1 });
  const at = (spell: number, distance: number): number => {
    const w = lab(() => null, { distance });
    castTriggered(w.world, w.mage, w.dummy, spell, 0);
    return casts(w, spell);
  };
  // 100 yd + both combat reaches (1.5 + 2.5), distance² < reach² (U l.774–787).
  assert.equal(at(BOLT, 103.9), 1);
  assert.equal(at(BOLT, 104), 0, "SPELL_FAILED_OUT_OF_RANGE");
  assert.equal(at(990_307, 104), 1, "RangeEntry 1");
});

test("a proc's trigger out of range is not cast; its proc aura, not periodic, stays (S l.3656–3666)", (t) => {
  // A made-up held proc aura on the mage: PROC_TRIGGER_SPELL on its magic damage hits, its trigger at the action target.
  const base = recordOf(MOLTEN_ARMOR)!;
  const aura = (id: number, trigger: number): void => {
    t.after(defineSpellForTest(id, { ...base, effects: [{ ...base.effects[0]!, aura: AURA.PROC_TRIGGER_SPELL, trigger }] },
      { schoolMask: 0, family: 0, familyMask: [0, 0, 0], procFlags: 0x10000, spellTypeMask: 1, spellPhaseMask: 2, hitMask: 0, attributes: 0,
        disableEffects: 0, ppm: 0, chance: 100, cooldown: 0, charges: 0 }));
  };
  bolt(t, 990_302, { range: 5, rangeIndex: 2 });
  bolt(t, 990_303, {});
  aura(990_301, 990_302);
  aura(990_308, 990_303);
  const scorch = (): Decider => { let n = 0; return (_w, unit) => (n++ < 1 ? { spell: 42859, target: unit.target! } : null); };
  const go = (procAura: number, trigger: number) => {
    const w = lab(scorch());
    w.mage.auras.push({ spell: procAura, until: Infinity, source: w.mage.id, since: 0 });
    run(w.world, 3_000, w.systems);
    assert.ok(!casterState(w.mage)!.log[0]!.miss, "Scorch hits (pick a seed that does)");
    return { cast: casts(w, trigger), held: w.mage.auras.some((a) => a.spell === procAura) };
  };
  assert.deepEqual(go(990_308, 990_303), { cast: 1, held: true }, "in range (100 yd)");
  assert.deepEqual(go(990_301, 990_302), { cast: 0, held: true }, "out of range (5 yd at 30 yd)");
});

test("a periodic trigger whose cast fails ends its aura at once (SetDuration(0), S l.3656–3666)", (t) => {
  // A made-up Living Bomb whose effect 0 is a 1 s PERIODIC_TRIGGER_SPELL of a 100 yd bolt: the mage casts it at the
  // holder on each tick (NeedsToBeTriggeredByCaster); out of range, the tick's cast fails and the aura ends.
  const base = recordOf(55360)!;
  bolt(t, 990_303, {});
  define(t, 990_304, { ...base, effects: [{ ...base.effects[0]!, aura: AURA.PERIODIC_TRIGGER_SPELL, amplitude: 1_000, trigger: 990_303, points: 0, bonusMultiplier: 0 }] });
  const w = lab(() => null);
  castTriggered(w.world, w.mage, w.dummy, 990_304, 0);
  run(w.world, 2_500, w.systems);
  assert.equal(casts(w, 990_303), 2);
  w.mage.pos = { x: -80, y: 0 };
  run(w.world, 1_000, w.systems);
  assert.equal(casts(w, 990_303), 2, "the third tick's cast is out of range");
  assert.ok(!w.dummy.auras.some((a) => a.spell === 990_304), "ended at the failed tick, not at 12 s");
  const off = eventsOf(w.world.events, "aura").find((e) => e.spell === 990_304 && !e.on)!;
  assert.equal(off.t, 3_000);
});
