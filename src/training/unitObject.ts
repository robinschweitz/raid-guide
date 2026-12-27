// A unit as the client's world object, so the 3D renderer draws it: a creature's display from its
// boss module's definition (UnitDef), a player's look by name and gear by class and role (Looks.ts, Gear.ts). Used by
// the training page (Adapter) and the tactics editor's 3D view (FrameObjects). A creature without a
// display (Coldflame, an invisible trigger) has none; the views draw its zones as ground marks.

import { TYPE_ID, type WorldObject } from "../world/WorldState.ts";
import { OBJECT_FIELDS as O, UNIT_FIELDS as F } from "../generated/protocol.ts";
import { CLASS_ID, lookFor, nativeDisplay } from "./Looks.ts";
import { gearFor, type GearTier } from "./Gear.ts";
import type { UnitDef } from "../engine/boss.ts";
import { arm } from "./creatureWeapons.ts";

/** A game object's display and its state byte (UpdateFields.h). */
/** [I] How far over the floor (yd) a unit counts as in the air. */
const AIRBORNE = 2;
const FLYING = 0x2000000;
/** UNIT_FIELD_BYTES_1 byte 3, the animation tier: 3 flying (AzerothCore UnitDefines.h). */
const FLY_TIER = 3 << 24;

/** Whether a unit at this height is in the air over that floor. */
export const airborne = (z: number | undefined, floor: number): boolean => z !== undefined && z - floor > AIRBORNE;

/** A unit in the air holds itself so: a player swims through it (movement flag FLYING), a creature takes the flying tier. */
export function setAirborne(object: WorldObject, up: boolean): void {
  if (object.type === TYPE_ID.player) object.moveFlags = up ? (object.moveFlags ?? 0) | FLYING : (object.moveFlags ?? 0) & ~FLYING;
  else {
    object.fields.set(F.UNIT_FIELD_BYTES_1, ((object.fields.get(F.UNIT_FIELD_BYTES_1) ?? 0) & 0xffffff) | (up ? FLY_TIER : 0));
    object.ungrounded = up;
  }
}

/** Its size (engine/size.ts, OBJECT_FIELD_SCALE_X). `smooth`: it grows and shrinks as the client has it (UnitRenderer.ts); else it has it at once. */
export function setSize(object: WorldObject, size: number, smooth: boolean): void {
  object.fields.set(O.OBJECT_FIELD_SCALE_X, new Uint32Array(Float32Array.of(size).buffer)[0]!);
  object.sizeAtOnce = !smooth;
}

export const GAMEOBJECT_DISPLAYID = 0x08, GAMEOBJECT_BYTES_1 = 0x11;

/** The engine units' GUIDs in the client's world: a base plus the unit id. */
export const GUID_BASE = 0x1000n;

/** `role`: a player's (its gear is its class and role's, at its mode's tier `gear`). */
export interface UnitLike { id: number; kind: string; name: string; cls: string | undefined; role?: string | undefined; spec?: string; gear?: GearTier; x: number; y: number; z: number; facing: number; runSpeed?: number }

/** Which of its looks a creature has: by its id, so that it keeps it at every moment of a run and in both views. */
export function lookOf(def: UnitDef, id: number): number | undefined {
  if (!def.looks) return def.display;
  let h = Math.imul(id + 1, 0x9e3779b1); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h ^= h >>> 13;
  return [def.display!, ...def.looks][(h >>> 0) % (def.looks.length + 1)];
}

/** `def`: the creature's definition (none for a player). */
export function createUnitObject(unit: UnitLike, def: UnitDef | undefined): WorldObject | undefined {
  const fields = new Map<number, number>();
  let type: number = TYPE_ID.unit;
  if (def) {
    if (def.display === undefined) return undefined;
    if (def.object) {
      type = TYPE_ID.gameObject;
      fields.set(GAMEOBJECT_DISPLAYID, def.object.display);
      fields.set(GAMEOBJECT_BYTES_1, 1);
    } else {
      const display = lookOf(def, unit.id)!;
      fields.set(F.UNIT_FIELD_DISPLAYID, display);
      fields.set(F.UNIT_FIELD_NATIVEDISPLAYID, display);
    }
  } else if (unit.kind === "player") {
    if (!unit.cls || !unit.role) return undefined;
    const look = lookFor(unit.name, unit.cls);
    type = TYPE_ID.player;
    const classId = CLASS_ID[unit.cls ?? ""] ?? 1;
    fields.set(F.UNIT_FIELD_DISPLAYID, nativeDisplay(look));
    fields.set(F.UNIT_FIELD_NATIVEDISPLAYID, nativeDisplay(look));
    fields.set(F.UNIT_FIELD_BYTES_0, look.race | (classId << 8) | ((look.female ? 1 : 0) << 16));
    fields.set(F.PLAYER_BYTES, look.skin | (look.face << 8) | (look.hairStyle << 16) | (look.hairColor << 24));
    fields.set(F.PLAYER_BYTES_2, look.facialHair);
    // PLAYER_VISIBLE_ITEM_n_ENTRYID: two fields a slot.
    for (const [slot, entry] of Object.entries(gearFor(unit.cls, unit.role, unit.spec, unit.gear))) fields.set(F.PLAYER_VISIBLE_ITEM_1_ENTRYID + (Number(slot) - 1) * 2, entry);
  } else return undefined;
  fields.set(O.OBJECT_FIELD_ENTRY, def?.entry ?? 0);
  const object: WorldObject = {
    guid: GUID_BASE + BigInt(unit.id), type, fields,
    position: { x: unit.x, y: unit.y, z: unit.z, facing: unit.facing },
    path: undefined, ...(unit.runSpeed !== undefined ? { runSpeed: unit.runSpeed } : {}),
  };
  if (def && !def.object) arm(object, def.entry);
  return object;
}
