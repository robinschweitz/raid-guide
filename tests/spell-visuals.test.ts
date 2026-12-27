// What spells show (src/world/SpellVisuals.ts), the effect tracks (src/world3d/M2Effects.ts) and
// particle emission (src/world3d/Particles.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { OPCODES } from "../src/generated/protocol.ts";
import { PacketWriter } from "../src/net/PacketWriter.ts";
import type { WorldPacket } from "../src/net/WorldConnection.ts";
import type { SpellVisual, SpellVisualKit, SpellVisualTables } from "../src/data/SpellVisualTables.ts";
import { harmful, SpellVisuals } from "../src/world/SpellVisuals.ts";
import { PacketBus } from "../src/training/castPackets.ts";
import { untinted } from "../src/training/creatureFlags.ts";
import { sampleLife, type EmitterDef } from "../src/world3d/M2Effects.ts";
import { ParticleEmitter, Vertices } from "../src/world3d/Particles.ts";
import type { Track } from "../src/world3d/M2Animation.ts";

const CASTER = 0x2an, TARGET = 0xf130_0000_4500_0001n;
const FIREBALL = 133, SHOUT = 6673, DETECT = 18950;

const kit = (animation: number | undefined, model: string): SpellVisualKit => ({ startAnimation: undefined, animation, effects: [{ attachment: 0x16, model, scale: 1, least: 0.01, most: 100 }] });
const KITS = new Map<number, SpellVisualKit>([[1, kit(51, "precast.m2")], [2, kit(54, "cast.m2")], [3, kit(undefined, "impact.m2")], [4, kit(undefined, "state.m2")], [5, kit(undefined, "done.m2")]]);
const visual = (overrides: Partial<SpellVisual>): SpellVisual => ({
  flags: 0, precast: 0, cast: 0, impact: 0, state: 0, stateDone: 0, channel: 0, missileModel: 0, missileDestination: undefined, missileSource: undefined,
  casterImpact: 0, targetImpact: 0, instantArea: 0, impactArea: 0, persistentArea: 0, missileMotion: 0, missileSound: 0, sourceOffset: [0, 0, 0], targetOffset: [0, 0, 0], ...overrides,
});
const VISUALS = new Map<number, SpellVisual>([[10, visual({ precast: 1, cast: 2, impact: 3, missileModel: 7 })], [20, visual({ state: 4, stateDone: 5 })], [30, visual({ state: 4 })]]);
const TABLES = {
  visual: (id: number) => VISUALS.get(id),
  kit: (id: number) => KITS.get(id),
  motion: () => undefined,
  effect: (id: number) => (id === 7 ? { model: "missile.m2", scale: 1 } : undefined),
} as unknown as SpellVisualTables;
const SPELLS = new Map([[FIREBALL, { visual: 10, speed: 20, auraVision: 0 }], [SHOUT, { visual: 20, speed: 0, auraVision: 0 }], [DETECT, { visual: 30, speed: 0, auraVision: 0x20 }]]);

function setup() {
  const handlers = new Map<number, (packet: WorldPacket) => void>();
  let now = 1000;
  const auras = new Map<bigint, number[]>();
  let vision = 0;
  const visuals = new SpellVisuals({
    session: { on: (opcode, handler) => { handlers.set(opcode, handler); return () => {}; } },
    now: () => now,
    spell: (id) => SPELLS.get(id),
    vision: () => vision,
    want: async () => {},
    tables: () => TABLES,
    auras: () => auras,
    areas: () => [],
    log: () => {},
  });
  const receive = (opcode: number, payload: PacketWriter) => handlers.get(opcode)!({ opcode, payload: payload.toUint8Array() });
  return { visuals, receive, auras, advance: (ms: number) => { now += ms; }, see: (mask: number) => { vision = mask; } };
}

/** The training's bus as the visuals ask for a session (src/training/Visuals.ts). */
const sessionOf = (bus: PacketBus): { on: (opcode: number, handler: (packet: WorldPacket) => void) => () => void } => ({ on: (opcode, handler) => bus.on(opcode, handler as (packet: { payload: Uint8Array }) => void) });

