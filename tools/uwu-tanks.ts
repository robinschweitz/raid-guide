// The tanks' side of a fight, Rising Gods' kills against the engine's runs (17 Dec 2026: why Saurfang 10H wipes to his melee):
//
//   node tools/uwu-tanks.ts logs <boss-slug> <mode> [--cache dir]
//       offline, from data/uwu-cache only: each fixture of tests/fixtures/uwu/<boss-slug> (calibration/ included) of that mode whose
//       players' answers (tools/uwu-fetch.ts's casts queries) are in the cache, matched as `uwu-fetch.ts beast-auras` does (5 damage
//       rows or more not sourced by a player)
//   node tools/uwu-tanks.ts engine <boss> <difficulty> <profile> <seeds, e.g. 1-5> [--seconds 400]
//       the engine's runs (simulate, the owner's playbook, the default raid), up to the first player's death
//
// For each fight: its length, the raid's effective healing a second and each healer's (a player whose effective healing done is
// 1000 a second or more and who is no tank), and for each tank (the boss swung at it 20 times or more): the time it held him (each gap
// between two of his swings, at most 3 s, goes to the later swing's victim), his melee on it while it held him (landed, absorbed;
// swings landed, avoided, blocked), all damage it took and the effective healing it received while it held him, and its cooldowns'
// uptime over the fight (COOLDOWNS below, the tank's own auras). The Marks' times close each fight.
// The logs' heals are the combat log's SPELL_HEAL and SPELL_PERIODIC_HEAL (amount − overheal); an absorb is no heal there (it shows
// as the damage event's absorbed), as in the engine (its damage event's `absorbed`).

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Row } from "./uwu-calibrate.ts";

/** The bosses' names in the logs (the uploader's client: enGB or deDE). */
const BOSS_NAMES: Record<string, string[]> = {
  "deathbringer-saurfang": ["Deathbringer Saurfang", "Todesbringer Saurfang"],
  "lady-deathwhisper": ["Lady Deathwhisper", "Lady Todeswisper"],
  "lord-marrowgar": ["Lord Marrowgar", "Lord Mark'gar"],
};

/**
 * A tank's cooldowns and its healers' on it (Spell.dbc names): Shield Wall 871, Shield Block 2565, Last Stand 12976 (its aura 12975),
 * Icebound Fortitude 48792, Vampiric Blood 55233, Bone Shield 49222, Unbreakable Armor 51271, Anti-Magic Shell 48707, Barkskin 22812,
 * Survival Instincts 61336, Frenzied Regeneration 22842, Divine Protection 498, Holy Shield 48952, Ardent Defender's heal 66235,
 * Divine Shield 642, Pain Suppression 33206, Guardian Spirit 47788, Hand of Sacrifice 6940, Divine Sacrifice 64205, Divine Guardian
 * 70940, Blood Armor 70654 (T10), Enraged Defense 70725 (T10).
 */
const COOLDOWNS: Record<number, string> = {
  871: "Shield Wall", 2565: "Shield Block", 12975: "Last Stand", 48792: "Icebound", 55233: "Vampiric Blood", 49222: "Bone Shield",
  51271: "Unbreakable Armor", 48707: "AMS", 22812: "Barkskin", 61336: "Survival Instincts", 22842: "Frenzied Regen",
  498: "Divine Protection", 48952: "Holy Shield", 642: "Divine Shield", 33206: "Pain Suppression", 47788: "Guardian Spirit",
  6940: "Hand of Sacrifice", 64205: "Divine Sacrifice", 70940: "Divine Guardian", 70654: "Blood Armor", 70725: "Enraged Defense",
};
const MARK = 72293;

type Event = [number, string, string, string, string, string];
interface Answer { NAME: string; CLASS?: string; DATA: Record<string, Event[]> }
interface FixtureFile { source: { mode: string; report: string; duration?: number }; events: Row[] }

/** One fight, reduced to what the report reads (logs and engine alike). */
export interface Fight {
  label: string;
  seconds: number;
  /** Each player: name, class, effective healing done, damage done to the boss (its own, without pets; absorbed included). */
  players: { name: string; cls: string; healed: number; bossDamage: number }[];
  /** His swings: time (ms from the pull), victim, landed amount (0 for an avoided one), absorbed, blocked, avoided. */
  swings: { t: number; unit: string; amount: number; absorbed: number; blocked: boolean; avoided: boolean; how?: string }[];
  /** Damage taken: time, victim, amount after absorbs, absorbed. */
  damage: { t: number; unit: string; amount: number; absorbed: number }[];
  /** Effective heals received: time, target, healer, amount, overheal. */
  heals: { t: number; unit: string; source: string; amount: number; overheal: number }[];
  /** Auras of COOLDOWNS on players: unit, spell, from, to (ms). */
  cooldowns: { unit: string; spell: number; from: number; to: number }[];
  marks: { t: number; unit: string }[];
}

