// What the world sounds like (src/world/Sounds.ts), after Wow.exe 0x4c6a40: the draw of files, the distance, the limits, a swing's sounds.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Deck, falloff, panOf, Sounds, type Output, type SoundHost } from "../src/world/Sounds.ts";
import type { SoundEntry, SoundTables, VoiceSounds } from "../src/data/SoundTables.ts";
import type { WorldObject } from "../src/world/WorldState.ts";
import type { ActiveKit } from "../src/world/SpellVisuals.ts";
import { TYPE_ID } from "../src/world/WorldState.ts";
import { UNIT_FIELDS as F } from "../src/generated/protocol.ts";

const SINGLE = 0x20, LOOP = 0x200;
interface Started { path: string; gain: number; loop: boolean; over: boolean; stopped: boolean; set?: number }

function scene(flags: Record<number, number> = {}, random = 0) {
  const started: Started[] = [];
  const clock = { now: 1000 };
  const output: Output = {
    ready: () => true, prepare: () => undefined,
    start: (path, options) => {
      const one: Started = { path, gain: options.gain, loop: options.loop, over: false, stopped: false };
      started.push(one);
      return { set: (gain) => { one.set = gain; }, stop: () => { one.stopped = one.over = true; }, done: () => one.over };
    },
  };
  const entry = (id: number): SoundEntry | undefined => (id ? { id, files: [{ path: String(id), weight: 1 }], volume: 1, flags: flags[id] ?? 0, min: 10, cutoff: 40 } : undefined);
  const voice: VoiceSounds = { exertion: 71, exertionCritical: 72, injury: 73, injuryCritical: 74, death: 75, aggro: 76, attacks: [0, 0, 0, 0], impact: 2 };
  const tables = {
    entry, voice: () => voice, material: (id: number) => id, weaponSize: () => 1, swing: (size: number, crit: boolean) => 100 + size + (crit ? 10 : 0),
    impact: (sub: number, metal: boolean, on: number, crit: boolean) => 1000 + sub * 100 + (metal ? 50 : 0) + on + (crit ? 20 : 0),
    named: (name: string) => (name === "Combat Miss 1H" ? 201 : 202), ambience: (id: number) => id, music: (id: number) => (id ? { sound: id, silence: [5000, 5000] } : undefined),
  } as unknown as SoundTables;
  const unit = (guid: bigint, x: number, items: Record<number, number> = {}): WorldObject =>
    ({ guid, type: TYPE_ID.unit, fields: new Map(Object.entries(items).map(([k, v]) => [F.UNIT_VIRTUAL_ITEM_SLOT_ID + Number(k), v])), position: { x, y: 0, z: 0, facing: 0 }, path: undefined }) as WorldObject;
  const objects = new Map([[1n, unit(1n, 0, { 0: 50 })], [2n, unit(2n, 20, { 0: 50, 1: 60 })]]);
  const host: SoundHost = {
    tables, output, now: () => clock.now, random: () => random, object: (guid) => objects.get(guid), listener: () => ({ x: 0, y: 0, z: 0, facing: 0 }), own: () => 1n,
    item: (id) => (id === 50 ? { itemClass: 2, subclass: 7, material: 1 } : id === 60 ? { itemClass: 4, subclass: 6, material: 2 } : undefined),
  };
  return { sounds: new Sounds(host), started, clock, objects };
}
const times = { swing: 100, avoid: 200, hit: 300 };

test("a sound fades from its minimum distance on and no further than the cutoff", () => {
  assert.equal(falloff(5, 10, 40), 1);
  assert.equal(falloff(20, 10, 40), 0.5);
  assert.equal(falloff(400, 10, 40), 0.25);
  // Facing north (+x), what stands east (-y) is on the right.
  assert.equal(panOf({ x: 0, y: 0, z: 0, facing: 0 }, { x: 0, y: -10, z: 0 }), 1);
});

test("of three files none is drawn twice in a row, and the pack holds each as often as it says", () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const deck = new Deck([1, 1, 2]), drawn = Array.from({ length: 400 }, () => deck.draw(random));
  for (let i = 1; i < drawn.length; i++) assert.notEqual(drawn[i], drawn[i - 1]);
  assert.equal(new Set(drawn).size, 3);
});

