// What the tactics editor's store of finished runs goes by: a version for each boss (tools/run-versions.ts), and what is cleared away (runCache.ts).

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { transformWithEsbuild } from "vite";
import { BOSSES } from "../src/engine/bosses/index.ts";
import { outdated, surplus } from "../src/tactics/runCache.ts";
import { RunVersions } from "../tools/run-versions.ts";

const SOURCE = resolve(import.meta.dirname, "../src");
const strip = async (code: string, file: string): Promise<string> =>
  (await transformWithEsbuild(code, file, { loader: "ts", minifyWhitespace: true, legalComments: "none", sourcemap: false, target: "esnext", tsconfigRaw: { compilerOptions: { verbatimModuleSyntax: true } } })).code;
const files = new RunVersions(SOURCE, strip).files();

test("every boss has a version, over the engine, its data and his own folder, and over no other boss's", async () => {
  const found = await files;
  assert.deepEqual(Object.keys(found).sort(), Object.keys(BOSSES).sort());
  for (const [id, all] of Object.entries(found)) {
    for (const file of ["tactics/simWorker.ts", "engine/liveRun.ts", "engine/bots.ts", "engine/combat.ts", "generated/characters.json", "engine/bosses/index.ts", `engine/bosses/${id}/index.ts`]) assert.ok(all.has(file), `${id}: ${file}`);
    const others = [...all.keys()].map((f) => /^engine\/bosses\/([^/]+)\//.exec(f)?.[1]).filter((boss) => boss !== undefined && boss !== id);
    assert.deepEqual([...new Set(others)], id === "dummy" ? ["marrowgar"] : [], id);
    // What only shows a fight does not play it again.
    assert.ok(![...all.keys()].some((f) => f.startsWith("world3d/") || f.startsWith("training/bossmod/") || f === "training/Hud.ts" || f === "tactics/TacticsPage.ts"), id);
  }
});

test("no boss's folder changes another's fight as it is loaded: only the registry hangs hooks in, by the boss's id", async () => {
  for (const [id, all] of Object.entries(await files)) for (const file of all.keys()) {
    if (!file.startsWith(`engine/bosses/${id}/`) || !file.endsWith(".ts")) continue;
    assert.doesNotMatch(await strip(await readFile(join(SOURCE, file), "utf8"), file), /\w+(?:Hooks|Tables)\b\s*(?:\.\w+\s*[(=]|\[[^\]]+\]\s*=[^=])/, file);
  }
});

test("a boss's version changes with his code and the engine's, not with a comment and not with another boss's", async () => {
  const folder = await mkdtemp(join(tmpdir(), "run-versions-"));
  try {
    const at = (file: string): string => join(folder, file), add = async (file: string, text: string): Promise<void> => writeFile(at(file), (await readFile(at(file), "utf8")) + text);
    for (const part of ["engine", "generated", "locale", "tactics", "training"]) await cp(join(SOURCE, part), at(part), { recursive: true });
    const versions = new RunVersions(folder, strip), first = await versions.versions();
    const changed = async (): Promise<string[]> => { const now = await versions.versions(), out = Object.keys(now).filter((id) => now[id] !== first[id]); Object.assign(first, now); return out.sort(); };
    assert.deepEqual(await changed(), []);
    await add("engine/bosses/halion/script.ts", "\n// A remark.\nexport type Nothing = never;\n");
    assert.deepEqual(await changed(), []);
    await add("training/Hud.ts", "\nexport const more = 1;\n");
    assert.deepEqual(await changed(), []);
    await add("engine/bosses/halion/script.ts", "\nexport const more = 1;\n");
    assert.deepEqual(await changed(), ["halion"]);
    await add("engine/bosses/marrowgar/script.ts", "\nexport const more = 1;\n");
    assert.deepEqual(await changed(), ["dummy", "marrowgar"]);
    await add("engine/combat.ts", "\nexport const more = 1;\n");
    assert.deepEqual(await changed(), Object.keys(BOSSES).sort());
    await add("generated/characters.json", "\n");
    assert.deepEqual(await changed(), Object.keys(BOSSES).sort());
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test("the store clears away what a boss's change has made useless, then the least recently used", () => {
  assert.equal(outdated("halion:a", "halion:b"), true);
  assert.equal(outdated("halion:a", "halion:a"), false);
  assert.equal(outdated("saurfang:a", "halion:b"), false);
  const rows = [
    { key: 1, at: 10, version: "halion:b", bytes: 40 }, { key: 2, at: 50, version: "halion:a", bytes: 40 }, { key: 3, at: 30, version: "saurfang:a", bytes: 40 }, { key: 4, at: 20, version: "saurfang:a", bytes: 40 },
  ];
  assert.deepEqual(surplus(rows, "halion:b", 1000), [2]);
  assert.deepEqual(surplus(rows, "halion:b", 90), [2, 1]);
});
