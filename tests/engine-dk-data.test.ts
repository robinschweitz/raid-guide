import { test } from "node:test";
import assert from "node:assert/strict";
import { bonusOf, effectPoints, recordOf, spellInfo, threatEntryOf } from "../src/engine/spells/data.ts";
import { CLASS_PASSIVES } from "../src/engine/character/specs.ts";

test("an effect without an Effect keeps its base points and DieSides (SpellEffectInfo SI l.326–352, CalcValue SI l.409–448)", () => {
  // Blood Strike 49930's effect 2: Effect 0, BasePoints 24, DieSides 1: CalcValue 25 (SE l.3718, the per-disease percent ×2).
  assert.deepEqual(recordOf(49930)!.valueOnly, [{ i: 2, points: 25, dieSides: 1, perLevel: 0 }]);
  assert.deepEqual(effectPoints(recordOf(49930)!, 2), { points: 25, dieSides: 1, perLevel: 0 });
  // Improved Death Strike 62908's effect 2: 50, the heal's AddPct (DK l.1656–1658).
  assert.equal(effectPoints(recordOf(62908)!, 2).points, 50);
  // An index the record has nothing at.
  assert.deepEqual(effectPoints(recordOf(49930)!, 3), { points: 0, dieSides: 0, perLevel: 0 });
});

test("the chain fields, the dispel type and the caster aura spell are exported", () => {
  // Blood Strike: no chain, the default damage multiplier 1 (EffectDamageMultiplier, DBC l.1773, fields 216–218).
  assert.deepEqual(recordOf(49930)!.effects.map((e) => [e.chain, e.damageMultiplier]), [[0, 1], [0, 1]]);
  assert.equal(recordOf(49930)!.dispel, 0);
  assert.equal(spellInfo(49930).cast.casterAuraSpell, 0);
});

test("Rune Strike's enabling aura 56816 is a class passive; its proc 56817 comes from spell_dbc with its cast fields", () => {
  assert.ok(CLASS_PASSIVES.deathknight!.includes(56816));
  const proc = spellInfo(56817);
  assert.equal(proc.name, "Rune strike proc");
  assert.deepEqual([proc.procFlags, proc.procCharges, proc.cast.duration, proc.cast.rangeIndex], [16, 1, 10_000, 1]);
  assert.deepEqual(proc.effects.map((e) => [e.effect, e.aura, e.target]), [[6, 4, 1]]);
  assert.deepEqual(proc.effects[0]!.classMask, [0, 0x20000000, 0]);
});

test("Will of the Necropolis's absorb 52286 is exported: taught by the talent's LEARN_SPELL (P l.3126–3134)", () => {
  assert.deepEqual(recordOf(50150)!.effects.map((e) => [e.effect, e.trigger]), [[3, 0], [36, 52286]]);
  assert.deepEqual(recordOf(52286)!.effects.map((e) => [e.aura, e.points, e.misc]), [[69, 15, 127]]);
});

test("spell_bonus_data keeps the mage's rows; spell_threat has none of them", () => {
  // Fireball's row is its own (Step 6 compares every key with the export before this task).
  assert.ok(bonusOf(42833));
  // No Fire Mage spell has a spell_threat row, on its own id or its first rank's (checked 23 Nov 2026).
  assert.equal(threatEntryOf(42833), undefined);
});
