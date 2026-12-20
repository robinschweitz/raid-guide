// The mana test of S3c1 (docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md "Mana" [Owner: "A"]): Khaonan on the runner in the
// 10N sims; at every step from the pull to the boss's death, while he lives, his mana against his cheapest heal's cost now.
// S6c1 generalises it to any mana runner (the spec's "S3c1's tools/healer-mana.ts generalised to any mana runner"): Durgur, the Protection
// Paladin, against his cheapest rotation spell without a precondition. S7c1 adds Stalorent, the Discipline Priest, and `--difficulty`
// (Deathwhisper 10H [Fable, 6 Dec 2026, answer 3]): a run counts the margin while the unit lives, to the run's end (the kill, the wipe or
// 600 s); a run in which the unit died before its end is not verified after the death: PARTIAL, unless its covered part was short (FAIL).
//   node tools/healer-mana.ts [--unit Khaonan|Durgur|Stalorent] [--bosses marrowgar,deathwhisper,saurfang] [--seeds 1,7,42] [--difficulty 10n|10h|25n|25h] [--rotations-only]
//   node tools/healer-mana.ts --unit Stalorent [--rotations-only] --golden   (golden's 36 runs, each 150 s from the build, before its --write)
//   node tools/healer-mana.ts --unit Stalorent --rotation <file> [...]   (that rotation file as her test rotation)
// `--rotations-only` passes the unit's rotation file as a test rotation (before it is in ROTATIONS); without it ROTATIONS is used.
// `--rotation <file>` (S7c1b) passes that file instead (a draft beside the tree's, e.g. to compare thresholds); it implies --rotations-only.
// Prints per run: the kill time or the wipe, deaths, the lowest margin and when, the time with a negative margin, the seconds covered (alive
// from the pull) of the run's, his mana every 30 s, Innervate's casts (the druid) or Hymn of Hope's casts and Rapture's mana (the priest),
// his healing done, overheal and casts by spell, and PASS, PARTIAL or FAIL. Exit code 1 on any FAIL. The channel guard (7 Dec 2026) adds every
// unit's waited moves (a plan move held back by the unit's own channel, channelGuard.ts; all units, not only the measured one [Fable,
// 7 Dec 2026]) and each death after a waited kite, with the seconds since the last.

import { readFileSync } from "node:fs";
import { buildScenario, type Start } from "../src/engine/scenario.ts";
import { fightOver, step } from "../src/engine/world.ts";
import { boss } from "../src/engine/director.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { readingAuras } from "../src/engine/spells/mods.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { waitedKites, waitedMoves, type PlanMoveKind } from "../src/engine/channelGuard.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";

/** Healing Touch, Rejuvenation, Regrowth, Lifebloom, Nourish, Wild Growth: the heals without a precondition (ours: no Swiftmend, which
 * needs a HoT, and no Tranquility, an 8 min channel). */
export const CHEAPEST_OF: readonly number[] = [48378, 48441, 48443, 48451, 50464, 53251];
const INNERVATE = 29166;
/** Hymn of Hope 64901 and Rapture's mana to the priest 47755 (specificMods.ts rapture, SA l.1773–1832): the priest's mana line (S7c1). */
const HYMN_OF_HOPE = 64901, RAPTURE_SELF = 47755;
/** Hymn of Hope's tick 64904 (its ENERGIZE at the party's lowest-mana members, procs.ts l.825–829): the mana it gave the unit itself. */
const HYMN_TICK = 64904;

/**
 * The mana runners the test knows, by name: the spec, the rotation file, and the spells it measures (ours: the rotation's spells without a
 * precondition). Durgur (S6c1): Shield of Righteousness, Hammer of the Righteous, Holy Shield, Consecration and Judgement of Wisdom (the
 * playbook's default judgement); not Sacred Shield, Divine Plea or Lay on Hands (conditions or long cooldowns). Stalorent (S7c1, ours, the
 * spec's list): Flash Heal, Binding Heal, Renew and Prayer of Healing; not Power Word: Shield (Weakened Soul), Penance, Prayer of Mending or
 * Divine Hymn (cooldowns).
 */
