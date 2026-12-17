// Combo trainer T2 (docs/superpowers/plans/2026-12-07-combo-trainer-t2.md): the advice at a client's cast (advice.ts clientCastAdvice),
// a healer's `fit` (casters.ts entryFits), the runner's `clientCast` event, and that none of it changes the run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario, systemsFor } from "../src/engine/scenario.ts";
import { inWorld, run, step } from "../src/engine/world.ts";
import { clientPress, clientTargetUnit } from "../src/engine/clientInput.ts";
import { entryFits } from "../src/engine/casters.ts";
import { adviceFor, advisorOf, clientCastAdvice } from "../src/engine/advice.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { serverCastRequest } from "../src/engine/spells/spellQueue.ts";
import { coach } from "../src/engine/coach.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { barOf } from "../src/training/actionBar.ts";
import type { World } from "../src/engine/types.ts";
import { specKeyOf } from "../src/engine/character/specs.ts";

const marrowgar = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
const dummyBook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
const ICY_TOUCH = 49909, PLAGUE_STRIKE = 49921, REJUVENATION = 48441, NOURISH = 50464;

/** The human on the dummy as Valdris (mt), the dummy selected (main.ts `me.target = 0`), past the 10 s countdown. */
function dkOnTheDummy() {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, start: "pull", difficulty: "10n", playbook: dummyBook, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  const dummy = world.units.find((u) => u.kind === "boss")!;
  me.target = dummy.id;
  run(world, 10000, systems);
  return { world, systems, me, dummy };
}

/** The human on Marrowgar 10N as Khaonan (healers, druid). */
function druidOnMarrowgar() {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "healers", controlledClass: "druid" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  return { world, systems, me };
}

test("clientCastAdvice: the advice's now at that ms; no fit for a tank", () => {
  const { world, me, dummy } = dkOnTheDummy();
  const advice = adviceFor(world, me, world.time);
  assert.equal(advice.now?.entry, "icy-touch");
  assert.deepEqual(clientCastAdvice(world, me, { spell: ICY_TOUCH, target: dummy.id }, world.time), { advised: { entry: "icy-touch", spell: ICY_TOUCH, target: dummy.id } });
  assert.deepEqual(clientCastAdvice(world, me, { spell: PLAGUE_STRIKE, target: dummy.id }, world.time), { advised: { entry: "icy-touch", spell: ICY_TOUCH, target: dummy.id } }, "the advice does not depend on what he casts");
});

test("clientCastAdvice: a hold is the advice; a unit without an advisor has none", () => {
  const ot = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "ot" });
  const paladin = inWorld(ot.world).find((u) => u.ai.controlled)!;
  paladin.target = ot.world.units.find((u) => u.kind === "boss")!.id;
  assert.deepEqual(clientCastAdvice(ot.world, paladin, { spell: 48952, target: paladin.target }, ot.world.time), { advised: { entry: null, hold: "pull" } });
  const bot = inWorld(ot.world).find((u) => u.name === "Valdris")!;
  assert.equal(clientCastAdvice(ot.world, bot, { spell: ICY_TOUCH, target: paladin.target }, ot.world.time), null);
});

test("entryFits: an entry's conditions over another target's view (the druid's Rejuvenation on the main tank)", () => {
  const { world, systems, me } = druidOnMarrowgar();
  run(world, 10000, systems);
  const rotation = advisorOf(me)!.rotation;
  const valdris = inWorld(world).find((u) => u.name === "Valdris")!;
  const durgur = inWorld(world).find((u) => u.name === "Durgur")!;
  assert.equal(entryFits(world, me, rotation, "rejuvenation-main-tank", valdris.id, world.time), true, "no Rejuvenation of his on Valdris");
  clientTargetUnit(world, me, valdris.id, world.time);
  assert.equal(clientPress(world, me, { spell: REJUVENATION }, world.time).sent, true);
  run(world, 100, systems);
  assert.equal(entryFits(world, me, rotation, "rejuvenation-main-tank", valdris.id, world.time), false, "his Rejuvenation is on Valdris now");
  assert.equal(entryFits(world, me, rotation, "rejuvenation-main-tank", durgur.id, world.time), true, "Durgur has none of his");
  assert.throws(() => entryFits(world, me, rotation, "no-such-entry", durgur.id, world.time), /no entry "no-such-entry"/);
});

test("clientCastAdvice for a healer: fit for the advised spell, never for another", () => {
  const { world, systems, me } = druidOnMarrowgar();
  run(world, 10000, systems);
  let advice = adviceFor(world, me, world.time);
  while (!advice.now?.intent && world.time < 40000) { run(world, 50, systems); advice = adviceFor(world, me, world.time); }
  const d = advice.now!;
  assert.ok(d.intent && d.entry, "a heal is advised in the fight");
  const same = clientCastAdvice(world, me, d.intent, world.time)!;
  assert.deepEqual(same.advised, { entry: d.entry, spell: d.intent.spell, target: d.intent.target });
  assert.equal(same.fit, true, "the advised spell at the advised target");
  const other = { spell: d.intent.spell === REJUVENATION ? NOURISH : REJUVENATION, target: d.intent.target };
  assert.equal(clientCastAdvice(world, me, other, world.time)!.fit, false);
});

