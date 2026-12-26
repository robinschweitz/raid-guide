import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { around, behindPoint, exit } from "../src/engine/bots.ts";
import { clearWay, frontPoint } from "../src/engine/fronts.ts";
import { dist } from "../src/engine/geometry.ts";
import { simulate } from "../src/engine/recording.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Zone } from "../src/engine/boss.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { bossOf } from "../src/engine/bosses/index.ts";

const playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
/** A Coldflame patch as a zone: 3 yd, as Marrowgar's module has it. */
const patch = (x: number, y: number): Zone => ({ id: 0, pos: { x, y }, facing: 0, radius: 3, spell: 69146 });

test("out of a patch towards the spot when that side is free", () => {
  const fire = patch(0, 0);
  const to = exit({ x: -1, y: 0 }, fire, { x: 20, y: 0 }, [fire]);
  assert.ok(to.x > 4.9 && Math.abs(to.y) < 0.01, JSON.stringify(to));
});

test("out of a line of patches sideways, never into the next patch of the line", () => {
  const line = [0, 4, 8, 12, 16].map((x) => patch(x, 0));
  const to = exit({ x: 0.5, y: 0.5 }, line[0]!, { x: 30, y: 0 }, line);
  assert.ok(line.every((p) => dist(p.pos, to) > 3.5), JSON.stringify(to));
});

test("out of a Dark Martyrdom without a spot, never into the Death and Decay straight behind (25H, 23 Dec 2026)", () => {
  const martyrdom: Zone = { id: 1, pos: { x: -603, y: 2213 }, facing: 0, radius: 15, spell: 70903 };
  const dnd: Zone = { id: 2, pos: { x: -585, y: 2213 }, facing: 0, radius: 8, spell: 71001 };
  const to = exit({ x: -598, y: 2213 }, martyrdom, null, [martyrdom, dnd]);
  for (const z of [martyrdom, dnd]) assert.ok(dist(to, z.pos) > z.radius + 0.5, `${JSON.stringify(to)} burns in ${z.spell}`);
  // Straight away when that is free.
  const straight = exit({ x: -598, y: 2213 }, martyrdom, null, [martyrdom]);
  assert.ok(Math.abs(straight.x - (-603 + 17)) < 1e-6 && Math.abs(straight.y - 2213) < 1e-6, JSON.stringify(straight));
});

test("a bot does not walk back to its spot while a zone burns on it (Lady Deathwhisper 25H, the pull, a Dark Martyrdom on the melee)", () => {
  const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  const { world, systems } = buildScenario({ profile: "rising-gods", playbook: book, seed: 1, start: "pull", difficulty: "25h", consumables: true });
  const zones = () => bossOf("deathwhisper").zones(world);
  let checked = 0;
  while (world.time < 90_000 && checked < 40) {
    step(world, systems);
    if (world.combatStart === null) continue;
    for (const bot of world.units.filter((u) => u.kind === "player" && u.alive && u.move.kind === "point" && u.move.id === 1)) {
      // A walk (point 1) never ends inside a burning zone.
      const burning = zones().filter((z) => dist(z.pos, bot.move.kind === "point" ? bot.move.to : bot.pos) <= z.radius + 0.5);
      assert.deepEqual(burning.map((z) => z.spell), [], `${bot.name} walks into a burning zone at ${world.time} ms`);
      if (zones().length) checked++;
    }
  }
  assert.ok(checked > 0, "no walk while a zone burned");
});

test("the walk passes beside a patch on its line, or straight through a line with no gap", () => {
  const one = [patch(10, 0.5)];
  const step = around({ x: 0, y: 0 }, { x: 20, y: 0 }, one);
  assert.ok(dist(step, one[0]!.pos) > 3.5 && step.y < 0, JSON.stringify(step));
  const wall = [-8, -4, 0, 4, 8].map((y) => patch(10, y));
  assert.deepEqual(around({ x: 0, y: 0 }, { x: 20, y: 0 }, wall), { x: 20, y: 0 });
});

