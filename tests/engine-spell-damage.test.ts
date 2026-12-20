import { test } from "node:test";
import assert from "node:assert/strict";
import { validateAttribute6, castSpeedOf, castTimeOf, cooldownOf, critDamage, damageDone, damageTaken, gcdOf, powerCostOf, spellPowerShare, threatOf, effectValue } from "../src/engine/spells/damage.ts";
import { spellInfo, type SpellInfo } from "../src/engine/spells/data.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { createRng } from "../src/engine/rng.ts";
import { createWorld } from "../src/engine/world.ts";
import type { Unit } from "../src/engine/types.ts";

const f = Math.fround;
const base = { pos: { x: 0, y: 0 }, facing: 0, combatReach: 1.5, runSpeed: 7, hp: 1000000, maxHp: 1000000, alive: true, target: null, move: { kind: "none" as const }, threat: [], auras: [], cast: null, swingAt: 0, ai: {} };
const mage = (): Unit => ({ ...base, id: 0, kind: "player", name: "M", cls: "mage", role: "ranged", level: 80, sheet: sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, enhancements: false }) });
/** The damage done reads a world only for the victim's creature type (MOD_DAMAGE_DONE_VERSUS), which no aura of the mage has. */
const WORLD = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
const boss = (): Unit => ({ ...base, id: 1, kind: "boss", name: "Dummy", level: 83 });
/** Fireball with changed fields, as a spell the data does not have. */
const fireballWith = (id: number, cast: Partial<SpellInfo["cast"]>, attributes?: number): SpellInfo => {
  const s = spellInfo(42833);
  return { ...s, id, attributes: attributes ?? s.attributes, cast: { ...s.cast, ...cast } };
};
const ex = (index: number, bit: number): number[] => { const a = [0, 0, 0, 0, 0, 0, 0]; a[index - 1] = bit; return a; };
/** Playing with Fire's +3 % as GetTotalAuraMultiplier builds it in float32. */
const PLAYING_WITH_FIRE = f(1 + f(f(1 * 3) / 100));

test("Fireball's value: points + per level … + dieSides − 1 (SI CalcValue l.419–448)", () => {
  const m = mage(), s = spellInfo(42833), e = s.effects[0]!, rng = createRng(1);
  // Points per level 5.2 from base level 78 to the caster's 80 (max level 82): +10 whole points.
  const low = e.points + Math.trunc(f(2 * f(e.perLevel)));
  assert.equal(low - e.points, 10);
  // No ALL_EFFECTS or EFFECT1 spell mod on Fireball in the premade.
  assert.equal(applyModF(m, s, OP.ALL_EFFECTS, 100), 100);
  assert.equal(applyModF(m, s, OP.EFFECT1, 100), 100);
  const seen = new Set<number>();
  for (let i = 0; i < 2000; i++) {
    const v = effectValue(m, s, e, rng);
    assert.ok(v >= low && v <= low + e.dieSides - 1, String(v));
    seen.add(v);
  }
  assert.ok(seen.size > 200, "the roll covers the range");
});

test("spell power share in float32 (U l.8689–8700): Empowered Fire's flat +15, at 1500 spell power Fireball 1725, Pyroblast 1949", () => {
  const m = mage();
  m.sheet!.spellPower = 1500;
  assert.equal(applyModF(m, spellInfo(42833), OP.BONUS_MULTIPLIER, 100), 115);
  assert.equal(spellPowerShare(m, spellInfo(42833), 0, "direct"), 1725);
  assert.equal(spellPowerShare(m, spellInfo(42891), 0, "direct"), 1949);
  // In doubles 1500 × 1.15 is 1724.99…: the float32 steps are what give the server's 1725.
  assert.equal(Math.trunc(1500 * ((1 * 100 + 15) / 100)), 1724);
});

test("damage done (U l.8536–8708): (value + the spell power share) × done mods, then the DAMAGE spell mod, in float32", () => {
  const m = mage(), s = spellInfo(42833);
  const share = spellPowerShare(m, s, 0, "direct");
  // Playing with Fire: MOD_DAMAGE_PERCENT_DONE +3 % on all magic schools; Molten Fury only below 35 %.
  const expected = Math.trunc(applyModF(m, s, OP.DAMAGE, f(f(1000 + share) * PLAYING_WITH_FIRE)));
  assert.equal(damageDone(WORLD, m, boss(), s, 0, 1000, "direct"), expected);
});

