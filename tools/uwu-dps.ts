// The damage dealers' side of Saurfang, Rising Gods' kills against the engine's runs (17 Dec 2026: why our raid does about half
// Rising Gods' damage on the boss). Offline: the logs side reads data/uwu-cache only (tools/uwu-fetch.ts fills it).
//
//   node tools/uwu-dps.ts [spec ...] [--modes 10N,10H] [--difficulty 10n] [--seeds 1-5] [--profile rising-gods] [--seconds 600]
//       spec: a KITS key (mage:ranged) or none for every damage spec of the default raid; a spec the raid lacks plays in it as the
//       start page puts it in (raid.ts withStandIn), in runs of its own
//   node tools/uwu-dps.ts --debuffs [--modes ...] [--seeds ...]
//       the boss's debuffs and the raid's composition only
//
// Each spec: its damage to the boss a second (its own, without pets: the logs' answers hold no pet rows), Rising Gods' median and
// quartiles over the players of that spec in the chosen modes' Saurfang kills, ours over the seeds (to the end of the fight, as the
// logs' kills; a run that wipes counts to its last second). Then each spell's figures on the boss, pooled over the players (logs) or
// seeds (ours): casts a minute (SPELL_CAST_SUCCESS, or SPELL_CAST_START for a spell the log gives no success for; ours: the stream's
// `cast` with a cast time, else its `spell`), hits a minute, crit rate, the mean non-crit and crit (amount + absorbed, so a shield on
// the boss does not lower it), misses (MISSED rows: miss, dodge, parry, resist; a dodge or parry of the boss), its share of the
// spec's boss damage. Then its debuffs' uptime on the boss (auras on the boss the player owns), its idle time (idle below), and the
// buffs on the player (logs: the share of
// players with the aura at any time in the kill, the median uptime of those who had it; a buff put up before the log's window and
// never refreshed is invisible there; ours: aura and `received` events).
//
// The boss: "Deathbringer Saurfang" / "Todesbringer Saurfang" (the uploader's client), our boss unit. Times from the pull (logs: t 0;
// ours: summary.engaged).

import { readFileSync } from "node:fs";
import { kills, type Casts, type Event, type Kill } from "./uwu-rotations.ts";
import { specKeyOf } from "../src/engine/character/specs.ts";

const BOSS_NAMES = new Set(["Deathbringer Saurfang", "Todesbringer Saurfang"]);
/** The default raid's damage specs (raid.ts DEFAULT_RAID: Kalexand, Yegos, Naraya, Almaamanar, Ocnan, Teresa). */
const DAMAGE_SPECS = ["deathknight:melee", "druid:ranged", "shaman:ranged", "mage:ranged", "hunter:hunter", "rogue:melee"];

export interface SpellStat { casts: number; hits: number; crits: number; misses: number; dmg: number; nonCrit: number; crit: number; ticks: number }
/** One player's fight (a log player in a kill, or one seed's bot). */
export interface PlayerFight {
  spec: string; label: string; seconds: number; bossDamage: number;
  spells: Map<number, SpellStat>;
  /** ms each debuff the player owns was on the boss. */
  debuffs: Map<number, number>;
  /** ms each aura was on the player (from the pull to the end). */
  buffs: Map<number, number>;
  idleMs: number;
}

const num = (s: string | undefined): number => Number(s) || 0;
const stat = (m: Map<number, SpellStat>, spell: number): SpellStat => {
  let s = m.get(spell);
  if (!s) m.set(spell, (s = { casts: 0, hits: 0, crits: 0, misses: 0, dmg: 0, nonCrit: 0, crit: 0, ticks: 0 }));
  return s;
};

/** The intervals of an aura from its events (on/off in time order), clipped to [0, end]; an aura whose first event is not an application was on from before. */
function uptime(events: { t: number; on: boolean }[], end: number): number {
  let total = 0, since: number | null = null, first = true;
  for (const { t, on } of events) {
    if (first && !on) since = -Infinity;
    first = false;
    if (on && since === null) since = t;
    else if (!on && since !== null) { total += Math.max(0, Math.min(t, end) - Math.max(since, 0)); since = null; }
  }
  if (since !== null) total += Math.max(0, end - Math.max(since, 0));
  return total;
}

