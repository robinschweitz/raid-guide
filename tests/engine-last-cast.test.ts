// S6c1 Task 1: lastCast, the 969's condition (spec "The rotation for S6c1", Fable's answer 1): the caster remembers the spell of its last
// cast that triggered the global cooldown (runner.ts startCast and queueNextMelee, where TriggerGlobalCooldown runs: S l.3821,
// l.9264–9305); it lapses one GCD length after that GCD's end (an empty GCD); the view carries it; rotation.ts evaluates it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { palLab } from "./paladin-helpers.ts";
import { run } from "../src/engine/world.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { casterView } from "../src/engine/spells/view.ts";
import { evaluate, loadRotation, RotationError, type Check } from "../src/engine/rotation.ts";
import { KITS } from "../src/engine/character/specs.ts";

const SOR = 61411, HOTR = 53595, HAND_OF_RECKONING = 62124;

test("the GCD's cast is remembered on the caster with its lapse, one GCD length after the GCD's end", () => {
  const { world, pal, dummy, systems } = palLab(() => null, { enable: true });
  assert.equal(casterState(pal)!.lastGcd, null);
  run(world, 1000, systems);
  requestCast(pal, { spell: SOR, target: dummy.id }, 1000);
  run(world, 100, systems);
  // Shield of Righteousness is a melee spell: its 1500 ms GCD is never hasted (TriggerGlobalCooldown S l.9276–9283).
  assert.deepEqual(casterState(pal)!.lastGcd, { spell: SOR, lapses: 1000 + 3000 });
});

test("a spell off the GCD (Hand of Reckoning, StartRecoveryCategory 0) does not change it", () => {
  const { world, pal, dummy, systems } = palLab(() => null, { enable: true });
  run(world, 1000, systems);
  requestCast(pal, { spell: SOR, target: dummy.id }, 1000);
  run(world, 100, systems);
  requestCast(pal, { spell: HAND_OF_RECKONING, target: dummy.id }, world.time);
  run(world, 100, systems);
  assert.equal(casterState(pal)!.lastGcd!.spell, SOR);
});

test("the view: the spell until the lapse, then none; evaluate reads is / is not", () => {
  const { world, pal, dummy, systems } = palLab(() => null, { enable: true });
  run(world, 1000, systems);
  requestCast(pal, { spell: SOR, target: dummy.id }, 1000);
  run(world, 100, systems);
  const was: Check = { kind: "lastCast", spell: SOR, arg: true }, wasNot: Check = { kind: "lastCast", spell: SOR, arg: false };
  const notHammer: Check = { kind: "lastCast", spell: HOTR, arg: false };
  const at2 = casterView(world, pal, dummy.id, 2000, []);
  assert.deepEqual(at2.lastGcd, { spell: SOR, remains: 2000 });
  assert.deepEqual(evaluate(at2, was), { holds: true, value: true });
  assert.deepEqual(evaluate(at2, wasNot), { holds: false, value: true });
  assert.deepEqual(evaluate(at2, notHammer), { holds: true, value: false });
  // At the lapse (the GCD ended at 2500, a whole GCD more passed with no GCD cast): no last cast.
  const at4 = casterView(world, pal, dummy.id, 4000, []);
  assert.equal(at4.lastGcd, null);
  assert.deepEqual(evaluate(at4, wasNot), { holds: true, value: false });
});

test("plain data: structuredClone keeps it (serialisable on the caster)", () => {
  const { world, pal, dummy, systems } = palLab(() => null, { enable: true });
  requestCast(pal, { spell: HOTR, target: dummy.id }, 0);
  run(world, 100, systems);
  assert.deepEqual(structuredClone(casterState(pal)!.lastGcd), casterState(pal)!.lastGcd);
});

test("loadRotation: lastCast names a kit spell and needs a boolean `is`", () => {
  const tables = { kits: KITS, names: { "paladin:tank": { shieldOfRighteousness: SOR, hammerOfTheRighteous: HOTR, righteousFury: 25780 } } };
  const rot = (when: unknown[]) => ({ spec: "paladin:tank", source: { site: "s", title: "t", url: "u", read: "r" }, entries: [{ id: "sor", cast: "shieldOfRighteousness", when }] });
  const r = loadRotation(rot([{ lastCast: "hammerOfTheRighteous", is: false }]), tables);
  assert.deepEqual(r.entries[0]!.when, [{ kind: "lastCast", spell: HOTR, arg: false }]);
  assert.throws(() => loadRotation(rot([{ lastCast: "righteousFury", is: false }]), tables), (e: unknown) => e instanceof RotationError && e.problem.code === "kit");
  assert.throws(() => loadRotation(rot([{ lastCast: "hammerOfTheRighteous", is: 1 }]), tables), (e: unknown) => e instanceof RotationError && e.problem.code === "boolean");
});
