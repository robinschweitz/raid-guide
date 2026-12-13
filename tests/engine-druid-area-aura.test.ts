import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { healingTaken } from "../src/engine/spells/heal.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { addAura, heal, kill } from "../src/engine/combat.ts";
import { updateAreaTargets } from "../src/engine/spells/areaAura.ts";
import { isInPartyWith, isValidAssistTarget } from "../src/engine/spells/friendly.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { goldenPlaybook } from "../tools/golden.ts";
import { druidLab } from "./druid-helpers.ts";
// The labs (druidLab) have no raid: their druid owns its form's Tree aura through druid-helpers.ts formAreasOf, as the runner did
// before S5a3; in a training run the raid buff system gives it (raidBuffs.ts), as the S5a3 test below reads.

const f = Math.fround;
const TREE_AURA = 34123, DEVOTION_AURA = 48942, ABOMINATIONS_MIGHT = 53138, DOMINATE_MIND = 71289;

test("Tree of Life's 34123: the raid within 100 yd holds it from the first map (ApplyForTargets), +6 % healing taken (GetMaxPositiveAuraModifier)", () => {
  const { world, druid, tank, mage, systems } = druidLab(() => null, { enable: true });
  run(world, 50, systems);
  for (const u of [tank, mage]) assert.ok(u.auras.some((a) => a.spell === TREE_AURA && a.source === druid.id && a.area === druid.id), u.name);
  assert.ok(!druid.auras.some((a) => a.spell === TREE_AURA), "the owner keeps its sheet's effect, no entry");
  assert.equal(healingTaken(druid, mage, spellInfo(48378), 10_000), Math.trunc(f(10_000 * f(1.06))));
});

test("S5a3: Abomination's Might is Valdris's owned raid aura, Devotion Aura Durgur's, Tree of Life Khaonan's: in the others' received sets, from their owner", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: goldenPlaybook(), start: "pull", difficulty: "10n", seed: 1 });
  run(world, 600, systems);
  const named = (n: string) => world.units.find((u) => u.name === n)!;
  const valdris = named("Valdris"), durgur = named("Durgur"), khaonan = named("Khaonan"), mage = named("Almaamanar");
  const from = (u: typeof mage, spell: number) => u.received!.find((r) => r.spell === spell)?.from;
  assert.equal(from(mage, ABOMINATIONS_MIGHT), valdris.id);
  assert.equal(from(mage, DEVOTION_AURA), durgur.id);
  assert.equal(from(mage, TREE_AURA), khaonan.id);
  assert.ok(!mage.auras.some((a) => a.spell === TREE_AURA), "no Aura application: the receiver's sheet holds it");
  assert.ok(!from(khaonan, TREE_AURA) && khaonan.sheet!.auras.includes(TREE_AURA), "the owner holds its own as its passive");
  assert.deepEqual(casterState(khaonan)!.areaAuras, [], "the runner owns no sheet area (raidBuffs.ts maps it)");
  mage.hp = 1000;
  heal(world, durgur, mage, 0, 1000);
  assert.equal(mage.hp, 1000 + Math.round(1000 * 1.06), "+6 % healing taken (group 1094 with Improved Devotion Aura: the largest once)");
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
  const { world } = buildScenario({ profile: "azerothcore", playbook: goldenPlaybook(), start: "pull", difficulty: "10n", seed: 1 });
  const players = world.units.filter((u) => u.kind === "player");
  assert.deepEqual(players.map((u) => u.group), [1, 1, 1, 1, 1, 2, 2, 2, 2, 2]);
  assert.ok(isInPartyWith(players[0]!, players[4]!, world) && !isInPartyWith(players[4]!, players[5]!, world));
});

test("a player under Dominate Mind is out of the map: its charmer, Lady Deathwhisper, is not in raid with the owner (IsInRaidWith U l.14758–14778, AnyGroupedUnitInObjectRangeCheck GN l.1034–1052)", () => {
  const { world, druid, tank, mage, dummy, systems } = druidLab(() => null, { enable: true });
  run(world, 50, systems);
  const area = casterState(druid)!.areaAuras[0]!;
  world.boss = "deathwhisper"; // its module's charm, Dominate Mind 71289 (BossModule.charms); the dummy stands in for her as the charmer
  addAura(world, mage, DOMINATE_MIND, 12000, dummy);
  updateAreaTargets(world, druid, area, world.time);
  assert.ok(!mage.auras.some((a) => a.spell === TREE_AURA), "the charmed mage leaves the map");
  assert.ok(tank.auras.some((a) => a.spell === TREE_AURA), "the tank stays");
  // Both under the same charmer: GetCharmerOrOwnerOrSelf is the same unit (l.14765), and neither is hostile to the other.
  addAura(world, druid, DOMINATE_MIND, 12000, dummy);
  updateAreaTargets(world, druid, area, world.time);
  assert.ok(mage.auras.some((a) => a.spell === TREE_AURA), "the mage, charmed by the same charmer, is in the charmed owner's map");
  assert.ok(!tank.auras.some((a) => a.spell === TREE_AURA), "the tank is not");
});

test("IsValidAssistTarget with a charm: a charmed player is hostile to the raid, friendly to its charmer and to those under the same charmer (U l.6894–6902, l.10742–10745)", () => {
  const { world, druid, tank, mage, dummy } = druidLab(() => null, { enable: true });
  world.boss = "deathwhisper";
  assert.equal(isValidAssistTarget(world, druid, mage), true);
  addAura(world, mage, DOMINATE_MIND, 12000, dummy);
  assert.equal(isValidAssistTarget(world, druid, mage), false);
  assert.equal(isValidAssistTarget(world, mage, druid), false);
  assert.equal(isValidAssistTarget(world, mage, mage), true);
  assert.equal(isValidAssistTarget(world, mage, dummy), true, "its charmer");
  assert.equal(isValidAssistTarget(world, druid, tank), true);
  addAura(world, druid, DOMINATE_MIND, 12000, dummy);
  assert.equal(isValidAssistTarget(world, druid, mage), true, "the same charmer");
  assert.equal(isValidAssistTarget(world, druid, tank), false);
});