/** A caster and a target 40 yd apart, fed by the training's packet bus. */
function flying() {
  const bus = new PacketBus();
  let now = 1000;
  const visuals = new SpellVisuals({
    session: sessionOf(bus), now: () => now, spell: (id) => SPELLS.get(id), vision: () => 0, want: async () => {}, tables: () => TABLES, auras: () => [], areas: () => [], log: () => {},
    place: (unit) => ({ x: unit === CASTER ? 0 : 40, y: 0, z: 0, facing: 0 }),
  });
  return { visuals, bus, advance: (ms: number) => { now += ms; } };
}

test("spell visuals: precast held while casting, then the cast kit, a missile to the target and its impact on arrival", () => {
  const { visuals, receive } = setup();
  receive(OPCODES.SMSG_SPELL_START, new PacketWriter().packedGuid(CASTER).packedGuid(CASTER).u8(1).u32(FIREBALL).u32(0).i32(3000).u32(0x2).packedGuid(TARGET));
  assert.deepEqual(visuals.kits.map((each) => [each.kit, each.stage, each.unit]), [[KITS.get(1), "hold", CASTER]]);
  assert.deepEqual(visuals.animation(CASTER), { id: 51, since: 1000, loop: true, hold: `${CASTER}` }, "the caster plays the precast's animation while it lasts");
  // SMSG_SPELL_GO: one hit, no misses, the unit target.
  receive(OPCODES.SMSG_SPELL_GO, new PacketWriter().packedGuid(CASTER).packedGuid(CASTER).u8(1).u32(FIREBALL).u32(0x100).u32(0).u8(1).u64(TARGET).u8(0).u32(0x2).packedGuid(TARGET));
  assert.ok(visuals.kits[0]!.ended !== undefined, "the precast ends");
  assert.deepEqual(visuals.kits.slice(1).map((each) => [each.kit, each.stage, each.unit]), [[KITS.get(2), "oneShot", CASTER]]);
  assert.equal(visuals.animation(CASTER)?.id, 54, "then the cast kit's animation, once");
  assert.deepEqual(visuals.missiles.map((each) => [each.model, each.source, each.target, each.speed]), [["missile.m2", CASTER, TARGET, 20]]);
  // The renderer says it arrived: the impact plays on the target.
  visuals.missiles[0]!.arrived = true;
  visuals.update();
  assert.equal(visuals.missiles.length, 0);
  assert.deepEqual(visuals.kits.filter((each) => each.unit === TARGET).map((each) => [each.kit, each.stage]), [[KITS.get(3), "oneShot"]]);
});

test("spell visuals: a failed cast ends its precast; an aura shows its state kit, and the state-done kit as it goes", () => {
  const { visuals, receive, auras, advance } = setup();
  receive(OPCODES.SMSG_SPELL_START, new PacketWriter().packedGuid(CASTER).packedGuid(CASTER).u8(1).u32(FIREBALL).u32(0).i32(3000).u32(0));
  receive(OPCODES.SMSG_SPELL_FAILED_OTHER, new PacketWriter().packedGuid(CASTER).u8(1).u32(FIREBALL).u8(0));
  assert.ok(visuals.kits[0]!.ended !== undefined);
  assert.equal(visuals.animation(CASTER), undefined);
  auras.set(TARGET, [SHOUT]);
  visuals.update();
  const state = visuals.kits.find((each) => each.stage === "state")!;
  assert.equal(state.kit, KITS.get(4));
  advance(500);
  auras.set(TARGET, []);
  visuals.update();
  assert.equal(state.ended, 1500, "the state ends with its aura");
  assert.ok(visuals.kits.some((each) => each.kit === KITS.get(5) && each.stage === "oneShot"), "the state-done kit plays once");
});

test("spell visuals: an aura put on without a cast asks for its spell once, and shows its state kit once the record is there", () => {
  // Lady Deathwhisper's Mana Barrier: an aura from her engage, with no cast that would bring its record.
  const known = new Map<number, { visual: number; speed: number; auraVision: number }>();
  const asked: number[][] = [];
  const auras = new Map<bigint, number[]>([[TARGET, [SHOUT]]]);
  const visuals = new SpellVisuals({
    session: { on: () => () => {} }, now: () => 1000, spell: (id) => known.get(id), vision: () => 0,
    want: async (ids) => { asked.push(ids); }, tables: () => TABLES, auras: () => auras, areas: () => [], log: () => {},
  });
  visuals.update();
  visuals.update();
  assert.deepEqual(asked, [[SHOUT]], "asked for once");
  assert.equal(visuals.kits.length, 0);
  known.set(SHOUT, SPELLS.get(SHOUT)!);
  visuals.update();
  assert.deepEqual(visuals.kits.map((each) => [each.kit, each.stage]), [[KITS.get(4), "state"]]);
});

