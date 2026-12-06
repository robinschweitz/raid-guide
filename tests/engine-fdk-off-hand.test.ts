import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { frostLab, frostSheet, mirrored, scripted } from "./frost-helpers.ts";

// S12a1 Task 4: the off-hand strikes and Threat of Thassarian (DK l.2816–2883).

const TOT = 66192, OBLITERATE = 51425, OBLITERATE_OH = 66974, PLAGUE_STRIKE = 49921, PLAGUE_STRIKE_OH_R1 = 66216, BLOOD_STRIKE = 49930, BLOOD_STRIKE_OH = 66979;
const dmg = (lab: ReturnType<typeof frostLab>, spell: number, amounts?: Record<number, number>) =>
  weaponEffectDamage(lab.world, lab.dk, lab.dummy, spellInfo(spell), { spell, applied: [] }, scripted(0.5), amounts);

test("the off-hand Obliterate's fixed 292 is doubled (SE l.3815–3818, physical): with one weapon in both hands it equals the main hand's 584", () => {
  const lab = frostLab(() => null, { sheet: mirrored(frostSheet([])) });
  // The off hand's own factor (0.5 × 1.25) stays: compare with the main hand's strike at that factor.
  const main = frostLab(() => null, { sheet: { ...mirrored(frostSheet([])), mainHand: { ...frostSheet([]).mainHand!, totalPct: frostSheet([]).offHand!.totalPct } } });
  assert.equal(dmg(lab, OBLITERATE_OH), dmg(main, OBLITERATE));
});

test("Threat of Thassarian: Obliterate's hit casts 66974 at the target (rank 4 → GetSpellWithRank(66198, 4))", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dummy, systems } = frostLab(castSequence([OBLITERATE]), { seed, enable: true, keep: [TOT] });
    run(world, 100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === OBLITERATE)) continue;
    const oh = eventsOf(world.events, "damage").filter((e) => e.spell === OBLITERATE_OH);
    assert.equal(oh.length, 1);
    assert.equal(oh[0]!.unit, dummy.id);
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("a main-hand miss, dodge or parry still casts the off-hand strike (HitMask 0x477), which cannot miss (SPELL_ATTR3_ALWAYS_HIT)", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { world, systems } = frostLab(castSequence([BLOOD_STRIKE]), { seed, enable: true, keep: [TOT] });
    run(world, 100, systems);
    if (!eventsOf(world.events, "miss").some((e) => e.spell === BLOOD_STRIKE)) continue;
    assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === BLOOD_STRIKE_OH));
    assert.ok(!eventsOf(world.events, "miss").some((e) => e.spell === BLOOD_STRIKE_OH));
    return;
  }
  assert.fail("200 seeds without a main-hand miss");
});

test("the Plague Strike quirk: rank 6 casts 66216, rank 1, outside any chain (GetSpellWithRank(66216, 6) = 66216; Fable Q4)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, systems } = frostLab(castSequence([PLAGUE_STRIKE]), { seed, enable: true, keep: [TOT] });
    run(world, 100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === PLAGUE_STRIKE)) continue;
    assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === PLAGUE_STRIKE_OH_R1));
    assert.ok(!eventsOf(world.events, "damage").some((e) => e.spell === 66992));
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("no off-hand weapon: no off-hand strike (haveOffhandWeapon, after the roll)", () => {
  const sheet = { ...frostSheet([TOT]), offHand: null };
  for (let seed = 1; seed <= 40; seed++) {
    const { world, systems } = frostLab(castSequence([OBLITERATE]), { seed, enable: true, sheet });
    run(world, 100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === OBLITERATE)) continue;
    assert.ok(!eventsOf(world.events, "damage").some((e) => e.spell === OBLITERATE_OH));
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("the off-hand strike is triggered: it gives no runic power and no rune (66974 has neither) and procs nothing of the DK's", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, systems } = frostLab(castSequence([OBLITERATE]), { seed, enable: true, keep: [TOT] });
    run(world, 100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === OBLITERATE)) continue;
    assert.equal(dk.power, 150, "the main strike's 15 only");
    return;
  }
  assert.fail("40 seeds without a hit");
});

// The equipment check of a passive item aura (Aura::GetProcEffectMask SA l.2349–2387): Threat of Thassarian 66192 asks for a one-handed
// weapon class (EquippedItemClass 2, subclass mask 41105: axe, mace, sword, fist, dagger) in the hand of the event's attack type.
test("the equipment check: a main hand outside 66192's subclass mask (a two-handed axe, subclass 1) gives no off-hand strike", () => {
  const base = frostSheet([TOT]);
  const twoHanded = { ...base, mainHand: { ...base.mainHand!, subclass: 1 } };
  for (let seed = 1; seed <= 40; seed++) {
    const { world, systems } = frostLab(castSequence([OBLITERATE]), { seed, enable: true, keep: [TOT], sheet: twoHanded });
    run(world, 100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === OBLITERATE)) continue;
    assert.ok(!eventsOf(world.events, "damage").some((e) => e.spell === OBLITERATE_OH));
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("the equipment check reads the hand of the event's attack type: an off hand outside the mask still lets a main-hand strike proc", () => {
  const base = frostSheet([TOT]);
  const odd = { ...base, offHand: { ...base.offHand!, subclass: 1 } };
  for (let seed = 1; seed <= 40; seed++) {
    const { world, systems } = frostLab(castSequence([OBLITERATE]), { seed, enable: true, keep: [TOT], sheet: odd });
    run(world, 100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === OBLITERATE)) continue;
    assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === OBLITERATE_OH));
    return;
  }
  assert.fail("40 seeds without a hit");
});
