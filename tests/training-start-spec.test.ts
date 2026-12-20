// The start page's spec choice: every spec of SPECS is a character of its own (startCharacters.ts startSpecs), a spec the raid does not
// hold plays as a stand-in in its class's member's place (raid.ts standInOf), and the run's human is found by his spec (scenario.ts
// controlledSpec). A further spec is a temporary test-only entry of SPECS (no real one exists yet), removed after each test.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HUMAN_SPECS, SPECS, specKeyOf, type SpecDef } from "../src/engine/character/specs.ts";
import { DEFAULT_RAID, labStandInPool, raidOf, standInOf, withStandIn } from "../src/engine/raid.ts";
import { assignedSlots } from "../src/engine/director.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld } from "../src/engine/world.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { labChoices, startSlot, startSpecs } from "../src/training/startCharacters.ts";

const book = (id: string): Playbook => JSON.parse(readFileSync(`server/playbooks/${id}.json`, "utf8")) as Playbook;
const FROSTFIRE = "mage:ranged:frostfire";

/** Runs `body` with a test-only Frostfire Mage in SPECS (and, when `human`, in HUMAN_SPECS); both removed afterwards. */
function withFrostfire<T>(body: () => T, human = false): T {
  (SPECS as Record<string, SpecDef>)[FROSTFIRE] = { spec: "frostfire", premade: 0, self: [] };
  if (human) (HUMAN_SPECS as Set<string>).add(FROSTFIRE);
  try { return body(); } finally {
    delete (SPECS as Record<string, SpecDef>)[FROSTFIRE];
    (HUMAN_SPECS as Set<string>).delete(FROSTFIRE);
  }
}

test("the page lists the twenty specs of before in its order, each on the premade build's talent tree", () => {
  // The pairs' defaults (the short keys), in the page's order; the further specs (class:role:spec) come after their default.
  const list = startSpecs().filter((s) => s.key.split(":").length === 2);
  assert.deepEqual(list.map((s) => s.key), [
    "deathknight:tank", "paladin:tank", "warrior:tank", "druid:tank", "mage:ranged", "warlock:ranged", "shaman:ranged", "priest:ranged",
    "druid:ranged", "deathknight:melee", "warrior:melee", "rogue:melee", "paladin:melee", "shaman:melee", "druid:melee", "hunter:hunter",
    "druid:healer", "priest:healer", "paladin:healer", "shaman:healer",
  ]);
  // The TalentTab orders the page had by hand before (main.ts preset), now from characters.json's premade links (sheet.ts talentTabOf).
  assert.deepEqual(list.map((s) => s.tab), [0, 1, 2, 1, 1, 0, 0, 2, 0, 1, 1, 1, 2, 1, 1, 1, 2, 0, 0, 2]);
  for (const s of list) {
    assert.equal(s.spec, SPECS[s.key]!.spec);
    assert.equal(s.human, HUMAN_SPECS.has(s.key));
  }
  assert.equal(list.filter((s) => s.cls === "mage").map((s) => s.spec)[0], "fire");
});

test("a further spec of SPECS is its own character, after its pair's default, with its own tree; without a human HUD it is not playable", () => {
  withFrostfire(() => {
    const list = startSpecs((key) => (key === FROSTFIRE ? 0 : 1));
    const mages = list.filter((s) => s.cls === "mage");
    assert.deepEqual(mages[0] && [mages[0].key, mages[0].spec, mages[0].tab, mages[0].human], ["mage:ranged", "fire", 1, true], "the default first");
    const ff = mages.find((s) => s.key === FROSTFIRE)!;
    assert.deepEqual([ff.spec, ff.tab, ff.human], ["frostfire", 0, false]);
    assert.ok(mages.every((s, i) => list.indexOf(s) === list.indexOf(mages[0]!) + i), "the mage's specs side by side, after the default");
    assert.equal(list.length, Object.keys(SPECS).length);
  });
  withFrostfire(() => assert.equal(startSpecs(() => 0).find((s) => s.key === FROSTFIRE)!.human, true), true);
});

test("standInOf: the raid's member of the class and role in another spec does not hold the spec; he plays it, his place kept", () => {
  withFrostfire(() => {
    const raid = raidOf(book("saurfang"));
    assert.equal(standInOf(raid, "mage", "ranged"), null, "the default spec is held by Almaamanar");
    assert.equal(standInOf(raid, "mage", "ranged", "fire"), null, "named, the default too");
    const s = standInOf(raid, "mage", "ranged", "frostfire")!;
    assert.equal(s.replaced.name, "Almaamanar");
    assert.deepEqual(s.member, { name: "Almaamanar", cls: "mage", role: "ranged", spec: "frostfire" });
    assert.equal(raid[s.index], s.replaced);
    const changed = withStandIn(raid, "mage", "ranged", "frostfire");
    assert.deepEqual(changed.filter((m) => m.cls === "mage").map(specKeyOf), [FROSTFIRE]);
    assert.equal(changed.length, raid.length);
    // Back to the default: the frostfire mage is replaced in turn, and the member names no spec.
    assert.deepEqual(standInOf(changed, "mage", "ranged")!.member, { name: "Almaamanar", cls: "mage", role: "ranged" });
    // An frostfire mage already there is held: the human takes him.
    assert.equal(standInOf(changed, "mage", "ranged", "frostfire"), null);
  });
});

