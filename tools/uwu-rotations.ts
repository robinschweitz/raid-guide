// What Rising Gods players cast, by spec (the bot rotations' check against real play, owner 13 Dec 2026: "nichts raten"). Reads only
// data/uwu-cache/ (filled by tools/uwu-fetch.ts): the kills of the fixtures' evenings (tests/fixtures/uwu/<boss>/, main and calibration),
// the /top lists that name each player's spec, and each player's own events (POST casts, the timeline page's query).
//
//   node tools/uwu-rotations.ts [spec ...] [--top <fraction>] [--boss <slug>] [--json <file>]
//       spec: a KITS key (warlock:ranged) or all; --top 0.5 keeps the upper half of each spec's players by damage per second
//       (healers: all); --boss one boss's kills (deathbringer-saurfang: one target, the cleanest rotation); --json writes the table.
//
// A cast is a SPELL_CAST_SUCCESS of the player, or a SPELL_CAST_START for a spell the log gives no success for (a spell with a cast time:
// 3.3.5's log writes its start; its success only for some). The rate is casts per minute of the kill; each spell's figure is the median
// over the players, with the quartiles. The spec comes from /top's code: class index × 4 + tree (the classes in alphabetical order, the
// trees in talent order; 0 is "no spec"). uwu-logs' Feral holds cat and bear: a player who casts Maul or Lacerate is a bear.

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

const CACHE = "data/uwu-cache";
const SERVER = "Rising-Gods";
const BOSSES: Record<string, string> = { "lord-marrowgar": "Lord Marrowgar", "lady-deathwhisper": "Lady Deathwhisper", "deathbringer-saurfang": "Deathbringer Saurfang", festergut: "Festergut", rotface: "Rotface", "professor-putricide": "Professor Putricide", "blood-prince-council": "Blood Prince Council", "blood-queen-lanathel": "Blood-Queen Lana'thel" };
const MODES = ["10N", "10H", "25N", "25H"];

const CLASSES = ["deathknight", "druid", "hunter", "mage", "paladin", "priest", "rogue", "shaman", "warlock", "warrior"];
/** uwu-logs' tree (1–3) of each class, as our KITS key; a tree we have no kit for is absent. */
const TREES: Record<string, Record<number, string>> = {
  deathknight: { 1: "deathknight:tank", 2: "deathknight:melee", 3: "deathknight:melee:unholy" },
  druid: { 1: "druid:ranged", 2: "druid:melee", 3: "druid:healer" },
  hunter: { 1: "hunter:hunter:beast-mastery", 2: "hunter:hunter", 3: "hunter:hunter:survival" },
  mage: { 1: "mage:ranged:arcane", 2: "mage:ranged", 3: "mage:ranged:frost" },
  paladin: { 1: "paladin:healer", 2: "paladin:tank", 3: "paladin:melee" },
  priest: { 1: "priest:healer", 2: "priest:healer:holy", 3: "priest:ranged" },
  rogue: { 1: "rogue:melee:assassination", 2: "rogue:melee", 3: "rogue:melee:subtlety" },
  shaman: { 1: "shaman:ranged", 2: "shaman:melee", 3: "shaman:healer" },
  warlock: { 1: "warlock:ranged", 2: "warlock:ranged:demonology", 3: "warlock:ranged:destruction" },
  warrior: { 1: "warrior:melee:arms", 2: "warrior:melee", 3: "warrior:tank" },
};
const BEAR = new Set([48480, 48568, 48564, 48562]); // Maul, Lacerate, Mangle (Bear), Swipe (Bear): rank 10 / 3 / 5 / 8
const HEALERS = new Set(["druid:healer", "paladin:healer", "priest:healer", "shaman:healer"]);

const keyOf = (path: string, body: unknown): string => join(CACHE, createHash("sha1").update(path + JSON.stringify(body)).digest("hex") + ".json");
const cached = <T>(path: string, body: unknown): T | null => {
  const file = keyOf(path, body);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : null;
};

