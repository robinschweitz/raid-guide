// S7c1 Task 3: the condition `cooldownRunning` (decision (a), accepted by Fable): a cooldown held as the server holds it (state.ts
// cooldowns), a kit spell's or a talent's own: Rapture's 12 s on its rank 47537 (SA l.1779–1790, specificMods.ts rapture) [Fable, 6 Dec
// 2026, Q2]. The disc rotation's pw-shield-tank reads it on "rapture".
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { casterView, type CasterView } from "../src/engine/spells/view.ts";
import { evaluate, loadRotation, RotationError } from "../src/engine/rotation.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, heldOf, priestLab } from "./priest-helpers.ts";

const PWS = 48066, RAPTURE = 47537;
const tables = { kits: { "priest:healer": [PWS] }, names: { "priest:healer": { powerWordShield: PWS, rapture: RAPTURE } } };
const source = { site: "s", title: "t", url: "u", read: "2026-12-07" };
const withCond = (c: unknown) => ({ spec: "priest:healer", source, entries: [{ id: "a", cast: "powerWordShield", target: "mainTank", when: [c] }] });

test("loadRotation: { cooldownRunning: <any rotation name>, is: boolean }; an unknown name is a spell problem; `is` must be boolean", () => {
  const r = loadRotation(withCond({ cooldownRunning: "rapture", is: true }), tables);
  assert.deepEqual(r.entries[0]!.when, [{ kind: "cooldownRunning", spell: RAPTURE, arg: true }]);
  assert.deepEqual(loadRotation(withCond({ cooldownRunning: "powerWordShield", is: false }), tables).entries[0]!.when, [{ kind: "cooldownRunning", spell: PWS, arg: false }]);
  assert.throws(() => loadRotation(withCond({ cooldownRunning: "penance", is: true }), tables), (e: unknown) => e instanceof RotationError && e.problem.code === "spell");
  assert.throws(() => loadRotation(withCond({ cooldownRunning: "rapture", is: 1 }), tables), (e: unknown) => e instanceof RotationError && e.problem.code === "boolean");
  assert.throws(() => loadRotation(withCond({ cooldownRunning: "rapture" }), tables), /cooldownRunning with is/);
});

test("evaluate: holds while view.cooldowns[spell] > 0 for is:true, at 0 or absent for is:false; the value is the boolean seen", () => {
  const view = (cooldowns: Record<number, number>) => ({ cooldowns }) as unknown as CasterView;
  const on = { kind: "cooldownRunning" as const, spell: RAPTURE, arg: true };
  const off = { ...on, arg: false };
  assert.deepEqual(evaluate(view({ [RAPTURE]: 5000 }), on), { holds: true, value: true });
  assert.deepEqual(evaluate(view({}), on), { holds: false, value: false });
  assert.deepEqual(evaluate(view({ [RAPTURE]: 0 }), on), { holds: false, value: false });
  assert.deepEqual(evaluate(view({}), off), { holds: true, value: false });
  assert.deepEqual(evaluate(view({ [RAPTURE]: 1 }), off), { holds: false, value: true });
});

test("in the S7 lab a PW:S broken by a hit starts 47537's 12 s; the condition on 'rapture' holds until the 12 s end, then not", () => {
  const l = priestLab(() => null, { enable: true, keep: [RAPTURE] });
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: PWS, target: l.tank.id }])));
  run(l.world, 1600, l.systems);
  assert.ok(heldOf(l.tank, PWS, l.priest), "her PW:S on Valdris");
  const cond = { kind: "cooldownRunning" as const, spell: RAPTURE, arg: true };
  const before = casterView(l.world, l.priest, l.tank.id, l.world.time, []);
  assert.deepEqual(evaluate(before, cond), { holds: false, value: false }, "no cooldown before the break");
  const broke = l.world.time;
  dealDamage(l.world, l.dummy, l.tank, 0, 100_000);
  assert.equal(heldOf(l.tank, PWS), undefined, "the shield broke");
  const at1 = casterView(l.world, l.priest, l.tank.id, broke + 1000, []);
  assert.deepEqual(evaluate(at1, cond), { holds: true, value: true });
  const at12 = casterView(l.world, l.priest, l.tank.id, broke + 12_100, []);
  assert.deepEqual(evaluate(at12, cond), { holds: false, value: false });
});
