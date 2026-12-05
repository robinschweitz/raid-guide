// The deliberate engine errors of stages S2b and S3b (docs/superpowers/plans/2026-11-24-blood-dk-s2b.md Task 14,
// 2026-11-25-resto-druid-s3b.md Task 12): each mutant below is one wrong rule in the engine, and its class's parity tests against the
// AzerothCore reference captures must fail with it (the S1b2 review: S1b2 checked five such errors by hand; night report "Spell runner
// S1b2"). A suite per class: the Blood DK's three files and the Restoration Druid's three (SUITES).
//
// Each mutant runs on a copy of the tree, so the working tree is never written: src/, tests/, tools/, package.json and
// tsconfig.json (src/generated/ included: it is git-ignored, but the tests need it) are copied to a fresh directory under
// os.tmpdir(). In a copy the mutant's one text is replaced in its file, its suite's parity test files run there (each its own
// `node --test`), and the file is restored from the original text, in a finally, before the copy takes its next mutant. The
// copies are removed at the end, also after a crash or Ctrl+C.
//   node tools/parity-mutants.ts [--suite dk|druid|buffs] [--only <name part>] [--jobs n]
// Prints one line per mutant and exits non-zero if a mutant survives (every parity test of its suite still passes), is broken (its
// replacement does not parse, or a test file does not load), is not caught by a file its `fails` names, or is an expected
// survivor that the tests now catch (the list must say so). An expected survivor with `killedBy` also runs that unit test file, which
// must fail. A clean baseline run of the suites measured comes first in each copy:
// if it fails, nothing is measured.
//
// The texts were checked against the source: tests/parity-mutants.test.ts asserts each `find` occurs exactly once in its file.

import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type Suite = "dk" | "druid" | "buffs";

export interface Mutant {
  /** The class whose parity files run it. */
  suite: Suite;
  name: string;
  file: string;
  find: string;
  replace: string;
  /** The parity test files of its suite that must fail with it (each of them). */
  fails: string[];
  /** Set only when the captures cannot see the rule: why. The runner then expects every parity test to pass. */
  expectedSurvivor?: string;
  /**
   * For an expected survivor: the unit test file (not a parity file) that sees the rule the captures cannot. It must fail with the
   * mutant, or the mutant counts as survived.
   */
  killedBy?: string;
}

export const EXACT = "tests/engine-dk-parity.test.ts", STATS = "tests/engine-dk-parity-stats.test.ts", VIEW = "tests/parity-dk-view.test.ts";
export const D_EXACT = "tests/engine-druid-parity.test.ts", D_STATS = "tests/engine-druid-parity-stats.test.ts", D_VIEW = "tests/parity-druid-view.test.ts";
/** The parity test files of each class: a mutant runs its suite's. */
export const B_PARITY = "tests/engine-raid-buffs-parity.test.ts";
export const SUITES: Readonly<Record<Suite, readonly string[]>> = { dk: [EXACT, STATS, VIEW], druid: [D_EXACT, D_STATS, D_VIEW], buffs: [B_PARITY] };

const RUNES = "src/engine/spells/runes.ts", MELEE = "src/engine/spells/melee.ts", DK = "src/engine/spells/scripts/deathknight.ts", PROCS = "src/engine/spells/procs.ts";
const HEAL = "src/engine/spells/heal.ts", DRUID = "src/engine/spells/scripts/druid.ts", CAST = "src/engine/spells/cast.ts", AURAS = "src/engine/spells/auras.ts",
  THREAT = "src/engine/spells/threat.ts", DAMAGE = "src/engine/spells/damage.ts", RUNNER = "src/engine/spells/runner.ts", STACKING = "src/engine/spells/stacking.ts";

