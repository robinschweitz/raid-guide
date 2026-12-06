// S1c Task 4: decide(view, rotation) is pure; it returns the chosen entry and, per entry above it, why not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, loadRotation, type EntryTarget, type Rotation } from "../src/engine/rotation.ts";
import type { CastRefusal } from "../src/engine/spells/castable.ts";
import type { CasterView } from "../src/engine/spells/view.ts";

const F = 42833, P = 42891, S = 42859, FB = 42873, LB = 55360, E = 12051, HS = 48108, IS = 22959, MOLTEN = 43046;
const SOURCE = { site: "Wowhead", title: "Fire Mage DPS Rotation", url: "https://example.org/guide", read: "2026-11-23" };
const RAW: Rotation = {
  spec: "mage:ranged", source: SOURCE,
  entries: [
    { id: "hot-streak", cast: "pyroblast", when: [{ buff: "hotStreak", up: true }] },
    { id: "living-bomb", cast: "livingBomb", when: [{ debuff: "livingBomb", mine: true, up: false }] },
    { id: "evocation", cast: "evocation", when: [{ manaBelow: 35 }] },
    { id: "improved-scorch", cast: "scorch", when: [{ debuff: "improvedScorch", mine: true, remainsBelow: 5 }], off: true },
    { id: "fireball", cast: "fireball" },
    { id: "fire-blast-moving", cast: "fireBlast", when: [{ moving: true }] },
  ],
};
const R = loadRotation(RAW);
const FREE: Record<number, CastRefusal | null> = { [F]: null, [P]: null, [S]: null, [FB]: null, [LB]: null, [E]: null };
function view(over: Partial<CasterView> = {}): CasterView {
  return {
    at: 10_000, unit: 1, target: 0, targetHp: 80, hp: 100, buffs: [], debuffs: [], pending: [], cooldowns: {}, gcd: {},
    mana: 20_000, maxMana: 25_000, runes: null, runicPower: 0, maxRunicPower: 0, moving: false, casting: null, missiles: [], queued: [], attacking: null, nextMelee: null, lastGcd: null, targetInMelee: true, ...over, castable: { ...FREE, ...over.castable },
  };
}
const bomb = { spell: LB, remains: 6000, stacks: 1 };

test("Hot Streak up: Pyroblast at the target, nothing above", () => {
  const d = decide(view({ buffs: [{ spell: HS, remains: 8000, stacks: 1 }] }), R);
  assert.deepEqual(d, { entry: "hot-streak", intent: { spell: P, target: 0 }, above: [] });
});

test("no Hot Streak and no Living Bomb of mine: Living Bomb; Hot Streak's buff is named missing", () => {
  const d = decide(view(), R);
  assert.equal(d.entry, "living-bomb");
  assert.deepEqual(d.above, [{ entry: "hot-streak", cond: 0, value: false }]);
});

test("Living Bomb up: Fireball, with each entry's first reason above it", () => {
  const d = decide(view({ debuffs: [bomb] }), R);
  assert.equal(d.entry, "fireball");
  assert.deepEqual(d.intent, { spell: F, target: 0 });
  assert.deepEqual(d.above, [
    { entry: "hot-streak", cond: 0, value: false },
    { entry: "living-bomb", cond: 0, value: true },
    { entry: "evocation", cond: 0, value: 80 },
    { entry: "improved-scorch", off: true },
  ]);
});

test("a Living Bomb on its way counts as applied: never cast twice", () => {
  const d = decide(view({ pending: [{ spell: LB, remains: 12_500, stacks: 1 }] }), R);
  assert.equal(d.entry, "fireball");
  assert.deepEqual(d.above[1], { entry: "living-bomb", cond: 0, value: true });
});

test("moving: Fireball is not castable, Fire Blast is", () => {
  const d = decide(view({ debuffs: [bomb], moving: true, castable: { [F]: "moving" } }), R);
  assert.equal(d.entry, "fire-blast-moving");
  assert.deepEqual(d.above.at(-1), { entry: "fireball", refused: "moving" });
});

test("nothing castable: no entry, no intent, a reason for every entry", () => {
  const gcd = Object.fromEntries(Object.keys(FREE).map((id) => [id, "gcd" as const]));
  const d = decide(view({ debuffs: [bomb], castable: gcd }), R);
  assert.equal(d.entry, null);
  assert.equal(d.intent, null);
  assert.deepEqual(d.above.map((a) => a.entry), ["hot-streak", "living-bomb", "evocation", "improved-scorch", "fireball", "fire-blast-moving"]);
  assert.deepEqual(d.above[4], { entry: "fireball", refused: "gcd" });
  assert.deepEqual(d.above[5], { entry: "fire-blast-moving", cond: 0, value: false });
});

test("below 35 % mana: Evocation", () => {
  const d = decide(view({ debuffs: [bomb], mana: 8000 }), R);
  assert.equal(d.entry, "evocation");
  assert.deepEqual(d.intent, { spell: E, target: 0 });
});

test("remainsBelow: missing or ending holds, a long one does not (in seconds)", () => {
  const on = loadRotation({ ...RAW, entries: RAW.entries.map((e) => (e.id === "improved-scorch" ? { id: e.id, cast: e.cast, when: e.when ?? [] } : e)) });
  assert.equal(decide(view({ debuffs: [bomb] }), on).entry, "improved-scorch");
  assert.equal(decide(view({ debuffs: [bomb, { spell: IS, remains: 4000, stacks: 1 }] }), on).entry, "improved-scorch");
  const d = decide(view({ debuffs: [bomb, { spell: IS, remains: 10_000, stacks: 1 }] }), on);
  assert.equal(d.entry, "fireball");
  assert.deepEqual(d.above[3], { entry: "improved-scorch", cond: 0, value: 10 });
});