type TopRow = [string, number, string, string, number, number, number, unknown];
export type Event = [number, string, string, string, string, string];
export interface Casts { DATA: Record<string, Event[]>; SPELLS: Record<string, { name: string }>; RDURATION: string }

/** The fixtures' evenings (the report's hash, tools/uwu-fetch.ts) by boss and mode. */
function evenings(): Set<string> {
  const out = new Set<string>();
  for (const slug of Object.keys(BOSSES)) for (const dir of [join("tests/fixtures/uwu", slug), join("tests/fixtures/uwu", slug, "calibration")]) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
      const src = (JSON.parse(readFileSync(join(dir, f), "utf8")) as { source: { evening: string; boss: string; mode: string } }).source;
      out.add(`${src.boss}|${src.mode}|${src.evening}`);
    }
  }
  return out;
}

export interface PlayerRow { spec: string; boss: string; mode: string; minutes: number; dps: number; casts: Record<number, number> }
export interface SpellFigure { spell: number; name: string; players: number; median: number; low: number; high: number }
export interface SpecTable { spec: string; players: number; fights: number; spells: SpellFigure[] }

/** A player of a fixture's kill: /top's row (spec code, damage) and the player's own events (the casts query), when cached. */
export interface KillPlayer { name: string; cls: string; tree: number; spec: string | undefined; seconds: number; useful: number; answer: Casts | null }
export interface Kill { slug: string; boss: string; mode: string; report: string; seconds: number; players: KillPlayer[] }

/**
 * Every kill of the fixtures' evenings (the boss's last Kill slice of the report) with all its players from /top, in /top's order. The
 * spec is our KITS key (uwu-logs' Feral player who casts a bear's spell is druid:tank), undefined for a tree we have no kit for.
 */
export function kills(only?: string): Kill[] {
  const wanted = evenings();
  const out: Kill[] = [];
  for (const [slug, boss] of Object.entries(BOSSES).filter(([s]) => !only || s === only)) for (const mode of MODES) {
    const top = cached<TopRow[]>("/top", { server: SERVER, boss, mode, best_only: false, class_i: "-1", spec_i: "-1", sort_by: "head-date", limit: 10000, externals: false });
    if (!top) continue;
    const byReport = new Map<string, TopRow[]>();
    for (const row of top) byReport.set(row[0], [...(byReport.get(row[0]) ?? []), row]);
    for (const [stamp, list] of byReport) {
      const report = `${stamp}--${SERVER}`;
      const evening = createHash("sha1").update(report).digest("hex").slice(0, 10);
      if (!wanted.has(`${slug}|${mode}|${evening}`)) continue;
      const slices = cached<string[]>(`/reports/${report}/report_slices/`, { boss: slug });
      const kill = slices?.map((s, i) => [s, i] as const).filter(([s]) => s.endsWith("Kill")).at(-1);
      if (!kill) continue;
      const players: KillPlayer[] = [];
      for (const [, duration, , name, useful, , code] of list) {
        const cls = CLASSES[Math.floor(code / 4)] ?? "?", tree = code % 4;
        const answer = cached<Casts>(`/reports/${report}/casts/`, { name, boss: slug, attempt: String(kill[1]) });
        let spec = TREES[cls]?.[tree];
        if (spec === "druid:melee" && answer && Object.entries(answer.DATA ?? {}).some(([s, l]) => BEAR.has(Number(s)) && l.some((e) => e[2] === name && (e[1] === "SPELL_CAST_SUCCESS" || e[1] === "SPELL_CAST_START")))) spec = "druid:tank";
        players.push({ name, cls, tree, spec, seconds: duration, useful, answer });
      }
      out.push({ slug, boss, mode, report, seconds: Math.max(...list.map((r) => r[1])), players });
    }
  }
  return out;
}

