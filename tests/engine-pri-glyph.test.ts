// S7a1 Task 5: the Glyph of Power Word: Shield 55672 (SAU l.1549–1558: 56160 at the holder with 20 % of the absorb) and the T10 4P 70798
// (ALL_EFFECTS +5 % on PW:S).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, heldOf, neverCrit, priestLab, priestSheet } from "./priest-helpers.ts";

const PWS = 48066, GLYPH = 55672, GLYPH_HEAL = 56160, T10_4P = 70798, WEAKENED_SOUL = 6788;

for (const who of ["tank", "model"] as const) {
  test(`the glyph: PW:S on the ${who} heals it at once by 56160 with 20 % of the absorb as its base point`, () => {
    const l = priestLab(() => null, { enable: true, runnerTank: true, sheet: neverCrit(priestSheet([GLYPH])) });
    const target = l[who];
    l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: PWS, target: target.id }])));
    run(l.world, 100, l.systems);
    const shield = heldOf(target, PWS)!;
    const heals = eventsOf(l.world.events, "heal").filter((e) => e.spell === GLYPH_HEAL);
    assert.equal(heals.length, 1, "one 56160");
    const heal = heals[0]!;
    assert.equal(heal.unit, target.id, "56160 on the holder");
    assert.equal(heal.source, l.priest.id, "cast by the priest");
    // The base point is int32(20 × amount / 100); the heal adds 56160's own done and taken bonuses (its spell_bonus_data, if any).
    assert.ok(heal.amount + (heal.overheal ?? 0) >= Math.trunc((20 * shield.amounts![0]!) / 100));
  });
}

test("without the glyph in the sheet no 56160", () => {
  const sheet = priestSheet([]);
  const l = priestLab(() => null, { enable: true, sheet: { ...sheet, auras: sheet.auras.filter((a) => a !== GLYPH), auraEffects: sheet.auraEffects.filter((e) => e.spell !== GLYPH) } });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }]));
  run(l.world, 100, l.systems);
  assert.equal(eventsOf(l.world.events, "heal").filter((e) => e.spell === GLYPH_HEAL).length, 0);
});

test("the glyph heals again at a refresh of her held shield (SetStackAmount's HandleAuraSpecificMods with onReapply, SA l.1076–1078)", () => {
  const l = priestLab(() => null, { enable: true, sheet: neverCrit(priestSheet([GLYPH])) });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }]));
  run(l.world, 100, l.systems);
  // Weakened Soul gone (it lasts 15 s, the shield 30 s) and the shield worn down below a fresh one: no exclusion, no bounce.
  l.tank.auras = l.tank.auras.filter((a) => a.spell !== WEAKENED_SOUL);
  heldOf(l.tank, PWS)!.amounts = { 0: 1 };
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }]));
  run(l.world, 1600, l.systems);
  assert.equal(l.tank.auras.filter((a) => a.spell === PWS).length, 1, "one shield, refreshed");
  assert.equal(eventsOf(l.world.events, "heal").filter((e) => e.spell === GLYPH_HEAL).length, 2);
});

test("the T10 4P: PW:S's amount is 5 % higher on base and bonus with 70798 than without", () => {
  const amountWith = (has: boolean) => {
    const s = priestSheet([]);
    const sheet = has ? s : { ...s, auras: s.auras.filter((a) => a !== T10_4P), auraEffects: s.auraEffects.filter((e) => e.spell !== T10_4P) };
    const l = priestLab(() => null, { enable: true, sheet });
    l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }]));
    run(l.world, 100, l.systems);
    return heldOf(l.tank, PWS)!.amounts![0]!;
  };
  const a = amountWith(true), b = amountWith(false);
  assert.ok(priestSheet().auras.includes(T10_4P), "the T10 4P on her premade sheet (Gear.ts)");
  assert.ok(a > b, `${a} > ${b}`);
  assert.ok(Math.abs(a / b - 1.05) < 0.01, `ratio ${a / b}`);
});
