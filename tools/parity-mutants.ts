// The deliberate engine errors of stage S2b (docs/superpowers/plans/2026-11-24-blood-dk-s2b.md Task 14): each mutant below is
// one wrong rule in the engine, and the Blood DK's parity tests against the AzerothCore reference captures must fail with it
// (the S1b2 review: S1b2 checked five such errors by hand; night report "Spell runner S1b2").
//
// Each mutant runs on a copy of the tree, so the working tree is never written: src/, tests/, tools/, package.json and
// tsconfig.json (src/generated/ included: it is git-ignored, but the tests need it) are copied to a fresh directory under
// os.tmpdir(). In a copy the mutant's one text is replaced in its file, the three parity test files run there (each its own
// `node --test`), and the file is restored from the original text, in a finally, before the copy takes its next mutant. The
// copies are removed at the end, also after a crash or Ctrl+C.
//   node tools/parity-mutants.ts [--only <name part>] [--jobs n]
// Prints one line per mutant and exits non-zero if a mutant survives (every parity test still passes), is broken (its
// replacement does not parse, or a test file does not load), is not caught by a file its `fails` names, or is an expected
// survivor that the tests now catch (the list must say so). A clean baseline run of the three files in each copy comes
// first: if it fails, nothing is measured.
//
// The texts were checked against the source: tests/parity-mutants.test.ts asserts each `find` occurs exactly once in its file.

import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface Mutant {
  name: string;
  file: string;
  find: string;
  replace: string;
  /** The parity test files that must fail with it (each of them). */
  fails: string[];
  /** Set only when the captures cannot see the rule: why. The runner then expects every parity test to pass. */
  expectedSurvivor?: string;
}

export const EXACT = "tests/engine-dk-parity.test.ts", STATS = "tests/engine-dk-parity-stats.test.ts", VIEW = "tests/parity-dk-view.test.ts";
/** The parity test files every mutant runs. */
export const PARITY: readonly string[] = [EXACT, STATS, VIEW];

const RUNES = "src/engine/spells/runes.ts", MELEE = "src/engine/spells/melee.ts", DK = "src/engine/spells/scripts/deathknight.ts", PROCS = "src/engine/spells/procs.ts";

