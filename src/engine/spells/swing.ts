// The swing timer and the next-melee slot (stage S2a1, docs/superpowers/specs/2026-11-23-blood-dk-s2-design.md "Melee"):
// each hand's m_attackTimer as the exact ms it reaches 0, the swing in Player::Update (PU l.158–225), the reset at a
// cast's end (S l.4095–4106, l.4179–4196), CURRENT_MELEE_SPELL (U l.2814–2840). The runner runs the swings at their exact
// ms; a server swings at its first update past them, dropping the overshoot (U l.769–772), so S2b compares within one
// update.
// swing.ts, cast.ts and castable.ts import each other's functions: function declarations read only inside functions,
// which ES modules bind before any of the files runs.

import type { Aura, Unit, World } from "../types.ts";
import { isMeleeSpec as meleeSpec } from "../character/specs.ts";
import { ATTR, AURA_EFFECTS, hasAttr, recordOf, spellInfo, type SpellInfo } from "./data.ts";
import { auraEffectsOf, hasteFactor, heldAmount, holdsControl, isAffected, moduleCombatSpeed, type CastContext } from "./mods.ts";
import { auraHooks } from "./hooks.ts";
import type { CasterState } from "./state.ts";
import { checkHeldMeleeStats, checkHeldRangedStats, creatureOf, hasInArc, swing, weaponOfHand, withinMeleeRange, type AttackType, type Hand } from "./melee.ts";
import { distSq, launch } from "./cast.ts";
import { checkNextMelee, NO_POWER } from "./castable.ts";
import { groupRule, groupsOf, handlerApplied, isMember, STACK_RULE, type GroupedEffect } from "./stacking.ts";
import { ownerAttacked, petMeleeReach } from "../petAI.ts";
import { controlledOf } from "../pet.ts";
import { AURA_INTERRUPT, removeAurasWithInterruptFlags } from "./auras.ts";
import { ownBoundingRadius } from "./scale.ts";
import { forgetExtraAttackSpell } from "./extraAttacks.ts";

const f = Math.fround;

/** SPELL_INTERRUPT_FLAG_INTERRUPT (SpellDefines.h l.37); SPELL_AURA_IGNORE_MELEE_RESET (SAD l.335); MIN_MELEE_REACH (ObjectDefines.h l.46). */
const INTERRUPT_FLAG_INTERRUPT = 0x8, IGNORE_MELEE_RESET = 272, MIN_MELEE_REACH = 2;

/** The spell in CURRENT_MELEE_SPELL: its target, its cost as computed at its prepare (m_powerCost, taken in Spell::_cast's TakePower) and its cast's context. */
export interface NextMelee { spell: number; target: number; cost: number; ctx: CastContext }

/** A unit's melee (in CasterState.melee). */
export interface MeleeState {
  /** The unit it attacks (UNIT_STATE_MELEE_ATTACKING, Unit::m_attacking), or null. */
  target: number | null;
  /** When each hand's timer reaches 0, exact ms; `off` null without an off-hand weapon. */
  main: number;
  off: number | null;
  /**
   * The earliest ms a swing may come: after a cast's end (UNIT_STATE_CASTING blocks it, PU l.158) and the attack's start;
   * the off hand's one ms after a main-hand swing (it swings in a later update, PU l.211–212).
   */
  resume: number;
  offResume: number;
  /** CURRENT_MELEE_SPELL. */
  next: NextMelee | null;
  /** When the ranged timer (m_attackTimer[RANGED_ATTACK]) reaches 0, exact ms (autoRepeat.ts; S8a1 Task 5). */
  ranged: number;
  /** A runner without a melee spec swinging under a charm (startAttack's `charm`, charmed runners Task 6); absent otherwise. */
  charmed?: true;
  /**
   * While a channel of SPELL_ATTR2_DO_NOT_RESET_COMBAT_TIMERS is active (Unit::Update's suspendRangedAttackTimer, U l.592–633; Volley, S8a2
   * Task 13): the ms from which the ranged timer stands still (holdRangedTimer); absent otherwise.
   */
  rangedHeld?: number;
  /**
   * While a player casts a spell of SPELL_ATTR2_DO_NOT_RESET_COMBAT_TIMERS (Unit::Update's suspendAttackTimer, U l.592–624: the spell in
   * m_currentSpells under UNIT_STATE_CASTING): the ms from which the melee timers stand still (holdMeleeTimers); absent otherwise.
   */
  meleeHeld?: number;
}

