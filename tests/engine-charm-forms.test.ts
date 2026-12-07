// Charmed runners Task 4: a player charmed by a creature loses every shapeshift (U l.14487–14488) and does not get it back at the end; the
// runner's form rule recasts it (PB RestoDruidStrategy.cpp l.19–20, l.29) [Fable, 6 Dec 2026, Q7; 7 Dec 2026, Checkpoint A Q1: Tree of Life
// only]. A model's form comes back at the charm's end [I] [Fable, 7 Dec 2026, Q4].
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { recordOf } from "../src/engine/spells/data.ts";
import { formBuffsOf, formsTaken } from "../src/engine/charmAi.ts";
import { charmWorld, holds, withCharms, DOMINATE_MIND, type Unit, type World } from "./charm-helpers.ts";

const TREE = 33891, TREE_FORM = 2, TREE_AREA = 34123;

/** Steps the world until `unit` no longer holds the charm. */
function runToCharmEnd(world: World, systems: Parameters<typeof run>[2], unit: Unit): void {
  for (let n = 0; holds(unit, DOMINATE_MIND); n++) {
    if (n > 20_000 / world.step) throw new Error("the charm did not end");
    run(world, world.step, systems);
  }
}

test("Khaonan leaves Tree of Life at the charm; its area aura 34123 leaves the party at the next map", () => withCharms(() => {
  const { world, systems, unit, boss } = charmWorld();
  const khaonan = unit("Khaonan");
  assert.equal(khaonan.sheet!.form, TREE_FORM);
  const party = inWorld(world).filter((u) => u.kind === "player" && u !== khaonan && (u.received ?? []).some((r) => r.spell === TREE_AREA && r.from === khaonan.id));
  assert.ok(party.length > 0, "someone receives Khaonan's 34123 before the charm");
  const maxManaBefore = khaonan.maxPower;
  applyDominateMind(world, boss, khaonan);
  assert.equal(khaonan.sheet!.form, 0);
  assert.ok(!khaonan.sheet!.auras.includes(TREE));
  assert.ok(!khaonan.sheet!.auras.includes(TREE_AREA), "the form's area aura leaves the sheet with it");
  assert.deepEqual(formsTaken(khaonan), [TREE]);
  assert.equal(khaonan.maxPower, khaonan.sheet!.maxMana, "the maximum mana follows the new sheet");
  assert.ok(maxManaBefore !== undefined);
  run(world, world.step, systems);
  for (const u of party) assert.ok(!(u.received ?? []).some((r) => r.spell === TREE_AREA && r.from === khaonan.id), `${u.name} lost 34123`);
}));

test("the form is not back at the charm's end; the form rule casts Tree of Life after it, with its cost and GCD", () => withCharms(() => {
  const { world, systems, unit, boss } = charmWorld();
  const khaonan = unit("Khaonan");
  applyDominateMind(world, boss, khaonan);
  runToCharmEnd(world, systems, khaonan);
  const end = world.time;
  assert.equal(khaonan.sheet!.form, 0, "not re-applied by the charm's end");
  // Step by step to the cast: its GCD, its mana (13 % of the base mana, Spell.dbc ManaCostPercentage) spent at its launch.
  const from = world.events.length;
  const state = casterState(khaonan)!;
  const treeCast = () => eventsOf(world.events.slice(from), "spell").find((e) => e.unit === khaonan.id && e.spell === TREE);
  let manaBefore = khaonan.power!;
  for (let n = 0; !treeCast(); n++) {
    assert.ok(n < 3000 / world.step, "the form rule cast Tree of Life within 3 s");
    manaBefore = khaonan.power!;
    run(world, world.step, systems);
  }
  const cast = treeCast()!;
  assert.ok(cast.t >= end);
  assert.equal(khaonan.sheet!.form, TREE_FORM);
  assert.ok(khaonan.sheet!.auras.includes(TREE));
  assert.deepEqual(formsTaken(khaonan), []);
  assert.equal(recordOf(TREE)!.cast!.manaCostPct, 13);
  assert.equal(state.lastSpend, cast.t, "its cost was spent at the cast");
  assert.ok(khaonan.power! < manaBefore, "its mana went down at the cast");
  assert.ok(state.readyAt >= cast.t + 1000, "its GCD holds the next decision");
  // Its area aura is back at the party at the next map.
  run(world, 600, systems);
  assert.ok(inWorld(world).some((u) => u !== khaonan && (u.received ?? []).some((r) => r.spell === TREE_AREA && r.from === khaonan.id)), "34123 is back");
}));

test("a model's form goes at the charm and comes back at its end [I]", () => withCharms(() => {
  const { world, systems, boss } = charmWorld();
  const model = inWorld(world).find((u) => u.kind === "player" && u.alive && !casterState(u) && formBuffsOf(u).some((id) => u.sheet?.auras.includes(id)));
  assert.ok(model, "the golden raid has a model in a form");
  const form = model.sheet!.form;
  assert.ok(form > 0);
  applyDominateMind(world, boss, model);
  assert.equal(model.sheet!.form, 0);
  runToCharmEnd(world, systems, model);
  assert.equal(model.sheet!.form, form);
  assert.deepEqual(formsTaken(model), []);
}));

test("a unit never charmed never casts its form (the rule fires only for a form a charm took): golden-neutral", () => {
  const { world, systems, unit } = charmWorld();
  const from = world.events.length;
  run(world, 10_000, systems);
  assert.equal(eventsOf(world.events.slice(from), "spell").filter((e) => e.unit === unit("Khaonan").id && e.spell === TREE).length, 0);
});