test("spell visuals: a detection aura's state kit shows only to a player with that vision", () => {
  const { visuals, auras, see } = setup();
  auras.set(TARGET, [DETECT]);
  visuals.update();
  assert.equal(visuals.kits.length, 0, "a guard's stealth detection eye is hidden from who cannot detect stealth");
  see(0x20);
  visuals.update();
  assert.deepEqual(visuals.kits.map((each) => each.kit), [KITS.get(4)]);
});

test("M2 particle life channels: two keys span the life, three split at the middle key, one is constant", () => {
  assert.deepEqual(sampleLife({ times: [0, 0.2], values: [[0], [10]] }, 0.5, [1]), [5], "two keys: the whole life, whatever their times");
  const three = { times: [0, 0.25, 1], values: [[0], [1], [0]] };
  assert.deepEqual(sampleLife(three, 0.125, [1]), [0.5]);
  assert.deepEqual(sampleLife(three, 0.625, [1]), [0.5]);
  assert.deepEqual(sampleLife({ times: [0], values: [[7, 8]] }, 0.9, [1, 1]), [7, 8]);
  assert.deepEqual(sampleLife({ times: [], values: [] }, 0.5, [1, 1]), [1, 1]);
});

const constant = (value: number): Track => ({ globalSequence: -1, times: [Uint32Array.of(0)], values: [Float32Array.of(value)] });
const emitter = (overrides: Partial<EmitterDef>): EmitterDef => ({
  flags: 0, position: [0, 0, 0], bone: 0, texture: undefined, model: undefined, tumble: { least: [0, 0, 0], most: [0, 0, 0] }, blend: 4, shape: 1, rows: 1, columns: 1,
  speed: constant(0), speedVariation: constant(0), latitude: constant(0), longitude: constant(0), gravity: constant(0), lifespan: constant(1),
  rate: constant(10), areaLength: constant(2), areaWidth: constant(4), zSource: constant(0), enabled: constant(1),
  lifespanVary: 0, rateVary: 0, scaleVary: [0, 0], tailTime: 0, drag: 0, baseSpin: 0, baseSpinVary: 0, spin: 0, spinVary: 0,
  color: { times: [], values: [] }, alpha: { times: [], values: [] }, scale: { times: [], values: [] }, headCell: { times: [], values: [] }, tailCell: { times: [], values: [] },
  ...overrides,
});
const IDENTITY = Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);

test("M2 particles: rate · dt births on a plane (length along y, width along x after the emitter's 90° turn), aged out after their life", () => {
  const plane = new ParticleEmitter(emitter({ speed: constant(1) }));
  for (let i = 0; i < 10; i++) plane.update(0.05, IDENTITY, 0, 0, [], false);
  assert.equal(plane.particles.length, 5, "10 a second for half a second");
  for (const p of plane.particles) {
    assert.ok(Math.abs(p.x) <= 2 + 1e-6 && Math.abs(p.y) <= 1 + 1e-6, "inside ±½ width on x, ±½ length on y");
    assert.ok(p.vz > 0.99, "straight up without a cone");
  }
  for (let i = 0; i < 25; i++) plane.update(0.05, IDENTITY, 0, 0, [], true);
  assert.equal(plane.particles.length, 0, "draining: no births, the old ones die after a second");
  // A burst emitter births trunc(rate) once as its gate opens.
  const burst = new ParticleEmitter(emitter({ flags: 0x8000, rate: constant(7.9) }));
  burst.update(0.016, IDENTITY, 0, 0, [], false);
  burst.update(0.016, IDENTITY, 0, 0, [], false);
  assert.equal(burst.particles.length, 7);
  // Quads: four corners per live particle.
  const vertices = new Vertices();
  burst.quads(IDENTITY, [1, 0, 0], [0, 0, 1], 1, vertices);
  assert.equal(vertices.length, 7 * 4 * 9);
  assert.equal(vertices.quads, 7);
});

