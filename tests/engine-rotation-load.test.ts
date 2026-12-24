// S1c Task 3: a rotation is data; loadRotation resolves its names against the kit and checks it (src/engine/rotation.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadRotation, RotationError, type Rotation } from "../src/engine/rotation.ts";
import { defineSpellForTest, recordOf } from "../src/engine/spells/data.ts";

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
/** RAW with its first entry's conditions (or its whole first entry) replaced. */
const withCond = (cond: unknown): unknown => ({ ...RAW, entries: [{ id: "x", cast: "fireball", when: [cond] }] });
const withEntry = (entry: unknown): unknown => ({ ...RAW, entries: [entry] });

test("names resolve to spell ids; the casts in entry order; the conditions as checks", () => {
  const r = loadRotation(RAW);
  assert.equal(r.spec, "mage:ranged");
  assert.deepEqual(r.spells, [42891, 55360, 12051, 42859, 42833, 42873]);
  assert.deepEqual(r.entries.map((e) => [e.id, e.spell, e.off]), [
    ["hot-streak", 42891, false], ["living-bomb", 55360, false], ["evocation", 12051, false],
    ["improved-scorch", 42859, true], ["fireball", 42833, false], ["fire-blast-moving", 42873, false],
  ]);
  assert.deepEqual(r.entries[1]!.when, [{ kind: "debuffUp", spell: 55360, arg: false }]);
  assert.deepEqual(r.entries[3]!.when, [{ kind: "debuffRemainsBelow", spell: 22959, arg: 5 }]);
  assert.deepEqual(r.entries[4]!.when, []);
});

test("an unknown name is an error at load, naming the table", () => {
  assert.throws(() => loadRotation(withEntry({ id: "x", cast: "fireBall" })), /unknown spell name "fireBall".*ROTATION_SPELLS/);
  assert.throws(() => loadRotation(withCond({ buff: "hotstreak", up: true })), /unknown spell name "hotstreak"/);
});

test("a cast and a cooldownReady must be spells of the kit", () => {
  assert.throws(() => loadRotation(withEntry({ id: "x", cast: "hotStreak" })), /hotStreak \(48108\) is not a spell of the kit/);
  assert.throws(() => loadRotation(withCond({ cooldownReady: "improvedScorch" })), /improvedScorch \(22959\) is not a spell of the kit/);
});

test("a condition is one of the closed list, with its argument's type", () => {
  assert.throws(() => loadRotation(withCond({ buff: "hotStreak", up: true, stacksAtLeast: 2 })), /is not one of the conditions/);
  assert.throws(() => loadRotation(withCond({ hp: 20 })), /is not one of the conditions.*healthBelow/);
  assert.throws(() => loadRotation(withCond({ moving: "yes" })), /"moving" needs a boolean/);
  assert.throws(() => loadRotation(withCond({ manaBelow: 140 })), /between 0 and 100/);
  assert.throws(() => loadRotation(withCond({ buff: "hotStreak", stacksAtLeast: 1.5 })), /whole number of stacks/);
  assert.throws(() => loadRotation(withCond({ debuff: "livingBomb", remainsBelow: -1 })), /seconds, 0 or more/);
});

test("\"mine\" is only true, and only on a debuff", () => {
  assert.throws(() => loadRotation(withCond({ debuff: "livingBomb", mine: false, up: true })), /"mine" can only be true, on a debuff/);
  assert.throws(() => loadRotation(withCond({ buff: "hotStreak", mine: true, up: true })), /"mine" can only be true, on a debuff/);
  assert.doesNotThrow(() => loadRotation(withCond({ debuff: "livingBomb", up: true })));
});

test("the entries: ids unique and plain, fields known, off only true, notes in both locales", () => {
  assert.throws(() => loadRotation({ ...RAW, entries: [{ id: "fireball", cast: "fireball" }, { id: "fireball", cast: "scorch" }] }), /entry "fireball" twice/);
  assert.throws(() => loadRotation(withEntry({ id: "Fire Ball", cast: "fireball" })), /entry id "Fire Ball"/);
  assert.throws(() => loadRotation(withEntry({ id: "x", cast: "fireball", priority: 1 })), /unknown field "priority"/);
  assert.throws(() => loadRotation(withEntry({ id: "x", cast: "fireball", off: false })), /"off" is true or absent/);
  assert.throws(() => loadRotation(withEntry({ id: "x", cast: "fireball", notes: { enGB: "Filler" } })), /needs both enGB and deDE/);
  assert.throws(() => loadRotation({ ...RAW, entries: [] }), /no entries/);
});

