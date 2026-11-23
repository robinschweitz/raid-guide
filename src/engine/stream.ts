// The engine's typed stream (docs/TRAINING-DESIGN.md §8, decision 8): what happened, in order. It is the
// run log, the replay, and later the client's only input. Every event carries the world time (ms).

import type { Vec } from "./geometry.ts";
import type { Hold, TraceItem } from "./rotation.ts";

export type StreamEvent =
  // `z`: the height, only when the unit has one (a flat room's events are as before).
  | { t: number; e: "spawn"; unit: number; name: string; kind: string; pos: Vec; z?: number; hp: number }
  | { t: number; e: "despawn"; unit: number }
  | { t: number; e: "move"; unit: number; to: Vec; z?: number; speed: number; target?: number }
  | { t: number; e: "stop"; unit: number; pos: Vec; z?: number }
  | { t: number; e: "face"; unit: number; facing: number }
  | { t: number; e: "cast"; unit: number; spell: number; target: number | null; ms: number }
  | { t: number; e: "spell"; unit: number; spell: number; target: number | null; at?: Vec }
  | { t: number; e: "aura"; unit: number; spell: number; on: boolean; source: number; stacks?: number }
  | { t: number; e: "interrupt"; unit: number; by: number; spell: number }
  /** `crit`: a critical hit; `resisted`: the points a partial resist took; `tick`: a periodic effect's tick (the spell runner's spells). */
  | { t: number; e: "damage"; source: number; unit: number; spell: number; amount: number; crit?: true; resisted?: number; tick?: true }
  /** A spell that missed its target (the spell runner's hit roll). */
  | { t: number; e: "miss"; source: number; unit: number; spell: number }
  | { t: number; e: "heal"; source: number; unit: number; spell: number; amount: number }
  /** A spell changed a unit's mana: a gain (SPELL_ENERGIZE, SPELL_PERIODIC_ENERGIZE) or, negative, a drain (Burnout). */
  | { t: number; e: "power"; source: number; unit: number; spell: number; amount: number }
  | { t: number; e: "death"; unit: number }
  | { t: number; e: "target"; unit: number; target: number | null }
  | { t: number; e: "combat"; on: boolean }
  | { t: number; e: "countdown"; left: number }
  /** The director's stage changed; null once the fight is over (no stage holds). */
  | { t: number; e: "stage"; stage: string | null }
  /**
   * A rotation's decision (casters.ts, rotation.ts decide) at `at` (exact ms; `t` is the step's): the chosen entry with
   * its cast, or none; `hold`: why the bot did not decide; `above`: the first reason of each entry above the chosen one.
   * One per cast; while it waits, one when the reasons change.
   */
  | { t: number; e: "decision"; unit: number; at: number; entry: string | null; spell?: number; target?: number; hold?: Hold; above: TraceItem[] }
  | { t: number; e: "say"; unit: number; text: number };

type WithoutTime<E> = E extends unknown ? Omit<E, "t"> : never;
export type StreamEventBody = WithoutTime<StreamEvent>;

/** The events of one kind, typed (for tests, checks and the replay). */
export function eventsOf<K extends StreamEvent["e"]>(events: readonly StreamEvent[], kind: K): Extract<StreamEvent, { e: K }>[] {
  return events.filter((event): event is Extract<StreamEvent, { e: K }> => event.e === kind);
}
