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
    const specs = specsOf(cls, role);
    assert.equal(specs[0], SPECS[`${cls}:${role}`]!.spec, "the default first");
    for (const spec of specs.slice(1)) assert.equal(specKey(cls, role, spec), `${cls}:${role}:${spec}`, "a further spec's long key");
  }
});

test("a pair's further spec has its long key: the Assassination Rogue beside the Combat default", () => {
  assert.deepEqual(specsOf("rogue", "melee").slice(0, 2), ["combat", "assassination"]);
  assert.equal(specKey("rogue", "melee", "assassination"), "rogue:melee:assassination");
  assert.equal(specOf("rogue", "melee", "assassination"), SPECS["rogue:melee:assassination"]);
  assert.equal(specKeyOf({ cls: "rogue", role: "melee", spec: "assassination" }), "rogue:melee:assassination");
});

test("an unknown spec or pair is an error, never the default", () => {
  assert.throws(() => specKey("mage", "ranged", "arcane"), /no spec "arcane" for a mage playing ranged/);
  assert.throws(() => specKey("mage", "tank"), /no spec for a mage playing tank/);
  assert.throws(() => specKey("bard", "ranged"), /no spec for a bard playing ranged/);
  assert.throws(() => specOf("mage", "ranged", "frost"), /no spec "frost"/);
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
  const raid = DEFAULT_RAID.map((m) => (m.cls === "mage" ? { ...m, spec: "arcane" } : m));
  assert.equal(raidProblem(raid), `Almaamanar: no spec "arcane" for a mage playing ranged`);
});