test("standInOf keeps its rule for a class the raid lacks (the last member of the role) and refuses an unknown spec", () => {
  const raid = raidOf(book("saurfang"));
  const s = standInOf(raid, "warlock", "ranged")!;
  assert.equal(s.replaced.name, "Yegos");
  assert.deepEqual(s.member, { name: "Yegos", cls: "warlock", role: "ranged" }, "the default spec: no spec named");
  assert.deepEqual(standInOf(raid, "warlock", "ranged", "affliction")!.member, { name: "Yegos", cls: "warlock", role: "ranged" });
  // The raid's one shaman stays for Heroism while another of the role can go (the owner, 20 Dec 2026), and goes when there is none.
  assert.equal(standInOf(raid, "shaman", "ranged"), null, "Naraya plays it");
  const shamanLast = [...raid.filter((m) => m.cls !== "shaman"), raid.find((m) => m.cls === "shaman")!];
  assert.equal(standInOf(shamanLast, "warlock", "ranged")!.replaced.name, "Yegos");
  assert.equal(standInOf(raid.filter((m) => m.role !== "ranged" || m.cls === "shaman"), "warlock", "ranged")!.replaced.name, "Naraya");
  assert.throws(() => standInOf(raid, "mage", "ranged", "frostfire"), /no spec "frostfire" for a mage playing ranged/);
  assert.throws(() => standInOf(raid, "shaman", "ranged", "frost"), /no spec "frost"/);
  assert.throws(() => standInOf(raid, "mage", "tank"), /cannot play tank/);
});

test("the start page's slot of a spec: its own member's, else the stand-in's with the member it replaces", () => {
  const saurfang = book("saurfang");
  const raid = raidOf(saurfang);
  const almaSlot = assignedSlots(raid, saurfang).get(raid.find((m) => m.name === "Almaamanar")!)!;
  assert.deepEqual(startSlot(saurfang, false, "mage", "ranged", "fire"), { slot: almaSlot });
  withFrostfire(() => {
    const frostfire = startSlot(saurfang, false, "mage", "ranged", "frostfire")!;
    assert.equal(frostfire.slot, almaSlot);
    assert.equal(frostfire.replaced!.name, "Almaamanar");
  });
  assert.equal(startSlot(saurfang, false, "warlock", "ranged", "affliction")!.replaced!.name, "Yegos");
});

test("the lab: its choices and stand-in pool go by spec", () => {
  const dummy = book("dummy");
  const lab = raidOf(dummy, { tank: false });
  withFrostfire(() => {
    // A lab raid with an frostfire Almaamanar does not hold the default raid's (fire) Almaamanar: he is a choice and in the pool.
    const frostfireLab: Playbook = { ...dummy, raid: lab.some((m) => m.cls === "mage") ? lab.map((m) => (m.cls === "mage" ? { ...m, spec: "frostfire" } : m)) : [...lab, { name: "Almaamanar", cls: "mage", role: "ranged", spec: "frostfire" }] };
    assert.ok(labChoices(frostfireLab).some((c) => c.member.name === "Almaamanar" && specKeyOf(c.member) === "mage:ranged"));
    assert.ok(labStandInPool(raidOf(frostfireLab, { tank: false }), "ranged").some((m) => m.name === "Almaamanar" && m.spec === undefined));
  });
  assert.ok(DEFAULT_RAID.every((m) => m.spec === undefined));
});

test("the run's human by his spec: controlledSpec picks the slot's member of that class and spec; another is an error", () => {
  const saurfang = book("saurfang");
  const raid = raidOf(saurfang);
  const slot = assignedSlots(raid, saurfang).get(raid.find((m) => m.name === "Almaamanar")!)!;
  const opts = { profile: "azerothcore" as const, seed: 1, start: "pull", difficulty: "10n" as const, playbook: saurfang, controlled: slot, controlledClass: "mage" };
  const { world } = buildScenario({ ...opts, controlledSpec: "fire" });
  assert.equal(inWorld(world).find((u) => u.ai.controlled)!.name, "Almaamanar");
  assert.throws(() => buildScenario({ ...opts, controlledSpec: "frostfire" }), /holds no frostfire mage for the human/);
  assert.throws(() => buildScenario({ ...opts, controlledClass: undefined as never, controlledSpec: "fire" }), /needs his class/);
});