/**
 * The clock a hand's timer runs on at `at`: the ms its suspension began while it stands still (meleeHeld for the melee hands, rangedHeld for
 * the ranged one), else `at`. Its remaining time (getAttackTimer, m_attackTimer) is the timer less this clock: Unit::Update does not count a
 * suspended timer down (U l.613–632), so what reads or rescales it meanwhile (ApplyAttackTimePercentMod U l.13138–13151, parry haste
 * U l.2044–2075) sees the value frozen at the suspension's start.
 */
export function timerClock(melee: MeleeState, hand: AttackType, at: number): number {
  return (hand === 2 ? melee.rangedHeld : melee.meleeHeld) ?? at;
}

/** The timers at 0 (U l.367–369): a fresh attack's main hand swings at once (isAttackReady, Unit.h l.895: timer ≤ 0). */
export function initMelee(unit: Unit, at: number): MeleeState {
  return { target: null, main: at, off: unit.sheet?.offHand ? at : null, resume: at, offResume: at, next: null, ranged: at };
}

const isMeleeSpec = (unit: Unit): boolean => meleeSpec(unit.cls, unit.role);
/**
 * Whether the runner keeps the unit's melee timers: a melee spec's, and a pet's (S8a2 Task 4: its BASE_ATTACK timer, the white swing of
 * UnitAI::DoMeleeAttackIfReady, UnitAI.cpp l.41–70).
 */
const runsMeleeTimer = (unit: Unit): boolean => isMeleeSpec(unit) || unit.kind === "pet" || !!stateOf(unit)?.melee.charmed;
/**
 * Whether the runner keeps the unit's ranged timer (S8a1 Task 5): a hunter with a ranged weapon, the one class whose auto-repeat spell is
 * built (autoRepeat.ts: Auto Shot). The server keeps every unit's ranged timer; nobody else's is ever read.
 */
export const runsRangedTimer = (unit: Unit): boolean => unit.cls === "hunter" && !!unit.sheet?.ranged;
const stateOf = (unit: Unit): CasterState | undefined => unit.ai.caster as CasterState | undefined;

/**
 * Unit::Attack (U l.7109–7262) with melee: it attacks `target` from `at`; the main hand's timer keeps its value. A new
 * attack (not attacking before, l.7162) with an off-hand weapon puts the off hand's timer at least at the main hand's +
 * int32(CalculatePct(UNIT_FIELD_BASEATTACKTIME, 50)) (l.7254–7257; the field is the main hand's float). A switch from
 * another target interrupts CURRENT_MELEE_SPELL (l.7187): the slot empties. Only a melee spec.
 */
export function startAttack(unit: Unit, target: number, at: number, opts: { charm?: true } = {}): void {
  // Unit::Attack is any unit's (U l.7109–7262); a charmed player of any class attacks (Player::UpdateCharmedAI PU l.2072): `charm` lets a
  // runner without a melee spec swing while it is charmed (charmed runners Task 6). Its timers run from then on (runsMeleeTimer: the
  // casts' resets before, S l.4179–4196, are not kept for a unit without a swing [I]: its first swing is ready at once).
  if (!opts.charm && !runsMeleeTimer(unit)) throw new Error(`${unit.name} (${unit.cls}:${unit.role}) is not a melee spec (specs.ts MELEE_SPECS) nor a pet`);
  const state = stateOf(unit);
  if (!state) throw new Error(`${unit.name} attacks but is not a caster (enableCaster)`);
  if (opts.charm && !runsMeleeTimer(unit)) {
    state.melee.charmed = true;
    state.melee.main = Math.max(state.melee.main, at);
    if (state.melee.off !== null) state.melee.off = Math.max(state.melee.off, at);
  }
  const m = state.melee;
  if (m.target === null && m.off !== null) {
    // The timers' values (getAttackTimer) on their clock: frozen while a cast holds them (timerClock).
    const clock = timerClock(m, 0, at);
    const left = (t: number): number => Math.max(0, t - clock);
    const delay = Math.trunc(f(f(weaponOfHand(unit, 0).baseAttackTime * 50) / 100));
    m.off = clock + Math.max(left(m.off), left(m.main) + delay);
  }
  if (m.target !== null && m.target !== target) m.next = null;
  m.target = target;
  m.resume = Math.max(m.resume, at);
}

