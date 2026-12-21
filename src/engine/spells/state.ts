// The spell runner's per-caster state (stage S1), plain data in unit.ai.caster: shared by runner.ts, cast.ts and
// procs.ts without importing each other's loops.

import type { Unit } from "../types.ts";
import type { CastContext } from "./mods.ts";
import type { RuneState } from "./runes.ts";
import type { HitResult } from "./melee.ts";
import type { MeleeState } from "./swing.ts";
import type { AreaAura } from "./area.ts";
import type { OwnedArea } from "./areaAura.ts";
import type { Intent } from "./castable.ts";
import type { QueuedRequest } from "./spellQueue.ts";

/**
 * Work asked from outside the decider, each at its ms (runner.ts REQUEST): a cast (runner.ts requestCast for a bot, origin "bot";
 * a client's CMSG_CAST_SPELL, origin "client", spellQueue.ts serverCastRequest), and a client's CMSG_CANCEL_CAST, CMSG_ATTACKSWING
 * and CMSG_ATTACKSTOP (spellQueue.ts), in the order they came.
 */
export type Request =
  | { kind: "cast"; intent: Intent; at: number; origin: "bot" | "client"; first?: true }
  | { kind: "cancel"; spell: number; at: number }
  | { kind: "cancelAura"; spell: number; at: number }
  | { kind: "attack"; target: number; at: number }
  | { kind: "stop"; at: number };

/** A spell on its way: the launch's rolls (its hit result) and its damage after done and taken (S l.8696–8770), and its cast's context. */
/** A spell in flight; `amounts`: a triggered cast's own (CastCustomSpell's base points, cast.ts castTriggered). */
export interface Missile {
  spell: number; target: number; launched: number; lands: number; miss: boolean; result: HitResult; damage: number; crit: boolean; ctx: CastContext; amounts?: Record<number, number>;
  /** The heal launched with it (TargetInfo's damage below 0, S l.2688–2689), applied at the landing (S7a2 Task 1: Penance's 52985); 0 for none. */
  heal: number;
  /** TargetInfo::damageBeforeTakenMods's heal (S l.8742, l.2838–2846): the heal after done, before taken; absent where it is the heal. */
  beforeTaken?: number;
  /** TargetInfo::effectMask (cast.ts selectTargets, AddUnitTarget S l.2413–2416), read at the landing; absent when the target takes every effect. */
  mask?: number;
  /**
   * One of a missile cast's several targets (S6a Task 6: Hammer of the Righteous's chain; Spell::handle_delayed S l.4310–4385): `threat`
   * on the one that lands first holds every target with its miss (_handle_immediate_phase's HandleThreatSpells at the first delayed
   * handling); `finish` on the one that lands last holds whether any target was hit by a crit (_handle_finish_phase's FINISH procs, then
   * finish's RemoveSpellMods). A single target's missile has no group and does all three at its landing. `explicit`: the cast's unit
   * target (GetExplTargetUnit, for the scripts).
   */
  group?: { explicit: number; threat?: { unit: number; miss: boolean }[]; finish?: { crit: boolean } };
}

/**
 * A cast waiting on the caster's event queue (Unit::m_Events, a BasicEvent such as AuraMunchingQueue U l.15896–15933).
 * `trigger`: the triggering aura entry (its holder, mods.ts auraKey and effect index), which AuraMunchingQueue looks for again when it
 * runs and forgets when it is gone (U l.15907–15917); without it `triggeredBy` is kept as it is.
 * `ifHolds`: an aura the caster must still hold when the event runs, else it casts nothing (spell_mage_combustion's event, MAGE l.1069–1074:
 * HasAura(SPELL_MAGE_COMBUSTION)).
 */
export interface Queued { at: number; spell: number; target: number; amounts?: Record<number, number>; triggeredBy?: number; trigger?: { holder: number; key: string; effect: number }; ifHolds?: number }

