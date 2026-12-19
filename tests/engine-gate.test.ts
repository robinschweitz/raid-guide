import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// The boss module's gate (spec step 8): code outside a boss's folder names no boss and none of his
// mechanics. Comments may cite him as an example or name his source files; the registry imports him.
const ROOTS = ["src/engine", "src/tactics", "src/training"];
// "storm" is Bone Storm's; the shaman's Thunderstorm (spell_sha_thunderstorm, its glyph) and Stormstrike (the Enhancement Shaman's), and the
// warrior's Bladestorm, and the paladin's Divine Storm (spell_pal_divine_storm, its _dummy, spell_gen_divine_storm_cd_reset) are no boss mechanic.
const WORDS = /marrowgar|spike|coldflame|(?<!thunder|blade|divine[ _]?)storm(?![ _]?strike)/i;
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name).replaceAll("\\", "/");
  if (path.startsWith("src/engine/bosses/")) return [];
  return statSync(path).isDirectory() ? files(path) : path.endsWith(".ts") ? [path] : [];
});
/** The code without comments (block comments, and line comments after code or at a line's start). */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((line) => line.replace(/(^|\s)\/\/.*$/, ""));

test("no code outside a boss's folder names a boss or his mechanics", () => {
  const found: string[] = [];
  for (const file of ROOTS.flatMap(files)) code(readFileSync(file, "utf8")).forEach((line, i) => { if (WORDS.test(line)) found.push(`${file}:${i + 1}: ${line.trim()}`); });
  assert.deepEqual(found, []);
});