test("no bot hovers at a patch's edge: its walk does not turn back and forth (10N storm start)", () => {
  const r = simulate({ profile: "azerothcore", playbook, seed: 3, start: "storm", difficulty: "10n", seconds: 45 });
  const recent = new Map<number, { t: number; to: { x: number; y: number } }[]>();
  let flips = 0;
  for (const e of r.events) {
    if (e.e !== "move" || e.unit === 0) continue;
    const list = [...(recent.get(e.unit) ?? []), { t: e.t, to: e.to }].slice(-3);
    recent.set(e.unit, list);
    if (list.length === 3 && list[2]!.t - list[0]!.t <= 200 && dist(list[0]!.to, list[2]!.to) < 0.6 && dist(list[0]!.to, list[1]!.to) > 2) flips++;
  }
  assert.equal(flips, 0);
});

test("the far-spike rule: the ranged go to a spike they cannot hit from the stack, kill it, and go back (10H pull)", () => {
  const without = { ...structuredClone(playbook), mechanics: [] };
  const oldest = (events: readonly StreamEvent[]): number => {
    const born = new Map<number, number>();
    let longest = 0;
    for (const e of events) {
      if (e.e === "spawn" && e.kind === "spike") born.set(e.unit, e.t);
      if (e.e === "death" && born.has(e.unit)) longest = Math.max(longest, e.t - born.get(e.unit)!);
    }
    return longest;
  };
  let deathsWith = 0, deathsWithout = 0, longest = 0, ruled = 0;
  // Twelve seeds: a far spike is a matter of the draws (12 Dec 2026, Marrowgar's weapon roll: seeds 1–6 got none that mattered).
  for (let seed = 1; seed <= 12; seed++) {
    const a = simulate({ profile: "azerothcore", playbook, seed, start: "pull", difficulty: "10h", seconds: 90 });
    deathsWith += a.summary.deaths.length;
    deathsWithout += simulate({ profile: "azerothcore", playbook: without, seed, start: "pull", difficulty: "10h", seconds: 90 }).summary.deaths.length;
    longest = Math.max(longest, oldest(a.events));
    for (const f of a.frames) {
      if (!Object.values(f.orders).some((o) => o?.why.kind === "rule")) continue;
      ruled++;
      assert.ok(f.units.some((u) => u.kind === "spike"), `seed ${seed}: sent to a spike that is gone, at ${f.t} ms`);
    }
  }
  assert.ok(ruled > 0, "the rule moved someone");
  // A heroic spike has 113 400 health (creature_template 38460), not the 39 060 of 10N: the longest of these lives 8.45 s.
  assert.ok(longest < 9000, `a spike lived ${longest} ms`);
  // Since he starts at his spawn point (26 Dec 2026) nobody dies of a far spike in these 90 s, with the rule or without.
  assert.ok(deathsWith <= deathsWithout, `${deathsWith} deaths with the rule, ${deathsWithout} without`);
});

test("bots put threat on any attackable unit they hit, not only the boss (10H pull: the spikes)", () => {
  const r = simulate({ profile: "azerothcore", playbook, seed: 1, start: "pull", difficulty: "10h", seconds: 60 });
  const spikes = new Set(eventsOf(r.events, "spawn").filter((e) => e.kind === "spike").map((e) => e.unit));
  const hits = eventsOf(r.events, "damage").filter((e) => spikes.has(e.unit));
  assert.ok(hits.length > 0, "the spikes are hit");
  // The recording keeps no threat lists: run the same world and read a spike's.
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook, seed: 1, start: "pull", difficulty: "10h" });
  let seen = false;
  for (let t = 0; t < 60000 && !seen; t += world.step) {
    step(world, systems);
    seen = world.units.some((u) => u.kind === "spike" && u.threat.some((v) => v !== undefined && v > 0));
  }
  assert.ok(seen, "a spike has threat on its list");
});

