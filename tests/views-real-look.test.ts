// What the views draw after the client's data and code (26 Dec 2026): materials, beams, bones that face the camera, what holds
// between units, the look of a spell by its mode, creatures' weapons.
import assert from "node:assert/strict";
import test from "node:test";
import { CHAIN, comboId, readChainEffects, type ChainEffect } from "../src/data/ChainEffects.ts";
import { UNIT_FIELDS as F } from "../src/generated/protocol.ts";
import { arm, creatureWeaponEntries } from "../src/training/creatureWeapons.ts";
import { looksLike } from "../src/training/spellLooks.ts";
import type { WorldObject } from "../src/world/WorldState.ts";
import { acrossAxes, Beam } from "../src/world3d/Beam.ts";
import { axesInModel, boneMatrices, cameraAxes, type Bone, type Skeleton, type Track } from "../src/world3d/M2Animation.ts";
import { blends, materialState } from "../src/world3d/M2Material.ts";
import { lookAt, multiply, perspective } from "../src/world3d/Matrix.ts";
import { Vertices } from "../src/world3d/Particles.ts";

const near = (actual: readonly number[], expected: readonly number[], what?: string) =>
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]!) < 1e-5, `${what ?? ""} ${actual.join(", ")} is not ${expected.join(", ")}`));

test("a batch's material: flag 0x4 shows both sides, 0x8 skips the depth test, 0x10 alone stops the depth write (Wow.exe 0x81fe90)", () => {
  assert.deepEqual(materialState(0, 0), { blend: undefined, cull: true, depthTest: true, depthWrite: true });
  assert.deepEqual(materialState(1, 0x4), { blend: undefined, cull: false, depthTest: true, depthWrite: true });
  // The ice round Sindragosa's victims: blended, one-sided, no depth write in its first layer.
  assert.deepEqual(materialState(2, 17), { blend: ["SRC_ALPHA", "ONE_MINUS_SRC_ALPHA"], cull: true, depthTest: true, depthWrite: false });
  assert.equal(materialState(2, 0).depthWrite, true, "blending alone still writes depth");
  assert.equal(materialState(4, 0x8).depthTest, false);
  assert.deepEqual([3, 4, 5, 6].map((mode) => materialState(mode, 0).blend), [["ONE", "ONE"], ["SRC_ALPHA", "ONE"], ["DST_COLOR", "ZERO"], ["DST_COLOR", "SRC_COLOR"]]);
  assert.deepEqual(materialState(0, 0, 0.5).blend, ["SRC_ALPHA", "ONE_MINUS_SRC_ALPHA"], "a faded body blends");
  assert.ok(blends(0, 0.5) && blends(2, 1) && !blends(1, 1));
});

const EFFECT: ChainEffect = {
  id: 1, segment: 5, halfWidth: 0.5, noise: 0, radius: 0, scroll: 0, life: 0, delay: 0, stagger: 0, texture: "", flags: 0, joints: 0, perMinor: 0, perMajor: 0,
  minorScale: 0, majorScale: 0, drift: 0, smoothness: 0, jump: [0, 0], waveHeight: 0, waveFrequency: 0, waveSpeed: 0, waveAngle: [0, 0], waveSpin: [0, 0],
  arcHeight: 0, arcAngle: [0, 0], arcSpin: [0, 0], on: [0, 0], off: [0, 0], pulseSpeed: 0, pulseLength: 0, pulseFade: 0, color: [1, 0.5, 0, 1], blend: 3,
  combo: [], layer: 0, textureLength: 0, wavePhase: 0,
};

test("SpellChainEffects.dbc: 177-byte rows, the single bytes in the middle, and the rows drawn with one", () => {
  const RECORD = 177, bytes = new Uint8Array(20 + 2 * RECORD + 16), view = new DataView(bytes.buffer);
  [0x43424457, 2, 48, RECORD, 16].forEach((v, i) => view.setUint32(i * 4, v, true));
  const row = (r: number, id: number, combo: number) => {
    const at = 20 + r * RECORD;
    view.setInt32(at, id, true); view.setFloat32(at + 4, 2.5, true); view.setFloat32(at + 8, 0.75, true); view.setUint32(at + 28, 1, true);
    view.setInt32(at + 32, CHAIN.flat | CHAIN.jumps, true);
    bytes.set([255, 51, 102, 153, 3], at + 156); view.setUint32(at + 161, combo, true); view.setFloat32(at + 173, 1.5, true);
  };
  row(0, 7, 8); row(1, 9, 4);
  const strings = 20 + 2 * RECORD;
  bytes.set(new TextEncoder().encode("ab"), strings + 1);
  const rows = readChainEffects(bytes), seven = rows.get(7)!;
  assert.deepEqual([seven.segment, seven.halfWidth, seven.texture, seven.flags, seven.blend, seven.wavePhase], [2.5, 0.75, "ab", CHAIN.flat | CHAIN.jumps, 3, 1.5]);
  near(seven.color, [0.2, 0.4, 0.6, 1], "alpha comes first in the file");
  assert.deepEqual(seven.combo, [], "no words: nothing with it");
  assert.equal(comboId(0), 0, "an empty word ends the list");
  assert.throws(() => readChainEffects(new Uint8Array(20)), /SpellChainEffects/);
});

