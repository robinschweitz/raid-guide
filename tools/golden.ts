// The reference runs (docs/superpowers/specs/2026-11-21-boss-module-design.md, the owner's decision 4):
// 36 Marrowgar runs (4 difficulties × 3 starts × 3 seeds, 150 s each) on a frozen copy of his plan,
// each hashed over its events, frames and summary. A refactor must keep every hash; a change to the
// fight renews them on purpose (and the commit shows it):
//   node tools/golden.ts           compares with tests/golden/marrowgar.json, names the runs that differ
//   node tools/golden.ts --write   stores the current hashes
// The plan is frozen (tests/golden/marrowgar.playbook.json) so the owner's editing never moves them.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Start } from "../src/engine/scenario.ts";
import type { World } from "../src/engine/types.ts";

export const GOLDEN_FILE = "tests/golden/marrowgar.json";
const PLAYBOOK_FILE = "tests/golden/marrowgar.playbook.json";
const DIFFICULTIES: readonly World["difficulty"][] = ["10n", "10h", "25n", "25h"];
const STARTS: readonly Start[] = ["storm", "pull", "spikes"];
const SEEDS = [1, 7, 42] as const;

export const goldenPlaybook = (): Playbook => JSON.parse(readFileSync(PLAYBOOK_FILE, "utf8")) as Playbook;

/** Every reference run's hash (12 hex digits of SHA-1), by "difficulty start seed". */
export function goldenHashes(playbook: Playbook): Record<string, string> {
  const hashes: Record<string, string> = {};
  for (const difficulty of DIFFICULTIES)
    for (const start of STARTS)
      for (const seed of SEEDS) {
        const r = simulate({ playbook, start, difficulty, seed, seconds: 150 });
        hashes[`${difficulty} ${start} ${seed}`] = createHash("sha1")
          .update(JSON.stringify(r.events)).update(JSON.stringify(r.frames)).update(JSON.stringify(r.summary))
          .digest("hex").slice(0, 12);
      }
  return hashes;
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("tools/golden.ts")) {
  const now = goldenHashes(goldenPlaybook());
  if (process.argv.includes("--write")) {
    writeFileSync(GOLDEN_FILE, `${JSON.stringify({ hashes: now }, null, 2)}\n`);
    console.log(`wrote ${Object.keys(now).length} hashes to ${GOLDEN_FILE}`);
  } else {
    const stored = (JSON.parse(readFileSync(GOLDEN_FILE, "utf8")) as { hashes: Record<string, string> }).hashes;
    const changed = Object.keys(stored).filter((run) => now[run] !== stored[run]);
    console.log(changed.length ? `changed: ${changed.join(", ")}` : `all ${Object.keys(stored).length} runs identical`);
    process.exitCode = changed.length ? 1 : 0;
  }
}
