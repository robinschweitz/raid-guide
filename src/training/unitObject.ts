// A unit as the client's world object, so the 3D renderer draws it: a creature's display from its
// boss module's definition (UnitDef), the ten characters' looks and gear (Looks.ts, Gear.ts). Used by
// the training page (Adapter) and the tactics editor's 3D view (FrameObjects). A creature without a
// display (Coldflame, an invisible trigger) has none; the views draw its zones as ground marks.

import { TYPE_ID, type WorldObject } from "../world/WorldState.ts";
import { OBJECT_FIELDS as O, UNIT_FIELDS as F } from "../generated/protocol.ts";
import { CLASS_ID, LOOKS, nativeDisplay } from "./Looks.ts";
import { GEAR } from "./Gear.ts";
import type { UnitDef } from "../engine/boss.ts";

/** The engine units' GUIDs in the client's world: a base plus the unit id. */
export const GUID_BASE = 0x1000n;

export interface UnitLike { id: number; kind: string; name: string; cls: string | undefined; x: number; y: number; z: number; facing: number; runSpeed?: number }

/** `def`: the creature's definition (none for a player). */
export function createUnitObject(unit: UnitLike, def: UnitDef | undefined): WorldObject | undefined {
  const fields = new Map<number, number>();
  let type: number = TYPE_ID.unit;
  if (def) {
    if (def.display === undefined) return undefined;
    fields.set(F.UNIT_FIELD_DISPLAYID, def.display);
  } else if (unit.kind === "player") {
    const look = LOOKS[unit.name];
    if (!look) return undefined;
    type = TYPE_ID.player;
    const classId = CLASS_ID[unit.cls ?? ""] ?? 1;
    fields.set(F.UNIT_FIELD_DISPLAYID, nativeDisplay(look));
    fields.set(F.UNIT_FIELD_NATIVEDISPLAYID, nativeDisplay(look));
    fields.set(F.UNIT_FIELD_BYTES_0, look.race | (classId << 8) | ((look.female ? 1 : 0) << 16));
    fields.set(F.PLAYER_BYTES, look.skin | (look.face << 8) | (look.hairStyle << 16) | (look.hairColor << 24));
    fields.set(F.PLAYER_BYTES_2, look.facialHair);
    // PLAYER_VISIBLE_ITEM_n_ENTRYID: two fields a slot.
    for (const [slot, entry] of Object.entries(GEAR[unit.name] ?? {})) fields.set(F.PLAYER_VISIBLE_ITEM_1_ENTRYID + (Number(slot) - 1) * 2, entry);
  } else return undefined;
  fields.set(O.OBJECT_FIELD_ENTRY, def?.entry ?? 0);
  return {
    guid: GUID_BASE + BigInt(unit.id), type, fields,
    position: { x: unit.x, y: unit.y, z: unit.z, facing: unit.facing },
    path: undefined, ...(unit.runSpeed !== undefined ? { runSpeed: unit.runSpeed } : {}),
  };
}
