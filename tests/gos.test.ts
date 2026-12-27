// The stream's gos and hits as the client's spell visuals get them (training/gos.ts).

import assert from "node:assert/strict";
import test from "node:test";
import { OPCODES } from "../src/generated/protocol.ts";
import { PacketBus } from "../src/training/castPackets.ts";
import { firstAfter, gosIn, playGos } from "../src/training/gos.ts";
import type { SpellVisuals } from "../src/world/SpellVisuals.ts";
import type { StreamEvent } from "../src/engine/stream.ts";

const spell = (t: number, target: number | null, at?: { x: number; y: number }): StreamEvent => ({ t, e: "spell", unit: 1, spell: 50, target, ...(at ? { at } : {}) });
const damage = (t: number, unit: number, id = 50): StreamEvent => ({ t, e: "damage", source: 1, unit, spell: id, amount: 10 });
const all = (events: StreamEvent[]) => gosIn(events, 0, events.length);

test("the units a go's damage met in its moment are its targets, in order (a chain's hops)", () => {
  assert.deepEqual(all([spell(100, 7), damage(100, 7), damage(100, 8), damage(100, 9)]), { gos: [{ unit: 1, spell: 50, targets: [7, 8, 9], at: undefined }], hits: [] });
});

test("a missile's arrival is no hit of its own; a hit without a go is one, a tick is none", () => {
  assert.deepEqual(all([spell(100, 7), damage(1200, 7)]).hits, []);
  assert.deepEqual(all([damage(1200, 7)]), { gos: [], hits: [{ unit: 7, spell: 50 }] });
  assert.deepEqual(all([{ ...damage(1200, 7), tick: true } as StreamEvent]).hits, []);
  // Aimed at another, or at nobody: the one met was hit without a missile of its own.
  assert.deepEqual(all([spell(100, 7), damage(1200, 8)]).hits, [{ unit: 8, spell: 50 }]);
});

test("the go before the part read is known, but not played again", () => {
  const events = [spell(100, 7), damage(1200, 7), spell(1300, 7)];
  assert.deepEqual(gosIn(events, 1, 2), { gos: [], hits: [] });
  assert.equal(gosIn(events, 1, 3).gos.length, 1);
  assert.equal(firstAfter(events, 100), 1);
  assert.equal(firstAfter(events, 1300), 3);
});

test("a go to a place stays one of its own, and takes whom it met there", () => {
  const { gos } = all([spell(100, null, { x: 1, y: 2 }), spell(100, null, { x: 3, y: 4 }), damage(100, 7)]);
  assert.equal(gos.length, 2);
  assert.deepEqual(gos.map((go) => go.targets.length).sort(), [0, 1]);
});

test("a cast from a helper creature's place is a go of its own; a heal is a hit; a tick that is a cast is one too", () => {
  const from = (x: number): StreamEvent => ({ t: 100, e: "spell", unit: 1, spell: 50, target: 1, from: { x, y: 0 } });
  assert.deepEqual(all([from(1), from(2)]).gos.map((go) => [go.from, go.targets]), [[{ x: 1, y: 0 }, [1]], [{ x: 2, y: 0 }, [1]]], "each puddle's own");
  assert.deepEqual(all([{ t: 100, e: "heal", source: 1, unit: 7, spell: 50, amount: 5 } as StreamEvent]).hits, [{ unit: 7, spell: 50 }]);
  const coldflame = { ...damage(100, 7, 69146), tick: true } as StreamEvent;
  assert.deepEqual(all([coldflame]).hits, [{ unit: 7, spell: 69146 }], "Coldflame's aura triggers a cast each time");
});

test("of a moment that is past only the gos are given, for the missiles still in the air", () => {
  const impacts: number[] = [], bus = new PacketBus();
  let gos = 0;
  bus.on(OPCODES.SMSG_SPELL_GO, () => { gos++; });
  const system = { impact: (_: bigint, id: number) => { impacts.push(id); } } as unknown as SpellVisuals;
  const events = [spell(100, 7), damage(100, 9, 51)], play = (past: boolean) => playGos(events, 0, 2, bus, system, BigInt, () => 0, past);
  play(true);
  assert.deepEqual([gos, impacts], [1, []]);
  play(false);
  assert.deepEqual([gos, impacts], [2, [51]]);
});
