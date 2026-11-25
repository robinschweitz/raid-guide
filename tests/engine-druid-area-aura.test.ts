import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { healingTaken } from "../src/engine/spells/heal.ts";
import { casterState, enableCaster } from "../src/engine/spells/runner.ts";
import { heal, kill } from "../src/engine/combat.ts";
import { isInPartyWith } from "../src/engine/spells/friendly.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { goldenPlaybook } from "../tools/golden.ts";
import { druidLab } from "./druid-helpers.ts";

const f = Math.fround;
const TREE_AURA = 34123, DEVOTION_AURA = 48942, ABOMINATIONS_MIGHT = 53138;

test("Tree of Life's 34123: the raid within 100 yd holds it from the first map (ApplyForTargets), +6 % healing taken (GetMaxPositiveAuraModifier)", () => {
  const { world, druid, tank, mage, systems } = druidLab(() => null, { enable: true });
  run(world, 50, systems);
  for (const u of [tank, mage]) assert.ok(u.auras.some((a) => a.spell === TREE_AURA && a.source === druid.id && a.area === druid.id), u.name);
  assert.ok(!druid.auras.some((a) => a.spell === TREE_AURA), "the owner keeps its sheet's effect, no entry");
  assert.equal(healingTaken(druid, mage, spellInfo(48378), 10_000), Math.trunc(f(10_000 * f(1.06))));
});

test("owned areas are the unit's own spells only: the received Devotion Aura (RAID_BUFFS) and Valdris's Abomination's Might stay self-only", () => {
  const { world, druid, tank, mage, systems } = druidLab(() => null, { enable: true });
  enableCaster(tank);
  assert.ok(druid.sheet!.auras.includes(DEVOTION_AURA) && tank.sheet!.auras.includes(ABOMINATIONS_MIGHT));
  assert.deepEqual(casterState(druid)!.areaAuras.map((a) => a.spell), [TREE_AURA]);
  assert.deepEqual(casterState(tank)!.areaAuras, []);
  run(world, 600, systems);
  for (const u of [druid, tank, mage]) assert.ok(!u.auras.some((a) => a.spell === DEVOTION_AURA || a.spell === ABOMINATIONS_MIGHT), u.name);
});

test("out of range at a map rebuild (every 500 ms, SA l.832–835), the application goes; back in range it comes again", () => {
  const { world, druid, mage, systems } = druidLab(() => null, { enable: true });
  run(world, 50, systems);
  mage.pos = { x: 0, y: 150 };
  run(world, 500, systems);
  assert.ok(!mage.auras.some((a) => a.spell === TREE_AURA));
  mage.pos = { x: 0, y: 8 };
  run(world, 500, systems);
  assert.ok(mage.auras.some((a) => a.spell === TREE_AURA && a.source === druid.id));
});

test("the owner's death takes its applications (its form and the form's passive go, SAE l.1613–1618)", () => {
  const { world, druid, tank, systems } = druidLab(() => null, { enable: true });
  run(world, 50, systems);
  kill(world, druid);
  assert.ok(!tank.auras.some((a) => a.spell === TREE_AURA));
  run(world, 1000, systems);
  assert.ok(!tank.auras.some((a) => a.spell === TREE_AURA), "a dead owner maps nothing");
});

test("a model heal on a model unit under the runner Tree aura: × 1.06 (the models' taken step reads it; U l.9487–9499)", () => {
  const { world, druid, mage, systems } = druidLab(() => null, { enable: true });
  run(world, 50, systems);
  mage.hp = 1000;
  heal(world, druid, mage, 0, 1000);
  assert.equal(mage.hp, 1000 + Math.round(1000 * f(1.06)));
});

test("raid subgroups: five per group in the raid's order (scenario.ts); IsInPartyWith is the same subgroup", () => {
  const { world } = buildScenario({ playbook: goldenPlaybook(), start: "pull", difficulty: "10n", seed: 1 });
  const players = world.units.filter((u) => u.kind === "player");
  assert.deepEqual(players.map((u) => u.group), [1, 1, 1, 1, 1, 2, 2, 2, 2, 2]);
  assert.ok(isInPartyWith(players[0]!, players[4]!) && !isInPartyWith(players[4]!, players[5]!));
});
