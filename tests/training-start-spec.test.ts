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
const ARCANE = "mage:ranged:arcane";

/** Runs `body` with a test-only Arcane Mage in SPECS (and, when `human`, in HUMAN_SPECS); both removed afterwards. */
function withArcane<T>(body: () => T, human = false): T {
  (SPECS as Record<string, SpecDef>)[ARCANE] = { spec: "arcane", premade: 0, self: [] };
  if (human) (HUMAN_SPECS as Set<string>).add(ARCANE);
  try { return body(); } finally {
    delete (SPECS as Record<string, SpecDef>)[ARCANE];
    (HUMAN_SPECS as Set<string>).delete(ARCANE);
  }
}

test("the page lists the twenty specs of before in its order, each on the premade build's talent tree", () => {
  const list = startSpecs();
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
  assert.deepEqual(list.filter((s) => s.cls === "mage").map((s) => s.spec), ["fire"]);
});

test("a further spec of SPECS is its own character, after its pair's default, with its own tree; without a human HUD it is not playable", () => {
  withArcane(() => {
    const list = startSpecs((key) => (key === ARCANE ? 0 : 1));
    const mages = list.filter((s) => s.cls === "mage");
    assert.deepEqual(mages.map((s) => [s.key, s.spec, s.tab, s.human]), [["mage:ranged", "fire", 1, true], [ARCANE, "arcane", 0, false]]);
    assert.equal(list.indexOf(mages[1]!), list.indexOf(mages[0]!) + 1, "next to the default");
    assert.equal(list.length, 21);
  });
  withArcane(() => assert.equal(startSpecs(() => 0).find((s) => s.key === ARCANE)!.human, true), true);
});

test("standInOf: the raid's member of the class and role in another spec does not hold the spec; he plays it, his place kept", () => {
  withArcane(() => {
    const raid = raidOf(book("saurfang"));
    assert.equal(standInOf(raid, "mage", "ranged"), null, "the default spec is held by Almaamanar");
    assert.equal(standInOf(raid, "mage", "ranged", "fire"), null, "named, the default too");
    const s = standInOf(raid, "mage", "ranged", "arcane")!;
    assert.equal(s.replaced.name, "Almaamanar");
    assert.deepEqual(s.member, { name: "Almaamanar", cls: "mage", role: "ranged", spec: "arcane" });
    assert.equal(raid[s.index], s.replaced);
    const changed = withStandIn(raid, "mage", "ranged", "arcane");
    assert.deepEqual(changed.filter((m) => m.cls === "mage").map(specKeyOf), [ARCANE]);
    assert.equal(changed.length, raid.length);
    // Back to the default: the arcane mage is replaced in turn, and the member names no spec.
    assert.deepEqual(standInOf(changed, "mage", "ranged")!.member, { name: "Almaamanar", cls: "mage", role: "ranged" });
    // An arcane mage already there is held: the human takes him.
    assert.equal(standInOf(changed, "mage", "ranged", "arcane"), null);
  });
});

test("standInOf keeps its rule for a class the raid lacks (the last member of the role) and refuses an unknown spec", () => {
  const raid = raidOf(book("saurfang"));
  const s = standInOf(raid, "shaman", "ranged")!;
  assert.equal(s.replaced.name, "Yegos");
  assert.deepEqual(s.member, { name: "Yegos", cls: "shaman", role: "ranged" }, "the default spec: no spec named");
  assert.deepEqual(standInOf(raid, "shaman", "ranged", "elemental")!.member, { name: "Yegos", cls: "shaman", role: "ranged" });
  assert.throws(() => standInOf(raid, "mage", "ranged", "arcane"), /no spec "arcane" for a mage playing ranged/);
  assert.throws(() => standInOf(raid, "shaman", "ranged", "frost"), /no spec "frost"/);
  assert.throws(() => standInOf(raid, "mage", "tank"), /cannot play tank/);
});

test("the start page's slot of a spec: its own member's, else the stand-in's with the member it replaces", () => {
  const saurfang = book("saurfang");
  const raid = raidOf(saurfang);
  const almaSlot = assignedSlots(raid, saurfang).get(raid.find((m) => m.name === "Almaamanar")!)!;
  assert.deepEqual(startSlot(saurfang, false, "mage", "ranged", "fire"), { slot: almaSlot });
  withArcane(() => {
    const arcane = startSlot(saurfang, false, "mage", "ranged", "arcane")!;
    assert.equal(arcane.slot, almaSlot);
    assert.equal(arcane.replaced!.name, "Almaamanar");
  });
  assert.equal(startSlot(saurfang, false, "shaman", "ranged", "elemental")!.replaced!.name, "Yegos");
});

test("the lab: its choices and stand-in pool go by spec", () => {
  const dummy = book("dummy");
  const lab = raidOf(dummy, { tank: false });
  withArcane(() => {
    // A lab raid with an arcane Almaamanar does not hold the default raid's (fire) Almaamanar: he is a choice and in the pool.
    const arcaneLab: Playbook = { ...dummy, raid: lab.some((m) => m.cls === "mage") ? lab.map((m) => (m.cls === "mage" ? { ...m, spec: "arcane" } : m)) : [...lab, { name: "Almaamanar", cls: "mage", role: "ranged", spec: "arcane" }] };
    assert.ok(labChoices(arcaneLab).some((c) => c.member.name === "Almaamanar" && specKeyOf(c.member) === "mage:ranged"));
    assert.ok(labStandInPool(raidOf(arcaneLab, { tank: false }), "ranged").some((m) => m.name === "Almaamanar" && m.spec === undefined));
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
  assert.throws(() => buildScenario({ ...opts, controlledSpec: "arcane" }), /holds no arcane mage for the human/);
  assert.throws(() => buildScenario({ ...opts, controlledClass: undefined as never, controlledSpec: "fire" }), /needs his class/);
});
