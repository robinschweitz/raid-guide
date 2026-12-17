// Fetches Rising Gods boss fights from uwu-logs.xyz (the owner's choice, 12 Dec 2026) for the calibration of timers and damage
// (AGENTS.md: Rising Gods combat logs override timers and damage; positions and ranges never come from logs).
//
//   node tools/uwu-fetch.ts list "Lord Marrowgar" 25N [count]
//       the newest kills of that boss and mode on Rising-Gods (POST /top, the page's own query; sorted by date)
//   node tools/uwu-fetch.ts modes <report> "Deathbringer Saurfang"
//       the modes in which that report killed the boss (the /top lists of all four modes)
//   node tools/uwu-fetch.ts fetch <report> <boss-slug> <mode> [out] [--calibration]
//       one kill: the report's players (POST players_classes), the kill's segment (POST report_slices), each player's events
//       (POST casts, the timeline page's query); writes the events not sourced by a player to tests/fixtures/uwu/<boss-slug>/
//
// The site has no public API: these are the requests its own pages make. Every answer is cached under data/uwu-cache/ (git-ignored),
// and requests are spaced 1.5 s apart. Player names never reach the fixture: each player is "p01".."p25" with its class, the
// same alias in every fight of one report (the report's players, sorted), so a tank can be followed through an evening.
// The fixture keeps the events not sourced by a player, and the auras gained and lost by the tanks (players a creature swung
// at 20 times or more) from any source: their cooldowns mark the hits a calibration leaves out (tools/uwu-calibrate.ts).
// --calibration keeps only what tools/uwu-calibrate.ts reads (every swing, Saurfang's Blood Power events, the tanks'
// cooldowns), for the extra evenings under <boss-slug>/calibration/.
// An event is [t ms from the pull, event, source, target, spell, fields] as the site gives it (fields: the combat log's suffix,
// e.g. SPELL_DAMAGE "school,amount,overkill,school,resisted,blocked,absorbed,critical,glancing,crushing").
// A Saurfang fight also keeps the raid's attack-power debuffs on his Blood Beasts (Fixture.beastAuras), for their calibration.
//
//   node tools/uwu-fetch.ts beast-auras [dir]
//       offline, from data/uwu-cache only: adds beastAuras to the Saurfang fixtures under dir (tests/fixtures/uwu/
//       deathbringer-saurfang), and to its calibration/ fixtures Scent of Blood's rows (the beasts' 72769 on the raid), as a fetch
//       now keeps them. The fixtures name no report, so each cached answer is matched to its fight by its rows (time, event,
//       spell and fields of the rows a fixture keeps) and to its player's alias by the rows on that player.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { AP_DEBUFFS, ATTACKER_NAMES, BLOOD_BEAST, CALIBRATION_SPELLS, COOLDOWNS, SCENT_OF_BLOOD, type Fixture, type Row } from "./uwu-calibrate.ts";

const SITE = "https://uwu-logs.xyz";
const SERVER = "Rising-Gods";
const CACHE = "data/uwu-cache";
const AGENT = "wotlk-training-tool";
let last = 0;

