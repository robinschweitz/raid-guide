// S5a1 Tasks 4 and 5: the provider table, derived by the spells' effects; the default raid's against Fable's list (2 Dec 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { choicesOf, deferredOf, notBuiltOf, providersOf } from "../src/engine/spells/data.ts";
import { FIXED_SHARE, HAND_PROVIDERS } from "../src/engine/character/providers.ts";
import { KITS } from "../src/engine/character/specs.ts";

const has = (key: string, spell: number, kind: string) => providersOf(key).some((p) => p.spell === spell && p.kind === kind);
const RAID = ["deathknight:tank", "paladin:tank", "priest:healer", "druid:healer", "mage:ranged", "hunter:hunter", "rogue:melee", "warlock:ranged", "deathknight:melee", "druid:ranged"];

test("area auras: Abomination's Might, Improved Icy Talons, Trueshot Aura, Devotion Aura, Moonkin Aura, Improved Moonkin Form, Tree of Life", () => {
  assert.ok(has("deathknight:tank", 53138, "area"));
  assert.ok(has("deathknight:melee", 55610, "area"));
  assert.ok(has("hunter:hunter", 19506, "area"));
  assert.ok(has("paladin:tank", 48942, "area"), "the paladin's aura by its choice default");
  assert.ok(has("druid:ranged", 24907, "area"), "Moonkin Form's trigger (TRIGGER_SPELL)");
  assert.ok(has("druid:ranged", 50172, "area"), "spell_linked_spell 48396 → 50172 type 2");
  assert.ok(has("druid:healer", 34123, "area"));
});

test("an area aura's effects keep their own radius: Trueshot Aura's ranged attack power at 100 yd, its attack power at 45 yd", () => {
  const t = providersOf("hunter:hunter").find((p) => p.spell === 19506)!;
  assert.deepEqual(t.effects, [{ i: 0, radius: 100 }, { i: 1, radius: 45 }]);
});

test("a hunter's aspect is a choice (SI l.1447–1466): the self Dragonhawk; Aspect of the Wild is its alternative, no provider [Fable]", () => {
  assert.ok(!providersOf("hunter:hunter").some((p) => p.spell === 49071));
  const c = choicesOf("hunter:hunter").find((x) => x.specific === "aspect")!;
  assert.equal(c.chosen, 61847);
  assert.ok(c.spells.includes(49071));
});

test("a paladin's aura is a choice: Devotion Aura provides, the other auras are alternatives", () => {
  const c = choicesOf("paladin:tank").find((x) => x.specific === "aura")!;
  assert.equal(c.chosen, 48942);
  assert.ok(c.spells.length > 1);
  for (const s of c.spells) if (s !== 48942) assert.ok(!providersOf("paladin:tank").some((p) => p.spell === s), `${s}`);
});

test("Horn of Winter reaches the raid with its strength and its agility: SIC l.846–851 clears effect 1's TargetA, its TargetB 56 stays (Spell.cpp l.889–890 selects both; the reference server, S5b Task 33)", () => {
  assert.deepEqual(providersOf("deathknight:tank").find((p) => p.spell === 57623)!.effects, [{ i: 0, radius: 30 }, { i: 1, radius: 30 }]);
});

test("procs come only from what a member holds; crowd control is no debuff: no Chilled (Frost Armor), Mind Control, Banish, Cyclone", () => {
  assert.ok(!providersOf("mage:ranged").some((p) => p.spell === 6136 || p.spell === 7321));
  assert.ok(!providersOf("priest:healer").some((p) => p.spell === 605));
  assert.ok(!providersOf("warlock:ranged").some((p) => p.spell === 18647 || p.spell === 61191));
  assert.ok(!providersOf("druid:ranged").some((p) => p.spell === 33786));
});

test("cast buffs from the class trainers, kept up through a fight, with their durations", () => {
  assert.ok(has("druid:healer", 48470, "cast") && has("druid:ranged", 48470, "cast"));
  assert.ok(has("priest:healer", 48162, "cast"));
  assert.ok(has("mage:ranged", 43002, "cast"));
  assert.ok(has("deathknight:tank", 57623, "cast") && has("deathknight:melee", 57623, "cast"));
  assert.equal(providersOf("deathknight:tank").find((p) => p.spell === 57623)!.duration, 120000, "Horn of Winter: finite");
  assert.ok(!providersOf("priest:healer").some((p) => p.spell === 10060), "Power Infusion (15 s) is no fight-long buff");
});

test("blessings are spell group 1010's: the Greater ones (target 61, by class) and the small ones (target 21, single), by the talents known", () => {
  for (const spell of [25898, 25899, 48934, 48938]) assert.ok(has("paladin:tank", spell, "blessing"), `${spell}`);
  for (const spell of [20217, 20911]) assert.ok(providersOf("paladin:tank").some((p) => p.spell === spell && p.kind === "blessing" && p.single), `small ${spell}`);
  assert.ok(!has("paladin:healer", 25899, "blessing") && !has("paladin:healer", 20911, "blessing"), "Sanctuary needs the talent 20911 (Task 3)");
});