export const MUTANTS: readonly Mutant[] = [
  { name: "rune base cooldown 10 100 ms", file: RUNES, find: "RUNE_BASE_COOLDOWN = 10000", replace: "RUNE_BASE_COOLDOWN = 10100", fails: [EXACT] },
  { name: "the grace's free part 200 ms", file: RUNES, find: "grace < 250 ? 0 : grace - 250", replace: "grace < 250 ? 0 : grace - 200", fails: [EXACT] },
  { name: "no grace after a cooldown", file: RUNES, find: "rune.cycled && inCombatAt(world, rune.readyAt) ? 1 : rune.grace", replace: "rune.cycled && inCombatAt(world, rune.readyAt) ? 0 : rune.grace", fails: [EXACT] },
  { name: "a miss's rune cooldown 1000 ms", file: RUNES, find: "RUNE_MISS_COOLDOWN = 1500", replace: "RUNE_MISS_COOLDOWN = 1000", fails: [EXACT] },
  // The exact file throws at load here: no start power of the replay (DkReplay's #powerStartOf) gives the logged power updates.
  { name: "runic power +1 a rune spell", file: RUNES, find: "Math.trunc(src[3] * RP_INCOME)", replace: "Math.trunc(src[3] * RP_INCOME) + 10", fails: [EXACT, VIEW] },
  { name: "armour's 8.5 as 8.4", file: MELEE, find: "f(f(f(8.5) * level) + 40)", replace: "f(f(f(8.4) * level) + 40)", fails: [EXACT] },
  { name: "glancing up to 33 %", file: MELEE, find: "const reductionMax = levelDiff * 10", replace: "const reductionMax = levelDiff * 11", fails: [EXACT] },
  // playerTable's dodge (melee.ts has a second `dodge -= expertise;` in creatureTable): the text with its line before.
  { name: "expertise twice off the dodge", file: MELEE, find: "if (creature.flagsExtra & NO_DODGE) dodge = 0;\n  else {\n    dodge -= expertise;", replace: "if (creature.flagsExtra & NO_DODGE) dodge = 0;\n  else {\n    dodge -= 2 * expertise;", fails: [STATS] },
  { name: "Heart Strike's disease bonus halved", file: MELEE, find: "else if (f0 & 0x1000000) totalPct = addPct(totalPct, diseasePct(false));", replace: "else if (f0 & 0x1000000) totalPct = addPct(totalPct, diseasePct(true));", fails: [EXACT] },
  { name: "Rune Strike 14 % of the attack power", file: MELEE, find: "f(f(0.15) * totalAttackPower(sheet))", replace: "f(f(0.14) * totalAttackPower(sheet))", fails: [EXACT] },
  { name: "Death Strike heals for one disease more", file: DK, find: "let bp = Math.trunc(count * pctOfMaxHealth", replace: "let bp = Math.trunc((count + 1) * pctOfMaxHealth", fails: [EXACT] },
  { name: "Will of the Necropolis absorbs 1 % more", file: DK, find: "return remaining < minHp ? pctOf(c.damage, absorbPct) : absorb;", replace: "return remaining < minHp ? pctOf(c.damage, absorbPct + 1) : absorb;", fails: [EXACT] },
  // Below the captures' power: the NPC capture holds 40 Spell Deflection rolls, each only deflected or not (8 deflected), and
  // no packet carries the server's parry chance (the update fields are not kept). The engine's parry chance gives 7.4 of 40
  // (18.46 %), the dodge chance 9.7 (24.16 %, σ 2.71): 0.8 σ apart, inside the 4.5 σ band (0–21.8). At 4.5 σ a gap of 5.7
  // points needs about 1 000 NPC spell hits. The rule itself is cited at DK l.2328–2330 (GetUnitParryChance).
  { name: "Spell Deflection on the dodge chance", file: DK, find: "sheet.realParry : 0", replace: "sheet.realDodge : 0", fails: [],
    expectedSurvivor: "40 yes/no rolls in the NPC capture and no server parry chance: 18.5 % against 24.2 % is 0.8 σ apart (about 1 000 hits needed)" },
  { name: "Blade Barrier on one blood slot", file: DK, find: "return runes.runes.every((r) => r.base !== RUNE.BLOOD || r.readyAt > c.ev.at);", replace: "return runes.runes.some((r) => r.base === RUNE.BLOOD && r.readyAt > c.ev.at);", fails: [EXACT] },
  { name: "Death Rune Mastery converts one rune", file: DK, find: "let left = mastery ? 2 : 1;", replace: "let left = mastery ? 1 : 1;", fails: [EXACT] },
  { name: "a dodge taken raises no dodge proc", file: PROCS, find: "r.outcome === \"dodge\" ? HIT.DODGE", replace: "r.outcome === \"dodge\" ? HIT.NORMAL", fails: [EXACT] },
  // creatureTable's parry term (Task 3): the player's parry doubled against a creature's swing.
  { name: "a creature's swing parried at twice the chance", file: MELEE, find: "let parry = sheet.mainHand || sheet.offHand ? Math.trunc(f(f(sheet.realParry) * 100)) : 0;", replace: "let parry = sheet.mainHand || sheet.offHand ? Math.trunc(f(f(sheet.realParry) * 200)) : 0;", fails: [STATS] },
];

/** The mutated text of a file: `find` must occur exactly once. */
export function applyMutant(text: string, m: Mutant): string {
  const n = text.split(m.find).length - 1;
  if (n !== 1) throw new Error(`mutant "${m.name}": ${m.file} holds its text ${n} times, not once`);
  return text.replace(m.find, () => m.replace);
}

/** The run of one test file: whether it passed, its failing tests' names (TAP's `not ok` lines), its output. */
interface FileRun { file: string; passed: boolean; failed: string[]; output: string; timedOut: boolean }

const TIMEOUT_MS = 15 * 60 * 1000;

