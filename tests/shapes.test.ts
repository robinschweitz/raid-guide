// What the views draw a unit as while it is changed (src/training/shapes.ts), and the players' ground effects (src/engine/grounds.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ModelTables } from "../src/data/ModelTables.ts";
import { SpellVisualTables, SPELL_VISUAL_FILES, drawnScale } from "../src/data/SpellVisualTables.ts";
import { ClientArchives } from "../src/gateway/ClientArchives.ts";
import { groundsOf } from "../src/engine/grounds.ts";
import type { World } from "../src/engine/types.ts";
import { shapeOf, withForm } from "../src/training/shapes.ts";
import { CLIENT_DIR, withClient } from "./support/glue.ts";

const POLYMORPH = 12826, MUTATED_STRENGTH = 71604;

test("a form has its model, a transforming aura its creature's; a harmful one goes before a form", () => {
  assert.equal(shapeOf(1, [], undefined), undefined, "itself");
  assert.equal(shapeOf(1, [], 2), 864, "Tree of Life");
  assert.equal(shapeOf(1, [], 31), 15374, "Moonkin");
  assert.equal(shapeOf(1, [], 1, 0), 29407, "a night elf's cat by hair colour");
  assert.equal(shapeOf(1, [MUTATED_STRENGTH], undefined), 30993, "the mutated professor");
  assert.ok([856, 857].includes(shapeOf(1, [POLYMORPH], 31)!), "a moonkin turned into a sheep");
  assert.equal(shapeOf(1, [71484], 5), shapeOf(1, [], 5), "Deathbringer's Will changes no bear");
  assert.equal(shapeOf(4, [POLYMORPH], undefined), shapeOf(4, [POLYMORPH], undefined), "the same unit looks the same each time");
});

test("Shadowform's look comes with the form, once", () => {
  assert.deepEqual(withForm([1], 28), [1, 15473]);
  assert.deepEqual(withForm([15473], 28), [15473]);
  assert.deepEqual(withForm([1], 5), [1]);
});

test("what falls about the players' ground effects, from the client's tables", withClient, async () => {
  const chain = await ClientArchives.open(CLIENT_DIR, "deDE");
  try {
    const tables = await SpellVisualTables.load(async (path) => chain.read(path) ?? undefined);
    assert.equal(SPELL_VISUAL_FILES.length, 7);
    const shards = (visual: number) => tables.kit(tables.visual(visual)!.persistentArea)?.shards;
    assert.deepEqual(shards(9735), { model: "Spells\\DeathAndDecay.m2", rate: 5 }, "Death and Decay 49938");
    assert.deepEqual(shards(9490), { model: "Spells\\Blizzard_Impact_Base.m2", rate: 5 }, "Blizzard 42940");
    assert.deepEqual(shards(10384), { model: "Spells\\ArcaneShot_Area.m2", rate: 5 }, "Volley 58434");
    assert.equal(shards(5600), undefined, "Consecration 48819 has none");
  } finally { chain.close(); }
});

test("a player's ground effect is shown from its laying to its end", () => {
  const area = (since: number) => ({ spell: 48819, pos: { x: 1, y: 2 }, radius: 8, since, until: since + 8000 });
  const world = { time: 9000, present: [0], units: [{ id: 0, ai: { caster: { areas: [area(500), area(2000), area(9500)] } } }] } as unknown as World;
  assert.deepEqual(groundsOf(world), [{ id: 10_002_000, caster: 0, spell: 48819, x: 1, y: 2, radius: 8 }]);
});

test("an effect's size on a body, from the client's tables: Festergut and Rotface carry theirs at three tenths", withClient, async () => {
  const chain = await ClientArchives.open(CLIENT_DIR, "deDE");
  try {
    const models = await ModelTables.load(async (path) => chain.read(path) ?? undefined);
    assert.deepEqual([31005, 31006].map((display) => +models.creature(display)!.effects.attached.toFixed(3)), [0.3, 0.3]);
    assert.equal(+models.creature(30362)!.effects.world.toFixed(3), 0.4, "Sindragosa's at her feet");
    assert.equal(models.creature(29413)!.effects.bareHands, true, "a bear shows nothing on its hands");
    assert.equal(models.creature(30721)!.effects.bareHands, false);
  } finally { chain.close(); }
  const moonfire = { least: 1, most: 100 };
  assert.deepEqual([0.3, 2.5, 400, 0].map((size) => drawnScale(size, moonfire)), [1, 2.5, 100, 0], "kept between its least and most");
});
