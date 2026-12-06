// The mana test of S3c1 (docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md "Mana" [Owner: "A"]): Khaonan on the runner in the
// 10N sims; at every step from the pull to the boss's death, while he lives, his mana against his cheapest heal's cost now.
// S6c1 generalises it to any mana runner (the spec's "S3c1's tools/healer-mana.ts generalised to any mana runner"): Durgur, the Protection
// Paladin, against his cheapest rotation spell without a precondition.
//   node tools/healer-mana.ts [--unit Khaonan|Durgur] [--bosses marrowgar,deathwhisper,saurfang] [--seeds 1,7,42] [--rotations-only]
// `--rotations-only` passes the unit's rotation file as a test rotation (before it is in ROTATIONS); without it ROTATIONS is used.
// Prints per run: the kill time or the wipe, deaths, the lowest margin and when, the time with a negative margin, his mana every 30 s,
// Innervate's casts (the druid), his healing done, overheal and casts by spell, and PASS or FAIL. Exit code 1 on any FAIL.

import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { fightOver, step } from "../src/engine/world.ts";
import { boss } from "../src/engine/director.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { readingAuras } from "../src/engine/spells/mods.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";

/** Healing Touch, Rejuvenation, Regrowth, Lifebloom, Nourish, Wild Growth: the heals without a precondition (ours: no Swiftmend, which
 * needs a HoT, and no Tranquility, an 8 min channel). */
export const CHEAPEST_OF: readonly number[] = [48378, 48441, 48443, 48451, 50464, 53251];
const INNERVATE = 29166;

/**
 * The mana runners the test knows, by name: the spec, the rotation file, and the spells it measures (ours: the rotation's spells without a
 * precondition). Durgur (S6c1): Shield of Righteousness, Hammer of the Righteous, Holy Shield, Consecration and Judgement of Wisdom (the
 * playbook's default judgement); not Sacred Shield, Divine Plea or Lay on Hands (conditions or long cooldowns).
 */
export const MANA_UNITS: Readonly<Record<string, { spec: string; file: string; cheapest: readonly number[] }>> = {
  Khaonan: { spec: "druid:healer", file: "server/rotations/resto-druid.json", cheapest: CHEAPEST_OF },
  Durgur: { spec: "paladin:tank", file: "server/rotations/prot-paladin.json", cheapest: [61411, 53595, 48952, 48819, 53408] },
};

/** The cheapest of `of` (CHEAPEST_OF: the druid's) at its cost now (damage.ts powerCostOf with the unit's auras as they stand: Clearcasting, Tree of Life). */
export function cheapestHeal(unit: Unit, of: readonly number[] = CHEAPEST_OF): { spell: number; cost: number; margin: number } {
  const costs = readingAuras(unit, () => of.map((spell) => ({ spell, cost: powerCostOf(unit, spellInfo(spell)) })));
  const best = costs.reduce((a, b) => (b.cost < a.cost ? b : a));
  return { ...best, margin: (unit.power ?? 0) - best.cost };
}

export interface ManaRun {
  boss: string; seed: number; killed: boolean; seconds: number; deaths: string[];
  lowest: { margin: number; at: number; spell: number }; firstShortAt: number | null; shortMs: number;
  /** His mana every 30 s from the pull (seconds, mana). */
  samples: [number, number][]; maxMana: number;
  innervates: number[]; healing: number; overheal: number; casts: Record<number, number>; pass: boolean;
}

