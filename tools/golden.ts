// The reference runs (docs/superpowers/specs/2026-11-21-boss-module-design.md, the owner's decision 4):
// 36 Marrowgar runs (4 difficulties × 3 starts × 3 seeds, 150 s each) on a frozen copy of his plan,
// each hashed over its events, frames and summary. A refactor must keep every hash; a change to the
// fight renews them on purpose (and the commit shows it):
//   node tools/golden.ts           compares with tests/golden/marrowgar.json, names the runs that differ
//   node tools/golden.ts --write   stores the current hashes
//   node tools/golden.ts --no-casters   compares the runs without the spell runner's casters (before S1c's declared change)
//   node tools/golden.ts --first-diff   checks that each run with casters differs first in a caster's own event
//   node tools/golden.ts --save <dir>   writes each run's events (one JSON line each, decisions included) to <dir>/<run>.jsonl
//                                       and its summary to <dir>/<run>.summary.json, before a declared change
//   node tools/golden.ts --first-diff-from <dir>   replays each run and prints the first event that differs from the saved
//                                       one (both lines, 200 characters each) and whether the summary changed, or `same`
// <dir> is under the scratchpad or .golden-before/ (git-ignored).
// The plan is frozen (tests/golden/marrowgar.playbook.json) so the owner's editing never moves them.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Start } from "../src/engine/scenario.ts";
import type { World } from "../src/engine/types.ts";

export const GOLDEN_FILE = "tests/golden/marrowgar.json";
const PLAYBOOK_FILE = "tests/golden/marrowgar.playbook.json";
const DIFFICULTIES: readonly World["difficulty"][] = ["10n", "10h", "25n", "25h"];
const STARTS: readonly Start[] = ["storm", "pull", "spikes"];
const SEEDS = [1, 7, 42] as const;

export const goldenPlaybook = (): Playbook => JSON.parse(readFileSync(PLAYBOOK_FILE, "utf8")) as Playbook;

/** Every reference run: "difficulty start seed". */
function* goldenRuns(): Generator<{ key: string; difficulty: World["difficulty"]; start: Start; seed: number }> {
  for (const difficulty of DIFFICULTIES) for (const start of STARTS) for (const seed of SEEDS) yield { key: `${difficulty} ${start} ${seed}`, difficulty, start, seed };
}

/** Every reference run's hash (12 hex digits of SHA-1), by "difficulty start seed"; `casters: false` without the spell runner's casters. */
export function goldenHashes(playbook: Playbook, opts: { casters?: boolean } = {}): Record<string, string> {
  const hashes: Record<string, string> = {};
  for (const { key, difficulty, start, seed } of goldenRuns()) {
    const r = simulate({ playbook, start, difficulty, seed, seconds: 150, ...(opts.casters === false ? { casters: false } : {}) });
    hashes[key] = createHash("sha1").update(JSON.stringify(r.events)).update(JSON.stringify(r.frames)).update(JSON.stringify(r.summary)).digest("hex").slice(0, 12);
  }
  return hashes;
}

/**
 * S1c's declared change (docs/superpowers/plans/2026-11-23-spell-runner-s1c.md Task 8): in each run, the first event,
 * decisions left out, where the run with the spell runner's casters differs from the run without them must be a caster's
 * own on one side or the other (the caster is its unit or its source). An earlier difference would be a change of
 * something else. The frames differ from the first one on: the caster's mana (runner.ts enableCaster).
 */
export function firstDifferences(playbook: Playbook): { run: string; ok: boolean; index: number; event: string }[] {
  const out: { run: string; ok: boolean; index: number; event: string }[] = [];
  const strip = (events: readonly StreamEvent[]): string[] => events.filter((e) => e.e !== "decision").map((e) => JSON.stringify(e));
  for (const { key, difficulty, start, seed } of goldenRuns()) {
    const { world } = buildScenario({ playbook, start, difficulty, seed });
    const casters = new Set(world.units.filter((u) => u.ai.rotation !== undefined).map((u) => u.id));
    const before = strip(simulate({ playbook, start, difficulty, seed, seconds: 150, casters: false }).events);
    const after = strip(simulate({ playbook, start, difficulty, seed, seconds: 150 }).events);
    let i = 0;
    while (i < before.length && i < after.length && before[i] === after[i]) i++;
    const ofCaster = (text: string | undefined): boolean => {
      if (text === undefined) return false;
      const e = JSON.parse(text) as { unit?: number; source?: number };
      return (e.unit !== undefined && casters.has(e.unit)) || (e.source !== undefined && casters.has(e.source));
    };
    out.push({ run: key, ok: casters.size > 0 && (ofCaster(after[i]) || ofCaster(before[i])), index: i, event: after[i] ?? before[i] ?? "no difference" });
  }
  return out;
}

