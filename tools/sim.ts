// Runs Marrowgar scenarios in the engine without a screen: one run with its log, or a batch with a
// summary for comparison with AzerothCore runs (docs/NIGHT-REPORT.md).
//   node tools/sim.ts --start pull --seed 7 --seconds 120 [--difficulty 10h] [--out run.jsonl] [--trace]
//   node tools/sim.ts --batch 20 --start storm --seconds 40

import { readFileSync, writeFileSync } from "node:fs";
import { buildScenario, type Start } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { MARROWGAR } from "../src/engine/bosses/marrowgar.ts";
import type { World } from "../src/engine/types.ts";

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) {
  const key = process.argv[i]!.replace(/^--/, "");
  const value = process.argv[i + 1] && !process.argv[i + 1]!.startsWith("--") ? process.argv[++i]! : "1";
  args.set(key, value);
}
const start = (args.get("start") ?? "pull") as Start;
const seconds = Number(args.get("seconds") ?? 120);
const difficulty = (args.get("difficulty") ?? "10n") as World["difficulty"];
const playbook = JSON.parse(readFileSync(args.get("playbook") ?? "server/playbooks/marrowgar.json", "utf8"));
const batch = Number(args.get("batch") ?? 0);

interface Summary { seed: number; ms: number; storm: number | null; charges: string[]; reacts: number; bossOff: number; stackFlame: number; deaths: string[]; spikesKilled: number; stages: string[]; bossHp: number }

function summarise(seed: number): Summary {
  const { world, systems } = buildScenario({ seed, start, difficulty, playbook });
  const t0 = performance.now();
  // His place 10 s after the pull, once he stands (the AzerothCore runs' "boss off his spot").
  let bossAt: { x: number; y: number } | null = null;
  while (world.time < seconds * 1000) {
    run(world, 500, systems);
    if (!bossAt && world.combatStart !== null && world.time >= world.combatStart + 10000) bossAt = { ...world.units[0]!.pos };
  }
  const ms = performance.now() - t0;
  const name = (id: number | null) => (id === null ? "-" : `${world.units[id]!.name}(${world.run!.slotOf[id] ?? "?"})`);
  const boss = world.units[0]!;
  const engaged = eventsOf(world.events, "combat").find((e) => e.on)?.t ?? 0;
  const storm = eventsOf(world.events, "cast").find((e) => e.spell === MARROWGAR.spells.boneStorm);
  const charges = eventsOf(world.events, "move").filter((e) => e.unit === boss.id && e.speed === 25).slice(0, 4).map((e) => name(e.target ?? null));
  const stack = new Set(world.units.filter((u) => ["melee", "ranged", "healer"].includes(world.run!.slotOf[u.id] ?? "")).map((u) => u.id));
  const stackFlame = eventsOf(world.events, "damage").filter((e) => e.spell === MARROWGAR.spells.coldflameDamage && stack.has(e.unit)).length;
  const at = bossAt ?? boss.pos;
  return {
    seed, ms, storm: storm ? storm.t - engaged : null, charges,
    reacts: eventsOf(world.events, "spell").filter((e) => e.spell === 781).length,
    bossOff: Math.hypot(at.x - playbook.middle[0], at.y - playbook.middle[1]),
    stackFlame,
    deaths: eventsOf(world.events, "death").filter((e) => world.units[e.unit]!.kind === "player").map((e) => world.units[e.unit]!.name),
    spikesKilled: eventsOf(world.events, "death").filter((e) => world.units[e.unit]!.kind === "spike").length,
    stages: eventsOf(world.events, "stage").map((e) => `${e.stage}@${((e.t - engaged) / 1000).toFixed(1)}`),
    bossHp: (boss.hp / boss.maxHp) * 100,
  };
}


if (batch > 0) {
  const results = Array.from({ length: batch }, (_, i) => summarise(i + 1));
  const storms = results.map((r) => r.storm).filter((t): t is number => t !== null).sort((a, b) => a - b);
  const firsts = new Map<string, number>();
  for (const r of results) firsts.set(r.charges[0] ?? "-", (firsts.get(r.charges[0] ?? "-") ?? 0) + 1);
  const totalMs = results.reduce((a, r) => a + r.ms, 0);
  console.log(`${batch} runs, ${start}, ${difficulty}, ${seconds} s each: ${totalMs.toFixed(0)} ms wall, ×${((batch * seconds * 1000) / totalMs).toFixed(0)}`);
  if (storms.length) console.log(`Bone Storm cast after the pull: min ${storms[0]} median ${storms[Math.floor(storms.length / 2)]} max ${storms.at(-1)} ms`);
  console.log(`charge 1: ${[...firsts].map(([k, v]) => `${k} ${v}`).join(", ")}`);
  console.log(`Disengage: ${results.reduce((a, r) => a + r.reacts, 0)} in ${batch} runs`);
  console.log(`boss off his spot after the pull: max ${Math.max(...results.map((r) => r.bossOff)).toFixed(1)} yd`);
  console.log(`Coldflame ticks on the stack: ${results.map((r) => r.stackFlame).join(" ")}`);
  console.log(`player deaths: ${results.map((r) => r.deaths.length).join(" ")}; spikes killed: ${results.map((r) => r.spikesKilled).join(" ")}`);
  console.log(`boss health left: ${results.map((r) => r.bossHp.toFixed(0)).join(" ")} %`);
} else {
  const seed = Number(args.get("seed") ?? 1);
  const { world, systems } = buildScenario({ seed, start, difficulty, playbook });
  const t0 = performance.now();
  run(world, seconds * 1000, systems);
  const ms = performance.now() - t0;
  if (args.has("out")) writeFileSync(args.get("out")!, world.events.map((e) => JSON.stringify(e)).join("\n") + "\n");
  const s = summarise(seed);
  console.log(JSON.stringify({ ...s, wallMs: ms.toFixed(1), speed: `×${((seconds * 1000) / ms).toFixed(0)}`, events: world.events.length }, null, 1));
  if (args.has("trace")) {
    const engaged = eventsOf(world.events, "combat").find((e) => e.on)?.t ?? 0;
    for (const e of world.events) if (["stage", "countdown", "combat", "cast", "death"].includes(e.e) || (e.e === "spell" && e.unit < 11)) console.log(((e.t - engaged) / 1000).toFixed(2), JSON.stringify(e));
  }
}
