// S5a1 Task 2: Aura::CanStackWith (SA l.2061–2208) and Unit::IsHighestExclusiveAuraEffect (U l.4367–4411).
import { test } from "node:test";
import assert from "node:assert/strict";
import { STACK_RULE, canStackWith, checkSpellGroupStackRules, highestExclusive } from "../src/engine/spells/stacking.ts";

const aura = (spell: number, caster: number, area = false) => ({ spell, caster, area });

test("the same spell from two casters does not stack (same rank chain, SA l.2191–2208); different spells of one family do", () => {
  assert.equal(canStackWith(aura(48470, 4, false), aura(48470, 10, false)), false, "two druids' Gift of the Wild: one");
  assert.equal(canStackWith(aura(48162, 3, false), aura(48074, 3, false)), true, "Fortitude and Prayer of Spirit from one priest");
});

test("rule 1 (1029): Trueshot Aura does not stack with Abomination's Might (SA l.2103–2108)", () => {
  assert.equal(canStackWith(aura(19506, 6, true), aura(53138, 1, true)), false);
});

test("rule 3 removes nothing: Tree of Life's and Improved Devotion Aura's MOD_HEALING_PCT both stay (1094; SA l.2112–2114)", () => {
  assert.equal(checkSpellGroupStackRules(34123, 63514), STACK_RULE.EXCLUSIVE_SAME_EFFECT);
  assert.equal(canStackWith(aura(63514, 2, true), aura(34123, 4, true)), true);
});

test("per caster: one paladin's two auras do not stack; two paladins' do (SI l.1447–1466, SA l.2097–2100, l.2194–2198)", () => {
  assert.equal(canStackWith(aura(48942, 2, true), aura(48943, 2, true)), false);
  assert.equal(canStackWith(aura(48942, 2, true), aura(48942, 9, true)), true);
});

test("a passive aura does not stack with its own rank from the same caster (SA l.2080–2088)", () => {
  assert.equal(canStackWith(aura(34123, 4, true), aura(34123, 4, true)), false);
});

test("IsHighestExclusiveAuraEffect (U l.4367–4411): the larger amount wins; at equal amounts more effects, then the longer duration", () => {
  // Exported spells of different first ranks (their ids only name the first rank for the duration step, l.4384).
  const a = { spell: 48470, amount: 10, mask: 0b1, maxDuration: 60000 }, b = { spell: 48162, amount: 20, mask: 0b1, maxDuration: 60000 };
  assert.equal(highestExclusive(a, b), "refuse");
  assert.equal(highestExclusive(b, a), "remove");
  assert.equal(highestExclusive({ ...a, amount: 20, mask: 0b11 }, b), "remove");
  assert.equal(highestExclusive({ ...b, spell: 43002, maxDuration: -1 }, b), "remove", "an infinite one beats a timed one (l.4386–4387)");
  assert.equal(highestExclusive({ ...b, spell: 43002, maxDuration: 30000 }, b), "refuse", "a shorter one loses (l.4391)");
  assert.equal(highestExclusive({ ...b }, b), "keep", "the same first rank at the same amount: diff 0");
});
