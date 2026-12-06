// S7a2 Task 8: Dispel Magic 988 (2 magic auras: harmful from a friend, beneficial from an enemy) and Abolish Disease 552 (1 disease at once,
// then one every 3 s for 12 s through 10872).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { addAura } from "../src/engine/combat.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { unitRng } from "../src/engine/rng.ts";
import { casterState, spellRunner } from "../src/engine/spells/runner.ts";
import { canCast } from "../src/engine/spells/castable.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, heldOf, priestLab } from "./priest-helpers.ts";

const DISPEL_MAGIC = 988, ABOLISH = 552, ABOLISH_TICK = 10872, FROST_FEVER = 67767;
/** Judgement of Justice 20184: an exported harmful magic aura (Dispel 1; PREVENTS_FLEEING 92, USE_NORMAL_MOVEMENT_SPEED 191 at 6). */
const HARMFUL_MAGIC = 20184;

test("Abolish Disease on Teresa removes a module's Frost Fever at once (dispel.ts: whole, enemySpell)", () => {
  const l = priestLab(() => null, { enable: true });
  addAura(l.world, l.model, FROST_FEVER, 15000, l.dummy);
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: ABOLISH, target: l.model.id }])));
  run(l.world, 50, l.systems);
  assert.ok(!l.model.auras.some((a) => a.spell === FROST_FEVER));
  const held = heldOf(l.model, ABOLISH, l.priest);
  assert.ok(held, "the periodic aura stays its 12 s");
  assert.equal(held.until! - held.since!, 12000);
});

test("Abolish Disease's 10872 removes a disease that comes after: at the next 3 s tick", () => {
  const l = priestLab(() => null, { enable: true });
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: ABOLISH, target: l.model.id }])));
  run(l.world, 50, l.systems);
  addAura(l.world, l.model, FROST_FEVER, 15000, l.dummy);
  const from = l.world.events.length;
  run(l.world, 3100, l.systems);
  assert.ok(!l.model.auras.some((a) => a.spell === FROST_FEVER));
  assert.equal(eventsOf(l.world.events.slice(from), "spell").filter((e) => e.spell === ABOLISH_TICK).length, 1);
});

test("Dispel Magic at the dummy with no magic buff: refused, nothing to dispel; no GCD taken", () => {
  const l = priestLab(() => null, { enable: true });
  assert.equal(canCast(l.world, l.priest, { spell: DISPEL_MAGIC, target: l.dummy.id }, l.world.time), "dispel", "SPELL_FAILED_NOTHING_TO_DISPEL (S l.6289–6330)");
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: DISPEL_MAGIC, target: l.dummy.id }])));
  const from = l.world.events.length;
  run(l.world, 100, l.systems);
  assert.equal(eventsOf(l.world.events.slice(from), "spell").filter((e) => e.spell === DISPEL_MAGIC).length, 0);
  assert.ok(Object.values(casterState(l.priest)!.gcd).every((t) => t <= l.world.time), "no GCD");
});

test("Dispel Magic on Valdris removes a harmful magic runner aura from the dummy's side", () => {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  applyAura(l.world, l.dummy, l.tank, spellInfo(HARMFUL_MAGIC), l.world.time, unitRng(l.world, l.dummy));
  assert.ok(heldOf(l.tank, HARMFUL_MAGIC, l.dummy));
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: DISPEL_MAGIC, target: l.tank.id }])));
  const from = l.world.events.length;
  run(l.world, 100, l.systems);
  assert.equal(heldOf(l.tank, HARMFUL_MAGIC), undefined);
  assert.equal(eventsOf(l.world.events.slice(from), "dispel").filter((e) => e.aura === HARMFUL_MAGIC && e.unit === l.tank.id).length, 1);
});

test("Dispel Magic at a friend takes TARGET_UNIT_TARGET_ANY's friend (CheckExplicitTarget SI l.1884–1902); a friend without harmful magic: nothing to dispel", () => {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  assert.equal(canCast(l.world, l.priest, { spell: DISPEL_MAGIC, target: l.tank.id }, l.world.time), "dispel");
});
