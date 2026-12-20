// Criterion 2 (the training design's engine criteria): a 30 s scenario runs in under 1 s.
//
// The measure is the engine's cost: the CPU time of the thread that runs it (process.threadCpuUsage, which leaves out V8's helper
// threads, its concurrent GC and compiler), the least of five runs of the same scenario after a warm-up step.
//
// It runs alone, after the parallel suite (`npm test`: `node --test --test-concurrency=1 "tests/**/*.perf.ts"`), because no measure taken
// inside the parallel suite was robust. Measured 5 Dec 2026 on the 6-core, 12-thread machine, HEAD of S5b:
// - alone, the thread's CPU per run falls from about 300 ms (cold) through 220 to a steady 140–170 ms (the JIT's tiers);
// - with `npm test` running beside it (node --test starts availableParallelism − 1 = 11 test processes), the same thread took a steady
//   330–410 ms per run even after six runs: 2.3 times as much CPU for the same work. Every logical CPU is busy, so the engine's thread
//   shares its core with a hyper-threaded sibling (each runs at roughly half to two thirds of a core), the cores run at the lower all-core
//   clock, and the other processes evict its caches; V8's compiler threads, starved too, deliver optimised code later. All of this lands
//   in the thread's own CPU time, so neither the thread clock nor the minimum of repeated runs removes it (the minimum only removes
//   bursts, and this load is sustained). Wall time and event-loop utilisation see the same slowdown and the waiting besides.
// Windows charges thread time in clock ticks of 15.6 ms, so a single run reads to within one tick.
//
// The limit belongs to a number of units casting through the runner, asserted below, so a raid that grows is a new decision, not a silent
// slowdown (Fable's rule, 13 Dec 2026). It was 0.3 s while most bots were models. Since all ten players cast through the runner (12 units
// with the wolf and the Felhunter) a run takes about 0.6–0.8 s at the least, measured 19 Dec 2026 on a quiet machine; the owner set
// 1 s that day, 30 times faster than the fight.
// 20 Dec 2026: the default raid's shaman took the warlock's place, so 11 units (her totems are no runners): 546 ms at the least, the old ten 516 ms on
// the same machine in the same minute; the limit stays.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, step } from "../src/engine/world.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { casterState } from "../src/engine/spells/state.ts";

/** The units casting through the runner in the scenario (players and pets with a caster state) that the limit was set for. */
const RUNNERS = 11;
/** The owner's limit for them (19 Dec 2026), ms of the thread's CPU. */
const LIMIT = 1000;

const playbook: Playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8"));

test("criterion 2: a 30 s scenario runs in under 1 s", () => {
  const runs: number[] = [];
  for (let k = 0; k < 5; k++) {
    const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "storm", difficulty: "10n", playbook });
    step(world, systems); // warm-up of the code paths
    const runners = world.units.filter((u) => casterState(u)).length;
    assert.equal(runners, RUNNERS, `the limit was set for ${RUNNERS} units casting through the runner; this raid has ${runners}`);
    const t0 = process.threadCpuUsage();
    run(world, 30000, systems);
    const used = process.threadCpuUsage(t0);
    runs.push((used.user + used.system) / 1000);
  }
  const ms = Math.min(...runs);
  assert.ok(ms < LIMIT, `took ${ms.toFixed(0)} ms of the thread's CPU at least for ${RUNNERS} runner casters (runs: ${runs.map((x) => x.toFixed(0)).join(", ")} ms)`);
});