test("Molten Fury: +12 % below CountPctFromMaxHealth(35) (U l.8281–8287, Unit.h l.1130)", () => {
  const m = mage(), s = spellInfo(42833), full = damageDone(WORLD, m, boss(), s, 0, 1000, "direct");
  assert.ok(Math.abs(damageDone(WORLD, m, { ...boss(), hp: 300000 }, s, 0, 1000, "direct") / full - 1.12) < 0.002);
  assert.equal(damageDone(WORLD, m, { ...boss(), hp: 350000 }, s, 0, 1000, "direct"), full, "350000 of 1000000 is not below 35 %");
  assert.ok(damageDone(WORLD, m, { ...boss(), hp: 349999 }, s, 0, 1000, "direct") > full);
});

test("IGNORE_CASTER_MODIFIERS: no done mods, no spell power, no spell mods (U l.8541, SI l.1356)", () => {
  const m = mage(), s = fireballWith(42833, { attributesEx: ex(3, 0x20000000) });
  assert.equal(damageDone(WORLD, m, boss(), s, 0, 1000, "direct"), 1000);
  assert.equal(castTimeOf(m, s), Math.trunc(f(3500 * castSpeedOf(m))));
});

test("a spell of damage class NONE without a bonus row: value × done mods only (U l.8681–8686)", () => {
  const s = fireballWith(1, { dmgClass: 0 });
  assert.equal(damageDone(WORLD, mage(), boss(), s, 0, 1000, "direct"), Math.trunc(f(1000 * PLAYING_WITH_FIRE)));
});

test("damage taken on a dummy without auras is the damage (U l.8710–8810)", () => {
  assert.equal(damageTaken(mage(), boss(), spellInfo(42833), 5000, "direct"), 5000);
});

test("crit damage: +50 % for a magic spell, then Burnout's CRIT_DAMAGE_BONUS +50 % on the bonus part (U l.9200–9235)", () => {
  const m = mage(), s = spellInfo(42833);
  const bonus = Math.trunc(applyModF(m, s, OP.CRIT_DAMAGE_BONUS, 2000 + Math.trunc(2000 / 2) - 2000));
  assert.equal(bonus, 1500);
  assert.equal(critDamage(m, boss(), s, 2000), bonus + 2000);
});

test("cast time: (3500 − 500 Improved Fireball − 150 Glyph of Fireball) × the float cast speed, whole ms (SI l.2777–2790, O l.3502–3538)", () => {
  const m = mage(), s = spellInfo(42833);
  assert.ok(Math.abs(castSpeedOf(m) - 1 / (1 + m.sheet!.spellHaste / 100)) < 1e-6);
  assert.equal(applyModF(m, s, OP.CASTING_TIME, s.cast.castTime), 2850);
  assert.equal(castTimeOf(m, s), Math.trunc(f(2850 * castSpeedOf(m))));
});

test("GCD: 1500 × the cast speed for category 133, at least 1000 (S l.9264–9305)", () => {
  const m = mage();
  assert.equal(gcdOf(m, spellInfo(42833)), Math.max(1000, Math.trunc(f(1500 * castSpeedOf(m)))));
  // An ability keeps 1500 (S l.9293).
  assert.equal(gcdOf(m, fireballWith(42833, {}, spellInfo(42833).attributes | 0x10)), 1500);
});

test("GCD: none for Living Bomb's explosion (StartRecoveryTime 0, S l.9268–9276)", () => {
  assert.equal(gcdOf(mage(), spellInfo(55362)), 0);
});

test("cooldown: RecoveryTime, else the category's (P l.11167–11193)", () => {
  const m = mage();
  assert.equal(cooldownOf(m, spellInfo(42873)), 8000, "Fire Blast: category 8000, no recovery");
  assert.equal(cooldownOf(m, fireballWith(1, { recovery: 5000, categoryRecovery: 8000 })), 5000);
  assert.equal(cooldownOf(m, fireballWith(1, { recovery: 0, categoryRecovery: 0 })), 0);
});

