// Our own marks in the 3D view (decision 7): what the native client cannot draw. Rings on the floor
// for the Coldflame patches (3 yd), the bots' planned spots, and Bone Storm's charge line. The view
// draws them in the scene (world3d/GroundMarks.ts), so they lie on the floor and units cover them.

import type { WorldView } from "../world3d/WorldView.ts";
import type { GroundMark } from "../world3d/GroundMarks.ts";
import type { World } from "../engine/types.ts";


export class Overlay {
  readonly #view: WorldView;
  readonly #world: World;
  /** The room's height the floor is searched down from (RoomDef.probe). */
  readonly #probe: number;
  /** Which planned spots to show: none, the controlled unit's, or everyone's. */
  spots: "none" | "self" | "all" = "all";
  controlled: number | null = null;

  constructor(view: WorldView, world: World, probe: number) {
    this.#view = view;
    this.#world = world;
    this.#probe = probe;
  }

  /** The marks for this frame (before the view renders). */
  update(): void {
    const marks: GroundMark[] = [];
    for (const unit of this.#world.units) {
      if (unit.kind === "coldflame" && unit.alive && unit.ai.patch)
        marks.push({ kind: "ring", x: unit.pos.x, y: unit.pos.y, z: this.#probe, radius: 3, color: [0.47, 0.78, 1, 0.9], fill: [0.31, 0.63, 1, 0.22] });
    }
    const run = this.#world.run;
    if (run && this.spots !== "none") {
      for (const unit of this.#world.units) {
        if (unit.kind !== "player" || !unit.alive) continue;
        if (this.spots === "self" && unit.id !== this.controlled) continue;
        const order = run.orders[unit.id];
        if (!order) continue;
        const mine = unit.id === this.controlled;
        marks.push({ kind: "ring", x: order.spot.x, y: order.spot.y, z: this.#probe, radius: Math.max(0.6, Math.min(order.leash, 3)),
          color: mine ? [0.31, 1, 0.47, 0.95] : [1, 1, 1, 0.35], width: mine ? 0.22 : 0.12 });
      }
    }
    // Bone Storm's charge: a dashed line from him to where he charges.
    const boss = this.#world.units[0];
    if (boss?.move.kind === "point" && boss.move.speed === 25)
      marks.push({ kind: "line", from: boss.pos, to: boss.move.to, z: this.#probe, color: [1, 0.24, 0.24, 0.9], width: 0.5, dash: [2, 1.2] });
    this.#view.marks = marks;
  }
}
