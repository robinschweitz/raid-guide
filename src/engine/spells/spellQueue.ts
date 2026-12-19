// AzerothCore's handlers for what a client sends (stage S2c2 Task 3), the server's side of clientInput.ts. Paths under
// .pb-build/src/server/game/: SH = Handlers/SpellHandler.cpp, PU = Entities/Player/PlayerUpdates.cpp, CH = Handlers/CombatHandler.cpp,
// U = Entities/Unit/Unit.cpp, S = Spells/Spell.cpp; WC = ../apps/worldserver/worldserver.conf.dist.
//
// The spell queue (SpellQueue.Enabled 1, SpellQueue.Window 400: WC l.2282–2294; S2b read the reference server's: 400):
// - HandleCastSpellOpcode (SH l.385–445): a request that cannot execute now (CanExecutePendingSpellCastRequest PU l.2366–2382) is
//   queued when CanRequestSpellCast allows it (PU l.2392–2415, SH l.434–445); else it goes on to Spell::prepare, whose checks
//   (castable.ts planCast) decide. A refusal is SMSG_CAST_FAILED: the stream's `castFailed`.
// - The branch for a front request being cancelled (SH l.419–431) is never taken: only ExecuteOrCancelSpellCastRequest(isCancel)
//   sets cancelInProgress (PU l.2417–2420), and its one caller passes false (PU l.2445). Not built.
// - ProcessSpellQueue (PU l.2431–2458) at each Player::Update (PU l.75): the front executes when it can, then the next. The runner
//   runs it at the first exact ms where the front can execute (runner.ts SPELL_QUEUE), not at the server's next update: the open
//   point the swings share (no latency, no update rate; multiplayer's stage).
// - HandleCancelCastOpcode (SH l.562–572) clears the queue, interrupts CURRENT_MELEE_SPELL, and a non-melee cast of that spell.
// - A death clears it (Player::setDeathState, Player.cpp l.1092–1093).
// Bots never queue: their casts are server-side (mod-playerbots' CastSpell), runner.ts requestCast with origin "bot".

import type { Unit, World } from "../types.ts";
import { isAttackable } from "../units.ts";
import { spellInfo, type SpellInfo } from "./data.ts";
import { casterState, type CasterState } from "./state.ts";
import { planCast, serverTarget, type Intent, type RefusalDetail } from "./castable.ts";
import { emit } from "../world.ts";
import { cancelCast, isChanneled } from "./cast.ts";
import { isPositiveSpell } from "./procs.ts";
import { castHooks } from "./hooks.ts";
import { removeAuraEntry } from "../combat.ts";
import { STANCE_SPELLS } from "../character/specs.ts";
import { startAttack, stopAttack } from "./swing.ts";

/** SpellQueue.Enabled (WC l.2283–2288, the reference server's 1) and SpellQueue.Window (WC l.2290–2294, 400 ms). */
export const SPELL_QUEUE_ENABLED = true;
export const SPELL_QUEUE_WINDOW = 400;

/** A queued request (PendingSpellCastRequest, Player.h l.1075–1083): its spell, the spell's Category (SpellInfo::GetCategory), the intent, when it came. */
export interface QueuedRequest { spell: number; category: number; intent: Intent; at: number }

/** Player::GetSpellCooldownDelay (Player.cpp l.16774–16778): the ms left of the spell's cooldown, 0 when none. */
const cooldownDelay = (state: CasterState, spell: SpellInfo, at: number): number => Math.max(0, (state.cooldowns[spell.id] ?? 0) - at);
/** GlobalCooldownMgr::GetGlobalCooldown (CharmInfo.cpp l.403–420): the ms left of the GCD of the spell's StartRecoveryCategory. */
const gcdDelay = (state: CasterState, spell: SpellInfo, at: number): number => Math.max(0, (state.gcd[spell.cast.gcdCategory] ?? 0) - at);
/**
 * A cast in CURRENT_GENERIC_SPELL with a cast time (IsNonMeleeSpellCast(false, true, true), U l.4049–4077: not a channel, not an
 * instant): the runner's `casting` without a channel. A channel is CURRENT_CHANNELED_SPELL, skipped (skipChanneled).
 */
const genericCast = (state: CasterState): CasterState["casting"] => (state.casting && !state.casting.channel ? state.casting : null);

/**
 * CanExecutePendingSpellCastRequest (PU l.2366–2382): no GCD of its category (HasGlobalCooldown, CharmInfo.cpp l.397–401), its
 * cooldown at most the window away, and no cast with a cast time under way (the loop over CURRENT_MELEE_SPELL and
 * CURRENT_GENERIC_SPELL asks IsNonMeleeSpellCast, which reads the generic slot only; no auto shot is built).
 */
