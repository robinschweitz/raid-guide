// M2 bones and animation (src/world3d/M2Animation.ts) against the installed client: a rabbit.
import assert from "node:assert/strict";
import test from "node:test";
import { ClientArchives } from "../src/gateway/ClientArchives.ts";
import { ModelTables } from "../src/data/ModelTables.ts";
import { boneMatrices, findSequence, parseSkeleton, sampleTrack } from "../src/world3d/M2Animation.ts";
import { CLIENT_DIR, withClient } from "./support/glue.ts";

test("the rabbit's skeleton: bones, stand and run animations, moving bones", withClient, async () => {
  const chain = await ClientArchives.open(CLIENT_DIR, "deDE");
  const tables = await ModelTables.load(async (path) => chain.read(path));
  const skeleton = parseSkeleton(chain.read(tables.creature(328)!.model)!);
  assert.ok(skeleton.bones.length > 5);
  assert.ok(skeleton.bones.every((bone, i) => bone.parent < i), "parents come first");
  const stand = findSequence(skeleton, 0);
  const run = findSequence(skeleton, 5);
  assert.ok(stand >= 0 && run >= 0, `stand ${stand}, run ${run}`);
  const duration = skeleton.sequences[run]!.duration;
  const a = boneMatrices(skeleton, run, 0);
  const b = boneMatrices(skeleton, run, duration / 2);
  assert.ok(a.some((value, i) => Math.abs(value - b[i]!) > 1e-3), "running moves bones");
  assert.ok(a.every(Number.isFinite));
  // Without an animation every bone is the identity (the bind pose).
  const bind = boneMatrices(skeleton, -1, 0);
  assert.ok(Math.abs(bind[0]! - 1) < 1e-6 && Math.abs(bind[12]!) < 1e-6);
});

test("A track without a list for an animation takes its first (Wow.exe 0x82af40); interpolation 0 holds a key until the next", () => {
  const track = { globalSequence: -1, step: true, times: [Uint32Array.of(0, 100)], values: [Float32Array.of(3, 7)] };
  const at = (sequence: number, time: number) => { const out = [-1]; return sampleTrack(track, sequence, time, [], 1, out) ? out[0] : undefined; };
  assert.deepEqual([at(0, 0), at(0, 99), at(0, 100), at(2, 50)], [3, 3, 7, 3]);
  const blended = { ...track, step: false }, out = [-1];
  sampleTrack(blended, 1, 50, [], 1, out);
  assert.equal(out[0], 5);
  // A list that is there but empty has no value of its own.
  assert.equal(sampleTrack({ ...track, times: [track.times[0], undefined], values: [track.values[0], undefined] }, 1, 50, [], 1, [-1]), false);
});
