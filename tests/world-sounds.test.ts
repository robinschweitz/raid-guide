// What the world sounds like (src/world/Sounds.ts), after Wow.exe 0x4c6a40: the draw of files, the distance, the limits, a swing's sounds.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Volumes } from "../src/world/Volumes.ts";
import { Deck, falloff, panOf, Sounds, type Output, type SoundHost } from "../src/world/Sounds.ts";
import type { SoundEntry, SoundTables, VoiceSounds } from "../src/data/SoundTables.ts";
import type { WorldObject } from "../src/world/WorldState.ts";
import type { ActiveKit, Missile } from "../src/world/SpellVisuals.ts";
import type { ModelEvent } from "../src/world3d/ModelEvents.ts";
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
  const voice: VoiceSounds = { exertion: 71, exertionCritical: 72, injury: 73, injuryCritical: 74, death: 75, aggro: 76, attacks: [0, 0, 0, 0], impact: 2, feet: 8, fidgets: [81, 82, 83, 84, 85], birth: 86, letGo: 87, dive: 88, under: 89 };
  const tables = {
    entry, voice: () => voice, material: (id: number) => id, weaponSize: () => 1, swing: (size: number, crit: boolean) => 100 + size + (crit ? 10 : 0),
    impact: (sub: number, metal: boolean, on: number, crit: boolean) => 1000 + sub * 100 + (metal ? 50 : 0) + on + (crit ? 20 : 0),
    named: (name: string) => (name === "Combat Miss 1H" ? 201 : 202), footstep: (feet: number, ground: number) => 3000 + feet * 10 + ground, thud: (_display: number, ground: number) => 4000 + ground, ambience: (id: number) => id, music: (id: number) => (id ? { sound: id, silence: [5000, 5000] } : undefined),
  } as unknown as SoundTables;
  const unit = (guid: bigint, x: number, items: Record<number, number> = {}): WorldObject =>
    ({ guid, type: TYPE_ID.unit, fields: new Map(Object.entries(items).map(([k, v]) => [F.UNIT_VIRTUAL_ITEM_SLOT_ID + Number(k), v])), position: { x, y: 0, z: 0, facing: 0 }, path: undefined }) as WorldObject;
  const objects = new Map([[1n, unit(1n, 0, { 0: 50 })], [2n, unit(2n, 20, { 0: 50, 1: 60 })]]);
  const volumes = new Volumes();
  const host: SoundHost = {
    side: (guid) => (guid === 1n ? "own" : guid === 3n ? "raid" : "foe"), foreign: (spell) => spell === 900, volumes,
    tables, output, now: () => clock.now, random: () => random, object: (guid) => objects.get(guid), listener: () => ({ x: 0, y: 0, z: 0, facing: 0 }), own: () => 1n,
    item: (id) => (id === 50 ? { itemClass: 2, subclass: 7, material: 1 } : id === 60 ? { itemClass: 4, subclass: 6, material: 2 } : undefined),
  };
  return { sounds: new Sounds(host), started, clock, objects, volumes };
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

const kitOf = (more: Partial<ActiveKit>): ActiveKit => ({ kit: { startAnimation: undefined, animation: undefined, effects: [], sound: 500 }, unit: undefined, point: { x: 0, y: 0, z: 0, facing: 0 }, start: 0, stage: "oneShot", ended: undefined, done: false, ...more }) as ActiveKit;

test("the viewer's levels multiply: all, the kind, whose it is, the single sound; what sounds follows at once", () => {
  const { sounds, started, volumes } = scene();
  volumes.onChange(() => sounds.remix());
  sounds.kit(kitOf({ spell: 900, caster: 2n }));
  assert.equal(started[0]!.gain, 1);
  volumes.setMaster(50); volumes.setKind("spells", 40); volumes.setSide("foe", 200); volumes.setSound(500, 50, "spells", [900]);
  assert.ok(Math.abs(started[0]!.set! - 0.5 * 0.4 * 2 * 0.5) < 1e-9, `${started[0]!.set}`);
  // Another kind, and music, which is nobody's: only the whole counts.
  volumes.setSide("raid", 0);
  sounds.room(0, 7);
  sounds.update([]);
  assert.ok(Math.abs(started[1]!.gain - 0.4 * 0.5) < 1e-9);
});

