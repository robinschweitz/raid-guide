import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { labStandInPool, raidOf, standInOf } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const dummy = (): Playbook => JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));

test("the lab's Protection Warrior replaces the dummy's last tank, Durgur, when the pool has no tank [Fable, 11 Dec 2026]", () => {
  const raid = raidOf(dummy(), { tank: false });
  const pool = labStandInPool(raid, "tank");
  assert.equal(pool, raid, "no tank in the default raid's pool: the lab's raid itself");
  const s = standInOf(pool, "warrior", "tank")!;
  assert.equal(s.replaced.name, "Durgur");
  assert.deepEqual(s.member, { name: "Durgur", cls: "warrior", role: "tank" });
  assert.equal(raid[s.index], s.replaced, "his place kept");
  // Valdris, the first tank, is untouched.
  assert.ok(raid.some((m) => m.name === "Valdris" && m.cls === "deathknight" && m.role === "tank"));
});

test("the pool keeps priority: the Fury Warrior still replaces the default raid's melee member the dummy lacks", () => {
  const raid = raidOf(dummy(), { tank: false });
  const pool = labStandInPool(raid, "melee");
  assert.notEqual(pool, raid);
  assert.equal(standInOf(pool, "warrior", "melee")!.replaced.name, "Kalexand");
});

test("a hunter takes a ranged dealer's place in a raid without one, not the only shaman's (24 Dec 2026)", () => {
  const raid = raidOf(JSON.parse(readFileSync("server/playbooks/putricide.json", "utf8")) as Playbook);
  assert.ok(!raid.some((m) => m.role === "hunter"));
  const s = standInOf(raid, "hunter", "hunter")!;
  assert.equal(s.replaced.role, "ranged");
  assert.notEqual(s.replaced.cls, "shaman");
  assert.deepEqual(s.member, { name: s.replaced.name, cls: "hunter", role: "hunter" });
});
