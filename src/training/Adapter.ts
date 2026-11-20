// The engine's units as the client's world objects, so the existing 3D renderer (WorldView,
// UnitRenderer) draws them unchanged: update fields for display, health, looks and target; movement
// as the client's own paths from the stream's move and stop events (walk and run animations included).

import type { World, Unit } from "../engine/types.ts";
import type { StreamEvent } from "../engine/stream.ts";
import { TYPE_ID, type WorldObject } from "../world/WorldState.ts";
import { makePath, currentPosition } from "../world/ObjectMovement.ts";
import { OBJECT_FIELDS as O, UNIT_FIELDS as F } from "../generated/protocol.ts";
import { CLASS_ID, CREATURE_DISPLAY, LOOKS, nativeDisplay } from "./Looks.ts";
import { GEAR } from "./Gear.ts";

const GUID_BASE = 0x1000n;
/** UNIT_FLAG_IN_COMBAT. */
const IN_COMBAT = 0x80000;

export const guidOf = (unit: Unit): bigint => GUID_BASE + BigInt(unit.id);

export class Adapter {
  readonly #objects = new Map<number, WorldObject>();
  #seen = 0;
  /** The floor height under a point (the view's ground), for the engine's flat positions. */
  ground: (x: number, y: number) => number = () => 42;
  /** The unit the player moves itself (the Mover draws it); its paths are not taken from the stream. */
  controlled: number | null = null;

  /** Takes the stream events since the last call and the units' current fields. */
  sync(world: World, now: number): void {
    const events = world.events;
    for (; this.#seen < events.length; this.#seen++) this.#apply(world, events[this.#seen]!, now);
    for (const unit of world.units) {
      const object = this.#objects.get(unit.id);
      if (!object) continue;
      object.fields.set(F.UNIT_FIELD_HEALTH, Math.max(0, Math.round(unit.hp)));
      object.fields.set(F.UNIT_FIELD_MAXHEALTH, Math.round(unit.maxHp));
      const target = unit.target === null ? 0n : GUID_BASE + BigInt(unit.target);
      object.fields.set(F.UNIT_FIELD_TARGET, Number(target & 0xffffffffn));
      object.fields.set(F.UNIT_FIELD_TARGET + 1, Number(target >> 32n));
      object.fields.set(F.UNIT_FIELD_FLAGS, world.combatStart !== null && unit.alive ? IN_COMBAT : 0);
      // A unit standing still sits where the engine has it (a start's placement, a stop).
      if (!object.path && unit.id !== this.controlled && object.position) {
        object.position.x = unit.pos.x;
        object.position.y = unit.pos.y;
        object.position.facing = unit.facing;
      }
    }
  }

  /** The player's own unit where the Mover has it, with its movement flags (the run animations). */
  steer(id: number, position: { x: number; y: number; z: number; facing: number }, flags: number, now: number): void {
    const object = this.#objects.get(id);
    if (!object) return;
    object.position = { ...position };
    object.path = undefined;
    object.moveFlags = flags;
    object.movedAt = now;
  }

  objects(): Iterable<WorldObject> {
    return [...this.#objects.values()].filter((object) => object.position !== undefined);
  }

  object(id: number): WorldObject | undefined {
    return this.#objects.get(id);
  }

  #apply(world: World, event: StreamEvent, now: number): void {
    switch (event.e) {
      case "spawn": {
        const unit = world.units[event.unit]!;
        const object = this.#create(unit);
        if (object) this.#objects.set(unit.id, object);
        break;
      }
      case "despawn":
        this.#objects.delete(event.unit);
        break;
      case "move": {
        const object = this.#objects.get(event.unit);
        if (!object?.position || event.unit === this.controlled) break;
        const from = currentPosition(object, now) ?? object.position;
        const z = this.ground(event.to.x, event.to.y);
        const length = Math.hypot(event.to.x - from.x, event.to.y - from.y);
        const facing = Math.atan2(event.to.y - from.y, event.to.x - from.x);
        object.position = { x: from.x, y: from.y, z: from.z, facing };
        object.path = makePath({ x: from.x, y: from.y, z: from.z }, [{ x: event.to.x, y: event.to.y, z }], false, now, Math.max(1, (length / event.speed) * 1000), facing);
        object.runSpeed = event.speed;
        break;
      }
      case "stop": {
        const object = this.#objects.get(event.unit);
        if (!object || event.unit === this.controlled) break;
        object.path = undefined;
        object.position = { x: event.pos.x, y: event.pos.y, z: this.ground(event.pos.x, event.pos.y), facing: object.position?.facing ?? 0 };
        break;
      }
      case "face": {
        const object = this.#objects.get(event.unit);
        if (object?.position) object.position.facing = event.facing;
        break;
      }
      case "death": {
        const object = this.#objects.get(event.unit);
        if (object) object.path = undefined;
        break;
      }
    }
  }

  #create(unit: Unit): WorldObject | undefined {
    const fields = new Map<number, number>();
    let type: number = TYPE_ID.unit;
    if (unit.kind === "boss") fields.set(F.UNIT_FIELD_DISPLAYID, CREATURE_DISPLAY.boss);
    else if (unit.kind === "spike") fields.set(F.UNIT_FIELD_DISPLAYID, CREATURE_DISPLAY.spike);
    else if (unit.kind === "player") {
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
    } else return undefined; // Coldflame is drawn by the overlay (its NPC is an invisible trigger)
    fields.set(O.OBJECT_FIELD_ENTRY, unit.kind === "boss" ? 36612 : unit.kind === "spike" ? 36619 : 0);
    return {
      guid: guidOf(unit), type, fields,
      position: { x: unit.pos.x, y: unit.pos.y, z: this.ground(unit.pos.x, unit.pos.y), facing: unit.facing },
      path: undefined, runSpeed: unit.runSpeed,
    };
  }
}