const num = (s: string | undefined): number => Number(s) || 0;

function fixtureFiles(dir: string): string[] {
  return readdirSync(dir).sort().flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? fixtureFiles(path) : name.endsWith(".json") ? [path] : [];
  });
}

/** Each fixture of the mode with its players' cached answers (deduplicated by player). */
function linkAnswers(slug: string, mode: string, cache: string): { file: string; fixture: FixtureFile; answers: Answer[] }[] {
  const files = fixtureFiles(join("tests/fixtures/uwu", slug));
  const fixtures = files.map((file) => ({ file, fixture: JSON.parse(readFileSync(file, "utf8")) as FixtureFile })).filter((f) => f.fixture.source.mode === mode);
  const index = new Map<string, number[]>();
  fixtures.forEach(({ fixture }, i) => {
    for (const e of fixture.events) if (!/^p\d\d$/.test(e[2]) && /_DAMAGE$/.test(e[1])) { const key = `${e[0]}|${e[1]}|${e[4]}|${e[5]}`; index.set(key, [...(index.get(key) ?? []), i]); }
  });
  const linked = fixtures.map(() => new Map<string, Answer>());
  const names = BOSS_NAMES[slug] ?? [];
  const answers: Answer[] = [];
  for (const name of readdirSync(cache).filter((n) => n.endsWith(".json"))) {
    const text = readFileSync(join(cache, name), "utf8");
    if (!names.some((n) => text.includes(n))) continue;
    let answer: Answer;
    try { answer = JSON.parse(text) as Answer; } catch { continue; }
    if (!answer?.DATA || !answer.NAME) continue;
    answers.push(answer);
    const votes = new Map<number, number>();
    for (const [spell, list] of Object.entries(answer.DATA)) for (const [t, ev, src, , , fields] of list) {
      if (src === answer.NAME) continue;
      for (const i of index.get(`${t}|${ev}|${spell}|${fields}`) ?? []) votes.set(i, (votes.get(i) ?? 0) + 1);
    }
    for (const [i, n] of votes) if (n >= 5) linked[i]!.set(answer.NAME, answer);
  }
  // A second pass for the players the first misses (a healer takes few of the damage rows a calibration fixture keeps): an answer
  // sharing 20 rows or more, its sources and targets included, with the answers already linked to a fight belongs to it.
  const rows = new Map<string, number>();
  const rowKey = (spell: string, e: Event): string => `${e[0]}|${e[1]}|${spell}|${e[2]}|${e[3]}|${e[5]}`;
  linked.forEach((m, i) => { for (const a of m.values()) for (const [spell, list] of Object.entries(a.DATA)) for (const e of list) rows.set(rowKey(spell, e), i); });
  for (const answer of answers) {
    if (linked.some((m) => m.get(answer.NAME) === answer)) continue;
    const votes = new Map<number, number>();
    for (const [spell, list] of Object.entries(answer.DATA)) for (const e of list) { const i = rows.get(rowKey(spell, e)); if (i !== undefined) votes.set(i, (votes.get(i) ?? 0) + 1); }
    for (const [i, n] of votes) if (n >= 20 && !linked[i]!.has(answer.NAME)) linked[i]!.set(answer.NAME, answer);
  }
  return fixtures.map((f, i) => ({ ...f, answers: [...linked[i]!.values()] })).filter((f) => f.answers.length > 0);
}