export const MANA_UNITS: Readonly<Record<string, { spec: string; file: string; cheapest: readonly number[] }>> = {
  Khaonan: { spec: "druid:healer", file: "server/rotations/resto-druid.json", cheapest: CHEAPEST_OF },
  Durgur: { spec: "paladin:tank", file: "server/rotations/prot-paladin.json", cheapest: [61411, 53595, 48952, 48819, 53408] },
  Stalorent: { spec: "priest:healer", file: "server/rotations/disc-priest.json", cheapest: [48071, 48120, 48068, 48072] },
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
  /** The last ms (from the pull) with a negative margin, or null: the shortfall's span is firstShortAt to it. */
  lastShortAt: number | null;
  /** His mana every 30 s from the pull (seconds, mana). */
  samples: [number, number][]; maxMana: number;
  innervates: number[]; healing: number; overheal: number; casts: Record<number, number>; pass: boolean;
  /** S7c1 [Fable, 6 Dec 2026, answer 3]: the difficulty; seconds from the pull while the unit lived; its death (seconds from the pull, or null). */
  difficulty: World["difficulty"]; covered: number; diedAt: number | null;
  /** PASS (no negative margin, alive to the end), PARTIAL (no negative margin while alive, died before the end), FAIL (a negative margin). */
  verdict: "PASS" | "PARTIAL" | "FAIL";
  /** The priest's Hymn of Hope casts (seconds) and Rapture's mana to her (count and sum); empty for the others. */
  hymns: number[]; rapture: { count: number; sum: number }; hymnMana: { count: number; sum: number };
  /** The channel guard (channelGuard.ts): every unit's waited moves by kind, and each death after a waited kite (seconds since the last). */
  waitedMoves: Record<string, Partial<Record<PlanMoveKind, number>>>; deathsAfterKite: { name: string; after: number; spell: number }[];
}

/** The channel guard's part of a run line: every unit's waited moves, and the deaths after a waited kite (none is an honest result). */
export function waitedLine(r: Pick<ManaRun, "waitedMoves" | "deathsAfterKite">): string {
  const moves = Object.entries(r.waitedMoves).map(([n, k]) => `${n} ${Object.entries(k).map(([kind, c]) => `${kind} ${c}`).join(" ")}`).join(", ");
  const died = r.deathsAfterKite.map((d) => `${d.name} ${d.after.toFixed(1)} s after (channel ${d.spell})`).join(", ");
  return `; waited moves ${moves || "none"}${died ? `; DIED AFTER A WAITED KITE: ${died}` : ""}`;
}

/**
 * A golden run's frame (`--golden`, S7c1 [Fable, 6 Dec 2026]: before golden's --write, the mana test on every run it writes): the frozen
 * playbook, the run's start, and golden's 150 s of world time from the build, not stopped at the fight's end (tools/golden.ts goldenHashes).
 */
export interface ManaFrame { playbook: Playbook; start: Start; until: number; toEnd: false }

