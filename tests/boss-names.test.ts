// Every name a boss module's pages ask for is there in both languages, and every placeholder in our words is one names.ts fills.
import assert from "node:assert/strict";
import test from "node:test";
import { BOSSES } from "../src/engine/bosses/index.ts";
import { creatureName, fillNames, moduleWords } from "../src/engine/names.ts";

for (const module of Object.values(BOSSES)) test(`${module.id}: names of every creature drawn, and no placeholder left in its words`, () => {
  for (const locale of ["enGB", "deDE"] as const) {
    // Coldflame and its like are never drawn; a drawn one can be targeted and gets a frame.
    for (const def of Object.values(module.units)) if (def.display !== undefined) assert.ok(creatureName(module, def.entry, locale));
    const labels = Object.entries(module.conditionLabels ?? {}).flatMap(([kind, group]) => Object.entries(group as Record<string, { enGB: string; deDE: string }>).map(([id, words]) => ({ path: `${kind}.${id}`, words })));
    for (const { path, words } of [...moduleWords(module), ...labels]) {
      const text = fillNames(words[locale], { spell: (id) => `spell ${id}`, creature: (entry) => creatureName(module, entry, locale) });
      assert.doesNotMatch(text, /\{(spell|unit):/, `${path} (${locale}): ${text}`);
    }
  }
});