/** A fixture's fight from its players' answers. */
function fightOfLogs(slug: string, file: string, fixture: FixtureFile, answers: Answer[]): Fight {
  const bossNames = new Set(BOSS_NAMES[slug] ?? []);
  const seen = new Set<string>();
  const fight: Fight = { label: file.replace(/^.*[\\/]/, ""), seconds: fixture.source.duration ?? 0, players: [], swings: [], damage: [], heals: [], cooldowns: [], marks: [] };
  for (const a of answers) {
    let healed = 0, bossDamage = 0;
    const open = new Map<number, number>();
    const rows = Object.entries(a.DATA).flatMap(([spell, list]) => list.map((e) => [Number(spell), ...e] as const)).sort((x, y) => x[1] - y[1]);
    for (const [spell, t, ev, src, dst, , fields] of rows) {
      const f = fields.split(",");
      if (src === a.NAME && (ev === "SPELL_HEAL" || ev === "SPELL_PERIODIC_HEAL")) healed += num(f[1]) - num(f[2]);
      if (src === a.NAME && bossNames.has(dst) && t > 0 && /_DAMAGE$/.test(ev)) bossDamage += num(f[1]) + num(f[6]);
      if (dst !== a.NAME) continue;
      if (ev === "SPELL_HEAL" || ev === "SPELL_PERIODIC_HEAL") fight.heals.push({ t, unit: a.NAME, source: src, amount: num(f[1]) - num(f[2]), overheal: num(f[2]) });
      else if (/_DAMAGE$/.test(ev) && ev !== "ENVIRONMENTAL_DAMAGE") fight.damage.push({ t, unit: a.NAME, amount: num(f[1]), absorbed: num(f[6]) });
      else if (/_MISSED$/.test(ev) && f[1] === "ABSORB") fight.damage.push({ t, unit: a.NAME, amount: 0, absorbed: num(f[2]) });
      if (bossNames.has(src) && (ev === "SWING_DAMAGE" || ev === "SWING_MISSED")) {
        const key = `${t}|${ev}|${dst}|${fields}`;
        if (!seen.has(key)) {
          seen.add(key);
          const landed = ev === "SWING_DAMAGE";
          fight.swings.push({ t, unit: a.NAME, amount: landed ? num(f[1]) : 0, absorbed: landed ? num(f[6]) : f[1] === "ABSORB" ? num(f[2]) : 0, blocked: landed ? num(f[5]) > 0 : f[1] === "BLOCK", avoided: !landed && f[1] !== "ABSORB" && f[1] !== "BLOCK", ...(landed ? {} : { how: (f[1] ?? "").toLowerCase() }) });
        }
      }
      if (COOLDOWNS[spell] !== undefined) {
        if (ev === "SPELL_AURA_APPLIED") open.set(spell, t);
        else if (ev === "SPELL_AURA_REMOVED") { fight.cooldowns.push({ unit: a.NAME, spell, from: open.get(spell) ?? Math.max(0, t - 1), to: t }); open.delete(spell); }
      }
      if (spell === MARK && ev === "SPELL_AURA_APPLIED") fight.marks.push({ t, unit: a.NAME });
    }
    for (const [spell, from] of open) fight.cooldowns.push({ unit: a.NAME, spell, from, to: fight.seconds * 1000 });
    fight.players.push({ name: a.NAME, cls: a.CLASS ?? "?", healed, bossDamage });
  }
  fight.swings.sort((x, y) => x.t - y.t);
  return fight;
}

const k = (x: number): string => (x / 1000).toFixed(2);