/**
 * The idle time of a list of own casts (time, and whether it is a cast's start): the gap to the next cast past 1.5 s after an instant
 * (a global cooldown) or past 3 s after a cast's start (the logs give no cast's end: their 3.3.5 rows hold its start only), from the
 * pull to the end. A rough measure of time with nothing cast, the same on both sides.
 */
function idle(casts: { t: number; start: boolean }[], end: number): number {
  const ts = casts.filter((c) => c.t >= 0 && c.t <= end).sort((a, b) => a.t - b.t);
  let free = 0, sum = 0;
  for (const c of ts) { sum += Math.max(0, c.t - free); free = Math.max(free, c.t + (c.start ? 3000 : 1500)); }
  return sum + Math.max(0, end - free);
}

/** One log player's fight from its answer. */
export function fightOfAnswer(spec: string, label: string, name: string, seconds: number, answer: Casts): PlayerFight {
  const end = seconds * 1000;
  const f: PlayerFight = { spec, label, seconds, bossDamage: 0, spells: new Map(), debuffs: new Map(), buffs: new Map(), idleMs: 0 };
  const rows = Object.entries(answer.DATA).flatMap(([spell, list]) => list.map((e) => [Number(spell), e] as const)).sort((a, b) => a[1][0] - b[1][0]);
  const success = new Set<number>();
  for (const [spell, e] of rows) if (e[1] === "SPELL_CAST_SUCCESS" && e[2] === name) success.add(spell);
  const castTimes: { t: number; start: boolean }[] = [];
  const debuffEv = new Map<number, { t: number; on: boolean }[]>(), buffEv = new Map<number, { t: number; on: boolean }[]>();
  for (const [spell, [t, ev, src, dst, , fields]] of rows) {
    const x = fields.split(",");
    if (src === name && (ev === "SPELL_CAST_SUCCESS" || (ev === "SPELL_CAST_START" && !success.has(spell)))) {
      if (t >= 0 && t <= end) stat(f.spells, spell).casts++;
      castTimes.push({ t, start: ev === "SPELL_CAST_START" });
    }
    if (src === name && BOSS_NAMES.has(dst) && t >= 0 && t <= end) {
      if (/_DAMAGE$/.test(ev)) {
        const amount = num(x[1]) + num(x[6]);
        const s = stat(f.spells, spell);
        s.hits++; s.dmg += amount; f.bossDamage += amount;
        if (ev === "SPELL_PERIODIC_DAMAGE") s.ticks++;
        if (x[7] === "1") { s.crits++; s.crit += amount; } else s.nonCrit += amount;
      } else if (/_MISSED$/.test(ev) && x[1] !== "ABSORB") stat(f.spells, spell).misses++;
    }
    if (ev.startsWith("SPELL_AURA_") && !ev.endsWith("_DOSE") || ev === "SPELL_AURA_APPLIED_DOSE") {
      const on = ev !== "SPELL_AURA_REMOVED";
      if (src === name && BOSS_NAMES.has(dst)) debuffEv.set(spell, [...(debuffEv.get(spell) ?? []), { t, on }]);
      if (dst === name) buffEv.set(spell, [...(buffEv.get(spell) ?? []), { t, on }]);
    }
  }
  for (const [spell, list] of debuffEv) f.debuffs.set(spell, uptime(list, end));
  for (const [spell, list] of buffEv) { const u = uptime(list, end); if (u > 0) f.buffs.set(spell, u); }
  f.idleMs = idle(castTimes, end);
  return f;
}

/** The boss's debuffs in a kill: the union of every cached answer's aura rows on the boss (each aura's uptime, any owner). */
export function killDebuffs(kill: Kill): Map<number, number> {
  const end = kill.seconds * 1000;
  const ev = new Map<string, { spell: number; list: Map<string, { t: number; on: boolean }> }>();
  for (const p of kill.players) {
    if (!p.answer) continue;
    for (const [id, list] of Object.entries(p.answer.DATA)) for (const [t, e, src, dst] of list as Event[]) {
      if (!BOSS_NAMES.has(dst) || !e.startsWith("SPELL_AURA_")) continue;
      const key = `${id}|${src}`;
      const v = ev.get(key) ?? { spell: Number(id), list: new Map() };
      v.list.set(`${t}|${e}`, { t, on: e !== "SPELL_AURA_REMOVED" });
      ev.set(key, v);
    }
  }
  const out = new Map<number, number>();
  // Each owner's own intervals, then the spell's best owner (two warriors' Sunder Armor: the debuff is up while either's is).
  for (const { spell, list } of ev.values()) {
    const u = uptime([...list.values()].sort((a, b) => a.t - b.t), end);
    out.set(spell, Math.max(out.get(spell) ?? 0, u));
  }
  return out;
}