test("the playbook's kill order wins over the module's: only its slots hit the units it names (10H pull)", () => {
  // Only the ranged slot on spikes: the melee, the hunters and the baits hit him instead.
  const rangedOnly = { ...structuredClone(playbook), targets: [{ unit: "spike", slots: ["ranged"] }] };
  const r = simulate({ profile: "azerothcore", playbook: rangedOnly, seed: 1, start: "pull", difficulty: "10h", seconds: 60 });
  const spikes = new Set(eventsOf(r.events, "spawn").filter((e) => e.kind === "spike").map((e) => e.unit));
  const slotOf = new Map(r.frames[0]!.units.map((u) => [u.id, u.slot]));
  // A splash is no choice of target: the Fire Mage's Living Bomb explodes at the boss (55362, 10 yd around him) and can catch a
  // spike beside him, and its crit's Ignite (12654) follows on it (S2c1 Tasks 6–7: seed 1 now has a spike there at 49 s).
  // Valdris's Pestilence (50842, spell_dk_pestilence) spreads his Blood Plague 55078 and Frost Fever 55095 from Marrowgar to the
  // units within its radius, a spike beside him too (seed 1 since S2c2's off-GCD decisions, at 29 s).
  // Durgur's Hammer of the Righteous (53595) chains to two more targets beside his aim (ChainTarget 3), a spike beside Marrowgar too,
  // and the hit carries Seal of Vengeance's Holy Vengeance (31803, HandleApplyDoT on Hammer's icon 3023) onto it (S6c1, seed 1 at 31 s).
  // Kalexand's Howling Blast (51411, an area of 10 yd around his aim) since the Frost DK's bot rotation (13 Dec 2026), and his Pestilence's
  // diseases as Valdris's (seed 1 at 27 s and 33 s).
  // Ocnan's Multi-Shot (49048, ChainTarget 3 around his aim) since the bots' area spells (be31a7b; seed 1 at 46 s).
  // Durgur's Avenger's Shield (48827, ChainTarget 3 from Marrowgar) since 10H wears item level 264 (24 Dec 2026; seed 1 at 31 s).
  const SPLASH = new Set([55362, 12654, 55078, 55095, 53595, 31803, 51411, 49048, 48827]);
  const hitters = new Set(eventsOf(r.events, "damage").filter((e) => spikes.has(e.unit) && !SPLASH.has(e.spell)).map((e) => slotOf.get(e.source)));
  assert.ok(hitters.size > 0, "someone hits the spikes");
  assert.deepEqual([...hitters], ["ranged"]);
});

test("a melee damage dealer leaves another enemy's front (Shadow Cleave) for the nearest clear place at its target; the enemy's own victim stays (22 Dec 2026)", () => {
  const { world } = buildScenario({ profile: "rising-gods", playbook, seed: 1, start: "pull", difficulty: "10n" });
  const target = world.units.find((u) => u.kind === "boss")!;
  const bot = world.units.find((u) => u.kind === "player" && u.role === "melee")!;
  target.pos = { x: 0, y: 0 }; target.facing = 0; target.move = { kind: "none" } as typeof target.move;
  if (target.z !== undefined) bot.z = target.z; else delete bot.z;
  bot.pos = { x: -(target.combatReach + 1), y: 0 };
  // Another enemy 6 yd behind the bot faces it past the target: a 104° cone, 11 yd.
  const front = { id: 99, victim: -1, pos: { x: bot.pos.x - 6, y: 0 }, facing: 0, half: (52 * Math.PI) / 180, range: 11 };
  const to = frontPoint(bot, target, [front], [])!;
  assert.ok(to, "it goes");
  const off = Math.abs(Math.atan2(to.y - front.pos.y, to.x - front.pos.x));
  assert.ok(off > front.half || Math.hypot(to.x - front.pos.x, to.y - front.pos.y) > front.range, "out of the front");
  assert.ok(Math.hypot(to.x, to.y) <= Math.max(5, bot.combatReach + target.combatReach + 4 / 3), "in reach of its target");
  assert.equal(frontPoint(bot, target, [{ ...front, victim: bot.id }], []), null, "whom it faces takes the hit anywhere");
  assert.equal(frontPoint(bot, target, [{ ...front, facing: Math.PI }], []), null, "not in the front");
  // A target on the move counts too (23 Dec 2026).
  target.move = { kind: "point", id: 1, to: { x: 5, y: 0 }, speed: 7 } as typeof target.move;
  assert.deepEqual(frontPoint(bot, target, [front], []), to, "beside a moving target as well");
});

