import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState, enableCaster, requestCast } from "../src/engine/spells/runner.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const MIND_FREEZE = 47528, FROSTBOLT = 71420, HEART_STRIKE = 55262;

test("a request runs in the runner's loop at its ms and keeps the decider's own wait (an off-GCD cast wakes nothing)", () => {
  const { world, dk, systems } = dkLab(castSequence([HEART_STRIKE]), { enable: true });
  dk.power = 300;
  step(world, systems);
  const ready = casterState(dk)!.readyAt;
  assert.ok(ready >= 1500, "Heart Strike's GCD holds the decider");
  requestCast(dk, { spell: MIND_FREEZE, target: dk.target! }, world.time);
  step(world, systems);
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.spell === MIND_FREEZE).length, 1);
  assert.equal(casterState(dk)!.readyAt, ready);
  assert.equal(casterState(dk)!.requests.length, 0);
});

test("a refused request is dropped without a trace (a client gets SMSG_CAST_FAILED, the log nothing)", () => {
  const { world, dk, systems } = dkLab(() => null, { enable: true });
  // Mind Freeze costs nothing with Endless Winter 2/2: its cooldown refuses it here.
  casterState(dk)!.cooldowns[MIND_FREEZE] = 10_000;
  const before = world.events.length;
  requestCast(dk, { spell: MIND_FREEZE, target: dk.target! }, world.time);
  step(world, systems);
  assert.equal(casterState(dk)!.requests.length, 0);
  assert.equal(world.events.slice(before).filter((e) => e.e === "spell").length, 0);
});

test("a unit that is not a caster cannot be asked to cast", () => {
  const { dk } = dkLab();
  assert.throws(() => requestCast(dk, { spell: MIND_FREEZE, target: 1 }, 0), /enableCaster/);
});

test("Deathwhisper's interrupt rule: a slot's Death Knight on the runner casts Mind Freeze through it; the table path stays for the others", () => {
  const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  for (let seed = 1; seed <= 20; seed++) {
    const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book, seed, start: "phase-two", difficulty: "10n" });
    const her = world.units.find((u) => u.kind === "boss")!;
    for (let i = 0; i < 200 && !her.ai.engaged; i++) step(world, systems);
    const slots = book.mechanics?.find((m) => m.kind === "interrupt-frostbolt")?.slots ?? [];
    const dk = world.units.find((u) => u.cls === "deathknight" && u.role === "tank" && slots.includes(world.run!.slotOf[u.id] ?? ""));
    if (!dk) assert.fail(`the rule's slots ${slots.join(", ")} hold no Death Knight tank`);
    enableCaster(dk, world.time);
    // Only the Death Knight may interrupt: the table's bots wait.
    for (const u of world.units) if (u !== dk) u.ai.interruptReady = Infinity;
    for (let i = 0; i < 600 && !eventsOf(world.events, "interrupt").some((e) => e.spell === FROSTBOLT); i++) step(world, systems);
    const kick = eventsOf(world.events, "spell").find((e) => e.spell === MIND_FREEZE && e.unit === dk.id);
    assert.ok(kick, "the Death Knight casts Mind Freeze through the runner");
    // Through the runner: its cooldown is the runner's, and the table's readiness is untouched.
    assert.ok((casterState(dk)!.cooldowns[MIND_FREEZE] ?? 0) > 0);
    assert.equal(dk.ai.interruptReady, undefined);
    if (eventsOf(world.events, "miss").some((e) => e.spell === MIND_FREEZE)) continue;
    const cut = eventsOf(world.events, "interrupt").find((e) => e.spell === FROSTBOLT)!;
    assert.equal(cut.by, dk.id);
    // Her frost school is locked for Mind Freeze's 4 s from the interrupt.
    assert.ok(her.prohibited && her.prohibited[4]! === cut.t + 4000);
    return;
  }
  assert.fail("20 seeds without a hit");
});
