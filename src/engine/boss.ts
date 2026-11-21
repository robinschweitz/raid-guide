// What a boss gives the training engine (docs/superpowers/specs/2026-11-21-boss-module-design.md §3):
// one module per boss under src/engine/bosses/<id>/, found by the playbook's `boss` id (World.boss),
// so the world stays plain data. It holds what the scenario and the director need; the reflexes,
// units, room and texts follow in plans B and C.

import type { System } from "./world.ts";
import type { Role, Unit, World } from "./types.ts";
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

/** Burning ground now: a circle a bot steps out of ("avoid aoe") and walks around. */
export interface Zone {
  /** The unit (or object) that burns, for a stable identity. */
  id: number;
  pos: Vec;
  /** Its facing: the side a bot steps to when it stands exactly in the middle. */
  facing: number;
  /** Where it hurts (yd from the middle). */
  radius: number;
  /** The spell that hurts there (the views draw its area kit). */
  spell: number;
}

/** A unit running at another (a charge, a hunting add); `key` changes with each new pursuit. */
export interface Pursuit {
  key: number;
  source: number;
  target: number;
}

/** The bodies' default kill order before the boss: the nearest living unit of this kind in reach, for these roles. */
export interface TargetRule {
  unit: string;
  roles: readonly Role[];
}

/** A playbook rule kind as an engine rule. `reach`: into reach of the nearest such unit out of reach from the stage spot. */
export interface MechanicDef {
  rule: "reach";
  unit: string;
}

/** A reaction a placement can name: the capability the engine runs when a pursuit aims at the bot. */
export interface ReactionDef {
  capability: "disengage";
  on: "pursuit";
}

/** A creature kind of the fight (the key is Unit.kind). */
export interface UnitDef {
  /** creature_template entry. */
  entry: number;
  /** creature_template_model's display; none for an invisible trigger (nothing is drawn). */
  display?: number;
  /** A creature the raid fights: it keeps a threat list and takes the abilities' and bots' hits. */
  attackable: boolean;
  /** Still drawn once dead (a boss lies dead; a spike is gone). */
  staysDead: boolean;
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
  /** His creatures by Unit.kind ("player" is the engine's own). */
  units: Readonly<Record<string, UnitDef>>;
  /** The AI's timer ids by name (boss.ai.timers), for `timer` conditions. */
  timers: Readonly<Record<string, number>>;
  /** Counts his script keeps, by name, for `counter` conditions. */
  counters: Readonly<Record<string, (world: World, boss: Unit) => number>>;
  /** His phase triggers; the engine's own are normal, countdown and pull. */
  triggers: readonly TriggerDef[];
  /** Burning ground now. */
  zones(world: World): Zone[];
  /** Who is being run at now. */
  pursuits(world: World): Pursuit[];
  /** Auras whose holder cannot act (its bot does nothing). */
  incapacitating: readonly number[];
  /** The bodies' default kill order before the boss. */
  targets: readonly TargetRule[];
  /** The playbook's rule kinds this boss offers, by name. */
  mechanics: Readonly<Record<string, MechanicDef>>;
  /** The reactions a placement may name, by name. */
  reactions: Readonly<Record<string, ReactionDef>>;
  /** While this holds, a tank does not walk him back to his spot (a placement's holdBoss). */
  holdBlocked?: Condition;
  spawn(world: World, at: Vec, facing: number): Unit;
  /** The pull: he enters combat with `by`; the run's start (world.run.start) picks the start recipe. */
  engage(world: World, boss: Unit, by: Unit): void;
  /** His systems: `ai` runs before the bots, `effects` after the abilities (the order the engine had). */
  systems: { ai: readonly System[]; effects: readonly System[] };
  starts: readonly StartDef[];
}
