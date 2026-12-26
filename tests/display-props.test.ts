// What the views show besides the fight's own units (26 Dec 2026): the places' filter, what stands where a spell burns, the rooms' objects by
// state, the bosses' way in, who is in the air, and the missiles' motion scripts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Dbc } from "../src/data/Dbc.ts";
import { ClientArchives } from "../src/gateway/ClientArchives.ts";
import { CLIENT_DIR, withClient } from "./support/glue.ts";
import { compileMotion, motionOffset, type MotionInput } from "../src/data/MissileMotion.ts";
import type { BossModule, Mark } from "../src/engine/boss.ts";
import { BOSSES } from "../src/engine/bosses/index.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { frameOf } from "../src/engine/recording.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { bossUnit, run } from "../src/engine/world.ts";
import { OBJECT_FIELDS as O, UNIT_FIELDS as F } from "../src/generated/protocol.ts";
import { inRealm, Props, realmOf } from "../src/training/props.ts";
import { airborne, GAMEOBJECT_BYTES_1, setAirborne } from "../src/training/unitObject.ts";
import { TYPE_ID, type WorldObject } from "../src/world/WorldState.ts";

const HALION = BOSSES.halion!, LICH_KING = BOSSES.lichking!, VALITHRIA = BOSSES.valithria!;
const input = (over: Partial<MotionInput>): MotionInput => ({ progress: 0, time: 0, missileIndex: 0, missileCount: 1, distanceToFirePos: 0, distanceToImpactPos: 0,
  startDistance: 0, totalDistance: 0, rand1: 0, rand2: 0, rand3: 0, spellID: 0, ...over });
const flat = () => 10;
const zone = (spell: number, x: number, y: number, more = {}): Mark => ({ kind: "zone", id: 1, x, y, radius: 6, spell, ...more });

test("a missile's motion script: arithmetic, degrees, branches; one that cannot be read moves nothing", () => {
  const bounce = compileMotion(`-- a hop
    local p = progress
    if p < 0.5 then transUp = sin(p * 360) * 4 elseif p == 0.5 then transUp = 1 else transUp = 2 - 1 * 0.5 end
    scale = 1 + missileIndex % 2`)!;
  assert.ok(Math.abs(bounce(input({ progress: 0.25 })).transUp - 4) < 1e-9);
  assert.equal(bounce(input({ progress: 0.5 })).transUp, 1);
  assert.equal(bounce(input({ progress: 0.9, missileIndex: 3 })).transUp, 1.5);
  assert.equal(bounce(input({ missileIndex: 3 })).scale, 2);
  const power = compileMotion("transUp = -(progress * 2)^2 transFront = 2^3^2 transRight = 2^-1")!(input({ progress: 1.5 }));
  assert.deepEqual([power.transUp, power.transFront, power.transRight], [-9, 512, 0.5]);
  assert.equal(compileMotion("while true do end"), undefined);
});

test("every motion script of the client can be read", withClient, async () => {
  const chain = await ClientArchives.open(CLIENT_DIR, "deDE");
  try {
    const table = new Dbc(chain.read("DBFilesClient\\SpellMissileMotion.dbc")!, "SpellMissileMotion.dbc");
    const unread: number[] = [];
    for (let row = 0; row < table.recordCount; row++) if (!compileMotion(table.string(row, 2))) unread.push(table.u32(row, 0));
    assert.equal(table.recordCount, 204);
    assert.deepEqual(unread, []);
  } finally { chain.close(); }
});

test("a motion's offset: up is up, right is to the right of the way", () => {
  const still = compileMotion("")!(input({}));
  assert.deepEqual(motionOffset({ ...still, transUp: 3 }, [1, 0]), [0, 0, 3]);
  const [x, y, z] = motionOffset({ ...still, transAngle: 90, transMag: 2 }, [1, 0]);
  assert.ok(Math.abs(x) < 1e-9 && Math.abs(Math.abs(y) - 2) < 1e-9 && Math.abs(z) < 1e-9);
});

test("Halion's realms part what is seen by phase, and the room's things stay in the physical one", () => {
  const [physical, twilight] = HALION.realms!;
  assert.equal(inRealm(physical, HALION.realms, 32, 0, 0), false);
  assert.equal(inRealm(twilight, HALION.realms, 32, 0, 0), true);
  assert.equal(inRealm(physical, HALION.realms, 1, 0, 0), true);
  assert.equal(inRealm(twilight, HALION.realms, 1, 0, 0), false);
  assert.equal(realmOf(HALION, { phase: 32 }), twilight);
  assert.equal(realmOf(HALION, undefined), physical);
});

test("Frostmourne's inside is a place of its own: what stands there is not seen from the throne, and the other way round", () => {
  const [throne, sword] = LICH_KING.realms!;
  const { x, y } = sword!.at!, [mx, my] = [LICH_KING.room.entrance.x, LICH_KING.room.entrance.y];
  assert.equal(inRealm(sword, LICH_KING.realms, undefined, x, y), true);
  assert.equal(inRealm(throne, LICH_KING.realms, undefined, x, y), false);
  assert.equal(inRealm(throne, LICH_KING.realms, undefined, mx, my), true);
  assert.equal(inRealm(sword, LICH_KING.realms, undefined, mx, my), false);
});