/**
 * Unit::AttackStop (U l.7270–7300): no more swings, and InterruptSpell(CURRENT_MELEE_SPELL) (l.7284) empties the slot. The
 * spell waits in SPELL_STATE_PREPARING, whose Spell::cancel undoes no GCD (CancelGlobalCooldown only for
 * CURRENT_GENERIC_SPELL, S l.9323) and no cost (taken in _cast).
 */
export function stopAttack(unit: Unit): void {
  const state = stateOf(unit);
  if (state) { state.melee.target = null; state.melee.next = null; delete state.melee.charmed; }
}

/** SPELL_AURA_MOD_MELEE_HASTE 138, MOD_MELEE_RANGED_HASTE 192 (both hands), MELEE_SLOW 193 and 252 (HandleModCombatSpeedPct) (SAD l.201, 255–256, 315; SAE l.4794–4857). */
const MELEE_HASTE = 138, MELEE_RANGED_HASTE = 192, MELEE_SLOW = 193, COMBAT_SPEED_252 = 252;
/** A spell in an exclusive same-effect group (rule 3, from spell_group: stacking.ts). Icy Talons 58578 has none (S5a1's export). */
const inSameEffectGroup = (spell: number): boolean => groupsOf(spell).some((g) => groupRule(g) === STACK_RULE.EXCLUSIVE_SAME_EFFECT);

/**
 * A held MOD_MELEE_HASTE aura in a rule-3 group (Frost Fever 55095's slow, group 1059, on a charmed player through Pestilence: charmed
 * runners Task 7) reads HandleModMeleeSpeedPct's group value (GetHighestExclusiveSameEffectSpellGroupValue, SAE l.4840–4857, U
 * l.4333–4355) over every MOD_MELEE_HASTE effect the unit holds: the held auras' through stacking.ts handlerApplied (attackSpeedOf). A
 * sheet aura of that type in the same group would take part too, and its share is already in the sheet's numbers: not built (an error).
 */
function checkSheetGroups(unit: Unit, spell: number): void {
  for (const id of unit.sheet?.auras ?? []) {
    if (!recordOf(id)?.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === MELEE_HASTE)) continue;
    if (groupsOf(spell).some((g) => groupRule(g) === STACK_RULE.EXCLUSIVE_SAME_EFFECT && isMember(id, g)))
      throw new Error(`${unit.name}: held haste aura ${spell} shares an exclusive same-effect group with the sheet's aura ${id} (SAE l.4849–4851): not built`);
  }
}

/** MOD_RANGED_HASTE 140, RANGED_AMMO_HASTE 141, HASTE_RANGED 218 (SAD; SAE l.4860–4881): the ranged attack time's only. */
const RANGED_HASTE = 140, RANGED_AMMO_HASTE = 141, HASTE_RANGED = 218;
/**
 * The held haste auras each attack type's time takes (SAE l.4794–4881): 138 and 192 on the hands; 192, 140, 141 and 218 on the ranged one;
 * MELEE_SLOW 193 on all three (HandleModCombatSpeedPct SAE l.4805–4828; Judgements of the Pure 54153, the Holy Paladin, 11 Dec 2026).
 */
const isHaste = (aura: number, hand: AttackType = 0): boolean => aura === MELEE_SLOW ||
  (hand === 2 ? aura === MELEE_RANGED_HASTE || aura === RANGED_HASTE || aura === RANGED_AMMO_HASTE || aura === HASTE_RANGED : aura === MELEE_HASTE || aura === MELEE_RANGED_HASTE);

