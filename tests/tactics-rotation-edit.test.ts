// S1d Task 5: the rotation editor's model (tactics/rotationEdit.ts): the condition form, the edit operations, checkRotation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Rotation } from "../src/engine/rotation.ts";
import type { Words } from "../src/engine/playbook.ts";
import { ROTATION_SPELLS } from "../src/engine/character/specs.ts";
import { simulate } from "../src/engine/recording.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import {
  FORM, addCond, addEntry, checkOf, checkRotation, condOf, formOf, moveEntry, newCond, newId, removeCond, removeEntry, setCast, setCond,
  setProfile, setTarget, specSpells, toggleEntry, withForm, type FormKind,
} from "../src/tactics/rotationEdit.ts";

const base = JSON.parse(readFileSync("tests/golden/server/rotations/fire-mage.json", "utf8")) as Rotation;
const spells = specSpells("mage:ranged");

test("the casts are the kit's named spells; the subjects every name, the auras the rotation reads first", () => {
  // Mirror Image since 17 Dec 2026 (the guardians in the bot rotations: specs.ts ROTATION_SPELLS "mage:ranged"), Flamestrike since 23 Dec
  // 2026 (the area spells, mod-playerbots' Fire AoE), Blizzard with them (Lady Deathwhisper's waves).
  assert.deepEqual(spells.kit, ["fireball", "pyroblast", "scorch", "fireBlast", "livingBomb", "evocation", "manaSapphire", "mirrorImage", "flamestrike", "blizzard"]);
  assert.equal(spells.aura[0], "hotStreak");
  assert.deepEqual([...spells.aura].sort(), Object.keys(ROTATION_SPELLS["mage:ranged"]!).sort());
});

test("every condition of the starting rotation reads into the form and back unchanged", () => {
  for (const entry of base.entries) for (const c of entry.when ?? []) assert.deepEqual(condOf(formOf(c)), c);
});

test("checkOf: a condition as decide() reads it", () => {
  const names = ROTATION_SPELLS["mage:ranged"]!;
  assert.deepEqual(checkOf({ debuff: "livingBomb", mine: true, up: false }, names), { kind: "debuffUp", spell: 55360, arg: false });
  assert.deepEqual(checkOf({ manaBelow: 35 }, names), { kind: "manaBelow", spell: 0, arg: 35 });
  assert.deepEqual(checkOf({ cooldownReady: "fireBlast" }, names), { kind: "cooldownReady", spell: 42873, arg: true });
  assert.deepEqual(checkOf({ healthBelow: 50 }, names), { kind: "healthBelow", spell: 0, arg: 50 });
});

test("the kind health (S2c1 Task 9) maps to and from { healthBelow: n }, starting at 50 %", () => {
  assert.deepEqual(formOf({ healthBelow: 40 }), { kind: "health", subject: null, compare: "below", value: 40 });
  assert.deepEqual(condOf({ kind: "health", subject: null, compare: "below", value: 40 }), { healthBelow: 40 });
  assert.deepEqual(withForm(formOf({ manaBelow: 35 }), { kind: "health" }, spells), { kind: "health", subject: null, compare: "below", value: 50 });
  const blood = JSON.parse(readFileSync("tests/golden/server/rotations/blood-dk.json", "utf8")) as Rotation;
  for (const entry of blood.entries) for (const c of entry.when ?? []) assert.deepEqual(condOf(formOf(c)), c);
  assert.equal(checkRotation(blood).ok, true);
});

test("withForm: a new kind keeps a subject it can take, else takes its first; a new comparison takes its default number", () => {
  const stacks = { kind: "buff", subject: "hotStreak", compare: "stacksAtLeast", value: 2 } as const;
  assert.deepEqual(withForm(stacks, { kind: "debuff" }, spells), { kind: "debuff", subject: "hotStreak", compare: "up", value: null });
  assert.deepEqual(withForm(stacks, { kind: "mana" }, spells), { kind: "mana", subject: null, compare: "below", value: 35 });
  assert.deepEqual(withForm(stacks, { kind: "targetHp" }, spells), { kind: "targetHp", subject: null, compare: "below", value: 20 });
  assert.deepEqual(withForm(stacks, { kind: "cooldown" }, spells), { kind: "cooldown", subject: "fireball", compare: "ready", value: null });
  assert.deepEqual(withForm(stacks, { compare: "remainsBelow" }, spells), { kind: "buff", subject: "hotStreak", compare: "remainsBelow", value: 3 });
  assert.deepEqual(withForm(stacks, { value: null }, spells), { ...stacks, value: null });
  assert.deepEqual(condOf(formOf(newCond(spells))), { buff: "hotStreak", up: true });
});

