import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { around, exit } from "../src/engine/bots.ts";
import { dist } from "../src/engine/geometry.ts";
import { simulate } from "../src/engine/recording.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Zone } from "../src/engine/boss.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";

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
  let deathsWith = 0, deathsWithout = 0, longest = 0, ruled = 0;
  // Twelve seeds: a far spike is a matter of the draws (12 Dec 2026, Marrowgar's weapon roll: seeds 1–6 got none that mattered).
  for (let seed = 1; seed <= 12; seed++) {
    const a = simulate({ profile: "azerothcore", playbook, seed, start: "pull", difficulty: "10h", seconds: 90 });
    deathsWith += a.summary.deaths.length;
    deathsWithout += simulate({ profile: "azerothcore", playbook: without, seed, start: "pull", difficulty: "10h", seconds: 90 }).summary.deaths.length;
    const born = new Map<number, number>();
    for (const e of a.events) {
      if (e.e === "spawn" && e.kind === "spike") born.set(e.unit, e.t);
      if (e.e === "death" && born.has(e.unit)) longest = Math.max(longest, e.t - born.get(e.unit)!);
    }
    ruled += a.frames.filter((f) => Object.values(f.orders).some((o) => o?.why.kind === "rule")).length;
  }
  assert.ok(ruled > 0, "the rule moved someone");
  assert.ok(longest < 8000, `a spike lived ${longest} ms`);
  assert.ok(deathsWith < deathsWithout, `${deathsWith} deaths with the rule, ${deathsWithout} without`);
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
  const SPLASH = new Set([55362, 12654, 55078, 55095, 53595, 31803, 51411]);
  const hitters = new Set(eventsOf(r.events, "damage").filter((e) => spikes.has(e.unit) && !SPLASH.has(e.spell)).map((e) => slotOf.get(e.source)));
  assert.ok(hitters.size > 0, "someone hits the spikes");
  assert.deepEqual([...hitters], ["ranged"]);
});