test("a zone's helper creature carries the auras that draw it; a zone without one is the spell's own ground effect", () => {
  const module = { ...VALITHRIA, realms: undefined, room: { ...VALITHRIA.room, objects: undefined } } as unknown as BossModule;
  const [spell, stand] = Object.entries(module.stands!)[0]!;
  const props = new Props();
  props.update(module, [zone(Number(spell), 1, 2), { ...zone(1, 5, 6), id: 2 } as Mark], undefined, flat);
  assert.equal(props.objects().length, 1);
  assert.equal(props.objects()[0]!.fields.get(O.OBJECT_FIELD_ENTRY), stand!.entry);
  assert.deepEqual(props.objects()[0]!.position, { x: 1, y: 2, z: 10, facing: 0 });
  assert.deepEqual(props.auras(), [[props.objects()[0]!.guid, stand!.auras]]);
  assert.deepEqual(props.areas().map((a) => a.spellId), [1]);
});

test("a room's objects follow the frame's states: −1 is not there, a game object takes its state, a building comes and goes", () => {
  const room = { ...LICH_KING.room, buildings: [], objects: [
    { entry: 1, display: 5, pos: [0, 0, 0], facing: 0 }, { entry: 2, model: "a.wmo", pos: [0, 0, 0], facing: 0 }, { entry: 3, creature: 7, auras: [[], [99]], pos: [0, 0, 0], facing: 0 },
  ] };
  const module = { ...LICH_KING, realms: undefined, stands: undefined, room } as unknown as BossModule;
  const props = new Props();
  props.update(module, [], [0, 1, 1], flat);
  assert.deepEqual(props.objects().map((o) => o.type), [TYPE_ID.gameObject, TYPE_ID.unit]);
  assert.equal(props.objects()[0]!.fields.get(GAMEOBJECT_BYTES_1), 0);
  assert.deepEqual(props.auras().map(([, auras]) => auras), [[99]]);
  const before = props.buildings();
  assert.deepEqual(before.map((b) => b.model), ["a.wmo"]);
  props.update(module, [], [1, 1, 0], flat);
  assert.equal(props.buildings(), before, "the same buildings: the same list, or the view would load them anew");
  props.update(module, [], [-1, -1, -1], flat);
  assert.equal(props.objects().length + props.buildings().length, 0);
});

test("a unit in the air: a player flies, a creature takes the flying tier and keeps its other bytes", () => {
  assert.deepEqual([airborne(undefined, 10), airborne(11, 10), airborne(13, 10)], [false, false, true]);
  const of = (type: number): WorldObject => ({ guid: 1n, type, fields: new Map([[F.UNIT_FIELD_BYTES_1, 7]]), position: { x: 0, y: 0, z: 0, facing: 0 }, path: undefined }) as WorldObject;
  const creature = of(TYPE_ID.unit), player = of(TYPE_ID.player);
  setAirborne(creature, true);
  setAirborne(player, true);
  assert.equal(creature.fields.get(F.UNIT_FIELD_BYTES_1), (3 << 24) | 7);
  assert.equal(player.moveFlags, 0x2000000);
  setAirborne(creature, false);
  setAirborne(player, false);
  assert.equal(creature.fields.get(F.UNIT_FIELD_BYTES_1), 7);
  assert.equal(player.moveFlags, 0);
});

const book = (id: string) => JSON.parse(readFileSync(`server/playbooks/${id}.json`, "utf8")) as Playbook;

test("the ice before Lord Marrowgar's hall stands until he is dead; his door is shut only while he is fought", () => {
  const f = buildScenario({ profile: "rising-gods", playbook: book("marrowgar"), seed: 1, start: "pull", difficulty: "10n", consumables: true });
  assert.deepEqual(frameOf(f.world).objects, [1, 1, 0]);
  while (f.world.combatStart === null) run(f.world, 100, f.systems);
  assert.deepEqual(frameOf(f.world).objects, [1, 1, 1]);
  bossUnit(f.world)!.alive = false;
  assert.deepEqual(frameOf(f.world).objects, [0, 0, 0]);
});

for (const id of ["lichking", "sindragosa"]) test(`${id}: he comes in during the countdown and stands in his place at its end`, () => {
  const f = buildScenario({ profile: "rising-gods", playbook: book(id), seed: 1, start: "pull", difficulty: "10n", consumables: true });
  const boss = bossUnit(f.world)!, seen = () => frameOf(f.world).units.find((u) => u.id === boss.id)!;
  const first = seen(), way = Math.hypot(first.x - boss.pos.x, first.y - boss.pos.y);
  assert.ok(way > 3, `at the start he is on his way (${way.toFixed(1)} yd)`);
  while (f.world.combatStart === null) run(f.world, 100, f.systems);
  assert.ok(Math.hypot(seen().x - boss.pos.x, seen().y - boss.pos.y) < 0.01);
});

test("a creature that always flies does so at the floor's height too (a Val'kyr carrying someone to the edge)", async () => {
  const { FrameObjects } = await import("../src/tactics/FrameObjects.ts");
  const { bossOf } = await import("../src/engine/bosses/index.ts");
  const objects = new FrameObjects();
  objects.ground = () => 840;
  const unit = (id: number, kind: string) => ({ id, kind, name: kind, slot: null, cls: undefined, x: 0, y: 0, z: 840, facing: 0, speed: 5, hp: 1, maxHp: 1, alive: true, auras: [], auraEnds: [], untinted: false, shown: true });
  objects.update([unit(1, "valkyr"), unit(2, "ghoul")] as never, true, true, bossOf("lichking").units);
  assert.deepEqual(objects.objects().map((o) => [(o.fields.get(F.UNIT_FIELD_BYTES_1) ?? 0) >>> 24, o.ungrounded]), [[3, true], [0, false]]);
});