test("every kind and comparison, from its defaults, makes a valid rotation", () => {
  for (const kind of Object.keys(FORM) as FormKind[]) for (const compare of FORM[kind].compares) {
    const form = withForm(withForm(formOf(newCond(spells)), { kind }, spells), { compare }, spells);
    assert.equal(checkRotation(addCond(base, 4, condOf(form))).ok, true, `${kind} ${compare}`);
  }
});

test("the entry operations: add, remove, move, toggle, set the spell; the input is never changed", () => {
  const frozen = JSON.stringify(base);
  const added = addEntry(base, "scorch");
  assert.deepEqual(added.entries.at(-1), { id: "scorch", cast: "scorch" });
  assert.equal(addEntry(added, "scorch").entries.at(-1)!.id, "scorch-2");
  assert.equal(newId(base, "fireBlast"), "fire-blast");
  assert.deepEqual(moveEntry(base, 4, 0).entries.map((e) => e.id), ["fireball", "hot-streak", "living-bomb", "evocation", "improved-scorch", "fire-blast-moving"]);
  assert.equal(moveEntry(base, 0, -1), base);
  assert.equal(moveEntry(base, 5, 6), base);
  assert.equal(toggleEntry(base, 3).entries[3]!.off, undefined);
  assert.equal(toggleEntry(base, 0).entries[0]!.off, true);
  assert.deepEqual(removeEntry(base, 5).entries.map((e) => e.id), base.entries.slice(0, 5).map((e) => e.id));
  assert.equal(setCast(base, 4, "scorch").entries[4]!.cast, "scorch");
  assert.equal(JSON.stringify(base), frozen);
  for (const r of [added, moveEntry(base, 4, 0), toggleEntry(base, 3), removeEntry(base, 5), setCast(base, 4, "scorch")]) assert.equal(checkRotation(r).ok, true);
});

test("the condition operations: add, set, remove; removing the last leaves no when", () => {
  assert.equal(removeCond(base, 0, 0).entries[0]!.when, undefined);
  assert.deepEqual(setCond(base, 2, 0, { manaBelow: 20 }).entries[2]!.when, [{ manaBelow: 20 }]);
  assert.deepEqual(addCond(base, 4, { moving: false }).entries[4]!.when, [{ moving: false }]);
});

test("an invalid draft is a problem with its place, never a valid rotation", () => {
  const empty = setCond(base, 2, 0, condOf(withForm(formOf(base.entries[2]!.when![0]!), { value: null }, spells)));
  assert.deepEqual(checkRotation(empty), { ok: false, problem: { code: "percent", entry: 2, cond: 0 } });
  assert.deepEqual(checkRotation(setCond(base, 0, 0, { buff: "hotStreak", stacksAtLeast: 0 })), { ok: false, problem: { code: "stacks", entry: 0, cond: 0 } });
  const none = base.entries.reduce((acc) => removeEntry(acc, 0), base);
  assert.deepEqual(checkRotation(none), { ok: false, problem: { code: "entries" } });
});

test("the preview casts by the edited rotation (simulate's rotations option)", () => {
  const book = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
  const casts = (r: Rotation | null, spell: number) => {
    const ok = r ? checkRotation(r) : null;
    if (ok && !ok.ok) assert.fail(JSON.stringify(ok.problem));
    const run = simulate({ profile: "azerothcore", playbook: book, seed: 1, start: "pull", difficulty: "10n", seconds: 90, every: 5000, ...(ok ? { rotations: { "mage:ranged": ok.rotation } } : {}) });
    const mage = run.frames[0]!.units.find((u) => u.cls === "mage")!;
    return eventsOf(run.events, "spell").filter((e) => e.unit === mage.id && e.spell === spell).length;
  };
  assert.equal(casts(null, 42859), 0, "the guide's rotation casts no Scorch");
  assert.ok(casts(toggleEntry(base, 3), 42859) > 0, "Improved Scorch switched on: Scorch is cast");
  assert.ok(casts(null, 42891) > 0);
  assert.equal(casts(moveEntry(base, 4, 0), 42891), 0, "Fireball first: no Pyroblast");
});

