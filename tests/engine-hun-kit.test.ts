// S8a1 Task 16: the S8a1 kit enables with every proc and script aura of the premade's sheet but the S8a2 ones (LATER) [Q 5].
// Track Undead 19884 (Task 15) is not in it yet: Task 15 waits for tools/character-data.ts (docs/night-report-hunter.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { KITS } from "../src/engine/character/specs.ts";
import { hunterLab, hunterSheet, LATER } from "./hunter-helpers.ts";

test("the kit is S8a1's", () => {
  assert.deepEqual([...KITS["hunter:hunter"]!].sort((a, b) => a - b), [75, 3045, 23989, 34074, 49001, 49045, 49048, 49050, 49052, 53209, 53338, 61006, 61847].sort((a, b) => a - b));
});

test("enableCaster's kit check passes with the whole sheet but LATER", () => {
  const sheet = hunterSheet();
  const l = hunterLab(() => null, { sheet: { ...sheet, auras: sheet.auras.filter((id) => !LATER.includes(id)) }, enable: true });
  assert.ok(l.hunter);
});

test("each LATER aura but 61848 is refused by the kit check on its own (none is built by accident)", () => {
  // 61848 leaves a runner's sheet with its held Dragonhawk (enableCaster's runner sheet drops the held self buffs and their triggers); the
  // held 61847 brings it back as an aura of its own (S8a2 builds its Monkey Speed 60798).
  const sheet = hunterSheet();
  for (const id of LATER.filter((x) => x !== 61848)) {
    const auras = sheet.auras.filter((x) => !LATER.includes(x) || x === id);
    assert.throws(() => hunterLab(() => null, { sheet: { ...sheet, auras }, enable: true }), new RegExp(`aura ${id} `), `aura ${id}`);
  }
});

test("LATER holds exactly what S8a2 builds", () => {
  assert.deepEqual([...LATER].sort((a, b) => a - b), [34950, 57870, 61848, 70727, 70730, 71402, 71519].sort((a, b) => a - b));
});