test("clientCast: a direct request carries the advice at its ms, before it began", () => {
  const { world, systems, me, dummy } = dkOnTheDummy();
  const expected = adviceFor(world, me, world.time).now!;
  const pressAt = world.time;
  assert.equal(clientPress(world, me, { spell: ICY_TOUCH, target: dummy.id }, pressAt).sent, true);
  run(world, 50, systems);
  const [cast, ...more] = eventsOf(world.events, "clientCast");
  assert.equal(more.length, 0);
  assert.deepEqual({ ...cast!, t: 0 }, { t: 0, e: "clientCast", unit: me.id, at: pressAt, spell: ICY_TOUCH, target: dummy.id, advised: { entry: expected.entry, spell: expected.intent!.spell, target: expected.intent!.target } });
});

test("clientCast: a queued request carries the advice at the ms it leaves the queue (the GCD's end)", () => {
  const { world, systems, me, dummy } = dkOnTheDummy();
  assert.equal(clientPress(world, me, { spell: ICY_TOUCH, target: dummy.id }, world.time).sent, true);
  run(world, 50, systems);
  const gcdEnd = casterState(me)!.gcd[spellInfo(PLAGUE_STRIKE).cast.gcdCategory]!;
  while (gcdEnd - world.time > 400) run(world, 50, systems);
  // The server's handler directly (spellQueue.ts): the client refuses a press during its own GCD, so only this path queues.
  serverCastRequest(world, me, { spell: PLAGUE_STRIKE, target: dummy.id }, world.time);
  run(world, 500, systems);
  const casts = eventsOf(world.events, "clientCast");
  assert.equal(casts.length, 2);
  assert.equal(casts[1]!.spell, PLAGUE_STRIKE);
  assert.equal(casts[1]!.at, gcdEnd, "the queue's front executes at the GCD's exact end");
  assert.deepEqual(casts[1]!.advised, { entry: "plague-strike", spell: PLAGUE_STRIKE, target: dummy.id });
});

test("clientCast: never for a bot's cast; a healer's carries fit", () => {
  const bots = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar });
  run(bots.world, 20000, bots.systems);
  assert.equal(eventsOf(bots.world.events, "clientCast").length, 0, "a bots-only run has none");
  const { world, systems, me } = druidOnMarrowgar();
  // At the countdown's end: the human stands at his start, and by 14 s Valdris has run out of Rejuvenation's range (55 yd).
  run(world, 10000, systems);
  const valdris = inWorld(world).find((u) => u.name === "Valdris")!;
  clientTargetUnit(world, me, valdris.id, world.time);
  assert.equal(clientPress(world, me, { spell: REJUVENATION }, world.time).sent, true);
  run(world, 5000, systems);
  const casts = eventsOf(world.events, "clientCast");
  assert.ok(casts.length === 1 && casts[0]!.unit === me.id && casts[0]!.target === valdris.id);
  assert.equal(typeof casts[0]!.fit, "boolean");
});

/** 70 s of Marrowgar 10N as `slot`/`cls`, the same presses in every run (T1's purity script); `coached` false: no coach, no advise. */
function scripted(slot: string, cls: string | undefined, coached: boolean): World {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 3, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: slot, ...(cls ? { controlledClass: cls } : {}) });
  const used = coached ? systems : systemsFor(bossOf("marrowgar"), { coach: false });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  const boss = world.units.find((u) => u.kind === "boss")!;
  const bar = barOf(specKeyOf(me));
  for (let k = 0; world.time < 70000; k++) {
    if (world.time >= 10000 && k % 32 === 0) {
      me.target = boss.id;
      applyInputs(world, me, bar, [{ kind: "action", n: ((k / 32) % 8) + 1 }], bossOf("marrowgar").charms);
    }
    step(world, used);
  }
  return world;
}

/** The world as JSON without its events and the advisor's own keys [Fable, 7 Dec 2026, correction 2]. */
const serialised = (world: World): string =>
  JSON.stringify({ ...world, events: undefined }, (key, value) => (key === "advice" || key === "adviceKey" || key === "advisor" ? undefined : value));

test("systemsFor without the coach: no coach system", () => {
  assert.ok(!systemsFor(bossOf("marrowgar"), { coach: false }).includes(coach));
  assert.ok(systemsFor(bossOf("marrowgar")).includes(coach));
});

for (const [slot, cls] of [["mt", undefined], ["ot", undefined], ["healers", "druid"], ["healers", "priest"]] as const) {
  test(`the advise changes nothing in the run (${slot}${cls ? ` ${cls}` : ""}): events, random states, the serialised world`, () => {
    const a = scripted(slot, cls, true), b = scripted(slot, cls, false);
    assert.ok(eventsOf(a.events, "clientCast").length > 0, "his casts were advised");
    assert.equal(eventsOf(b.events, "clientCast").length, 0);
    assert.deepEqual(a.events.filter((e) => e.e !== "advice" && e.e !== "clientCast"), b.events);
    assert.deepEqual([a.rng.s, ...a.units.map((u) => u.rng?.s ?? null)], [b.rng.s, ...b.units.map((u) => u.rng?.s ?? null)]);
    assert.equal(serialised(a), serialised(b));
  });
}
