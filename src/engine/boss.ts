// What a boss gives the training engine (docs/superpowers/specs/2026-11-21-boss-module-design.md §3):
// one module per boss under src/engine/bosses/<id>/, found by the playbook's `boss` id (World.boss),
// so the world stays plain data. It holds what the scenario and the director need; the reflexes,
// units, room and texts follow in plans B and C.

import type { System } from "./world.ts";
import type { Unit, World } from "./types.ts";
import type { Vec } from "./geometry.ts";
import type { Condition } from "./conditions.ts";

/** A phase trigger of this boss: a playbook phase whose `when` is `id` holds while `when` does. */
export interface TriggerDef {
  id: string;
  when: Condition;
  /** Switches at once (a cast, an aura), not after the director's latch of two ticks. */
  edge?: true;
  /** The phase's `lead` (s) when it names none, for conditions with `within: "lead"`. */
  lead?: number;
}

/** A start besides the engine's "pull" (Marrowgar: "storm", "spikes"). */
export interface StartDef {
  id: string;
  /** A trigger that holds through this start's countdown: the raid stands as that moment has it. */
  holds?: string;
}

export interface BossModule {
  /** The registry id: the playbook's `boss` and its file name (server/playbooks/<id>.json). */
  id: string;
  /** His spawn's facing (the room grows in plan B). */
  room: { facing: number };
  /** The script's spell vocabulary, by name. */
  spells: Readonly<Record<string, number>>;
  /** The AI's timer ids by name (boss.ai.timers), for `timer` conditions. */
  timers: Readonly<Record<string, number>>;
  /** Counts his script keeps, by name, for `counter` conditions. */
  counters: Readonly<Record<string, (world: World, boss: Unit) => number>>;
  /** His phase triggers; the engine's own are normal, countdown and pull. */
  triggers: readonly TriggerDef[];
  spawn(world: World, at: Vec, facing: number): Unit;
  /** The pull: he enters combat with `by`; the run's start (world.run.start) picks the start recipe. */
  engage(world: World, boss: Unit, by: Unit): void;
  /** His systems: `ai` runs before the bots, `effects` after the abilities (the order the engine had). */
  systems: { ai: readonly System[]; effects: readonly System[] };
  starts: readonly StartDef[];
}