test("the other conditions report their values: no end, stacks, cooldown seconds, no target", () => {
  const C = loadRotation({
    spec: "mage:ranged", source: SOURCE,
    entries: [
      { id: "a", cast: "fireball", when: [{ buff: "moltenArmor", remainsBelow: 3 }] },
      { id: "b", cast: "fireball", when: [{ buff: "hotStreak", stacksAtLeast: 2 }] },
      { id: "c", cast: "evocation", when: [{ cooldownReady: "evocation" }] },
      { id: "d", cast: "fireball", when: [{ targetHpBelow: 20 }] },
    ],
  });
  const d = decide(view({ target: null, targetHp: null, buffs: [{ spell: MOLTEN, remains: null, stacks: 1 }, { spell: HS, remains: 5000, stacks: 1 }], cooldowns: { [E]: 120_000 } }), C);
  assert.equal(d.entry, null);
  assert.deepEqual(d.above, [
    { entry: "a", cond: 0, value: null },
    { entry: "b", cond: 0, value: 1 },
    { entry: "c", cond: 0, value: 120 },
    { entry: "d", cond: 0, value: null },
  ]);
});

test("decide changes nothing in its view", () => {
  const v = view({ debuffs: [bomb] });
  const before = JSON.stringify(v);
  decide(v, R);
  assert.equal(JSON.stringify(v), before);
});

test("a view without the castability of an entry's spell is an error", () => {
  const v = view({ debuffs: [bomb] });
  delete v.castable[F];
  assert.throws(() => decide(v, R), /no castability for spell 42833/);
});

// S3c1 Task 3: one view per entry target, the healing profiles, the HoT and count conditions.
const HEALER = loadRotation({ spec: "druid:healer", source: SOURCE, entries: [
  { id: "lb-mt", cast: "lifebloom", target: "mainTank", profile: "tank", when: [{ hot: "lifebloom", stacksBelow: 3 }] },
  { id: "rejuv", cast: "rejuvenation", target: "heal", when: [{ hot: "rejuvenation", up: false }] },
  { id: "nourish", cast: "nourish", target: "heal", when: [{ targetHpBelow: 85 }] },
  { id: "bark", cast: "barkskin", target: "self", when: [{ healthBelow: 50 }] },
] });
const FREE_DRUID = Object.fromEntries(HEALER.spells.map((s) => [s, null])) as Record<number, CastRefusal | null>;
/** One view per entry target: the main tank 1, the pick 2, the caster 4. */
const views = (by: Partial<Record<EntryTarget, Partial<CasterView>>> = {}) => (kind: EntryTarget): CasterView =>
  view({ unit: 4, target: kind === "heal" ? 2 : kind === "mainTank" ? 1 : kind === "self" ? 4 : null, castable: FREE_DRUID, ...by[kind] });

test("each entry reads and aims at its own target's view", () => {
  const d = decide(views({ heal: { targetHp: 60, debuffs: [{ spell: 48441, remains: 9000, stacks: 1 }] } }), HEALER, "raid");
  assert.deepEqual(d, { entry: "nourish", intent: { spell: 50464, target: 2 }, above: [{ entry: "rejuv", cond: 0, value: true }] });
});

test("the other profile's entries are passed over without a trace; tank: Lifebloom at the main tank below 3 stacks", () => {
  assert.equal(decide(views(), HEALER, "raid").entry, "rejuv");
  const d = decide(views({ mainTank: { debuffs: [{ spell: 48451, remains: 5000, stacks: 2 }] } }), HEALER, "tank");
  assert.deepEqual(d.intent, { spell: 48451, target: 1 });
  const full = decide(views({ mainTank: { debuffs: [{ spell: 48451, remains: 5000, stacks: 3 }] } }), HEALER, "tank");
  assert.deepEqual(full.above[0], { entry: "lb-mt", cond: 0, value: 3 });
});

test("a HoT on its way counts as up (the cast under way, view.pending)", () => {
  const d = decide(views({ heal: { pending: [{ spell: 48441, remains: 15000, stacks: 1 }], targetHp: 90 } }), HEALER, "raid");
  assert.equal(d.entry, null);
});

test("the count condition reads view.poolHp, at or below (AoeHealValues.cpp l.38–40)", () => {
  const WG = loadRotation({ spec: "druid:healer", source: SOURCE, entries: [{ id: "wg", cast: "wildGrowth", target: "heal", when: [{ membersBelow: 85, count: 3 }] }] });
  const free = Object.fromEntries(WG.spells.map((s) => [s, null])) as Record<number, CastRefusal | null>;
  assert.equal(decide(view({ castable: free, poolHp: [85, 80, 40, 100] }), WG).entry, "wg");
  assert.deepEqual(decide(view({ castable: free, poolHp: [86, 80, 40] }), WG).above, [{ entry: "wg", cond: 0, value: 2 }]);
  assert.deepEqual(decide(view({ castable: free }), WG).above, [{ entry: "wg", cond: 0, value: 0 }]);
});

test("a rotation with profiles needs one", () => {
  assert.throws(() => decide(views(), HEALER), /profile/);
});

test("one view as before: every entry without a target reads it (the Fire Mage's rotation unchanged)", () => {
  assert.equal(decide(view(), R).entry, "living-bomb");
});