export interface EngineRun { seed: number; seconds: number; players: PlayerFight[]; debuffs: Map<number, number>; raid: string[] }

/** The engine's runs: the owner's playbook, the default raid (with `standIn` in it, a spec it lacks); each damage member's fight. */
export async function engineRuns(difficulty: string, profile: string, seeds: number[], seconds: number, standIn?: string): Promise<EngineRun[]> {
  const { simulate } = await import("../src/engine/recording.ts");
  const { KITS } = await import("../src/engine/character/specs.ts");
  const book = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8"));
  if (standIn) {
    const { DEFAULT_RAID, withStandIn } = await import("../src/engine/raid.ts");
    const [cls, role, spec] = standIn.split(":") as [string, never, string | undefined];
    book.raid = withStandIn(book.raid ?? DEFAULT_RAID, cls, role, spec);
  }
  const out: EngineRun[] = [];
  for (const seed of seeds) {
    const r = simulate({ consumables: profile === "rising-gods", profile: profile as never, playbook: book, seed, start: "pull", difficulty: difficulty as never, seconds, toEnd: true });
    const z = r.summary.engaged ?? 0;
    const units = r.frames[0]!.units;
    const bossId = units.find((u) => u.kind === "boss")!.id;
    const members = (book.raid ?? (await import("../src/engine/raid.ts")).DEFAULT_RAID) as { name: string; cls: string; role: string; spec?: string }[];
    const specOf = new Map<number, string>();
    for (const u of units) { const m = members.find((x) => x.name === u.name); if (m) specOf.set(u.id, specKeyOf(m)); }
    // The end: the boss's death, else the run's last second.
    const bossDeath = r.events.find((e) => e.e === "death" && e.unit === bossId);
    const endMs = (bossDeath ? bossDeath.t : r.seconds * 1000) - z;
    const t = (ms: number): number => ms - z;
    const fights = new Map<number, PlayerFight>();
    const castTimes = new Map<number, { t: number; start: boolean }[]>();
    const casted = new Set<string>();
    const auraEv = new Map<string, { t: number; on: boolean }[]>();
    const debuffEv = new Map<string, { t: number; on: boolean }[]>();
    for (const [id, spec] of specOf) fights.set(id, { spec, label: `seed ${seed}`, seconds: endMs / 1000, bossDamage: 0, spells: new Map(), debuffs: new Map(), buffs: new Map(), idleMs: 0 });
    for (const e of r.events) if (e.e === "cast" && e.ms > 0) casted.add(`${e.unit}|${e.spell}`);
    for (const e of r.events) {
      const tt = t(e.t);
      if (e.e === "cast" || e.e === "spell") {
        const f = fights.get(e.unit);
        const kit = KITS[specOf.get(e.unit) ?? ""] ?? [];
        if (!f || !kit.includes(e.spell)) continue;
        if ((e.e === "cast" && e.ms > 0) || (e.e === "spell" && !casted.has(`${e.unit}|${e.spell}`))) {
          if (tt >= 0 && tt <= endMs) stat(f.spells, e.spell).casts++;
          castTimes.set(e.unit, [...(castTimes.get(e.unit) ?? []), { t: tt, start: e.e === "cast" }]);
        }
      } else if (e.e === "damage" && e.unit === bossId && tt >= 0 && tt <= endMs) {
        const f = fights.get(e.source);
        if (!f) continue;
        const amount = e.amount + (e.absorbed ?? 0);
        const s = stat(f.spells, e.spell);
        s.hits++; s.dmg += amount; f.bossDamage += amount;
        if (e.tick) s.ticks++;
        if (e.crit) { s.crits++; s.crit += amount; } else s.nonCrit += amount;
      } else if (e.e === "miss" && e.unit === bossId && tt >= 0 && tt <= endMs) {
        const f = fights.get(e.source);
        if (f) stat(f.spells, e.spell).misses++;
      } else if (e.e === "aura") {
        if (e.unit === bossId) {
          const k = `${e.spell}|${e.source}`;
          debuffEv.set(k, [...(debuffEv.get(k) ?? []), { t: tt, on: e.on }]);
        } else if (fights.has(e.unit)) {
          const k = `${e.unit}|${e.spell}`;
          auraEv.set(k, [...(auraEv.get(k) ?? []), { t: tt, on: e.on }]);
        }
      } else if (e.e === "received") {
        if (e.unit === bossId) {
          const k = `${e.spell}|r${e.from ?? 0}`;
          debuffEv.set(k, [...(debuffEv.get(k) ?? []), { t: tt, on: e.on }]);
        } else if (fights.has(e.unit)) {
          const k = `${e.unit}|${e.spell}`;
          auraEv.set(k, [...(auraEv.get(k) ?? []), { t: tt, on: e.on }]);
        }
      }
    }
    for (const [k, list] of auraEv) {
      const [unit, spell] = k.split("|").map(Number) as [number, number];
      // An aura first seen as an application before the pull stays on; the stream starts with no aura, so nothing is on "from before".
      const u = uptime([{ t: -Infinity, on: false }, ...list].slice(1), endMs);
      if (u > 0) fights.get(unit)!.buffs.set(spell, u);
    }
    const debuffs = new Map<number, number>();
    for (const [k, list] of debuffEv) {
      const [spellS, src] = k.split("|") as [string, string];
      const spell = Number(spellS);
      const u = uptime(list, endMs);
      debuffs.set(spell, Math.max(debuffs.get(spell) ?? 0, u));
      const f = fights.get(Number(src));
      if (f) f.debuffs.set(spell, Math.max(f.debuffs.get(spell) ?? 0, u));
    }
    for (const [id, f] of fights) f.idleMs = idle(castTimes.get(id) ?? [], endMs);
    out.push({ seed, seconds: endMs / 1000, players: [...fights.values()], debuffs, raid: members.map((m) => specKeyOf(m)) });
  }
  return out;
}

