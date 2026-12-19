import { test } from "node:test";
import assert from "node:assert/strict";
import { SPECS, specKey, specKeyOf, specOf, specsOf } from "../src/engine/character/specs.ts";
import { CLASS_ROLES, DEFAULT_RAID, raidProblem } from "../src/engine/raid.ts";

test("a pair's default spec is keyed class:role, also when named", () => {
  assert.equal(specKey("mage", "ranged"), "mage:ranged");
  assert.equal(SPECS["mage:ranged"]!.spec, "fire");
  assert.equal(specKey("mage", "ranged", "fire"), "mage:ranged", "the default's name gives the short key");
  assert.equal(specOf("mage", "ranged", "fire"), SPECS["mage:ranged"]);
  for (const [cls, roles] of Object.entries(CLASS_ROLES)) for (const role of roles) {
    assert.equal(specKey(cls, role), `${cls}:${role}`);
    assert.equal(specKey(cls, role, SPECS[`${cls}:${role}`]!.spec), `${cls}:${role}`);
    // The default first, then the further specs (`class:role:spec`, 17 Dec 2026 on), each keyed by its name.
    const further = Object.keys(SPECS).filter((k) => k.startsWith(`${cls}:${role}:`));
    assert.deepEqual(specsOf(cls, role), [SPECS[`${cls}:${role}`]!.spec, ...further.map((k) => SPECS[k]!.spec)], "the default first");
    for (const k of further) assert.equal(specKey(cls, role, SPECS[k]!.spec), k);
  }
  assert.equal(specsOf("mage", "ranged")[0], "fire");
  assert.ok(specsOf("mage", "ranged").includes("arcane") && specsOf("mage", "ranged").includes("frost"));
  assert.equal(specKey("mage", "ranged", "frost"), "mage:ranged:frost");
  assert.equal(specKey("mage", "ranged", "arcane"), "mage:ranged:arcane");
});

test("a pair's further spec has its long key: the Assassination Rogue beside the Combat default", () => {
  assert.deepEqual(specsOf("rogue", "melee").slice(0, 2), ["combat", "assassination"]);
  assert.equal(specKey("rogue", "melee", "assassination"), "rogue:melee:assassination");
  assert.equal(specOf("rogue", "melee", "assassination"), SPECS["rogue:melee:assassination"]);
  assert.equal(specKeyOf({ cls: "rogue", role: "melee", spec: "assassination" }), "rogue:melee:assassination");
  // The Destruction Warlock (17 Dec 2026), the warlock's second spec.
  assert.equal(specsOf("warlock", "ranged")[0], "affliction");
  assert.ok(specsOf("warlock", "ranged").includes("destruction"));
  assert.equal(specKey("warlock", "ranged", "destruction"), "warlock:ranged:destruction");
  assert.equal(specKeyOf({ cls: "warlock", role: "ranged", spec: "destruction" }), "warlock:ranged:destruction");
});

test("the rogue's further spec: subtlety keys rogue:melee:subtlety", () => {
  assert.ok(specsOf("rogue", "melee").includes("subtlety"));
  assert.equal(specKey("rogue", "melee", "subtlety"), "rogue:melee:subtlety");
  assert.equal(specKeyOf({ cls: "rogue", role: "melee", spec: "subtlety" }), "rogue:melee:subtlety");
});

test("an unknown spec or pair is an error, never the default", () => {
  assert.throws(() => specKey("mage", "ranged", "frostfire"), /no spec "frostfire" for a mage playing ranged/);
  assert.throws(() => specKey("mage", "tank"), /no spec for a mage playing tank/);
  assert.throws(() => specKey("bard", "ranged"), /no spec for a bard playing ranged/);
  assert.throws(() => specOf("mage", "ranged", "frostfire"), /no spec "frostfire"/);
  assert.throws(() => specsOf("mage", "healer"), /no spec for a mage playing healer/);
});

test("a unit or member keys by its class, role and spec; without a class or role it is an error", () => {
  assert.equal(specKeyOf({ cls: "druid", role: "healer" }), "druid:healer", "spec undefined: the key of before");
  assert.equal(specKeyOf({ cls: "druid", role: "healer", spec: undefined }), "druid:healer");
  assert.equal(specKeyOf({ cls: "druid", role: "healer", spec: "restoration" }), "druid:healer");
  for (const m of DEFAULT_RAID) assert.equal(specKeyOf(m), `${m.cls}:${m.role}`);
  assert.throws(() => specKeyOf({ role: "tank" }), /without a class and a role/);
  assert.throws(() => specKeyOf({ cls: "paladin" }), /without a class and a role/);
});

test("raidProblem accepts a member's default spec by name and rejects an unknown one", () => {
  assert.equal(raidProblem(DEFAULT_RAID), null);
  assert.equal(raidProblem(DEFAULT_RAID.map((m) => (m.cls === "mage" ? { ...m, spec: "fire" } : m))), null);
  assert.equal(raidProblem(DEFAULT_RAID.map((m) => (m.cls === "mage" ? { ...m, spec: "arcane" } : m))), null, "a further spec (17 Dec 2026)");
  const raid = DEFAULT_RAID.map((m) => (m.cls === "mage" ? { ...m, spec: "frostfire" } : m));
  assert.equal(raidProblem(raid), `Almaamanar: no spec "frostfire" for a mage playing ranged`);
});