test("spell visuals: a dynamic object shows its spell's persistent area model while it exists", () => {
  const handlers = new Map<number, (packet: WorldPacket) => void>();
  const area = { guid: 0xf1000000_00000001n, spellId: 99, position: { x: 1, y: 2, z: 3, facing: 0.5 } };
  let areas = [area];
  const kits = new Map<number, SpellVisualKit>([[8, { startAnimation: undefined, animation: undefined, effects: [{ attachment: 0x13, model: "base.m2", scale: 1, least: 0.01, most: 100 }, { attachment: -1, model: "consecration.m2", scale: 2, least: 0.01, most: 100 }] }]]);
  const visuals = new SpellVisuals({
    session: { on: (opcode, handler) => { handlers.set(opcode, handler); return () => {}; } },
    now: () => 0, spell: (id) => (id === 99 ? { visual: 40, speed: 0, auraVision: 0 } : undefined), vision: () => 0, want: async () => {},
    tables: () => ({ visual: (id: number) => (id === 40 ? visual({ persistentArea: 8 }) : undefined), kit: (id: number) => kits.get(id), effect: () => undefined }) as unknown as SpellVisualTables,
    auras: () => [], areas: () => areas, log: () => {},
  });
  visuals.update();
  assert.deepEqual(visuals.kits.map((each) => [each.kit.effects.map((effect) => effect.model), each.point, each.stage]), [[["consecration.m2"], area.position, "hold"]], "the world effect before the base slot");
  areas = [];
  visuals.update();
  assert.ok(visuals.kits[0]!.ended !== undefined, "gone with its object");
});

test("a harmful spell's colour leaves a creature with type flag 0x40 alone (Wow.exe 0x7265c0, 0x7fe1b0)", () => {
  assert.ok(harmful({ visual: 0, speed: 0, auraVision: 0, targets: 0x80 }), "aimed at an enemy");
  assert.ok(harmful({ visual: 0, speed: 0, auraVision: 0, implicitTargets: [6, 0, 0] }), "an effect on an enemy");
  assert.ok(harmful({ visual: 0, speed: 0, auraVision: 0, implicitTargets: [1, 0, 0], implicitTargetsB: [0, 0x10, 0] }));
  assert.ok(!harmful({ visual: 0, speed: 0, auraVision: 0, targets: 0x100, implicitTargets: [6, 0, 0] }), "an ally's");
  assert.ok(!harmful({ visual: 0, speed: 0, auraVision: 0, implicitTargets: [1, 0, 0] }), "one on oneself");
  assert.ok(untinted(36612) && !untinted(36701) && !untinted(undefined), "Marrowgar has the flag, a Raging Spirit has not");

  const red = [1, 0.5, 0.5] as const, BOSS = 1n, ADD = 2n, CURSE = 1, RAGE = 2;
  const tables = { ...TABLES, visual: () => visual({ state: 9 }), kit: () => ({ ...kit(undefined, "state.m2"), tint: red }) } as unknown as SpellVisualTables;
  let auras: [bigint, number[]][] = [[BOSS, [CURSE]], [ADD, [CURSE]]];
  const visuals = new SpellVisuals({
    session: { on: () => () => {} }, now: () => 0, vision: () => 0, want: async () => {}, tables: () => tables, auras: () => auras, areas: () => [], log: () => {},
    spell: (id) => ({ visual: 1, speed: 0, auraVision: 0, implicitTargets: [id === CURSE ? 6 : 1, 0, 0] }), untinted: (guid) => guid === BOSS,
  });
  visuals.update();
  assert.equal(visuals.tint(BOSS), undefined, "the raid's debuff does not colour the boss");
  assert.deepEqual(visuals.tint(ADD), red, "but it does colour an add");
  auras = [[BOSS, [CURSE, RAGE]]];
  visuals.update();
  assert.deepEqual(visuals.tint(BOSS), red, "his own enrage colours him");
});