/** The report of one fight (see the head). */
export function report(fight: Fight): string {
  const lines: string[] = [];
  const hits = new Map<string, number>();
  for (const s of fight.swings) hits.set(s.unit, (hits.get(s.unit) ?? 0) + 1);
  const tanks = [...hits].filter(([, n]) => n >= 20).map(([u]) => u);
  const end = fight.seconds * 1000;
  const held = new Map<string, [number, number][]>();
  for (let i = 1; i < fight.swings.length; i++) {
    const a = fight.swings[i - 1]!, b = fight.swings[i]!;
    if (b.t <= 0) continue;
    held.set(b.unit, [...(held.get(b.unit) ?? []), [Math.max(0, Math.max(a.t, b.t - 3000)), b.t]]);
  }
  const within = (unit: string, t: number): boolean => (held.get(unit) ?? []).some(([a, b]) => t > a && t <= b);
  const raidHealed = fight.players.reduce((s, p) => s + p.healed, 0);
  const healers = fight.players.filter((p) => !tanks.includes(p.name) && p.healed / fight.seconds >= 1000).sort((a, b) => b.healed - a.healed);
  const dealers = fight.players.filter((p) => p.bossDamage > 0).sort((a, b) => b.bossDamage - a.bossDamage);
  const dps = `boss damage ${k(dealers.reduce((s, p) => s + p.bossDamage, 0) / fight.seconds)}k/s: ${dealers.map((p) => `${p.cls} ${k(p.bossDamage / fight.seconds)}`).join(", ")}`;
  lines.push(`${fight.label}: ${fight.seconds.toFixed(0)} s, raid healing ${k(raidHealed / fight.seconds)}k/s; healers ${healers.map((h) => `${h.cls} ${k(h.healed / fight.seconds)}k`).join(", ")}`, `  ${dps}`);
  for (const tank of tanks) {
    const spans = held.get(tank) ?? [];
    const heldS = spans.reduce((s, [a, b]) => s + (b - a), 0) / 1000;
    const sw = fight.swings.filter((s) => s.unit === tank && s.t > 0);
    const landed = sw.filter((s) => !s.avoided);
    const melee = landed.reduce((s, x) => s + x.amount, 0), absorbed = landed.reduce((s, x) => s + x.absorbed, 0);
    const dmg = fight.damage.filter((d) => d.unit === tank && d.t > 0 && within(tank, d.t)).reduce((s, d) => s + d.amount, 0);
    const healIn = fight.heals.filter((h) => h.unit === tank && h.t > 0 && within(tank, h.t)).reduce((s, h) => s + h.amount, 0);
    const allDmg = fight.damage.filter((d) => d.unit === tank && d.t > 0 && d.t <= end).reduce((s, d) => s + d.amount, 0);
    const allHeal = fight.heals.filter((h) => h.unit === tank && h.t > 0 && h.t <= end).reduce((s, h) => s + h.amount, 0);
    const cls = fight.players.find((p) => p.name === tank)?.cls ?? "?";
    lines.push(`  tank ${cls}: held ${heldS.toFixed(0)} s; his melee ${k(melee / heldS)}k/s (absorbed ${k(absorbed / heldS)}k/s), ${landed.length} of ${sw.length} landed (${sw.filter((s) => s.avoided).length} avoided: ${["miss", "dodge", "parry"].map((h) => `${h} ${sw.filter((s) => s.how === h).length}`).join(" ")}; ${sw.filter((s) => s.blocked).length} blocked), mean ${(melee / Math.max(1, landed.length)).toFixed(0)}; while holding: taken ${k(dmg / heldS)}k/s, healed ${k(healIn / heldS)}k/s; over the fight taken ${k(allDmg / fight.seconds)}k/s, healed ${k(allHeal / fight.seconds)}k/s`);
    // Who healed it while it held him (no names: the healers' shares a second, largest first; "self" its own).
    const by = new Map<string, number>();
    for (const h of fight.heals.filter((h) => h.unit === tank && h.t > 0 && within(tank, h.t))) by.set(h.source, (by.get(h.source) ?? 0) + h.amount);
    lines.push(`    healed by ${[...by].sort((a, b) => b[1] - a[1]).filter(([, v]) => v / heldS >= 50).map(([s, v]) => `${s === tank ? "self " : ""}${k(v / heldS)}`).join(", ")}`);
    // Its deepest dip: the health it lacked at most, rebuilt from damage taken and effective healing, back at full at each overheal
    // (a heal past its maximum). A tank that lived had at least that much health; the median dip says how close it ran day to day.
    const flow = [...fight.damage.filter((d) => d.unit === tank && d.t > 0 && d.t <= end).map((d) => ({ t: d.t, v: -d.amount, over: 0 })), ...fight.heals.filter((h) => h.unit === tank && h.t > 0 && h.t <= end).map((h) => ({ t: h.t, v: h.amount, over: h.overheal }))].sort((a, b) => a.t - b.t || a.v - b.v);
    let lack = 0, deepest = 0;
    const dips: number[] = [];
    for (const f of flow) {
      lack = Math.max(0, lack - f.v);
      if (f.over > 0) lack = 0;
      deepest = Math.max(deepest, lack);
      dips.push(lack);
    }
    const sorted = [...dips].sort((a, b) => a - b);
    lines.push(`    lacked at most ${k(deepest)}k; 90th percentile ${k(sorted[Math.floor(sorted.length * 0.9)] ?? 0)}k, median ${k(sorted[sorted.length >> 1] ?? 0)}k`);
    const cds = new Map<number, { n: number; ms: number }>();
    for (const c of fight.cooldowns.filter((c) => c.unit === tank && c.to > 0)) { const v = cds.get(c.spell) ?? { n: 0, ms: 0 }; v.n++; v.ms += Math.min(c.to, end) - Math.max(c.from, 0); cds.set(c.spell, v); }
    lines.push(`    cooldowns: ${[...cds].map(([s, v]) => `${COOLDOWNS[s]} ×${v.n} ${((100 * v.ms) / end).toFixed(0)}%`).join(", ") || "none"}`);
  }
  lines.push(`  marks at ${fight.marks.map((m) => (m.t / 1000).toFixed(0)).join(", ") || "none"} s`);
  return lines.join("\n");
}

