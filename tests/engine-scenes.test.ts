// The talks before the fights and the endings (src/engine/scene.ts), Putricide on his balcony, Valithria's portals and the gestures of both views.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bossOf, hasScenes } from "../src/engine/bosses/index.ts";
import { arrives, endingPlays, placeAt, skipScene, skippable } from "../src/engine/scene.ts";
import { simulate } from "../src/engine/recording.ts";
import { buildScenario, type ScenarioOptions } from "../src/engine/scenario.ts";
import { step } from "../src/engine/world.ts";
import { Gestures } from "../src/training/gestures.ts";
import type { StreamEvent } from "../src/engine/stream.ts";

const SCENES = ["marrowgar", "deathwhisper", "gunship", "saurfang", "council", "halion", "lichking"];
const book = (boss: string) => JSON.parse(readFileSync(new URL(`../server/playbooks/${boss}.json`, import.meta.url), "utf8"));
const options = (boss: string, more: Partial<ScenarioOptions> = {}) =>
  ({ profile: "rising-gods", consumables: true, playbook: book(boss), seed: 1, start: "pull", difficulty: "10n", scenes: true, ...more }) as ScenarioOptions;
const says = (events: readonly StreamEvent[]) => events.filter((e) => e.e === "say");

test("an actor walks his ways one after the other and turns where he stands", () => {
  const start = { at: [0, 0, 0] as const, facing: 0 };
  const actor = { id: "a", ways: [{ from: 1000, to: [10, 0, 0] as const, speed: 5 }, { from: 0, to: [10, 10, 5] as const, speed: 5, glides: true as const }], faces: [{ at: 500, facing: 2 }] };
  assert.equal(placeAt(actor, start, 0).facing, 0);
  assert.equal(placeAt(actor, start, 600).facing, 2);
  const walking = placeAt(actor, start, 2000);
  assert.deepEqual([walking.pos.x, walking.speed, walking.facing], [5, 5, 0]);
  assert.equal(placeAt(actor, start, 3500).speed, 0, "he glides");
  const end = arrives(actor, start);
  assert.deepEqual(placeAt(actor, start, end + 1).pos, { x: 10, y: 10 });
  assert.equal(Math.round(end), Math.round(3000 + Math.hypot(10, 5) * 200));
});

for (const boss of SCENES) {
  test(`${boss}: the talk runs before the pull, its people have names and lines, and without scenes nothing of it is there`, () => {
    // Marrowgar's one line takes no time: the editor has no switch for it.
    assert.equal(hasScenes(boss), boss !== "marrowgar");
    const module = bossOf(boss), { world, systems } = buildScenario(options(boss));
    const spoken = new Set<string>();
    let steps = 0;
    while (world.run!.counting && steps++ < 4000) step(world, systems);
    assert.equal(world.run!.counting, false, "the pull comes");
    for (const e of says(world.events)) {
      if (e.e !== "say") continue;
      const entry = module.units[world.units[e.unit]!.kind]?.entry ?? module.units.boss?.entry;
      assert.ok(module.texts.yells.some((y) => y.creature === entry && y.group === e.text), `${boss}: line ${e.text} of ${world.units[e.unit]!.kind} (${entry})`);
      spoken.add(`${entry} ${e.text}`);
    }
    if (boss !== "marrowgar") assert.ok(spoken.size > 1, `${spoken.size} lines`);
    const alone = buildScenario(options(boss, { scenes: false }));
    let quick = 0;
    while (alone.world.run!.counting && quick++ < 4000) step(alone.world, alone.systems);
    assert.ok(quick <= steps);
    assert.equal(alone.world.run!.scene, undefined);
  });
}

test("a skipped talk leaves nobody behind and the pull comes after the countdown", () => {
  const module = bossOf("saurfang"), { world, systems } = buildScenario(options("saurfang"));
  for (let i = 0; i < 200; i++) step(world, systems);
  assert.equal(skippable(world), true);
  const people = Object.values(world.run!.scene!.units);
  assert.ok(people.length > 0);
  skipScene(world, module, 5000);
  assert.equal(skippable(world), false);
  assert.ok(people.every((id) => !world.present.includes(id)));
  assert.ok(world.run!.countdownEnd <= world.time + 5000);
  const at = world.time;
  while (world.run!.counting) step(world, systems);
  assert.ok(world.time - at <= 5100);
  assert.equal(endingPlays(world, module), false, "the fight is not won");
});

