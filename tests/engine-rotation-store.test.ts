// S1d Task 4: the dev server's rotation store (/__rotation/<file>, src/engine/rotationStore.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rotationFile, rotationPost } from "../src/engine/rotationStore.ts";
import { ROTATION_FILES } from "../src/engine/rotations.ts";

const text = readFileSync("tests/golden/server/rotations/fire-mage.json", "utf8");

test("the files are the rotations', by file name: fire-mage holds mage:ranged, blood-dk deathknight:tank (S2c1 Task 12), resto-druid druid:healer (S3c1 Task 11), prot-paladin paladin:tank (S6c1 Task 9), disc-priest priest:healer (S7c1 Task 13)", () => {
  assert.deepEqual(ROTATION_FILES, { "mage:ranged": "fire-mage", "deathknight:tank": "blood-dk", "druid:healer": "resto-druid", "paladin:tank": "prot-paladin", "priest:healer": "disc-priest",
    // The bot rotations of 13 Dec 2026.
    "warlock:ranged": "affliction-warlock", "hunter:hunter": "marksmanship-hunter", "deathknight:melee": "frost-dk", "druid:ranged": "balance-druid",
    "priest:ranged": "shadow-priest", "shaman:ranged": "elemental-shaman", "shaman:melee": "enhancement-shaman", "paladin:melee": "ret-paladin",
    "paladin:healer": "holy-paladin",
    // 17 Dec 2026.
    "warrior:melee": "fury-warrior", "warrior:tank": "prot-warrior", "rogue:melee": "combat-rogue", "druid:melee": "feral-cat", "druid:tank": "feral-bear", "shaman:healer": "resto-shaman",
    // The Holy Priest, a second spec of priest:healer (17 Dec 2026).
    "priest:healer:holy": "holy-priest",
    // The further specs (17 Dec 2026, specs.ts specKey).
    "mage:ranged:arcane": "arcane-mage", "hunter:hunter:survival": "survival-hunter",
    // The spec keys (17 Dec 2026).
    "warrior:melee:arms": "arms-warrior",
    "rogue:melee:assassination": "assassination-rogue",
    "warlock:ranged:destruction": "destruction-warlock",
    // The Subtlety Rogue (17 Dec 2026, specs.ts specKey).
    "rogue:melee:subtlety": "subtlety-rogue",

    "hunter:hunter:beast-mastery": "beast-mastery-hunter",
    // 18 Dec 2026.
    "deathknight:melee:unholy": "unholy-dk", "mage:ranged:frost": "frost-mage", "warlock:ranged:demonology": "demonology-warlock" });
  assert.deepEqual(rotationFile("fire-mage"), { status: 200, text: "ok", spec: "mage:ranged" });
  assert.equal(rotationFile("Fire_Mage").status, 400);
  assert.equal(rotationFile("no-such-file").status, 404);
});

test("a save is written as two-space JSON with a newline, only when loadRotation takes it and it is this file's spec", () => {
  const ok = rotationPost("fire-mage", text);
  assert.equal(ok.status, 200);
  assert.deepEqual(JSON.parse(ok.write!), JSON.parse(text));
  assert.ok(ok.write!.endsWith("}\n") && ok.write!.includes('\n  "spec": "mage:ranged"'));
  assert.equal(rotationPost("fire-mage", "{ nope").status, 400);
  assert.match(rotationPost("fire-mage", JSON.stringify({ ...JSON.parse(text), spec: "warlock:ranged" })).text, /not the rotation of mage:ranged/);
  const bad = JSON.parse(text);
  bad.entries[2].when[0].manaBelow = 0;
  const refused = rotationPost("fire-mage", JSON.stringify(bad));
  assert.deepEqual([refused.status, refused.write], [400, undefined]);
  assert.match(refused.text, /manaBelow/);
  assert.equal(rotationPost("no-such-file", text).status, 404);
});