export interface CasterState {
  /** Player::m_lastPotionId: the potion item drunk in this fight, whose cooldown starts at its end (items.ts potionUsed, 20 Dec 2026); absent: none. */
  lastPotion?: number;
  /** When each aura last came onto the caster (auras.ts applyAura), by spell; rotation.ts buffAfter reads it (13 Dec 2026). */
  gained?: Record<number, number>;
  /**
   * The order of the caster's own casts (17 Dec 2026, rotation.ts castSince: Warcraft Tavern's Misdirection "after Readiness"): by spell, the
   * number of its last cast that went off (cast.ts launch: SMSG_SPELL_GO's moment, not a FinishCast in the target selection), counted from 1
   * by `castCount`. A count, not a time: two casts in the same millisecond keep their order. Our own bookkeeping; the server keeps no such
   * field. Absent: none yet.
   */
  castOrder?: Record<number, number>;
  castCount?: number;
  /**
   * AURA_STATE_DEFENSE's end (REACTIVE_DEFENSE, Unit::StartReactiveTimer Unit.h l.1875: REACTIVE_TIMER_START 5000 ms, l.623; cleared by
   * Unit::UpdateReactives U l.13018–13034): set when the unit dodges, parries or blocks a melee-based hit (procs.ts reactives). Revenge's
   * CasterAuraState. Absent: never set.
   */
  defenseUntil?: number;
  /**
   * REACTIVE_OVERPOWER's end (Unit::StartReactiveTimer, 5000 ms): set when a warrior's melee-based hit is dodged (procs.ts reactives, U
   * l.12506–12517); at its end Unit::UpdateReactives clears the warrior's combo points (U l.13038–13043; runner.ts each step). Absent: none.
   */
  overpowerUntil?: number;
  /** A rogue's combo points and their target (m_comboPoints, m_comboTarget; combo.ts); absent: none. */
  combo?: { target: number; points: number };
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
  /**
   * The last cast that triggered the global cooldown (TriggerGlobalCooldown S l.3821, l.9264–9305: runner.ts startCast and queueNextMelee,
   * a decision, a request or a client's cast alike): its spell, and when it lapses, one GCD length after the GCD it started ended (S6c1,
   * the 969's `lastCast` condition: "it lapses after an empty GCD", Fable's answer 1, 5 Dec 2026). Our own bookkeeping, not AzerothCore's:
   * the server keeps no such field; mod-playerbots' 969 is the guide's rhythm, which the condition expresses. Null before any.
   */
  lastGcd: { spell: number; lapses: number } | null;
  /** When to ask the decider next (exact ms). */
  readyAt: number;
  /**
   * While it waits for the GCD its own decision started: the next step's time to ask for a spell the GCD does not hold (runner.ts
   * spellRunner's offGcd); Infinity when it does not wait for one.
   */
  offGcdAt: number;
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
  /**
   * Every heal the caster's spells gave (SendHealSpellLog's fields, U l.8152–8167; a HoT tick's SPELL_PERIODIC_AURA_LOG, SAE l.6694):
   * the heal before the overheal, the gain, the overheal, the crit, whether it is a tick. The stream's heal event carries the gain
   * only (golden: S3a; Fable's decision 1: the event gains it in S3c1); S3b's comparisons read this log. `rolled`: a direct heal's effect
   * values before the done bonus (the launch's, heal.ts launchHeal).
   */
  heals: { spell: number; target: number; at: number; heal: number; gain: number; overheal: number; crit: boolean; tick: boolean; rolled?: number }[];
  /** The unit's power type (ChrClasses.dbc's DisplayPower): runic power for a Death Knight (data.ts POWER.RUNIC_POWER), mana for the others built. */
  powerType: number;
  /**
   * A druid's powers beside her active one (spells/power.ts): AzerothCore keeps every power in a field of its own (UNIT_FIELD_POWER1 + power,
   * Unit::SetPower U l.12107), and a form changes only which one is active (Unit::setPowerType U l.6809–6854). Her mana while she is in
   * cat or bear form (Player::RegenerateAll regenerates it every update whatever the form, P l.1813) and her energy while she is not in cat
   * form (l.1811; its maximum GetCreatePowers(POWER_ENERGY) 100, U l.12187–12212), each with its regeneration's fraction. Absent for every
   * other unit.
   */
  kept?: { mana?: { value: number; fraction: number }; energy?: { value: number; fraction: number } };
  /** A Death Knight's runes (runes.ts), else null. */
  runes: RuneState | null;
  /** The next tick of the 2 s regeneration counter (m_regenTimerCount, P l.1835–1848), exact ms from enableCaster on (the login), and runic power's fraction (m_powerFraction). */
  powerTickAt: number;
  /** A mage's polymorph was applied to this player (polymorph.ts's aura hook): the runner reads IsPolymorphed only then (the engine-speed criterion). */
  polymorphed?: true;
  /**
   * The 2 s tick (powerTickAt) whose polymorphed health a rage or runic power user has had: its own tick moves the clock after it at the same
   * ms, so the runner offers the health once a tick (22 Dec 2026: a Death Knight under Polymorph took it again without end).
   */
  polyRegenAt?: number;
  powerFraction: number;
  /** Whether the fight was on at the last step (AtExitCombat's grace reset, PU l.1571–1578). */
  inCombat: boolean;
  /** The swing timers and the next-melee slot (swing.ts). */
  melee: MeleeState;
  /** The persistent area auras the caster made (area.ts: its DynamicObjects, Unit::m_dynObj). */
  areas: AreaAura[];
  /** The area auras the unit owns (areaAura.ts: its form passives' APPLY_AREA_AURA_RAID and _PARTY), each with its 500 ms target map. */
  areaAuras: OwnedArea[];
  /**
   * A sheet aura's periodic effect with a script hook: its next tick (exact ms), its amplitude and its effect index, by spell
   * (AuraEffect::m_periodicTimer of a passive aura, which ticks all the time: AuraEffect::Update SAE l.926–954). A script may
   * reset it (spell_dk_death_rune's ResetPeriodic).
   */
  passiveTicks: Record<number, { next: number; every: number; effect: number }>;
  /** Work asked from outside the decider (Request), each at its ms. */
  requests: Request[];
  /** AzerothCore's spell queue of a client's requests (Player::SpellQueue, spellQueue.ts). */
  spellQueue: QueuedRequest[];
  /**
   * The client's own state for a human's presses (clientInput.ts, S3c2 Task 2): `targeting`, the spell waiting for a unit (Wow.exe's
   * targeting mode, the cast kept at 0xd3f4e4 by 0x80cce0 at 0x80d7f1), else null. Held with the caster's state so that a run stays
   * seed plus inputs [Fable, 30 Nov 2026]; the frames (recording.ts) do not serialise CasterState, so golden does not see it.
   */
  client: { targeting: number | null };
  /** CURRENT_AUTOREPEAT_SPELL (autoRepeat.ts), or null (S8a1 Task 5). */
  autoRepeat: AutoRepeat | null;
  /** The unit's extra attacks (extraAttacks.ts: Unit's _lastExtraAttackSpell, _lastDamagedTargetGuid, extraAttacksTargets); absent: none yet. */
  extra?: ExtraAttacks;
}

