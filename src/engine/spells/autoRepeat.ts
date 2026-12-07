// The ranged attack timer and Auto Shot (stage S8a1 Task 5, docs/superpowers/plans/2026-12-07-hunter-s8a1.md): Unit::_UpdateAutoRepeatSpell
// (U l.3822–3879) at exact ms, as swing.ts runs the melee timers. The held spell is CURRENT_AUTOREPEAT_SPELL (Spell::m_autoRepeat S l.705);
// it never casts itself (Spell::update S l.4588); each shot is a new TRIGGERED_FULL_MASK cast at its target (U l.3869–3870).
// autoRepeat.ts, cast.ts, castable.ts and swing.ts import each other's functions: read only inside functions (see swing.ts's head).

import type { Unit, World } from "../types.ts";
import type { AutoRepeat, CasterState } from "./state.ts";
import { ATTR, hasAttr, spellInfo } from "./data.ts";
import { castTriggered } from "./cast.ts";
import { checkAutoRepeat } from "./castable.ts";
import { swingTime } from "./swing.ts";

/** HUNTER_AUTOSHOOT (U l.3835). */
const HUNTER_AUTOSHOOT = 75;

/**
 * Spell::prepare of an auto-repeat spell (S l.705, l.3655–3656; SetCurrentCastedSpell U l.3969–3990): it takes CURRENT_AUTOREPEAT_SPELL, a new
 * one replacing the old; Auto Shot breaks nothing. m_AutoRepeatFirstCast is set (U l.3989). The wands' Shoot (its 500 ms delay and its
 * interrupts, U l.3838–3851) is not built.
 */
export function startAutoRepeat(state: CasterState, spell: number, target: number, at: number): void {
  if (spell !== HUNTER_AUTOSHOOT) throw new Error(`spell ${spell}: an auto-repeat spell other than Auto Shot (the wands' Shoot, U l.3838–3851) is not built`);
  state.autoRepeat = { spell, target, firstCast: true, retryAt: null };
  // The ranged timer counts down to 0 and stays there (Unit::Update U l.588–633, setAttackTimer at 0): a timer that ran out before
  // the start is ready at the start, not in the past.
  state.melee.ranged = Math.max(state.melee.ranged, at);
}

/** InterruptSpell(CURRENT_AUTOREPEAT_SPELL): the held spell goes. */
export function stopAutoRepeat(state: CasterState): void {
  state.autoRepeat = null;
}

/**
 * IsNonMeleeSpellCast(false, false, true, true) (U l.4049–4077) for Auto Shot: a cast or a channel under way blocks the shot unless its spell
 * carries SPELL_ATTR2_DO_NOT_RESET_COMBAT_TIMERS (l.4061, l.4069); the blocking cast's end, or null. A cast whose missile is in flight is
 * SPELL_STATE_DELAYED and blocks nothing (l.4056): the runner's cast has launched at its end.
 */
function blockedUntil(state: CasterState): number | null {
  const c = state.casting;
  if (!c || hasAttr(spellInfo(c.spell), ATTR.DO_NOT_RESET_COMBAT_TIMERS)) return null;
  return c.ends;
}

/**
 * The ms of the next update that may shoot, or null: alive, holding Auto Shot at a unit in the world; the ranged timer at 0 (isAttackReady,
 * Unit.h l.895); after a blocking cast's end (m_AutoRepeatFirstCast set again, U l.3843–3846; the cast's end runs first at the same ms, as
 * runner.ts's CAST_END comes before SWING [Q 7]); after a failed check, the engine's next step [Q 1]. A dead hunter shoots nothing (death
 * interrupts every current spell, InterruptNonMeleeSpells; the held spell stays here unused [I]).
 */
export function autoShotDue(world: World, unit: Unit, state: CasterState): number | null {
  const a = state.autoRepeat;
  if (!a || !unit.alive || !world.units[a.target]) return null;
  let at = state.melee.ranged;
  // A timer standing still under a channel (swing.ts holdRangedTimer) reaches 0 only after the channel: it is due then (releaseRangedTimer).
  const held = state.melee.rangedHeld;
  if (held !== undefined && at > held) return null;
  const blocked = blockedUntil(state);
  if (blocked !== null) { a.firstCast = true; at = Math.max(at, blocked); }
  if (a.retryAt !== null) at = Math.max(at, a.retryAt);
  return at;
}

/**
 * The update at `at` (U l.3853–3877): the held spell's CheckCast(true) (castable.ts checkAutoRepeat: the target, the strict range, the
 * minimum range); a failure leaves the timer and the held spell (Auto Shot is not interrupted, l.3858–3866) and checks again at the next
 * unit update, the engine's next step (`_UpdateAutoRepeatSpell` has no retry timer of its own: Fable, 6 Dec 2026 [Q 1]) [I]; else the shot
 * as a TRIGGERED_FULL_MASK cast at the target (its procs those of a ranged auto attack, S l.2322–2333, l.2371–2380: procs.ts classFlags)
 * and the ranged timer reset to int32(GetAttackTime × m_modAttackSpeedPct) (resetAttackTimer U l.769–772). The melee timers' reset
 * (l.3874–3877) moves nothing the runner keeps: the hunter has no melee swing (MELEE_SPECS).
 */
export function runAutoShot(world: World, unit: Unit, state: CasterState, at: number): void {
  const a: AutoRepeat = state.autoRepeat!;
  a.firstCast = false;
  if (checkAutoRepeat(world, unit, a.spell, a.target, at) !== null) { a.retryAt = at + world.step; return; }
  a.retryAt = null;
  // The timer resets right after the new Spell's prepare (l.3869–3873); the shot's own damage does not read it.
  castTriggered(world, unit, world.units[a.target]!, a.spell, at);
  state.melee.ranged = at + swingTime(unit, 2);
  // A shot under a channel that holds the timer (it was ready when the hold began): the new timer stands still from now.
  if (state.melee.rangedHeld !== undefined) state.melee.rangedHeld = at;
}
