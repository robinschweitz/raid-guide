// S2c1 Task 9: the Blood tank rotation (server/rotations/blood-dk.json) loads, and decide() follows it over hand-built views.
// Its sources are the two guides (Wowhead, Mabrito 2022-08-31; Icy Veins, Sellin 2023-09-24), read 23 Nov 2026; Heart Strike in
// place of Blood Strike, Rune Tap below 50 % and the unconditional Death Strike are ours, marked in the file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decide, loadRotation, type Rotation } from "../src/engine/rotation.ts";
import type { CastRefusal } from "../src/engine/spells/castable.ts";
import type { CasterView } from "../src/engine/spells/view.ts";

const RAW = JSON.parse(readFileSync("tests/golden/server/rotations/blood-dk.json", "utf8")) as Rotation;
const rotation = loadRotation(RAW);
const DC = 49895, RS = 56815, IT = 49909, PS = 49921, PEST = 50842, DS = 49924, HS = 55262, RT = 48982, BT = 45529, ERW = 47568, FF = 55095, BP = 55078;
const both = [{ spell: FF, remains: 10000, stacks: 1 }, { spell: BP, remains: 10000, stacks: 1 }];

function view(over: Partial<CasterView> = {}, refused: Record<number, CastRefusal> = {}): CasterView {
  const castable = Object.fromEntries(rotation.spells.map((s) => [s, refused[s] ?? null]));
  return {
    at: 0, unit: 0, target: 1, targetHp: 100, hp: 100, buffs: [], debuffs: [], pending: [], cooldowns: {}, gcd: {}, mana: 0, maxMana: 0, moving: false,
    runes: null, runicPower: 0, maxRunicPower: 1300, casting: null, missiles: [], queued: [], attacking: 1, nextMelee: null, lastGcd: null, targetInMelee: true, ...over, castable,
  };
}
/** Rune Strike without its window (CasterAuraSpell 56817): refused "aura". */
const noWindow = { [RS]: "aura" } as const;

test("the file names both guides, with their authors and updates, read 23 Nov 2026", () => {
  const sources = RAW.source as Exclude<Rotation["source"], { site: string }>;
  assert.deepEqual(sources.map((s) => [s.site, s.author, s.updated, s.read]), [["Wowhead", "Mabrito", "2022-08-31", "2026-11-23"], ["Icy Veins", "Sellin", "2023-09-24", "2026-11-23"]]);
  // Our choices are marked as ours in both locales.
  for (const id of ["rune-tap", "death-strike", "heart-strike"]) {
    const notes = RAW.entries.find((e) => e.id === id)!.notes!;
    assert.match(notes.enGB, /^Our (choice|simplification)/, id);
    assert.match(notes.deDE, /^Unsere (Wahl|Vereinfachung)/, id);
  }
  assert.equal(RAW.entries.find((e) => e.id === "blood-strike")!.off, true);
});

test("Rune Strike first, whenever castable", () => assert.equal(decide(view({ debuffs: both }), rotation).intent?.spell, RS));

test("Rune Strike already queued is passed over (PB SpellCastUsefulValue.cpp l.21–28)", () => {
  const d = decide(view({ nextMelee: { spell: RS, target: 1 }, debuffs: both }), rotation);
  assert.deepEqual(d.above[0], { entry: "rune-strike", queued: true });
  assert.equal(d.intent?.spell, DS);
  // Nor again while attacking nothing: without a GCD it was chosen at the same ms without end (24 Dec 2026, a warrior's Cleave).
  assert.equal(decide(view({ nextMelee: { spell: RS, target: 1 }, attacking: null, debuffs: both }), rotation).intent?.spell, DS);
});

test("no Frost Fever: Icy Touch; then no Blood Plague: Plague Strike", () => {
  const first = decide(view({}, noWindow), rotation);
  assert.equal(first.intent?.spell, IT);
  assert.deepEqual(first.above, [{ entry: "rune-strike", refused: "aura" }, { entry: "death-coil", cond: 0, value: 0 }]);
  assert.equal(decide(view({ debuffs: [both[0]!] }, noWindow), rotation).intent?.spell, PS);
  // A disease on its way counts as applied.
  assert.equal(decide(view({ debuffs: [both[0]!], pending: [both[1]!] }, noWindow), rotation).intent?.spell, DS);
});

test("Death Coil (S2c1 Task 12): at full runic power without Rune Strike's window, before the diseases (Wowhead, Mabrito)", () => {
  assert.equal(decide(view({ runicPower: 1300 }, noWindow), rotation).intent?.spell, DC);
  assert.equal(decide(view({ runicPower: 1290 }, noWindow), rotation).intent?.spell, IT, "not full");
  const window = [{ spell: 56817, remains: 5000, stacks: 1 }];
  assert.equal(decide(view({ runicPower: 1300, buffs: window, debuffs: both }), rotation).intent?.spell, RS, "the window: Rune Strike");
  assert.deepEqual(decide(view({ runicPower: 1300, buffs: window, nextMelee: { spell: RS, target: 1 }, debuffs: both }), rotation).above.slice(0, 2),
    [{ entry: "rune-strike", queued: true }, { entry: "death-coil", cond: 1, value: true }], "Rune Strike queued, its window up: no Death Coil");
});

test("both diseases up, one ending within 3 s: Pestilence (either one)", () => {
  const ending = (spell: number) => both.map((d) => (d.spell === spell ? { ...d, remains: 2500 } : d));
  assert.equal(decide(view({ debuffs: ending(BP) }, noWindow), rotation).entry, "pestilence-refresh");
  assert.equal(decide(view({ debuffs: ending(FF) }, noWindow), rotation).entry, "pestilence-refresh-fever");
  assert.equal(decide(view({ debuffs: ending(FF) }, noWindow), rotation).intent?.spell, PEST);
});

test("both up: Death Strike, then Heart Strike when Death Strike lacks its runes; Blood Strike is off", () => {
  assert.equal(decide(view({ debuffs: both }, noWindow), rotation).intent?.spell, DS);
  const d = decide(view({ debuffs: both }, { ...noWindow, [DS]: "runes" }), rotation);
  assert.equal(d.intent?.spell, HS);
  assert.deepEqual(d.above.at(-1), { entry: "death-strike", refused: "runes" });
});

test("below 50 % health: Rune Tap above Death Strike", () => {
  const d = decide(view({ debuffs: both, hp: 49.9 }, noWindow), rotation);
  assert.equal(d.intent?.spell, RT);
  assert.equal(decide(view({ debuffs: both, hp: 50 }, noWindow), rotation).intent?.spell, DS);
});

test("no rune spender castable: Blood Tap, then Empower Rune Weapon; Death and Decay and Blood Boil are off", () => {
  const spent = { ...noWindow, [DS]: "power", [HS]: "power", [RT]: "power" } as const;
  assert.equal(decide(view({ debuffs: both }, spent), rotation).intent?.spell, BT);
  const d = decide(view({ debuffs: both }, { ...spent, [BT]: "cooldown" }), rotation);
  assert.equal(d.intent?.spell, ERW);
  assert.deepEqual(d.above.filter((a) => "off" in a).map((a) => a.entry), ["blood-strike", "death-and-decay", "blood-boil"]);
});