/** Every player of the fixtures' kills with a spec we have a kit for: their casts by spell. */
export function players(only?: string): { rows: PlayerRow[]; names: Map<number, string> } {
  const rows: PlayerRow[] = [];
  const names = new Map<number, string>();
  for (const k of kills(only)) for (const { name, spec: kitSpec, seconds, useful, answer } of k.players) {
    const spec = kitSpec;
    if (!spec || !answer) continue;
    const success = new Map<number, number>(), start = new Map<number, number>();
    for (const [id, list] of Object.entries(answer.DATA ?? {})) for (const [, ev, src] of list) {
      if (src !== name) continue;
      const spell = Number(id);
      if (ev === "SPELL_CAST_SUCCESS") success.set(spell, (success.get(spell) ?? 0) + 1);
      else if (ev === "SPELL_CAST_START") start.set(spell, (start.get(spell) ?? 0) + 1);
      const n = answer.SPELLS?.[id]?.name;
      if (n && !names.has(spell)) names.set(spell, n);
    }
    const casts: Record<number, number> = {};
    for (const spell of new Set([...success.keys(), ...start.keys()])) casts[spell] = success.get(spell) ?? start.get(spell)!;
    if (!Object.keys(casts).length) continue;
    rows.push({ spec, boss: k.slug, mode: k.mode, minutes: seconds / 60, dps: useful / seconds, casts });
  }
  return { rows, names };
}

const quantile = (sorted: number[], q: number): number => {
  if (!sorted.length) return 0;
  const at = (sorted.length - 1) * q, lo = Math.floor(at), hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
};

/** Each spec's spells: casts per minute, the median and quartiles over its players (the upper `top` fraction by damage for a damage spec). */
export function tables(rows: readonly PlayerRow[], names: ReadonlyMap<number, string>, top = 1): SpecTable[] {
  const out: SpecTable[] = [];
  for (const spec of [...new Set(rows.map((r) => r.spec))].sort()) {
    let list = rows.filter((r) => r.spec === spec);
    if (!HEALERS.has(spec) && top < 1) list = [...list].sort((a, b) => b.dps - a.dps).slice(0, Math.max(1, Math.round(list.length * top)));
    const spells = new Set(list.flatMap((r) => Object.keys(r.casts).map(Number)));
    const figures: SpellFigure[] = [];
    for (const spell of spells) {
      const rates = list.map((r) => (r.casts[spell] ?? 0) / r.minutes).sort((a, b) => a - b);
      const users = list.filter((r) => r.casts[spell]).length;
      // A spell fewer than a quarter of the players cast is someone's habit, not the spec's play.
      if (users < list.length / 4) continue;
      figures.push({ spell, name: names.get(spell) ?? "?", players: users, median: quantile(rates, 0.5), low: quantile(rates, 0.25), high: quantile(rates, 0.75) });
    }
    figures.sort((a, b) => b.median - a.median || a.spell - b.spell);
    out.push({ spec, players: list.length, fights: new Set(list.map((r) => `${r.boss}|${r.mode}|${r.minutes}`)).size, spells: figures });
  }
  return out;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const flag = (f: string): string | undefined => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
  const top = Number(flag("--top") ?? 1), json = flag("--json"), boss = flag("--boss");
  const specs = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
  const { rows, names } = players(boss);
  const all = tables(rows, names, top).filter((t) => !specs.length || specs.includes("all") || specs.includes(t.spec));
  for (const t of all) {
    console.log(`\n${t.spec}: ${t.players} players, ${t.fights} kills (casts per minute: median, quartiles; players who cast it)`);
    for (const f of t.spells) console.log(`  ${String(f.spell).padStart(6)} ${f.name.padEnd(34)} ${f.median.toFixed(2).padStart(6)}  ${f.low.toFixed(2)}–${f.high.toFixed(2)}  (${f.players})`);
  }
  if (json) writeFileSync(json, JSON.stringify(all, null, 1));
}