export function canExecuteNow(state: CasterState, spell: SpellInfo, at: number): boolean {
  if (gcdDelay(state, spell, at) > 0) return false;
  if (cooldownDelay(state, spell, at) > SPELL_QUEUE_WINDOW) return false;
  return genericCast(state) === null;
}

/**
 * CanRequestSpellCast (PU l.2392–2415): the queue enabled; no queued request of the same Category (GetCastRequest PU l.2384–2390;
 * Category 0 is a category too, so two uncategorised spells do not queue together); the GCD and the cooldown at most the window
 * away; no spell in CURRENT_MELEE_SPELL or CURRENT_GENERIC_SPELL with more than the window left (GetCastTimeRemaining, Spell.h
 * l.566: m_timer; a next-swing spell has no cast time, so 0).
 */
export function canRequest(state: CasterState, spell: SpellInfo, at: number): boolean {
  if (!SPELL_QUEUE_ENABLED) return false;
  if (state.spellQueue.some((r) => r.category === spell.cast.category)) return false;
  if (gcdDelay(state, spell, at) > SPELL_QUEUE_WINDOW) return false;
  if (cooldownDelay(state, spell, at) > SPELL_QUEUE_WINDOW) return false;
  const cast = genericCast(state);
  return !(cast && cast.ends - at > SPELL_QUEUE_WINDOW);
}

/** The first ms from `at` on where the request can execute (canExecuteNow): the GCD's end, the cooldown's end − the window, a cast's end. */
export function executableAt(state: CasterState, spell: SpellInfo, at: number): number {
  const cast = genericCast(state);
  return Math.max(at, state.gcd[spell.cast.gcdCategory] ?? 0, (state.cooldowns[spell.id] ?? 0) - SPELL_QUEUE_WINDOW, cast ? cast.ends : 0);
}

/** A client's CMSG_CAST_SPELL at `at` (HandleCastSpellOpcode), handled by the runner at that ms (runner.ts requestCast, origin "client"). */
export function serverCastRequest(_world: World, unit: Unit, intent: Intent, at: number): void {
  stateOf(unit, `sends spell ${intent.spell}`).requests.push({ kind: "cast", intent, at, origin: "client" });
}

/** CMSG_CANCEL_CAST naming `spell` at `at` (HandleCancelCastOpcode SH l.562–572), handled by the runner at that ms. */
export function serverCancelCast(_world: World, unit: Unit, spell: number, at: number): void {
  stateOf(unit, "cancels a cast").requests.push({ kind: "cancel", spell, at });
}

/** CMSG_ATTACKSWING at `target` (HandleAttackSwingOpcode CH l.28–66), handled by the runner at that ms. */
export function serverAttack(_world: World, unit: Unit, target: number, at: number): void {
  stateOf(unit, "attacks").requests.push({ kind: "attack", target, at });
}

/** CMSG_ATTACKSTOP (HandleAttackStopOpcode CH l.68–71), handled by the runner at that ms. */
export function serverAttackStop(_world: World, unit: Unit, at: number): void {
  stateOf(unit, "stops attacking").requests.push({ kind: "stop", at });
}