test("the Lich King's ending plays after his fall although his talk before the fight is over", () => {
  // Seed 5 of 10N is won; the fight itself is played to its end.
  const run = simulate({ ...options("lichking", { seed: 5 }), seconds: bossOf("lichking").cap, toEnd: true });
  const music = run.events.filter((e) => e.e === "music").map((e) => (e.e === "music" ? e.sound : 0));
  assert.ok(music.includes(17459) && music.includes(17460), `the ending's music: ${music.join(" ")}`);
  const raised = run.events.filter((e) => e.e === "resurrect" && e.t > run.events.find((x) => x.e === "music" && x.sound === 17459)!.t);
  assert.ok(raised.length >= 10, `Terenas raises the raid: ${raised.length}`);
  assert.ok(run.frames.at(-1)!.units.some((u) => u.kind === "tirion"));
});

test("Putricide comes to his balcony at Festergut and speaks there", () => {
  const run = simulate({ ...options("festergut", { scenes: false }), seconds: 40 });
  const him = run.frames.at(-1)!.units.find((u) => u.kind === "professor");
  assert.ok(him);
  assert.ok(Math.hypot(him.x - 4324.82, him.y - 3166.03) < 1);
});

test("Valithria's portals are announced first and open later, as the same place", () => {
  const run = simulate({ ...options("valithria"), seconds: 75 });
  const kinds = new Map<number, string[]>();
  for (const f of run.frames) for (const u of f.units) if (u.kind === "portalSoon" || u.kind === "portal") {
    const seen = kinds.get(u.id) ?? [];
    if (seen.at(-1) !== u.kind) kinds.set(u.id, [...seen, u.kind]);
  }
  assert.ok(kinds.size > 0);
  assert.ok([...kinds.values()].some((k) => k.join() === "portalSoon,portal"));
  assert.ok([...kinds.values()].every((k) => k[0] === "portalSoon"));
});

test("gestures: an emote and a line's own play once, a step ends them", () => {
  const gestures = new Gestures((emote) => emote + 100);
  const events = [{ t: 0, e: "emote", unit: 1, emote: 5 }, { t: 0, e: "say", unit: 2, text: 3 }] as StreamEvent[];
  gestures.take(events, 0, 2, BigInt, [{ creature: 9, group: 3, emote: 7 }], (unit) => (unit === 2 ? 9 : undefined), 50);
  assert.deepEqual(gestures.of(1n), { id: 105, since: 50, loop: false });
  assert.equal(gestures.of(2n)?.id, 107);
  gestures.take([{ t: 1, e: "move", unit: 2, to: { x: 0, y: 0 }, speed: 7 }] as StreamEvent[], 0, 1, BigInt, [], () => undefined, 60);
  assert.equal(gestures.of(2n), undefined);
});

test("after the talk the boss stands there and the pull timer runs; whom he attacks of himself waits for none", () => {
  for (const [boss, waits] of [["council", true], ["halion", true], ["saurfang", false], ["lichking", false]] as const) {
    const { world, systems } = buildScenario(options(boss));
    let over = -1;
    while (world.combatStart === null && world.time < 300_000) { step(world, systems); if (over < 0 && world.run!.scene?.over) over = world.time; }
    const intro = bossOf(boss).intro;
    if (!waits && over < 0 && typeof intro === "object") over = intro.length; // his attack ends the talk in the same step
    assert.ok(over > 0 && world.combatStart !== null, boss);
    if (waits) assert.ok(world.combatStart! - over >= 9000 && world.combatStart! - over <= 14_000, `${boss}: the pull ${world.combatStart! - over} ms after the talk`);
    else assert.ok(Math.abs(world.combatStart! - over) <= 1500, `${boss}: ${world.combatStart! - over} ms`);
  }
});

