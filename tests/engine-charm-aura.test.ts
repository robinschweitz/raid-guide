// Charmed runners Task 1: 71289 as a runner aura (+200 % damage done, +500 % healing taken) and 73261 removed with it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { charmWorld, withCharms, holds, DOMINATE_MIND, SCALE_AURA } from "./charm-helpers.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { heal, healTakenModifier } from "../src/engine/combat.ts";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { healingTaken } from "../src/engine/spells/heal.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { run } from "../src/engine/world.ts";

test("71289's record: AOE_CHARM, +200 % damage done (all schools), +500 % healing taken", () => {
  const e = recordOf(DOMINATE_MIND)!.effects.map((x) => [x.i, x.aura, x.points, x.misc]);
  assert.deepEqual(e, [[0, 177, e[0]![2], e[0]![3]], [1, 79, 200, 127], [2, 118, 500, e[2]![3]]]);
});

test("a heal at a charmed runner is six times the heal (MOD_HEALING_PCT +500, U l.9483–9499)", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const khaonan = unit("Khaonan");
  assert.ok(casterState(khaonan), "a runner unit");
  applyDominateMind(world, boss, khaonan);
  khaonan.hp = 1000;
  const before = khaonan.hp;
  heal(world, boss, khaonan, 0, 1000);
  assert.equal(khaonan.hp - before, 6000);
}));

test("a runner's heal at a charmed runner: healingTaken × 6 (MOD_HEALING_PCT +500, Unit::SpellHealingBonusTaken U l.9487–9499)", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const mage = unit("Almaamanar"), priest = unit("Stalorent");
  const flashHeal = spellInfo(48071);
  const plain = healingTaken(priest, mage, flashHeal, 1000);
  applyDominateMind(world, boss, mage);
  // The largest positive MOD_HEALING_PCT only (GetMaxPositiveAuraModifier, l.9493–9499): +500 over whatever the mage held.
  assert.equal(healingTaken(priest, mage, flashHeal, 1000), 6000, `uncharmed ${plain}`);
}));

test("a model unit under the charm takes six times the heal (combat.ts healTakenModifier)", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const model = unit("Yegos");
  assert.equal(casterState(model), undefined, "a model unit");
  applyDominateMind(world, boss, model);
  assert.equal(healTakenModifier(model), 6);
}));

test("the scale aura comes with the charm and goes with it (spell_linked_spell −71289 → −73261)", () => withCharms(() => {
  const { world, systems, unit, boss } = charmWorld();
  const durgur = unit("Durgur");
  applyDominateMind(world, boss, durgur);
  assert.ok(holds(durgur, DOMINATE_MIND) && holds(durgur, SCALE_AURA));
  run(world, 12_100, systems);
  assert.ok(!holds(durgur, DOMINATE_MIND) && !holds(durgur, SCALE_AURA));
}));