const quantile = (xs: number[], q: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return 0;
  const at = (s.length - 1) * q, lo = Math.floor(at), hi = Math.ceil(at);
  return s[lo]! + (s[hi]! - s[lo]!) * (at - lo);
};
const k = (x: number): string => (x / 1000).toFixed(2);

/** Pooled per-spell figures over fights: casts and hits a minute, crit %, mean non-crit and crit, miss %, share. */
function pooled(fights: PlayerFight[]): Map<number, { cpm: number; hpm: number; crit: number; avgHit: number; avgCrit: number; miss: number; share: number; ticks: number }> {
  const minutes = fights.reduce((s, f) => s + f.seconds / 60, 0);
  const total = fights.reduce((s, f) => s + f.bossDamage, 0);
  const sum = new Map<number, SpellStat>();
  for (const f of fights) for (const [spell, s] of f.spells) {
    const t = stat(sum, spell);
    t.casts += s.casts; t.hits += s.hits; t.crits += s.crits; t.misses += s.misses; t.dmg += s.dmg; t.nonCrit += s.nonCrit; t.crit += s.crit; t.ticks += s.ticks;
  }
  const out = new Map<number, { cpm: number; hpm: number; crit: number; avgHit: number; avgCrit: number; miss: number; share: number; ticks: number }>();
  for (const [spell, s] of sum) out.set(spell, {
    cpm: s.casts / minutes, hpm: s.hits / minutes, crit: s.hits ? s.crits / s.hits : 0,
    avgHit: s.hits - s.crits ? s.nonCrit / (s.hits - s.crits) : 0, avgCrit: s.crits ? s.crit / s.crits : 0,
    miss: s.hits + s.misses ? s.misses / (s.hits + s.misses) : 0, share: total ? s.dmg / total : 0, ticks: s.hits ? s.ticks / s.hits : 0,
  });
  return out;
}

const seedList = (s: string): number[] => s.split(",").flatMap((p) => { const [a, b] = p.split("-").map(Number); return b === undefined ? [a!] : Array.from({ length: b - a! + 1 }, (_, i) => a! + i); });