test("boss debuffs: Faerie Fire, Expose Armor; procs Earth and Moon, Savage Combat, Shadow Mastery, Improved Scorch, Vindication, Heart of the Crusader", () => {
  assert.ok(has("druid:ranged", 770, "debuff"));
  assert.ok(!has("druid:healer", 770, "debuff"), "Faerie Fire's StancesNot holds Tree of Life (form 2): CheckShapeshift SI l.1477–1478");
  assert.ok(providersOf("rogue:melee").some((p) => p.kind === "debuff" && p.via === p.spell && [8647, 48669].includes(p.spell)), "Expose Armor");
  assert.ok(has("druid:ranged", 60433, "debuff"));
  assert.ok(has("rogue:melee", 58683, "debuff"));
  assert.ok(has("warlock:ranged", 17800, "debuff"));
  assert.ok(has("mage:ranged", 22959, "debuff"));
  assert.ok(has("paladin:tank", 26017, "debuff") && has("paladin:tank", 54499, "debuff"));
  assert.ok(!providersOf("druid:ranged").some((p) => p.spell === 48468), "Insect Swarm deals damage: no debuff provider");
});

test("the hand-named providers are in the table with their scripts", () => {
  for (const h of HAND_PROVIDERS) for (const key of h.keys ?? ["paladin:tank"])
    assert.ok(providersOf(key).some((p) => p.spell === h.spell && p.source === "hand" && p.script === h.script), `${key} ${h.spell}`);
});

test("Fel Intelligence is the affliction warlock's by its spec (S5b Task 29): a raid area aura of 100 yd, hand-named", () => {
  const fi = providersOf("warlock:ranged").find((p) => p.spell === 57567)!;
  assert.deepEqual({ kind: fi.kind, reach: fi.reach, source: fi.source, effects: fi.effects }, { kind: "area", reach: "raid", source: "hand", effects: [{ i: 0, radius: 100 }, { i: 1, radius: 100 }] });
  for (const key of RAID.filter((k) => k !== "warlock:ranged")) assert.ok(!providersOf(key).some((p) => p.spell === 57567), key);
});

test("S5b's spells are deferred with a reason, never providers", () => {
  assert.ok(deferredOf("mage:ranged").some((d) => d.spell === 54646));
  for (const key of ["mage:ranged", "paladin:tank", "priest:healer"]) for (const d of deferredOf(key)) assert.ok(!providersOf(key).some((p) => p.spell === d.spell));
});

test("what S5a does not build is listed, never dropped: the shaman's totems; a proc never gives an area or cast provision", () => {
  for (const key of ["shaman:healer", "shaman:melee", "shaman:ranged"]) assert.ok(notBuiltOf(key).some((n) => n.why.startsWith("a totem")), key);
  for (const key of RAID) for (const p of providersOf(key)) assert.ok(!(p.source === "proc" && p.kind !== "debuff"), `${key} ${p.spell}`);
});

test("the default raid's union against Fable's list (2 Dec 2026): what the derivation finds beyond it or lacks is printed for the report", () => {
  const found = new Set(RAID.flatMap((k) => providersOf(k).map((p) => p.spell)));
  // Fable's list: buffs (Renewed Hope, Inspiration, Focus Magic are S5b's, deferred; Fel Intelligence 57567 is in the table since S5b Task
  // 29) and debuffs.
  const fable = [48470, 48162, 48074, 43002, 57623, 48942, 63514, 53138, 19506, 55610, 24907, 50172, 34123, 770, 60433, 22959, 17800, 54499, 58683, 68055, 26017, 57567];
  const lacks = fable.filter((s) => !found.has(s)), beyond = [...found].filter((s) => !fable.includes(s));
  console.log(`providers: Fable's list lacks in the derivation [${lacks.join(", ")}], the derivation adds [${beyond.join(", ")}]`);
  for (const key of RAID) if (notBuiltOf(key).length) console.log(`not built for ${key}: ${notBuiltOf(key).map((n) => `${n.spell} (${n.why})`).join("; ")}`);
  // Prayer of Spirit 48074 needs Divine Spirit 14752 (Task 3): the disc premade may not have it, and then it is a reported difference.
  assert.deepEqual(lacks.filter((s) => s !== 48074), []);
});

// S5a1 Task 5: the runners' fixed share.

test("the fixed share is each runner's cast buffs and debuffs its kit does not cast, named per spell", () => {
  for (const key of Object.keys(KITS)) {
    // A blessing is a cast provision too (raidBuffs.ts raidProvisions: every kind but the area auras), S6c1's paladin's eight.
    const derived = providersOf(key).filter((p) => (p.kind === "cast" || p.kind === "blessing" || (p.kind === "debuff" && p.source !== "proc" && p.source !== "hand")) && !KITS[key]!.includes(p.via)).map((p) => p.spell).sort((a, b) => a - b);
    assert.deepEqual([...(FIXED_SHARE[key] ?? [])].sort((a, b) => a - b), derived, key);
  }
  assert.deepEqual([...FIXED_SHARE["deathknight:tank"]!], [57623]);                        // Horn of Winter
  assert.deepEqual([...FIXED_SHARE["druid:healer"]!], [48470]);                            // Gift of the Wild
  assert.deepEqual([...FIXED_SHARE["mage:ranged"]!], [43002]);                              // Arcane Brilliance
  // The blessings, the planner's at the build as Durgur's named fixed share [Fable, 5 Dec 2026, answer 4] (S6c1).
  assert.deepEqual([...FIXED_SHARE["paladin:tank"]!], [20217, 25898, 25899, 48932, 48934, 48936, 48938, 20911]);
});