test("a melee damage dealer walks round a front between him and his place, and straight on without one (23 Dec 2026)", () => {
  const { world } = buildScenario({ profile: "rising-gods", playbook, seed: 1, start: "pull", difficulty: "10n" });
  const bot = world.units.find((u) => u.kind === "player" && u.role === "melee")!;
  bot.pos = { x: 0, y: -2 };
  const front = { id: 99, victim: -1, pos: { x: 0, y: 0 }, facing: 0, half: (52 * Math.PI) / 180, range: 10 }, to = { x: 14, y: 0 };
  assert.deepEqual(clearWay(bot, to, []), to, "no front");
  let steps = 0;
  for (; dist(bot.pos, to) > 0.1 && steps < 100; steps++) {
    const next = clearWay(bot, to, [front]), far = dist(bot.pos, next), go = Math.min(1, far);
    bot.pos = { x: bot.pos.x + ((next.x - bot.pos.x) / far) * go, y: bot.pos.y + ((next.y - bot.pos.y) / far) * go };
    const off = Math.abs(Math.atan2(bot.pos.y, bot.pos.x));
    assert.ok(off > front.half || Math.hypot(bot.pos.x, bot.pos.y) > front.range, `(${bot.pos.x.toFixed(1)}, ${bot.pos.y.toFixed(1)}) lies in the front`);
  }
  assert.ok(steps < 40, `it arrives (${steps} yd)`);
});

test("the melee come to the gathered first wave at a clear place, not through the fanatics' fronts (seed 298: one Shadow Cleave killed four at 21 s; 23 Dec 2026)", () => {
  const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  const { world, systems } = buildScenario({ profile: "rising-gods", playbook: book, seed: 298, start: "pull", difficulty: "25h", consumables: true });
  while (world.combatStart === null) run(world, 250, systems);
  run(world, 30000, systems);
  const cleaves = eventsOf(world.events, "damage").filter((e) => e.spell === 70670 && world.units[e.unit]!.role === "melee");
  const most = Math.max(0, ...cleaves.map((e) => cleaves.filter((o) => o.source === e.source && o.t === e.t).length));
  assert.equal(most, 0, `one Shadow Cleave hit ${most} of the melee`);
  assert.equal(world.units.filter((u) => u?.kind === "player" && u.role === "melee" && !u.alive).length, 0, "no melee dead in the first 30 s");
});

test("set behind (mod-playerbots' SetBehindTargetAction): from in front to the nearer of facing ± 108°, at the same distance; none when behind, attacked or out of reach", () => {
  const { world } = buildScenario({ profile: "rising-gods", playbook, seed: 1, start: "pull", difficulty: "10n" });
  const boss = world.units.find((u) => u.kind === "boss")!;
  const bot = world.units.find((u) => u.kind === "player" && u.role === "melee")!;
  const other = world.units.find((u) => u.kind === "player" && u.role === "tank")!;
  boss.pos = { x: 0, y: 0 }; boss.facing = 0; boss.target = other.id; boss.move = { kind: "none" } as typeof boss.move;
  if (boss.z !== undefined) bot.z = boss.z; else delete bot.z;
  // In front, a little to the left: the point at +108°, the bot's distance minus its own reach from the middle.
  bot.pos = { x: boss.combatReach + 1, y: 0.5 };
  const to = behindPoint(bot, boss, [])!;
  assert.ok(to, "a point");
  const at = Math.atan2(to.y, to.x);
  assert.ok(Math.abs(at - (Math.PI * 3) / 5) < 1e-6, `at ${at}`);
  const exact = Math.hypot(bot.pos.x, bot.pos.y);
  assert.ok(Math.abs(Math.hypot(to.x, to.y) - (Math.max(exact, 5 / 2) - bot.combatReach)) < 1e-6);
  // Behind (more than 90° off his facing): stays.
  bot.pos = { x: -(boss.combatReach + 1), y: 0.5 };
  assert.equal(behindPoint(bot, boss, []), null);
  // In front but the one he attacks, or out of melee range: stays.
  bot.pos = { x: boss.combatReach + 1, y: 0 };
  boss.target = bot.id;
  assert.equal(behindPoint(bot, boss, []), null);
  boss.target = other.id;
  bot.pos = { x: boss.combatReach + 20, y: 0 };
  assert.equal(behindPoint(bot, boss, []), null);
  // A point that burns is not taken: the other side.
  bot.pos = { x: boss.combatReach + 1, y: 0.5 };
  const left = behindPoint(bot, boss, [])!;
  const right = behindPoint(bot, boss, [{ id: 9, pos: left, facing: 0, radius: 2, spell: 69146 }])!;
  assert.ok(Math.abs(Math.atan2(right.y, right.x) + (Math.PI * 3) / 5) < 1e-6);
});