if (import.meta.main) {
  const args = process.argv.slice(2);
  const opt = (name: string, def: string): string => { const i = args.indexOf(name); return i >= 0 ? args[i + 1]! : def; };
  const modes = opt("--modes", "10N,10H").split(",");
  const specs = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
  const wanted = specs.length ? specs : DAMAGE_SPECS;
  const killList = kills("deathbringer-saurfang").filter((x) => modes.includes(x.mode));
  const names = new Map<number, string>();
  for (const x of killList) for (const p of x.players) for (const [id, s] of Object.entries(p.answer?.SPELLS ?? {})) if (!names.has(Number(id))) names.set(Number(id), s.name);
  const nameOf = (id: number): string => (names.get(id) ?? String(id)).slice(0, 28);
  const raid = new Set((await import("../src/engine/raid.ts")).DEFAULT_RAID.map((m) => specKeyOf(m)));
  const run = (standIn?: string): Promise<EngineRun[]> => engineRuns(opt("--difficulty", "10n"), opt("--profile", "rising-gods"), seedList(opt("--seeds", "1-5")), Number(opt("--seconds", "600")), standIn);
  const others = wanted.filter((spec) => !raid.has(spec));
  const runs = await run(others.length === wanted.length ? others[0] : undefined);

  // The raid: composition and the boss's debuffs.
  console.log(`Rising Gods: ${killList.length} Saurfang kills (${modes.join(", ")}), ${killList.filter((x) => x.players.every((p) => p.answer)).length} with every player's answer cached; ours: ${runs.length} seeds, ${runs.map((r) => r.seconds.toFixed(0)).join(", ")} s`);
  const comp = new Map<string, number>();
  for (const x of killList) for (const p of x.players) { const key = p.spec ?? `${p.cls}:tree${p.tree}`; comp.set(key, (comp.get(key) ?? 0) + 1); }
  console.log(`  composition, players a kill: ${[...comp].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${(n / killList.length).toFixed(2)}`).join(", ")}`);
  console.log(`  ours: ${runs[0]?.raid.join(", ")}`);
  const debuffLogs = new Map<number, number[]>();
  for (const x of killList) for (const [spell, ms] of killDebuffs(x)) debuffLogs.set(spell, [...(debuffLogs.get(spell) ?? []), ms / (x.seconds * 1000)]);
  const debuffOurs = new Map<number, number[]>();
  for (const r of runs) for (const [spell, ms] of r.debuffs) debuffOurs.set(spell, [...(debuffOurs.get(spell) ?? []), ms / (r.seconds * 1000)]);
  console.log("  the boss's debuffs (kills with it, mean uptime over all kills | ours over seeds):");
  for (const spell of new Set([...debuffLogs.keys(), ...debuffOurs.keys()])) {
    const l = debuffLogs.get(spell) ?? [], o = debuffOurs.get(spell) ?? [];
    const lm = l.reduce((s, x) => s + x, 0) / killList.length, om = o.reduce((s, x) => s + x, 0) / runs.length;
    if (lm < 0.1 && om < 0.1) continue;
    console.log(`    ${String(spell).padStart(6)} ${nameOf(spell).padEnd(28)} RG ${l.length}/${killList.length} ${(100 * lm).toFixed(0).padStart(3)}%  | ours ${(100 * om).toFixed(0).padStart(3)}%`);
  }
  if (args.includes("--debuffs")) process.exit(0);

  for (const spec of wanted) {
    const logs: PlayerFight[] = [];
    for (const x of killList) for (const p of x.players) if (p.spec === spec && p.answer) logs.push(fightOfAnswer(spec, `${x.mode} ${x.report}`, p.name, x.seconds, p.answer));
    const own = raid.has(spec) || (others.length === wanted.length && spec === others[0]) ? runs : await run(spec);
    const ours = own.flatMap((r) => r.players.filter((p) => p.spec === spec));
    const dps = (fs: PlayerFight[]): number[] => fs.map((f) => f.bossDamage / f.seconds);
    const byMode = modes.map((m) => { const d = dps(logs.filter((f) => f.label.startsWith(m))); return `${m} ${d.length ? `${k(quantile(d, 0.5))}k (${k(quantile(d, 0.25))}–${k(quantile(d, 0.75))}, ${d.length})` : "none"}`; }).join("; ");
    console.log(`\n${spec}: ours ${k(quantile(dps(ours), 0.5))}k (${dps(ours).map((x) => k(x)).join(", ")}) | RG ${byMode}`);
    const lp = pooled(logs), op = pooled(ours);
    console.log(`  ${"spell".padEnd(35)} ${"ours: cpm  hpm  crit  hit    crit   miss share".padEnd(52)}| RG: cpm  hpm  crit  hit    crit   miss share`);
    const row = (p: ReturnType<typeof pooled> extends Map<number, infer V> ? V : never): string => `${p.cpm.toFixed(1).padStart(5)} ${p.hpm.toFixed(1).padStart(5)} ${(100 * p.crit).toFixed(0).padStart(4)}% ${p.avgHit.toFixed(0).padStart(6)} ${p.avgCrit.toFixed(0).padStart(6)} ${(100 * p.miss).toFixed(0).padStart(3)}% ${(100 * p.share).toFixed(1).padStart(5)}%`;
    const spells = [...new Set([...lp.keys(), ...op.keys()])].filter((s) => (lp.get(s)?.share ?? 0) >= 0.01 || (op.get(s)?.share ?? 0) >= 0.01 || (lp.get(s)?.cpm ?? 0) >= 0.5 || (op.get(s)?.cpm ?? 0) >= 0.5);
    spells.sort((a, b) => Math.max(lp.get(b)?.share ?? 0, op.get(b)?.share ?? 0) - Math.max(lp.get(a)?.share ?? 0, op.get(a)?.share ?? 0));
    const blank = "".padEnd(51);
    for (const s of spells) console.log(`  ${String(s).padStart(6)} ${nameOf(s).padEnd(28)} ${op.get(s) ? row(op.get(s)!) : blank} | ${lp.get(s) ? row(lp.get(s)!) : ""}`);
    const up = (fs: PlayerFight[], spell: number): number => fs.length ? fs.reduce((sum, f) => sum + (f.debuffs.get(spell) ?? 0) / (f.seconds * 1000), 0) / fs.length : 0;
    const dots = [...new Set([...logs, ...ours].flatMap((f) => [...f.debuffs.keys()]))].filter((s) => up(logs, s) >= 0.05 || up(ours, s) >= 0.05);
    if (dots.length) console.log(`  its debuffs on the boss (mean uptime): ${dots.map((s) => `${nameOf(s)} ours ${(100 * up(ours, s)).toFixed(0)}% RG ${(100 * up(logs, s)).toFixed(0)}%`).join("; ")}`);
    const idleOf = (fs: PlayerFight[]): number[] => fs.map((f) => f.idleMs / (f.seconds * 1000));
    console.log(`  idle (nothing cast: 1.5 s after an instant, 3 s after a cast start): ours ${(100 * quantile(idleOf(ours), 0.5)).toFixed(0)}% | RG median ${(100 * quantile(idleOf(logs), 0.5)).toFixed(0)}% (${(100 * quantile(idleOf(logs), 0.25)).toFixed(0)}–${(100 * quantile(idleOf(logs), 0.75)).toFixed(0)})`);
    // Buffs: the logs' share of players with it (and their median uptime) against ours.
    const had = (fs: PlayerFight[], spell: number): number[] => fs.filter((f) => f.buffs.has(spell)).map((f) => f.buffs.get(spell)! / (f.seconds * 1000));
    const buffs = [...new Set([...logs, ...ours].flatMap((f) => [...f.buffs.keys()]))]
      .map((s) => ({ s, l: had(logs, s), o: had(ours, s) }))
      .filter(({ l, o }) => l.length >= logs.length * 0.3 || o.length >= ours.length * 0.5)
      .sort((a, b) => b.l.length / Math.max(1, logs.length) - a.l.length / Math.max(1, logs.length));
    console.log(`  buffs on the player (RG: share of players, median uptime of those | ours: share of seeds, median uptime):`);
    for (const { s, l, o } of buffs) console.log(`    ${String(s).padStart(6)} ${nameOf(s).padEnd(28)} RG ${(100 * l.length / Math.max(1, logs.length)).toFixed(0).padStart(3)}% ${(100 * quantile(l, 0.5)).toFixed(0).padStart(3)}% | ours ${(100 * o.length / Math.max(1, ours.length)).toFixed(0).padStart(3)}% ${(100 * quantile(o, 0.5)).toFixed(0).padStart(3)}%`);
  }
}
