// The 3D view's units: one client WorldObject per unit id, kept across scrubs and re-simulations
// (UnitRenderer keys a model's state and its animation on the object itself, UnitRenderer.ts:265, and
// runs animations on wall time). Each moment sets the object's place and facing; while the timeline
// plays a moving unit runs (0x1) or walks (0x1 | 0x100, under 4 yd/s), with no path and no movedAt, so
// ObjectMovement.currentPosition does not extrapolate. Paused, everyone stands.

import type { WorldObject } from "../world/WorldState.ts";
import { UNIT_FIELDS as F } from "../generated/protocol.ts";
import { lookFor } from "../training/Looks.ts";
import { setFeigned, setShape, shapeOf } from "../training/shapes.ts";
import { airborne, createUnitObject, GUID_BASE, setAirborne, setSize } from "../training/unitObject.ts";
import { dress } from "../training/gestures.ts";
import type { GearTier } from "../training/Gear.ts";
import type { DrawnUnit } from "./comings.ts";
import type { UnitDef } from "../engine/boss.ts";

/** UNIT_FLAG_IN_COMBAT. */
const IN_COMBAT = 0x80000;
const RUN = 0x1, WALKING = 0x100;

export class FrameObjects {
  readonly #objects = new Map<number, WorldObject>();
  /** What each object was made of (name, class, role): a changed raid setup makes it anew. */
  readonly #made = new Map<number, string>();
  /** A player's role by name (the playbook's raid; its gear is its class and role's). */
  roleOf: (name: string) => string | undefined = () => undefined;
  /** The gear of the chosen mode (Gear.ts gearTierOf); absent: the premades' own. */
  gear: () => GearTier | undefined = () => undefined;
  readonly #shown = new Set<number>();
  readonly #riders = new Map<bigint, { on: number; vehicle: number }>();
  /** The floor height under a point (the view's ground; set by WorldMap from the room before any draw). */
  ground: (x: number, y: number) => number = () => { throw new Error("FrameObjects.ground is set by WorldMap"); };

  /** Takes the units at a moment; `engaged` whether the fight has begun (weapons drawn); `defs` the boss's creatures; `rides` who rides whom. */
  update(units: readonly DrawnUnit[], playing: boolean, engaged: boolean, defs: Readonly<Record<string, UnitDef>>, rides: Readonly<Record<number, number>> = {}): void {
    const now = performance.now();
    this.#shown.clear();
    this.#riders.clear();
    for (const u of units) {
      const on = rides[u.id], vehicle = on === undefined ? undefined : defs[units.find((v) => v.id === on)?.kind ?? ""]?.vehicle;
      if (on !== undefined && vehicle !== undefined) this.#riders.set(GUID_BASE + BigInt(u.id), { on, vehicle });
    }
    const heightOf = (u: DrawnUnit): number => (u.z ?? this.ground(u.x, u.y)) + (u.lift ?? 0);
    for (const u of units) {
      if (!u.shown) continue;
      // A player, or a creature that wears one's look.
      const look = u.kind === "player" ? u : u.wears;
      const role = look ? this.roleOf(look.name) : undefined;
      const gear = look ? this.gear() : undefined;
      const kind = look ? "player" : u.kind, name = look?.name ?? u.name, cls = look ? look.cls : u.cls;
      const def = u.companion ?? defs[u.kind];
      const made = `${kind}|${u.companion?.display ?? ""}|${name}|${cls ?? ""}|${role ?? ""}|${gear ?? ""}`;
      let object = this.#made.get(u.id) === made ? this.#objects.get(u.id) : undefined;
      if (!object) {
        this.#objects.delete(u.id);
        object = createUnitObject({ id: u.id, kind, name, cls, role, ...(gear ? { gear } : {}), x: u.x, y: u.y, z: heightOf(u), facing: u.facing }, look ? undefined : def);
        if (!object) continue;
        this.#objects.set(u.id, object);
        this.#made.set(u.id, made);
      }
      object.position = { x: u.x, y: u.y, z: heightOf(u), facing: u.facing };
      object.path = undefined;
      delete object.movedAt;
      object.moveFlags = playing && u.alive && u.speed > 0.3 ? (u.speed < 4 ? RUN | WALKING : RUN) : 0;
      setAirborne(object, u.alive && (def?.flies === true || airborne(heightOf(u), this.ground(u.x, u.y))));
      object.fields.set(F.UNIT_FIELD_HEALTH, u.alive ? Math.max(1, Math.round(u.hp)) : 0);
      object.fields.set(F.UNIT_FIELD_MAXHEALTH, Math.round(u.maxHp));
      object.fields.set(F.UNIT_FIELD_FLAGS, engaged && u.alive ? IN_COMBAT : 0);
      if (u.age === undefined) delete object.bornAt; else object.bornAt = now - u.age;
      if (u.goneFor === undefined) delete object.leftAt; else object.leftAt = now - u.goneFor;
      if (u.deadFor === undefined) delete object.diedAt; else object.diedAt = now - u.deadFor;
      setSize(object, u.size, playing);
      dress(object, u.shows);
      setFeigned(object, u.auras);
      setShape(object, u.alive ? shapeOf(u.id, u.auras, u.form, u.cls ? lookFor(u.name, u.cls).hairColor : 0) : undefined, u.alive ? u.form : 0);
      this.#shown.add(u.id);
    }
  }

  /** The kind of a unit now shown. */
  kindOf(id: number): string | undefined { return this.#made.get(id)?.split("|")[0]; }

  /** What an object's unit rides, if anything: the unit and its Vehicle.dbc id (training/seats.ts firstSeat). */
  ride(object: WorldObject): { on: number; vehicle: number } | undefined { return this.#riders.get(object.guid); }

  objects(): WorldObject[] {
    return [...this.#objects].filter(([id]) => this.#shown.has(id)).map(([, object]) => object);
  }
}
