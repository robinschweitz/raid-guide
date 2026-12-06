// S7a1 Task 9: the kit so far, and enableCaster's checkKit with every proc S7a1 built kept; the full premade's sheet still names an S7a2
// proc (Renewed Hope, Inspiration, Focused Will, Inner Fire's charges).
import { test } from "node:test";
import assert from "node:assert/strict";
import { KITS } from "../src/engine/character/specs.ts";
import { priestLab } from "./priest-helpers.ts";

const S7A1_PROCS = [52800, 59891, 47537, 47517, 47515, 70770];

test("S7a1's kit: PW:S, Flash Heal, Greater Heal, Binding Heal, Desperate Prayer, Renew, Prayer of Healing", () => {
  assert.deepEqual([...KITS["priest:healer"]!].sort(), [48066, 48071, 48063, 48120, 48173, 48068, 48072].sort());
});

test("enableCaster passes checkKit with every proc S7a1 built kept, and names an S7a2 proc when the full sheet is used", () => {
  priestLab(() => null, { enable: true, keep: S7A1_PROCS });
  // The full premade's sheet still holds Renewed Hope, Inspiration, Focused Will and Inner Fire's procs: S7a2's.
  assert.throws(() => priestLab(() => null, { enable: true, full: true }), /57472|15363|45244|48168|not built/);
});
