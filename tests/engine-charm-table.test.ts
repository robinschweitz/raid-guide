// Charmed runners Task 3: each runner premade's charm table (Player::PrepareCharmAISpells, Player.cpp l.15893–16004), pinned after the
// hand check of 7 Dec 2026 against Spell.dbc (the night report has the per-slot reasons), with the alternatives the capture compares
// against; and the rules of charm.ts on small records.
import { test } from "node:test";
import assert from "node:assert/strict";
import { charmRowOf, spellInfo } from "../src/engine/spells/data.ts";
import { checkCastable } from "../src/engine/spells/cast.ts";
// checkCastable reads the registered scripts (rotation.ts imports them the same way).
import "../src/engine/spells/scripts/index.ts";
import { activeRanks, CHARM_PREMADES, prepareCharmAISpells, type CharmLookup, type CharmRecord } from "../src/engine/charm.ts";

const ROWS: Record<string, Record<string, number>> = {
  // Icy Touch 49909 (227) over Blood Boil 49941 (180); Death Coil's damage is a DUMMY, Death and Decay's aura is 226: no other slot.
  "deathknight:tank": { stun: 0, rootOrFear: 0, instant1: 49909, instant2: 49941, cast1: 0, cast2: 0, dot: 0, charge: 0, immunity: 0, fastRun: 0 },
  // Ice Block 45438 (effect 0 MOD_STUN); Fire Blast 42873 (925) and Cone of Cold 42931 (709, its effect 1); Arcane Blast 42897 (1185 / 2.5 s)
  // over Flamestrike 42926 (876 / 2 s); Living Bomb 55360. Frost Nova's effect 0 is SCHOOL_DAMAGE (368): it loses the instant pair.
  "mage:ranged": { stun: 45438, rootOrFear: 0, instant1: 42873, instant2: 42931, cast1: 42897, cast2: 42926, dot: 55360, charge: 0, immunity: 0, fastRun: 0 },
  // Cyclone 33786 (after Hibernate 18658 in id order), Entangling Roots 53308, Wrath 48461 (557 / 2 s), Moonfire 48463 (effect 0
  // PERIODIC_DAMAGE first), Dash 33357.
  "druid:healer": { stun: 33786, rootOrFear: 53308, instant1: 0, instant2: 0, cast1: 48461, cast2: 0, dot: 48463, charge: 0, immunity: 0, fastRun: 33357 },
  // Hammer of Justice 10308, Turn Evil 10326, Hammer of Wrath 48806 (1139) and Avenger's Shield 48827 (1100), Exorcism 48801 (1033 / 1.5 s),
  // Consecration 48819 (a PERSISTENT_AREA_AURA of aura PERIODIC_DAMAGE: the server reads ApplyAuraName alone), Hand of Protection 10278
  // (after Divine Shield 642 in id order).
  "paladin:tank": { stun: 10308, rootOrFear: 10326, instant1: 48806, instant2: 48827, cast1: 48801, cast2: 0, dot: 48819, charge: 0, immunity: 10278, fastRun: 0 },
  // Shackle Undead 10955, Psychic Scream 10890, Shadow Word: Death 48158 (750) and Holy Nova 48078 (398), Mind Blast 48127 (997 / 1.5 s)
  // over Holy Fire 48135 (900 / 2 s), Shadow Word: Pain 48125.
  "priest:healer": { stun: 10955, rootOrFear: 10890, instant1: 48158, instant2: 48078, cast1: 48127, cast2: 48135, dot: 48125, charge: 0, immunity: 0, fastRun: 0 },
};

for (const [key, want] of Object.entries(ROWS)) {
  test(`${key}'s charm table`, () => {
    const { slots, alternatives } = charmRowOf(key);
    assert.deepEqual(slots, want);
    for (const [slot, id] of Object.entries(slots)) if (id) assert.ok(alternatives[slot as keyof typeof alternatives].includes(id), `${slot}: the pick is one of its alternatives`);
  });
}

test("the alternatives: a single-assignment slot holds every spell that reaches its branch (the last in map order wins)", () => {
  assert.deepEqual(charmRowOf("paladin:tank").alternatives.immunity, [642, 10278]);
  assert.deepEqual(charmRowOf("druid:healer").alternatives.stun, [18658, 33786]);
  // Frost Nova reaches its MOD_ROOT effect only through the `continue` of l.15943–15944 (a lower rank under the top one in slot 1).
  assert.deepEqual(charmRowOf("mage:ranged").alternatives.rootOrFear, [42917]);
});

// Small records for the rules (ids and numbers ours).
const rec = (id: number, p: Partial<CharmRecord> & { effects: CharmRecord["effects"] }): CharmRecord =>
  ({ id, family: 3, attributes: 0, attributesEx: [0, 0, 0, 0, 0, 0, 0], stances: 0, castTime: 0, maxLevel: 0, baseLevel: 80, spellLevel: 80, powerType: 0, ...p });
