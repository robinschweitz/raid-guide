import { test } from "node:test";
import assert from "node:assert/strict";
import { creatureName, fillNames, moduleWords, spellsNamed } from "../src/engine/names.ts";
import { BOSSES, bossOf } from "../src/engine/bosses/index.ts";

const names = { spell: (id: number) => `S${id}`, creature: (entry: number) => `C${entry}` };

test("placeholders take a spell's and a creature's name; a name not loaded is an error", () => {
  assert.equal(fillNames("{spell:69076} is on him; a {unit:36619} stands", names), "S69076 is on him; a C36619 stands");
  assert.equal(fillNames("plain", names), "plain");
  assert.throws(() => fillNames("{spell:1}", { ...names, spell: () => { throw new Error("spell 1 not loaded"); } }), /spell 1 not loaded/);
});

test("a creature's name comes from the module's texts, in the reader's language", () => {
  const module = bossOf("marrowgar");
  assert.equal(creatureName(module, 36612, "enGB"), "Lord Marrowgar");
  assert.equal(creatureName(module, 36612, "deDE"), "Lord Mark'gar");
  assert.throws(() => creatureName(module, 1, "deDE"), /boss module "marrowgar" has no name for creature 1/);
});

test("the spells a module's pages name: its casts, HUD spells, icons and every {spell:…} in its words", () => {
  const ids = spellsNamed(bossOf("marrowgar"));
  for (const id of [69076, 69057, 69140, 72705, 69065, 26662, 69062]) assert.ok(ids.includes(id), String(id));
});

test("every text of every boss module has both languages (decision 10: never half)", () => {
  for (const module of Object.values(BOSSES)) {
    const half = moduleWords(module).filter(({ words }) => !words.enGB.trim() || !words.deDE.trim()).map(({ path }) => path);
    assert.deepEqual(half, [], module.id);
    for (const yell of module.texts.yells) assert.ok(yell.enGB.trim() && yell.deDE.trim(), `${module.id} yell ${yell.creature}/${yell.group}/${yell.id}`);
  }
});
