// The combo trainer's cost (T1 Task 9 [Fable, 7 Dec 2026]): adviceFor's time per call, which the coach pays once per step and human.
// Three cases: the DK on the dummy; the Discipline Priest in Marrowgar's 10-player raid; the same priest with 15 more players in her
// pool (RAID_MAX is 10, raid.ts: the 25 members are added to the built world for this measure only, standing near the raid with fixed
// health between 40 and 95 %, in groups 3 to 5). Each case: into the fight (the DK 30 s; the priest 25 s: the scripted human stands
// still and dies in Coldflame at 27.2 s on seed 1, and a dead unit's advice is no measure), 300 warm-up calls, then 3000 calls in
// batches of 100 timed with performance.now; prints the median and the 95th percentile per call in microseconds. Target: under 1000 µs
// per call [I].
//   node tools/advice-cost.ts

import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { addUnit, inWorld, run } from "../src/engine/world.ts";
import { adviceFor } from "../src/engine/advice.ts";
import { offset } from "../src/engine/geometry.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";

const book = (name: string) => JSON.parse(readFileSync(`server/playbooks/${name}.json`, "utf8")) as Playbook;

function measure(label: string, world: World, me: Unit): void {
  for (let i = 0; i < 300; i++) adviceFor(world, me, world.time);
  const perCall: number[] = [];
  for (let b = 0; b < 30; b++) {
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) adviceFor(world, me, world.time);
    perCall.push(((performance.now() - t0) / 100) * 1000);
  }
  perCall.sort((x, y) => x - y);
  const median = perCall[Math.floor(perCall.length / 2)]!, p95 = perCall[Math.floor(perCall.length * 0.95)]!;
  console.log(`${label}: median ${median.toFixed(0)} µs, p95 ${p95.toFixed(0)} µs per call ${p95 < 1000 ? "(under 1 ms)" : "(OVER 1 ms)"}`);
}

function fight(playbook: Playbook, ms: number, slot: string, cls?: string): { world: World; me: Unit } {
  const { world, systems } = buildScenario({ profile: "rising-gods", consumables: true, seed: 1, start: "pull", difficulty: "10n", playbook, controlled: slot, ...(cls ? { controlledClass: cls } : {}) });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  me.target = world.units.find((u) => u.kind === "boss")!.id;
  run(world, ms, systems);
  if (!me.alive) throw new Error(`${me.name} is dead at ${world.time} ms: no measure of a living human's advice`);
  return { world, me };
}

{ const { world, me } = fight(book("dummy"), 40000, "mt"); measure("DK on the dummy", world, me); }
{ const { world, me } = fight(book("marrowgar"), 35000, "healers", "priest"); measure("Disc Priest, Marrowgar 10", world, me); }
{
  const { world, me } = fight(book("marrowgar"), 35000, "healers", "priest");
  const raid = inWorld(world).filter((u) => u.kind === "player");
  for (let i = 0; i < 15; i++) {
    const from = raid[i % raid.length]!;
    const extra = addUnit(world, { kind: "player", name: `Extra${i + 1}`, level: from.level, pos: offset(from.pos, i, 3), maxHp: from.maxHp,
      ...(from.role ? { role: from.role } : {}), ...(from.cls ? { cls: from.cls } : {}), ...(from.sheet ? { sheet: from.sheet } : {}) });
    extra.hp = Math.round(extra.maxHp * (0.4 + 0.55 * (((i * 37) % 100) / 100)));
    extra.group = 3 + Math.floor(i / 5);
    if (world.run) world.run.slotOf[extra.id] = null;
  }
  const pool = inWorld(world).filter((u) => u.kind === "player").length;
  if (pool !== 25) throw new Error(`the enlarged raid holds ${pool} players, not 25`);
  measure("25-man healer case (Disc Priest, 25-member pool)", world, me);
}