test("the kind runicPower (S2c1 Task 12, Death Coil) maps to and from { runicPowerAtLeast: n }, starting at 100 %", () => {
  assert.deepEqual(formOf({ runicPowerAtLeast: 100 }), { kind: "runicPower", subject: null, compare: "atLeast", value: 100 });
  assert.deepEqual(condOf({ kind: "runicPower", subject: null, compare: "atLeast", value: 80 }), { runicPowerAtLeast: 80 });
  assert.deepEqual(checkOf({ runicPowerAtLeast: 100 }, ROTATION_SPELLS["deathknight:tank"]!), { kind: "runicPowerAtLeast", spell: 0, arg: 100 });
  assert.deepEqual(withForm(formOf({ healthBelow: 50 }), { kind: "runicPower" }, specSpells("deathknight:tank")), { kind: "runicPower", subject: null, compare: "atLeast", value: 100 });
  assert.deepEqual(FORM.runicPower, { subject: null, compares: ["atLeast"] });
});

// S3c1 Task 6: the HoT and members kinds, an entry's target and profile.
const SOURCE = { site: "Wowhead", title: "t", url: "https://example.invalid", read: "2026-11-30" } as unknown as Rotation["source"];

test("the HoT kind maps to and from { hot, up | remainsBelow | stacksBelow }; stacksBelow starts at 3 (Lifebloom's)", () => {
  assert.deepEqual(formOf({ hot: "lifebloom", stacksBelow: 3 }), { kind: "hot", subject: "lifebloom", compare: "stacksBelow", value: 3 });
  assert.deepEqual(condOf({ kind: "hot", subject: "rejuvenation", compare: "down", value: null }), { hot: "rejuvenation", up: false });
  const spells = specSpells("druid:healer");
  assert.deepEqual(withForm(formOf({ hot: "lifebloom", up: true }), { compare: "stacksBelow" }, spells).value, 3);
  assert.deepEqual(checkOf({ hot: "regrowth", remainsBelow: 2 }, ROTATION_SPELLS["druid:healer"]!), { kind: "hotRemainsBelow", spell: 48443, arg: 2 });
  for (const c of [{ hot: "lifebloom", up: true }, { hot: "regrowth", remainsBelow: 2 }, { hot: "lifebloom", stacksBelow: 3 }]) assert.deepEqual(condOf(formOf(c)), c);
});

test("the members kind maps to and from { membersBelow, count }; it starts at 85 % and 3 (the raid profile's Wild Growth)", () => {
  assert.deepEqual(formOf({ membersBelow: 85, count: 3 }), { kind: "members", subject: null, compare: "below", value: 85, count: 3 });
  assert.deepEqual(condOf({ kind: "members", subject: null, compare: "below", value: 70, count: 2 }), { membersBelow: 70, count: 2 });
  const spells = specSpells("druid:healer");
  assert.deepEqual(withForm(formOf({ manaBelow: 35 }), { kind: "members" }, spells), { kind: "members", subject: null, compare: "below", value: 85, count: 3 });
  assert.equal(withForm(formOf({ membersBelow: 85, count: 3 }), { count: 4 }, spells).count, 4, "a patched count is kept");
  assert.deepEqual(withForm(formOf({ membersBelow: 85, count: 3 }), { kind: "mana" }, spells), { kind: "mana", subject: null, compare: "below", value: 35 }, "other kinds have no count");
  assert.deepEqual(checkOf({ membersBelow: 85, count: 3 }, ROTATION_SPELLS["druid:healer"]!), { kind: "membersBelow", spell: 0, arg: 85, count: 3 });
});

test("an entry's target and profile: set, and removed for the aim and for both", () => {
  const r: Rotation = { spec: "druid:healer", source: SOURCE, entries: [{ id: "a", cast: "rejuvenation" }] };
  const t = setTarget(r, 0, "heal");
  assert.equal(t.entries[0]!.target, "heal");
  assert.equal(setTarget(t, 0, "aim").entries[0]!.target, undefined);
  const p = setProfile(r, 0, "tank");
  assert.equal(p.entries[0]!.profile, "tank");
  assert.equal(setProfile(p, 0, null).entries[0]!.profile, undefined);
  assert.equal(r.entries[0]!.target, undefined, "the input is not changed");
});