export function manaRun(bossId: string, seed: number, rotationsOnly: boolean, name = "Khaonan"): ManaRun {
  const who = MANA_UNITS[name];
  if (!who) throw new Error(`healer-mana: no mana runner "${name}" (${Object.keys(MANA_UNITS).join(", ")})`);
  const playbook = JSON.parse(readFileSync(`server/playbooks/${bossId}.json`, "utf8")) as Playbook;
  const rotations = rotationsOnly ? { ...ROTATIONS, [who.spec]: loadRotation(JSON.parse(readFileSync(who.file, "utf8"))) } : ROTATIONS;
  const { world, systems } = buildScenario({ seed, start: "pull", difficulty: "10n", playbook, rotations });
  const khaonan = world.units.find((u) => u.name === name)!;
  if (!casterState(khaonan)) throw new Error(`${name} is not on the runner: no ${who.spec} rotation`);
  let lowest = { margin: Infinity, at: 0, spell: 0 }, shortMs = 0, firstShortAt: number | null = null, nextSample = 0;
  const samples: [number, number][] = [];
  while (world.time < 600_000 && !fightOver(world)) {
    step(world, systems);
    if (world.combatStart === null || !khaonan.alive) continue;
    const at = world.time - world.combatStart;
    if (at >= nextSample) { samples.push([nextSample / 1000, khaonan.power ?? 0]); nextSample += 30_000; }
    const c = cheapestHeal(khaonan, who.cheapest);
    if (c.margin < lowest.margin) lowest = { margin: c.margin, at, spell: c.spell };
    if (c.margin < 0) { shortMs += world.step; firstShortAt ??= at; }
  }
  const b = boss(world)!;
  const heals = eventsOf(world.events, "heal").filter((e) => e.source === khaonan.id);
  const log = casterState(khaonan)!.heals;
  const decisions = eventsOf(world.events, "decision").filter((d) => d.unit === khaonan.id && d.spell !== undefined);
  const casts: Record<number, number> = {};
  for (const d of decisions) casts[d.spell!] = (casts[d.spell!] ?? 0) + 1;
  const start = world.combatStart ?? 0;
  return {
    boss: bossId, seed, killed: !b.alive, seconds: (world.time - start) / 1000,
    deaths: world.units.filter((u) => u.kind === "player" && !u.alive).map((u) => u.name),
    lowest, firstShortAt, shortMs, samples, maxMana: khaonan.maxPower ?? 0,
    innervates: decisions.filter((d) => d.spell === INNERVATE).map((d) => (d.t - start) / 1000),
    healing: heals.reduce((a, e) => a + e.amount, 0), overheal: log.reduce((a, h) => a + h.overheal, 0), casts, pass: shortMs === 0,
  };
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("tools/healer-mana.ts")) {
  const arg = (name: string): string | undefined => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined; };
  const bosses = (arg("bosses") ?? "marrowgar,deathwhisper,saurfang").split(",");
  const seeds = (arg("seeds") ?? "1,7,42").split(",").map(Number);
  const rotationsOnly = process.argv.includes("--rotations-only");
  const unit = arg("unit") ?? "Khaonan";
  let fails = 0;
  for (const bossId of bosses) for (const seed of seeds) {
    const r = manaRun(bossId, seed, rotationsOnly, unit);
    if (!r.pass) fails++;
    const end = r.killed ? `killed ${r.seconds.toFixed(1)} s` : `NOT killed (${r.seconds.toFixed(1)} s)`;
    console.log(`${r.pass ? "PASS" : "FAIL"} ${bossId} seed ${seed}: ${end}; deaths ${r.deaths.length ? r.deaths.join(", ") : "none"}; `
      + `lowest margin ${r.lowest.margin} at ${(r.lowest.at / 1000).toFixed(1)} s (spell ${r.lowest.spell}); short ${(r.shortMs / 1000).toFixed(1)} s`
      + `${r.firstShortAt !== null ? `, first at ${(r.firstShortAt / 1000).toFixed(1)} s` : ""}; Innervate ${r.innervates.length ? r.innervates.map((t) => `${t.toFixed(1)} s`).join(", ") : "none"}`);
    console.log(`  mana (of ${r.maxMana}) every 30 s: ${r.samples.map(([t, m]) => `${t}:${m}`).join(" ")}`);
    console.log(`  healing ${r.healing} (${(r.healing / Math.max(r.seconds, 1)).toFixed(0)}/s), overheal ${r.overheal} (${((100 * r.overheal) / Math.max(r.healing + r.overheal, 1)).toFixed(1)} %); casts ${Object.entries(r.casts).map(([s, n]) => `${s}×${n}`).join(" ")}`);
  }
  console.log(fails ? `${fails} of ${bosses.length * seeds.length} runs FAIL` : `all ${bosses.length * seeds.length} runs PASS`);
  if (fails) process.exitCode = 1;
}
