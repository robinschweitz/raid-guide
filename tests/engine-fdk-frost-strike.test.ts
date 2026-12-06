import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { meleeSpellDamageTaken, weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { frostLab, frostSheet, mirrored, scripted, without } from "./frost-helpers.ts";

const FROST_STRIKE = 55268, FROST_STRIKE_OH = 66962, BLOOD_OF_THE_NORTH = 54637, TOT = 66192;
const dmg = (lab: ReturnType<typeof frostLab>, spell: number, amounts?: Record<number, number>) =>
  weaponEffectDamage(lab.world, lab.dk, lab.dummy, spellInfo(spell), { spell, applied: [] }, scripted(0.5), amounts);

test("the off-hand Frost Strike's 125 is not doubled (frost: SE l.3810 isPhysical); with one weapon it equals the main strike at 125", () => {
  const sheet = mirrored(frostSheet([]));
  const off = frostLab(() => null, { sheet });
  const main = frostLab(() => null, { sheet: { ...sheet, mainHand: { ...sheet.mainHand!, totalPct: sheet.offHand!.totalPct } } });
  assert.equal(dmg(off, FROST_STRIKE_OH), dmg(main, FROST_STRIKE, { 0: 125 }));
});

test("Blood of the North's e1: + 10 % on Frost Strike (54637 ADD_PCT DAMAGE, mask [0x400000, 4, 0])", () => {
  const all = frostLab(), bare = frostLab(() => null, { sheet: without(frostSheet([]), BLOOD_OF_THE_NORTH) });
  assert.ok(Math.abs(dmg(all, FROST_STRIKE) / dmg(bare, FROST_STRIKE) - 1.1) < 0.002);
});

test("Frost Strike through the runner: 32 runic power with the glyph, frost damage, its off-hand strike with ToT", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, systems } = frostLab(castSequence([FROST_STRIKE]), { seed, enable: true, keep: [TOT] });
    dk.power = 1000;
    run(world, 100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === FROST_STRIKE)) continue;
    assert.equal(dk.power, 680);
    assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === FROST_STRIKE));
    assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === FROST_STRIKE_OH));
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("Frost Strike is not reduced by armour (CalcArmorReducedDamage only for a physical school, U l.1545–1550)", () => {
  // The armour step is meleeSpellDamageTaken's (CalculateSpellDamageTaken): Obliterate's physical 1000 loses the dummy's armour, Frost Strike's not.
  const lab = frostLab();
  const taken = (spell: number) => meleeSpellDamageTaken(lab.world, lab.dk, lab.dummy, spellInfo(spell), 1000, false, scripted(0.99)).damage;
  assert.ok(taken(51425) < 1000);
  assert.equal(taken(FROST_STRIKE), 1000);
});
