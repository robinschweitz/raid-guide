// S8a1 Task 8: Serpent Sting (21 s with its glyph, 7 ticks of (242 + 0.04 RAP) × 1.05 × 1.3), the Glyph of Steady Shot (U l.8512–8517).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageDone } from "../src/engine/spells/damage.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";

const SERPENT = 49001, STEADY = 49052;
const f = Math.fround;

test("Serpent Sting: 21000 ms (Glyph of Serpent Sting), seven ticks; a tick's done damage is 634", () => {
  const l = hunterLab(castSequence([SERPENT]), { enable: true });
  const from = l.world.events.length;
  run(l.world, 23000, l.systems);
  const ticks = eventsOf(l.world.events.slice(from), "damage").filter((e) => e.spell === SERPENT);
  assert.equal(ticks.length, 7);
  assert.equal(damageDone(l.world, l.hunter, l.dummy, spellInfo(SERPENT), 0, 242, "dot", 1, { spell: SERPENT, applied: [] }), 634);
});

test("the Glyph of Steady Shot: + 10 % while the dummy holds his Serpent Sting", () => {
  const l = hunterLab(castSequence([SERPENT]), { enable: true });
  const ctx = () => ({ spell: STEADY, applied: [] });
  const without = damageDone(l.world, l.hunter, l.dummy, spellInfo(STEADY), 0, 1214, "direct", 1, ctx());
  assert.equal(without, 1859);
  run(l.world, 1000, l.systems);
  assert.ok(heldOf(l.dummy, SERPENT, l.hunter));
  const done = damageDone(l.world, l.hunter, l.dummy, spellInfo(STEADY), 0, 1214, "direct", 1, ctx());
  const mod = f(f(1.05) + f(f(f(1.05) * 10) / 100));
  assert.equal(done, Math.trunc(f(1771 * mod)));
});
