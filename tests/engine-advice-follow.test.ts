// Combo trainer T1 Task 6: on the dummy, a scripted human who presses the advised button each step (through the client's path,
// inputs.ts applyInputs) casts the rotation's spells in the order the bot in his slot casts them on the same seed. The first six
// only [I]: the human presses at step times, the bot decides at exact ms, so runes and cooldowns may part later.
// The paladin parts at his fifth by step timing, not by the decision core [Fable, 7 Dec 2026: four casts, with the cause asserted]:
// the human's casts begin a step after his press (the client refuses a press during its own GCD, so the server's spell queue never
// holds one), so his GCDs end later than the bot's, and he acts at the first step after his GCD while the bot decides at its exact ms;
// between those two moments Shield of Righteousness comes off its cooldown. The third test asserts that cause.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run, step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { barOf } from "../src/training/actionBar.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { aimOf, rotationDecision } from "../src/engine/casters.ts";
import { advisorOf, humanAim, lockOf, type Advice } from "../src/engine/advice.ts";
import { casterState } from "../src/engine/spells/state.ts";
import type { ResolvedRotation } from "../src/engine/rotation.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";
import { specKeyOf } from "../src/engine/character/specs.ts";

const dummyBook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
const SEED = 7, LENGTH = 40000;

const rotationSpellEvents = (world: World, unit: number, spells: readonly number[]) =>
  eventsOf(world.events, "spell").filter((e) => e.unit === unit && spells.includes(e.spell));
/** The first `n` from the pull on: the advice covers the fight only, not the entries before the pull (Entry.prePull: the bot's Army of the
 * Dead 6 s before it; docs/GAPS.md "The human gets no hint for an entry before the pull"). */
const rotationCasts = (world: World, unit: number, spells: readonly number[], n: number): number[] =>
  rotationSpellEvents(world, unit, spells).filter((e) => e.t >= world.run!.countdownEnd).slice(0, n).map((e) => e.spell);

/** The bot in the spec's slot on the dummy, alone in its run (no human). */
function botRun(spec: string, until = LENGTH) {
  const bot = buildScenario({ profile: "azerothcore", seed: SEED, start: "pull", difficulty: "10n", playbook: dummyBook });
  const unit = inWorld(bot.world).find((u) => u.kind === "player" && specKeyOf(u) === spec)!;
  run(bot.world, until, bot.systems);
  return { ...bot, unit };
}

/** One step of the scripted human: the advice the coach left at `t`, and the press it led to (the advised `now` spell), if any. */
interface Seen { t: number; locked: boolean; now: string | null; next: string | null; pressed: number | null }

/**
 * The scripted human in the spec's slot: each step he presses the advised `now` spell after the countdown. `at`, when given, is called
 * at the end of each step before his press (the world as the coach left it), for the asks of the cause test.
 */
function humanRun(slot: string, spec: string, at?: (world: World, t: number) => void) {
  const human = buildScenario({ profile: "azerothcore", seed: SEED, start: "pull", difficulty: "10n", playbook: dummyBook, controlled: slot });
  const me = inWorld(human.world).find((u) => u.ai.controlled)!;
  const dummy = human.world.units.find((u) => u.kind === "boss")!;
  const bar = barOf(spec);
  const seen: Seen[] = [];
  // The training page selects the boss at the start (main.ts `me.target = 0`).
  me.target = dummy.id;
  while (human.world.time < LENGTH) {
    at?.(human.world, human.world.time);
    const advice = me.ai.advice as Advice | null | undefined;
    const cast = advice?.now?.intent ?? null;
    const presses = !human.world.run!.counting && cast !== null;
    if (advice) seen.push({ t: human.world.time, locked: advice.locked, now: advice.now?.entry ?? null, next: advice.next?.entry ?? null, pressed: presses ? cast!.spell : null });
    if (presses) {
      me.target = dummy.id;
      applyInputs(human.world, me, bar, [{ kind: "action", n: bar.spells.indexOf(cast!.spell) + 1 }], bossOf("dummy").charms);
    }
    step(human.world, human.systems);
  }
  return { ...human, me, seen };
}

for (const [slot, spec, n] of [["mt", "deathknight:tank", 6], ["ot", "paladin:tank", 4]] as const) {
  test(`${spec}: pressing the advice casts the bot's first ${n} rotation spells on the dummy`, () => {
    const spells = ROTATIONS[spec]!.spells;
    const bot = botRun(spec);
    const expected = rotationCasts(bot.world, bot.unit.id, spells, n);
    assert.equal(expected.length, n);
    const human = humanRun(slot, spec);
    assert.deepEqual(rotationCasts(human.world, human.me.id, spells, n), expected);
  });
}

