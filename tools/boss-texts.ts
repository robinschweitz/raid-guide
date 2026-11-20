// Exports a boss's names, yells and their sounds from AzerothCore's database into the training page's
// data (game text from game data, decision 9): creature_template(_locale) for the names, creature_text
// joined to broadcast_text(_locale) for the yells in enGB and deDE, and the SoundEntries ids of the
// voice. The database password stays inside the container (MYSQL_ROOT_PASSWORD).
//   node tools/boss-texts.ts 36612 36619 > src/training/data/marrowgar.texts.json

import { execFileSync } from "node:child_process";

const entries = process.argv.slice(2).map(Number).filter((n) => n > 0);
if (!entries.length) { console.error("usage: node tools/boss-texts.ts <creature entry> …"); process.exit(1); }
const ids = entries.join(",");

function query(sql: string): string[][] {
  const out = execFileSync("docker", ["exec", "wotlk-browser-ac-database", "sh", "-c",
    `mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B -N --default-character-set=utf8mb4 acore_world -e '${sql.replace(/'/g, "'\\''")}' 2>/dev/null`], { encoding: "utf8" });
  return out.split("\n").filter((line) => line.length).map((line) => line.split("\t").map((cell) => (cell === "NULL" ? "" : cell)));
}

const names: Record<number, { enGB: string; deDE: string }> = {};
for (const [entry, name, german] of query(`SELECT t.entry, t.name, l.Name FROM creature_template t LEFT JOIN creature_template_locale l ON l.entry=t.entry AND l.locale="deDE" WHERE t.entry IN (${ids})`))
  names[Number(entry)] = { enGB: name!, deDE: german || "" };

const texts = query(`SELECT c.CreatureID, c.GroupID, c.ID, c.Type, c.Sound, b.MaleText, l.MaleText FROM creature_text c
  LEFT JOIN broadcast_text b ON b.ID=c.BroadcastTextId LEFT JOIN broadcast_text_locale l ON l.ID=c.BroadcastTextId AND l.locale="deDE"
  WHERE c.CreatureID IN (${ids}) ORDER BY c.CreatureID, c.GroupID, c.ID`)
  .map(([creature, group, id, type, sound, english, german]) => ({
    creature: Number(creature), group: Number(group), id: Number(id),
    /** 12 say, 14 yell, 16 emote, 41 boss emote (ChatMsg). */
    type: Number(type), sound: Number(sound), enGB: english!, deDE: german || "",
  }));

process.stdout.write(JSON.stringify({ source: "AzerothCore acore_world: creature_template(_locale), creature_text, broadcast_text(_locale)", names, texts }, null, 2) + "\n");
