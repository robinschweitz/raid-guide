// S5a1 Task 1: AzerothCore's spell groups and stack rules (spell_group, spell_group_stack_rules; SpellMgr SM l.728–868, l.1712–1968).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spellGroupData, firstRankOf } from "../src/engine/spells/data.ts";
import { STACK_RULE, checkSpellGroupStackRules, groupsOf, isMember, sameEffectGroup, spellsInGroup } from "../src/engine/spells/stacking.ts";

test("the export holds both updates: 1088 gains −1066 and −1067 (2026_02_25_14), 1124 −1083 and 1125 −1085 (2026_10_26_00)", () => {
  const { groups } = spellGroupData();
  for (const ref of [-1066, -1067]) assert.ok(groups[1088]!.includes(ref), `1088 holds ${ref}`);
  assert.ok(groups[1124]!.includes(-1083));
  assert.ok(groups[1125]!.includes(-1085));
});

test("the stack rules by group (SpellGroupStackRule SMH l.360–368)", () => {
  const { rules } = spellGroupData();
  assert.equal(rules[1029], STACK_RULE.EXCLUSIVE);                  // Percentage AP Buffs
  assert.equal(rules[1010], STACK_RULE.EXCLUSIVE_FROM_SAME_CASTER);  // Blessings
  assert.equal(rules[1094], STACK_RULE.EXCLUSIVE_SAME_EFFECT);       // Healing Taken Buffs
  assert.equal(rules[1101], STACK_RULE.EXCLUSIVE_SAME_EFFECT);       // Spell Damage Taken Debuffs
  assert.equal(rules[1089], STACK_RULE.EXCLUSIVE_HIGHEST);           // Mark of the Wild
});

test("GetSetOfSpellsInSpellGroup (SM l.750–774): a nested group's spells, each group once", () => {
  const all = spellsInGroup(1124);
  for (const g of [1083, 1073, 1115]) for (const s of spellsInGroup(g)) assert.ok(all.has(s), `1124 holds ${s} of ${g}`);
});

test("a spell's groups by its first rank (LoadSpellGroups SM l.1777–1787; GetSpellSpellGroupMapBounds SM l.728–732), descending [I]", () => {
  // Earth and Moon rank 3 60433: its first rank 60431 is in 1101.
  assert.equal(firstRankOf(60433), 60431);
  assert.ok(groupsOf(60433).includes(1101));
  // IsSpellMemberOfSpellGroup goes through GetSpellSpellGroupMapBounds, which takes the first rank (SM l.730): a higher rank is a member.
  assert.ok(isMember(60433, 1101));
  const g = groupsOf(34123);
  assert.deepEqual([...g].sort((a, b) => b - a), [...g]);
  assert.deepEqual([...groupsOf(770)], [1051, 1019, 1016], "Faerie Fire: libstdc++'s reverse insertion order (Fable, unverified)");
});

test("firstRankOf: a spell the export does not carry is an error, never itself", () => {
  assert.throws(() => firstRankOf(999999), /not exported/);
});

test("CheckSpellGroupStackRules (SM l.823–868): the common groups' first rule; a nested group both are in takes its parent's out", () => {
  assert.equal(checkSpellGroupStackRules(53138, 19506), STACK_RULE.EXCLUSIVE, "Abomination's Might and Trueshot Aura: 1029");
  assert.equal(checkSpellGroupStackRules(22959, 17800), STACK_RULE.EXCLUSIVE_SAME_EFFECT, "Improved Scorch and Shadow Mastery: 1037");
  assert.equal(checkSpellGroupStackRules(48162, 43002), STACK_RULE.DEFAULT, "Fortitude and Arcane Brilliance share no group");
});

test("AddSameEffectStackRuleSpellGroups (SM l.776–819): the rule-3 group of an effect by aura type, the shared misc value first", () => {
  assert.equal(sameEffectGroup(60433, 87, 126), 1101, "Earth and Moon's MOD_DAMAGE_PERCENT_TAKEN");
  assert.equal(sameEffectGroup(34123, 118, 127), 1094, "Tree of Life's MOD_HEALING_PCT");
  assert.equal(sameEffectGroup(55095, 138, 0), 1059, "Frost Fever's MOD_MELEE_HASTE");
  assert.equal(sameEffectGroup(53138, 166, 0), null, "1029 is rule 1, not a same-effect group");
});

test("a tied guess is recorded with both candidates: group 1016 (Faerie Fire 770, 16857) ties between 101 and 186 (SM l.1890–1899)", () => {
  assert.deepEqual(Object.keys(spellGroupData().ties[1016]!).map(Number), [101, 186]);
  assert.equal(spellGroupData().sameEffect[1016], undefined);
});

test("the tie does not decide Faerie Fire's groups: 101 resolves to 1019 (Minor Armor), 186 to 1051 (Spell Hit) under both candidates [Fable]", () => {
  assert.equal(sameEffectGroup(770, 101, 1), 1019, "the armour value shared with Sting, Curse of Weakness, Spore Cloud");
  assert.equal(sameEffectGroup(770, 186, 127), 1051, "the spell-hit value shared with Misery");
  assert.equal(sameEffectGroup(16857, 101, 1), 1019);
});

test("the same-effect guess reads the corrected spells: Ebon Plague 51726's effect 1 is MOD_DAMAGE_PERCENT_TAKEN after SIC l.353–359", () => {
  const { sameEffect, sharedMisc } = spellGroupData();
  assert.deepEqual([...sameEffect[1101]!], [87]);
  assert.ok(sharedMisc[1101]!.some(([a, m]) => a === 87 && m === 126), "Curse of the Elements, Ebon Plague and Earth and Moon share 87/126");
});
