import { test } from "node:test";
import assert from "node:assert/strict";
import { selectionRadius } from "../src/world3d/Selection.ts";

test("the selection circle's radius follows Wow.exe 0x720330: half the ground diagonal × scale, a root, at most 10 yd", () => {
  // Lord Marrowgar: CreatureModelData 3282 (BoneGuard) GeoBox, CreatureDisplayInfo 31119 scale 4.5: far over the cap.
  assert.equal(selectionRadius([-4.372, -5.813, -0.806, 5.313, 5.722, 8.636], 4.5), 10);
  // Bone Spike: CreatureModelData 3285 has no box, so the default 1.2 yd.
  assert.equal(selectionRadius([0, 0, 0, 0, 0, 0], 0.45), 1.2);
  // A small box: f = 0.5 × hypot(2, 2) = 1.414 ≤ 5, so r = sqrt(f).
  assert.ok(Math.abs(selectionRadius([-1, -1, 0, 1, 1, 2], 1) - Math.sqrt(Math.SQRT2)) < 1e-9);
  // Over 5 the growth term joins: f = 6 → sqrt(6) + 1 × 0.06.
  assert.ok(Math.abs(selectionRadius([0, 0, 0, 12, 0, 1], 1) - (Math.sqrt(6) + 0.06)) < 1e-9);
});