test("what holds between units: its beams last as long as it does; a flash fades; an impact without a cast plays", () => {
  const beam = { rows: [], lasting: true, fromCaster: true };
  const kits: Record<number, object> = {
    1: { ...kit(undefined, "link.m2"), beams: [beam], rate: 0 }, 2: { ...kit(undefined, "hit.m2"), flash: { colour: [0, 0, 0], stay: 100, fade: 200 } },
  };
  const tables = { ...TABLES, visual: () => visual({ state: 1, channel: 1, impact: 2 }), kit: (id: number) => kits[id] } as unknown as SpellVisualTables;
  let now = 1000, links: { from: bigint; to: bigint[]; spellId: number; kit: "channel" | "state" }[] = [];
  const visuals = new SpellVisuals({
    session: { on: () => () => {} }, now: () => now, vision: () => 0, want: async () => {}, tables: () => tables, auras: () => new Map(), areas: () => [], log: () => {},
    spell: () => ({ visual: 1, speed: 0, auraVision: 0 }), links: () => links,
  });
  links = [{ from: CASTER, to: [TARGET], spellId: SHOUT, kit: "channel" }];
  visuals.update();
  visuals.update();
  assert.deepEqual(visuals.beams.map((each) => [each.def, each.nodes]), [[beam, [CASTER, TARGET]]], "one beam, not one a frame");
  assert.equal(visuals.rate(CASTER), 0, "its kit holds on the caster: the body stands still");
  links = [];
  visuals.update();
  assert.equal(visuals.beams.length, 0);
  assert.equal(visuals.rate(CASTER), 1);

  visuals.impact(TARGET, SHOUT);
  assert.deepEqual(visuals.tint(TARGET), [0, 0, 0]);
  now += 200;
  assert.deepEqual(visuals.tint(TARGET), [0.5, 0.5, 0.5], "half faded");
  now += 200;
  assert.equal(visuals.tint(TARGET), undefined);
});

test("a go's destination gets the area kits: the packet's, or the one the server adds by the spell's targets", () => {
  const kits: Record<number, SpellVisualKit> = { 1: kit(undefined, "impact.m2"), 2: kit(undefined, "area.m2"), 3: kit(undefined, "instant.m2") };
  const at = { x: 1, y: 2, z: 3, facing: 0 };
  const run = (implicitTargets: number[], send: (bus: PacketBus) => void) => {
    const bus = new PacketBus();
    const visuals = new SpellVisuals({
      session: sessionOf(bus), now: () => 0, vision: () => 0, want: async () => {}, auras: () => [], areas: () => [], log: () => {}, place: () => at,
      tables: () => ({ ...TABLES, visual: () => visual({ impact: 1, impactArea: 2, instantArea: 3 }), kit: (id: number) => kits[id] }) as unknown as SpellVisualTables,
      spell: () => ({ visual: 1, speed: 0, auraVision: 0, implicitTargets }),
    });
    send(bus);
    return visuals.kits.map((each) => [each.kit.effects[0]!.model, each.unit ?? each.point]);
  };
  assert.deepEqual(run([87], (bus) => bus.go(CASTER, SHOUT, [], { x: 1, y: 2, z: 3 })), [["instant.m2", at], ["area.m2", at]], "a goo ball's burst where it lands");
  assert.deepEqual(run([6], (bus) => bus.go(CASTER, SHOUT, [TARGET], undefined)), [["impact.m2", TARGET]], "none without a destination");
  assert.deepEqual(run([53], (bus) => bus.go(CASTER, SHOUT, [TARGET], undefined)).sort(), [["area.m2", at], ["impact.m2", TARGET], ["instant.m2", at]].sort(), "TARGET_DEST_TARGET_ENEMY: at the target");
  assert.deepEqual(run([1], (bus) => bus.go(CASTER, SHOUT, [], undefined)), [["impact.m2", CASTER]], "TARGET_UNIT_CASTER: the caster is hit");
});

test("a timeline that jumps: only the missiles still in the air fly, from where they are by then; standing still they hang", () => {
  const { visuals, bus, advance } = flying();
  bus.go(CASTER, FIREBALL, [TARGET], undefined);
  assert.equal(visuals.missiles.length, 1);
  visuals.jump((ago) => { ago(500); bus.go(CASTER, FIREBALL, [TARGET], undefined); });
  assert.deepEqual(visuals.missiles.map((each) => each.start), [500], "gone 500 ms ago: the old one is no more, this one is under way");
  assert.ok(visuals.kits.every((each) => each.done || each.stage !== "oneShot"), "nothing of the past plays its cast or its impact");
  advance(300);
  visuals.hold(300);
  assert.equal(visuals.missiles[0]!.start, 800, "a paused moment does not carry it on");
});

test("the same spell's kit on the same body replaces the one before", () => {
  const { visuals, bus, advance } = flying();
  const hit = (spell: number) => bus.go(CASTER, spell, [TARGET], undefined);
  hit(FIREBALL);
  advance(100);
  const first = visuals.kits.filter((each) => each.unit === CASTER);
  hit(FIREBALL);
  const all = visuals.kits.filter((each) => each.unit === CASTER);
  assert.ok(first.length > 0 && all.length === 2 * first.length);
  assert.deepEqual(all.map((each) => each.replaced === true), [...first.map(() => true), ...first.map(() => false)]);
});

