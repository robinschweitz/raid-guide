// Lady Deathwhisper's damage, Rising Gods' kills against the engine's runs, by spec, target and phase (22 Dec 2026: why the bots' 25H never
// breaks her barrier in time). Offline: the logs side reads data/uwu-cache only (tools/uwu-rotations.ts kills).
//
//   node tools/uwu-lady.ts [--mode 25H] [--seeds 1-4] [--window 0-50] [--playbook server/playbooks/deathwhisper.json] [--spells spec]
//
// Damage a second (amount + absorbed; a player's own hits, no pets: the logs' answers hold no pet rows) in the window (seconds from the
// pull) on her and on everything else that is no player ("adds"), casts a minute and idle time (uwu-dps.ts). A player counts from the
// window's start to its end or his death (ours; the logs' answers do not show a death: his last own row, when the rest of the window is
// silent for 10 s). --spells lists one spec's spells on every target. Players of a kill whose answers are not cached are left out.

import { readFileSync } from "node:fs";
import { kills } from "./uwu-rotations.ts";
import { KITS, specKeyOf } from "../src/engine/character/specs.ts";

const LADY = new Set(["Lady Deathwhisper", "Lady Todeswisper"]);
interface Row { spec: string; label: string; ms: number; lady: number; adds: number; casts: number; idle: number; spells: Map<number, { casts: number; hits: number; lady: number; adds: number }> }

const args = process.argv.slice(2);
const opt = (name: string, def: string): string => { const i = args.indexOf(name); return i >= 0 ? args[i + 1]! : def; };
const mode = opt("--mode", "25H");
const [from, to] = opt("--window", "0-50").split("-").map((x) => Number(x) * 1000) as [number, number];
const seeds = opt("--seeds", "1-4").split(",").flatMap((p) => { const [a, b] = p.split("-").map(Number); return Array.from({ length: (b ?? a!) - a! + 1 }, (_, i) => a! + i); });
const only = opt("--spells", "");
const names = new Map<number, string>();

const fresh = (spec: string, label: string): Row => ({ spec, label, ms: to - from, lady: 0, adds: 0, casts: 0, idle: 0, spells: new Map() });
const spellOf = (r: Row, id: number) => { let s = r.spells.get(id); if (!s) r.spells.set(id, (s = { casts: 0, hits: 0, lady: 0, adds: 0 })); return s; };
/** uwu-dps.ts's idle measure over the window: nothing cast 1.5 s after an instant, 3 s after a cast's start. */
function idle(casts: { t: number; start: boolean }[], end: number): number {
  let free = from, sum = 0;
  for (const c of casts.filter((x) => x.t >= from && x.t <= end).sort((a, b) => a.t - b.t)) { sum += Math.max(0, c.t - free); free = Math.max(free, c.t + (c.start ? 3000 : 1500)); }
  return sum + Math.max(0, end - free);
}

const rows: { log: Row[]; ours: Row[] } = { log: [], ours: [] };
const list = kills("lady-deathwhisper").filter((k) => k.mode === mode);
list.forEach((k, n) => {
  const friends = new Set(k.players.map((p) => p.name));
  for (const p of k.players) {
    if (!p.answer?.DATA) continue;
    const r = fresh(p.spec ?? `${p.cls}:tree${p.tree}`, `kill ${n + 1}`);
    const casts: { t: number; start: boolean }[] = [];
    let last = from;
    for (const [id, ev] of Object.entries(p.answer.DATA)) {
      const spell = Number(id), success = ev.some((e) => e[1] === "SPELL_CAST_SUCCESS" && e[2] === p.name);
      if (p.answer.SPELLS[id]) names.set(spell, p.answer.SPELLS[id]!.name);
      for (const [t, e, src, dst, , fields] of ev) {
        if (src !== p.name || t < from || t > to) continue;
        last = Math.max(last, t);
        if (e === "SPELL_CAST_SUCCESS" || (e === "SPELL_CAST_START" && !success)) { r.casts++; spellOf(r, spell).casts++; casts.push({ t, start: e === "SPELL_CAST_START" }); }
        if (/_DAMAGE$/.test(e) && !friends.has(dst)) {
          const x = fields.split(","), a = (Number(x[1]) || 0) + (Number(x[6]) || 0), s = spellOf(r, spell);
          s.hits++;
          if (LADY.has(dst)) { r.lady += a; s.lady += a; } else { r.adds += a; s.adds += a; }
        }
      }
    }
    const end = to - last > 10_000 ? last : to;
    r.ms = Math.max(1, end - from); r.idle = idle(casts, end);
    if (r.ms > 5000) rows.log.push(r);
  }
});

