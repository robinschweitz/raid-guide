// The matrix the page reads the screen in (pick, groundPoint, project): the camera's at its distance after collision, the zoom left alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { WorldView } from "../src/world3d/WorldView.ts";

const drawn = (distance: number, seated: number) => {
  const camera = { distance, viewProjection(aspect: number) { return [this.distance, aspect]; } };
  const m = WorldView.prototype.drawnViewProjection.call({ camera, cameraSeated: seated } as never, 1.5) as unknown as number[];
  return { m, after: camera.distance };
};

test("drawnViewProjection uses the distance after collision and leaves the zoom", () => {
  assert.deepEqual(drawn(20, 7), { m: [7, 1.5], after: 20 });
});

test("before the first frame it uses the zoom", () => {
  assert.deepEqual(drawn(20, 0), { m: [20, 1.5], after: 20 });
});
