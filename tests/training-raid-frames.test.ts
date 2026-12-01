// S3c2 Task 6: the caster's own HoTs on a raid member, as the raid frames show them (src/training/raidFrames.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { ownHots } from "../src/training/raidFrames.ts";
import { castOnce, druidLab, threeLifeblooms } from "./druid-helpers.ts";

const REJUVENATION = 48441, LIFEBLOOM = 48451, WILD_GROWTH = 53251, TREE_OF_LIFE = 33891;

test("Rejuvenation from the druid shows on Valdris with its ms left; another caster's does not", () => {
  const { world, druid, tank, systems } = druidLab(castOnce(REJUVENATION, () => tank), { enable: true });
  run(world, 3050, systems);
  const hots = ownHots(tank, druid.id, world.time, [REJUVENATION]);
  assert.equal(hots.length, 1);
  assert.equal(hots[0]!.spell, REJUVENATION);
  assert.ok(hots[0]!.left > 11000 && hots[0]!.left <= 15000, `${hots[0]!.left} ms`);
  assert.equal(hots[0]!.stacks, 1);
  assert.deepEqual(ownHots(tank, tank.id, world.time, [REJUVENATION]), []);
});

test("Lifebloom shows its stacks; the order is the bar's", () => {
  const { world, druid, tank, systems } = druidLab(threeLifeblooms(), { enable: true });
  run(world, 6000, systems);
  tank.auras.push({ spell: REJUVENATION, until: world.time + 5000, source: druid.id });
  const hots = ownHots(tank, druid.id, world.time, [REJUVENATION, LIFEBLOOM]);
  assert.deepEqual(hots.map((h) => h.spell), [REJUVENATION, LIFEBLOOM]);
  assert.equal(hots[1]!.stacks, 3);
  assert.deepEqual(ownHots(tank, druid.id, world.time, [LIFEBLOOM, REJUVENATION]).map((h) => h.spell), [LIFEBLOOM, REJUVENATION]);
});

test("an aura that has ended is not shown; a HoT not in the order comes after, by spell", () => {
  const { druid, tank } = druidLab();
  tank.auras.push({ spell: REJUVENATION, until: 1000, source: druid.id }, { spell: WILD_GROWTH, until: 9000, source: druid.id });
  assert.deepEqual(ownHots(tank, druid.id, 1000, [REJUVENATION]).map((h) => [h.spell, h.left]), [[WILD_GROWTH, 8000]]);
});

test("only periodic heals count (an APPLY_AURA effect with SPELL_AURA_PERIODIC_HEAL 8): Tree of Life's form aura does not", () => {
  const { druid } = druidLab();
  druid.auras.push({ spell: TREE_OF_LIFE, until: Infinity, source: druid.id });
  assert.deepEqual(ownHots(druid, druid.id, 0, [TREE_OF_LIFE, REJUVENATION]), []);
});
