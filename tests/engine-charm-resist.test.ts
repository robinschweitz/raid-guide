// Charmed runners Task 7: the magic resistances on the sheet (Player::UpdateResistances ST l.242–262), read by a player's spell at a
// player only [Fable, Q6]; CalcAbsorbResist's skips at a player victim (U l.2356–2359); spell resilience (ApplyResilience U l.14888–14941).
import { test } from "node:test";
import assert from "node:assert/strict";
import { critChance, missChance, rollResist, rollSpellResist, victimResistance } from "../src/engine/spells/rolls.ts";
import { createRng } from "../src/engine/rng.ts";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { avoidanceSheet } from "../src/engine/spells/avoidance.ts";
import { resilienceReduced } from "../src/engine/spells/melee.ts";
import { charmWorld } from "./charm-helpers.ts";

const HOLY = 2, FIRE = 4, SHADOW = 32, FROST_FIRE = 4 | 16;
const GIFT_OF_THE_WILD = 48470, PRAYER_OF_SHADOW_PROTECTION = 48170;

test("the sheet's resistances: the largest MOD_RESISTANCE_EXCLUSIVE per school + MOD_RESISTANCE (the kits' items carry none)", () => {
  const { unit } = charmWorld();
  const valdris = unit("Valdris");
  const sheet = valdris.sheet!;
  assert.equal(sheet.resistances.length, 7);
  assert.equal(sheet.resistances[0], sheet.armor);
  // Gift of the Wild's MOD_RESISTANCE_EXCLUSIVE of every magic school, Prayer of Shadow Protection's of shadow (records).
  assert.deepEqual(recordOf(GIFT_OF_THE_WILD)!.effects.filter((e) => e.aura === 143).map((e) => e.misc), [126]);
  assert.deepEqual(recordOf(PRAYER_OF_SHADOW_PROTECTION)!.effects.filter((e) => e.aura === 143).map((e) => [e.misc, e.points]), [[32, 130]]);
  assert.ok(sheet.auras.includes(GIFT_OF_THE_WILD) && sheet.auras.includes(PRAYER_OF_SHADOW_PROTECTION));
  const given = (spell: number) => sheet.auraEffects.find((e) => e.spell === spell && e.aura === 143)!.amount;
  const gift = given(GIFT_OF_THE_WILD), prayer = given(PRAYER_OF_SHADOW_PROTECTION);
  assert.ok(prayer > gift);
  // Only the largest exclusive amount of a school counts (SAE l.4104–4125); no MOD_RESISTANCE of a magic school on the sheet.
  assert.ok(!sheet.auraEffects.some((e) => e.aura === 22 && e.misc & 126));
  assert.deepEqual(sheet.resistances.slice(1), [gift, gift, gift, gift, prayer, gift]);
});

test("a player attacker reads the player victim's resistance, the lowest of the mask's schools; a creature attacker reads it too (24 Dec 2026)", () => {
  const { unit, boss } = charmWorld();
  const [mage, valdris] = [unit("Almaamanar"), unit("Valdris")];
  const r = valdris.sheet!.resistances;
  assert.equal(victimResistance(mage, valdris, FIRE), r[2]);
  assert.equal(victimResistance(mage, valdris, SHADOW), r[5]);
  valdris.sheet = { ...valdris.sheet!, resistances: [r[0]!, r[1]!, 40, r[3]!, 90, r[5]!, r[6]!] };
  assert.equal(victimResistance(mage, valdris, FROST_FIRE), 40, "GetResistance(mask): the lowest (U l.15968–15977)");
  assert.equal(victimResistance(boss, valdris, FIRE), 40);
  assert.equal(victimResistance(mage, boss, FIRE), 0);
});

test("no partial resist of holy or a physical school at a player victim: no roll and no draw (U l.2359); fire rolls on his resistance", () => {
  const { unit } = charmWorld();
  const [mage, valdris] = [unit("Almaamanar"), unit("Valdris")];
  const rng = createRng(7);
  const before = rng.s;
  assert.equal(rollSpellResist(rng, 10_000, mage, valdris, HOLY), 0);
  assert.equal(rollSpellResist(rng, 10_000, mage, valdris, 1), 0);
  assert.equal(rng.s, before, "no draw");
  // Fire at his resistance: rollResist's table at victimResistance (the same draw).
  const a = createRng(7), b = createRng(7);
  for (let i = 0; i < 200; i++) assert.equal(rollSpellResist(a, 10_000, mage, valdris, FIRE), rollResist(b, 10_000, mage.level, valdris.level, valdris.sheet!.resistances[2]!));
  const c = createRng(7);
  let resisted = 0;
  for (let i = 0; i < 400; i++) resisted += rollSpellResist(c, 10_000, mage, valdris, FIRE);
  assert.ok(resisted > 0);
});

test("a player victim's magic miss uses multiplier 7 (O l.3573–3580): 80 at 80 is 4 % before hit rating", () => {
  const { unit } = charmWorld();
  const [mage, valdris] = [unit("Almaamanar"), unit("Valdris")];
  const spell = spellInfo(42833);
  const hit = Math.trunc(mage.sheet!.spellHit * 100);
  assert.equal(missChance(mage, valdris, spell), 10000 - Math.min(10000, Math.max(100, 9600 + hit)));
});

test("spell resilience at a player victim: the crit chance less the resilience percent (l.9006); none for a positive spell", () => {
  const { unit } = charmWorld();
  const [mage, valdris] = [unit("Almaamanar"), unit("Valdris")];
  const fireball = spellInfo(42833);
  const resilience = avoidanceSheet(valdris).resilience;
  assert.ok(resilience > 0);
  const withResilience = critChance(mage, valdris, fireball), positiveWith = critChance(mage, valdris, fireball, undefined, true);
  const sheet = valdris.sheet!;
  valdris.sheet = { ...sheet, resilience: 0 };
  assert.equal(avoidanceSheet(valdris).resilience, 0);
  assert.ok(Math.abs(critChance(mage, valdris, fireball) - resilience - withResilience) < 1e-9);
  // A positive spell (a heal's roll): no resilience (l.8995–9008 is a harmful spell's).
  assert.equal(critChance(mage, valdris, fireball, undefined, true), positiveWith);
  valdris.sheet = sheet;
});

test("spell damage resilience (U l.1628–1634, SAE l.6409–6414): a player's hit at a player only", () => {
  const { world, unit, boss } = charmWorld();
  const [mage, valdris] = [unit("Almaamanar"), unit("Valdris")];
  assert.ok(resilienceReduced(world, mage, valdris, 10_000, false) < 10_000);
  assert.equal(resilienceReduced(world, boss, valdris, 10_000, false), 10_000);
  assert.equal(resilienceReduced(world, mage, boss, 10_000, false), 10_000);
});