test("a hit: the swing at its moment, then the blade on the hide and the cries; the own sounds are quieter and without a place", () => {
  const { sounds, started, clock, objects } = scene();
  sounds.swing(objects.get(1n)!, { victim: 2n }, times, 1000);
  sounds.update([]);
  assert.equal(started.length, 0);
  clock.now = 1100;
  sounds.update([]);
  assert.deepEqual(started.map((s) => [s.path, s.gain]), [["101", 0.65], ["71", 0.65]]);
  clock.now = 1300;
  sounds.update([]);
  // Sword 7, metal, hide 7 (impact type 2), at 20 yd.
  assert.deepEqual(started.slice(2).map((s) => [s.path, s.gain]), [["1757", 0.5], ["73", 0.5]]);
});

test("a dodge has no swing sound but the miss, a parry rings on the weapon, a block on the shield and then on the body", () => {
  const heard = (swing: object) => {
    const { sounds, started, clock, objects } = scene({}, 0.99);
    sounds.swing(objects.get(1n)!, { victim: 2n, ...swing }, times, 1000);
    for (clock.now = 1100; clock.now <= 1300; clock.now += 100) sounds.update([]);
    return started.map((s) => s.path);
  };
  assert.deepEqual(heard({ avoided: "dodge" }), ["201"]);
  assert.deepEqual(heard({ avoided: "miss" }), ["101", "201"]);
  assert.deepEqual(heard({ avoided: "parry" }), ["101", "1755"]);
  assert.deepEqual(heard({ blocked: true }), ["101", "1754", "1757"]);
});

test("two swings sound at once at most, and a single sound never twice", () => {
  const { sounds, started } = scene({ 5: SINGLE });
  for (let i = 0; i < 4; i++) sounds.play(101, 2n, "swing");
  assert.equal(started.length, 2);
  sounds.play(5); sounds.play(5);
  assert.equal(started.length, 3);
  started[2]!.over = true;
  sounds.play(5);
  assert.equal(started.length, 4);
});

test("a kit's loop lasts as long as the kit; a pause ends it and it comes back", () => {
  const { sounds, started } = scene({ 9: LOOP });
  const kit = { kit: { effects: [], sound: 9 }, unit: 2n, point: undefined, start: 0, stage: "state", ended: undefined, done: false } as unknown as ActiveKit;
  sounds.kit(kit);
  assert.equal(started.length, 0);
  sounds.update([kit]); sounds.update([kit]);
  assert.deepEqual(started.map((s) => [s.path, s.loop]), [["9", true]]);
  sounds.running = false;
  sounds.update([kit]);
  assert.equal(started[0]!.stopped, true);
  sounds.running = true;
  sounds.update([kit]);
  assert.equal(started.length, 2);
  kit.ended = 1;
  sounds.update([kit]);
  assert.equal(started[1]!.stopped, true);
});

test("the room's ambience loops, its music rests between two pieces and gives way to a scene's", () => {
  const { sounds, started, clock } = scene();
  sounds.room(501, 557);
  sounds.update([]);
  assert.deepEqual(started.map((s) => [s.path, s.loop, s.gain]), [["501", true, 0.6], ["557", false, 0.4]]);
  started[1]!.over = true;
  sounds.update([]); clock.now += 4000; sounds.update([]);
  assert.equal(started.length, 2);
  clock.now += 1001; sounds.update([]);
  assert.equal(started.length, 3);
  sounds.script(17457); sounds.update([]);
  assert.equal(started[2]!.stopped, true);
  assert.equal(started[3]!.path, "17457");
});

test("a jump on the timeline ends the effects; the room goes on, with that moment's music", () => {
  const { sounds, started } = scene();
  sounds.room(501, 557); sounds.update([]);
  sounds.play(5, 2n);
  sounds.jump(0); sounds.update([]);
  assert.deepEqual(started.map((s) => [s.path, s.stopped]), [["501", false], ["557", false], ["5", true]]);
  sounds.jump(17457); sounds.update([]);
  assert.deepEqual(started.map((s) => [s.path, s.stopped]), [["501", false], ["557", true], ["5", true], ["17457", false]]);
});

test("switched off, nothing sounds; a unit that is not there is not heard", () => {
  const { sounds, started } = scene();
  sounds.play(5, 99n);
  sounds.enabled = false;
  sounds.play(5); sounds.room(1, 2); sounds.update([]);
  assert.equal(started.length, 0);
});
