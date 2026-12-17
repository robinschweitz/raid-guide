// S1b Task 10: enableCaster checks every aura that can proc from the kit's casts, the spells they and the kit's scripts
// cast, and the kit's own scripts, so that what is not built fails at enable, naming the aura, not at its first proc.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { auraScripts, spellScripts } from "../src/engine/spells/hooks.ts";
import { POSITIVITY_CHECKED, procHit } from "../src/engine/spells/procs.ts";
import { defineSpellForTest, procOf, recordOf, spellInfo, type SpellRecord } from "../src/engine/spells/data.ts";
import { lab } from "./spell-helpers.ts";

const premade = (): Sheet => sheetOf({ cls: "mage", role: "ranged", race: 7, icc: true, enhancements: true });
const mage = (sheet: Sheet = premade()) => {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  return addUnit(world, { kind: "player", name: "Mage", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
};
/** A made-up passive aura on the premade's sheet: Arcane Concentration's record with other proc flags and aura types. */
const ARCANE_CONCENTRATION = 12577, MADE_UP = 990101;
function withMadeUpAura(t: { after: (f: () => void) => void }, over: { procFlags: number; aura: number }): Sheet {
  const record = recordOf(ARCANE_CONCENTRATION)!;
  const effects = record.effects.map((e) => ({ ...e, aura: over.aura }));
  t.after(defineSpellForTest(MADE_UP, { ...record, effects }, { ...procOf(ARCANE_CONCENTRATION)!, procFlags: over.procFlags }));
  const sheet = premade();
  return { ...sheet, auras: [...sheet.auras, MADE_UP] };
}

test("the premade Fire Mage with its gear, gems and enchants enables: every aura that can proc from its kit is built", () => {
  enableCaster(mage());
});

test("an unbuilt script of such an aura is an error at enable, naming it", () => {
  const ignite = auraScripts["spell_mage_ignite"]!;
  delete auraScripts["spell_mage_ignite"];
  try { assert.throws(() => enableCaster(mage()), /12848.*spell_mage_ignite is not built/); }
  finally { auraScripts["spell_mage_ignite"] = ignite; }
});

test("a kit spell's unbuilt script is an error at enable (Living Bomb's spell_mage_living_bomb)", () => {
  const bomb = auraScripts["spell_mage_living_bomb"]!;
  delete auraScripts["spell_mage_living_bomb"];
  try { assert.throws(() => enableCaster(mage()), /55360.*spell_mage_living_bomb is not built/); }
  finally { auraScripts["spell_mage_living_bomb"] = bomb; }
});

test("a script's spell script that is not built is an error at enable (Burnout's drain 44450)", () => {
  const drain = spellScripts["spell_mage_burnout_trigger"]!;
  delete spellScripts["spell_mage_burnout_trigger"];
  try { assert.throws(() => enableCaster(mage()), /44450.*spell_mage_burnout_trigger is not built/); }
  finally { spellScripts["spell_mage_burnout_trigger"] = drain; }
});

test("a triggered spell whose positivity is not checked is an error at enable, naming the aura that casts it", () => {
  // Clearcasting 12536, cast by Arcane Concentration 12577: every proc event of its casts asks SpellInfo::IsPositive.
  POSITIVITY_CHECKED.delete(12536);
  try { assert.throws(() => enableCaster(mage()), /12577.*12536.*positivity/); }
  finally { POSITIVITY_CHECKED.add(12536); }
});

test("an unbuilt proc type on an aura the kit's casts reach is an error at enable (RAID_PROC_FROM_CHARGE 223; PROC_TRIGGER_DAMAGE 43 is built since S6a Task 5)", (t) => {
  const sheet = withMadeUpAura(t, { procFlags: 0x10000, aura: 223 });
  assert.throws(() => enableCaster(mage(sheet)), /990101.*proc of aura type 223 is not built/);
});

test("an aura whose proc flags the kit never raises is not a candidate: taken melee hits (as Molten Armor's) enable", (t) => {
  // TAKEN_MELEE_AUTO_ATTACK 0x8: the runner raises it nowhere, so the unbuilt type cannot be reached.
  const sheet = withMadeUpAura(t, { procFlags: 0x8, aura: 223 });
  enableCaster(mage(sheet));
});

// The T10 4P bonus 70748's entry with its Mirror Image mask (mask1 0x200000) moved to a mage family bit no spell of the kit has: the kit
// holds Mirror Image 55342 since 17 Dec 2026 (the guardians), which meets the real mask.
test("an aura whose family mask no spell the kit casts meets is not a candidate (the T10 4P bonus 70748's entry, another mage mask)", (t) => {
  const record = recordOf(ARCANE_CONCENTRATION)!;
  const effects = record.effects.map((e) => ({ ...e, aura: 223 }));
  t.after(defineSpellForTest(MADE_UP, { ...record, effects }, { ...procOf(70748)!, familyMask: [0, 0, 0x80000000], procFlags: 0x10000 }));
  const sheet = premade();
  enableCaster(mage({ ...sheet, auras: [...sheet.auras, MADE_UP] }));
});

/** Burnout's script with another casts list (restored after): the made-up casts it declares are checked at enable. */
function burnoutCasts(t: { after: (f: () => void) => void }, casts: readonly number[]): void {
  const real = auraScripts["spell_mage_burnout"]!;
  auraScripts["spell_mage_burnout"] = { ...real, casts };
  t.after(() => { auraScripts["spell_mage_burnout"] = real; });
}
/** A made-up spell, its positivity checked as negative (the rules are AzerothCore's, only the input is made up). */
function madeUp(t: { after: (f: () => void) => void }, id: number, base: number, over: (r: SpellRecord) => SpellRecord): void {
  t.after(defineSpellForTest(id, over(recordOf(base)!)));
  POSITIVITY_CHECKED.add(id);
  t.after(() => { POSITIVITY_CHECKED.delete(id); });
}

test("a script's declared cast is checked at enable, naming the script (scripts/casts.ts)", (t) => {
  t.after(defineSpellForTest(990201, recordOf(12654)!));
  burnoutCasts(t, [44450, 990201]);
  assert.throws(() => enableCaster(mage()), /44472.*spell_mage_burnout casts 990201: spell 990201: its positivity/);
});

test("a script that casts a spell it does not declare fails at that cast, naming the script", (t) => {
  // Burnout's drain left out of its list: nothing at enable then reaches 44450, so the enable cannot see the hook's cast;
  // the cast itself refuses it (hooks.ts checkScriptCast).
  burnoutCasts(t, []);
  const w = lab(() => null);
  assert.throws(() => procHit(w.world, w.mage, w.dummy, spellInfo(42833), { spell: 42833, applied: [] }, { damage: 1000, crit: true, miss: false }, 0),
    /script spell_mage_burnout casts spell 44450, which its casts list .* does not declare/);
});

test("the static throws of a cast are errors at enable: two DoTs, a health tick, target flags", (t) => {
  const cases: [number, (r: SpellRecord) => SpellRecord, RegExp][] = [
    // Ignite's DoT with a second PERIODIC_DAMAGE effect (auras.ts checkAuraBuilt).
    [12654, (r) => ({ ...r, effects: r.effects.map((e) => ({ ...e, aura: 3 })) }), /two periodic-damage effects/],
    // (S2a2 Task 2 builds every magic school's crit; checkCritBuilt's one throw left, a ranged damage class, is caught first
    // at enable by the ranged procs' check, and engine-spell-rolls.test.ts tests it.)
    // (A health tick, OBS_MOD_HEALTH at any amount, is built since the manual warlock's Fel Armor: HandlePeriodicHealAurasTick.)
    // Scorch with a unit target flag the runner does not build (cast.ts checkTargetFlags): TARGET_FLAG_UNIT_PARTY (TARGET_FLAG_UNIT_RAID is
    // built since S7a2 Task 2).
    [42859, (r) => ({ ...r, cast: { ...r.cast!, targets: 0x8 } }), /target flags/],
  ];
  cases.forEach(([base, over, error], n) => {
    const id = 990210 + n;
    madeUp(t, id, base, over);
    const real = auraScripts["spell_mage_burnout"]!;
    auraScripts["spell_mage_burnout"] = { ...real, casts: [44450, id] };
    try { assert.throws(() => enableCaster(mage()), error); }
    finally { auraScripts["spell_mage_burnout"] = real; }
  });
});