test("a druid draft takes every new kind and comparison from its defaults; an empty count is the count problem", () => {
  const spells = specSpells("druid:healer");
  const notes: Words = { enGB: "n", deDE: "n" };
  const druid: Rotation = { spec: "druid:healer", source: SOURCE, entries: [{ id: "a", cast: "rejuvenation", target: "heal", profile: "raid", notes }] };
  for (const kind of ["hot", "members"] as FormKind[]) for (const compare of FORM[kind].compares) {
    const form = withForm(withForm(formOf(newCond(spells)), { kind }, spells), { compare }, spells);
    assert.equal(checkRotation(addCond(druid, 0, condOf(form))).ok, true, `${kind} ${compare}`);
  }
  const empty = checkRotation(addCond(druid, 0, condOf({ kind: "members", subject: null, compare: "below", value: 85, count: null })));
  assert.deepEqual(empty, { ok: false, problem: { code: "count", entry: 0, cond: 0 } });
});

test("the druid's rotation (S3c1 Task 7) reads into the form and back unchanged, and checks as valid", () => {
  const druid = JSON.parse(readFileSync("tests/golden/server/rotations/resto-druid.json", "utf8")) as Rotation;
  for (const entry of druid.entries) for (const c of entry.when ?? []) assert.deepEqual(condOf(formOf(c)), c);
  assert.equal(checkRotation(druid).ok, true);
});

// S6c1 Task 2: the lastCast kind (the 969's condition): a kit spell, yes or no.
test("the lastCast kind maps to and from { lastCast, is }; its subject is a kit cast, its comparisons yes and no", () => {
  const pal = specSpells("paladin:tank");
  assert.deepEqual(FORM.lastCast, { subject: "kit", compares: ["no", "yes"] });
  assert.deepEqual(formOf({ lastCast: "shieldOfRighteousness", is: false }), { kind: "lastCast", subject: "shieldOfRighteousness", compare: "no", value: null });
  assert.deepEqual(condOf({ kind: "lastCast", subject: "hammerOfTheRighteous", compare: "yes", value: null }), { lastCast: "hammerOfTheRighteous", is: true });
  const form = withForm(formOf({ manaBelow: 35 }), { kind: "lastCast" }, pal);
  assert.equal(form.compare, "no");
  assert.ok(pal.kit.includes(form.subject!), "a kit cast");
  assert.deepEqual(checkOf({ lastCast: "shieldOfRighteousness", is: false }, ROTATION_SPELLS["paladin:tank"]!), { kind: "lastCast", spell: 61411, arg: false });
  const r: Rotation = { spec: "paladin:tank", source: SOURCE, entries: [{ id: "a", cast: "shieldOfRighteousness" }] };
  for (const compare of FORM.lastCast.compares) assert.equal(checkRotation(addCond(r, 0, condOf({ ...form, compare }))).ok, true, compare);
});

// S6c1 Task 7b: the targetInMeleeRange kind (mod-playerbots' melee gate) [Fable, 6 Dec 2026]: no subject, yes or no.
test("the targetInMeleeRange kind maps to and from { targetInMeleeRange }; no subject, its comparisons yes and no", () => {
  const pal = specSpells("paladin:tank");
  assert.deepEqual(FORM.targetInMelee, { subject: null, compares: ["yes", "no"] });
  assert.deepEqual(formOf({ targetInMeleeRange: true }), { kind: "targetInMelee", subject: null, compare: "yes", value: null });
  assert.deepEqual(condOf({ kind: "targetInMelee", subject: null, compare: "no", value: null }), { targetInMeleeRange: false });
  const form = withForm(formOf({ manaBelow: 35 }), { kind: "targetInMelee" }, pal);
  assert.deepEqual(form, { kind: "targetInMelee", subject: null, compare: "yes", value: null });
  assert.deepEqual(checkOf({ targetInMeleeRange: true }, ROTATION_SPELLS["paladin:tank"]!), { kind: "targetInMeleeRange", spell: 0, arg: true });
  const r: Rotation = { spec: "paladin:tank", source: SOURCE, entries: [{ id: "a", cast: "consecration" }] };
  for (const compare of FORM.targetInMelee.compares) assert.equal(checkRotation(addCond(r, 0, condOf({ ...form, compare }))).ok, true, compare);
});

