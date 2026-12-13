// S7c1 Task 7: the playbook cast rules' shared firing (src/engine/ruleCast.ts), taken from divineSacrifice.ts unchanged: the moment, the
// spent test (the caster's runner log from the first ask on), the ask (one pending request, the first ask recorded once).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { askRuleCast, ruleMomentHolds, ruleSpent, type RuleKeys } from "../src/engine/ruleCast.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, step } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/state.ts";
import type { Mechanic, Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";

const DIVINE_SACRIFICE = 64205;
const KEYS: RuleKeys = { spent: "divineSacrifice", asked: "divineSacrificeAsked" };

function fight(difficulty: World["difficulty"] = "10n") {
  const playbook = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty, playbook });
  while (world.combatStart === null) step(world, systems);
  const by = (name: string) => inWorld(world).find((u) => u.name === name)!;
  const boss = inWorld(world).find((u) => u.kind === "boss")!;
  const durgur = by("Durgur");
  const rule: Mechanic = { id: "ds", kind: "divine-sacrifice", slots: [world.run!.slotOf[durgur.id]!] };
  return { world, systems, boss, durgur, rule, playbook };
}

test("ruleMomentHolds: the difficulty, the stage, the boss's health at or below the percent", () => {
  const { world, boss, rule, playbook } = fight();
  assert.equal(ruleMomentHolds(world, rule, boss), true, "no condition: the pull");
  assert.equal(ruleMomentHolds(world, { ...rule, difficulty: "heroic" }, boss), false);
  assert.equal(ruleMomentHolds(world, { ...rule, difficulty: "normal" }, boss), true);
  const other = playbook.phases.find((p) => p.id !== world.run!.stage);
  assert.ok(other, "a second stage in the playbook");
  assert.equal(ruleMomentHolds(world, { ...rule, stage: other.id }, boss), false);
  boss.hp = Math.trunc(boss.maxHp * 0.31);
  assert.equal(ruleMomentHolds(world, { ...rule, health: 30 }, boss), false);
  boss.hp = Math.trunc(boss.maxHp * 0.3);
  assert.equal(ruleMomentHolds(world, { ...rule, health: 30 }, boss), true);
});

test("askRuleCast: one pending request at most; the first ask recorded once", () => {
  const { world, systems, durgur, rule } = fight();
  askRuleCast(world, rule, durgur, { spell: DIVINE_SACRIFICE, target: durgur.id }, KEYS);
  const first = world.time;
  askRuleCast(world, rule, durgur, { spell: DIVINE_SACRIFICE, target: durgur.id }, KEYS);
  assert.equal(casterState(durgur)!.requests.filter((r) => r.kind === "cast" && r.intent.spell === DIVINE_SACRIFICE).length, 1);
  step(world, systems);
  askRuleCast(world, rule, durgur, { spell: DIVINE_SACRIFICE, target: durgur.id }, KEYS);
  assert.equal(world.run!.divineSacrificeAsked![rule.id], first);
});

test("ruleSpent: false before the first ask; true once a unit of the rule's slots logged a launch at or after it, with its ms", () => {
  const { world, systems, durgur, rule } = fight();
  assert.equal(ruleSpent(world, rule, DIVINE_SACRIFICE, KEYS), false, "never asked");
  askRuleCast(world, rule, durgur, { spell: DIVINE_SACRIFICE, target: durgur.id }, KEYS);
  assert.equal(ruleSpent(world, rule, DIVINE_SACRIFICE, KEYS), false, "asked, not launched");
  for (let i = 0; i < 200 && !casterState(durgur)!.log.some((l) => l.spell === DIVINE_SACRIFICE); i++) step(world, systems);
  const launch = casterState(durgur)!.log.find((l) => l.spell === DIVINE_SACRIFICE);
  assert.ok(launch, "Durgur cast it");
  assert.equal(ruleSpent(world, rule, DIVINE_SACRIFICE, KEYS), true);
  assert.equal(world.run!.divineSacrifice![rule.id], launch.launched);
  // A rule of other slots does not see his launch.
  const other: Mechanic = { ...rule, id: "other", slots: ["ranged"] };
  world.run!.divineSacrificeAsked!.other = 0;
  assert.equal(ruleSpent(world, other, DIVINE_SACRIFICE, KEYS), false);
});