test("the rotation: a spec with a kit, its source, no unknown field", () => {
  assert.throws(() => loadRotation({ ...RAW, spec: "mage:healer" }), /has no kit/);
  assert.throws(() => loadRotation({ spec: RAW.spec, entries: RAW.entries }), /source/);
  assert.throws(() => loadRotation({ ...RAW, extra: 1 }), /unknown field "extra"/);
  // Two guides (S2c1 Task 9, blood-dk.json): a list of sources, each complete; its author and update optional, as text.
  assert.doesNotThrow(() => loadRotation({ ...RAW, source: [SOURCE, { ...SOURCE, site: "Icy Veins", author: "Sellin", updated: "2023-09-24" }] }));
  assert.throws(() => loadRotation({ ...RAW, source: [] }), /source/);
  assert.throws(() => loadRotation({ ...RAW, source: [SOURCE, { ...SOURCE, url: "" }] }), /source/);
  assert.throws(() => loadRotation({ ...RAW, source: { ...SOURCE, author: 3 } }), /source/);
});

test("a cast spell the runner does not build is an error at load (cast.ts checkCastable)", (t) => {
  const fireball = recordOf(42833)!;
  t.after(defineSpellForTest(990301, { ...fireball, effects: [{ ...fireball.effects[0]!, effect: 999 }] }));
  const tables = { kits: { "mage:ranged": [990301] }, names: { "mage:ranged": { broken: 990301 } } };
  assert.throws(() => loadRotation({ ...RAW, entries: [{ id: "x", cast: "broken" }] }, tables), /broken.*effect 999.*not built/);
});

test("a refused rotation's error carries its problem as data: the code, the entry and the condition (0-based)", () => {
  const base = JSON.parse(readFileSync("tests/golden/server/rotations/fire-mage.json", "utf8"));
  const problem = (change: (r: any) => void) => {
    const r = structuredClone(base);
    change(r);
    try { loadRotation(r); } catch (error) { assert.ok(error instanceof RotationError, String(error)); return error.problem; }
    return null;
  };
  assert.deepEqual(problem((r) => { r.entries[2].when[0].manaBelow = 0; }), { code: "percent", entry: 2, cond: 0 });
  assert.deepEqual(problem((r) => { r.entries[0].when[0] = { buff: "hotStreak", stacksAtLeast: 0 }; }), { code: "stacks", entry: 0, cond: 0 });
  assert.deepEqual(problem((r) => { r.entries[1].when[0] = { debuff: "livingBomb", mine: true, remainsBelow: null }; }), { code: "seconds", entry: 1, cond: 0 });
  assert.deepEqual(problem((r) => { r.entries[4].cast = "hotStreak"; }), { code: "kit", entry: 4 });
  assert.deepEqual(problem((r) => { r.entries[4].cast = "frostbolt"; }), { code: "spell", entry: 4 });
  assert.deepEqual(problem((r) => { r.entries[5].id = r.entries[0].id; }), { code: "id", entry: 5 });
  assert.deepEqual(problem((r) => { r.entries = []; }), { code: "entries" });
  assert.deepEqual(problem((r) => { delete r.source; }), { code: "source" });
  assert.equal(problem(() => {}), null);
});

test("healthBelow (S2c1 Task 9): the caster's own health in percent", () => {
  const r = loadRotation(withCond({ healthBelow: 50 }));
  assert.deepEqual(r.entries[0]!.when, [{ kind: "healthBelow", spell: 0, arg: 50 }]);
  assert.throws(() => loadRotation(withCond({ healthBelow: 0 })), (e: unknown) => e instanceof RotationError && e.problem.code === "percent");
  assert.throws(() => loadRotation(withCond({ healthBelow: 101 })), /between 0 and 100/);
});