/** Each reference run's events as JSON lines, and its summary, for --save and --first-diff-from. */
function* runEvents(playbook: Playbook): Generator<{ key: string; lines: string[]; summary: string }> {
  for (const { key, difficulty, start, seed } of goldenRuns()) {
    const r = simulate({ playbook, start, difficulty, seed, seconds: 150 });
    yield { key, lines: r.events.map((e) => JSON.stringify(e)), summary: JSON.stringify(r.summary) };
  }
}
const runFile = (dir: string, key: string): string => `${dir}/${key.replaceAll(" ", "_")}`;

/** The first differing event of each run against the saved runs in `dir`, and whether its summary changed. */
export function firstDiffsFrom(playbook: Playbook, dir: string): { run: string; index: number | null; before?: string; after?: string; summaryChanged: boolean }[] {
  const out: { run: string; index: number | null; before?: string; after?: string; summaryChanged: boolean }[] = [];
  for (const { key, lines, summary } of runEvents(playbook)) {
    const saved = readFileSync(`${runFile(dir, key)}.jsonl`, "utf8").split("\n");
    const summaryChanged = readFileSync(`${runFile(dir, key)}.summary.json`, "utf8") !== summary;
    let i = 0;
    while (i < saved.length && i < lines.length && saved[i] === lines[i]) i++;
    out.push(i === saved.length && i === lines.length ? { run: key, index: null, summaryChanged }
      : { run: key, index: i, before: saved[i] ?? "(none)", after: lines[i] ?? "(none)", summaryChanged });
  }
  return out;
}

const argAfter = (flag: string): string => {
  const dir = process.argv[process.argv.indexOf(flag) + 1];
  if (!dir || dir.startsWith("--")) throw new Error(`${flag} needs a directory`);
  return dir;
};

if (process.argv[1]?.replaceAll("\\", "/").endsWith("tools/golden.ts")) {
  if (process.argv.includes("--save")) {
    const dir = argAfter("--save");
    mkdirSync(dir, { recursive: true });
    let n = 0;
    for (const { key, lines, summary } of runEvents(goldenPlaybook())) {
      writeFileSync(`${runFile(dir, key)}.jsonl`, lines.join("\n"));
      writeFileSync(`${runFile(dir, key)}.summary.json`, summary);
      n++;
    }
    console.log(`saved ${n} runs to ${dir}`);
  } else if (process.argv.includes("--first-diff-from")) {
    const diffs = firstDiffsFrom(goldenPlaybook(), argAfter("--first-diff-from"));
    for (const d of diffs) {
      const summary = d.summaryChanged ? " (summary changed)" : "";
      if (d.index === null) console.log(`${d.run}: same${summary}`);
      else console.log(`${d.run}: event ${d.index}${summary}\n  before ${d.before!.slice(0, 200)}\n  after  ${d.after!.slice(0, 200)}`);
    }
    console.log(`${diffs.filter((d) => d.index !== null).length} runs differ, ${diffs.filter((d) => d.summaryChanged).length} summaries changed`);
  } else if (process.argv.includes("--first-diff")) {
    const diffs = firstDifferences(goldenPlaybook());
    for (const d of diffs) console.log(`${d.ok ? "ok " : "NOT"} ${d.run}: event ${d.index}: ${d.event.slice(0, 200)}`);
    const bad = diffs.filter((d) => !d.ok).length;
    console.log(bad ? `${bad} runs differ first in something other than a caster` : `all ${diffs.length} runs differ first in a caster's own event`);
    process.exitCode = bad ? 1 : 0;
  } else {
    const noCasters = process.argv.includes("--no-casters");
    const now = goldenHashes(goldenPlaybook(), noCasters ? { casters: false } : {});
    if (process.argv.includes("--write")) {
      if (noCasters) throw new Error("--write stores the runs as they play; --no-casters is a check only");
      writeFileSync(GOLDEN_FILE, `${JSON.stringify({ hashes: now }, null, 2)}\n`);
      console.log(`wrote ${Object.keys(now).length} hashes to ${GOLDEN_FILE}`);
    } else {
      const stored = (JSON.parse(readFileSync(GOLDEN_FILE, "utf8")) as { hashes: Record<string, string> }).hashes;
      const changed = Object.keys(stored).filter((run) => now[run] !== stored[run]);
      console.log(changed.length ? `changed: ${changed.join(", ")}` : `all ${Object.keys(stored).length} runs identical`);
      process.exitCode = changed.length ? 1 : 0;
    }
  }
}