test("a ground effect lets its shards fall within its radius, also one that is shards alone", () => {
  const shards = { model: "skulls.m2", rate: 5 };
  const visuals = new SpellVisuals({
    session: sessionOf(new PacketBus()), now: () => 0, spell: () => ({ visual: 1, speed: 0, auraVision: 0 }), vision: () => 0, want: async () => {}, auras: () => [], log: () => {},
    tables: () => ({ ...TABLES, visual: () => visual({ persistentArea: 1 }), kit: () => ({ startAnimation: undefined, animation: undefined, effects: [], shards }) }) as unknown as SpellVisualTables,
    areas: () => [{ guid: 1n, spellId: 42940, position: { x: 0, y: 0, z: 0, facing: 0 }, radius: 8, caster: CASTER }],
  });
  visuals.update();
  assert.deepEqual(visuals.kits.map((each) => [each.kit.shards, each.radius, each.caster]), [[shards, 8, CASTER]]);
});

test("a particle that is a model: no quad, but the model in the emitter's turn, tumbling, in the particle's size and colour", () => {
  const whirl = new ParticleEmitter(emitter({ flags: 0x8000, rate: constant(1), lifespan: constant(10), model: "Spells\\WhirlwindGeoWhite.m2", tumble: { least: [0, 0, 0], most: [0, 0, 8] },
    color: { times: [0], values: [[255, 0, 0]] }, scale: { times: [0], values: [[2, 2]] }, alpha: { times: [0], values: [[0.5]] } }));
  // The emitter stands turned by 90 degrees about z.
  const turned = Float32Array.of(0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  whirl.update(0.01, turned, 0, 0, [], false);
  const vertices = new Vertices();
  whirl.quads(turned, [1, 0, 0], [0, 0, 1], 1, vertices);
  assert.equal(vertices.quads, 0);
  const seen: { yaw: number; size: number; color: number[]; alpha: number; age: number }[] = [];
  const look = () => whirl.models(turned, 1, (m, color, alpha, age) => { seen.push({ yaw: Math.atan2(m[1]!, m[0]!), size: Math.hypot(m[0]!, m[1]!, m[2]!), color, alpha, age }); });
  look();
  whirl.update(0.1, turned, 0, 0, [], true);
  look();
  assert.equal(seen.length, 2);
  assert.ok(Math.abs(seen[0]!.yaw - Math.PI / 2) < 1e-4 && Math.abs(seen[0]!.size - 2) < 1e-4);
  assert.deepEqual(seen[0]!.color, [1, 0, 0]);
  assert.ok(Math.abs(seen[0]!.alpha - 0.5) < 1e-6 && Math.abs(seen[1]!.age - 100) < 1e-6);
  // Once to twice 8 radians a second (0x979abb).
  const by = seen[1]!.yaw - seen[0]!.yaw;
  assert.ok(by >= 0.8 - 1e-4 && by <= 1.6 + 1e-4, String(by));
});

test("spell visuals: the models of the spells to come are named once, as soon as their records are there", () => {
  const known = new Map<number, { visual: number }>(), asked: number[][] = [];
  const visuals = new SpellVisuals({
    session: { on: () => () => {} }, now: () => 0, spell: (id) => known.get(id) as never, vision: () => 0,
    want: async (ids) => { asked.push(ids); }, tables: () => ({ ...TABLES, models: (visual: number) => [`${visual}.m2`, "shared.m2"] }) as never, auras: () => [], areas: () => [], log: () => {},
  });
  visuals.expect([1, 2, 1]);
  visuals.expect([2]);
  assert.deepEqual(asked, [[1, 2]], "asked for once");
  assert.equal(visuals.nextModel(), undefined, "no record yet");
  known.set(1, { visual: 10 });
  assert.deepEqual([visuals.nextModel(), visuals.nextModel(), visuals.nextModel()], ["10.m2", "shared.m2", undefined]);
  known.set(2, { visual: 20 });
  assert.deepEqual([visuals.nextModel(), visuals.nextModel()], ["20.m2", undefined], "a model two spells share is loaded once");
});
