// The engine's units as the client's world objects, so the existing 3D renderer (WorldView,
// UnitRenderer) draws them unchanged: update fields for display, health, looks and target; movement
// as the client's own paths from the stream's move and stop events (walk and run animations included).

import { climbOf, liftOf } from "../engine/gargoyle.ts";
import { FADE_OUT } from "../world3d/appearing.ts";
import { bossOf } from "../engine/bosses/index.ts";
import { arriving } from "../engine/roomObjects.ts";
import { scenePlace } from "../engine/scene.ts";
import { dress } from "./gestures.ts";
import { inWorld } from "../engine/world.ts";
import { pace } from "../engine/movement.ts";
import type { World, Unit } from "../engine/types.ts";
import type { StreamEvent } from "../engine/stream.ts";
import type { WorldObject } from "../world/WorldState.ts";
import { makePath, currentPosition } from "../world/ObjectMovement.ts";
import { UNIT_FIELDS as F } from "../generated/protocol.ts";
import { lookFor } from "./Looks.ts";
import { setFeigned, setShape, shapeOf } from "./shapes.ts";
import { GUID_BASE, airborne, createUnitObject, setAirborne, setSize } from "./unitObject.ts";
import { sizeOf } from "../engine/size.ts";
import { unitDef } from "../engine/units.ts";
import { companionEntry, isCompanion } from "../engine/companions.ts";
import { companionDef, wearsOwner } from "./companions.ts";

/** UNIT_FLAG_IN_COMBAT. */
const IN_COMBAT = 0x80000;
const RUN = 0x1, WALKING = 0x100;
/** [I] A scene's creature walks up to this speed (yd/s: the Lich King's walk is 5), else it runs. */
const WALK_BELOW = 5;

export const guidOf = (unit: Unit): bigint => GUID_BASE + BigInt(unit.id);

export class Adapter {
  readonly #objects = new Map<number, WorldObject>();
  /** The kind each unit was drawn as. */
  readonly #kinds = new Map<number, string>();
  #seen = 0;
  /** Those that left, while they fade (world3d/appearing.ts), by unit id; and when a corpse is removed (the world's ms, UnitDef.corpse). */
  readonly #leaving = new Map<number, WorldObject>();
  readonly #corpses = new Map<number, number>();
  /** The floor height under a point (the view's ground), for the engine's flat positions. */
  ground: (x: number, y: number) => number = () => 42;
  /** The unit the player moves itself (the Mover draws it); its paths are not taken from the stream. */
  controlled: number | null = null;

