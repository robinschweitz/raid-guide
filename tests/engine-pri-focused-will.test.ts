// S7a2 Task 11: Focused Will 45244 (spell_proc −45234, final 2026_02_18_01 l.554 with l.1412: damage, HitMask CRITICAL): a crit taken gives
// 45242 (−4 % damage taken, +5 % healing taken, 8 s, up to 3 stacks).
import { test } from "node:test";
import assert from "node:assert/strict";
import { dealDamage } from "../src/engine/combat.ts";
import { heldOf, priestLab, priestSheet } from "./priest-helpers.ts";

const FOCUSED_WILL = 45244, BUFF = 45242;

test("a crit taken gives one stack; a normal hit none; three crits three stacks, a fourth refreshes", () => {
  const l = priestLab(() => null, { enable: true, keep: [FOCUSED_WILL] });
  dealDamage(l.world, l.dummy, l.priest, 0, 100);
  assert.equal(heldOf(l.priest, BUFF), undefined);
  dealDamage(l.world, l.dummy, l.priest, 0, 100, { crit: true });
  assert.equal(heldOf(l.priest, BUFF)!.stacks ?? 1, 1);
  assert.equal(heldOf(l.priest, BUFF)!.until! - heldOf(l.priest, BUFF)!.since!, 8000);
  for (let k = 0; k < 3; k++) { l.world.time += 100; dealDamage(l.world, l.dummy, l.priest, 0, 100, { crit: true }); }
  const held = heldOf(l.priest, BUFF)!;
  assert.equal(held.stacks, 3);
  assert.equal(held.until, l.world.time + 8000, "the fourth refreshes the duration");
});

test("her sheet's spell crit holds the talent's +3 (effect 1, MOD_SPELL_CRIT_CHANCE 57, a passive)", () => {
  const sheet = priestSheet([FOCUSED_WILL]);
  assert.ok(sheet.auras.includes(FOCUSED_WILL));
  assert.ok(sheet.auraEffects.some((e) => e.spell === FOCUSED_WILL && e.aura === 57 && e.amount === 3));
});
