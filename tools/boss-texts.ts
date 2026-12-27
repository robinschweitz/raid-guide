// Exports a boss's names, yells and their sounds from AzerothCore's database into his boss module
// (game text from game data, decision 9): creature_template(_locale) for the names, creature_text
// joined to broadcast_text(_locale) for the yells in enGB and deDE, and the SoundEntries ids of the
// voice. The database password stays inside the container (MYSQL_ROOT_PASSWORD).
//   node tools/boss-texts.ts <boss id> <creature entry> … > src/engine/bosses/<boss id>/texts.json
//   node tools/boss-texts.ts marrowgar 36612 36619 > src/engine/bosses/marrowgar/texts.json
//   node tools/boss-texts.ts saurfang 37813 38508 37200 37830 37187 37188 37879 37880 --skip 37813:3 --skip 37200:6 --skip 37200:8 --skip 37200:11
//     --skip 37187:7 --skip 37187:8 --skip 37187:9 > src/engine/bosses/saurfang/texts.json
// A woman's yells stand in the FemaleText columns alone (Blood-Queen Lana'thel 37955).
// --skip <entry>:<group> leaves out a group the boss's script never speaks (a narration row; the script
// says so), which may have no deDE row.
// --same <entry>: a proper name that is the same in both languages and has no deDE row (Terenas Menethil 36823).
// --dump: read the same tables from AzerothCore's own dump (.pb-build/data/sql/base/db_world) instead of the running database.
// A text's `emote` is creature_text's Emote column (Emotes.dbc), the gesture the speaker makes with it (CreatureTextMgr.cpp SendEmote).
// A name or yell without its deDE row is an error: the texts would be half (decision 10).

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const skips = new Set<string>();
for (let i = args.indexOf("--skip"); i >= 0; i = args.indexOf("--skip")) { skips.add(args[i + 1] ?? ""); args.splice(i, 2); }
const same = new Set<number>();
for (let i = args.indexOf("--same"); i >= 0; i = args.indexOf("--same")) { same.add(Number(args[i + 1])); args.splice(i, 2); }
const dump = args.includes("--dump");
if (dump) args.splice(args.indexOf("--dump"), 1);
const [boss, ...rest] = args;
const entries = rest.map(Number).filter((n) => n > 0);
if (!boss || !entries.length) { console.error("usage: node tools/boss-texts.ts <boss id> <creature entry> …"); process.exit(1); }
/** A deDE row; a missing one is an error, never an empty text. */
const need = (text: string | undefined, what: string): string => {
  if (!text) { console.error(`${boss}: no deDE ${what}: the texts would be half (decision 10)`); process.exit(1); }
  return text;
};
const ids = entries.join(",");

function query(sql: string): string[][] {
  const out = execFileSync("docker", ["exec", "wotlk-browser-ac-database", "sh", "-c",
    `mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B -N --default-character-set=utf8mb4 acore_world -e '${sql.replace(/'/g, "'\\''")}' 2>/dev/null`], { encoding: "utf8" });
  return out.split("\n").filter((line) => line.length).map((line) => line.split("\t").map((cell) => (cell === "NULL" ? "" : cell)));
}

/** A dump's rows whose first column is one of these: every value as text, NULL as "". */
function rows(table: string, wanted: ReadonlySet<string>): string[][] {
  const out: string[][] = [];
  for (const line of readFileSync(`.pb-build/data/sql/base/db_world/${table}.sql`, "utf8").split("\n")) {
    const id = /^\((\d+),/.exec(line)?.[1];
    if (id === undefined || !wanted.has(id)) continue;
    const cells: string[] = [];
    for (let i = 1; i < line.length;) {
      let cell = "";
      if (line[i] === "'") {
        for (i++; line[i] !== "'"; i++) { if (line[i] === "\\") { i++; cell += line[i] === "n" ? "\n" : line[i] === "r" ? "\r" : line[i]; } else cell += line[i]; }
        i++;
      } else { while (line[i] !== "," && line[i] !== ")") cell += line[i++]; if (cell === "NULL") cell = ""; }
      cells.push(cell);
      if (line[i] === ")") break;
      i++;
    }
    out.push(cells);
  }
  return out;
}

/** The two questions below, asked of the dump. */
function fromDump(): { named: string[][]; said: string[][] } {
  const own = new Set(entries.map(String));
  const german = new Map(rows("creature_template_locale", own).filter((r) => r[1] === "deDE").map((r) => [r[0]!, r[2]!]));
  // creature_template: entry, difficulty_entry_1–3, KillCredit1–2, name.
  const named = rows("creature_template", own).map((r) => [r[0]!, r[6]!, german.get(r[0]!) ?? ""]);
  const texts = rows("creature_text", own), broadcasts = new Set(texts.map((r) => r[10]!));
  const english = new Map(rows("broadcast_text", broadcasts).map((r) => [r[0]!, r[2]! || r[3]!]));
  const translated = new Map(rows("broadcast_text_locale", broadcasts).filter((r) => r[1] === "deDE").map((r) => [r[0]!, r[2]! || r[3]!]));
  return { named, said: texts.map((r) => [r[0]!, r[1]!, r[2]!, r[4]!, r[9]!, english.get(r[10]!) ?? "", translated.get(r[10]!) ?? "", r[7]!]) };
}

const { named, said } = dump ? fromDump() : {
  named: query(`SELECT t.entry, t.name, l.Name FROM creature_template t LEFT JOIN creature_template_locale l ON l.entry=t.entry AND l.locale="deDE" WHERE t.entry IN (${ids}) ORDER BY t.entry`),
  said: query(`SELECT c.CreatureID, c.GroupID, c.ID, c.Type, c.Sound, IF(b.MaleText<>"",b.MaleText,b.FemaleText), IF(l.MaleText<>"",l.MaleText,l.FemaleText), c.Emote FROM creature_text c
  LEFT JOIN broadcast_text b ON b.ID=c.BroadcastTextId LEFT JOIN broadcast_text_locale l ON l.ID=c.BroadcastTextId AND l.locale="deDE"
  WHERE c.CreatureID IN (${ids}) ORDER BY c.CreatureID, c.GroupID, c.ID`),
};
const names: Record<number, { enGB: string; deDE: string }> = {};
for (const [entry, name, german] of named) names[Number(entry)] = { enGB: name!, deDE: same.has(Number(entry)) ? name! : need(german, `name of creature ${entry}`) };

const texts = said.filter(([creature, group]) => !skips.has(`${creature}:${group}`))
  .map(([creature, group, id, type, sound, english, german, emote]) => ({
    creature: Number(creature), group: Number(group), id: Number(id),
    /** 12 say, 14 yell, 16 emote, 41 boss emote (ChatMsg). */
    type: Number(type), sound: Number(sound), ...(Number(emote) ? { emote: Number(emote) } : {}), enGB: english!, deDE: need(german, `text ${creature}/${group}/${id}`),
  }));

process.stdout.write(JSON.stringify({ source: "AzerothCore acore_world: creature_template(_locale), creature_text, broadcast_text(_locale)", names, texts }, null, 2) + "\n");