async function engineFights(boss: string, difficulty: string, profile: string, seeds: number[], seconds: number): Promise<Fight[]> {
  const { simulate } = await import("../src/engine/recording.ts");
  const { eventsOf } = await import("../src/engine/stream.ts");
  const book = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8"));
  const out: Fight[] = [];
  for (const seed of seeds) {
    const r = simulate({ consumables: profile === "rising-gods", profile: profile as never, playbook: book, seed, start: "pull", difficulty: difficulty as never, seconds, toEnd: true });
    const z = r.summary.engaged ?? 0;
    const units = r.frames[0]!.units;
    const name = (id: number): string => units.find((u) => u.id === id)?.name ?? String(id);
    const isPlayer = (id: number): boolean => units.find((u) => u.id === id)?.kind === "player";
    const bossId = units.find((u) => u.kind === "boss")!.id;
    const death = eventsOf(r.events, "death").find((e) => isPlayer(e.unit));
    const end = (death ? death.t : r.seconds * 1000) - z;
    const t = (ms: number): number => ms - z;
    const healed = new Map<number, number>(), dealt = new Map<number, number>();
    for (const h of eventsOf(r.events, "heal")) if (t(h.t) > 0 && t(h.t) <= end) healed.set(h.source, (healed.get(h.source) ?? 0) + h.amount);
    for (const d of eventsOf(r.events, "damage")) if (d.unit === bossId && t(d.t) > 0 && t(d.t) <= end) dealt.set(d.source, (dealt.get(d.source) ?? 0) + d.amount + (d.absorbed ?? 0));
    const fight: Fight = {
      label: `${boss} ${difficulty} ${profile} seed ${seed}${death ? ` (first death ${name(death.unit)})` : ""}`,
      seconds: end / 1000,
      players: units.filter((u) => u.kind === "player").map((u) => ({ name: u.name, cls: `${u.cls}/${u.slot}`, healed: healed.get(u.id) ?? 0, bossDamage: dealt.get(u.id) ?? 0 })),
      swings: [], damage: [], heals: [], cooldowns: [], marks: [],
    };
    for (const e of r.events) {
      if (t(e.t) > end) break;
      if (e.e === "damage" && isPlayer(e.unit)) {
        fight.damage.push({ t: t(e.t), unit: name(e.unit), amount: e.amount, absorbed: e.absorbed ?? 0 });
        if (e.source === bossId && e.spell === 6603) fight.swings.push({ t: t(e.t), unit: name(e.unit), amount: e.amount, absorbed: e.absorbed ?? 0, blocked: (e.blocked ?? 0) > 0, avoided: false });
      } else if (e.e === "miss" && e.source === bossId && e.spell === 6603 && isPlayer(e.unit)) {
        fight.swings.push({ t: t(e.t), unit: name(e.unit), amount: 0, absorbed: 0, blocked: e.outcome === "block", avoided: e.outcome !== "block", how: e.outcome ?? "miss" });
      } else if (e.e === "heal" && isPlayer(e.unit)) fight.heals.push({ t: t(e.t), unit: name(e.unit), source: name(e.source), amount: e.amount, overheal: e.overheal ?? 0 });
      else if (e.e === "aura" && isPlayer(e.unit) && COOLDOWNS[e.spell] !== undefined) {
        if (e.on) fight.cooldowns.push({ unit: name(e.unit), spell: e.spell, from: t(e.t), to: end });
        else { const c = fight.cooldowns.findLast((c) => c.unit === name(e.unit) && c.spell === e.spell && c.to === end); if (c) c.to = t(e.t); }
      } else if (e.e === "aura" && e.spell === MARK && e.on) fight.marks.push({ t: t(e.t), unit: name(e.unit) });
    }
    out.push(fight);
  }
  return out;
}

const seedList = (s: string): number[] => s.split(",").flatMap((p) => { const [a, b] = p.split("-").map(Number); return b === undefined ? [a!] : Array.from({ length: b - a! + 1 }, (_, i) => a! + i); });

if (import.meta.main) {
  const args = process.argv.slice(2);
  const opt = (name: string, def: string): string => { const i = args.indexOf(name); return i >= 0 ? args[i + 1]! : def; };
  if (args[0] === "logs") {
    const cache = opt("--cache", "data/uwu-cache");
    if (!existsSync(cache)) throw new Error(`no cache at ${cache} (tools/uwu-fetch.ts fills it)`);
    for (const { file, fixture, answers } of linkAnswers(args[1]!, args[2]!, cache)) console.log(report(fightOfLogs(args[1]!, file, fixture, answers)));
  } else if (args[0] === "engine") {
    for (const f of await engineFights(args[1]!, args[2]!, args[3]!, seedList(args[4] ?? "1-5"), Number(opt("--seconds", "400")))) console.log(report(f));
  } else {
    console.log("usage: node tools/uwu-tanks.ts logs <boss-slug> <mode> [--cache dir] | engine <boss> <difficulty> <profile> <seeds> [--seconds n]");
  }
}