const { simulate } = await import("../src/engine/recording.ts");
const book = JSON.parse(readFileSync(opt("--playbook", "server/playbooks/deathwhisper.json"), "utf8"));
const info: string[] = [];
// The raid's specs by name, from the scenario the run is built from (a frame's unit holds no role).
const specs25 = new Map<string, string>();
{
  const { buildScenario } = await import("../src/engine/scenario.ts");
  const { world } = buildScenario({ profile: "rising-gods" as never, playbook: structuredClone(book), seed: 1, start: "pull", difficulty: mode.toLowerCase() as never });
  for (const u of world.units) if (u.kind === "player") specs25.set(u.name, specKeyOf(u));
}
for (const seed of seeds) {
  const r = simulate({ profile: "rising-gods" as never, playbook: structuredClone(book), seed, start: "pull", difficulty: mode.toLowerCase() as never, seconds: to / 1000 + 25, consumables: true });
  const z = r.summary.engaged ?? 0, units = new Map(r.frames[0]!.units.map((u) => [u.id, u]));
  const boss = [...units.values()].find((u) => u.kind === "boss")!.id;
  const got = new Map<number, Row>(), casts = new Map<number, { t: number; start: boolean }[]>(), casted = new Set<string>(), end = new Map<number, number>();
  for (const u of units.values()) { const m = specs25.get(u.name); if (u.kind === "player" && m) got.set(u.id, fresh(m, `seed ${seed} ${u.name}`)); }
  const players = new Set(got.keys());
  for (const e of r.events) { if (e.e === "cast" && e.ms > 0) casted.add(`${e.unit}|${e.spell}`); if (e.e === "death" && got.has(e.unit) && !end.has(e.unit)) end.set(e.unit, Math.min(to, Math.max(from, e.t - z))); }
  for (const e of r.events) {
    const t = e.t - z;
    if (t < from || t > to) continue;
    if (e.e === "cast" || e.e === "spell") {
      const row = got.get(e.unit);
      if (!row || !(KITS[row.spec] ?? []).includes(e.spell)) continue;
      if ((e.e === "cast" && e.ms > 0) || (e.e === "spell" && !casted.has(`${e.unit}|${e.spell}`))) { row.casts++; spellOf(row, e.spell).casts++; casts.set(e.unit, [...(casts.get(e.unit) ?? []), { t, start: e.e === "cast" }]); }
    } else if (e.e === "damage" && !players.has(e.unit)) {
      const row = got.get(e.source);
      if (!row) continue;
      const a = e.amount + (e.absorbed ?? 0), s = spellOf(row, e.spell === 0 ? 1 : e.spell);
      s.hits++;
      if (e.unit === boss) { row.lady += a; s.lady += a; } else { row.adds += a; s.adds += a; }
    }
  }
  for (const [id, row] of got) { const stop = end.get(id) ?? to; row.ms = Math.max(1, stop - from); row.idle = idle(casts.get(id) ?? [], stop); if (row.ms > 5000) rows.ours.push(row); }
  info.push(`seed ${seed}: ${[...end.values()].filter((t) => t < to).length} dead in the window`);
}

const median = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s[Math.floor((s.length - 1) / 2)]! + s[Math.ceil((s.length - 1) / 2)]!) / 2 : 0; };
const k1 = (x: number): string => (x / 1000).toFixed(1).padStart(5);
const text = (rs: Row[], per: number): string => rs.length ? `${String(rs.length).padStart(3)} (${(rs.length / per).toFixed(1)}) ${k1(median(rs.map((r) => r.lady / r.ms * 1000)))} ${k1(median(rs.map((r) => r.adds / r.ms * 1000)))} ${k1(median(rs.map((r) => (r.lady + r.adds) / r.ms * 1000)))} ${median(rs.map((r) => r.casts / r.ms * 60000)).toFixed(0).padStart(4)} ${(100 * median(rs.map((r) => r.idle / r.ms))).toFixed(0).padStart(4)}%` : "  -".padEnd(37);
const full = new Set(list.map((_, i) => `kill ${i + 1}`).filter((l) => rows.log.filter((r) => r.label === l).length >= 15));
rows.log = rows.log.filter((r) => full.has(r.label));
console.log(`${mode}, ${from / 1000}–${to / 1000} s from the pull. Rising Gods: ${full.size} kills with at least 15 players cached; ours: ${info.join("; ")}`);
console.log(`${"spec".padEnd(32)} ours: n (a run)  lady  adds   all  cpm idle | RG: n (a kill)  lady  adds   all  cpm idle   (medians, thousand a second)`);
const specs = [...new Set([...rows.ours, ...rows.log].map((r) => r.spec))].sort();
for (const spec of specs) console.log(`${spec.padEnd(32)} ${text(rows.ours.filter((r) => r.spec === spec), seeds.length)} | ${text(rows.log.filter((r) => r.spec === spec), full.size)}`);
const sum = (rs: Row[], f: (r: Row) => number, per: number): string => k1(rs.reduce((s, r) => s + f(r), 0) / per / ((to - from) / 1000));
console.log(`${"the raid's players together".padEnd(32)} lady ${sum(rows.ours, (r) => r.lady, seeds.length)} adds ${sum(rows.ours, (r) => r.adds, seeds.length)} | lady ${sum(rows.log, (r) => r.lady, full.size)} adds ${sum(rows.log, (r) => r.adds, full.size)} (RG: cached players only)`);
if (only) {
  const pool = (rs: Row[]) => { const m = new Map<number, number[]>(); const min = rs.reduce((s, r) => s + r.ms, 0) / 60000; for (const r of rs) for (const [id, s] of r.spells) { const v = m.get(id) ?? [0, 0, 0, 0]; v[0]! += s.casts / min; v[1]! += s.hits / min; v[2]! += s.lady / min / 60; v[3]! += s.adds / min / 60; m.set(id, v); } return m; };
  const a = pool(rows.ours.filter((r) => r.spec === only)), b = pool(rows.log.filter((r) => r.spec === only));
  console.log(`\n${only}: casts a minute, hits a minute, thousand a second on her, on adds`);
  const ids = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => { const v = (i: number) => Math.max((a.get(i)?.[2] ?? 0) + (a.get(i)?.[3] ?? 0), (b.get(i)?.[2] ?? 0) + (b.get(i)?.[3] ?? 0)); return v(y) - v(x); });
  const t = (v?: number[]) => v ? `${v[0]!.toFixed(1).padStart(5)} ${v[1]!.toFixed(1).padStart(6)} ${k1(v[2]!)} ${k1(v[3]!)}` : "".padEnd(24);
  for (const id of ids.slice(0, 28)) console.log(`  ${String(id).padStart(6)} ${(names.get(id) ?? "").slice(0, 26).padEnd(26)} ${t(a.get(id))} | ${t(b.get(id))}`);
}
