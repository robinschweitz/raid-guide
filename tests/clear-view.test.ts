import assert from "node:assert/strict";
import { test } from "node:test";
import { clearestYaw, throughBox } from "../src/world3d/ClearView.ts";

const at = { x: 0, y: 0, z: 0, pitch: 1, distance: 80 };

test("the first direction stays when nothing hides the room", () => {
  assert.equal(clearestYaw(at, Math.PI / 2, () => false), Math.PI / 2);
});

test("a wall on the camera's side turns the view to the nearest free direction", () => {
  // Looking along +y the camera stands at -y; everything seen from y < -20 is hidden.
  const yaw = clearestYaw(at, Math.PI / 2, (_, eye) => eye[1]! < -20);
  const eyeY = -Math.sin(yaw) * Math.cos(1) * 80;
  assert.ok(eyeY >= -20);
  assert.ok(Math.abs(yaw - Math.PI / 2) <= Math.PI / 2 + 1e-9);
});

test("a segment through a box, past it, and short of it", () => {
  const box = [-1, -1, 0, 1, 1, 10];
  assert.equal(throughBox([-5, 0, 5], [5, 0, 5], box), true);
  assert.equal(throughBox([-5, 2, 5], [5, 2, 5], box), false);
  assert.equal(throughBox([-5, 0, 5], [-2, 0, 5], box), false);
  assert.equal(throughBox([0, 0, 5], [0, 0, 20], box), true);
});