  /** Takes the stream events since the last call and the units' current fields; `ahead`: how long (ms) after the world's last step this frame is. */
  sync(world: World, now: number, ahead = 0): void {
    this.#world = world;
    const events = world.events;
    for (; this.#seen < events.length; this.#seen++) this.#apply(world, events[this.#seen]!, now);
    for (const [id, until] of this.#corpses) if (world.time >= until) { this.#leave(id, now); this.#corpses.delete(id); }
    for (const [id, object] of this.#leaving) if (now - object.leftAt! >= FADE_OUT) this.#leaving.delete(id);
    this.#rides = bossOf(world.boss!).rides?.(world) ?? {};
    for (const unit of inWorld(world)) {
      let object = this.#objects.get(unit.id);
      if (!object) continue;
      // Another kind of creature now (a portal that has opened).
      if (this.#kinds.get(unit.id) !== unit.kind) {
        const next = this.#create(unit, world);
        if (next) { this.#objects.set(unit.id, next); object = next; }
      }
      object.fields.set(F.UNIT_FIELD_HEALTH, Math.max(0, Math.round(unit.hp)));
      object.fields.set(F.UNIT_FIELD_MAXHEALTH, Math.round(unit.maxHp));
      const target = unit.target === null ? 0n : GUID_BASE + BigInt(unit.target);
      object.fields.set(F.UNIT_FIELD_TARGET, Number(target & 0xffffffffn));
      object.fields.set(F.UNIT_FIELD_TARGET + 1, Number(target >> 32n));
      object.fields.set(F.UNIT_FIELD_FLAGS, world.combatStart !== null && unit.alive ? IN_COMBAT : 0);
      setSize(object, sizeOf(unit, unitDef(world, unit)), true);
      dress(object, unit.shows);
      setFeigned(object, unit.auras.map((a) => a.spell));
      const form = unit.alive ? unit.sheet?.form : 0;
      setShape(object, unit.alive ? shapeOf(unit.id, unit.auras.map((a) => a.spell), form, unit.cls ? lookFor(unit.name, unit.cls).hairColor : 0) : undefined, form);
      const lift = liftOf(unit, world.time + ahead);
      if (unit.id !== this.controlled) setAirborne(object, unit.alive && (unitDef(world, unit)?.flies === true || airborne(unit.z, this.ground(unit.pos.x, unit.pos.y)) || lift > 2));
      if (object.path && unit.id !== this.controlled) this.#repace(unit, object, now);
      // A unit standing still sits where the engine has it (a start's placement, a stop).
      if (!object.path && unit.id !== this.controlled && object.position) {
        object.position.x = unit.pos.x;
        object.position.y = unit.pos.y;
        object.position.facing = unit.facing;
        const module = bossOf(world.boss!), way = scenePlace(world, module, unit, ahead) ?? arriving(module, world, unit);
        if (way) {
          object.position = { x: way.pos.x, y: way.pos.y, z: way.z, facing: way.facing };
          // The legs of a scene's walk.
          const speed = "speed" in way ? way.speed : 0;
          object.moveFlags = speed > 0 ? (speed <= WALK_BELOW ? RUN | WALKING : RUN) : 0;
        }
        else if (isCompanion(unit) && unit.z === undefined) object.position.z = this.ground(unit.pos.x, unit.pos.y) + lift;
        else if (unit.z !== undefined && this.#rides[unit.id] !== undefined) object.position.z = unit.z;
        else if (unit.z !== undefined && unit.kind === "boss" && world.run?.counting) object.position.z = unit.z;
        // What the boss's script has in the air without a way of its own (the professor over his balcony).
        else if (unit.z !== undefined && unit.fly && unit.kind !== "player") object.position.z = unit.z;
      }
    }
  }

  /**
   * A unit on its way to a point that is slowed or hastened: its way again from here at the new speed, to be there when the engine's unit is
   * (the server sends the spline anew, PointMovementGenerator's i_recalculateSpeed). The stream tells only the speed it set out with.
   */
  #repace(unit: Unit, object: WorldObject, now: number): void {
    const move = unit.move;
    if (move.kind !== "point" || move.jump || move.charge !== undefined || !object.path) return;
    const speed = move.speed * pace(unit), from = currentPosition(object, now);
    if (!from || speed <= 0 || Math.abs(speed - (object.runSpeed ?? speed)) < 0.05) return;
    const z = move.z ?? this.ground(move.to.x, move.to.y), left = Math.hypot(move.to.x - unit.pos.x, move.to.y - unit.pos.y, move.z !== undefined && unit.z !== undefined ? move.z - unit.z : 0);
    object.path = makePath({ x: from.x, y: from.y, z: from.z }, [{ x: move.to.x, y: move.to.y, z }], false, now, Math.max(1, (left / speed) * 1000), object.position?.facing ?? 0);
    object.runSpeed = speed;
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

  #rides: Readonly<Record<number, number>> = {};
  /** What an object's unit rides, if anything: the unit and its Vehicle.dbc id (seats.ts firstSeat). */
  ride(object: WorldObject): { on: number; vehicle: number } | undefined {
    const world = this.#world, on = this.#rides[Number(object.guid - GUID_BASE)], vehicle = world && on !== undefined ? unitDef(world, world.units[on]!)?.vehicle : undefined;
    return on !== undefined && vehicle !== undefined ? { on, vehicle } : undefined;
  }

  /** The units this page's player sees (his place of the fight); absent: all. */
  sees: ((unit: Unit) => boolean) | undefined;
  #world: World | undefined;

  objects(): Iterable<WorldObject> {
    const units = this.#world?.units, sees = this.sees;
    return [...this.#objects, ...this.#leaving].filter(([id, object]) => object.position !== undefined && !units?.[id]?.shows?.gone && (!sees || !units || sees(units[id]!))).map(([, object]) => object);
  }

  object(id: number): WorldObject | undefined {
    return this.#objects.get(id);
  }

  #apply(world: World, event: StreamEvent, now: number): void {
    switch (event.e) {
      case "spawn": {
        const unit = world.units[event.unit]!;
        // A second one is the same creature as another kind (Creature::UpdateEntry).
        const born = this.#kinds.has(unit.id) ? this.#objects.get(unit.id)?.bornAt : event.t > 0 && unit.kind !== "player" ? now : undefined;
        const object = this.#create(unit, world);
        if (object) {
          this.#objects.set(unit.id, object);
          if (born !== undefined) object.bornAt = born;
        }
        break;
      }
      case "despawn":
        this.#leave(event.unit, now);
        break;
      case "move": {
        const object = this.#objects.get(event.unit);
        if (!object?.position || event.unit === this.controlled) break;
        const from = currentPosition(object, now) ?? object.position;
        // The gargoyle flies off: up over the time its way in the plane takes (gargoyle.ts).
        const climb = isCompanion(world.units[event.unit]!) ? climbOf(world.units[event.unit]!) : 0;
        const z = event.z ?? this.ground(event.to.x, event.to.y) + climb;
        const length = Math.hypot(event.to.x - from.x, event.to.y - from.y, event.z !== undefined ? z - from.z : 0);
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
        object.position = { x: event.pos.x, y: event.pos.y, z: event.z ?? this.ground(event.pos.x, event.pos.y), facing: object.position?.facing ?? 0 };
        break;
      }
      case "face": {
        const object = this.#objects.get(event.unit);
        if (object?.position) object.position.facing = event.facing;
        break;
      }
      case "teleport": {
        // A near teleport puts the unit at its new place at once (the controlled one's Mover follows it in main.ts).
        const object = this.#objects.get(event.unit);
        if (!object?.position || event.unit === this.controlled) break;
        object.path = undefined;
        object.position = { x: event.pos.x, y: event.pos.y, z: event.z ?? this.ground(event.pos.x, event.pos.y), facing: event.facing };
        break;
      }
      case "death": {
        const object = this.#objects.get(event.unit);
        if (object) object.path = undefined;
        const lies = unitDef(world, world.units[event.unit]!)?.corpse;
        if (lies !== undefined) this.#corpses.set(event.unit, event.t + lies);
        break;
      }
    }
  }

  /** It is gone, and fades where it was. */
  #leave(id: number, now: number): void {
    const object = this.#objects.get(id);
    if (!object) return;
    this.#objects.delete(id);
    object.leftAt = now;
    this.#leaving.set(id, object);
  }

  #create(unit: Unit, world: World): WorldObject | undefined {
    this.#kinds.set(unit.id, unit.kind);
    // A creature that wears a player's look is drawn as that player.
    const own = isCompanion(unit) ? { entry: companionEntry(unit), owner: world.units[unit.owner!]! } : undefined;
    const def = own ? companionDef(own.entry, unit.id, own.owner) : unitDef(world, unit), worn = own && wearsOwner(own.entry) ? own.owner.id : def?.wears?.(unit), look = worn === undefined ? unit : world.units[worn]!;
    return createUnitObject({ id: unit.id, kind: look.kind, name: look.name, cls: look.cls, role: look.role, ...(look.spec !== undefined ? { spec: look.spec } : {}), ...(look.sheet?.input.gear ? { gear: look.sheet.input.gear } : {}), x: unit.pos.x, y: unit.pos.y, z: unit.z ?? this.ground(unit.pos.x, unit.pos.y), facing: unit.facing, runSpeed: unit.runSpeed }, worn === undefined ? def : undefined);
  }
}
