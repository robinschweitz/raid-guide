// Sizes and heights the views show: what grows and shrinks (src/engine/size.ts), the client's two seconds for it (UnitRenderer.ts resize), the
// Blood Prince Council's flying bombs and balls, and the raid's waiting places outside the bosses' aggro range.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aggroRings } from "../src/tactics/aggro.ts";
import { simulate, type Recording } from "../src/engine/recording.ts";
import type { ScenarioOptions } from "../src/engine/scenario.ts";
import { sizeOf } from "../src/engine/size.ts";
import type { Unit } from "../src/engine/types.ts";
import { resize } from "../src/world3d/UnitRenderer.ts";
import { OBJECT_FIELDS as O } from "../src/generated/protocol.ts";

const run = (boss: string, difficulty: string, seconds: number, seed = 3): Recording => simulate({
  profile: "rising-gods", consumables: true, playbook: JSON.parse(readFileSync(new URL(`../server/playbooks/${boss}.json`, import.meta.url), "utf8")),
  seed, start: "pull", difficulty, seconds,
} as ScenarioOptions & { seconds: number });
const unit = (kind: string, auras: { spell: number; stacks?: number }[], power?: number, alive = true) => ({ kind, auras, power, alive }) as unknown as Unit;

test("a unit's size is its auras' percent added up, never below a hundredth", () => {
  assert.equal(sizeOf(unit("ball", [])), 1);
  assert.equal(sizeOf(unit("ball", [{ spell: 71756, stacks: 20 }])), 2);
  assert.equal(sizeOf(unit("ball", [{ spell: 71756, stacks: 7 }])), 1.35);
  assert.equal(Math.round(sizeOf(unit("ball", [{ spell: 55891 }])) * 100), 1);
  assert.equal(sizeOf(unit("boss", [{ spell: 69166, stacks: 3 }])), 1.6);
  assert.equal(sizeOf(unit("boss", [{ spell: 72371 }], 60)), 1.6, "Saurfang's Blood Power by his energy");
  assert.equal(sizeOf(unit("boss", [{ spell: 1 }])), 1);
  assert.equal(sizeOf(unit("boss", [{ spell: 72371 }], 60, false)), 1, "a dead creature has lost its auras (Unit.cpp l.5423-5446)");
});

test("the client shows a new size over two seconds along half a cosine", () => {
  const bits = (n: number) => new Uint32Array(new Float32Array([n]).buffer)[0]!;
  const object = { fields: new Map<number, number>([[O.OBJECT_FIELD_SCALE_X, bits(1)]]), sizeAtOnce: false };
  const state = { own: 3, field: 1, before: 1, resized: -Infinity, scale: 3 };
  resize(state, object as never, 0);
  assert.equal(state.scale, 3);
  object.fields.set(O.OBJECT_FIELD_SCALE_X, bits(2));
  resize(state, object as never, 1000);
  assert.equal(state.scale, 3, "it starts from the old size");
  resize(state, object as never, 2000);
  assert.ok(Math.abs(state.scale - 4.5) < 1e-6, "half of it after a second");
  resize(state, object as never, 3000);
  assert.equal(state.scale, 6);
  object.sizeAtOnce = true;
  object.fields.set(O.OBJECT_FIELD_SCALE_X, bits(1));
  resize(state, object as never, 3001);
  assert.equal(state.scale, 3, "a jump in the timeline shows it at once");
});

test("the Council's bombs hang in the air and its burning ball shrinks with each player it burns", () => {
  const recording = run("council", "10n", 120);
  const floor = 361; // the hall's floor, below the princes' stairs
  const bombs = recording.frames.flatMap((f) => f.units.filter((u) => u.kind === "kineticBomb" && u.alive));
  assert.ok(bombs.length > 0);
  assert.ok(bombs.some((b) => (b.z ?? 0) > floor + 10), "a bomb starts high up");
  const balls = new Map<number, number[]>();
  for (const f of recording.frames) for (const u of f.units) if (u.kind === "infernoBall") balls.set(u.id, [...balls.get(u.id) ?? [], u.size ?? 1]);
  const inferno = [...balls.values()].find((sizes) => Math.max(...sizes) > 1.5);
  assert.ok(inferno, "an inferno ball was thrown");
  const full = inferno.lastIndexOf(Math.max(...inferno));
  assert.ok(inferno.slice(full).some((s) => s < Math.max(...inferno) - 0.04), `it shrinks: ${inferno.join(" ")}`);
  assert.ok(recording.events.some((e) => e.e === "spell" && e.spell === 71708), "its flares fly at the players");
});

test("Festergut grows with each breath", () => {
  const sizes = run("festergut", "10n", 90).frames.map((f) => f.units.find((u) => u.kind === "boss")!.size ?? 1);
  assert.equal(sizes[0], 1);
  assert.ok(Math.max(...sizes) >= 1.4, `${Math.max(...sizes)}`);
});

test("the raid waits outside the aggro range, and the editor shows the range until the pull", () => {
  for (const boss of ["council", "halion", "putricide", "deathwhisper"]) for (const difficulty of ["10n", "25h"]) {
    const recording = run(boss, difficulty, 12);
    const before = [...recording.frames].reverse().find((f) => f.t < recording.summary.engaged! - 600)!;
    const moment = (frame: typeof before) => ({ recording, frame, t: frame.t }) as Parameters<typeof aggroRings>[0];
    const rings = aggroRings(moment(before));
    assert.ok(rings.length > 0, boss);
    for (const u of before.units) if (u.kind === "player") for (const r of rings) assert.ok(Math.hypot(u.x - r.x, u.y - r.y) > r.radius, `${boss} ${difficulty}: ${u.id} waits inside`);
    assert.equal(aggroRings(moment(recording.frames.at(-1)!)).length, 0, "none in the fight");
  }
  const lichking = run("lichking", "10n", 5);
  assert.equal(aggroRings({ recording: lichking, frame: lichking.frames[0]!, t: 0 } as Parameters<typeof aggroRings>[0]).length, 0, "he comes by himself");
});
