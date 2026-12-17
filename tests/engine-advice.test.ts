// Combo trainer T1 (docs/superpowers/plans/2026-12-07-combo-trainer-t1.md): the advisor (advice.ts), the coach (coach.ts) and the
// options they need. Marrowgar 10N from the server's playbook; the human's presses through the client's path (clientInput.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run, step } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { canCast } from "../src/engine/spells/castable.ts";
import { casterView } from "../src/engine/spells/view.ts";
import { clientPress } from "../src/engine/clientInput.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { adviceFor, enableAdvisor, humanAim } from "../src/engine/advice.ts";
import { dkLab } from "./dk-helpers.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { coach } from "../src/engine/coach.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { barOf } from "../src/training/actionBar.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import type { World } from "../src/engine/types.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { specKeyOf } from "../src/engine/character/specs.ts";

const marrowgar = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
const FLASH_HEAL = 48071;

/** Marrowgar 10N, the human as Stalorent (healers, priest), past the 10 s countdown. */
function priestAtThePull() {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "healers", controlledClass: "priest" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  run(world, 10000, systems);
  return { world, systems, me };
}

test("castability at the free moment with the own cast taken as finished (planCast ignoreOwnCast, casterView askAt)", () => {
  const { world, systems, me } = priestAtThePull();
  assert.equal(clientPress(world, me, { spell: FLASH_HEAL, target: me.id }, world.time).sent, true);
  run(world, 50, systems);
  const state = casterState(me)!;
  assert.ok(state.casting, "Flash Heal is under way (1.5 s cast)");
  const free = Math.max(state.casting!.ends, ...Object.values(state.gcd));
  assert.equal(canCast(world, me, { spell: FLASH_HEAL, target: me.id }, world.time), "casting", "default: unchanged");
  assert.equal(canCast(world, me, { spell: FLASH_HEAL, target: me.id }, free, { ignoreOwnCast: true }), null);
  const view = casterView(world, me, me.id, world.time, [FLASH_HEAL], { askAt: free, ignoreOwnCast: true });
  assert.equal(view.castable[FLASH_HEAL], null);
  const plain = casterView(world, me, me.id, world.time, [FLASH_HEAL]);
  assert.equal(plain.castable[FLASH_HEAL], "casting", "a view without the options is as before");
});

test("the runner never casts the human's rotation: a controlled unit with ai.rotation is an error", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  me.ai.rotation = structuredClone(ROTATIONS["deathknight:tank"]!);
  assert.throws(() => run(world, 1000, systems), /human's character/);
});

const ICY_TOUCH = 49909;
const dummyBook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;

test("the human's aim: the puller's opener, the others wait for the pull; a healer heals; a selection or none", () => {
  const { world } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  const boss = world.units.find((u) => u.kind === "boss")!;
  me.target = boss.id;
  assert.deepEqual(humanAim(world, me), { target: boss.id }, "mt is the playbook's pulling slot");
  me.target = null;
  assert.deepEqual(humanAim(world, me), { hold: "target" });
  const ot = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "ot" });
  const paladin = inWorld(ot.world).find((u) => u.ai.controlled)!;
  paladin.target = ot.world.units.find((u) => u.kind === "boss")!.id;
  assert.deepEqual(humanAim(ot.world, paladin), { hold: "pull" }, "not the pulling slot [Fable, 7 Dec 2026]");
  ot.world.combatStart = ot.world.time;
  assert.deepEqual(humanAim(ot.world, paladin), { target: paladin.target });
  const healers = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "healers", controlledClass: "druid" });
  const druid = inWorld(healers.world).find((u) => u.ai.controlled)!;
  assert.deepEqual(humanAim(healers.world, druid), { hold: "pull" });
  healers.world.combatStart = healers.world.time;
  assert.deepEqual(humanAim(healers.world, druid), { heal: true });
  const lab = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: dummyBook, controlled: "ot" });
  const labPaladin = inWorld(lab.world).find((u) => u.ai.controlled)!;
  labPaladin.target = lab.world.units.find((u) => u.kind === "boss")!.id;
  assert.deepEqual(humanAim(lab.world, labPaladin), { target: labPaladin.target }, "a lab: the opener whenever an enemy is selected");
});

