// Runs a boss's scenarios in the engine without a screen: one run with its log, or a batch with a
// summary for comparison with AzerothCore runs (docs/NIGHT-REPORT.md).
//   node tools/sim.ts --start pull --seed 7 --seconds 120 [--difficulty 10h] [--out run.jsonl] [--trace]
//   node tools/sim.ts --batch 20 --start storm --seconds 40
//   [--profile rising-gods]: Rising Gods' values where its logs differ (World.profile); without it AzerothCore's, the tool's
//     purpose being the comparison with AzerothCore runs
//   node tools/sim.ts --dps --playbook server/playbooks/saurfang.json --seconds 600 [--seeds 1,7,42] [--no-casters]:
//     kill times and damage per second by player and spell, from the pull to the boss's death, and each player's damage
//     taken per second from creatures, by spell (0: the white swing)
//     [--rotation server/rotations/disc-priest.json]: that rotation file in place of its spec's in ROTATIONS (S7c1: before it is on)

import { readFileSync, writeFileSync } from "node:fs";
import { buildScenario, type Start } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { simulate } from "../src/engine/recording.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import type { CheckValue } from "../src/engine/boss.ts";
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
const profile = (args.get("profile") ?? "azerothcore") as World["profile"];
if (profile !== "azerothcore" && profile !== "rising-gods") throw new Error(`--profile ${profile}: azerothcore or rising-gods`);
const playbook = JSON.parse(readFileSync(args.get("playbook") ?? "server/playbooks/marrowgar.json", "utf8"));
const batch = Number(args.get("batch") ?? 0);

interface Run { seed: number; ms: number; checks: { id: string; value: CheckValue }[]; bossOff: number; deaths: string[]; stages: string[]; bossHp: number }

// The checks are the boss module's (BossModule.checks), printed in this tool's own short form.
function summarise(seed: number): Run {
  const t0 = performance.now();
  const { summary: s } = simulate({ consumables: profile === "rising-gods", profile, playbook, seed, start, difficulty, seconds, every: 500 });
  const ms = performance.now() - t0;
  const zero = s.engaged ?? 0;
  return { seed, ms, checks: s.checks, bossOff: s.bossOff, deaths: s.deaths, stages: s.stages.map((e) => `${e.stage}@${((e.t - zero) / 1000).toFixed(1)}`), bossHp: s.bossHp };
}

/** A check's value in short: a number, "-", or the chain's first four as name(slot). */
const short = (v: CheckValue | undefined): string =>
  v === undefined || v === null ? "-" : typeof v === "number" ? String(v) : v.slice(0, 4).map((c) => `${c.name}(${c.slot ?? "?"})`).join(" ");

if (batch > 0) {
  const results = Array.from({ length: batch }, (_, i) => summarise(i + 1));
  const totalMs = results.reduce((a, r) => a + r.ms, 0);
  console.log(`${batch} runs, ${start}, ${difficulty}, ${seconds} s each: ${totalMs.toFixed(0)} ms wall, ×${((batch * seconds * 1000) / totalMs).toFixed(0)}`);
  for (const check of bossOf(playbook.boss).checks) console.log(`${check.id}: ${results.map((r) => short(r.checks.find((c) => c.id === check.id)?.value)).join(" | ")}`);
  console.log(`boss off his spot after the pull: max ${Math.max(...results.map((r) => r.bossOff)).toFixed(1)} yd`);
  console.log(`player deaths: ${results.map((r) => r.deaths.length).join(" ")}`);
  console.log(`boss health left: ${results.map((r) => r.bossHp.toFixed(0)).join(" ")} %`);
} else if (args.has("dps")) {
  // Kill times and each player's damage per second over the fight (the pull to the boss's death), by spell: S1c's
  // declared change (docs/superpowers/plans/2026-11-23-spell-runner-s1c.md Task 8). Spell 0 is a model's damage.
  // A rotation file (S7c1): its spec's rotation replaced, as tools/healer-mana.ts --rotations-only does; its `spec` field names the KITS key.
  const file = args.get("rotation");
  const loaded = file ? loadRotation(JSON.parse(readFileSync(file, "utf8"))) : null;
  const rotations = loaded ? { ...ROTATIONS, [loaded.spec]: loaded } : null;
  for (const seed of (args.get("seeds") ?? "1,7,42").split(",").map(Number)) {
    const r = simulate({ consumables: profile === "rising-gods", profile, playbook, seed, start, difficulty, seconds, toEnd: true, every: 1000, ...(args.has("no-casters") ? { casters: false } : {}), ...(rotations ? { rotations } : {}) });
    const first = r.frames[0]!.units;
    const kindOf = new Map(first.map((u) => [u.id, u.kind]));
    const bossId = first.find((u) => u.kind === "boss")!.id;
    const engaged = r.summary.engaged ?? 0;
    const death = eventsOf(r.events, "death").find((e) => e.unit === bossId);
    const end = death?.t ?? r.seconds * 1000;
    const fight = (end - engaged) / 1000;
    const bySpell = new Map<number, Map<number, number>>();
    // Damage players take from creatures (S2c1 Task 7: the creatures' exact melee), by spell.
    const takenBySpell = new Map<number, Map<number, number>>();
    for (const e of eventsOf(r.events, "damage")) {
      if (e.t > end || kindOf.get(e.unit) !== "player" || kindOf.get(e.source) === "player") continue;
      const spells = takenBySpell.get(e.unit) ?? new Map<number, number>();
      takenBySpell.set(e.unit, spells);
      spells.set(e.spell, (spells.get(e.spell) ?? 0) + e.amount);
    }
    for (const e of eventsOf(r.events, "damage")) {
      // A player's damage to a creature (a unit spawned later, an add, is no player); charmed players' hits on players are left out.
      if (e.t > end || kindOf.get(e.source) !== "player" || kindOf.get(e.unit) === "player") continue;
      const spells = bySpell.get(e.source) ?? new Map<number, number>();
      bySpell.set(e.source, spells);
      spells.set(e.spell, (spells.get(e.spell) ?? 0) + e.amount);
    }
    console.log(`seed ${seed}: ${death ? `killed ${fight.toFixed(1)} s after the pull` : `not killed (${r.summary.bossHp.toFixed(0)} % left after ${fight.toFixed(0)} s)`}; player deaths ${r.summary.deaths.length}`);
    for (const p of first.filter((u) => u.kind === "player")) {
      const spells = [...(bySpell.get(p.id) ?? new Map<number, number>()).entries()].sort((a, b) => b[1] - a[1]);
      const total = spells.reduce((a, [, amount]) => a + amount, 0);
      console.log(`  ${p.name} (${p.cls ?? "?"}, ${p.slot ?? "-"}): ${(total / fight).toFixed(0)} dps  [${spells.map(([s, a]) => `${s}:${(a / fight).toFixed(0)}`).join(" ")}]`);
      const taken = [...(takenBySpell.get(p.id) ?? new Map<number, number>()).entries()].sort((a, b) => b[1] - a[1]);
      const takenTotal = taken.reduce((a, [, amount]) => a + amount, 0);
      console.log(`    taken ${(takenTotal / fight).toFixed(0)} per s  [${taken.slice(0, 6).map(([s, a]) => `${s}:${(a / fight).toFixed(0)}`).join(" ")}]`);
    }
  }
} else {
  const seed = Number(args.get("seed") ?? 1);
  const { world, systems } = buildScenario({ consumables: profile === "rising-gods", profile, seed, start, difficulty, playbook });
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