/**
 * The hand's UNIT_FIELD_BASEATTACKTIME and m_modAttackSpeedPct with the held haste auras applied in the order held
 * (ApplyAttackTimePercentMod U l.13136–13152 with ApplyPercentModFloatVar U l.13129–13132): from the sheet's field and
 * percent (its passive auras and rating), a positive amount × 100 / (100 + v), a negative one × (100 − v) / 100 (−v
 * applied, l.13145–13148). The server applies and removes each as it comes, so after a removal its floats can differ from
 * this recomputation by an ulp (a swing by 1 ms; S2b measures it). 252 held is not built (an error); a held
 * MOD_MELEE_HASTE in an exclusive same-effect group counts through its group value (checkSheetGroups). `without`: an aura left out (the state before
 * it came); `extra`: an aura added at the end (the state before it went).
 */
export function attackSpeedOf(unit: Unit, hand: AttackType, without?: Aura, extra?: Aura): { field: number; pct: number } {
  const w = weaponOfHand(unit, hand);
  let field = f(w.baseAttackTime), pct = f(w.speedPct);
  const held: GroupedEffect[] = [];
  for (const aura of extra ? [...unit.auras, extra] : unit.auras) {
    if (aura === without) continue;
    for (const e of recordOf(aura.spell)?.effects ?? []) {
      if (!AURA_EFFECTS.has(e.effect)) continue;
      if (e.aura === COMBAT_SPEED_252) throw new Error(`${unit.name} holds aura ${aura.spell} (type ${e.aura}): its attack speed change (HandleModCombatSpeedPct SAE l.4806–4828) is not built`);
      if (!isHaste(e.aura, hand)) continue;
      if (e.aura === MELEE_HASTE && inSameEffectGroup(aura.spell)) checkSheetGroups(unit, aura.spell);
      held.push({ spell: aura.spell, aura: e.aura, misc: e.misc, amount: heldAmount(aura, e) });
    }
  }
  // HandleModMeleeSpeedPct's group value (SAE l.4840–4857) for MOD_MELEE_HASTE and HandleModCombatSpeedPct's (l.4811–4821) for MELEE_SLOW,
  // in the order held; the others as they are.
  const applied = new Set([...handlerApplied(held.filter((e) => e.aura === MELEE_HASTE), false, true), ...handlerApplied(held.filter((e) => e.aura === MELEE_SLOW), false, true),
    ...held.filter((e) => e.aura !== MELEE_HASTE && e.aura !== MELEE_SLOW)]);
  for (const e of held) {
    if (!applied.has(e)) continue;
    const by = hasteFactor(e.amount);
    field = f(field * by); pct = f(pct * by);
  }
  for (const aura of extra ? [...unit.auras, extra] : unit.auras) {
    const v = aura === without ? 0 : moduleCombatSpeed(aura);
    if (v !== 0) { const by = hasteFactor(v); field = f(field * by); pct = f(pct * by); }
  }
  return { field, pct };
}

/** GetAttackTime (Unit.h l.923–927): uint32 of the field over the percent. */
const attackTimeOf = (s: { field: number; pct: number }): number => Math.trunc(f(s.field / s.pct));

/**
 * The hand's swing time (resetAttackTimer U l.769–772): int32(GetAttackTime × m_modAttackSpeedPct), with the held haste
 * (attackSpeedOf). Without any it is the sheet's `swing`, computed the same way.
 */
function swingOf(unit: Unit, hand: AttackType): number {
  if (hand === 2) checkHeldRangedStats(unit); else checkHeldMeleeStats(unit);
  const s = attackSpeedOf(unit, hand);
  return Math.trunc(f(attackTimeOf(s) * s.pct));
}
/** swingOf, for the tests. */
export const swingTime = swingOf;
/**
 * Unit::GetAttackTime (Unit.h l.923–927) of the hand: the field over m_modAttackSpeedPct, which is the attack time without the
 * haste (both carry each haste aura alike, ApplyAttackTimePercentMod U l.13141–13149); parry haste reads it (melee.ts parryHaste).
 */
