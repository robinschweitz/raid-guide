// S2c2 Task 3: AzerothCore's spell queue (SH l.385–445, PU l.2361–2458; SpellQueue.Window 400, WC l.2282–2294) for a client's
// requests, tested by direct calls (no added latency: Fable, 23 Nov 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { canExecuteNow, canRequest, serverCancelCast, serverCastRequest, SPELL_QUEUE_WINDOW } from "../src/engine/spells/spellQueue.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { dkLab } from "./dk-helpers.ts";

const ICY_TOUCH = 49909, PLAGUE_STRIKE = 49921, HEART_STRIKE = 55262, BLOOD_BOIL = 49941, DARK_COMMAND = 56222;

const KIT = new Set([ICY_TOUCH, PLAGUE_STRIKE, HEART_STRIKE, BLOOD_BOIL, DARK_COMMAND]);
const launches = (dk: Parameters<typeof casterState>[0]) => casterState(dk)!.log.filter((l) => KIT.has(l.spell)).map((l) => [l.spell, l.launched]);
const kitCasts = (world: { events: Parameters<typeof eventsOf>[0] }, unit: number) => eventsOf(world.events, "spell").filter((e) => e.unit === unit && KIT.has(e.spell)).map((e) => e.spell);
const failed = (world: { events: Parameters<typeof eventsOf>[0] }) => eventsOf(world.events, "castFailed").map((e) => [e.spell, e.reason, e.t] as const);

test("the window is the reference server's 400 ms", () => assert.equal(SPELL_QUEUE_WINDOW, 400));

test("a request within 400 ms of the GCD's end is queued and cast at the GCD's end (CanRequestSpellCast PU l.2401, ProcessSpellQueue PU l.2431)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  serverCastRequest(world, dk, { spell: ICY_TOUCH, target: dummy.id }, 0);
  run(world, 1200, systems);
  serverCastRequest(world, dk, { spell: PLAGUE_STRIKE, target: dummy.id }, 1200);
  run(world, 50, systems);
  assert.equal(casterState(dk)!.spellQueue.length, 1, "queued");
  const gcdEnd = casterState(dk)!.gcd[133]!;
  assert.ok(gcdEnd > 1200 && gcdEnd - 1200 <= 400, `Icy Touch's hasted GCD ends at ${gcdEnd}`);
  run(world, 350, systems);
  assert.deepEqual(kitCasts(world, dk.id), [ICY_TOUCH, PLAGUE_STRIKE]);
  assert.deepEqual(launches(dk), [[ICY_TOUCH, 0], [PLAGUE_STRIKE, gcdEnd]]);
  assert.deepEqual(failed(world), []);
});

test("a request more than 400 ms before the GCD's end is not queued: it goes on, and CheckCast refuses it (castFailed gcd, S l.5924)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  serverCastRequest(world, dk, { spell: ICY_TOUCH, target: dummy.id }, 0);
  run(world, 1000, systems);
  serverCastRequest(world, dk, { spell: PLAGUE_STRIKE, target: dummy.id }, 1000);
  run(world, 1000, systems);
  assert.equal(casterState(dk)!.spellQueue.length, 0);
  assert.deepEqual(failed(world), [[PLAGUE_STRIKE, "gcd", 1050]]);
  assert.ok(!eventsOf(world.events, "spell").some((e) => e.spell === PLAGUE_STRIKE));
});

test("a second request of the same Category while one is queued: not queued, refused (GetCastRequest PU l.2384–2390, l.2398)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  assert.equal(spellInfo(PLAGUE_STRIKE).cast.category, spellInfo(BLOOD_BOIL).cast.category, "both Category 0");
  serverCastRequest(world, dk, { spell: ICY_TOUCH, target: dummy.id }, 0);
  run(world, 1200, systems);
  serverCastRequest(world, dk, { spell: PLAGUE_STRIKE, target: dummy.id }, 1200);
  serverCastRequest(world, dk, { spell: BLOOD_BOIL, target: dummy.id }, 1250);
  run(world, 400, systems);
  assert.deepEqual(failed(world), [[BLOOD_BOIL, "gcd", 1250]]);
  assert.ok(eventsOf(world.events, "spell").some((e) => e.spell === PLAGUE_STRIKE));
});

