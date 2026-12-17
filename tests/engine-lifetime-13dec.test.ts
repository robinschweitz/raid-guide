// mod-playerbots' DebuffTrigger lifetime test (lifetime.ts, rotation.ts lifetimeAtLeast) and the reach rule's range-based walk
// (Order.reach, director.ts mechanics; bots.ts), 13 Dec 2026.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import itemLevels from "../src/generated/item-levels.json" with { type: "json" };
import { estimatedGroupDps, mixedGearScore } from "../src/engine/lifetime.ts";
import { simulate } from "../src/engine/recording.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { step } from "../src/engine/world.ts";
import { GEAR, JEWELRY } from "../src/training/Gear.ts";

const marrowgar = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8"));

test("the gear score: the 12 best slots' item level × 1.1 per quality step, over 12 (GetMixedGearScore, topN 12)", () => {
  // Recomputed by hand from the dump's rows for the Blood Death Knight: every slot scored, the 12 best summed.
  const entries = Object.values({ ...GEAR["deathknight:tank"]!, ...(JEWELRY["deathknight:tank"] ?? {}) }) as number[];
  const items = itemLevels as Record<string, { level: number; quality: number; inventoryType: number }>;
  for (const e of entries) assert.ok(items[e], `item ${e} has a row`);
  const score = mixedGearScore("deathknight", "tank");
  // Every premade item is epic (quality 4, × 1.4641) at item level 200–272, so the score lies between their scores.
  assert.ok(score >= Math.trunc(200 * 1.4641) && score <= Math.trunc(272 * 1.4641), `score ${score}`);
  assert.equal(mixedGearScore("deathknight", "tank"), score, "cached the same");
});

test("the group dps: basic 3200 × role (tank 0.3, healer 0.1) × gear modifier, × 1.1 from 10 members; the human's character is left out", () => {
  const { world } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", profile: "azerothcore", playbook: marrowgar });
  const players = world.units.filter((u) => u.kind === "player");
  const bot = players.find((u) => u.role === "ranged")!;
  const expected = (u: (typeof players)[number]): number => {
    const gs = mixedGearScore(u.cls!, u.role!, u.spec);
    let m = gs / 259; // CalcMixedGearScore(195, rare) = trunc(195 × 1.331)
    if (gs >= 300) m *= 1 + (gs - 300) * 0.01;
    m = Math.min(Math.max(m, 0.75), 4);
    return 3200 * (u.role === "tank" ? 0.3 : u.role === "healer" ? 0.1 : 1) * m;
  };
  const all = players.reduce((s, u) => s + expected(u), 0);
  assert.equal(players.length, 10);
  assert.ok(Math.abs(estimatedGroupDps(world, bot) - all * 1.1) < 1e-6);
  // The human's character (ai.controlled) is not a bot: it adds nothing, and 9 members get × 1.05.
  const human = players.find((u) => u !== bot && u.role === "melee")!;
  human.ai.controlled = true;
  assert.ok(Math.abs(estimatedGroupDps(world, bot) - (all - expected(human)) * 1.05) < 1e-6);
});

test("lifetimeAtLeast loads as seconds; the Balance rotation keeps Insect Swarm and Faerie Fire off Marrowgar's spikes", () => {
  const r = loadRotation({ spec: "druid:ranged", source: { site: "t", title: "t", url: "https://example.invalid", read: "2026-12-13" },
    entries: [{ id: "is", cast: "insectSwarm", when: [{ lifetimeAtLeast: 8 }] }] });
  assert.deepEqual(r.entries[0]!.when[0], { kind: "lifetimeAtLeast", spell: 0, arg: 8 });
  const a = simulate({ profile: "azerothcore", playbook: marrowgar, seed: 7, start: "pull", difficulty: "10h", seconds: 90 });
  const spikes = new Set((a.events as any[]).filter((e) => e.e === "spawn" && e.kind === "spike").map((e) => e.unit));
  assert.ok(spikes.size > 0);
  const onSpike = (a.events as any[]).filter((e) => e.e === "spell" && spikes.has(e.target) && (e.spell === 48468 || e.spell === 770));
  assert.deepEqual(onSpike, [], "Insect Swarm (needLifeTime 8 s) and Faerie Fire (25 s) on a spike");
  assert.ok((a.events as any[]).some((e) => e.e === "spell" && e.spell === 48468 && !spikes.has(e.target)), "Insect Swarm on the boss");
});

test("a reach rule's bot stands still within reach, off the rule's spot: no walk back while it can hit the spike", () => {
  // Seed 7, 10H: the far-spike rule's spot for the ranged lay in Coldflame at 44 s; the bot stepped out and walked back every 100 ms.
  const { world, systems } = buildScenario({ seed: 7, start: "pull", difficulty: "10h", profile: "azerothcore", playbook: marrowgar });
  const yegos = world.units.find((u) => u.name === "Yegos")!;
  let flips = 0, last: number | null = null;
  while (world.time < 46000) {
    const before = world.events.length;
    step(world, systems);
    if (world.time < 44000) continue;
    for (const e of world.events.slice(before) as any[]) {
      if (e.e !== "move" || e.unit !== yegos.id) continue;
      const k = Math.round(e.to.x * 10);
      if (last !== null && k !== last) flips++;
      last = k;
    }
  }
  assert.ok(flips <= 2, `${flips} changes of the walk's point in 2 s`);
});
