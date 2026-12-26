// White swings in the 3D view: the client's choice of animations (Wow.exe 0x755130, 0x73b050, 0x826e60) and what the stream gives it.

import test from "node:test";
import assert from "node:assert/strict";
import { actionTime, attackAnimation, avoidance, parryAnimation, parseSwingTimes, pickSequence, slowed, upperBody, wounds, type Swing } from "../src/world3d/MeleeAnimation.ts";
import { boneMatrices, type Bone, type Skeleton } from "../src/world3d/M2Animation.ts";
import { playSwings } from "../src/training/swings.ts";
import type { StreamEvent } from "../src/engine/stream.ts";

const weapon = (subclass: number) => ({ itemClass: 2, subclass });
const SHIELD = { itemClass: 4, subclass: 6 };

test("the attack goes by the weapon in the swinging hand", () => {
  assert.equal(attackAnimation(undefined, undefined, false), 16);
  assert.equal(attackAnimation(weapon(7), SHIELD, false), 17);
  assert.equal(attackAnimation(weapon(8), undefined, false), 18);
  assert.equal(attackAnimation(weapon(8), weapon(8), false), 17, "Titan's Grip");
  assert.equal(attackAnimation(weapon(6), undefined, false), 19);
  assert.equal(attackAnimation(weapon(15), weapon(7), false), 85);
  assert.equal(attackAnimation(weapon(15), weapon(7), true), 87);
  assert.equal(attackAnimation(weapon(7), weapon(15), true), 88);
  assert.equal(attackAnimation(weapon(7), undefined, true), 117);
});

test("the parry goes by the main hand and whether it is drawn", () => {
  assert.equal(parryAnimation(weapon(7), SHIELD, true), 21);
  assert.equal(parryAnimation(weapon(8), undefined, true), 22);
  assert.equal(parryAnimation(weapon(8), weapon(8), true), 21);
  assert.equal(parryAnimation(weapon(10), undefined, true), 23);
  assert.equal(parryAnimation(weapon(7), SHIELD, false), 20);
  assert.equal(parryAnimation(weapon(2), undefined, true), undefined, "a bow");
});

const bone = (parent: number, key = -1): Bone => {
  const track = { globalSequence: -1, step: false, times: [], values: [] } as unknown as Bone["translation"];
  return { key, parent, flags: 0, pivot: [0, 0, 0], translation: track, rotation: track, scale: track };
};
const skeleton: Skeleton = {
  bones: [bone(-1), bone(0, 4), bone(1), bone(0)], globalSequences: [],
  sequences: [
    { id: 0, variation: 0, duration: 1000, flags: 0x20 },
    { id: 16, variation: 0, duration: 800, flags: 0x20, frequency: 20000, next: 2 },
    { id: 16, variation: 1, duration: 900, flags: 0x20, frequency: 12767, next: -1 },
  ],
};

test("a sequence is drawn among its variations, and a missing one is replaced along the fallbacks", () => {
  const fallbacks = (id: number) => (id === 17 ? [16, 0] : []);
  assert.equal(pickSequence(skeleton, 16, fallbacks, 0), 1);
  assert.equal(pickSequence(skeleton, 16, fallbacks, 19999), 1);
  assert.equal(pickSequence(skeleton, 16, fallbacks, 20000), 2);
  assert.equal(pickSequence(skeleton, 17, fallbacks, 25000), 2);
  assert.equal(pickSequence(skeleton, 10, fallbacks, 0), -1, "nothing stands in");
});

test("the swing's moments are read from the model's events", () => {
  const bytes = new Uint8Array(0x400), view = new DataView(bytes.buffer);
  const names = ["$CPP", "$AH1", "$CAH", "$CSS"], times = [100, 400, 350, 20];
  view.setUint32(0x100, names.length, true);
  view.setUint32(0x104, 0x110, true);
  names.forEach((name, i) => {
    const at = 0x110 + i * 0x24, list = 0x200 + i * 0x20, value = 0x300 + i * 4;
    for (let c = 0; c < 4; c++) view.setUint8(at + c, name.charCodeAt(c));
    view.setUint32(at + 0x1c, 3, true);
    view.setUint32(at + 0x20, list, true);
    // Only the sequence at index 1 has the event.
    view.setUint32(list + 8, 1, true);
    view.setUint32(list + 12, value, true);
    view.setUint32(value, times[i]!, true);
  });
  assert.deepEqual([...parseSwingTimes(bytes, skeleton)], [[1, { avoid: 100, hit: 350, swing: 20, custom: 1 }]]);
});

test("a missed swing goes on at half its speed once it should have landed", () => {
  const action = { sequence: 1, since: 1000, slowAt: 400 };
  assert.equal(actionTime(action, 800, 1300), 300);
  assert.equal(actionTime(action, 800, 1600), 500);
  assert.equal(actionTime(action, 800, 2200), undefined);
  assert.equal(actionTime({ sequence: 1, since: 1000 }, 800, 1800), undefined);
});

test("the upper body is what hangs on the spine; its bones alone play the swing", () => {
  const mask = upperBody(skeleton)!;
  assert.deepEqual([...mask], [0, 1, 1, 0]);
  assert.equal(upperBody({ ...skeleton, bones: [bone(-1), bone(0)] }), undefined);
  const moved: Skeleton = { ...skeleton, bones: skeleton.bones.map((b) => ({ ...b, translation: { globalSequence: -1, step: false, times: [[], Float64Array.of(0) as never], values: [[], [5, 0, 0]] } as never })) };
  const out = boneMatrices(moved, 0, 0, undefined, undefined, { bones: mask, sequence: 1, time: 0 });
  assert.deepEqual([0, 1, 2, 3].map((i) => out[i * 16 + 12]), [0, 5, 10, 0]);
});

test("the stream's white swings reach the view with hand and outcome", () => {
  const events: StreamEvent[] = [
    { t: 0, e: "damage", source: 1, unit: 2, spell: 6603, amount: 10, crit: true },
    { t: 0, e: "damage", source: 1, unit: 2, spell: 6603, amount: 10, offhand: true, blocked: 3 },
    { t: 0, e: "miss", source: 2, unit: 1, spell: 6603, outcome: "parry" },
    { t: 0, e: "miss", source: 2, unit: 1, spell: 6603 },
    { t: 0, e: "damage", source: 3, unit: 4, spell: 0, amount: 1 },
    { t: 0, e: "damage", source: 1, unit: 2, spell: 48638, amount: 99 },
  ];
  const seen: [bigint, Swing][] = [];
  playSwings(events, 0, events.length, BigInt, (attacker, swing) => seen.push([attacker, swing]));
  assert.deepEqual(seen, [
    [1n, { victim: 2n, crit: true }], [1n, { victim: 2n, offhand: true, blocked: true }],
    [2n, { victim: 1n, avoided: "parry" }], [2n, { victim: 1n, avoided: "miss" }], [3n, { victim: 4n }],
  ]);
  assert.deepEqual(seen.map(([, s]) => [avoidance(s), wounds(s), slowed(s)]), [
    [undefined, true, false], ["block", true, false], ["parry", true, false], [undefined, false, true], [undefined, true, false],
  ]);
});