test("paladin:tank, the fifth cast: the human is free after the bot, and Shield of Righteousness comes ready in between", () => {
  const spec = "paladin:tank", SOR = 61411, PLEA = 54428;
  const spells = ROTATIONS[spec]!.spells;

  // The bot: its fifth rotation cast begins at the exact ms it is free, which its decision event names in `at` (the runner decides at
  // exact ms inside the step; measured 7 Dec 2026: at 15924, in the step stamped 15950, its GCD from 14462).
  const bot = botRun(spec);
  const botFifth = rotationSpellEvents(bot.world, bot.unit.id, spells)[4]!;
  const decision = eventsOf(bot.world.events, "decision").find((e) => e.unit === bot.unit.id && e.t === botFifth.t && e.spell === botFifth.spell)!;
  const botFree = decision.at;
  assert.equal(decision.spell, PLEA, "the bot casts Divine Plea at its fifth");
  assert.ok(decision.above.some((a) => a.entry === "shield-of-righteousness" && "refused" in a && a.refused === "cooldown"), "Shield of Righteousness is on its cooldown for the bot");
  // The pure core asked at that ms over the bot's world as the step before left it (the same seed: the runs are deterministic).
  const before = botRun(spec, botFifth.t - bot.world.step);
  const sorReadyForBot = casterState(before.unit)!.cooldowns[SOR]!;
  assert.ok(botFree < sorReadyForBot, `the bot is free at ${botFree}, before Shield of Righteousness is ready at ${sorReadyForBot}`);
  assert.equal(lockOf(before.unit, botFree).locked, false, "the bot is free at its fifth");
  const botAsk = rotationDecision(before.world, before.unit, before.unit.ai.rotation as ResolvedRotation, aimOf(before.unit), botFree, { duringGcd: false });
  assert.ok("decision" in botAsk && botAsk.decision?.intent?.spell === PLEA, "the core gives the bot Divine Plea");

  // The human: the press that began his fifth rotation cast, at the step he is first free (measured: 16000; his GCD ended at 15962).
  const asks = new Map<number, { core: number | null; sorReady: number; locked: boolean }>();
  const human = humanRun("ot", spec, (world, t) => {
    const me = inWorld(world).find((u) => u.ai.controlled)!;
    if (world.run!.counting) return;
    const ask = rotationDecision(world, me, advisorOf(me)!.rotation, humanAim(world, me), t, { duringGcd: false });
    asks.set(t, { core: "decision" in ask ? ask.decision?.intent?.spell ?? null : null, sorReady: casterState(me)!.cooldowns[SOR] ?? 0, locked: lockOf(me, t).locked });
  });
  const humanFifth = rotationSpellEvents(human.world, human.me.id, spells)[4]!;
  const press = human.seen.findLast((s) => s.pressed === humanFifth.spell && s.t < humanFifth.t)!;
  const humanFree = press.t;
  assert.equal(humanFifth.spell, SOR, "the human casts Shield of Righteousness at his fifth");
  assert.equal(humanFifth.t, humanFree + human.world.step, "his cast begins a step after his press");
  assert.ok(humanFree > botFree, `the human is free at ${humanFree}, after the bot at ${botFree}`);
  const humanAsk = asks.get(humanFree)!;
  assert.equal(humanAsk.locked, false, "the human is free at his fifth");
  assert.ok(asks.get(humanFree - human.world.step)!.locked, "a step before, his GCD still ran");
  assert.ok(humanAsk.sorReady <= humanFree, `Shield of Righteousness is ready for him (at ${humanAsk.sorReady}) when he is free`);
  assert.equal(humanAsk.sorReady, sorReadyForBot, "the same cooldown end for both: the parting is the moment each is free");
  assert.equal(humanAsk.core, SOR, "the core gives the human Shield of Righteousness");

  // His preceding GCD: from the step after his fourth press to the step before he is free, `next` named the bot's choice.
  const fourth = human.seen.findLast((s) => s.pressed !== null && s.t < humanFree)!;
  const gcd = human.seen.filter((s) => s.t > fourth.t && s.t < humanFree);
  assert.ok(gcd.length > 0 && gcd.every((s) => s.locked), "his GCD ran between his fourth and fifth press");
  assert.deepEqual([...new Set(gcd.map((s) => s.next))], ["divine-plea"], "during it his advice's next was Divine Plea");
});
