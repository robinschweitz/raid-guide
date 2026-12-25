import { test } from "node:test";
import assert from "node:assert/strict";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { frostLab, frostSheet } from "./frost-helpers.ts";

// Horn of Winter 57623 joined it on 17 Dec 2026 by the provision-hook route [Fable, 6 Dec 2026, decision on S12a1 Task 10].
test("the kit of S12a, with Horn of Winter, the full bar's spells and the ghouls (17 Dec 2026)", () => {
  assert.deepEqual([...KITS["deathknight:melee"]!].sort(), [45529, 47528, 47568, 49909, 49921, 49930, 49938, 50842, 51271, 51411, 51425, 55268, 57623,
    49924, 49895, 49941, 56222, 48792, 47476, 48263, 48265, 42650, 46584, 48707, 45524].sort());
});

for (const icc of [false, true])
  test(`the full premade enables: every proc, his gems and enchants (ICC buffs ${icc})`, () => {
    const lab = frostLab(() => null, { sheet: frostSheet(undefined, { icc, enhancements: true }) });
    assert.doesNotThrow(() => enableCaster(lab.dk));
  });