export function manaRun(bossId: string, seed: number, rotationsOnly: boolean, name = "Khaonan", difficulty: World["difficulty"] = "10n", frame?: ManaFrame, file?: string): ManaRun {
  const who = MANA_UNITS[name];
  if (!who) throw new Error(`healer-mana: no mana runner "${name}" (${Object.keys(MANA_UNITS).join(", ")})`);
  const playbook = frame?.playbook ?? JSON.parse(readFileSync(`server/playbooks/${bossId}.json`, "utf8")) as Playbook;
  const rotations = rotationsOnly || file !== undefined ? { ...ROTATIONS, [who.spec]: loadRotation(JSON.parse(readFileSync(file ?? who.file, "utf8"))) } : ROTATIONS;
  const { world, systems } = buildScenario({ profile: "rising-gods", consumables: true, seed, start: frame?.start ?? "pull", difficulty, playbook, rotations });
  const khaonan = world.units.find((u) => u.name === name)!;
  if (!casterState(khaonan)) throw new Error(`${name} is not on the runner: no ${who.spec} rotation`);
  let lowest = { margin: Infinity, at: 0, spell: 0 }, shortMs = 0, firstShortAt: number | null = null, lastShortAt: number | null = null, nextSample = 0, coveredMs = 0;
  let diedAt: number | null = null;
  const samples: [number, number][] = [];
  while (world.time < (frame?.until ?? 600_000) && (frame !== undefined || !fightOver(world))) {
    step(world, systems);
    if (world.combatStart === null) continue;
    if (!khaonan.alive) { diedAt ??= world.time - world.combatStart; continue; }
    const at = world.time - world.combatStart;
    coveredMs = at;
    if (at >= nextSample) { samples.push([nextSample / 1000, khaonan.power ?? 0]); nextSample += 30_000; }
    const c = cheapestHeal(khaonan, who.cheapest);
    if (c.margin < lowest.margin) lowest = { margin: c.margin, at, spell: c.spell };
    if (c.margin < 0) { shortMs += world.step; firstShortAt ??= at; lastShortAt = at; }
  }
  const b = boss(world)!;
  const heals = eventsOf(world.events, "heal").filter((e) => e.source === khaonan.id);
  const log = casterState(khaonan)!.heals;
  const decisions = eventsOf(world.events, "decision").filter((d) => d.unit === khaonan.id && d.spell !== undefined);
  const casts: Record<number, number> = {};
  for (const d of decisions) casts[d.spell!] = (casts[d.spell!] ?? 0) + 1;
  const start = world.combatStart ?? 0;
  const power = eventsOf(world.events, "power").filter((e) => e.unit === khaonan.id && e.spell === RAPTURE_SELF);
  const hymnPower = eventsOf(world.events, "power").filter((e) => e.unit === khaonan.id && e.spell === HYMN_TICK);
  const seconds = (world.time - start) / 1000;
  const nameOf = (unit: number): string => world.units[unit]!.name;
  // A death before the run's end leaves the rest not verified [Fable, 6 Dec 2026, answer 3]: PARTIAL unless the covered part was short.
  const verdict = shortMs > 0 ? "FAIL" : diedAt !== null ? "PARTIAL" : "PASS";
  return {
    boss: bossId, seed, killed: !b.alive, seconds,
    difficulty, covered: coveredMs / 1000, diedAt: diedAt === null ? null : diedAt / 1000, verdict,
    hymns: decisions.filter((d) => d.spell === HYMN_OF_HOPE).map((d) => (d.t - start) / 1000),
    rapture: { count: power.length, sum: power.reduce((a, e) => a + e.amount, 0) },
    hymnMana: { count: hymnPower.length, sum: hymnPower.reduce((a, e) => a + e.amount, 0) },
    deaths: world.units.filter((u) => u.kind === "player" && !u.alive).map((u) => u.name),
    waitedMoves: waitedMoves(world.events, nameOf), deathsAfterKite: waitedKites(world.events, nameOf).deathsAfter,
    lowest, firstShortAt, lastShortAt, shortMs, samples, maxMana: khaonan.maxPower ?? 0,
    innervates: decisions.filter((d) => d.spell === INNERVATE).map((d) => (d.t - start) / 1000),
    healing: heals.reduce((a, e) => a + e.amount, 0), overheal: log.reduce((a, h) => a + h.overheal, 0), casts, pass: shortMs === 0,
  };
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("tools/healer-mana.ts")) {
  const arg = (name: string): string | undefined => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined; };
  const bosses = (arg("bosses") ?? "marrowgar,deathwhisper,saurfang").split(",");
  const seeds = (arg("seeds") ?? "1,7,42").split(",").map(Number);
  const rotationsOnly = process.argv.includes("--rotations-only");
  const file = arg("rotation");
  const unit = arg("unit") ?? "Khaonan";
  const difficulty = (arg("difficulty") ?? "10n") as World["difficulty"];
  if (!["10n", "10h", "25n", "25h"].includes(difficulty)) throw new Error(`healer-mana: --difficulty ${difficulty} is not 10n, 10h, 25n or 25h`);
  const counts = { PASS: 0, PARTIAL: 0, FAIL: 0 };
  if (process.argv.includes("--golden")) {
    // golden's 36 runs (tools/golden.ts goldenRuns): 4 difficulties × 3 starts × 3 seeds on the frozen Marrowgar plan, 150 s each.
    const playbook = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
    for (const d of ["10n", "10h", "25n", "25h"] as const) for (const start of ["storm", "pull", "spikes"]) for (const seed of [1, 7, 42]) {
      const r = manaRun(playbook.boss, seed, rotationsOnly, unit, d, { playbook, start, until: 150_000, toEnd: false }, file);
      counts[r.verdict]++;
      console.log(`${r.verdict} golden ${d} ${start} ${seed}: covered ${r.covered.toFixed(1)} s from the pull${r.diedAt !== null ? `, NOT VERIFIED after ${r.diedAt.toFixed(1)} s (${unit} died)` : ""}; `
        + `lowest margin ${r.lowest.margin} at ${(r.lowest.at / 1000).toFixed(1)} s (spell ${r.lowest.spell}); short ${(r.shortMs / 1000).toFixed(1)} s${waitedLine(r)}`);
    }
    console.log(`36 golden runs: ${counts.PASS} PASS, ${counts.PARTIAL} PARTIAL (died before the end: the rest not verified), ${counts.FAIL} FAIL`);
    if (counts.FAIL) process.exitCode = 1;
  } else {
    for (const bossId of bosses) for (const seed of seeds) {
      const r = manaRun(bossId, seed, rotationsOnly, unit, difficulty, undefined, file);
      counts[r.verdict]++;
      const end = r.killed ? `killed ${r.seconds.toFixed(1)} s` : `NOT killed (${r.seconds.toFixed(1)} s)`;
      const mana = MANA_UNITS[unit]!.spec === "priest:healer"
        ? `Hymn of Hope ${r.hymns.length ? r.hymns.map((t) => `${t.toFixed(1)} s`).join(", ") : "none"} (to her ${r.hymnMana.count}× ${r.hymnMana.sum} mana); Rapture ${r.rapture.count}× ${r.rapture.sum} mana`
        : `Innervate ${r.innervates.length ? r.innervates.map((t) => `${t.toFixed(1)} s`).join(", ") : "none"}`;
      console.log(`${r.verdict} ${bossId} ${difficulty} seed ${seed}: ${end}; deaths ${r.deaths.length ? r.deaths.join(", ") : "none"}; `
        + `covered ${r.covered.toFixed(1)} of ${r.seconds.toFixed(1)} s${r.diedAt !== null ? `, NOT VERIFIED after ${r.diedAt.toFixed(1)} s (${unit} died)` : ""}; `
        + `lowest margin ${r.lowest.margin} at ${(r.lowest.at / 1000).toFixed(1)} s (spell ${r.lowest.spell}); short ${(r.shortMs / 1000).toFixed(1)} s`
        + `${r.firstShortAt !== null ? `, first at ${(r.firstShortAt / 1000).toFixed(1)} s, last at ${(r.lastShortAt! / 1000).toFixed(1)} s` : ""}; ${mana}${waitedLine(r)}`);
      console.log(`  mana (of ${r.maxMana}) every 30 s: ${r.samples.map(([t, m]) => `${t}:${m}`).join(" ")}`);
      console.log(`  healing ${r.healing} (${(r.healing / Math.max(r.seconds, 1)).toFixed(0)}/s), overheal ${r.overheal} (${((100 * r.overheal) / Math.max(r.healing + r.overheal, 1)).toFixed(1)} %); casts ${Object.entries(r.casts).map(([s, n]) => `${s}×${n}`).join(" ")}`);
    }
    console.log(`${bosses.length * seeds.length} runs: ${counts.PASS} PASS, ${counts.PARTIAL} PARTIAL (died before the end: the rest not verified), ${counts.FAIL} FAIL`);
    if (counts.FAIL) process.exitCode = 1;
  }
}