export function getAttackTime(unit: Unit, hand: AttackType): number {
  // A player without a ranged weapon (a paladin's libram slot): Player::SetRegularAttackTime sets BASE_ATTACK_TIME, 2000 (Player.cpp
  // l.5494, Unit.h l.43), and the haste multiplies the field and the percent alike, so GetAttackTime stays 2000. A PPM proc of his reads it
  // when a ranged-weapon spell hits him (13 Dec 2026: the bot hunter's Misdirection on Durgur, procs.ts ppmChance). His ranged swing is not built.
  if (hand === 2 && unit.kind === "player" && !unit.sheet?.ranged) return 2000;
  if (hand === 2) checkHeldRangedStats(unit); else checkHeldMeleeStats(unit);
  return attackTimeOf(attackSpeedOf(unit, hand));
}

/**
 * ApplyAttackTimePercentMod's timer (U l.13138–13151) when a haste aura comes or goes at `at`: each hand's remaining timer
 * keeps its share, uint32(GetAttackTime × newPct × max(timer, 0) / (GetAttackTime_old × oldPct)). Called through hooks.ts
 * auraHooks.changed for a runner melee unit; nothing for any other unit or aura. 138 and 192 change the main and the off
 * hand (SAE l.4794–4804, l.4842–4857; 192's ranged hand is not built: the runner has none).
 */
export function rescaleOnHaste(_world: World, unit: Unit, aura: Aura, applied: boolean, at: number): void {
  const state = stateOf(unit);
  if (!state) return;
  // The ranged timer (hand 2) for a unit that runs one (runsRangedTimer: S8a1 Task 5), its own haste auras (192, 140, 141, 218).
  const hands: AttackType[] = [...(runsMeleeTimer(unit) ? [0, 1] as const : []), ...(runsRangedTimer(unit) ? [2] as const : [])];
  for (const hand of hands) {
    if (!recordOf(aura.spell)?.effects.some((e) => AURA_EFFECTS.has(e.effect) && isHaste(e.aura, hand))) continue;
    const timer = hand === 0 ? state.melee.main : hand === 1 ? state.melee.off : state.melee.ranged;
    if (timer === null) continue;
    const now = attackSpeedOf(unit, hand), before = applied ? attackSpeedOf(unit, hand, aura) : attackSpeedOf(unit, hand, undefined, aura);
    const clock = timerClock(state.melee, hand, at);
    const remaining = f(f(Math.max(timer - clock, 0)) / f(attackTimeOf(before) * before.pct));
    const next = clock + Math.trunc(f(f(attackTimeOf(now) * now.pct) * remaining));
    if (hand === 0) state.melee.main = next; else if (hand === 1) state.melee.off = next; else state.melee.ranged = next;
  }
}
auraHooks.on(rescaleOnHaste);

/**
 * ApplyAttackTimePercentMod's timer (U l.13138–13151) when the sheet's haste moves: a received buff that came or went (character/received.ts
 * setReceived) changes the hand's field and m_modAttackSpeedPct as its handler does (HandleModMeleeSpeedPct SAE l.4840–4857,
 * HandleModCombatSpeedPct l.4806–4828), and each hand's remaining timer keeps its share. `swap` puts the new sheet in place; nothing for a
 * unit that is not a runner melee unit. The server applies each aura on its own; the ratio of the two sheets can differ by an ulp.
 */
export function rescaleOnSheet(unit: Unit, swap: () => void, at: number): void {
  const state = stateOf(unit);
  if (!state || (!runsMeleeTimer(unit) && !runsRangedTimer(unit))) { swap(); return; }
  // The melee hands for a melee spec; the ranged timer for a unit that runs one (S8a1 Task 5).
  const timerOf = (h: AttackType): number | null => (h === 0 ? state.melee.main : h === 1 ? state.melee.off : state.melee.ranged);
  const hands = ([...(runsMeleeTimer(unit) ? [0, 1] as const : []), ...(runsRangedTimer(unit) ? [2] as const : [])] as AttackType[]).filter((h) => timerOf(h) !== null);
  const before = hands.map((h) => attackSpeedOf(unit, h));
  swap();
  hands.forEach((hand, n) => {
    const timer = timerOf(hand)!;
    const was = before[n]!, now = attackSpeedOf(unit, hand);
    if (was.field === now.field && was.pct === now.pct) return;
    const clock = timerClock(state.melee, hand, at);
    const remaining = f(f(Math.max(timer - clock, 0)) / f(attackTimeOf(was) * was.pct));
    const next = clock + Math.trunc(f(f(attackTimeOf(now) * now.pct) * remaining));
    if (hand === 0) state.melee.main = next; else if (hand === 1) state.melee.off = next; else state.melee.ranged = next;
  });
}

