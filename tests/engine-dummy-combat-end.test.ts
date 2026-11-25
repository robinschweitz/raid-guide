// S2c1 Task 3: npc_training_dummy ends combat 5 s after an attacker's last direct hit (NS l.314–352); a DoT tick does not
// count (l.323–324). The fight's combat ends then (world.combatStart), and the DK's runes lose their grace (PU l.1571–1578).
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDamage, attacked } from "../src/engine/combat.ts";
import { swing } from "../src/engine/spells/melee.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { run } from "../src/engine/world.ts";
import "../src/engine/bosses/index.ts"; // the registry fills hooks.ts's damage hooks
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { dkLab } from "./dk-helpers.ts";

const systems = [...dummyModule.systems.ai];

// dkLab puts the dummy in combat with Valdris at 0 (his 5 s timer, JustEnteredCombat l.314–317).
test("a direct hit keeps the dummy in combat; 5 s without one ends it", () => {
  const { world, dk, dummy } = dkLab();
  run(world, 4000, systems);
  applyDamage(world, dk, dummy, 49909, 100);
  run(world, 4900, systems);
  assert.notEqual(world.combatStart, null);
  run(world, 200, systems);
  assert.equal(world.combatStart, null);
  assert.ok(eventsOf(world.events, "combat").some((e) => e.on === false));
  assert.deepEqual(dummy.threat.filter((x) => x !== undefined), []);
});

test("a DoT tick does not keep it in combat", () => {
  const { world, dk, dummy } = dkLab();
  run(world, 3000, systems);
  applyDamage(world, dk, dummy, 55078, 100, { tick: true });
  run(world, 2100, systems);
  assert.equal(world.combatStart, null);
});

test("an absorbed hit counts (DealDamage calls DamageTaken with its 0, U l.990–1002)", () => {
  const { world, dk, dummy } = dkLab();
  run(world, 3000, systems);
  applyDamage(world, dk, dummy, 49909, 0, { absorbed: 100 });
  run(world, 2100, systems);
  assert.notEqual(world.combatStart, null);
});

test("a fully blocked white swing does not count (DealMeleeDamage skips DealDamage without damage, absorb or resist, U l.2081–2084)", () => {
  const { world, dk, dummy } = dkLab();
  run(world, 3000, systems);
  applyDamage(world, dk, dummy, 6603, 0, { blocked: 200 });
  run(world, 2100, systems);
  assert.equal(world.combatStart, null);
});

test("a hit after the end engages it again (JustEnteredCombat, l.314–317)", () => {
  const { world, dk, dummy } = dkLab();
  run(world, 5100, systems);
  assert.equal(world.combatStart, null);
  applyDamage(world, dk, dummy, 49909, 100);
  assert.equal(world.combatStart, world.time);
  assert.equal(dummy.ai["engaged"], true);
  assert.equal(eventsOf(world.events, "combat").filter((e) => e.on).length, 1);
});

test("after the end, a swing at any outcome engages it again (AtTargetAttacked U l.2790, JustEnteredCombat l.314–317)", () => {
  const { world, dk, dummy } = dkLab();
  run(world, 5100, systems);
  assert.equal(world.combatStart, null);
  swing(world, dk, dummy, 0, world.time);
  assert.equal(world.combatStart, world.time);
});

test("a missed spell engages it out of combat (SetInCombatWith S l.2692–2697) but does not set an engaged attacker's timer again (only DamageTaken does, l.323–326)", () => {
  const { world, dk, dummy } = dkLab();
  run(world, 4000, systems);
  attacked(world, dk, dummy, true); // a miss while engaged: his timer from 0 stays
  run(world, 1100, systems);
  assert.equal(world.combatStart, null);
  attacked(world, dk, dummy, false); // no initial aggro (SPELL_ATTR1_NO_THREAT, SI l.1333–1336): out of combat, nothing
  assert.equal(world.combatStart, null);
  attacked(world, dk, dummy, true);
  assert.equal(world.combatStart, world.time);
  run(world, 4900, systems);
  assert.notEqual(world.combatStart, null);
  run(world, 200, systems);
  assert.equal(world.combatStart, null);
});
