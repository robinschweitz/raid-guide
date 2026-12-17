// The ICC zone buff on Rising Gods (Strength of Wrynn, Hellscream's Warsong; 17 Dec 2026, for the server profile's value in
// src/engine/iccBuff.ts). Offline: reads data/uwu-cache only (tools/uwu-fetch.ts fills it).
//
//   node tools/uwu-icc-buff.ts
//
// Every cached player answer (POST casts) of every attempt of every report in the cached /top lists of Marrowgar, Deathwhisper and
// Saurfang. A player's answer holds the rows whose source or target is that player (a guardian's rows only where it acts on its
// owner), so the buff shows on players only, and only where it is put up or taken off inside the answer's window (the site gives up
// to about 180 s before the pull). Two checks:
// - by evening (the report's date) and mode: each rank seen (applied or removed), with its rows and players; then the rows by mode,
//   percent and event (applied: the rank put on; removed: taken off, all players at once at a map change, the ranks'
//   AURA_INTERRUPT_FLAG_CHANGE_MAP 0x80000: a difficulty switch), and whether on the log's uploader;
// - each battle resurrection inside a fight (SPELL_RESURRECT on the player at t > 0): whether the buff is applied to the player after
//   it, and whether it was removed at the death before it.
// The guardians (Shadowfiend, Army of the Dead, treants, Mirror Image) cannot be checked here: the buff's rows on them have no player
// as source or target (its source is "nil"), so no player's answer holds them.

import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { Casts } from "./uwu-rotations.ts";

const CACHE = "data/uwu-cache";
const SERVER = "Rising-Gods";
const BOSSES: Record<string, string> = { "lord-marrowgar": "Lord Marrowgar", "lady-deathwhisper": "Lady Deathwhisper", "deathbringer-saurfang": "Deathbringer Saurfang" };
const MODES = ["10N", "10H", "25N", "25H"];
/** The ranks by spell id (Spell.dbc: effect 0's MOD_INCREASE_HEALTH_PERCENT, 1's MOD_DAMAGE_PERCENT_DONE, 2's MOD_HEALING_DONE_PERCENT). */
const RANKS: Record<number, string> = {
  73762: "Wrynn 5", 73824: "Wrynn 10", 73825: "Wrynn 15", 73826: "Wrynn 20", 73827: "Wrynn 25", 73828: "Wrynn 30",
  73816: "Warsong 5", 73818: "Warsong 10", 73819: "Warsong 15", 73820: "Warsong 20", 73821: "Warsong 25", 73822: "Warsong 30",
};