/** The hand that swings next and when, or null: attacking a living unit, alive, not casting (PU l.158). */
export function swingDue(world: World, unit: Unit, state: CasterState): { at: number; hand: Hand } | null {
  const m = state.melee;
  if (!unit.alive || m.target === null || state.casting || !world.units[m.target]?.alive) return null;
  const main = Math.max(m.main, m.resume);
  const off = m.off === null ? Infinity : Math.max(m.off, m.resume, m.offResume);
  return off < main ? { at: off, hand: 1 } : { at: main, hand: 0 };
}

/**
 * Unit::IsWithinBoundaryRadius (U l.828–836): the exact 3D distance (IsInDist, Position.h l.226–229: no object sizes)
 * below max(the victim's UNIT_FIELD_BOUNDINGRADIUS, MIN_MELEE_REACH); a player victim's is his scale × DEFAULT_WORLD_OBJECT_SIZE
 * (Player::SetObjectScale Player.h l.1103; spells/scale.ts; charmed runners Task 6), a pet's, guardian's and totem's by scale.ts too.
 */
export function withinBoundaryRadius(world: World, unit: Unit, victim: Unit): boolean {
  const bounding = ownBoundingRadius(victim) ?? f(creatureOf(world, victim).boundingRadius);
  const r = f(Math.max(bounding, MIN_MELEE_REACH));
  return distSq(unit, victim) < f(r * r);
}

/**
 * Player::Update's melee for the hand due at `at` (PU l.158–225):
 * - out of melee range its timer is 100 ms (l.177–184, l.215–216);
 * - outside 120° in front, unless within the victim's boundary radius, the main hand's timer is 100 ms, for either hand
 *   (l.186–193, l.217–218), so a failing off hand tries again in the next ms;
 * - else AttackerStateUpdate, and the hand's timer reset; after the main hand the off hand waits for a later update
 *   (l.211–212).
 */
export function runSwing(world: World, unit: Unit, state: CasterState, hand: Hand, at: number): void {
  const m = state.melee;
  const victim = world.units[m.target!]!;
  if (unit.kind === "pet") { runPetSwing(world, unit, state, victim, at); return; }
  if (!withinMeleeRange(unit, victim)) {
    if (hand === 0) m.main = at + 100; else m.off = at + 100;
    return;
  }
  if (!withinBoundaryRadius(world, unit, victim) && !hasInArc(unit, victim, (2 * Math.PI) / 3)) {
    m.main = at + 100;
    if (hand === 1) m.offResume = at + 1;
    return;
  }
  attackerStateUpdate(world, unit, state, victim, hand, at);
  if (hand === 0) { m.main = at + swingOf(unit, 0); m.offResume = at + 1; }
  else m.off = at + swingOf(unit, 1);
}

/**
 * A pet's white swing: UnitAI::DoMeleeAttackIfReady (UnitAI.cpp l.41–70), called from PetAI::UpdateAI (PAI l.97): within melee range, an
 * attack timer that is ready swings (AttackerStateUpdate) and is reset; no facing test (a creature turns to its victim). Out of range the
 * timer stays ready and the pet swings at an update in range: the next step here ([I]: the server's AI update, every world tick).
 * PetAI::_doMeleeAttack (PAI l.92–98) asks _canMeleeAttack first (petAI.ts petMeleeReach: a caster pet without the mana for its bolt does
 * not swing), and DoMeleeAttackIfReady returns while a cast prevents actions (IsActionPreventedByCasting, UnitAI.cpp l.43–44, U l.4142–4160:
 * a cast in progress; the Water Elemental's 2.5 s Waterbolt): the timer stays ready alike.
 */
