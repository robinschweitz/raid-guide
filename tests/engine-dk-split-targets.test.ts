import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { defineSpellForTest, recordOf, spellInfo, type SpellRecord } from "../src/engine/spells/data.ts";
import { selectTargets, targetKind } from "../src/engine/spells/cast.ts";
import { POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import { castSequence, dkLab, secondDummy } from "./dk-helpers.ts";

const ID = 991301;
/** Blood Strike's record with Pestilence's effects (Spell.dbc 50842 with SIC l.840–844), all DUMMY here so no script is needed. */
function pestilenceShaped(t: { after: (f: () => void) => void }) {
  const base = recordOf(49930)!;
  const e = (i: number, target: number, targetB: number, radius: number) => ({ ...base.effects[0]!, i, effect: 3, aura: 0, target, targetB, radius, chain: 0, damageMultiplier: 1 });
  t.after(defineSpellForTest(ID, { ...base, effects: [e(0, 6, 0, 0), e(1, 47, 0, 0), e(2, 53, 16, 10)], cast: { ...base.cast!, dmgClass: 1 } }));
}

test("a spell whose effects take different targets: the explicit target with effects 0 and 2, the others in 10 yd with effect 2", (t) => {
  pestilenceShaped(t);
  const { world, dk, dummy } = dkLab();
  const near = secondDummy(world, { x: 3, y: 8 });
  secondDummy(world, { x: 3, y: 30 });
  assert.equal(targetKind(spellInfo(ID)), "split");
  const { units, masks } = selectTargets(world, dk, dummy, spellInfo(ID), { spell: ID, applied: [] });
  assert.deepEqual(units.map((u) => u.id), [dummy.id, near.id]);
  assert.deepEqual(masks, [0b101, 0b100]);
});

test("the other kinds keep every effect in one mask (their old targets and order)", () => {
  const { world, dk, dummy } = dkLab();
  const { units, masks } = selectTargets(world, dk, dummy, spellInfo(49930), { spell: 49930, applied: [] });
  assert.deepEqual([units.map((u) => u.id), masks], [[dummy.id], null]);
});

/**
 * Blood Strike with a third effect, SPELL_EFFECT_ENERGIZE of runic power at the target, of MECHANIC_GRIP 6: the Heroic Training
 * Dummy's creature_immunities hold mechanic 6 (31146, read 24 Nov 2026). Energizing the dummy would be an error (it is no runner
 * caster), so the cast goes through only if the effect leaves the dummy's mask.
 */
function gripVariant(t: TestContext, id: number, mechanic: number): void {
  const base = structuredClone(recordOf(49930)!) as SpellRecord;
  t.after(defineSpellForTest(id, { ...base, effects: [...base.effects, { ...base.effects[0]!, i: 2, effect: 30, aura: 0, misc: 6, points: 10, dieSides: 0, mechanic }] }));
  POSITIVITY_CHECKED.add(id);
  t.after(() => POSITIVITY_CHECKED.delete(id));
}

test("an effect the target is immune to leaves its mask (AddUnitTarget S l.2414–2416): the rest of the cast lands", (t) => {
  gripVariant(t, 991302, 6);
  gripVariant(t, 991303, 0);
  const { world, dk, dummy, systems } = dkLab(castSequence([991302]), { enable: true });
  assert.deepEqual(selectTargets(world, dk, dummy, spellInfo(991302), { spell: 991302, applied: [] }).masks, [0b011]);
  assert.equal(selectTargets(world, dk, dummy, spellInfo(991303), { spell: 991303, applied: [] }).masks, null);
  run(world, 100, systems);
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.spell === 991302).length, 1);
  assert.equal(eventsOf(world.events, "miss").filter((e) => e.outcome === "immune").length, 0);
  // Without the mechanic the energize runs at the dummy once the strike hits: an error, as before.
  const threw = [1, 2, 3, 4, 5, 6, 7, 8].some((seed) => {
    const other = dkLab(castSequence([991303]), { seed, enable: true });
    try { run(other.world, 100, other.systems); return false; } catch (err) { return /not a runner caster/.test(String(err)); }
  });
  assert.ok(threw);
});