const dmg = (points: number) => [{ i: 0, effect: 2, aura: 0, basePoints: points, dieSides: 0, perLevel: 0 }];
function lookOf(records: CharmRecord[], chains: number[][]): CharmLookup & { chainOf(id: number): readonly number[] | undefined } {
  const byId = new Map(records.map((r) => [r.id, r]));
  const chainOf = (id: number) => chains.find((c) => c.includes(id));
  return {
    record: (id) => byId.get(id)!,
    chainOf,
    nextRank: (id) => { const c = chainOf(id); const i = c ? c.indexOf(id) : -1; return c && i + 1 < c.length ? c[i + 1] : undefined; },
    isHighRankOf: (a, b) => { const c = chainOf(a); return !!c && c === chainOf(b) && c.indexOf(a) > c.indexOf(b); },
  };
}

test("the Death Knight walks top ranks only, a mana user every rank (SI l.1157–1188)", () => {
  // Icy Touch's chain (45477 … 49909) under runes (power 5) keeps 49909; a mana chain keeps every rank.
  const dk = [45477, 49903, 49904, 49909].map((id) => rec(id, { family: 15, powerType: 5, effects: dmg(100) }));
  const mage = [2136, 2137, 42873].map((id) => rec(id, { powerType: 0, effects: dmg(100) }));
  const look = lookOf([...dk, ...mage], [[45477, 49903, 49904, 49909], [2136, 2137, 42873]]);
  assert.deepEqual(activeRanks([45477, 49903, 49904, 49909], look), [49909]);
  assert.deepEqual(activeRanks([2136, 2137, 42873], look), [2136, 2137, 42873]);
});

test("a lower rank in slot 2 climbs to the top rank (P l.15986–16003); passives, combo points and casts over 3 s are skipped", () => {
  const records = [rec(1, { effects: dmg(500) }), rec(2, { effects: dmg(900) }), rec(3, { effects: dmg(800) }),
    rec(4, { attributes: 0x40, effects: dmg(9999) }), rec(5, { attributesEx: [0x00100000, 0, 0, 0, 0, 0, 0], effects: dmg(9999) }), rec(6, { castTime: 3500, effects: dmg(99999) })];
  const look = lookOf(records, [[1, 2]]);
  // Ascending: 1 (500) in slot 1; 2 (900, a higher rank of 1): coin 0 keeps 1 out of slot 2; 3 (800) takes slot 2. Slot 1 = 2.
  assert.deepEqual(prepareCharmAISpells([1, 2, 3, 4, 5, 6], look, { level: 80, coin: () => 0, roll: (min) => min }),
    { stun: 0, rootOrFear: 0, instant1: 2, instant2: 3, cast1: 0, cast2: 0, dot: 0, charge: 0, immunity: 0, fastRun: 0 });
  // Another order: 3 (800) pushes 1 to slot 2, then 2 (900, not of 3's chain) pushes 3 there.
  assert.deepEqual(prepareCharmAISpells([1, 3, 2], look, { level: 80, coin: () => 1, roll: (min) => min }).instant2, 3);
  // Rank 1 alone after rank 2 in slot 1: 1 (500) takes slot 2 and climbs to 2 (the server's own comment, l.15986–15989).
  assert.deepEqual(prepareCharmAISpells([2, 1], look, { level: 80, coin: () => 0, roll: (min) => min }), { stun: 0, rootOrFear: 0, instant1: 2, instant2: 2, cast1: 0, cast2: 0, dot: 0, charge: 0, immunity: 0, fastRun: 0 });
});

// Dash 33357 is not built [Fable, 7 Dec 2026, "How much to build"]: the druid is in the Mages group, which never uses the fast-run slot (a Gap).
// Intimidating Shout 5246 neither: a warrior plays the melee branch, which never asks the root-or-fear slot (PU l.2155–2191).
// Not built yet, and asked (docs/GAPS.md, 17 Dec 2026, every spec's table): the warlock's Banish 18647, Death Coil 47860, Shadowflame 61290
// and Curse of Doom 47867. The shamans' Thunderstorm 59159 and Ghost Wolf 2645 are built (17 Dec 2026, tests/engine-shaman-charm-spells.test.ts).
const NOT_BUILT: ReadonlySet<number> = new Set([33357, 5246, 18647, 47860, 61290, 47867]);
test("every spell in a table is buildable by the runner (an export error names it, never dropped) [Fable, 6 Dec 2026, Q2]", () => {
  for (const key of CHARM_PREMADES) for (const id of Object.values(charmRowOf(key).slots)) if (id && !NOT_BUILT.has(id)) checkCastable(spellInfo(id), false);
});
