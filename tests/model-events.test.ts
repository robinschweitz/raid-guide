// The moments of a model's animations (src/world3d/ModelEvents.ts), the streak behind a weapon (WeaponTrail.ts), and what the ground is.
import assert from "node:assert/strict";
import test from "node:test";
import { loadEventTimes, parseModelEvents, passed, type ModelEvent } from "../src/world3d/ModelEvents.ts";
import { Vertices, type ParticleDraw } from "../src/world3d/Particles.ts";
import { WeaponTrail } from "../src/world3d/WeaponTrail.ts";
import { CLIENT_DIR, withClient } from "./support/glue.ts";

const step: ModelEvent = { tag: "$FSD", data: 0, bone: 0, position: [0, 0, 0], times: [undefined, [100, 500]], at: 0 };
const count = (watched: Parameters<typeof passed>[1], sequence: number, time: number) => passed([step], watched, sequence, time).length;

test("an animation's moments are told once as they pass, also round its end and in one that has just begun", () => {
  assert.equal(count(undefined, 1, 120), 0, "the first look tells nothing");
  assert.equal(count({ sequence: 1, time: 50 }, 1, 99), 0);
  assert.equal(count({ sequence: 1, time: 50 }, 1, 100), 1);
  assert.equal(count({ sequence: 1, time: 100 }, 1, 200), 0);
  assert.equal(count({ sequence: 1, time: 480 }, 1, 20), 1, "round the end");
  assert.equal(count({ sequence: 0, time: 900 }, 1, 110), 1, "another sequence begun");
  assert.equal(count({ sequence: 0, time: 900 }, 1, 3000), 0, "one jumped into long after");
});

test("a weapon's streak keeps the blade while it lasts, fades towards the blade and ends", () => {
  const trail = new WeaponTrail({ colour: [1, 0, 0], opacity: 100, ms: 400 }, 1000);
  const quads = (now: number, x: number): [boolean, number, number[]] => {
    const on = trail.update(now, [x, 0, 0], [x, 0, 1]), out = new Vertices(), draws: ParticleDraw[] = [];
    if (on) trail.draw(now, 1, out, draws);
    return [on, out.quads, [...out.data.subarray(0, out.length)].filter((_, i) => i % 9 === 8)];
  };
  assert.deepEqual(quads(1000, 0).slice(0, 2), [true, 0]);
  const [, , alphas] = (quads(1015, 1), quads(1030, 2));
  // 15 ms take 5 of 100 a pair: the oldest pair the most opaque.
  assert.deepEqual(alphas.map((a) => Math.round(a * 255)), [95, 95, 90, 90, 90, 90, 85, 85]);
  let last = 0, now = 1045;
  for (; now < 6000; now += 15) { const [on, n] = quads(now, now); if (!on) break; last = n; }
  assert.ok(last > 0 && now > 1400 && now < 4000, `over at ${now}`);
});

test("the client's models tell their steps, their fall and their blades; the citadel's floor is stone and metal", withClient, async () => {
  const { ClientArchives } = await import("../src/gateway/ClientArchives.ts");
  const { animFilePath, parseSkeleton } = await import("../src/world3d/M2Animation.ts");
  const { parseWmoRoot } = await import("../src/world3d/Wmo.ts");
  const chain = await ClientArchives.open(CLIENT_DIR, "deDE");
  const path = "Character\\Orc\\Male\\OrcMale.m2", bytes = chain.read(path)!, skeleton = parseSkeleton(bytes), events = parseModelEvents(bytes, skeleton);
  const feet = events.find((e) => e.tag === "$FSD")!, run = skeleton.sequences.findIndex((s) => s.id === 5), death = skeleton.sequences.findIndex((s) => s.id === 1);
  assert.ok(feet.times[run]!.length >= 2 && feet.times[run]!.every((t) => t <= skeleton.sequences[run]!.duration));
  assert.ok(events.find((e) => e.tag === "$DTH")!.times[death]!.length > 0);
  // One kept in an .anim file comes with it.
  const outside = skeleton.sequences.findIndex((s, i) => (s.flags & 0x60) === 0 && feet.times.length > i && [119, 143].includes(s.id));
  const anim = outside >= 0 ? chain.read(animFilePath(path, skeleton, outside)!) : undefined;
  assert.ok(anim, "an animation with steps outside the model");
  assert.equal(feet.times[outside], undefined);
  loadEventTimes(events, bytes, outside, anim!);
  assert.ok(feet.times[outside]!.length > 0 && feet.times[outside]!.every((t) => t <= skeleton.sequences[outside]!.duration));
  const sword = chain.read("Item\\ObjectComponents\\Weapon\\Sword_1H_IcecrownRaid_D_01.m2")!;
  assert.deepEqual(parseModelEvents(sword, parseSkeleton(sword), new Set(["$WTB", "$WTT"])).map((e) => e.tag).sort(), ["$WTB", "$WTT"]);
  const root = parseWmoRoot(chain.read("WORLD\\WMO\\DUNGEON\\ICECROWNRAID\\ICECROWNRAID.WMO")!), ground = (name: RegExp) => root.materials.find((m) => name.test(m.texture ?? ""))?.ground;
  assert.deepEqual([ground(/FLOORPATH/i), ground(/FLOORCIRCLE01/i)], [2, 1]);
});
