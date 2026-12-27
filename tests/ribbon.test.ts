// A model's ribbons (src/world3d/Ribbon.ts): edges born along the bone's way, aged, sunk and drawn from the newest to the oldest.
import assert from "node:assert/strict";
import test from "node:test";
import type { Track } from "../src/world3d/M2Animation.ts";
import type { RibbonDef } from "../src/world3d/M2Effects.ts";
import { Vertices, type ParticleDraw } from "../src/world3d/Particles.ts";
import { RibbonEmitter } from "../src/world3d/Ribbon.ts";
import { CLIENT_DIR, withClient } from "./support/glue.ts";

const constant = (...value: number[]): Track => ({ globalSequence: -1, step: true, times: [Uint32Array.of(0)], values: [Float32Array.from(value)] });
const ribbon = (overrides: Partial<RibbonDef> = {}): RibbonDef => ({
  position: [0, 0, 0], bone: 0, layers: [{ texture: "a.blp", blend: 4 }], color: constant(1, 0.5, 0.25), alpha: constant(0.8), above: constant(1), below: constant(2),
  rate: 10, lifetime: 1, gravity: 0, rows: 1, columns: 1, cell: constant(0), visible: constant(1), ...overrides,
});
const at = (x: number) => Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1);
const drawn = (band: RibbonEmitter) => { const out = new Vertices(), draws: ParticleDraw[] = []; band.draw(1, out, draws); return { out, draws }; };

test("a ribbon's edges are born at its rate, live its lifetime and run out once it ends", () => {
  const band = new RibbonEmitter(ribbon());
  let x = 0;
  for (let i = 0; i < 60; i++) band.update(0.05, at((x += 0.5)), 0, 0, [], false);
  const { out, draws } = drawn(band);
  // Ten a second for a second, and the band runs on to where the bone is now.
  assert.ok(out.quads >= 9 && out.quads <= 11, String(out.quads));
  assert.deepEqual(draws.map(({ texture, blend, first, ribbon: r }) => ({ texture, blend, first, r })), [{ texture: "a.blp", blend: 4, first: 0, r: true }]);
  for (let i = 0; i < 10; i++) band.update(0.05, at(x), 0, 0, [], true);
  assert.ok(band.alive, "half a second later its older half has gone");
  for (let i = 0; i < 12; i++) band.update(0.05, at(x), 0, 0, [], true);
  assert.ok(!band.alive);
  assert.equal(drawn(band).out.quads, 0);
});

test("a ribbon reaches above and below along the bone's y axis and falls with its gravity", () => {
  const corners = (gravity: number) => {
    const band = new RibbonEmitter(ribbon({ gravity }));
    for (let i = 0; i < 20; i++) band.update(0.05, at(i * 0.5), 0, 0, [], false);
    const { out } = drawn(band), v = out.data;
    return Array.from({ length: out.quads * 4 }, (_, k) => [...v.subarray(k * 9, k * 9 + 9)]);
  };
  const flat = corners(0), falling = corners(-1);
  assert.ok(flat.every((c) => Math.abs(c[1]! + 2) < 1e-5 || Math.abs(c[1]! - 1) < 1e-5));
  assert.ok(flat.every((c) => c[3]! >= -1e-6 && c[3]! <= 1 + 1e-6 && Math.abs(c[8]! - 0.8) < 1e-5), "the texture runs along its life, the colour is its own");
  assert.ok(Math.min(...falling.map((c) => c[2]!)) < Math.min(...flat.map((c) => c[2]!)) - 0.3);
});

test("the client's models hold their ribbons", withClient, async () => {
  const { ClientArchives } = await import("../src/gateway/ClientArchives.ts");
  const { parseSkeleton } = await import("../src/world3d/M2Animation.ts");
  const { parseM2Effects } = await import("../src/world3d/M2Effects.ts");
  const chain = await ClientArchives.open(CLIENT_DIR, "deDE");
  const bytes = chain.read("Spells\\Frostbolt.m2")!, { ribbons } = parseM2Effects(bytes, parseSkeleton(bytes).sequences);
  assert.equal(ribbons.length, 2);
  for (const { layers, rate, lifetime, bone } of ribbons) assert.ok(layers.length > 0 && layers.every((l) => /\.blp$/i.test(l.texture ?? "") && l.blend < 7) && rate > 0 && rate < 200 && lifetime < 10 && bone < 100, JSON.stringify({ layers, rate, lifetime, bone }));
});