test("the Blood tank's rotation loads (server/rotations/blood-dk.json)", () => {
  const r = loadRotation(JSON.parse(readFileSync("tests/golden/server/rotations/blood-dk.json", "utf8")));
  assert.equal(r.spec, "deathknight:tank");
  assert.deepEqual(r.entries.filter((e) => e.off).map((e) => e.id), ["blood-strike", "death-and-decay", "blood-boil"]);
});

// S3c1 Task 3: the druid's entries name their target and profile; the HoT and the count conditions.
const DRUID = (entries: unknown[]) => ({ spec: "druid:healer", source: SOURCE, entries });

test("an entry's target: heal, mainTank or self; absent is the aim", () => {
  const r = loadRotation(DRUID([{ id: "a", cast: "rejuvenation", target: "heal" }, { id: "b", cast: "lifebloom", target: "mainTank" }, { id: "c", cast: "barkskin", target: "self" }, { id: "d", cast: "nourish" }]));
  assert.deepEqual(r.entries.map((e) => e.target), ["heal", "mainTank", "self", "aim"]);
  assert.deepEqual(r.spellsByTarget, { aim: [50464], heal: [48441], beaconed: [], mainTank: [48451], self: [22812], cure: [], shield: [], boss: [] });
  assert.deepEqual(r.cureTypes, []);
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "rejuvenation", target: "focus" }])), (e: RotationError) => e.problem.code === "target" && e.problem.entry === 0);
});

test("an entry's profile: raid or tank; absent is both; a rotation with one is `profiled`", () => {
  const r = loadRotation(DRUID([{ id: "a", cast: "rejuvenation", target: "heal", profile: "raid" }, { id: "b", cast: "nourish", target: "heal" }]));
  assert.deepEqual(r.entries.map((e) => e.profile), ["raid", null]);
  assert.equal(r.profiled, true);
  assert.equal(loadRotation(RAW).profiled, false);
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "rejuvenation", profile: "dps" }])), (e: RotationError) => e.problem.code === "profile");
});

test("the HoT condition: up, remainsBelow, stacksBelow; its words name it in the shape error", () => {
  const r = loadRotation(DRUID([{ id: "a", cast: "lifebloom", target: "mainTank", when: [{ hot: "lifebloom", stacksBelow: 3 }, { hot: "rejuvenation", up: true }, { hot: "regrowth", remainsBelow: 2 }] }]));
  assert.deepEqual(r.entries[0]!.when, [{ kind: "hotStacksBelow", spell: 48451, arg: 3 }, { kind: "hotUp", spell: 48441, arg: true }, { kind: "hotRemainsBelow", spell: 48443, arg: 2 }]);
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "lifebloom", when: [{ hot: "lifebloom", stacksBelow: 0 }] }])), (e: RotationError) => e.problem.code === "stacks");
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "lifebloom", when: [{ hot: "lifebloom", mine: true, up: true }] }])), /mine/);
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "lifebloom", when: [{ hot: "lifebloom" }] }])), /hot up \/ remainsBelow \/ stacksBelow/);
});

test("the count condition: membersBelow (percent) with count (whole, 1 or more)", () => {
  const r = loadRotation(DRUID([{ id: "a", cast: "wildGrowth", target: "heal", when: [{ membersBelow: 85, count: 3 }] }]));
  assert.deepEqual(r.entries[0]!.when, [{ kind: "membersBelow", spell: 0, arg: 85, count: 3 }]);
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "wildGrowth", when: [{ membersBelow: 85, count: 0 }] }])), (e: RotationError) => e.problem.code === "count");
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "wildGrowth", when: [{ membersBelow: 85 }] }])), /membersBelow with count/);
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "wildGrowth", when: [{ membersBelow: 0, count: 2 }] }])), (e: RotationError) => e.problem.code === "percent");
});

test("a cure entry: its spell's dispel type is the entry's cures and in the rotation's cureTypes; a spell without a dispel effect is a target problem", () => {
  const r = loadRotation(DRUID([{ id: "a", cast: "removeCurse", target: "cure" }]));
  assert.deepEqual(r.cureTypes, [2]);
  assert.deepEqual(r.entries[0]!.cures, [2]);
  assert.deepEqual(r.spellsByTarget.cure, [2782]);
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "rejuvenation", target: "cure" }])), (e: RotationError) => e.problem.code === "target" && e.problem.entry === 0);
});
