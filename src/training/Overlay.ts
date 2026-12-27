// Our own marks in the 3D view (decision 7): what the native client cannot draw. Rings on the floor
// for the boss's zones, the bots' planned spots, and the boss module's lines (Marrowgar's charge). The view
// draws them in the scene (world3d/GroundMarks.ts), so they lie on the floor and units cover them.

import type { WorldView } from "../world3d/WorldView.ts";
import type { GroundMark } from "../world3d/GroundMarks.ts";
import type { World } from "../engine/types.ts";
import type { BossModule } from "../engine/boss.ts";
import { trapMarks } from "../engine/bots.ts";


export class Overlay {
  readonly #view: WorldView;
  readonly #world: World;
  /** The room's height the floor is searched down from (RoomDef.probe). */
  readonly #probe: number;
  readonly #module: BossModule;
  /** Which planned spots to show: none, the controlled unit's, or everyone's. */
  spots: "none" | "self" | "all" = "all";
  controlled: number | null = null;
  /** Whether the player wants hints (the HUD's switch). */
  guided: () => boolean = () => true;
  /** Whether this page's player sees what is in these phases (absent: every one). */
  sees: (phase: number | undefined) => boolean = () => true;

  constructor(view: WorldView, world: World, probe: number, module: BossModule) {
    this.#view = view;
    this.#world = world;
    this.#probe = probe;
    this.#module = module;
  }

  /** The marks for this frame (before the view renders). */
  update(): void {
    const marks: GroundMark[] = [];
    for (const z of this.#module.zones(this.#world)) if (this.sees(z.phase))
      marks.push({ kind: "ring", x: z.pos.x, y: z.pos.y, z: this.#probe, radius: z.radius, color: [0.47, 0.78, 1, 0.9], fill: [0.31, 0.63, 1, 0.22] });
    const run = this.#world.run;
    if (run && this.spots !== "none") {
      for (const unit of this.#world.units) {
        if (unit.kind !== "player" || !unit.alive) continue;
        if (this.spots === "self" && unit.id !== this.controlled) continue;
        const order = run.orders[unit.id];
        if (!order) continue;
        const mine = unit.id === this.controlled;
        // At a creature's controls his place in the raid means nothing: where it should go instead.
        const vehicle = mine ? this.#module.drive?.driven(this.#world, unit) : null;
        if (vehicle) {
          const at = this.guided() ? this.#module.drive!.advice(this.#world, vehicle)?.at : null;
          if (at) marks.push({ kind: "ring", x: at.x, y: at.y, z: this.#probe, radius: 1.5, color: [0.31, 1, 0.47, 0.95], width: 0.22 });
          continue;
        }
        marks.push({ kind: "ring", x: order.spot.x, y: order.spot.y, z: this.#probe, radius: Math.max(0.6, Math.min(order.leash, 3)),
          color: mine ? [0.31, 1, 0.47, 0.95] : [1, 1, 1, 0.35], width: mine ? 0.22 : 0.12 });
      }
    }
    // The module's lines (Marrowgar's charge: a dashed line from him to where he charges).
    // The hunters' Frost Trap areas (engine, not the boss's): a pale ring.
    for (const m of trapMarks(this.#world))
      marks.push({ kind: "ring", x: m.x, y: m.y, z: this.#probe, radius: m.radius, color: [0.7, 0.9, 1, 0.8], fill: [0.7, 0.9, 1, 0.12] });
    for (const m of this.#module.marks(this.#world))
      if (m.kind === "line" && this.sees(m.phase)) marks.push({ kind: "line", from: m.from, to: m.to, z: this.#probe, color: [1, 0.24, 0.24, 0.9], width: 0.5, dash: [2, 1.2] });
    this.#view.marks = marks;
  }
}
