import { test } from "node:test";
import assert from "node:assert/strict";
import { chainOf, defineSpellForTest, generatedProcEntry, procConditionsOf, procOf, rankOf, recordOf, scriptNameOf, scriptNamesOf, spellInfo, type SpellRecord } from "../src/engine/spells/data.ts";
import { checkProcAura } from "../src/engine/spells/procs.ts";
import "../src/engine/spells/scripts/index.ts";

test("Hot Streak 44448: the −44445 row with the DBC's proc flags and chance (SM l.2119–2126), and its script", () => {
  const p = procOf(44448)!;
  assert.deepEqual([p.family, p.familyMask, p.procFlags, p.spellTypeMask, p.spellPhaseMask, p.hitMask, p.chance], [3, [19, 69632, 0], 0x10000, 1, 2, 0, 100]);
  assert.equal(scriptNameOf(44448), "spell_mage_hot_streak");
});

test("Ignite 12848: fire, crits only, on damage spells and periodic ticks; rank 5", () => {
  const p = procOf(12848)!;
  assert.deepEqual([p.schoolMask, p.procFlags, p.hitMask, p.spellPhaseMask], [4, 0x50000, 2, 2]);
  assert.equal(recordOf(12848)!.talentRank, 5);
  assert.equal(scriptNameOf(12848), "spell_mage_ignite");
});

test("the spells triggered by auras and named by scripts have cast fields (Clearcasting, Improved Scorch's debuff, Hot Streak's buff)", () => {
  for (const id of [12536, 22959, 48108, 12654, 29077, 44450, 67545, 70753, 71601, 71600, 71605]) assert.ok(recordOf(id)?.cast, `cast record of ${id}`);
  assert.deepEqual([procOf(12536)!.spellPhaseMask, procOf(12536)!.attributes, procOf(12536)!.charges], [1, 12, 1]);
  assert.equal(procOf(48108)!.charges, 1);
  assert.equal(procOf(22959), undefined, "MOD_ATTACKER_SPELL_CRIT_CHANCE is not a trigger aura and 22959 has no proc flags");
});

test("SpellInfoCorrections: Burnout's trigger burns power, the explosion suppresses target procs, Evocation is interruptible (SIC l.1078–1084, l.1086–1090, l.1112–1115)", () => {
  assert.equal(spellInfo(44450).effects[0]!.effect, 62);
  assert.ok((spellInfo(55362).cast.attributesEx[2]! & 0x00020000) !== 0);
  assert.deepEqual(recordOf(55362)!.attributesEx, spellInfo(55362).cast.attributesEx, "the record's and the cast fields' AttributesEx agree");
  assert.ok((spellInfo(12051).cast.interruptFlags & 0x8) !== 0, "Evocation's SPELL_INTERRUPT_FLAG_INTERRUPT (SIC l.1086–1090)");
});

test("SpellInfoCorrections on other exported spells: Mortal Shots loses its second effect, Tidal Waves gets 2 charges (SIC l.3969–3974, l.279–283)", () => {
  assert.deepEqual(recordOf(19490)!.effects.map((e) => e.i), [0]);
  assert.equal(recordOf(53390)!.procCharges, 2);
});

test("Living Bomb's explosion: at the target's position, enemies within 10 yd; its rank and Living Bomb's chain", () => {
  const e = spellInfo(55362).effects[0]!;
  assert.deepEqual([e.target, e.targetB, e.radius], [53, 16, 10]);
  assert.equal(rankOf(55362), 3);
  assert.deepEqual(chainOf(44457), [44457, 55359, 55360]);
});

test("a spell without a row but with proc flags and a trigger aura gets SM l.2208–2329's entry", () => {
  const record = { name: "x", rank: "", attributes: 0, attributesEx: [0, 0, 0, 0, 0, 0, 0], family: 3, familyFlags: [0, 0, 0], school: 4, icon: 0, itemClass: -1,
    procFlags: 0x10000, procChance: 20, procCharges: 0,
    effects: [{ i: 0, effect: 6, aura: 42, points: 0, dieSides: 0, perLevel: 0, bonusMultiplier: 1, target: 1, targetB: 0, radius: 0, misc: 0, miscB: 0, trigger: 1, amplitude: 0, classMask: [1, 0, 0] }] } as unknown as SpellRecord;
  assert.deepEqual(generatedProcEntry(record), { schoolMask: 0, family: 3, familyMask: [1, 0, 0], procFlags: 0x10000, spellTypeMask: 7, spellPhaseMask: 2, hitMask: 0,
    attributes: 0, disableEffects: 0, ppm: 0, chance: 20, cooldown: 0, charges: 0 });
});

test("a single-rank talent has no chain (SM l.1241–1252): Combustion 11129", () => {
  assert.equal(rankOf(11129), 0);
  assert.deepEqual(chainOf(11129), []);
  assert.equal(recordOf(11129)!.talentRank, 1, "Talent.dbc's rank stays on the record");
});

test("spell_proc's row checks (SM l.2132–2146): a negative chance is 0, charges are at most 99", (t) => {
  const record = { ...recordOf(44448)!, procCharges: 0 };
  const row = { ...procOf(44448)!, chance: -5, charges: 150 };
  t.after(defineSpellForTest(9_000_001, record, row));
  assert.deepEqual([procOf(9_000_001)!.chance, procOf(9_000_001)!.charges], [0, 99]);
});

test("defineSpellForTest: without a proc the real row is gone while defined; nested definitions undo in any order", (t) => {
  const real = recordOf(44448)!, row = procOf(44448)!;
  const outer = { ...real, name: "outer", procFlags: 0 }, inner = { ...real, name: "inner", procFlags: 0 };
  const undoOuter = defineSpellForTest(44448, outer);
  t.after(undoOuter);
  assert.equal(procOf(44448), undefined, "no spell_proc row and no proc flags: no entry");
  const undoInner = defineSpellForTest(44448, inner, { ...row, chance: 7 });
  t.after(undoInner);
  assert.deepEqual([recordOf(44448)!.name, procOf(44448)!.chance], ["inner", 7]);
  undoOuter();
  assert.deepEqual([recordOf(44448)!.name, procOf(44448)!.chance], ["inner", 7], "the newest definition stays in force");
  undoInner();
  assert.equal(recordOf(44448), real);
  assert.deepEqual(procOf(44448), row);
});

test("what is not built throws: a proc condition other than CONDITION_AURA (SA l.2323–2327), a spell with several scripts (ObjectMgr.cpp l.6400)", () => {
  // S3a1 Task 1: the conditions are data (procConditionsOf). S3a2 Task 17 builds CONDITION_AURA 1 of ElseGroup 0 (Revitalize's 70405 row);
  // another type or ElseGroup throws where AzerothCore checks them.
  assert.deepEqual(checkProcAura(48545, true, true), []);
  const row = procConditionsOf(48545)[0]!;
  for (const [bad, message] of [[{ ...row, type: 2 }, /proc condition type 2/], [{ ...row, elseGroup: 1 }, /ElseGroup 1/]] as const) {
    const undo = defineSpellForTest(48545, recordOf(48545)!, procOf(48545), undefined, scriptNamesOf(48545), [bad]);
    try { assert.throws(() => checkProcAura(48545, true, true), message); } finally { undo(); }
  }
  assert.equal(scriptNamesOf(20911).length, 2);
  assert.throws(() => scriptNameOf(20911), /several scripts/);
});
