// tests/engine-hun-misdirection.test.ts
// S8a2 Task 11: Misdirection 34477 (EffectRedirectThreat SE l.6232–6243; spell_hun_misdirection and _proc HUN l.884–937; ThreatManager::AddThreat
// TM l.439–463, the registry l.843–870, UpdateRedirectInfo l.947–963). spell_proc 34477 gives it one charge: the first hit after the cast
// starts 35079 (4 s), whose end unregisters the redirect.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { addThreat, kill } from "../src/engine/combat.ts";
import { castSequence } from "./dk-helpers.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";
import type { Decider } from "../src/engine/spells/runner.ts";
import type { Unit } from "../src/engine/types.ts";

const MISDIRECTION = 34477, MD_PROC = 35079, ARCANE = 49045;

/** Misdirection at the wolf (read when the hunter decides), then `rest` at his target. */
function mdThen(pet: () => Unit, rest: readonly number[] = []): Decider {
  const after = castSequence(rest);
  let cast = false;
  return (w, u, at) => {
    if (cast) return after(w, u, at);
    cast = true;
    return { spell: MISDIRECTION, target: pet().id };
  };
}

test("Misdirection at the wolf: Ocnan's threat (after his modifiers) goes to the wolf's row, his own gets nothing", () => {
  const l = hunterLab(mdThen(() => l.pet!), { pet: true, enable: true, autocast: false });
  run(l.world, 50, l.systems);
  assert.deepEqual(l.hunter.redirects, [{ spell: MISDIRECTION, target: l.pet!.id, pct: 100 }]);
  assert.ok(heldOf(l.hunter, MISDIRECTION, l.hunter), "the DUMMY aura on Ocnan, 30 s");
  const before = l.dummy.threat[l.hunter.id] ?? 0, pet = l.dummy.threat[l.pet!.id] ?? 0;
  addThreat(l.dummy, l.hunter, 1000, { world: l.world });
  assert.equal(l.dummy.threat[l.hunter.id] ?? 0, before);
  assert.equal(l.dummy.threat[l.pet!.id], pet + 1000);
  // A taunt's MatchUnitThreatToHighestThreat ignores redirects (TM l.531); without the world a redirect is an error.
  assert.throws(() => addThreat(l.dummy, l.hunter, 1), /without the world/);
});

test("the first hit spends the charge and starts 35079 (4 s); its end unregisters the redirect", () => {
  const l = hunterLab(mdThen(() => l.pet!, [ARCANE]), { pet: true, enable: true, autocast: false });
  let proc: number | undefined;
  for (let t = 0; t < 5000 && proc === undefined; t += 50) {
    run(l.world, 50, l.systems);
    const p = heldOf(l.hunter, MD_PROC, l.hunter);
    if (p) proc = p.since;
  }
  assert.ok(proc !== undefined, "35079 started");
  // Charges 1: the aura went with the proc (removed by default, 35079 held: the redirect stays).
  assert.equal(heldOf(l.hunter, MISDIRECTION, l.hunter), undefined);
  assert.equal(l.hunter.redirects?.length, 1);
  // The shot's threat went to the wolf.
  assert.ok((l.dummy.threat[l.pet!.id] ?? 0) > 0);
  run(l.world, proc! + 4000 - l.world.time - 50, l.systems);
  assert.equal(l.hunter.redirects?.length, 1, "still there 50 ms before 35079's end");
  run(l.world, 100, l.systems);
  assert.equal(l.hunter.redirects, undefined);
  const before = l.dummy.threat[l.hunter.id] ?? 0;
  addThreat(l.dummy, l.hunter, 1000, { world: l.world });
  assert.equal(l.dummy.threat[l.hunter.id], before + 1000);
});

test("a dead redirect target takes nothing, and the share is lost (SetInCombatWith fails, TM l.459–467)", () => {
  const l = hunterLab(mdThen(() => l.pet!), { pet: true, enable: true, autocast: false });
  run(l.world, 50, l.systems);
  kill(l.world, l.pet!);
  const before = l.dummy.threat[l.hunter.id] ?? 0;
  addThreat(l.dummy, l.hunter, 1000, { world: l.world });
  assert.equal(l.dummy.threat[l.hunter.id] ?? 0, before);
  assert.equal(l.dummy.threat[l.pet!.id], undefined);
});

test("the aura's expiry at 30 s without a hit unregisters at once (AURA_REMOVE_BY_EXPIRE, HUN l.896–897)", () => {
  const l = hunterLab(mdThen(() => l.pet!), { pet: true, enable: true, autocast: false });
  run(l.world, 30050, l.systems);
  assert.equal(heldOf(l.hunter, MISDIRECTION, l.hunter), undefined);
  assert.equal(l.hunter.redirects, undefined);
});

test("the engage ignores redirects (Unit::EngageWithTarget, U l.7334–7341): the pull's threat stays Ocnan's, the shot's goes to the wolf", () => {
  const l = hunterLab(mdThen(() => l.pet!, [ARCANE]), { pet: true, enable: true, autocast: false });
  l.dummy.ai["engaged"] = false;
  for (let t = 0; t < 5000 && !heldOf(l.hunter, MD_PROC, l.hunter); t += 50) run(l.world, 50, l.systems);
  assert.ok(heldOf(l.hunter, MD_PROC, l.hunter), "35079 started");
  assert.equal(l.dummy.ai["engaged"], true);
  assert.ok((l.dummy.threat[l.hunter.id] ?? 0) > 0 && (l.dummy.threat[l.hunter.id] ?? 0) < 10, `the engage's 1 (with Ocnan's modifiers): ${l.dummy.threat[l.hunter.id]}`);
  assert.ok((l.dummy.threat[l.pet!.id] ?? 0) > 0, `the wolf: ${l.dummy.threat[l.pet!.id]}`);
});