const cached = <T>(path: string, body: unknown): T | null => {
  const file = join(CACHE, createHash("sha1").update(path + JSON.stringify(body)).digest("hex") + ".json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : null;
};
type TopRow = [string, number, string, string, number, number, number, unknown];

interface Evening { date: string; mode: string; ranks: Map<string, { rows: number; players: Set<string> }>; answers: number; kills: number; killsWithBuff: number }
const evenings = new Map<string, Evening>();
const resurrections = { total: 0, appliedAfter: 0, removedBefore: 0, withoutAnyRow: 0 };
/** Rows by mode kind (normal, heroic), percent and event (applied: the rank put on; removed: the rank taken off), and whether on the uploader. */
const split = new Map<string, number>();
const seen = new Set<string>();

for (const [slug, boss] of Object.entries(BOSSES)) for (const mode of MODES) {
  const top = cached<TopRow[]>("/top", { server: SERVER, boss, mode, best_only: false, class_i: "-1", spec_i: "-1", sort_by: "head-date", limit: 10000, externals: false });
  if (!top) continue;
  const byReport = new Map<string, Set<string>>();
  for (const row of top) byReport.set(row[0], (byReport.get(row[0]) ?? new Set()).add(row[3]));
  for (const [stamp, names] of byReport) {
    const report = `${stamp}--${SERVER}`;
    const slices = cached<string[]>(`/reports/${report}/report_slices/`, { boss: slug });
    if (!slices) continue;
    // The report's players (players_classes) where cached, else /top's (the kill's players).
    const classes = cached<Record<string, string>>(`/reports/${report}/players_classes/`, undefined);
    const everyone = new Set([...names, ...Object.keys(classes ?? {})]);
    const date = stamp.slice(0, 8);
    const key = `${date} ${mode}`;
    const ev = evenings.get(key) ?? { date, mode, ranks: new Map(), answers: 0, kills: 0, killsWithBuff: 0 };
    evenings.set(key, ev);
    slices.forEach((slice, attempt) => {
      const kill = slice.endsWith("Kill");
      let buffInKill = false, any = false;
      for (const name of everyone) {
        const answer = cached<Casts>(`/reports/${report}/casts/`, { name, boss: slug, attempt: String(attempt) });
        if (!answer?.DATA) continue;
        any = true;
        const rows = Object.entries(answer.DATA).flatMap(([s, l]) => l.map((e) => ({ t: e[0], ev: e[1], src: e[2], dst: e[3], spell: Number(s) }))).sort((a, b) => a.t - b.t);
        // An answer counts once per evening for the ranks (a report's attempts overlap in their windows before the pull).
        for (const r of rows) {
          const rank = RANKS[r.spell];
          if (!rank || r.dst !== name || !r.ev.startsWith("SPELL_AURA_")) continue;
          if (kill) buffInKill = true;
          const id = `${report}|${name}|${r.spell}|${r.ev}|${Math.round(r.t)}|${slices[attempt]}`;
          if (seen.has(id)) continue;
          seen.add(id);
          const kind = `${mode.endsWith("H") ? "heroic" : "normal"} ${rank.split(" ")[1]} % ${r.ev === "SPELL_AURA_APPLIED" ? "applied" : "removed"} ${name === stamp.split("--")[2] ? "uploader" : "other"}`;
          split.set(kind, (split.get(kind) ?? 0) + 1);
          const entry = ev.ranks.get(rank) ?? { rows: 0, players: new Set<string>() };
          entry.rows++;
          entry.players.add(name);
          ev.ranks.set(rank, entry);
        }
        for (const r of rows) {
          if (r.ev !== "SPELL_RESURRECT" || r.dst !== name || r.t <= 0) continue;
          resurrections.total++;
          const buff = rows.filter((x) => RANKS[x.spell] && x.dst === name);
          if (!buff.length) resurrections.withoutAnyRow++;
          if (buff.some((x) => x.t > r.t && x.ev === "SPELL_AURA_APPLIED")) resurrections.appliedAfter++;
          if (buff.some((x) => x.t < r.t && x.t > 0 && x.ev === "SPELL_AURA_REMOVED")) resurrections.removedBefore++;
        }
        ev.answers++;
      }
      if (kill && any) { ev.kills++; if (buffInKill) ev.killsWithBuff++; }
    });
  }
}

console.log("Evening   mode  kills (with a buff row)  ranks seen (rows, players)");
for (const ev of [...evenings.values()].sort((a, b) => a.date.localeCompare(b.date) || a.mode.localeCompare(b.mode))) {
  if (!ev.answers) continue;
  const ranks = [...ev.ranks].sort().map(([r, v]) => `${r} % (${v.rows}, ${v.players.size})`).join(", ") || "none";
  console.log(`${ev.date}  ${ev.mode}   ${ev.kills} (${ev.killsWithBuff})  ${ranks}`);
}
console.log("\nRows by mode, percent, event and player (the log's uploader or another):");
for (const [k, n] of [...split].sort()) console.log(`  ${k}: ${n}`);
console.log(`\nBattle resurrections inside a fight: ${resurrections.total}; the buff applied after: ${resurrections.appliedAfter}; removed in the fight before: ${resurrections.removedBefore}; players without any buff row in the answer: ${resurrections.withoutAnyRow}`);