test("the paladin's rotation reads into the form and back unchanged, and checks as valid", () => {
  const pal = JSON.parse(readFileSync("tests/golden/server/rotations/prot-paladin.json", "utf8")) as Rotation;
  for (const entry of pal.entries) for (const c of entry.when ?? []) assert.deepEqual(condOf(formOf(c)), c);
  assert.equal(checkRotation(pal).ok, true);
});

// S7c1 Task 5: the cooldownRunning kind (decision (a), accepted by Fable), the members kind's group flag, the shield entry's noTanks.
test("the cooldownRunning kind maps to and from { cooldownRunning, is }; its subject is any name; its comparisons yes and no", () => {
  assert.deepEqual(FORM.cooldownRunning, { subject: "aura", compares: ["yes", "no"] });
  const cond = { cooldownRunning: "evocation", is: true };
  assert.deepEqual(formOf(cond), { kind: "cooldownRunning", subject: "evocation", compare: "yes", value: null });
  assert.deepEqual(condOf(formOf(cond)), cond);
  assert.deepEqual(condOf(formOf({ cooldownRunning: "hotStreak", is: false })), { cooldownRunning: "hotStreak", is: false });
  assert.deepEqual(checkOf(cond, ROTATION_SPELLS["mage:ranged"]!), { kind: "cooldownRunning", spell: 12051, arg: true });
  const form = withForm(formOf({ manaBelow: 35 }), { kind: "cooldownRunning" }, spells);
  assert.equal(form.compare, "yes");
  assert.equal(form.subject, spells.aura[0]);
  for (const compare of FORM.cooldownRunning.compares) assert.equal(checkRotation(addCond(base, 0, condOf({ ...form, compare }))).ok, true, compare);
  // From cooldownRunning to the members kind and back: the members kind starts with its count and without the group flag.
  const members = withForm(form, { kind: "members" }, spells);
  assert.equal(members.count, 3);
  assert.equal(members.group, undefined);
});

test("the members kind's group flag: { membersBelow, count, group: true } ↔ form ↔ cond; withForm keeps count and group", () => {
  const cond = { membersBelow: 65, count: 3, group: true as const };
  const form = formOf(cond);
  assert.deepEqual(form, { kind: "members", subject: null, compare: "below", value: 65, count: 3, group: true });
  assert.deepEqual(condOf(form), cond);
  assert.deepEqual(checkOf(cond, {}), { kind: "membersBelow", spell: 0, arg: 65, count: 3, group: true });
  assert.deepEqual(withForm(form, { value: 50 }, spells), { ...form, value: 50 });
  assert.deepEqual(withForm(form, { group: false }, spells), { kind: "members", subject: null, compare: "below", value: 65, count: 3 });
  assert.deepEqual(condOf(withForm(formOf({ membersBelow: 65, count: 3 }), { group: true }, spells)), cond);
  // Away to another kind and back: the flag goes with the kind.
  const away = withForm(form, { kind: "mana" }, spells);
  assert.equal("group" in away, false);
  assert.equal(withForm(away, { kind: "members" }, spells).group, undefined);
});

test("setTarget to shield keeps noTanks off; setNoTanks sets it; setTarget away from shield deletes it", async () => {
  const { setNoTanks } = await import("../src/tactics/rotationEdit.ts");
  const r: Rotation = { spec: "mage:ranged", source: SOURCE, entries: [{ id: "a", cast: "fireball" }] };
  const shield = setTarget(r, 0, "shield");
  assert.deepEqual(shield.entries[0], { id: "a", cast: "fireball", target: "shield" });
  const on = setNoTanks(shield, 0, true);
  assert.equal(on.entries[0]!.noTanks, true);
  assert.equal(shield.entries[0]!.noTanks, undefined, "the input is unchanged");
  assert.equal(setNoTanks(on, 0, false).entries[0]!.noTanks, undefined);
  assert.deepEqual(setTarget(on, 0, "heal").entries[0], { id: "a", cast: "fireball", target: "heal" });
  assert.deepEqual(setTarget(on, 0, "shield").entries[0], { id: "a", cast: "fireball", target: "shield", noTanks: true });
});