function stateOf(unit: Unit, what: string): CasterState {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} ${what} but is not a caster (enableCaster)`);
  return state;
}

/** Spell::prepare of a request the runner begins (runner.ts startCast); false when it cannot begin. */
export type Begin = (intent: Intent, at: number) => boolean;

/** Spell::prepare for a client's request: planCast's refusal is SMSG_CAST_FAILED (Spell::SendCastResult), the stream's castFailed. */
function prepare(world: World, unit: Unit, sent: Intent, at: number, begin: Begin): void {
  const intent = serverTarget(world, unit, sent);
  // SMSG_CAST_FAILED carries the SpellCastResult (S l.4831–4840): the refusing check names it where our word stands for several (S7c2).
  const detail: RefusalDetail = {};
  const plan = planCast(world, unit, intent, at, detail);
  if (typeof plan === "string") {
    emit(world, { e: "castFailed", unit: unit.id, spell: intent.spell, reason: plan, ...(detail.result !== undefined ? { result: detail.result } : {}) });
    return;
  }
  if (!begin(intent, at)) throw new Error(`${unit.name}: spell ${intent.spell} passed planCast at ${at} but did not begin`);
}

/** HandleCastSpellOpcode at the request's ms (SH l.385–445): queued, or on to Spell::prepare. */
export function handleCastRequest(world: World, unit: Unit, state: CasterState, intent: Intent, at: number, begin: Begin): void {
  const spell = spellInfo(intent.spell);
  if (!canExecuteNow(state, spell, at) && canRequest(state, spell, at)) {
    state.spellQueue.push({ spell: spell.id, category: spell.cast.category, intent, at });
    return;
  }
  prepare(world, unit, intent, at, begin);
}

/** ProcessSpellQueue (PU l.2431–2458) at `at`: the front executes (HandleCastSpellOpcode again, SH l.434 now passes) while it can. */
export function processSpellQueue(world: World, unit: Unit, state: CasterState, at: number, begin: Begin): void {
  for (let front = state.spellQueue[0], first = true; front; front = state.spellQueue[0], first = false) {
    if (!canExecuteNow(state, spellInfo(front.spell), at)) {
      // The runner offers the front at executableAt; one it cannot execute there would be offered at that ms for ever.
      if (first) throw new Error(`${unit.name}: the queued spell ${front.spell} cannot execute at ${at} ms, where executableAt put it`);
      return;
    }
    state.spellQueue.shift();
    prepare(world, unit, front.intent, at, begin);
  }
}

/**
 * HandleCancelCastOpcode (SH l.562–572): the queue cleared; InterruptSpell(CURRENT_MELEE_SPELL), the next-swing slot emptied (its
 * cost is taken only when it swings, swing.ts stopAttack); a non-melee cast of that spell (IsNonMeleeSpellCast(false): a cast or a
 * channel) interrupted (InterruptNonMeleeSpells(false, spellId, false, true), U l.4079–4091: by that spell id).
 */
export function handleCancelCast(world: World, unit: Unit, state: CasterState, spell: number, at: number): void {
  state.spellQueue.length = 0;
  state.melee.next = null;
  if (state.casting?.spell === spell) cancelCast(world, unit, at);
}

/** SPELL_ATTR0_PASSIVE 0x40, SPELL_ATTR0_NO_AURA_CANCEL 0x80000000 (SharedDefines.h). */
const PASSIVE = 0x40, NO_AURA_CANCEL = 0x80000000;

/**
 * HandleCancelAuraOpcode (SH l.575–608): nothing for SPELL_ATTR0_NO_AURA_CANCEL (a presence, l.584–588); a channel of that spell interrupted
 * (InterruptSpell(CURRENT_CHANNELED_SPELL), l.591–597); nothing for a spell that is not positive or is passive (l.602–605); else
 * RemoveOwnedAura(spellId, any caster, AURA_REMOVE_BY_CANCEL) (l.608): a stance the sheet holds (specs.ts STANCE_SPELLS: a druid's form,
 * Shadowform) through stance.ts setStance to no form, every held aura of that spell on the unit with the cancel mode (Stealth, Ghost Wolf,
 * the aspects, Ice Block: the toggles, 17 Dec 2026). Another aura of the sheet (a self buff or a raid buff folded into it) is not built.
 */
export function handleCancelAura(world: World, unit: Unit, state: CasterState, spell: number, at: number): void {
  const info = spellInfo(spell);
  if ((info.attributes >>> 0) & NO_AURA_CANCEL) return;
  if (isChanneled(info)) {
    if (state.casting?.spell === spell && state.casting.channel === "casting") cancelCast(world, unit, at);
    return;
  }
  if (!isPositiveSpell(info) || info.attributes & PASSIVE) return;
  if (STANCE_SPELLS.has(spell) && unit.sheet?.auras.includes(spell)) {
    if (!castHooks.setStance) throw new Error(`spell ${spell}: stance.ts is not loaded (castHooks.setStance)`);
    castHooks.setStance(world, unit, 0, at);
    return;
  }
  if (unit.sheet?.auras.includes(spell)) throw new Error(`${unit.name}: the cancel of spell ${spell}, an aura of the sheet that is no stance (specs.ts STANCE_SPELLS), is not built`);
  for (const a of unit.auras.filter((x) => x.spell === spell)) removeAuraEntry(world, unit, a, "cancel", at);
}

/** CMSG_CANCEL_AURA naming `spell` at `at` (HandleCancelAuraOpcode SH l.576–610), handled by the runner at that ms. */
export function serverCancelAura(_world: World, unit: Unit, spell: number, at: number): void {
  stateOf(unit, "cancels an aura").requests.push({ kind: "cancelAura", spell, at });
}

/** HandleAttackSwingOpcode (CH l.28–66): no unit or not a valid attack target, nothing (SendMeleeAttackStop); else Unit::Attack. */
export function handleAttack(world: World, unit: Unit, target: number, at: number): void {
  const enemy = world.units[target];
  if (!enemy?.alive || !isAttackable(world, enemy)) return;
  startAttack(unit, target, at);
}

/** HandleAttackStopOpcode (CH l.68–71): Unit::AttackStop. */
export function handleAttackStop(unit: Unit): void {
  stopAttack(unit);
}