test("now and next on the dummy: Icy Touch, then during its GCD Blood Tap now and Plague Strike next, then Plague Strike now", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  dk.ai.controlled = true;
  enableAdvisor(world, dk);
  let advice = adviceFor(world, dk, world.time);
  assert.equal(advice.locked, false);
  assert.equal(advice.now?.entry, "icy-touch");
  assert.equal(clientPress(world, dk, { spell: ICY_TOUCH, target: dummy.id }, world.time).sent, true);
  run(world, 50, systems);
  advice = adviceFor(world, dk, world.time);
  assert.equal(advice.locked, true);
  // The bots' own off-GCD ask: Blood Tap (blood-dk.json's entry, no condition), as Valdris casts it 50 ms after his Icy Touch on the
  // dummy (sim of 7 Dec 2026, seed 7: icy-touch 10000, blood-tap 10050, empower-rune-weapon 10100); Rune Strike needs its window.
  assert.equal(advice.now?.entry, "blood-tap", "the off-GCD spell the bot casts during the GCD");
  assert.equal(advice.next?.entry, "plague-strike");
  run(world, 1500, systems);
  advice = adviceFor(world, dk, world.time);
  assert.equal(advice.locked, false);
  assert.equal(advice.now?.entry, "plague-strike");
});

test("enableAdvisor keeps the rotation in ai.advisor, never in ai.rotation; a bot gets none", () => {
  const { world } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  enableAdvisor(world, me);
  assert.equal(me.ai.rotation, undefined);
  assert.equal((me.ai.advisor as { rotation: { spec: string } }).rotation.spec, "deathknight:tank");
  const bot = inWorld(world).find((u) => u.name === "Durgur")!;
  enableAdvisor(world, bot);
  assert.equal(bot.ai.advisor, undefined);
});

/** 70 s of Marrowgar 10N as `slot`/`cls`, the same presses in every run: from the pull, every 1.6 s the next of buttons 1–8 at the boss. */
function scripted(slot: string, cls: string | undefined, withCoach: boolean): World {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 3, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: slot, ...(cls ? { controlledClass: cls } : {}) });
  assert.ok(systems.includes(coach), "the coach is one of the step's systems");
  const used = withCoach ? systems : systems.filter((s) => s !== coach);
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

for (const [slot, cls] of [["mt", undefined], ["ot", undefined], ["healers", "druid"], ["healers", "priest"]] as const) {
  test(`the coach changes nothing in the run (${slot}${cls ? ` ${cls}` : ""}): events, random states, the serialised world`, () => {
    const a = scripted(slot, cls, true), b = scripted(slot, cls, false);
    assert.ok(eventsOf(a.events, "advice").length > 0, "the coach advised");
    assert.deepEqual(a.events.filter((e) => e.e !== "advice"), b.events);
    assert.deepEqual([a.rng.s, ...a.units.map((u) => u.rng?.s ?? null)], [b.rng.s, ...b.units.map((u) => u.rng?.s ?? null)]);
    assert.equal(serialised(a), serialised(b));
  });
}

test("without a human there is no advice: a bots-only run emits no advice event", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar });
  run(world, 20000, systems);
  assert.equal(eventsOf(world.events, "advice").length, 0);
});

test("the advice event: once per change, the human's own, with the advice the HUD reads", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: dummyBook, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  me.target = world.units.find((u) => u.kind === "boss")!.id;
  run(world, 2000, systems);
  const events = eventsOf(world.events, "advice");
  assert.ok(events.length >= 1 && events.every((e) => e.unit === me.id));
  assert.equal(events[0]!.now?.entry, "icy-touch", "the lab's opener before the pull");
  for (let i = 1; i < events.length; i++) assert.notDeepEqual({ ...events[i], t: 0, at: 0 }, { ...events[i - 1], t: 0, at: 0 }, "no repeat without a change");
  assert.equal((me.ai.advice as { now: { entry: string } | null }).now?.entry, "icy-touch");
});