async function post(path: string, body: unknown): Promise<string> {
  const key = createHash("sha1").update(path + JSON.stringify(body)).digest("hex");
  const file = join(CACHE, `${key}.json`);
  if (existsSync(file)) return readFileSync(file, "utf8");
  const wait = last + 1500 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const res = await fetch(SITE + path, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": AGENT }, body: body === undefined ? null : JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path}: ${res.status} ${text.slice(0, 200)}`);
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(file, text);
  return text;
}

/** A page (the entities list), cached as post's answers. */
async function get(path: string): Promise<string> {
  const key = createHash("sha1").update("GET " + path).digest("hex");
  const file = join(CACHE, `${key}.html`);
  if (existsSync(file)) return readFileSync(file, "utf8");
  const wait = last + 1500 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const res = await fetch(SITE + path, { headers: { "User-Agent": AGENT } });
  const text = await res.text();
  // The site answers a failure with status 200 and an error page: not kept.
  if (!res.ok || text.includes("Error occured in the backend")) throw new Error(`${path}: ${res.status} ${text.match(/<p>([^<]*Error[^<]*)<\/p>/)?.[1] ?? ""}`);
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(file, text);
  return text;
}

type TopRow = [string, number, string, string, number, number, number, unknown];

async function list(boss: string, mode: string, count: number): Promise<void> {
  const rows = JSON.parse(await post("/top", { server: SERVER, boss, mode, best_only: false, class_i: "-1", spec_i: "-1", sort_by: "head-date", limit: 10000, externals: false })) as TopRow[];
  const reports = new Map<string, number>();
  for (const [report, duration] of rows) if (!reports.has(report)) reports.set(report, duration);
  const newest = [...reports].sort((a, b) => b[0].localeCompare(a[0])).slice(0, count);
  for (const [report, duration] of newest) console.log(`${report}--${SERVER}\t${duration.toFixed(1)} s`);
}

type Event = [number, string, string, string, string, string];

async function fetchFight(report: string, slug: string, mode: string, out?: string, calibration = false): Promise<void> {
  const segments = JSON.parse(await post(`/reports/${report}/report_slices/`, { boss: slug })) as string[];
  const kill = segments.map((s, i) => [s, i] as const).filter(([s]) => s.endsWith("Kill")).at(-1);
  if (!kill) throw new Error(`${report}: no kill of ${slug} (segments ${segments.join(", ")})`);
  const attempt = String(kill[1]);
  const classes = JSON.parse(await post(`/reports/${report}/players_classes/`, undefined)) as Record<string, string>;
  const names = Object.keys(classes).sort();
  const alias = new Map(names.map((n, i) => [n, `p${String(i + 1).padStart(2, "0")}`]));
  const events = new Map<string, [number, string, string, string, number, string]>();
  const auras: [number, string, string, string, number, string][] = [];
  const swings = new Map<string, string>(); // a swing seen in both players' answers once: its target
  let duration = 0;
  const players: { id: string; cls: string; present: boolean }[] = [];
  const answers: { player: string; alias: string; data: Record<string, Event[]> }[] = [];
  for (const name of names) {
    const answer = JSON.parse(await post(`/reports/${report}/casts/`, { name, boss: slug, attempt })) as { DATA: Record<string, Event[]>; RDURATION: string };
    const data = answer.DATA ?? {};
    answers.push({ player: name, alias: alias.get(name)!, data });
    duration = Math.max(duration, parseFloat(answer.RDURATION ?? "0"));
    players.push({ id: alias.get(name)!, cls: classes[name]!, present: Object.keys(data).length > 0 });
    for (const [spell, list] of Object.entries(data)) for (const [t, ev, src, dst, _guid, fields] of list) {
      if (/^SWING_/.test(ev) && !alias.has(src) && alias.has(dst)) swings.set(JSON.stringify([t, src, dst, ev, fields]), alias.get(dst)!);
      if (alias.has(src) && alias.has(dst) && (ev === "SPELL_AURA_APPLIED" || ev === "SPELL_AURA_REMOVED")) {
        auras.push([t, ev, alias.get(src)!, alias.get(dst)!, Number(spell), fields]);
        continue;
      }
      // A player's own action is not this fixture's (rotations are a later stage), except damage a player deals itself: boss
      // mechanics cast through the victim land there (Bone Spike Graveyard makes each target cast 69062 on itself, l.565).
      if (alias.has(src) && !(src === dst && /_DAMAGE$|_MISSED$/.test(ev))) continue;
      const row: [number, string, string, string, number, string] = [t, ev, src, alias.get(dst) ?? dst, Number(spell), fields];
      events.set(JSON.stringify(row), row);
    }
  }
  const hits = new Map<string, number>();
  for (const dst of swings.values()) hits.set(dst, (hits.get(dst) ?? 0) + 1);
  const tanks = new Set([...hits].filter(([, n]) => n >= 20).map(([id]) => id));
  for (const row of auras) if (tanks.has(row[3]) && (!calibration || COOLDOWNS.has(row[4]))) events.set(JSON.stringify(row), row);
  if (calibration) for (const [key, row] of events) if (!/^SWING_/.test(row[1]) && !CALIBRATION_SPELLS.has(row[4]) && !COOLDOWNS.has(row[4])) events.delete(key);
  const sorted = [...events.values()].sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
  // Each attacker the calibration reads, asked for by its guid (the entities page): its own swings, and the auras it gains and
  // loses: its own buffs (Vampiric Might, Blood Power) and the raid's attack-power debuffs (AP_DEBUFFS) on it.
  const known = ATTACKER_NAMES[slug] ?? [];
  // The kill's page (the whole report's can fail on the site, and a boss after a wipe is a new guid); its names are the uploader's
  // client's, enGB or deDE.
  const page = await get(`/reports/${report}/entities/?boss=${slug}&mode=${mode}&attempt=${attempt}`);
  const entities = [...page.matchAll(/player\/(0x[0-9A-F]+)\/(?:\?[^"]*)?">([^<]+)</g)].map((m) => [m[1]!, m[2]!.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&")] as const);
  const guids = entities.filter(([, name]) => known.includes(name));
  // The creatures' names (guid high 0xF130 a creature, 0xF150 a vehicle such as Saurfang; a summon's owner in brackets, left out)
  // and the calibrated attackers' (a Fanatic keeps its guid and entity name as a Deformed Fanatic): every other name in a row, a
  // player outside the class list or a pet (0xF140), becomes o01, o02 … in order of appearance, as no player's or pet's name may
  // reach a fixture.
  const npcs = new Set([...entities.filter(([g]) => /^0xF1[35]0/.test(g)).map(([, name]) => name.replace(/ \([^)]*\)$/, "")), ...Object.values(ATTACKER_NAMES).flat()]);
  const creatures: { id: string; name: string; events: [number, string, string, string, number, string][] }[] = [];
  for (const [guid, entity] of guids) {
    const answer = JSON.parse(await post(`/reports/${report}/casts/`, { name: guid, boss: slug, attempt })) as { DATA: Record<string, Event[]> };
    const rows: [number, string, string, string, number, string][] = [];
    for (const [spell, list] of Object.entries(answer.DATA ?? {})) for (const [t, ev, src, dst, g, fields] of list) {
      const id = Number(spell);
      if (/^SWING_/.test(ev) && known.includes(src) && alias.has(dst)) rows.push([t, ev, src, alias.get(dst)!, id, fields]);
      else if (/^SPELL_AURA_/.test(ev) && g === guid && known.includes(dst) && (AP_DEBUFFS.has(id) || src === dst)) rows.push([t, ev, alias.get(src) ?? src, dst, id, fields]);
    }
    if (rows.length) creatures.push({ id: "", name: entity, events: rows.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1])) });
  }
  creatures.sort((a, b) => a.events[0]![0] - b.events[0]![0]).forEach((c, i) => { c.id = `c${String(i + 1).padStart(2, "0")}`; });
  const others = new Map<string, string>();
  const anon = (name: string): string => {
    if (/^p\d\d$/.test(name) || npcs.has(name)) return name;
    if (!others.has(name)) others.set(name, `o${String(others.size + 1).padStart(2, "0")}`);
    return others.get(name)!;
  };
  for (const row of [...sorted, ...creatures.flatMap((c) => c.events)]) { row[2] = anon(row[2]); row[3] = anon(row[3]); }
  const stamp = report.split("--").slice(0, 2).join("--"); // the upload's date and time, not the uploader's name
  const file = out ?? join("tests/fixtures/uwu", slug, `${mode}-${stamp}.json`);
  mkdirSync(dirname(file), { recursive: true });
  // Two uploads can share a minute (two raids, or one raid uploaded twice): the evening is the report's hash, without its name.
  const evening = createHash("sha1").update(report).digest("hex").slice(0, 10);
  const beasts = beastAuras(answers);
  const fixture = { source: { site: SITE, report: `${stamp} (${SERVER})`, evening, boss: slug, mode, segment: kill[0], duration }, players: players.filter((p) => p.present).map(({ id, cls }) => ({ id, cls })), creatures, ...(beasts.length ? { beastAuras: beasts } : {}), events: sorted };
  writeFileSync(file, JSON.stringify(fixture).replace(/\],\[/g, "],\n["));
  console.log(`${file}: ${sorted.length} events, ${fixture.players.length} players, ${creatures.length} creatures, ${duration.toFixed(1)} s`);
}

const isBeast = (name: string): boolean => (BLOOD_BEAST.names as readonly string[]).includes(name);

/**
 * Fixture.beastAuras from one fight's answers: each player's own AP_DEBUFFS on a Blood Beast (src the answer's player, so each
 * once), the beast by its guid (the row's guid column is the target's) as b01, b02 … in order of its first row in any answer.
 */
function beastAuras(answers: { player: string; alias: string; data: Record<string, Event[]> }[]): Row[] {
  const first = new Map<string, number>(), rows = new Map<string, Row & { guid?: string }>();
  for (const { player, alias, data } of answers) for (const [spell, list] of Object.entries(data)) for (const [t, ev, src, dst, guid, fields] of list) {
    if (!isBeast(dst)) continue;
    if (!first.has(guid) || first.get(guid)! > t) first.set(guid, t);
    if (src !== player || !AP_DEBUFFS.has(Number(spell)) || !/^SPELL_AURA_(APPLIED|REMOVED|REFRESH)$/.test(ev)) continue;
    const row: Row = [t, ev, alias, guid, Number(spell), fields];
    rows.set(JSON.stringify(row), row);
  }
  const order = [...first].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([g]) => g);
  const id = (g: string): string => `b${String(order.indexOf(g) + 1).padStart(2, "0")}`;
  return [...rows.values()].map((r): Row => [r[0], r[1], r[2], id(r[3]), r[4], r[5]]).sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]) || a[3].localeCompare(b[3]));
}

