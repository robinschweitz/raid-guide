// Exports a boss's names, yells and their sounds from AzerothCore's database into his boss module
// (game text from game data, decision 9): creature_template(_locale) for the names, creature_text
// joined to broadcast_text(_locale) for the yells in enGB and deDE, and the SoundEntries ids of the
// voice. The database password stays inside the container (MYSQL_ROOT_PASSWORD).
//   node tools/boss-texts.ts <boss id> <creature entry> … > src/engine/bosses/<boss id>/texts.json
//   node tools/boss-texts.ts marrowgar 36612 36619 > src/engine/bosses/marrowgar/texts.json
//   node tools/boss-texts.ts saurfang 37813 38508 --skip 37813:3 > src/engine/bosses/saurfang/texts.json
// A woman's yells stand in the FemaleText columns alone (Blood-Queen Lana'thel 37955).
// --skip <entry>:<group> leaves out a group the boss's script never speaks (a narration row; the script
// says so), which may have no deDE row.
// --same <entry>: a proper name that is the same in both languages and has no deDE row (Terenas Menethil 36823).
// A name or yell without its deDE row is an error: the texts would be half (decision 10).

import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const skips = new Set<string>();
for (let i = args.indexOf("--skip"); i >= 0; i = args.indexOf("--skip")) { skips.add(args[i + 1] ?? ""); args.splice(i, 2); }
const same = new Set<number>();
for (let i = args.indexOf("--same"); i >= 0; i = args.indexOf("--same")) { same.add(Number(args[i + 1])); args.splice(i, 2); }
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

const names: Record<number, { enGB: string; deDE: string }> = {};
for (const [entry, name, german] of query(`SELECT t.entry, t.name, l.Name FROM creature_template t LEFT JOIN creature_template_locale l ON l.entry=t.entry AND l.locale="deDE" WHERE t.entry IN (${ids})`))
  names[Number(entry)] = { enGB: name!, deDE: same.has(Number(entry)) ? name! : need(german, `name of creature ${entry}`) };

const texts = query(`SELECT c.CreatureID, c.GroupID, c.ID, c.Type, c.Sound, IF(b.MaleText<>"",b.MaleText,b.FemaleText), IF(l.MaleText<>"",l.MaleText,l.FemaleText) FROM creature_text c
  LEFT JOIN broadcast_text b ON b.ID=c.BroadcastTextId LEFT JOIN broadcast_text_locale l ON l.ID=c.BroadcastTextId AND l.locale="deDE"
  WHERE c.CreatureID IN (${ids}) ORDER BY c.CreatureID, c.GroupID, c.ID`)
  .filter(([creature, group]) => !skips.has(`${creature}:${group}`))
  .map(([creature, group, id, type, sound, english, german]) => ({
    creature: Number(creature), group: Number(group), id: Number(id),
    /** 12 say, 14 yell, 16 emote, 41 boss emote (ChatMsg). */
    type: Number(type), sound: Number(sound), enGB: english!, deDE: need(german, `text ${creature}/${group}/${id}`),
  }));

process.stdout.write(JSON.stringify({ source: "AzerothCore acore_world: creature_template(_locale), creature_text, broadcast_text(_locale)", names, texts }, null, 2) + "\n");
