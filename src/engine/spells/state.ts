// The spell runner's per-caster state (stage S1), plain data in unit.ai.caster: shared by runner.ts, cast.ts and
// procs.ts without importing each other's loops.

import type { Unit } from "../types.ts";
import type { CastContext } from "./mods.ts";

/** A spell on its way: the launch's rolls and its damage after done and taken (S l.8696–8770), and its cast's context. */
export interface Missile { spell: number; target: number; launched: number; lands: number; miss: boolean; damage: number; crit: boolean; ctx: CastContext }

/**
 * A cast waiting on the caster's event queue (Unit::m_Events, a BasicEvent such as AuraMunchingQueue U l.15896–15933).
 * `trigger`: the triggering aura entry (its holder, mods.ts auraKey and effect index), which AuraMunchingQueue looks for again when it
 * runs and forgets when it is gone (U l.15907–15917); without it `triggeredBy` is kept as it is.
 */
export interface Queued { at: number; spell: number; target: number; amounts?: Record<number, number>; triggeredBy?: number; trigger?: { holder: number; key: string; effect: number } }

export interface CasterState {
  /** The GCD's end by StartRecoveryCategory (GlobalCooldownMgr, CharmInfo.cpp l.397–427). */
  gcd: Record<number, number>;
  /** The cooldowns' ends by spell. */
  cooldowns: Record<number, number>;
  /**
   * The cast under way: its spell, target, start and end (exact ms), the cost taken at its start, its context. A channel
   * is in Spell's PREPARING state until its first spell update casts it (`ends` is then that update), and in CASTING
   * while it channels (`ends` is the channel's end). See runner.ts.
   */
  casting: { spell: number; target: number; started: number; ends: number; cost: number; ctx: CastContext; channel?: "preparing" | "casting" } | null;
  /** When to ask the decider next (exact ms). */
  readyAt: number;
  missiles: Missile[];
  /** The delayed casts (Task 4). */
  queue: Queued[];
  /**
   * The caster's event clock (EventProcessor::m_time) at world time 0. It is the sum of the player's update diffs
   * (WorldObject::Update Object.cpp l.1079), which run while the player is in a map (Map::Update Map.cpp l.444–454):
   * from login, stopped during a far teleport, not counted from the unit's creation. 0 here is our own choice (the clock
   * starts with the world); S1b2 measures the real phase from a capture. A queue slot (cast.ts queueTime) is a multiple
   * of its delay on this clock, so the phase decides which crits munch.
   */
  eventOffset: number;
  /** The last mana spend (the five-second rule, exact ms); the last regeneration and its fraction. */
  lastSpend: number;
  regenAt: number;
  regenFraction: number;
  /** Every launch and landing, for tests and the meter (S1d). */
  log: { spell: number; launched: number; landed: number; miss: boolean }[];
}

/** The runner's state of a unit, if it is enabled. */
export const casterState = (unit: Unit): CasterState | undefined => unit.ai.caster as CasterState | undefined;