function runFile(cwd: string, file: string): Promise<FileRun> {
  return new Promise((resolve) => {
    execFile(process.execPath, ["--test", "--test-reporter=tap", file], { cwd, timeout: TIMEOUT_MS, maxBuffer: 256 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      const output = `${stdout}${stderr}`;
      const failed = [...output.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((x) => x[1]!.trim());
      const timedOut = !!err && (err as { killed?: boolean }).killed === true;
      resolve({ file, passed: !err, failed, output, timedOut });
    });
  });
}

const runAll = (cwd: string): Promise<FileRun[]> => Promise.all(PARITY.map((f) => runFile(cwd, f)));

/** A failure that is not a failing assertion: the module did not load or parse. */
const LOAD_ERROR = /SyntaxError|ERR_MODULE_NOT_FOUND|does not provide an export named|ERR_INVALID_TYPESCRIPT_SYNTAX|ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX/;

type Verdict = "killed" | "survived" | "broken" | "miscaught" | "expected survivor" | "expected survivor killed";
interface Result { m: Mutant; verdict: Verdict; runs: FileRun[]; note: string }

function judge(m: Mutant, runs: FileRun[]): Result {
  const failing = runs.filter((r) => !r.passed);
  const loadFail = failing.find((r) => LOAD_ERROR.test(r.output));
  if (loadFail) return { m, verdict: "broken", runs, note: `${loadFail.file} did not load: ${(LOAD_ERROR.exec(loadFail.output) ?? [""])[0]}` };
  if (m.expectedSurvivor !== undefined) {
    return failing.length ? { m, verdict: "expected survivor killed", runs, note: `listed as a survivor (${m.expectedSurvivor}), but ${failing.map((r) => r.file).join(", ")} fail` }
      : { m, verdict: "expected survivor", runs, note: m.expectedSurvivor };
  }
  if (!failing.length) return { m, verdict: "survived", runs, note: "every parity test passes" };
  const missing = m.fails.filter((f) => !failing.some((r) => r.file === f));
  if (missing.length) return { m, verdict: "miscaught", runs, note: `${missing.join(", ")} pass (caught by ${failing.map((r) => r.file).join(", ")})` };
  return { m, verdict: "killed", runs, note: "" };
}

/** A short line of what failed in each failing file: the first failing test names (TAP's nested `not ok` lines). */
function caughtBy(runs: FileRun[]): string {
  return runs.filter((r) => !r.passed).map((r) => {
    const names = r.failed.filter((n) => !n.endsWith(".test.ts"));
    // No failing test of its own: the file threw while it loaded (the replay's own checks run at module level).
    if (!names.length) {
      const error = /^#?\s*(\w*Error: .*)$/m.exec(r.output)?.[1] ?? "no error line";
      return `${r.file.replace("tests/", "")}: threw at load (${error.length > 140 ? `${error.slice(0, 137)}...` : error})`;
    }
    const shown = names.slice(0, 2).map((n) => (n.length > 90 ? `${n.slice(0, 87)}...` : n));
    return `${r.file.replace("tests/", "")}${r.timedOut ? " (timed out)" : ""}: ${names.length} failing${shown.length ? ` (${shown.join("; ")}${names.length > 2 ? "; ..." : ""})` : ""}`;
  }).join(" | ");
}

const COPIED = ["src", "tests", "tools", "package.json", "tsconfig.json"];

function makeCopy(root: string): string {
  const dir = mkdtempSync(join(tmpdir(), "parity-mutants-"));
  for (const p of COPIED) cpSync(join(root, p), join(dir, p), { recursive: true });
  return dir;
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const opt = (name: string): string | undefined => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const only = opt("--only");
  const jobs = Math.max(1, Number(opt("--jobs") ?? 3));
  const root = process.cwd();
  const list = MUTANTS.filter((m) => !only || m.name.includes(only));
  if (!list.length) { console.error(`no mutant matches "${only}"`); return 2; }
  // Every text is checked against the working tree's source before anything runs (read only).
  const originals = new Map<string, string>();
  for (const m of list) {
    if (!originals.has(m.file)) originals.set(m.file, readFileSync(join(root, m.file), "utf8"));
    applyMutant(originals.get(m.file)!, m);
  }
  const copies: string[] = [];
  const cleanup = (): void => { for (const c of copies.splice(0)) rmSync(c, { recursive: true, force: true }); };
  const onSignal = (): void => { cleanup(); process.exit(130); };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  try {
    for (let j = 0; j < Math.min(jobs, list.length); j++) copies.push(makeCopy(root));
    console.log(`${list.length} mutants, ${copies.length} copies under ${tmpdir()}; the baseline first`);
    const baseline = await Promise.all(copies.map(runAll));
    const bad = baseline.flat().filter((r) => !r.passed);
    if (bad.length) {
      console.error(`the baseline fails, so no mutant is measured: ${caughtBy(bad)}`);
      return 1;
    }
    const results: Result[] = [];
    let next = 0;
    const worker = async (copy: string): Promise<void> => {
      for (;;) {
        const m = list[next++];
        if (!m) return;
        const path = join(copy, m.file), original = originals.get(m.file)!;
        const t0 = Date.now();
        let r: Result;
        try {
          writeFileSync(path, applyMutant(original, m));
          r = judge(m, await runAll(copy));
        } finally {
          writeFileSync(path, original);
        }
        results.push(r);
        console.log(`${r.verdict.padEnd(9)} ${m.name} (${((Date.now() - t0) / 1000).toFixed(0)} s)${r.note ? `: ${r.note}` : ""}${r.verdict === "killed" || r.verdict === "miscaught" ? `\n          ${caughtBy(r.runs)}` : ""}`);
      }
    };
    await Promise.all(copies.map(worker));
    const counts = new Map<Verdict, number>();
    for (const r of results) counts.set(r.verdict, (counts.get(r.verdict) ?? 0) + 1);
    console.log(`\n${[...counts].map(([v, n]) => `${n} ${v}`).join(", ")} of ${results.length}`);
    return results.every((r) => r.verdict === "killed" || r.verdict === "expected survivor") ? 0 : 1;
  } finally {
    cleanup();
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
}

if (import.meta.main) process.exitCode = await main();
