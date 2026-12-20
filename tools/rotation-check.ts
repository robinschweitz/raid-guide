// A bot rotation against Rising Gods play (the check Fable settled on 13 Dec 2026, owner: "Ja, Bot-Rotationen", "nichts raten"):
// the default raid at Saurfang 10N, rising-gods profile, seeds 1–5 (the first five, no choice), each bot's casts counted as the
// combat log counts them, against tools/uwu-rotations.ts's rates of Rising Gods players of the same spec.
//
//   node tools/rotation-check.ts <spec ...>        e.g. warlock:ranged
//
// The rule [Fable, 13 Dec 2026]:
// - the bot plays in the default raid with its raid buffs (its haste and Bloodlust as the players had theirs);
// - the players: Saurfang's kills where the spec has 8 players or more there, else every boss's (then a spell the adds or the
//   movement drive is informational: INFORMATIONAL below);
// - each spell Rising Gods players cast at a median of 0.5 a minute or more: the bot's median rate over the seeds lies within the
//   players' quartiles widened to ×0.75 … ×1.25, or by one cast in the fight, whichever is wider;
// - a spell the bot casts at 0.5 a minute or more that the players cast at a median of 0 fails, unless the log never records it as a
//   cast (NOT_LOGGED);
// - healers and tanks: the share of casts, and a miss is a gap, not a failure (reported, not judged).
// A cast as the log counts it: SPELL_CAST_SUCCESS, or SPELL_CAST_START for a spell with a cast time (uwu-rotations.ts); here the stream's
// `spell` event, or its `cast` event with a cast time.

import { readFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import { raidOf, withStandIn } from "../src/engine/raid.ts";
import type { Role } from "../src/engine/types.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { players, tables, type SpellFigure } from "./uwu-rotations.ts";
import { KITS, specKeyOf } from "../src/engine/character/specs.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";

export const SEEDS = [1, 2, 3, 4, 5] as const;
const HEALERS_TANKS = new Set(["druid:healer", "paladin:healer", "priest:healer", "shaman:healer", "deathknight:tank", "paladin:tank", "warrior:tank", "druid:tank"]);
/** Spells whose rate the adds or the movement drive, by spec: informational when the players' rates come from every boss. */
export const INFORMATIONAL: Readonly<Record<string, readonly number[]>> = {
  "warlock:ranged": [47813, 47836], // Corruption (multi-dotting the adds), Seed of Corruption
};
/** Spells a bot casts that the log never records as a cast of the player, by spec. */
// Auto Shot: the log's RANGE_DAMAGE, no cast. The Fury Warrior's instant Slam and Execute: the logs hold their damage (50783, 20647), no cast.
export const NOT_LOGGED: Readonly<Record<string, readonly number[]>> = { "hunter:hunter": [75], "warrior:melee": [47475, 47471] };
/**
 * A cast the log writes a second time under another spell's id (its triggered effect's own SPELL_CAST_SUCCESS), by spec: left out of the
 * players' side, as the kit spell counts it already. Life Tap 57946 triggers 31818, its mana (the log's two rows have the same count).
 */
export const LOGGED_TWICE: Readonly<Record<string, readonly number[]>> = { "warlock:ranged": [31818] };

export interface BotRates { spec: string; unit: string; minutes: number[]; rates: Map<number, number[]> }

/** Each bot of `spec` in the default raid at Saurfang 10N over the seeds: its casts per minute of the fight, by spell. */
export function botRates(spec: string, seeds: readonly number[] = SEEDS): BotRates {
  const book = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
  // A spec the default raid lacks plays as the start page puts it in (raid.ts withStandIn): the last member of its class and role in another
  // spec, else the last member of its role, stands in. `spec` is its key (specs.ts specKey): `class:role` or `class:role:spec`.
  const [cls, role, specName] = spec.split(":") as [string, Role, string | undefined];
  const playbook: Playbook = { ...book, raid: [...withStandIn(raidOf(book, { tank: true }), cls, role, specName)] };
  const rates = new Map<number, number[]>();
  const minutes: number[] = [];
  let name = "";
  seeds.forEach((seed, run) => {
    const r = simulate({ profile: "rising-gods", consumables: true, playbook, start: "pull", difficulty: "10n", seed, seconds: 600, toEnd: true });
    // The bot: the raid's member whose class and role make the spec (raid.ts raidOf, the order buildScenario adds them in).
    const members = (playbook.raid ?? []).filter((m) => specKeyOf(m) === spec);
    if (members.length !== 1) throw new Error(`rotation-check: ${members.length} members of ${spec} in the default raid`);
    name = members[0]!.name;
    const spawn = r.events.find((e) => e.e === "spawn" && e.name === name);
    if (!spawn || spawn.e !== "spawn") throw new Error(`rotation-check: ${name} has no spawn`);
    const unit = spawn.unit;
    const start = r.summary.engaged ?? 0, end = r.seconds * 1000;
    const span = (end - start) / 60000;
    minutes.push(span);
    const counts = new Map<number, number>();
    // Only the kit's spells: what the bot chose to cast. A triggered spell (a proc, a talent's effect) is the stream's `spell` event too,
    // and the log writes no cast of the player for it (none is in the players' tables).
    const kit = new Set(KITS[spec] ?? []);
    for (const e of r.events) {
      if ((e.e === "cast" || e.e === "spell") && !kit.has(e.spell)) continue;
      if (e.e === "cast" && e.unit === unit && e.ms > 0) counts.set(e.spell, (counts.get(e.spell) ?? 0) + 1);
      else if (e.e === "spell" && e.unit === unit && !r.events.some((c) => c.e === "cast" && c.unit === unit && c.spell === e.spell && c.ms > 0)) counts.set(e.spell, (counts.get(e.spell) ?? 0) + 1);
    }
    for (const [spell, n] of counts) {
      const list = rates.get(spell) ?? Array(run).fill(0);
      list.push(n / span);
      rates.set(spell, list);
    }
    for (const list of rates.values()) while (list.length < run + 1) list.push(0);
  });
  return { spec, unit: name, minutes, rates };
}

const median = (xs: readonly number[]): number => { const s = [...xs].sort((a, b) => a - b); const m = (s.length - 1) / 2; return (s[Math.floor(m)]! + s[Math.ceil(m)]!) / 2; };

export interface Verdict { spell: number; name: string; bot: number; players: SpellFigure | null; low: number; high: number; ok: boolean; informational: boolean }

/** The check of one spec: each spell's verdict, and the players' set it used. */
export function check(spec: string, seeds: readonly number[] = SEEDS): { set: string; players: number; verdicts: Verdict[]; judged: boolean } {
  const saurfang = players("deathbringer-saurfang");
  const onSaurfang = saurfang.rows.filter((r) => r.spec === spec).length;
  const all = onSaurfang >= 8 ? saurfang : players();
  const table = tables(all.rows, all.names, 0.5).find((t) => t.spec === spec);
  if (!table) throw new Error(`rotation-check: no Rising Gods players of ${spec}`);
  const bot = botRates(spec, seeds);
  const minutes = median(bot.minutes);
  const informational = onSaurfang >= 8 ? new Set<number>() : new Set(INFORMATIONAL[spec] ?? []);
  // A kit spell the rotation does not cast is the playbook's (bots.ts: an interrupt, a trap rule's Disengage, a taunt): informational,
  // unless the players cast it at a median of 0.5 a minute or more (then the rotation leaves out what they play: a miss).
  const rotation = ROTATIONS[spec];
  const playersMedian = (spell: number) => table.spells.find((f) => f.spell === spell)?.median ?? 0;
  for (const spell of KITS[spec] ?? []) if (!rotation?.spells.includes(spell) && playersMedian(spell) < 0.5) informational.add(spell);
  // A spell the players cast that is neither the spec's kit nor its rotation is their gear's or race's (Hyperspeed Accelerators 54758,
  // Blood Fury, Berserking): the premade does not carry it, so it is informational.
  const kit = new Set([...(KITS[spec] ?? []), ...(rotation?.spells ?? [])]);
  for (const f of table.spells) if (!kit.has(f.spell)) informational.add(f.spell);
  const verdicts: Verdict[] = [];
  const twice = new Set(LOGGED_TWICE[spec] ?? []);
  const spells = new Set([...table.spells.filter((f) => f.median >= 0.5 && !twice.has(f.spell)).map((f) => f.spell), ...[...bot.rates].filter(([, r]) => median(r) >= 0.5).map(([s]) => s)]);
  for (const spell of spells) {
    const f = table.spells.find((x) => x.spell === spell) ?? null;
    const rate = median(bot.rates.get(spell) ?? [0]);
    const low = f ? Math.min(f.low * 0.75, f.low - 1 / minutes) : 0;
    const high = f ? Math.max(f.high * 1.25, f.high + 1 / minutes) : 0;
    // Judged by the band when the players cast it at a median of 0.5 a minute or more; else only "the bot casts it, the players do not"
    // (a median of 0), unless the log never records it.
    const ok = f && f.median >= 0.5 ? rate >= low && rate <= high : (NOT_LOGGED[spec] ?? []).includes(spell) || rate < 0.5 || (f !== null && f.median > 0);
    verdicts.push({ spell, name: f?.name ?? all.names.get(spell) ?? String(spell), bot: rate, players: f, low: Math.max(0, low), high, ok, informational: informational.has(spell) });
  }
  verdicts.sort((a, b) => (b.players?.median ?? 0) - (a.players?.median ?? 0) || b.bot - a.bot);
  return { set: onSaurfang >= 8 ? "Saurfang" : "every boss", players: table.players, verdicts, judged: !HEALERS_TANKS.has(spec) };
}

if (import.meta.main) {
  for (const spec of process.argv.slice(2)) {
    const c = check(spec);
    console.log(`\n${spec}: ${c.players} Rising Gods players (${c.set}), seeds ${SEEDS.join(", ")}${c.judged ? "" : " (a healer or tank: reported, not judged)"}`);
    for (const v of c.verdicts) {
      const mark = v.informational ? "info" : !c.judged ? "    " : v.ok ? " ok " : "MISS";
      const p = v.players ? `${v.players.median.toFixed(2)} (${v.players.low.toFixed(2)}–${v.players.high.toFixed(2)})` : "—";
      console.log(`  ${mark} ${String(v.spell).padStart(6)} ${v.name.padEnd(30)} bot ${v.bot.toFixed(2).padStart(5)}  RG ${p.padEnd(20)} band ${v.low.toFixed(2)}–${v.high.toFixed(2)}`);
    }
  }
}