function runPetSwing(world: World, unit: Unit, state: CasterState, victim: Unit, at: number): void {
  const m = state.melee;
  // PetAI::_doMeleeAttack (PAI l.91–98): an Imp without the mana for its Firebolt does not swing (petAI.ts petMeleeReach).
  if (state.casting || !withinMeleeRange(unit, victim) || !petMeleeReach(unit).melee) { m.main = at + world.step; return; }
  attackerStateUpdate(world, unit, state, victim, 0, at);
  m.main = at + swingOf(unit, 0);
}

/**
 * AttackerStateUpdate (U l.2767–2874): on the main hand, the slot's spell in place of the white hit after its
 * CheckCast(false); short of power (SPELL_FAILED_NO_POWER: runes, runic power or mana, castable.ts NO_POWER) the white hit anyway, any other failure no swing (l.2814–2840); else the white swing.
 * The slot is emptied either way (finish, or cast(true)).
 */
function attackerStateUpdate(world: World, unit: Unit, state: CasterState, victim: Unit, hand: Hand, at: number): void {
  // UNIT_STATE_LOST_CONTROL (U l.2776–2779): a stunned, confused or fleeing unit swings nothing; Player::Update still resets the hand's timer
  // (PU l.201–202), so the swing is lost; the slot's next-melee spell stays (charmed runners Task 11). A fear stops the attack before
  // (SetControlled FLEEING, U l.14014–14017): a stun is what reaches here.
  if (holdsControl(unit)) return;
  // RemoveAurasWithInterruptFlags(AURA_INTERRUPT_FLAG_MELEE_ATTACK) (U l.2791; the Combat Rogue's Stealth 1784 and Vanish 26888, 17 Dec 2026).
  removeAurasWithInterruptFlags(world, unit, AURA_INTERRUPT.MELEE_ATTACK, at);
  // A player's melee swing tells his pets and guardians (m_Controlled; PetAI::OwnerAttacked, U l.2796–2804; petAI.ts, S8a2 Task 6).
  if (unit.kind === "player" && controlledOf(world, unit).length > 0) ownerAttacked(world, unit, victim, at);
  // A swing that is not extra forgets the last extra attack spell (U l.2806–2809; extraAttacks.ts).
  forgetExtraAttackSpell(unit);
  const next = hand === 0 ? state.melee.next : null;
  if (next) {
    state.melee.next = null;
    const refusal = checkNextMelee(world, unit, next, at);
    if (refusal === null) { launch(world, unit, state, spellInfo(next.spell), world.units[next.target]!, at, next.cost, next.ctx); return; }
    if (!NO_POWER.has(refusal)) return;
  }
  swing(world, unit, victim, hand, at);
}

/**
 * AttackerStateUpdate(victim, BASE_ATTACK, extra true) (U l.2767–2874) of HandleProcExtraAttackFor (U l.2965–2972; extraAttacks.ts): no
 * LOST_CONTROL or casting test (l.2776), a living victim (l.2781), the interrupt flags and the pets' notice as any swing (l.2790–2804), no
 * next-melee spell in its place (l.2814: `!extra`), the main hand's white swing; no timer is reset (HandleProcExtraAttackFor resets none).
 * [I] The line of sight test (l.2784) is not modelled, as for every swing here.
 */
export function extraAttackerStateUpdate(world: World, unit: Unit, victim: Unit, at: number): void {
  if (!victim.alive) return;
  removeAurasWithInterruptFlags(world, unit, AURA_INTERRUPT.MELEE_ATTACK, at);
  if (unit.kind === "player" && controlledOf(world, unit).length > 0) ownerAttacked(world, unit, victim, at);
  swing(world, unit, victim, 0, at);
}

/**
 * Spell::_cast's reset of the swing timers (S l.4095–4106, l.4179–4196) with IsAutoActionResetSpell (S l.8453–8466), for a
 * melee spec's cast: not triggered, SPELL_INTERRUPT_FLAG_INTERRUPT, not an instant with DOESNT_RESET_SWING_TIMER_IF_INSTANT,
 * not DO_NOT_RESET_COMBAT_TIMERS, no IGNORE_MELEE_RESET aura for it, not a spell with a cast time made instant
 * (m_casttime 0 with CalcCastTime, l.4181–4184).
 */
