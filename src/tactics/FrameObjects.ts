// The 3D view's units: one client WorldObject per unit id, kept across scrubs and re-simulations
// (UnitRenderer keys a model's state and its animation on the object itself, UnitRenderer.ts:265, and
// runs animations on wall time). Each moment sets the object's place and facing; while the timeline
// plays a moving unit runs (0x1) or walks (0x1 | 0x100, under 4 yd/s), with no path and no movedAt, so
// ObjectMovement.currentPosition does not extrapolate. Paused, everyone stands.

import type { WorldObject } from "../world/WorldState.ts";
import { UNIT_FIELDS as F } from "../generated/protocol.ts";
import { createUnitObject } from "../training/unitObject.ts";
import type { UnitAt } from "./frameUnits.ts";
import type { UnitDef } from "../engine/boss.ts";

/** UNIT_FLAG_IN_COMBAT. */
const IN_COMBAT = 0x80000;
const RUN = 0x1, WALKING = 0x100;

export class FrameObjects {
  readonly #objects = new Map<number, WorldObject>();
  readonly #shown = new Set<number>();
  /** The floor height under a point (the view's ground; set by WorldMap from the room before any draw). */
  ground: (x: number, y: number) => number = () => { throw new Error("FrameObjects.ground is set by WorldMap"); };

  /** Takes the units at a moment; `engaged` whether the fight has begun (weapons drawn); `defs` the boss's creatures. */
  update(units: readonly UnitAt[], playing: boolean, engaged: boolean, defs: Readonly<Record<string, UnitDef>>): void {
    this.#shown.clear();
    for (const u of units) {
      if (!u.shown) continue;
      let object = this.#objects.get(u.id);
      if (!object) {
        object = createUnitObject({ id: u.id, kind: u.kind, name: u.name, cls: u.cls, x: u.x, y: u.y, z: u.z ?? this.ground(u.x, u.y), facing: u.facing }, u.kind === "player" ? undefined : defs[u.kind]);
        if (!object) continue;
        this.#objects.set(u.id, object);
      }
      object.position = { x: u.x, y: u.y, z: u.z ?? this.ground(u.x, u.y), facing: u.facing };
      object.path = undefined;
      delete object.movedAt;
      object.moveFlags = playing && u.alive && u.speed > 0.3 ? (u.speed < 4 ? RUN | WALKING : RUN) : 0;
      object.fields.set(F.UNIT_FIELD_HEALTH, u.alive ? Math.max(1, Math.round(u.hp)) : 0);
      object.fields.set(F.UNIT_FIELD_MAXHEALTH, Math.round(u.maxHp));
      object.fields.set(F.UNIT_FIELD_FLAGS, engaged && u.alive ? IN_COMBAT : 0);
      this.#shown.add(u.id);
    }
  }

  objects(): WorldObject[] {
    return [...this.#objects].filter(([id]) => this.#shown.has(id)).map(([, object]) => object);
  }
}
