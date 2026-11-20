import { test } from "node:test";
import assert from "node:assert/strict";
import { dist, angleTo, moveTowards, offset } from "../src/engine/geometry.ts";

test("distance, angle, a capped step towards a point, and a point at an angle", () => {
  assert.equal(dist({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
  assert.equal(angleTo({ x: 0, y: 0 }, { x: 0, y: 1 }), Math.PI / 2);
  assert.deepEqual(moveTowards({ x: 0, y: 0 }, { x: 10, y: 0 }, 4), { x: 4, y: 0 });
  assert.deepEqual(moveTowards({ x: 0, y: 0 }, { x: 3, y: 0 }, 4), { x: 3, y: 0 });
  const p = offset({ x: 1, y: 1 }, 0, 2);
  assert.ok(Math.abs(p.x - 3) < 1e-12 && Math.abs(p.y - 1) < 1e-12);
});