/** The fixtures under dir, with their paths. */
function fixtureFiles(dir: string): string[] {
  return readdirSync(dir).sort().flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? fixtureFiles(path) : name.endsWith(".json") ? [path] : [];
  });
}

/**
 * The beast-auras command (see the head): every cached answer that names a Blood Beast, matched to the fixtures it shares 5 damage
 * rows or more with (a row: time, event, spell, fields of a damage row not sourced by a player), its player's alias the one most of
 * those rows on that player give; then beastAuras of each fixture's answers, and for a calibration fixture Scent of Blood's rows on the answers'
 * players. Nothing is fetched.
 */
function backfillBeastAuras(dir: string): void {
  const files = fixtureFiles(dir), fixtures = files.map((file) => JSON.parse(readFileSync(file, "utf8")) as Fixture);
  const index = new Map<string, number[]>();
  // Only damage rows: their amounts tell fights apart (an aura row's time and fields repeat from kill to kill, as the timers are fixed).
  fixtures.forEach((f, i) => { for (const e of f.events) if (!/^p\d\d$/.test(e[2]) && /_DAMAGE$/.test(e[1])) { const key = `${e[0]}|${e[1]}|${e[4]}|${e[5]}`; index.set(key, [...(index.get(key) ?? []), i]); } });
  const linked = fixtures.map(() => [] as { player: string; alias: string; data: Record<string, Event[]> }[]);
  let unresolved = 0;
  for (const name of readdirSync(CACHE).filter((n) => n.endsWith(".json")).sort()) {
    const text = readFileSync(join(CACHE, name), "utf8");
    if (!BLOOD_BEAST.names.some((n) => text.includes(n))) continue;
    let answer: { DATA?: Record<string, Event[]>; NAME?: string };
    try { answer = JSON.parse(text); } catch { continue; }
    if (!answer?.DATA || !answer.NAME) continue;
    const votes = new Map<number, number>(), aliases = new Map<number, Map<string, number>>();
    for (const [spell, list] of Object.entries(answer.DATA)) for (const [t, ev, src, dst, , fields] of list) {
      if (src === answer.NAME) continue;
      for (const i of index.get(`${t}|${ev}|${spell}|${fields}`) ?? []) {
        votes.set(i, (votes.get(i) ?? 0) + 1);
        if (dst !== answer.NAME) continue;
        const row = fixtures[i]!.events.find((e) => e[0] === t && e[1] === ev && e[4] === Number(spell) && e[5] === fields && /^p\d\d$/.test(e[3]));
        if (row) { const m = aliases.get(i) ?? new Map<string, number>(); m.set(row[3], (m.get(row[3]) ?? 0) + 1); aliases.set(i, m); }
      }
    }
    for (const [i, n] of votes) {
      if (n < 5) continue;
      const alias = [...(aliases.get(i) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (!alias) { unresolved++; continue; }
      linked[i]!.push({ player: answer.NAME, alias, data: answer.DATA });
    }
  }
  fixtures.forEach((f, i) => {
    const answers = linked[i]!;
    const beasts = beastAuras(answers);
    let events = f.events;
    if (/[\\/]calibration[\\/]/.test(files[i]!)) {
      const seen = new Set(events.map((e) => JSON.stringify(e)));
      const scent: Row[] = [];
      for (const { alias, data } of answers) for (const [t, ev, src, dst, , fields] of data[String(SCENT_OF_BLOOD)] ?? []) {
        if (!isBeast(src) || dst === src) continue;
        const row: Row = [t, ev, src, alias, SCENT_OF_BLOOD, fields];
        if (answers.some((a) => a.player === dst) && !seen.has(JSON.stringify(row))) { seen.add(JSON.stringify(row)); scent.push(row); }
      }
      // Stable: the rows already there keep their order among equal keys, as the fetch sorted them.
      events = [...events, ...scent].sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
    }
    const { beastAuras: _old, events: _events, ...rest } = f;
    const { source, players, creatures, ...others } = rest;
    const out = { source, players, creatures, ...others, ...(beasts.length ? { beastAuras: beasts } : {}), events };
    writeFileSync(files[i]!, JSON.stringify(out).replace(/\],\[/g, "],\n["));
    console.log(`${files[i]}: ${answers.length} answers, ${beasts.length} beast auras, ${events.length - f.events.length} Scent of Blood rows added`);
  });
  if (unresolved) console.log(`${unresolved} answers matched a fight but no player's alias`);
}

async function modes(report: string, boss: string): Promise<void> {
  const found: string[] = [];
  for (const mode of ["10N", "10H", "25N", "25H"]) {
    const rows = JSON.parse(await post("/top", { server: SERVER, boss, mode, best_only: false, class_i: "-1", spec_i: "-1", sort_by: "head-date", limit: 10000, externals: false })) as TopRow[];
    if (rows.some(([r]) => r === report.replace(/--Rising-Gods$/, ""))) found.push(mode);
  }
  console.log(found.join(" ") || "none");
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === "list") await list(args[0]!, args[1]!, Number(args[2] ?? 10));
else if (cmd === "modes") await modes(args[0]!, args[1]!);
else if (cmd === "fetch") {
  const flags = args.filter((a) => a.startsWith("--")), rest = args.filter((a) => !a.startsWith("--"));
  await fetchFight(rest[0]!.replace(/--Rising-Gods$/, "") + "--Rising-Gods", rest[1]!, rest[2]!, rest[3], flags.includes("--calibration"));
}
else if (cmd === "beast-auras") backfillBeastAuras(args[0] ?? "tests/fixtures/uwu/deathbringer-saurfang");
else throw new Error("usage: node tools/uwu-fetch.ts list <boss> <mode> [count] | fetch <report> <boss-slug> <mode> [out] | beast-auras [dir]");
