import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { createRng, next } from "../src/engine/rng.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { BLOOD_PLAGUE, FROST_FEVER, diseased, frostLab, frostSheet, heldOf, scripted, without } from "./frost-helpers.ts";

// S12a1 Task 2: Obliterate 51425 (SE l.3741–3757), Annihilation, the Glyph of Obliterate and the T10 2P.

const OBLITERATE = 51425, ANNIHILATION = 51473, GLYPH = 58671, T10_2P = 70655, MERCILESS = 49538, TUNDRA = 50130;
/**
 * The premade's sheet without Merciless Combat and Tundra Stalker (OVERRIDE_CLASS_SCRIPTS 7277, Task 3): Tundra Stalker's + 15 % on a
 * victim holding Frost Fever of any caster would mix into the disease ratios below.
 */
const bare = (...ids: number[]) => [MERCILESS, TUNDRA, ...ids].reduce((s, id) => without(s, id), frostSheet([]));
const lab = (...ids: number[]) => frostLab(() => null, { sheet: bare(...ids) });
const hit = (lab: ReturnType<typeof frostLab>, draw = 0.5) =>
  weaponEffectDamage(lab.world, lab.dk, lab.dummy, spellInfo(OBLITERATE), { spell: OBLITERATE, applied: [] }, scripted(draw));

test("Obliterate: + 12.5 % a disease of this caster (SE l.3741–3757: e2 25 × diseases / 2)", () => {
  const none = lab(), two = lab();
  diseased(two, 2);
  assert.ok(Math.abs(hit(two) / hit(none) - 1.25) < 0.002, `${hit(two) / hit(none)}`);
});

test("another caster's diseases add nothing (GetDiseasesByCaster by the caster's guid, U l.5921–5975)", () => {
  const none = lab(), other = lab();
  diseased(other, 2, other.dummy);
  assert.equal(hit(other), hit(none));
});

test("with Annihilation 3/3 (51473 e0 100) the diseases stay; the roll still draws (roll_chance_i, SE l.3746–3748)", () => {
  const held = lab();
  diseased(held, 2);
  hit(held);
  assert.ok(heldOf(held.dummy, BLOOD_PLAGUE) && heldOf(held.dummy, FROST_FEVER));
  // The same call without Annihilation draws one roll less: the streams then differ by exactly one draw.
  const a = lab(), b = lab(ANNIHILATION);
  const ra = createRng(7), rb = createRng(7);
  weaponEffectDamage(a.world, a.dk, a.dummy, spellInfo(OBLITERATE), { spell: OBLITERATE, applied: [] }, ra);
  weaponEffectDamage(b.world, b.dk, b.dummy, spellInfo(OBLITERATE), { spell: OBLITERATE, applied: [] }, rb);
  next(rb);
  assert.equal(ra.s, rb.s);
});

test("without Annihilation Obliterate consumes this caster's diseases (GetDiseasesByCaster mode 1: RemoveAura by id and caster)", () => {
  const l = lab(ANNIHILATION);
  diseased(l, 2);
  diseased(l, 1, l.dummy);
  const before = hit(l);
  assert.ok(before > 0);
  assert.equal(heldOf(l.dummy, FROST_FEVER), undefined);
  assert.equal(l.dummy.auras.filter((a) => a.spell === BLOOD_PLAGUE).length, 1, "the other caster's Blood Plague stays");
  assert.equal(l.dummy.auras.find((a) => a.spell === BLOOD_PLAGUE)!.source, l.dummy.id);
});

test("the Glyph of Obliterate: e1's 80 % becomes 100 % (58671 e0 ADD_FLAT misc 12 EFFECT2 +20)", () => {
  const glyph = lab(), none = lab(GLYPH);
  assert.ok(Math.abs(hit(glyph) / hit(none) - 1.25) < 0.002, `${hit(glyph) / hit(none)}`);
});

test("the T10 2P: + 10 % (70655 e0 ADD_PCT_MODIFIER DAMAGE on Obliterate and Scourge Strike)", () => {
  const set = lab(), none = lab(T10_2P);
  assert.ok(Math.abs(hit(set) / hit(none) - 1.1) < 0.002, `${hit(set) / hit(none)}`);
});

test("Obliterate through the runner: one frost and one unholy rune, 15 runic power on a hit", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, systems } = frostLab(castSequence([OBLITERATE]), { seed, enable: true, sheet: bare() });
    run(world, 100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === OBLITERATE)) continue;
    assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === OBLITERATE));
    assert.equal(dk.power, 150);
    return;
  }
  assert.fail("40 seeds without a hit");
});
