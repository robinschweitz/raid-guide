// S5b Task 21: mod-playerbots' blessing planner (PaladinBlessingAction.cpp l.200–290, PaladinBlessingPlan.h l.119–284) as a pure function
// the engine and the editor share; the default raid's assignment as S5a3 Task 15 has it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planBlessings, planInputOf } from "../src/engine/blessingPlan.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";

test("the default raid: Durgur's Greater Blessings by class and Valdris's small Kings, in cast order", () => {
  const { members, paladins, renewedHope } = planInputOf(DEFAULT_RAID);
  assert.equal(renewedHope, true, "Stalorent's Renewed Hope (57472) keeps Sanctuary from all but a paladin tank");
  const plan = planBlessings(members, paladins, renewedHope);
  const byMember = (name: string) => plan.filter((a) => members[a.member]!.name === name).map((a) => a.spell);
  assert.deepEqual(byMember("Valdris"), [48934, 20217], "his class's Greater Might, then the small Kings over it (a 4:4 tie)");
  assert.deepEqual(byMember("Kalexand"), [48934]);
  assert.deepEqual(byMember("Durgur"), [25899]);
  for (const name of ["Stalorent", "Khaonan", "Almaamanar", "Stellena", "Yegos"]) assert.deepEqual(byMember(name), [25898], name);
  for (const name of ["Ocnan", "Teresa"]) assert.deepEqual(byMember(name), [48934], name);
  assert.ok(plan.every((a) => members[a.member] && paladins.some((p) => p.id === a.paladin)));
});

test("no paladin, no blessing", () => {
  const { members, paladins, renewedHope } = planInputOf(DEFAULT_RAID.filter((m) => m.cls !== "paladin"));
  assert.deepEqual(planBlessings(members, paladins, renewedHope), []);
});
