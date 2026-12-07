// S3c2 Task 6: the caster's own HoTs on a raid member, as the raid frames show them (src/training/raidFrames.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { absorbLeft, ownHots, raidAuras } from "../src/training/raidFrames.ts";
import { barOf } from "../src/training/actionBar.ts";
import { heldOf, priestLab } from "./priest-helpers.ts";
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

// S7c2 Task 5: a spec's raid list (ActionBar.raid): the priest's shields with the absorb they hold now [Fable, 6 Dec 2026, Q3], Weakened
// Soul from any caster, Prayer of Mending's charges, Grace's stacks; the druid keeps his own HoTs.
const PW_SHIELD = 48066, WEAKENED_SOUL = 6788, POM_AURA = 48111, GRACE = 47930, RENEW = 48068, DIVINE_AEGIS = 47753;

test("her PW:S shows the absorb it holds now; Weakened Soul from any caster; Renew without a number; in the raid list's order", () => {
  const { world, priest, model, tank, systems } = priestLab((_w, u, at) => (at === 0 && u.name === "Stalorent" ? { spell: PW_SHIELD, target: model.id } : null), { enable: true });
  run(world, 100, systems);
  heldOf(model, PW_SHIELD, priest)!.amounts = { 0: 1234 };
  model.auras.push({ spell: RENEW, until: world.time + 9000, source: priest.id });
  const views = raidAuras(model, priest.id, world.time, barOf("priest:healer"));
  assert.deepEqual(views.map((v) => [v.spell, v.text]), [[PW_SHIELD, "1234"], [WEAKENED_SOUL, ""], [RENEW, ""]]);
  assert.ok(views.every((v) => v.left > 0));
  tank.auras.push({ spell: WEAKENED_SOUL, until: world.time + 5000, source: tank.id });
  assert.deepEqual(raidAuras(tank, priest.id, world.time, barOf("priest:healer")).map((v) => v.spell), [WEAKENED_SOUL]);
});

test("Prayer of Mending shows its charges, Grace its stacks, each above 1 only; an ended aura is not shown", () => {
  const { world, priest, model } = priestLab();
  model.auras.push({ spell: POM_AURA, until: world.time + 30000, source: priest.id, charges: 4 },
    { spell: GRACE, until: world.time + 15000, source: priest.id, stacks: 1 });
  assert.deepEqual(raidAuras(model, priest.id, world.time, barOf("priest:healer")).map((v) => [v.spell, v.text]), [[POM_AURA, "4"], [GRACE, ""]]);
  model.auras.find((a) => a.spell === GRACE)!.stacks = 3;
  assert.equal(raidAuras(model, priest.id, world.time, barOf("priest:healer")).find((v) => v.spell === GRACE)!.text, "3");
  assert.deepEqual(raidAuras(model, priest.id, world.time + 30000, barOf("priest:healer")), []);
});

test("another priest's PW:S is not shown (only Weakened Soul is any caster's); Divine Aegis shows its absorb; a spent absorb shows none", () => {
  const { world, priest, model } = priestLab();
  model.auras.push({ spell: PW_SHIELD, until: world.time + 30000, source: 999, amounts: { 0: 500 } },
    { spell: DIVINE_AEGIS, until: world.time + 12000, source: priest.id, amounts: { 0: 2500 } });
  assert.deepEqual(raidAuras(model, priest.id, world.time, barOf("priest:healer")).map((v) => [v.spell, v.text]), [[DIVINE_AEGIS, "2500"]]);
  assert.equal(absorbLeft(model.auras.find((a) => a.spell === DIVINE_AEGIS)!), 2500);
  assert.equal(absorbLeft({ spell: RENEW, until: 1, source: priest.id }), null);
  model.auras.find((a) => a.spell === DIVINE_AEGIS)!.amounts = { 0: 0 };
  assert.deepEqual(raidAuras(model, priest.id, world.time, barOf("priest:healer")).map((v) => [v.spell, v.text]), [[DIVINE_AEGIS, ""]]);
});

test("without a raid list (the druid) the frames show his own HoTs as before, stacks above 1", () => {
  const { world, druid, tank, systems } = druidLab(threeLifeblooms(), { enable: true });
  run(world, 6000, systems);
  const views = raidAuras(tank, druid.id, world.time, barOf("druid:healer"));
  assert.ok(views.length > 0);
  assert.deepEqual(views.map((v) => [v.spell, v.text]), ownHots(tank, druid.id, world.time, barOf("druid:healer").spells).map((h) => [h.spell, h.stacks > 1 ? String(h.stacks) : ""]));
});
