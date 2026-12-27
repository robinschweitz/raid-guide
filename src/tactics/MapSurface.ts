// What a map view of the tactics editor offers: the 2D map (MapCanvas) now, the 3D view in plan 2
// (docs/superpowers/specs/2026-11-21-tactics-3d-viewer-design.md §4.4). The page talks only to this.

import type { Frame, Recording } from "../engine/recording.ts";
import type { Icons } from "./Icons.ts";
import type { RealmDef } from "../engine/boss.ts";
import type { AuraShow } from "./auraIcons.ts";

export interface MapPoint { x: number; y: number }

/** What a drag holds: the selected slot's spot, one member's own spot (mode "each"), or the entrance. */
export type Grip = "slot" | "entrance" | `member:${number}`;

/** One moment of the run as a map shows it. */
export interface MapMoment {
  recording: Recording | null;
  /** The place of the fight the map shows (BossModule.realms); absent: the room. */
  realm?: RealmDef | undefined;
  /** The timeline's moment (ms of the run), the recorded frame nearest it, and whether it plays. */
  t: number;
  frame: Frame | null;
  playing: boolean;
  selectedSlot: string | null;
  /** The selected slot's spot in the selected stage, when it has one to drag. */
  handle: MapPoint | null;
  /**
   * Whether the selected stage holds at this moment. When it does not, the bots follow another stage's
   * orders now and the handle is drawn faded and dashed: it shows where they go once the stage holds.
   */
  handleActive: boolean;
  /** With every member on its own spot (mode "each"): those spots, in member order, each a ring of its own. */
  members: readonly MapPoint[];
  /** The handle's anchor (the boss for a boss-relative spot): a line from it to the handle. */
  anchor: MapPoint | null;
  /** The playbook's entrance: the raid waits there in rows before the pull. */
  entrance: MapPoint | null;
  /** The selected slot's spot follows the entrance (the pull spot): a line from his spot towards it. */
  pullLine: boolean;
  /** The players' auras over their heads (the page's switch), or null when off. */
  auras: AuraShow | null;
  /** The adds' health over their heads (the page's switch), in this number format, or null when off. */
  addHealth: string | null;
}

export interface MapSurface {
  show(moment: MapMoment): void;
  /** A handle was dragged to a point (live), and let go. */
  onDrag: ((to: MapPoint, done: boolean, grip: Grip) => void) | undefined;
  /** A unit was clicked: its slot. */
  onPick: ((slot: string) => void) | undefined;
  /** The game's icons once loaded. */
  icons: Icons | undefined;
  /** The selection circles' radii (yd) by unit kind, once known. */
  selection: Record<string, (size: number) => number> | undefined;
  /** Shows these points (2D: the view's area). */
  fit(points: readonly MapPoint[]): void;
  draw(): void;
  /** The view is switched on or off (listeners and drawing). */
  activate(): void;
  deactivate(): void;
}