test("power cost: CalculatePct(base mana, percentage), then the COST spell mod (SI l.2829–2915)", () => {
  const m = mage(), s = spellInfo(42833);
  const cost = Math.max(0, Math.trunc(applyModF(m, s, OP.COST, Math.trunc(f(f(m.sheet!.baseMana * s.cast.manaCostPct) / 100)) + s.cast.manaCost)));
  assert.equal(powerCostOf(m, s), cost);
});

test("threat: damage × spell_threat × the THREAT mod × MOD_THREAT by school (TM l.716–768): Burning Soul −20 % fire", () => {
  const m = mage(), s = spellInfo(42833);
  assert.equal(threatOf(m, s, 1000), f(applyModF(m, s, OP.THREAT, 1000) * f(1 + f(f(1 * -20) / 100))));
  assert.ok(Math.abs(threatOf(m, s, 1000) - applyModF(m, s, OP.THREAT, 1000) * 0.8) < 1e-3);
});

test("not built yet: each is an error, not a silent skip", () => {
  const m = mage(), fb = spellInfo(42833);
  // Built in S8a1 Task 4: a ranged-slot spell's 500 ms (SI l.2777–2792) comes before the haste, as a 500 ms longer cast would.
  assert.equal(castTimeOf(m, fireballWith(42833, {}, fb.attributes | 0x2)), castTimeOf(m, fireballWith(42833, { castTime: fb.cast!.castTime + 500 })));
  const unarmed = mage();
  unarmed.sheet = { ...unarmed.sheet!, ranged: null };
  assert.throws(() => castTimeOf(unarmed, fireballWith(42833, { dmgClass: 3 })), /ranged cast time without a ranged weapon/);
  // Happiness (power type 4) is not built; rage and energy are (the warriors and the rogues, 11 Dec 2026).
  assert.throws(() => powerCostOf(m, fireballWith(42833, { powerType: 4 })), /power type 4/);
  // MOD_COOLDOWN (aura 196, P l.11176) on the caster.
  const cd = mage();
  cd.sheet!.auraEffects.push({ spell: 42833, i: 0, aura: 196, amount: -1, misc: 0, miscB: 0 });
  assert.throws(() => cooldownOf(cd, fb), /MOD_COOLDOWN/);
});

test("SPELL_ATTR6_IGNORE_CASTER_DAMAGE_MODIFIERS (SI l.1655–1677): a direct spell takes only a lowering aura or the caster's own of its family, a DoT none", () => {
  const m = mage(), plain = spellInfo(42833), marked = fireballWith(42833, { attributesEx: ex(6, 0x20000000) });
  const aura = (amount: number, source: number, family: number) => ({ spell: 1, amount, source, family });
  assert.equal(validateAttribute6(plain, "direct", aura(10, 99, 0), m), true, "without the attribute every aura");
  assert.equal(validateAttribute6(marked, "direct", aura(10, 99, marked.family), m), false, "another caster's");
  assert.equal(validateAttribute6(marked, "direct", aura(10, m.id, marked.family + 1), m), false, "another family's");
  assert.equal(validateAttribute6(marked, "direct", aura(10, m.id, marked.family), m), true, "his own, of the spell's family");
  assert.equal(validateAttribute6(marked, "direct", aura(-10, 99, 0), m), true, "a lowering one");
  assert.equal(validateAttribute6(marked, "dot", aura(-10, m.id, marked.family), m), false, "a DoT");
});

test("mechanic damage taken (U l.8735–8762; the Feral Druid, 11 Dec 2026): a victim's MOD_MECHANIC_DAMAGE_TAKEN_PERCENT counts for a spell of that mechanic only", () => {
  const m = mage(), fb = spellInfo(42833);
  // Misc 15 (bleed): Fireball has no mechanic, so the aura does nothing; a made-up Fireball with effect 0's mechanic bleed takes +10 %.
  const victim: Unit = { ...boss(), sheet: { auraEffects: [{ spell: 48566, i: 1, aura: 255, amount: 10, misc: 15, miscB: 0 }] } as unknown as NonNullable<Unit["sheet"]> };
  const plain = damageTaken(m, { ...boss() }, fb, 5000, "direct");
  assert.equal(damageTaken(m, victim, fb, 5000, "direct"), plain);
  const bleed = { ...fb, effects: fb.effects.map((e) => e.i === 0 ? { ...e, mechanic: 15 } : e) };
  assert.equal(damageTaken(m, victim, bleed, 5000, "direct"), Math.trunc(Math.fround(plain * 1.1)));
});