test("who plays himself pulls earlier by walking into the aggro range, but not while the talk makes the boss untouchable", () => {
  const pull = (boss: string, scenes: boolean) => {
    const { world, systems } = buildScenario(options(boss, { scenes, controlled: "ranged" } as Partial<ScenarioOptions>));
    const me = world.units.find((u) => u.ai.controlled)!, lord = world.units.find((u) => u.kind === "boss")!;
    let away = Infinity;
    while (world.combatStart === null && world.time < 200_000) {
      const d = Math.hypot(lord.pos.x - me.pos.x, lord.pos.y - me.pos.y);
      if (d > 5) { me.pos.x += ((lord.pos.x - me.pos.x) / d) * 0.35; me.pos.y += ((lord.pos.y - me.pos.y) / d) * 0.35; }
      away = Math.hypot(lord.pos.x - me.pos.x, lord.pos.y - me.pos.y);
      step(world, systems);
    }
    return { at: world.combatStart!, away };
  };
  const plain = pull("council", false);
  assert.ok(plain.at < 9000 && plain.away > 20 && plain.away <= 23.5, `${plain.at} ms, ${plain.away} yd`);
  assert.ok(pull("council", true).at >= 22_000, "the princes lie dead until the orb wakes them");
  assert.ok(pull("deathwhisper", true).at < 60_000, "Lady Deathwhisper is pulled into her sermon");
});

test("Saurfang's father comes for him: every line is said, he carries the body away and Muradin's men are home at the end", () => {
  const module = bossOf("saurfang"), run = simulate({ ...options("saurfang"), seconds: module.cap, toEnd: true });
  const dead = run.events.find((e) => e.e === "say" && run.frames[0]!.focus === e.unit && e.text === 13)!;
  assert.ok(dead, "he is dead");
  const kinds = new Map(run.frames.flatMap((f) => f.units.map((u) => [u.id, u.kind] as const)));
  const said = says(run.events).filter((e) => e.t > dead.t).map((e) => (e.e === "say" ? `${kinds.get(e.unit)} ${e.text}` : ""));
  assert.deepEqual(said, [
    "muradin 3", "muradin 4", "muradin 5", "muradin 7", "muradin 9", "overlord 6", "muradin 10", "varian 0", "overlord 10", "varian 1", "overlord 19",
    "jaina 0", "varian 2", "jaina 2", "jaina 1", "varian 3", "muradin 12",
  ]);
  for (const line of said) {
    const [kind, group] = line.split(" "), entry = module.units[kind!]!.entry;
    assert.ok(module.texts.yells.some((y) => y.creature === entry && y.group === Number(group)), line);
  }
  // The five marines and Muradin of the talk before the fight are the same men.
  assert.equal([...kinds.values()].filter((k) => k === "marine").length, 5);
  assert.equal([...kinds.values()].filter((k) => k === "muradin").length, 1);
  const carried = run.frames.filter((f) => f.rides);
  assert.ok(carried.length > 0 && carried.every((f) => kinds.get(Object.values(f.rides!)[0]!) === "overlord"));
  const last = run.frames.at(-1)!, body = last.units.find((u) => u.kind === "boss")!;
  assert.equal(body.shows?.gone, true);
  assert.ok(!last.units.some((u) => ["overlord", "varian", "jaina", "stormwindPortal"].includes(u.kind)));
  const muradin = last.units.find((u) => u.kind === "muradin")!;
  assert.ok(Math.hypot(muradin.x + 556.007, muradin.y - 2211.42) < 0.1);
  assert.equal(run.summary.over, "boss");
});

test("the Lich King's first winter lays the snowstorm's light over the throne, his ending the soulstorm's", () => {
  const module = bossOf("lichking"), run = simulate({ ...options("lichking", { seed: 5 }), seconds: module.cap, toEnd: true });
  assert.equal(run.frames.find((f) => f.t < 100_000)!.skies, undefined);
  const skies = run.frames.at(-1)!.skies!;
  assert.deepEqual(skies.map((s) => [s.light, s.fade]), [[2490, 5000], [2508, 10000]]);
  const winter = run.events.find((e) => e.e === "spell" && e.spell === 68981)!;
  assert.equal(skies[0]!.from, winter.t);
});

test("the lost gunship blows up four times a second until the run ends", () => {
  const run = simulate({ ...options("gunship", { seed: 3, scenes: false }), seconds: bossOf("gunship").cap, toEnd: true });
  assert.equal(run.summary.over, "boss");
  const times = [...new Set(run.events.filter((e) => e.e === "spell" && e.spell === 70444).map((e) => e.t))];
  assert.ok(times.length >= 19, `${times.length} blows in the five seconds after the fight`);
  assert.ok(times.slice(1).every((t, i) => t - times[i]! === 250));
});
