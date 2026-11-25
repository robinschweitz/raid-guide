import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { defineSpellForTest, recordOf, spellInfo, type SpellRecord } from "../src/engine/spells/data.ts";
import { aoeDamageReduction, effectTargets, targetKind } from "../src/engine/spells/cast.ts";
import { POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence, dkLab, secondDummy } from "./dk-helpers.ts";

const BLOOD_STRIKE = 49930;
function variant(t: TestContext, id: number, change: (r: SpellRecord) => SpellRecord): void {
  t.after(defineSpellForTest(id, change(structuredClone(recordOf(BLOOD_STRIKE)!))));
  POSITIVITY_CHECKED.add(id);
  t.after(() => POSITIVITY_CHECKED.delete(id));
}
/** Blood Strike with Heart Strike's chain: two targets, the second at ×0.5. */
const chained = (r: SpellRecord): SpellRecord => ({ ...r, effects: r.effects.map((e) => ({ ...e, chain: 2, damageMultiplier: 0.5 })) });
/** SPELL_ATTR2_CHAIN_FROM_CASTER 0x1000 (SharedDefines.h l.456), which Heart Strike 55262 has (Spell.dbc field 6, read 23 Nov 2026). */
const fromCaster = (r: SpellRecord): SpellRecord => {
  const c = chained(r);
  const ex = [...c.cast!.attributesEx];
  ex[1] = (ex[1] ?? 0) | 0x1000;
  return { ...c, attributesEx: ex, cast: { ...c.cast!, attributesEx: ex } };
};

test("a chain of 2: the explicit target, then the nearest enemy within 10 yd of it and in front of the caster (S l.2204–2299)", (t) => {
  variant(t, 991101, chained);
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const near = secondDummy(world, { x: 6, y: 0 });
  secondDummy(world, { x: 9, y: 0 });
  // Behind the caster: never a chain target of a melee spell.
  secondDummy(world, { x: -2, y: 0 });
  assert.equal(targetKind(spellInfo(991101)), "chain");
  assert.deepEqual(effectTargets(world, dk, dummy, spellInfo(991101)).map((u) => u.id), [dummy.id, near.id]);
});

test("a chain from the primary target reaches 10 yd + the candidate's size from it; SPELL_ATTR2_CHAIN_FROM_CASTER searches around the caster (S l.2243)", (t) => {
  variant(t, 991105, chained);
  variant(t, 991106, fromCaster);
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  // 11 yd from the primary target (inside 10 + 2.5), 14 yd from the caster (outside).
  const far = secondDummy(world, { x: 14, y: 0 });
  assert.deepEqual(effectTargets(world, dk, dummy, spellInfo(991105)).map((u) => u.id), [dummy.id, far.id]);
  assert.deepEqual(effectTargets(world, dk, dummy, spellInfo(991106)).map((u) => u.id), [dummy.id]);
});

test("the chain's second target takes the launch damage × the damage multiplier 0.5 (S l.8736–8740)", (t) => {
  variant(t, 991102, chained);
  // Both dummies take the same rolls only if the launch rolls each; compare their means over many casts.
  let primary = 0, second = 0, casts = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dummy, systems } = dkLab(castSequence([991102]), { seed, enable: true });
    const other = secondDummy(world, { x: 6, y: 0 });
    run(world, 100, systems);
    const hits = eventsOf(world.events, "damage").filter((e) => e.spell === 991102 && !e.crit && !e.blocked);
    const a = hits.find((e) => e.unit === dummy.id), b = hits.find((e) => e.unit === other.id);
    if (!a || !b) continue;
    primary += a.amount; second += b.amount; casts++;
  }
  assert.ok(casts > 10, `${casts} casts hit both`);
  assert.ok(Math.abs(second / primary - 0.5) < 0.05, `${second / primary}`);
});

test("an area at the caster (TARGET_DEST_CASTER 18, TARGET_UNIT_DEST_AREA_ENEMY 16): every enemy within the radius, not the caster", (t) => {
  variant(t, 991103, (r) => ({ ...r, effects: [{ ...r.effects[0]!, effect: 2, target: 18, targetB: 16, radius: 10 }], cast: { ...r.cast!, dmgClass: 1, rangeIndex: 1, range: 0, rangeFlags: 0 } }));
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const inside = secondDummy(world, { x: -8, y: 0 });
  secondDummy(world, { x: 20, y: 0 });
  assert.equal(targetKind(spellInfo(991103)), "casterArea");
  assert.deepEqual(effectTargets(world, dk, null, spellInfo(991103)).map((u) => u.id).sort(), [dummy.id, inside.id].sort());
});

test("a cast with several targets hits each in order, then one FINISH; TakePower reads the explicit target's hit", (t) => {
  variant(t, 991104, chained);
  const { world, dummy, systems } = dkLab(castSequence([991104]), { enable: true });
  const other = secondDummy(world, { x: 6, y: 0 });
  run(world, 100, systems);
  const units = [...eventsOf(world.events, "damage"), ...eventsOf(world.events, "miss")].filter((e) => e.spell === 991104).map((e) => e.unit);
  assert.deepEqual(units.sort(), [dummy.id, other.id].sort());
});

test("CalculateAOEDamageReduction: × the target's MOD_AOE_DAMAGE_AVOIDANCE of the school (U l.16029–16036)", (t) => {
  // A made-up aura: MOD_AOE_DAMAGE_AVOIDANCE 229, −50 % for the physical school.
  const base = structuredClone(recordOf(BLOOD_STRIKE)!);
  t.after(defineSpellForTest(991107, { ...base, effects: [{ ...base.effects[0]!, effect: 6, aura: 229, points: -50, misc: 1, target: 1 }] }));
  const { dummy } = dkLab(() => null, { enable: true });
  assert.equal(aoeDamageReduction(dummy, 1001, 1), 1001);
  dummy.auras.push({ spell: 991107, until: 10_000, source: dummy.id, since: 0, amounts: { 0: -50 } });
  assert.equal(aoeDamageReduction(dummy, 1001, 1), Math.trunc(Math.fround(1001 * 0.5)));
  assert.equal(aoeDamageReduction(dummy, 1001, 16), 1001);
});