test("two requests of different categories queue together; the second executes at the next GCD's end", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  serverCastRequest(world, dk, { spell: ICY_TOUCH, target: dummy.id }, 0);
  run(world, 1200, systems);
  serverCastRequest(world, dk, { spell: PLAGUE_STRIKE, target: dummy.id }, 1200);
  serverCastRequest(world, dk, { spell: HEART_STRIKE, target: dummy.id }, 1250);
  const gcdEnd = casterState(dk)!.gcd[133]!;
  run(world, 1900, systems);
  // Plague Strike is DmgClass MELEE: its GCD is 1500 unhasted (TriggerGlobalCooldown S l.9294–9295).
  assert.deepEqual(launches(dk).slice(1), [[PLAGUE_STRIKE, gcdEnd], [HEART_STRIKE, gcdEnd + 1500]]);
  assert.deepEqual(failed(world), []);
});

test("cancel clears the queue (SH l.569)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  serverCastRequest(world, dk, { spell: ICY_TOUCH, target: dummy.id }, 0);
  run(world, 1200, systems);
  serverCastRequest(world, dk, { spell: PLAGUE_STRIKE, target: dummy.id }, 1200);
  serverCancelCast(world, dk, PLAGUE_STRIKE, 1300);
  run(world, 800, systems);
  assert.equal(casterState(dk)!.spellQueue.length, 0);
  assert.ok(!eventsOf(world.events, "spell").some((e) => e.spell === PLAGUE_STRIKE));
});

test("a cooldown 300 ms from its end can execute (PU l.2371), so the request goes on and CheckCast refuses it (castFailed cooldown)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  const state = casterState(dk)!;
  state.cooldowns[DARK_COMMAND] = 2000;
  assert.equal(canExecuteNow(state, spellInfo(DARK_COMMAND), 1600), true, "400 ms left: not more than the window");
  run(world, 1700, systems);
  serverCastRequest(world, dk, { spell: DARK_COMMAND, target: dummy.id }, 1700);
  run(world, 50, systems);
  assert.deepEqual(failed(world), [[DARK_COMMAND, "cooldown", 1750]]);
});

test("a cooldown more than the window away blocks both CanExecute and CanRequest (PU l.2371, l.2404): never queued, refused at once", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  const state = casterState(dk)!;
  state.cooldowns[DARK_COMMAND] = 2000;
  assert.equal(canExecuteNow(state, spellInfo(DARK_COMMAND), 1599), false);
  assert.equal(canRequest(state, spellInfo(DARK_COMMAND), 1599), false);
  run(world, 1500, systems);
  serverCastRequest(world, dk, { spell: DARK_COMMAND, target: dummy.id }, 1500);
  run(world, 50, systems);
  assert.equal(state.spellQueue.length, 0);
  assert.deepEqual(failed(world), [[DARK_COMMAND, "cooldown", 1550]]);
});

test("a bot's request (requestCast) never queues and emits no castFailed", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  requestCast(dk, { spell: ICY_TOUCH, target: dummy.id }, 0);
  run(world, 1200, systems);
  requestCast(dk, { spell: PLAGUE_STRIKE, target: dummy.id }, 1200);
  run(world, 800, systems);
  assert.equal(casterState(dk)!.spellQueue.length, 0);
  assert.deepEqual(failed(world), []);
  assert.ok(!eventsOf(world.events, "spell").some((e) => e.spell === PLAGUE_STRIKE));
});

test("a death clears the queue (Player.cpp l.1092–1093)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  serverCastRequest(world, dk, { spell: ICY_TOUCH, target: dummy.id }, 0);
  run(world, 1200, systems);
  serverCastRequest(world, dk, { spell: PLAGUE_STRIKE, target: dummy.id }, 1200);
  run(world, 50, systems);
  assert.equal(casterState(dk)!.spellQueue.length, 1);
  dk.alive = false;
  run(world, 50, systems);
  assert.equal(casterState(dk)!.spellQueue.length, 0);
});