test("a beam runs from one point to the other, as wide as its row, turned to the eye", () => {
  const { x, z } = acrossAxes([10, 0, 0]);
  near(x, [0, -1, 0]); near(z.map(Math.abs), [0, 0, 1]);
  const beam = new Beam(EFFECT), out = new Vertices();
  beam.from = [0, 0, 1]; beam.to = [20, 0, 1];
  beam.step(0.05);
  assert.equal(beam.joints, 7, "20 yd in stretches of 5: 4 + 2 + 1 joints (0x9ab2e0)");
  beam.draw([10, 0, 30], out);
  const corners = Array.from({ length: out.length / 9 }, (_, i) => [...out.data.subarray(i * 9, i * 9 + 9)]);
  assert.equal(corners.length, 6 * 4, "a quad for each of its six stretches");
  assert.deepEqual([Math.min(...corners.map((c) => c[0]!)), Math.max(...corners.map((c) => c[0]!))], [0, 20]);
  near([Math.max(...corners.map((c) => Math.abs(c[1]!)))], [0.5], "half its width to each side");
  assert.ok(corners.every((c) => Math.abs(c[2]! - 1) < 1e-5), "flat to an eye above it");
  near(corners[0]!.slice(5), [1, 0.5, 0, 1]);
  // A pulse lights only a stretch of it.
  const pulse = new Beam({ ...EFFECT, flags: CHAIN.pulse, pulseSpeed: 100, pulseLength: 2, pulseFade: 1 }), lit = new Vertices();
  pulse.from = [0, 0, 1]; pulse.to = [20, 0, 1];
  pulse.step(0.1);
  pulse.draw([10, 0, 30], lit);
  assert.ok(lit.length > 0 && lit.length < out.length);
});

const still: Track = { globalSequence: -1, interpolation: 0, times: [], values: [] } as unknown as Track;
const bone = (flags: number, parent = -1, pivot: [number, number, number] = [0, 0, 0]): Bone => ({ flags, parent, pivot, translation: still, rotation: still, scale: still }) as Bone;
const skeleton = (...bones: Bone[]): Skeleton => ({ bones, sequences: [], globalSequences: [] }) as unknown as Skeleton;

test("bones that face the camera (Wow.exe 0x82f0f0): x to the viewer, or about the axis they keep", () => {
  const eye = [10, 10, 5], axes = cameraAxes(multiply(perspective(1, 1, 0.1, 100), lookAt(eye, [0, 0, 0], [0, 0, 1])));
  const n = Math.hypot(...eye);
  near(axes.back, eye.map((v) => v / n), "back points at the eye");
  const pivot: [number, number, number] = [1, 2, 3];
  const spherical = boneMatrices(skeleton(bone(0x8, -1, pivot)), -1, 0, undefined, axes);
  near([...spherical.subarray(0, 3)], axes.back); near([...spherical.subarray(8, 11)], axes.up);
  near([0, 1, 2].map((r) => spherical[r]! * 1 + spherical[4 + r]! * 2 + spherical[8 + r]! * 3 + spherical[12 + r]!), pivot, "its pivot stays");
  const upright = boneMatrices(skeleton(bone(0x40)), -1, 0, undefined, axes);
  near([...upright.subarray(8, 11)], [0, 0, 1], "locked z stays upright");
  near([...upright.subarray(0, 3)], [Math.SQRT1_2, Math.SQRT1_2, 0], "and turns to the eye about it");
  near([...boneMatrices(skeleton(bone(0)), -1, 0, undefined, axes).subarray(0, 3)], [1, 0, 0], "an ordinary bone does not turn");
  // A model turned by 90 degrees sees the camera turned back by as much.
  near(axesInModel({ right: [0, 1, 0], up: [0, 0, 1], back: [1, 0, 0] }, [0, 2, 0, 0, -2, 0, 0, 0, 0, 0, 2, 0, 5, 5, 5, 1]).back, [0, -1, 0]);
});

test("three spells of the fights look different by the mode (SpellDifficulty.dbc), the others the same", () => {
  assert.deepEqual((["10n", "25n", "10h", "25h"] as const).map((mode) => looksLike(74802, mode)), [74802, 75874, 75875, 75876]);
  assert.equal(looksLike(69770, "25h"), 71046);
  assert.equal(looksLike(71544, undefined), 71544);
  assert.equal(looksLike(69057, "25h"), 69057);
});

test("creatures hold their weapons drawn (creature_equip_template)", () => {
  const object = { fields: new Map<number, number>([[F.UNIT_FIELD_BYTES_2, 0x1200]]) } as unknown as WorldObject;
  arm(object, 37813);
  assert.equal(object.fields.get(F.UNIT_VIRTUAL_ITEM_SLOT_ID), 49886, "Saurfang's axe");
  assert.equal(object.fields.get(F.UNIT_FIELD_BYTES_2), 0x1201);
  arm(object, 1);
  assert.equal(object.fields.get(F.UNIT_VIRTUAL_ITEM_SLOT_ID), 49886, "a creature without a row keeps what it has");
  assert.ok(creatureWeaponEntries().includes(49706) && !creatureWeaponEntries().includes(0));
});
