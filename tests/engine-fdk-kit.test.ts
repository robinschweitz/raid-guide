import { test } from "node:test";
import assert from "node:assert/strict";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { frostLab, frostSheet } from "./frost-helpers.ts";

// Horn of Winter 57623 is not in it: Task 10 stopped at a design question (docs/night-report-frost-dk.md); it stays in FIXED_SHARE.
test("the kit of S12a1", () => {
  assert.deepEqual([...KITS["deathknight:melee"]!].sort(), [45529, 47528, 47568, 49909, 49921, 49930, 49938, 50842, 51271, 51411, 51425, 55268].sort());
});

// The first refusal met is Improved Blood Presence's 63611 (spell_dk_improved_blood_presence_triggered, DK l.499–528: a heal of 4 % of the
// damage done, 50475): a part the plan's S12a2 list did not name; an open point for S12a2 (docs/night-report-frost-dk.md).
test("the full premade (every proc kept) is refused at enable, naming a part not yet built (S12a2's, or Improved Blood Presence's script)", () => {
  const lab = frostLab(() => null, { sheet: frostSheet() });
  assert.throws(() => enableCaster(lab.dk), /51465|51460|spell_dk_necrosis|49628|70656|71226|67702|71519|63611|spell_dk_improved_blood_presence_triggered/);
});
