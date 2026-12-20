import { test } from "node:test";
import assert from "node:assert/strict";
import { critChance, critDoneChance, missChance, resistTable, rollMiss, rollResist } from "../src/engine/spells/rolls.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { createRng } from "../src/engine/rng.ts";
import type { Unit } from "../src/engine/types.ts";

const base = { pos: { x: 0, y: 0 }, facing: 0, combatReach: 1.5, runSpeed: 7, hp: 1, maxHp: 1, alive: true, target: null, move: { kind: "none" as const }, threat: [], auras: [], cast: null, swingAt: 0, ai: {} };
const mage = (): Unit => ({ ...base, id: 0, kind: "player", name: "M", cls: "mage", role: "ranged", level: 80, sheet: sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, enhancements: false }) });
const boss = (level = 83): Unit => ({ ...base, id: 1, kind: "boss", name: "Dummy", level });

test("miss against a level-83 creature: 94 − (3 − 2) × 11 = 83 % base, + the sheet's spell hit, in hundredths (O l.3566–3611)", () => {
  const m = mage();
  const hit = Math.min(10000, Math.max(100, 8300 + Math.trunc(m.sheet!.spellHit * 100)));
  // The Fire Mage's premade has Arcane Focus (+3 % hit to arcane spells only), so Fireball gets none of it.
  assert.equal(missChance(m, boss(), spellInfo(42833)), 10000 - hit);
});

test("miss against a level-80 creature: 96 % base (levelDiff < 3)", () => {
  const m = mage();
  assert.equal(missChance(m, boss(80), spellInfo(42833)), 10000 - Math.min(10000, 9600 + Math.trunc(m.sheet!.spellHit * 100)));
});

test("crit against a level-83 creature: the sheet's fire crit + spell mods − 2.1 (U l.9111–9115)", () => {
  const m = mage();
  const at80 = critChance(m, boss(80), spellInfo(42833));
  const at83 = critChance(m, boss(83), spellInfo(42833));
  assert.ok(Math.abs(at80 - at83 - 2.1) < 1e-9);
  assert.ok(at80 > m.sheet!.spellCrit, "World in Flames and the Glyph of Fireball add crit to Fireball");
});

test("resist table at level 80 against 83: 15 / (15 + 400) average; 0, 10, 20 % weighted 1 − 7.5a, 5a, 2.5a (U l.2306–2389)", () => {
  const a = 15 / 415;
  const table = resistTable(80, 83, 0);
  assert.ok(Math.abs(table[0]! - (1 - 7.5 * a)) < 1e-6);
  assert.ok(Math.abs(table[1]! - 5 * a) < 1e-6);
  assert.ok(Math.abs(table[2]! - 2.5 * a) < 1e-6);
  assert.equal(table.slice(3).reduce((x, y) => x + y, 0), 0);
});

test("resist over many rolls averages about 3.6 % of the damage", () => {
  const rng = createRng(7);
  let resisted = 0;
  for (let i = 0; i < 20000; i++) resisted += rollResist(rng, 1000, 80, 83, 0);
  assert.ok(Math.abs(resisted / 20000 / 1000 - 15 / 415) < 0.003);
});

// Held auras come from records in characters.json: 13845 Precision (aura 55, +5), 16302 Thundering Strikes
// (aura 57, +2), 11368 Critical Mass (aura 71, fire, +6), 31860 Combat Expertise (aura 290, +6).
const held = (...spells: number[]) => spells.map((spell) => ({ spell, until: 1e9, source: 0 }));

test("held hit and crit auras are added once; the sheet's own are not counted again", () => {
  const plain = mage();
  const heldHit = { ...mage(), auras: held(13845) };
  assert.equal(missChance(plain, boss(), spellInfo(42833)) - missChance(heldHit, boss(), spellInfo(42833)), 500);
  const base = critChance(plain, boss(), spellInfo(42833));
  const withCrit = { ...mage(), auras: held(16302, 11368, 31860) };
  assert.ok(Math.abs(critChance(withCrit, boss(), spellInfo(42833)) - base - (2 + 6 + 6)) < 1e-9);
});

test("a victim's ATTACKER_SPELL_CRIT_CHANCE counts its largest positive and largest negative value only (U l.9003–9004)", () => {
  // No record carries aura 179, so the victim's sheet holds four fire effects (spell 13845's record for the class mask lookup).
  const eff = (amount: number) => ({ spell: 13845, i: 0, aura: 179, amount, misc: 4, miscB: 0 });
  const victim = { ...boss(), sheet: { auraEffects: [eff(5), eff(3), eff(-2), eff(-4)] } as unknown as Unit["sheet"] } as Unit;
  const m = mage();
  assert.ok(Math.abs(critChance(m, victim, spellInfo(42833)) - critChance(m, boss(), spellInfo(42833)) - (5 - 4)) < 1e-9);
});

test("a physical-school magic spell: no base crit, but the flat CRITICAL_CHANCE mods and the taken part apply (U l.8910–8911, l.8974–8976, l.9109–9116)", () => {
  const m = mage();
  const physical = { ...spellInfo(42833), school: 1 };
  const mods = applyModF(m, physical, OP.CRITICAL_CHANCE, 0);
  assert.ok(mods > 0, "World in Flames and the Glyph of Fireball are flat CRITICAL_CHANCE mods on Fireball");
  assert.equal(critDoneChance(m, physical), mods);
  assert.ok(Math.abs(critChance(m, boss(83), physical) - (mods - 2.1)) < 1e-9, "the level penalty of the taken part");
});

test("a caster without a sheet cannot crit (U l.8895); every magic school is built, a ranged damage class throws", () => {
  const { sheet: _sheet, ...bare } = mage();
  assert.equal(critChance(bare as Unit, boss(), spellInfo(42833)), -100);
  // S2a2 Task 2: the sheet computes every school's PLAYER_SPELL_CRIT_PERCENTAGE1 + school (sheet.ts spellCritBySchool).
  const frost = { ...spellInfo(42833), school: 16 };
  assert.doesNotThrow(() => critChance(mage(), boss(), frost));
  const ranged = { ...spellInfo(42833), cast: { ...spellInfo(42833).cast, dmgClass: 3 } };
  assert.throws(() => critChance(mage(), boss(), ranged), /crit of damage class 3 in the magic part/);
});

test("rollMiss: irand(1, 10000) < chance (O l.3632–3635): 0 never misses, 10001 always, 10000 misses unless the draw is 10000", () => {
  const rng = createRng(3);
  let at0 = 0, at10000 = 0, over = 0;
  for (let i = 0; i < 20000; i++) { if (rollMiss(rng, 0)) at0++; if (rollMiss(rng, 10000)) at10000++; if (rollMiss(rng, 10001)) over++; }
  assert.equal(at0, 0);
  assert.equal(over, 20000);
  assert.ok(at10000 >= 19990);
});