export const MUTANTS: readonly Mutant[] = [
  { suite: "dk", name: "rune base cooldown 10 100 ms", file: RUNES, find: "RUNE_BASE_COOLDOWN = 10000", replace: "RUNE_BASE_COOLDOWN = 10100", fails: [EXACT] },
  { suite: "dk", name: "the grace's free part 200 ms", file: RUNES, find: "grace < 250 ? 0 : grace - 250", replace: "grace < 250 ? 0 : grace - 200", fails: [EXACT] },
  { suite: "dk", name: "no grace after a cooldown", file: RUNES, find: "rune.cycled && inCombatAt(world, rune.readyAt) ? 1 : rune.grace", replace: "rune.cycled && inCombatAt(world, rune.readyAt) ? 0 : rune.grace", fails: [EXACT] },
  { suite: "dk", name: "a miss's rune cooldown 1000 ms", file: RUNES, find: "RUNE_MISS_COOLDOWN = 1500", replace: "RUNE_MISS_COOLDOWN = 1000", fails: [EXACT] },
  // The exact file throws at load here: no start power of the replay (DkReplay's #powerStartOf) gives the logged power updates.
  { suite: "dk", name: "runic power +1 a rune spell", file: RUNES, find: "Math.trunc(src[3] * RP_INCOME)", replace: "Math.trunc(src[3] * RP_INCOME) + 10", fails: [EXACT, VIEW] },
  { suite: "dk", name: "armour's 8.5 as 8.4", file: MELEE, find: "f(f(f(8.5) * level) + 40)", replace: "f(f(f(8.4) * level) + 40)", fails: [EXACT] },
  { suite: "dk", name: "glancing up to 33 %", file: MELEE, find: "const reductionMax = levelDiff * 10", replace: "const reductionMax = levelDiff * 11", fails: [EXACT] },
  // playerTable's dodge (melee.ts has a second `dodge -= expertise;` in creatureTable): the text with its line before.
  { suite: "dk", name: "expertise twice off the dodge", file: MELEE, find: "if (creature.flagsExtra & NO_DODGE) dodge = 0;\n  else {\n    dodge -= expertise;", replace: "if (creature.flagsExtra & NO_DODGE) dodge = 0;\n  else {\n    dodge -= 2 * expertise;", fails: [STATS] },
  { suite: "dk", name: "Heart Strike's disease bonus halved", file: MELEE, find: "else if (f0 & 0x1000000) totalPct = addPct(totalPct, diseasePct(false));", replace: "else if (f0 & 0x1000000) totalPct = addPct(totalPct, diseasePct(true));", fails: [EXACT] },
  { suite: "dk", name: "Rune Strike 14 % of the attack power", file: MELEE, find: "f(f(0.15) * totalAttackPower(sheet))", replace: "f(f(0.14) * totalAttackPower(sheet))", fails: [EXACT] },
  { suite: "dk", name: "Death Strike heals for one disease more", file: DK, find: "let bp = Math.trunc(count * pctOfMaxHealth", replace: "let bp = Math.trunc((count + 1) * pctOfMaxHealth", fails: [EXACT] },
  { suite: "dk", name: "Will of the Necropolis absorbs 1 % more", file: DK, find: "return remaining < minHp ? pctOf(c.damage, absorbPct) : absorb;", replace: "return remaining < minHp ? pctOf(c.damage, absorbPct + 1) : absorb;", fails: [EXACT] },
  // Below the captures' power: the NPC capture holds 40 Spell Deflection rolls, each only deflected or not (8 deflected), and
  // no packet carries the server's parry chance (the update fields are not kept). The engine's parry chance gives 7.4 of 40
  // (18.46 %), the dodge chance 9.7 (24.16 %, σ 2.71): 0.8 σ apart, inside the 4.5 σ band (0–21.8). At 4.5 σ a gap of 5.7
  // points needs about 1 000 NPC spell hits. The rule itself is cited at DK l.2328–2330 (GetUnitParryChance).
  { suite: "dk", name: "Spell Deflection on the dodge chance", file: DK, find: "sheet.realParry : 0", replace: "sheet.realDodge : 0", fails: [],
    expectedSurvivor: "40 yes/no rolls in the NPC capture and no server parry chance: 18.5 % against 24.2 % is 0.8 σ apart (about 1 000 hits needed)" },
  { suite: "dk", name: "Blade Barrier on one blood slot", file: DK, find: "return runes.runes.every((r) => r.base !== RUNE.BLOOD || r.readyAt > c.ev.at);", replace: "return runes.runes.some((r) => r.base === RUNE.BLOOD && r.readyAt > c.ev.at);", fails: [EXACT] },
  { suite: "dk", name: "Death Rune Mastery converts one rune", file: DK, find: "let left = mastery ? 2 : 1;", replace: "let left = mastery ? 1 : 1;", fails: [EXACT] },
  { suite: "dk", name: "a dodge taken raises no dodge proc", file: PROCS, find: "r.outcome === \"dodge\" ? HIT.DODGE", replace: "r.outcome === \"dodge\" ? HIT.NORMAL", fails: [EXACT] },
  // creatureTable's parry term (Task 3): the player's parry doubled against a creature's swing.
  { suite: "dk", name: "a creature's swing parried at twice the chance", file: MELEE, find: "let parry = sheet.mainHand || sheet.offHand ? Math.trunc(f(f(sheet.realParry) * 100)) : 0;", replace: "let parry = sheet.mainHand || sheet.offHand ? Math.trunc(f(f(sheet.realParry) * 200)) : 0;", fails: [STATS] },

  // The Restoration Druid (S3b Task 12), against paritydru-raid.json and paritydru-mana.json.
  { suite: "druid", name: "the bloom's bonus for one stack", file: DRUID, find: "heal = healingDone(caster, holder, bloom, 1, heal, undefined, { stack });", replace: "heal = healingDone(caster, holder, bloom, 1, heal, undefined, { stack: 1 });", fails: [D_EXACT] },
  { suite: "druid", name: "the bloom gives the whole base cost back", file: DRUID, find: "caster.sheet!.baseMana * stack) / 100) / 2);", replace: "caster.sheet!.baseMana * stack) / 100));", fails: [D_EXACT] },
  // applyAura's speed: auras.ts has the same `const speed` line three times (auraDurations, applyAura, the refresh), so the text holds
  // the comment line before it.
  { suite: "druid", name: "haste on HoT ticks", file: AURAS, find: "  // UNIT_MOD_CAST_SPEED, as int32.\n  const speed = hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC) ? castSpeedOf(caster) : undefined;", replace: "  // UNIT_MOD_CAST_SPEED, as int32.\n  const speed = castSpeedOf(caster);", fails: [D_EXACT] },
  { suite: "druid", name: "heal threat on the healer's enemies, not the target's", file: CAST, find: "u.threat[assisted.id] !== undefined", replace: "u.threat[assistant.id] !== undefined", fails: [D_EXACT] },
  { suite: "druid", name: "a direct heal's threat at 1 × the heal", file: CAST, find: "forwardAssistThreat(world, healer, target, f(f(gain * 0.5)", replace: "forwardAssistThreat(world, healer, target, f(f(gain * 1)", fails: [D_EXACT] },
  { suite: "druid", name: "SpellLevel threat not split over the targets", file: THREAT, find: "threat = f(threat / targets.length);", replace: "threat = f(threat);", fails: [D_EXACT] },
  { suite: "druid", name: "Wild Growth's decay from 7 %", file: DRUID, find: "const bonus = f(6 - reduction);", replace: "const bonus = f(7 - reduction);", fails: [D_EXACT] },
  { suite: "druid", name: "Wild Growth's glyph ignored", file: DRUID, find: "holds(caster, GLYPH_OF_WILD_GROWTH) ? 6 : 5", replace: "holds(caster, GLYPH_OF_WILD_GROWTH) ? 5 : 5", fails: [D_EXACT] },
  { suite: "druid", name: "Tranquility on the raid, not the group", file: CAST, find: "isValidAssistTarget(world, caster, u) && isInPartyWith(caster, u)\n", replace: "isValidAssistTarget(world, caster, u)\n", fails: [D_EXACT] },
  { suite: "druid", name: "Nourish × 1.25 with a HoT", file: HEAL, find: "mod = f(mod * f(1.2));", replace: "mod = f(mod * f(1.25));", fails: [D_EXACT] },
  { suite: "druid", name: "Nourish's glyph counts one HoT more", file: DRUID, find: "addPct(heal, glyph.amount * count, true)", replace: "addPct(heal, glyph.amount * (count + 1), true)", fails: [D_EXACT] },
  { suite: "druid", name: "Swiftmend takes 5 Rejuvenation ticks", file: HEAL, find: "REJUVENATION_FLAG ? 4 : 6", replace: "REJUVENATION_FLAG ? 5 : 6", fails: [D_EXACT] },
  // healingTaken's (heal.ts has the same filter in modelHealingTaken, after its own `let mod`): the text with its line before.
  { suite: "druid", name: "the Tree aura ignored on healing taken", file: HEAL, find: "  let mod = f(1);\n  const pcts = held.filter((e) => e.aura === MOD_HEALING_PCT).map((e) => e.amount);", replace: "  let mod = f(1);\n  const pcts = held.filter((e) => e.aura === MOD_HEALING_PCT && e.spell !== 34123).map((e) => e.amount);", fails: [D_EXACT] },
  { suite: "druid", name: "a heal crit +100 %", file: HEAL, find: "? heal : Math.trunc(heal / 2);", replace: "? heal : heal;", fails: [D_EXACT] },
  { suite: "druid", name: "the five-second rule 4 500 ms", file: RUNNER, find: "now - state.lastSpend < 5000 ?", replace: "now - state.lastSpend < 4500 ?", fails: [D_EXACT] },
  // powerCostOf's mana share (the health share's line after it makes the text unique).
  { suite: "druid", name: "the base-mana share of a cost over 90", file: DAMAGE, find: "* spell.cast.manaCostPct) / 100));\n  if (spell.cast.manaCostPct && spell.cast.powerType === POWER.HEALTH)", replace: "* spell.cast.manaCostPct) / 90));\n  if (spell.cast.manaCostPct && spell.cast.powerType === POWER.HEALTH)", fails: [D_EXACT] },
  { suite: "druid", name: "Innervate over 9 ticks", file: DRUID, find: "return Math.trunc(pctOf(caster.sheet.baseMana, amount) / totalTicks);", replace: "return Math.trunc(pctOf(caster.sheet.baseMana, amount) / (totalTicks - 1));", fails: [D_EXACT] },
  // The chance procs the replay draws NO for (tests/parity-druid-view.ts's head): only the statistics see their rates.
  { suite: "druid", name: "Revitalize at 30 %", file: DRUID, find: "if (!(c.amount(0) > range(unitRng(c.world, c.holder), 0, 99))) return \"prevent\";", replace: "if (!(c.amount(0) * 2 > range(unitRng(c.world, c.holder), 0, 99))) return \"prevent\";", fails: [D_STATS] },
  { suite: "druid", name: "Omen of Clarity at 7 procs a minute", file: PROCS, find: "let ppm = f(entry.ppm);", replace: "let ppm = f(aura === 16864 ? 7 : entry.ppm);", fails: [D_STATS] },
  // Living Seed's proc entry asks for a crit (spell_proc l.123: HitMask 2); the canSpellTriggerProcOnEvent hit check waived for its
  // entry alone (family 7, mask 0x60 and 0x2000002).
  { suite: "druid", name: "Living Seed on every heal", file: PROCS, find: "if (!(ev.hitMask & hitMask)) return false;", replace: "if (!(ev.hitMask & hitMask) && !(entry.family === 7 && entry.familyMask[0] === 96)) return false;", fails: [D_EXACT] },
  // The S3c2 finding (night report "Wild Growth at its target"): without 63's TARGET_FLAG_UNIT (SI l.276) the runner drops Wild Growth's
  // unit target and centres it on the caster. The raid capture cannot see it: at each of its 22 Wild Growths every member stood within
  // 6.8 yd of Paritydru (its 17 position records, one per round), inside the 15 yd radius around him and around any target, so both
  // centres give the same six; and the replay hands the go's first hit to selectTargets and launch itself, not planCast's target.
  { suite: "druid", name: "Wild Growth centred on the caster", file: CAST, find: "[63, TF.UNIT], ", replace: "", fails: [],
    expectedSurvivor: "every member within 6.8 yd of Paritydru at all 22 captured Wild Growths: the caster's and the target's 15 yd give the same six",
    killedBy: "tests/engine-druid-wild-growth.test.ts" },
  // S5b Task 33: the stack rules against the buffed Valdris (tests/fixtures/spells/valdris-buffs.json).
  { suite: "buffs", name: "rule 3 summed (the same-effect groups not counted once)", file: STACKING, find: "for (const a of splitGroups(effects, (x) => { sum += x; })) sum += a;", replace: "for (const e of effects) sum += e.amount;", fails: [B_PARITY] },
  { suite: "buffs", name: "rule 4 summed (the highest exclusive keeps both)", file: STACKING, find: "return diff > 0 ? \"remove\" : diff < 0 ? \"refuse\" : \"keep\";", replace: "return \"keep\";", fails: [B_PARITY] },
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

const runSuite = (cwd: string, suite: Suite): Promise<FileRun[]> => Promise.all(SUITES[suite].map((f) => runFile(cwd, f)));

/** A failure that is not a failing assertion: the module did not load or parse. */
const LOAD_ERROR = /SyntaxError|ERR_MODULE_NOT_FOUND|does not provide an export named|ERR_INVALID_TYPESCRIPT_SYNTAX|ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX/;

type Verdict = "killed" | "survived" | "broken" | "miscaught" | "expected survivor" | "expected survivor killed";
interface Result { m: Mutant; verdict: Verdict; runs: FileRun[]; note: string }

function judge(m: Mutant, runs: FileRun[], unit?: FileRun): Result {
  const failing = runs.filter((r) => !r.passed);
  const loadFail = [...failing, ...(unit && !unit.passed ? [unit] : [])].find((r) => LOAD_ERROR.test(r.output));
  if (loadFail) return { m, verdict: "broken", runs, note: `${loadFail.file} did not load: ${(LOAD_ERROR.exec(loadFail.output) ?? [""])[0]}` };
  if (m.expectedSurvivor !== undefined) {
    if (failing.length) return { m, verdict: "expected survivor killed", runs, note: `listed as a survivor (${m.expectedSurvivor}), but ${failing.map((r) => r.file).join(", ")} fail` };
    if (unit?.passed) return { m, verdict: "survived", runs, note: `${unit.file} passes as well (its killedBy)` };
    return { m, verdict: "expected survivor", runs, note: `${m.expectedSurvivor}${unit ? `; ${unit.file} fails (${unit.failed.filter((n) => !n.endsWith(".test.ts")).length} failing)` : ""}` };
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
  const suite = opt("--suite");
  if (suite !== undefined && !(suite in SUITES)) { console.error(`no suite "${suite}" (${Object.keys(SUITES).join(", ")})`); return 2; }
  const jobs = Math.max(1, Number(opt("--jobs") ?? 3));
  const root = process.cwd();
  const list = MUTANTS.filter((m) => (!suite || m.suite === suite) && (!only || m.name.includes(only)));
  if (!list.length) { console.error(`no mutant matches${suite ? ` suite "${suite}"` : ""}${only ? ` "${only}"` : ""}`); return 2; }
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
    const suites = [...new Set(list.map((m) => m.suite))];
    console.log(`${list.length} mutants (${suites.map((x) => `${x} ${list.filter((m) => m.suite === x).length}`).join(", ")}), ${copies.length} copies under ${tmpdir()}; the baseline first`);
    // The baseline: every suite measured, in each copy, one suite after the other (each suite's files in parallel).
    const baseline = await Promise.all(copies.map(async (copy) => { const runs: FileRun[] = []; for (const x of suites) runs.push(...await runSuite(copy, x)); return runs; }));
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
          const [suiteRuns, unit] = await Promise.all([runSuite(copy, m.suite), m.killedBy ? runFile(copy, m.killedBy) : Promise.resolve(undefined)]);
          r = judge(m, suiteRuns, unit);
        } finally {
          writeFileSync(path, original);
        }
        results.push(r);
        console.log(`${r.verdict.padEnd(9)} [${m.suite}] ${m.name} (${((Date.now() - t0) / 1000).toFixed(0)} s)${r.note ? `: ${r.note}` : ""}${r.verdict === "killed" || r.verdict === "miscaught" ? `\n          ${caughtBy(r.runs)}` : ""}`);
      }
    };
    await Promise.all(copies.map(worker));
    console.log("");
    for (const x of suites) {
      const mine = results.filter((r) => r.m.suite === x), counts = new Map<Verdict, number>();
      for (const r of mine) counts.set(r.verdict, (counts.get(r.verdict) ?? 0) + 1);
      console.log(`${x}: ${[...counts].map(([v, n]) => `${n} ${v}`).join(", ")} of ${mine.length}`);
    }
    return results.every((r) => r.verdict === "killed" || r.verdict === "expected survivor") ? 0 : 1;
  } finally {
    cleanup();
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
}

if (import.meta.main) process.exitCode = await main();