export function resetSwingOnCast(unit: Unit, state: CasterState, spell: SpellInfo, ctx: CastContext, at: number): void {
  // Any unit caster's timers (S l.4179–4196: unitCaster->resetAttackTimer): a pet's too (S8a2).
  const melee = runsMeleeTimer(unit), ranged = runsRangedTimer(unit);
  if ((!melee && !ranged) || ctx.triggered || !(spell.cast.interruptFlags & INTERRUPT_FLAG_INTERRUPT)) return;
  const castTime = ctx.castTime ?? 0;
  if (!castTime && hasAttr(spell, ATTR.DOESNT_RESET_SWING_TIMER_IF_INSTANT)) return;
  if (hasAttr(spell, ATTR.DO_NOT_RESET_COMBAT_TIMERS)) return;
  if (auraEffectsOf(unit).some((e) => e.aura === IGNORE_MELEE_RESET && isAffected(spell, e.family, e.classMask))) return;
  if (castTime === 0 && spell.cast.castTime > 0) return;
  // resetAttackTimer(RANGED_ATTACK) too (S l.4195; S8a1 Task 5), for a unit that runs the ranged timer.
  if (ranged) state.melee.ranged = at + swingOf(unit, 2);
  if (!melee) return;
  state.melee.main = at + swingOf(unit, 0);
  if (state.melee.off !== null) state.melee.off = at + swingOf(unit, 1);
}

/**
 * Unit::Update's suspension of the melee timers (U l.588–624): while a player (IsPlayer, l.594) is casting a spell of
 * SPELL_ATTR2_DO_NOT_RESET_COMBAT_TIMERS (m_currentSpells under UNIT_STATE_CASTING, l.594–611), BASE_ATTACK and OFF_ATTACK are not counted
 * down (l.613–624). Called at the start of a cast with a cast time or a channel (an instant is cast within its prepare: no update passes
 * while it is current), for a unit whose melee timers the runner keeps: a melee spec, or a charmed runner swinging (Player::UpdateCharmedAI's
 * Attack, PU l.2072: a dominated hunter's Steady Shot 49052). A pet is no player: its timers run on. The ranged timer's part, the channel's
 * (suspendRangedAttackTimer, l.601–604), is holdRangedTimer's.
 */
export function holdMeleeTimers(unit: Unit, state: { melee: MeleeState }, spell: SpellInfo, at: number): void {
  if (unit.kind !== "player" || !hasAttr(spell, ATTR.DO_NOT_RESET_COMBAT_TIMERS) || !runsMeleeTimer(unit)) return;
  if (state.melee.meleeHeld === undefined) state.melee.meleeHeld = at;
}

/** The cast ends at `at` (finished, cancelled or lost): a melee timer that stood still since the hold runs on by the time held (U l.613–624). */
export function releaseMeleeTimers(state: { melee: MeleeState }, at: number): void {
  const held = state.melee.meleeHeld;
  if (held === undefined) return;
  const m = state.melee;
  if (m.main > held) m.main += at - held;
  if (m.off !== null && m.off > held) m.off += at - held;
  delete m.meleeHeld;
}

/**
 * The channel of a SPELL_ATTR2_DO_NOT_RESET_COMBAT_TIMERS spell becomes active at `at` (SendChannelStart's UNIT_CHANNEL_SPELL: IsChannelActive,
 * U l.601–604): from then the ranged timer stands still (suspendRangedAttackTimer, U l.627–633). A timer already at 0 stays ready (the
 * channel does not block Auto Shot, IsNonMeleeSpellCast U l.4061, l.4069).
 */
export function holdRangedTimer(state: { melee: MeleeState }, spell: SpellInfo, at: number): void {
  if (!hasAttr(spell, ATTR.DO_NOT_RESET_COMBAT_TIMERS)) return;
  state.melee.rangedHeld = at;
}

/** The channel ends at `at` (finished, cancelled or lost): a timer that stood still since the hold runs on by the time held. */
export function releaseRangedTimer(state: { melee: MeleeState }, at: number): void {
  const held = state.melee.rangedHeld;
  if (held === undefined) return;
  if (state.melee.ranged > held) state.melee.ranged += at - held;
  delete state.melee.rangedHeld;
}