test("a spell's sound is its caster's; without one the fight's spells are the enemy's and the others the raid's; a blow is the striker's", () => {
  const { sounds, clock, objects } = scene({ 501: LOOP });
  const side = () => sounds.heard.get(500);
  sounds.kit(kitOf({ spell: 12, caster: 1n, unit: 2n }));
  assert.deepEqual([side()!.side, side()!.kind], ["own", "spells"]);
  sounds.kit(kitOf({ spell: 900, stage: "state", unit: 1n }));
  assert.deepEqual([side()!.side, side()!.kind], ["foe", "lasting"]);
  sounds.kit(kitOf({ spell: 12, stage: "hold" }));
  assert.equal(side()!.side, "raid");
  sounds.kit(kitOf({ spell: 12, stage: "hold", casting: true, caster: 1n }));
  assert.deepEqual([side()!.side, side()!.kind, side()!.count, [...side()!.spells]], ["own", "casting", 4, [12, 900]]);
  sounds.swing(objects.get(2n)!, { victim: 1n } as never, times, clock.now);
  clock.now += 300;
  sounds.update([]);
  assert.equal([...sounds.heard.values()].find((h) => h.kind === "hits")!.side, "foe");
});

test("a sound is tried out while the fight stands, and ends when asked", () => {
  const { sounds, started, volumes } = scene();
  sounds.running = false;
  volumes.setSound(500, 150, "spells", []);
  sounds.preview(500, "spells", "raid");
  assert.equal(started[0]!.gain, 1.5);
  sounds.update([]);
  assert.equal(sounds.previewing, 500);
  sounds.endPreview();
  assert.ok(started[0]!.stopped);
  assert.equal(sounds.previewing, undefined);
});

test("the levels come back from the store; what is not a level stays at 100 %", () => {
  const volumes = new Volumes(), again = new Volumes();
  volumes.setMaster(80); volumes.setKind("music", 0); volumes.setSide("raid", 30); volumes.setSound(9, 999, "hits", [5]); volumes.setSound(10, 100, "hits", []);
  again.read(volumes.write());
  assert.deepEqual([again.master, again.kind("music"), again.side("raid"), again.sound(9), again.sounds.size], [80, 0, 30, 200, 1]);
  for (const text of ["no json", "null", "[]", '{"master":"loud","kinds":{"music":null},"sounds":{"5":null,"6":{"level":10}}}']) {
    again.read(text);
    assert.deepEqual([again.master, again.kind("music"), again.sounds.size], [100, 100, 0], text);
  }
});

const moment = (tag: string, data = 0): ModelEvent => ({ tag, data, bone: 0, position: [0, 0, 0], times: [], at: 0 });

test("a foot and a falling body sound of the ground under them, a model's own sounds by id; nothing where the ground is not known", () => {
  const { sounds, started, objects } = scene();
  const foe = objects.get(2n)!, own = objects.get(1n)!;
  sounds.modelEvent(foe, moment("$FSD"), () => 2);
  sounds.modelEvent(own, moment("$FSD"), () => 1);
  sounds.modelEvent(foe, moment("$DTH"), () => 2);
  sounds.modelEvent(foe, moment("$FSD"), () => undefined);
  sounds.modelEvent(foe, moment("$CSD", 6919), () => undefined);
  sounds.modelEvent(foe, moment("$FD2"), () => undefined);
  assert.deepEqual(started.map((s) => [s.path, s.gain]), [["3082", 0.5], ["3081", 0.65], ["4002", 0.5], ["6919", 0.5], ["82", 0.5]]);
  assert.deepEqual([...sounds.heard.values()].map((h) => h.kind), ["steps", "steps", "steps", "cries", "cries"]);
  // Six of others' steps at once at most, four of one's own (0x9f2268).
  for (let i = 0; i < 9; i++) { sounds.modelEvent(foe, moment("$FSD"), () => 2); sounds.modelEvent(own, moment("$FSD"), () => 1); }
  assert.equal(started.filter((s) => s.path === "3082").length, 6);
  assert.equal(started.filter((s) => s.path === "3081").length, 4);
});

test("a missile sounds from where it is, as long as it flies", () => {
  const { sounds, started } = scene({ 3011: LOOP });
  const missile = { sound: 3011, spell: 133, source: 3n, at: [20, 0, 0], arrived: false } as unknown as Missile;
  sounds.update([], [missile]);
  assert.deepEqual(started.map((s) => [s.path, s.loop, s.gain]), [["3011", true, 0.5]]);
  missile.at = [10, 0, 0];
  sounds.update([], [missile]);
  assert.equal(started[0]!.set, 1);
  assert.equal(started.length, 1);
  missile.arrived = true;
  sounds.update([], [missile]);
  assert.equal(started[0]!.stopped, true);
});