/**
 * Unit's extra attack bookkeeping (U l.568–587, l.2806–2809, l.2858, l.2974–2988; extraAttacks.ts, 17 Dec 2026): `last` the last extra attack
 * spell cast (0 none); `damaged` the unit last damaged and its ms (_lastDamagedTargetGuid, cleared at each Unit::Update: valid at that ms
 * only); `targets` the extra attacks owed per victim in the order added; `at` the update that runs them.
 */
export interface ExtraAttacks { last: number; damaged: { unit: number; at: number } | null; targets: { unit: number; count: number }[]; at: number | null }

/**
 * CURRENT_AUTOREPEAT_SPELL (U l.3822–3879; autoRepeat.ts): the held spell (Auto Shot) and its target; `firstCast` is m_AutoRepeatFirstCast;
 * `retryAt` the next check after a failed one (the engine's next step, [Q 1]), else null.
 */
export interface AutoRepeat { spell: number; target: number; firstCast: boolean; retryAt: number | null }

/** The runner's state of a unit, if it is enabled. */
export const casterState = (unit: Unit): CasterState | undefined => unit.ai.caster as CasterState | undefined;
/**
 * The missiles a unit has in flight: a runner caster's (CasterState.missiles), else a model unit's own list beside it in `ai` (a triggered
 * missile from a model: Prayer of Mending's visual 41637 from a model holder, procs.ts aura 225; S7a2 Task 2). runner.ts lands both.
 */
export const missilesOf = (unit: Unit): Missile[] => casterState(unit)?.missiles ?? ((unit.ai.missiles ??= []) as Missile[]);
