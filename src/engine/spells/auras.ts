// Auras the spell runner puts on units (stage S1b): Spell::DoSpellHitOnUnit's aura part (S l.3191–3332) with
// Aura::TryRefreshStackOrCreate (SA l.270–293) and Unit::_TryStackingOrRefreshingExistingAura (U l.4418–4472);
// an aura's charges (Aura::CalcMaxCharges SA l.1014–1024, ModCharges l.1026–1046); a cast's applied mods taken
// at its end (Player::RemoveSpellMods P l.10226–10262). Removal is combat.ts removeAuraEntry.

import { guardianScriptOf } from "../guardianScripts.ts";
import { increaseHealthMax, reapplyMaxHealth2 } from "./stamina.ts";
import { unitDef } from "../units.ts";
import { comboPointsOf } from "./combo.ts";
import type { Aura, Periodic, Unit, World } from "../types.ts";
import { emit } from "../world.ts";
import { unitRng, type Rng } from "../rng.ts";
import { evaluateSuppressed, MOD_TOTAL_THREAT, removeAuraEntry, updateMyTempModifiers } from "../combat.ts";
import { silenceApplied } from "../creature.ts";
import { ATTR, AURA_EFFECTS, auraLinksOf, ccDamageCap, EFFECT, firstRankOf, hasAttr, isModuleCast, isModuleSpell, isProviderDebuff, moduleCastOf, moduleSpellInfo, procOf, recordHasAttr, recordOf, scriptNamesOf, spellInfo, type EffectData, type SpellInfo } from "./data.ts";
import { SPELL_SPECIFIC, spellSpecificOf } from "./spellSpecific.ts";
import { diminishedDuration } from "./diminishing.ts";
import { applyModF, auraEffectsOf, auraKey, AURA, heldAmount, isAffected, MODELLED_CONTROL, OP, type AuraEffectView, type CastContext } from "./mods.ts";
import { periodicCritChance } from "./rolls.ts";
import { castSpeedOf, damageDone, effectValue } from "./damage.ts";
import { healingDone } from "./heal.ts";
import { auraHooks, auraScripts, castHooks, inScript, type RemoveMode } from "./hooks.ts";
import { casterState } from "./state.ts";
import { convertRunesByAura } from "./runes.ts";
import { feignDeathApplied } from "./feignDeath.ts";
import { MOD_STEALTH, stealthApplied } from "./stealth.ts";
import { canStackWith, checkSpellGroupStackRules, highestExclusive, STACK_RULE } from "./stacking.ts";
import { isPositiveSpell } from "./procs.ts";

const f = Math.fround;

/** AuraType SPELL_AURA_PERIODIC_HASTE (SpellAuraDefines.h l.379). */
export const PERIODIC_HASTE = 316;
/** AttributesEx1 SPELL_ATTR1_AURA_UNIQUE, AttributesEx5 SPELL_ATTR5_EXTRA_INITIAL_PERIOD (SharedDefines.h l.418, l.564). */
const AURA_UNIQUE = { ex: 1, bit: 0x00000800 }, EXTRA_INITIAL_PERIOD = { ex: 5, bit: 0x00000200 };
/** AuraType PERIODIC_HEAL, PERIODIC_LEECH, PERIODIC_TRIGGER_SPELL_WITH_VALUE 227 (SpellAuraDefines.h l.290; FROM_CLIENT is 48, l.111). */
/** SPELL_AURA_PERIODIC_ENERGIZE 24 (SAD): Innervate (S3a1 Task 7, cast.ts tick). */
const PERIODIC_ENERGIZE = 24;
const PERIODIC_HEAL = 8, PERIODIC_LEECH = 53;
export const PERIODIC_TRIGGER_SPELL_WITH_VALUE = 227;

export interface ApplyOptions {
  /** The cast that applies it (its spell modifiers register there). */
  ctx?: CastContext;
  /** The cast's own amounts by effect index (CastCustomSpell's SPELLVALUE_BASE_POINT0…). */
  amounts?: Record<number, number>;
  /**
   * The target's effect mask (AddUnitTarget S l.2395–2459; TryRefreshStackOrCreate with effectMask, S l.3252): an aura of some of its
   * effects only holds those (Aura.effects; BuildEffectMaskForOwner SA l.242–282). cast.ts passes it for a channel only (S7a2 Task 1).
   */
  mask?: number;
  /** Diminishing returns at a player (spells/diminishing.ts diminishHit): the max duration and duration become the capped, diminished one (S l.3268–3324). */
  diminish?: { mod: number; limit: number };
}

/**
 * SpellInfo::GetMaxTicks (SI l.2794–2820): the duration (at most 30 s; 0 is one tick) over the amplitude of the
 * first periodic damage, heal, leech or trigger-from-client effect with one; 6 when there is none. An infinite
 * duration (-1) gives 0, as the int32 division does.
 */
/**
 * Aura::RefreshDuration(false) (SA l.931–960; the header's default, SpellAuras.h l.137): nothing without its caster (l.935–936); the
 * duration back to its maximum (l.951); each effect's ResetTicks (l.956–959: the tick count 0; the periodic timer runs on). No mana
 * per second here. No event: our stream logs no refresh (applyAura's refresh emits none either).
 */
export function refreshDuration(world: World, holder: Unit, held: Aura, at: number): void {
  if (!world.units[held.source]) return;
  if (held.max === undefined) throw new Error(`aura ${held.spell} on ${holder.name}: not a runner aura (no maximum duration)`);
  held.until = at + held.max;
  for (const p of held.periodic ? [held.periodic, ...(held.periodicAlso ?? [])] : held.periodicAlso ?? []) p.tick = 0;
}

export function maxTicks(spell: SpellInfo): number {
  const duration = Math.min(spell.cast.duration, 30_000);
  if (duration === 0) return 1;
  for (const e of spell.effects) {
    if (e.effect !== EFFECT.APPLY_AURA || e.amplitude === 0) continue;
    if (e.aura === AURA.PERIODIC_DAMAGE || e.aura === PERIODIC_HEAL || e.aura === PERIODIC_LEECH || e.aura === PERIODIC_TRIGGER_SPELL_WITH_VALUE)
      return Math.max(0, Math.trunc(duration / e.amplitude));
  }
  return 6;
}

/**
 * Aura::CalcMaxCharges (SA l.1014–1024): the proc entry's charges (SpellMgr::GetSpellProcEntry, defaults and generated
 * entries included), else the DBC's, with the caster's CHARGES spell mod (ApplySpellMod with the cast as the spell mod
 * taking spell, P l.10098–10100), truncated to the uint32.
 */
function maxCharges(caster: Unit, spell: SpellInfo, ctx?: CastContext): number {
  const charges = procOf(spell.id)?.charges ?? spell.procCharges;
  return Math.trunc(applyModF(caster, spell, OP.CHARGES, charges, ctx));
}

/**
 * The spell's aura on the target (DoSpellHitOnUnit S l.3191–3332, Aura::TryRefreshStackOrCreate SA l.270–293,
 * Unit::_TryStackingOrRefreshingExistingAura U l.4418–4472); returns the aura held:
 * - its duration: CalcMaxDuration with the DURATION spell mod (int32);
 * - a new aura's `since` is `at`, its identity with holder, spell and source (mods.ts auraKey); a refresh keeps the
 *   entry and its `since`, as AzerothCore refreshes the same Aura object (Aura::ModStackAmount SA l.1083–1113);
 * - the cast's amounts become the base points (U l.4447–4454), and the charges are set (reset on a refresh, SA
 *   l.1104–1105);
 * - a periodic-damage effect: the amplitude (≤ 0 is 1000) with the ACTIVATION_TIME spell mod (SAE l.599–650),
 *   the amount after damage done as DOT (CalculateAmount SAE l.452–582), the crit chance (done only, with an
 *   ABILITY_PERIODIC_CRIT aura for the spell, SAE l.584–596 and l.1060–1075); the first tick one amplitude on;
 *   the ticks done, the total (AuraEffect::GetTotalTicks SAE l.7094–7108: max duration / amplitude) and the value
 *   before the done bonuses (SetOldAmount SAE l.553).
 * - A reapply of an aura that does not stack (StackAmount < 2) passes periodicReset (S l.3251): the
 *   amount is computed again (Aura::SetStackAmount SA l.1048–1078), the duration starts again and so does
 *   the tick timer (RefreshTimers SA l.962–982 → CalculatePeriodic with create = true, SAE l.659–664).
 * - Stacks (Aura::ModStackAmount SA l.1083–1113): a reapply of an aura with StackAmount 2 or more adds one, up to
 *   StackAmount; at the top too the timers and charges refresh (l.1101–1110), and the amounts are the base times
 *   the stacks (CalculateAmount SAE l.580; mods.ts auraEffectsOf). Each change of the stacks sends the aura event.
 *   A stacking periodic-damage effect (Holy Vengeance 31803, S6a Task 4): its amount is the done bonus with stack 1, times the stacks
 *   (SAE l.559–580); its reapply passes no periodicReset (S l.3250: StackAmount ≥ 2), so RefreshTimers → CalculatePeriodic(create
 *   false) keeps its tick timer and sets the tick number to 0 (SAE l.659–668), the total from the new duration.
 * - The periodic kinds the runner ticks (cast.ts tick): PERIODIC_DAMAGE, OBS_MOD_HEALTH, OBS_MOD_POWER and
 *   PERIODIC_TRIGGER_SPELL, and PERIODIC_HEAL (S3a1). The first is `periodic`, any further one `periodicAlso`, each on its own timer
 *   (AuraEffect::Update SAE l.926–954). PERIODIC_DAMAGE and PERIODIC_HEAL take the done bonuses (SAE l.556–575); the others'
 *   amount is the effect's value times the stacks (SAE l.580). A reapply resets the timer of every kind but
 *   PERIODIC_DAMAGE (CalculatePeriodic SAE l.656–664); with periodicReset, for an aura that does not stack, that one too.
 * - The Glyph of Fireball (Aura::HandleAuraSpecificMods SA l.1446–1451): Fireball's aura on a target of a
 *   caster with aura 56368 gets duration 0 (SetDuration; its max duration stays), so it goes at once and never ticks. The Glyph of
 *   Frostbolt 56370 does the same to Frostbolt's chill (SA l.1453–1458, frostboltGlyph).
 * - SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC (Evocation): the max duration (S l.3307–3309, after CalcMaxDuration's
 *   DURATION mod; GetTotalTicks reads the hasted one, SAE l.7094–7108) and each amplitude (SAE l.645–653, after the
 *   ACTIVATION_TIME mod) times the aura caster's UNIT_MOD_CAST_SPEED, each as int32 of the float product.
 * - SPELL_ATTR5_EXTRA_INITIAL_PERIOD (S7a2 Task 1, Penance's 52988): the periodic timer starts at 0 (CalculatePeriodic SAE l.662–685), so
 *   the first tick comes at the aura's first update, here the creation's ms (the runner's exact-ms rule, as area.ts), and GetTotalTicks
 *   counts one more (SAE l.7094–7108).
 * Not built (an error): AURA_UNIQUE, the PERIODIC_HASTE aura, an endless aura with the haste
 * attribute (int32(-1 × speed) is 0 there), two
 * periodic-damage effects in one spell. Left out: diminishing returns and the target's duration mods (Unit::ModSpellDuration), which a boss
 * does not have against these spells.
 * `ctx` is the cast whose hit applies it (the spell mod taking spell through handle_delayed, S l.4320–4367).
 */
/**
 * What applyAura does not build for the spell alone: AURA_UNIQUE, an endless aura with the haste
 * attribute, two periodic-damage effects. The caster's PERIODIC_HASTE aura is checked
 * at the apply. runner.ts enableCaster runs this before a fight (cast.ts checkCastable).
 */
export function checkAuraBuilt(spell: SpellInfo): void {
  if (hasAttr(spell, AURA_UNIQUE)) throw new Error(`spell ${spell.id}: AURA_UNIQUE is not built in the runner`);
  if (hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC) && spell.cast.duration === -1) throw new Error(`spell ${spell.id}: an endless aura with SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC is not built in the runner`);
  const dots = spell.effects.filter((e) => e.effect === EFFECT.APPLY_AURA && e.aura === AURA.PERIODIC_DAMAGE).length;
  if (dots > 1) throw new Error(`spell ${spell.id}: two periodic-damage effects are not built in the runner`);
}

/**
 * An aura's maximum duration and its duration at the apply: CalcMaxDuration with the DURATION spell mod (int32), Infinity
 * for an endless one; with SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC times UNIT_MOD_CAST_SPEED (S l.3307–3309); 0 for
 * Fireball's DoT with the Glyph of Fireball's aura 56368 on the caster (applyAura's head). view.ts reads it for a debuff
 * on its way.
 */
export function auraDurations(caster: Unit, spell: SpellInfo, ctx?: CastContext, casterAuras: readonly AuraEffectView[] = auraEffectsOf(caster)): { max: number; duration: number } {
  const speed = periodicSpeed(caster, spell, casterAuras);
  // WorldObject::CalcSpellDuration (Object.cpp l.3383–3400): with combo points the duration runs from the minimum to the maximum by fifths.
  const cp = spell.cast.duration !== -1 && spell.cast.duration !== spell.cast.maxDuration ? comboPointsOf(caster) : 0;
  const base = cp ? spell.cast.duration + Math.trunc(((spell.cast.maxDuration - spell.cast.duration) * cp) / 5) : spell.cast.duration;
  let max = spell.cast.duration === -1 ? Infinity : Math.trunc(applyModF(caster, spell, OP.DURATION, base, ctx));
  // A passive spell without a DurationEntry lasts (Aura::CalcMaxDuration SA l.908–909: -1): the totems' own passive auras (totems.ts,
  // 17 Dec 2026: Magma 58736, Mana Tide 16191, Healing Stream 58765). [I] The export's 0 duration and maximum stand for no entry.
  if (spell.cast.duration === 0 && spell.cast.maxDuration === 0 && hasAttr(spell, ATTR.PASSIVE)) max = Infinity;
  if (speed !== undefined) max = Math.trunc(f(max * speed));
  const glyph = spell.family === 3 && (spell.familyFlags[0] & 0x00000001) !== 0 && (spell.familyFlags[2] & 0x00000008) !== 0 && casterAuras.some((x) => x.spell === 56368);
  return { max, duration: glyph || frostboltGlyph(spell, casterAuras) ? 0 : max };
}

/**
 * The Glyph of Frostbolt (Aura::HandleAuraSpecificMods SA l.1453–1458; the Frost Mage, 17 Dec 2026): Frostbolt's chill, an aura of the mage
 * family with flags [0] 0x20 and SpellVisual[0] 13, on a target of a caster holding 56370 gets duration 0, as the Glyph of Fireball's. The
 * SpellVisual is not exported: Spell.dbc field 131 of 42842 (the kit's rank) reads 13 (tools/dump-dbc.ts, 17 Dec 2026); another rank with the
 * flag under the glyph is an error.
 */
const FROSTBOLT_VISUAL_13: ReadonlySet<number> = new Set([42842]);
function frostboltGlyph(spell: SpellInfo, casterAuras: readonly AuraEffectView[]): boolean {
  if (spell.family !== 3 || !(spell.familyFlags[0] & 0x00000020) || !casterAuras.some((x) => x.spell === 56370)) return false;
  if (!FROSTBOLT_VISUAL_13.has(spell.id)) throw new Error(`spell ${spell.id}: the Glyph of Frostbolt's SpellVisual test (SA l.1453–1458) for a spell whose visual is not read is not built`);
  return true;
}

// Spell.cpp:3307–3309 and SpellAuraEffects.cpp:645–653: the attribute and a matching
// PERIODIC_HASTE aura (e.g. Glyph of Quick Decay) use the same cast-speed multiplier, once.
function periodicSpeed(caster: Unit, spell: SpellInfo, effects: readonly AuraEffectView[] = auraEffectsOf(caster)): number | undefined {
  return hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC) || effects.some(x => x.aura === PERIODIC_HASTE && isAffected(spell, x.family, x.classMask)) ? castSpeedOf(caster) : undefined;
}

/** MOD_CONFUSE 5, MOD_FEAR 7, MOD_STUN 12, MOD_ROOT 26, TRANSFORM 56: the crowd controls damage breaks (SAE l.490–495, l.1222–1227). */
export const BREAKABLE_CC: ReadonlySet<number> = new Set([5, 7, 12, 26, 56]);
/** SPELL_AURA_MOD_SILENCE, SPELL_AURA_FEIGN_DEATH, SPELL_AURA_MOD_DISARM (SAD l.90, l.129, l.130). */
const MOD_SILENCE = 27, FEIGN_DEATH = 66, MOD_DISARM = 67;
/** SPELL_AURA_MOD_PACIFY_SILENCE (SAD l.123). */
const MOD_PACIFY_SILENCE = 60;
/** SPELL_AURA_PERIODIC_MANA_LEECH 64 (SAD l.127): Viper Sting 3034 (S8a2 Task 15), cast.ts tick. */
export const PERIODIC_MANA_LEECH = 64;
/** SPELL_AURA_PERIODIC_LEECH 53 (SAD l.116): Devouring Plague 48300 (the Shadow Priest, 11 Dec 2026), cast.ts leechTick. */
export const PERIODIC_LEECH_AURA = 53;

export function applyAura(world: World, caster: Unit, target: Unit, spell: SpellInfo, at: number, rng: Rng, opts: ApplyOptions = {}): Aura {
  const { ctx, amounts } = opts;
  const holder = casterState(target);
  if (holder) (holder.gained ??= {})[spell.id] = at;
  const casterAuras = auraEffectsOf(caster);
  const stackMax = spell.cast.stackAmount;
  checkAuraBuilt(spell);
  // The holder's effects (Aura.effects): the mask's aura effects, when not all of them (S7a2 Task 1).
  const auraBits = spell.effects.reduce((m, e) => (AURA_EFFECTS.has(e.effect) ? m | (1 << e.i) : m), 0);
  const effectMask = opts.mask !== undefined && (opts.mask & auraBits) !== auraBits ? opts.mask & auraBits : undefined;
  if (effectMask === 0) throw new Error(`spell ${spell.id}: an aura on ${target.name} with none of its effects in the mask`);
  // The controls that land on a module creature with an AI (17 Dec 2026, the crowd control on the cultists). A creature whose AI asks its
  // control state (UnitDef.controlled: Deathwhisper's cultists, every form) takes a stun, root, fear, confuse and pacify-silence: its casts go
  // through CheckCast's caster auras (creature.ts moduleCastRefusal, S l.7138–7226: npc_cult_fanatic and npc_cult_adherent cast with
  // CastSpell(…, false), boss_lady_deathwhisper.cpp l.736–744, l.849–865), its swings stop while it is pacified or under UNIT_STATE_LOST_CONTROL
  // (creature.ts melee, U l.2767–2779), SetControlled roots, stops, moves it fleeing or confused and ends its cast (spells/creatureControl.ts,
  // U l.13983–14290; movement.ts); its creature_immunities say which mechanics land (immunity.ts; the risen forms resist fear and polymorph).
  const controlled = target.kind !== "player" && target.kind !== "pet" && unitDef(world, target)?.controlled === true;
  // A stun that lands (MOD_STUN 12: Holy Wrath's at a unit not immune to it; S6a Task 7): a player's AI, swings and casts are built (cast.ts
  // stunOrRootHeld; charmed runners Task 11). A root (MOD_ROOT 26) the same.
  // An inert module creature (UnitDef.inert: the dummy) takes it: it has no AI to stop (the warriors' Concussion Blow, 11 Dec 2026).
  // Saurfang's Blood Beasts take it (17 Dec 2026, the Protection Warrior's Shockwave; their creature_immunities −205 lack MECHANIC_STUN
  // and MECHANIC_ROOT): their AI only chases and swings, and both stop (creature.ts melee, movement.ts moveAll; Unit::SetStunned
  // U l.14102–14120: rooted, CastStop with nothing to stop). A controlled creature (above). A pet or guardian (17 Dec 2026, a charmed
  // Balance Druid's Cyclone at his own treant, hostile to him under the charm: Unit::GetReactionTo U l.6894–6960, SetCharmedBy's SetFaction
  // l.14378): rooted and stopped as a player (cast.ts stunOrRootHeld), its swings stop (swing.ts attackerStateUpdate's LOST_CONTROL), its
  // AI's casts fail CheckCast's SPELL_FAILED_STUNNED (castable.ts) and its chase waits (movement.ts moveAll; ChaseMovementGenerator stops
  // under UNIT_STATE_NOT_MOVE). Another creature's AI (its casts, CheckCast's SPELL_FAILED_STUNNED) is not built.
  // A guardian whose script asks its control state (guardianScripts.ts asksControl: the ghouls, 17 Dec 2026) takes it too.
  if (target.kind !== "player" && target.kind !== "beast" && target.kind !== "pet" && !controlled && !unitDef(world, target)?.inert && !guardianScriptOf(target)?.asksControl
    && spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && (e.aura === AURA.MOD_STUN || e.aura === AURA.MOD_ROOT)))
    throw new Error(`spell ${spell.id}: a stun or root on ${target.name} (a ${target.kind}: MOD_STUN or MOD_ROOT, UNIT_STATE_STUNNED or _ROOT) is not built`);
  // A fear that lands on a module creature (MOD_FEAR 7: HandleModFear SAE l.3647–3655 → SetControlled(UNIT_STATE_FLEEING), Unit::SetFeared
  // U l.14227): a controlled creature's is spells/creatureControl.ts (FleeingMovementGenerator<Creature>); another creature's is not built, an
  // error (17 Dec 2026, Psychic Scream 10890 on the priests' bars; the bosses are immune to MECHANIC_FEAR, their creature_immunities, so the
  // effect leaves them before here). A player's is cast.ts fearHeld; a pet's (a charmed priest's scream at a hunter's wolf) stays held without
  // the fleeing, as before (docs/GAPS.md).
  if (target.kind !== "player" && target.kind !== "pet" && !controlled && !unitDef(world, target)?.inert
    && spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_FEAR))
    throw new Error(`spell ${spell.id}: a fear on ${target.name} (a ${target.kind}: MOD_FEAR, UNIT_STATE_FLEEING) is not built`);
  // A confuse that lands (MOD_CONFUSE 5: Blind 2094, the Combat Rogue 17 Dec 2026; Polymorph 12826): HandleModConfuse (SAE l.3635 on) →
  // SetControlled(true, UNIT_STATE_CONFUSED) stops the swings and casts (mods.ts isControlled) and moves the unit at random
  // (ConfusedMovementGenerator): a player's (a charmed one) is cast.ts confuseHeld with movement.ts's confused move; a controlled creature's
  // spells/creatureControl.ts; an inert module creature (the dummy, no AI to stop or move) takes it; another creature with an AI or a pet is an
  // error (its scripted actions do not ask the state: docs/GAPS.md). The trained bosses are immune to MECHANIC_DISORIENTED and
  // MECHANIC_POLYMORPH, the cultists to MECHANIC_DISORIENTED (their risen forms to MECHANIC_POLYMORPH too), the Blood Beasts to both
  // (creature_immunities, immunity.ts: the hit is SPELL_MISS_IMMUNE).
  if (target.kind !== "player" && !controlled && !(target.kind !== "pet" && unitDef(world, target)?.inert)
    && spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_CONFUSE))
    throw new Error(`spell ${spell.id}: a confuse on ${target.name} (a ${target.kind}: MOD_CONFUSE, UNIT_STATE_CONFUSED and its random movement) is not built`);
  // A pacify-silence on a creature with an AI or a pet (MOD_PACIFY_SILENCE 60: Hex 51514, the crowd control stage 17 Dec 2026): UNIT_FLAG_PACIFIED
  // and _SILENCED stop its swings and casts (HandleAuraModPacifyAndSilence SAE l.3217–3237): a controlled creature's AI asks them (creature.ts
  // melee and moduleCastRefusal; its cast of PreventionType SILENCE under way ends, silenceApplied below); the other boss modules' scripted
  // events do not ask them (docs/GAPS.md "The crowd control stage"): an error. A player's is read by castable.ts and creature.ts; the inert
  // dummy has nothing to stop.
  if (target.kind !== "player" && !controlled && !(target.kind !== "pet" && unitDef(world, target)?.inert)
    && spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === 60))
    throw new Error(`spell ${spell.id}: a pacify-silence on ${target.name} (a ${target.kind}: MOD_PACIFY_SILENCE, its scripted actions unchecked) is not built`);
  // SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC: the duration (S l.3307–3309) and each amplitude (SAE l.645–653) times
  // UNIT_MOD_CAST_SPEED, as int32.
  const speed = periodicSpeed(caster, spell, casterAuras);

  let { max: maxDuration, duration } = auraDurations(caster, spell, ctx, casterAuras);
  // Diminishing returns (S l.3268–3324): ApplyDiminishingToDuration on the max duration, which becomes both (SetMaxDuration, SetDuration).
  if (opts.diminish) {
    if (maxDuration !== duration) throw new Error(`spell ${spell.id}: diminishing returns on an aura whose duration differs from its max (haste) is not built`);
    maxDuration = duration = diminishedDuration(maxDuration, opts.diminish);
  }

  let index = target.auras.findIndex((a) => a.spell === spell.id && a.source === caster.id);
  if (index >= 0 && target.auras[index]!.until <= at) {
    // Ran out at or before this ms: gone in AzerothCore (runner.ts removes it at its exact ms; this covers a reapply in the same ms).
    removeAuraEntry(world, target, target.auras[index]!, "expire", at);
    index = -1;
  }
  const held: Aura = index >= 0 ? target.auras[index]! : { spell: spell.id, until: at + duration, source: caster.id, since: at, ...(effectMask !== undefined ? { effects: effectMask } : {}) };
  // A refresh with another effect mask (TryRefreshStackOrCreate's refresh of an aura whose effects differ) is not built.
  if (held.effects !== effectMask) throw new Error(`spell ${spell.id}: a refresh on ${target.name} with effect mask ${effectMask} over ${held.effects} is not built`);
  held.until = at + duration;
  held.max = maxDuration;
  // The cast's amounts become the aura's base points, on a refresh too (U l.4447–4454: a refresh without them takes the DBC's).
  if (amounts) held.base = { ...amounts }; else delete held.base;
  // Charges, reset on a refresh (SA l.1104–1105); an aura without them does not use them (Aura::SetCharges SA l.1004–1011).
  const charges = maxCharges(caster, spell, ctx);
  if (charges > 0) held.charges = charges; else delete held.charges;
  const stacksBefore = held.stacks;
  // ModStackAmount (SA l.1083–1107): a reapply at the cap keeps the cap and still refreshes (RefreshTimers); SetStackAmount recalculates
  // each effect's amount with the caster's bonuses now (SA l.1048–1078), and a HoT's tick timer starts again (SAE l.651–664): Lifebloom's
  // fourth cast (tests/engine-druid-lifebloom.test.ts).
  if (stackMax >= 2) held.stacks = Math.min(stackMax, index >= 0 ? (held.stacks ?? 1) + 1 : 1);
  const stacks = held.stacks ?? 1;
  const amountsBefore = held.amounts;
  const timersBefore = [held.periodic, ...(held.periodicAlso ?? [])].filter((p): p is Periodic => !!p);
  const { amounts: computed, timers } = calculateAmounts(world, caster, target, spell, held, at, rng, maxDuration, stacks, casterAuras, speed, ctx, amounts);
  // A stacking aura's reapply (no periodicReset, S l.3250): a periodic-damage effect keeps its tick timer (CalculatePeriodic SAE l.665–668).
  if (index >= 0 && stackMax >= 2)
    for (const t of timers) {
      const before = timersBefore.find((p) => p.effect === t.effect);
      if (before && (t.kind === undefined || t.kind === AURA.PERIODIC_DAMAGE)) t.next = before.next;
    }
  held.amounts = computed;
  if (timers[0]) held.periodic = timers[0]; else delete held.periodic;
  if (timers.length > 1) held.periodicAlso = timers.slice(1); else delete held.periodicAlso;
  if (index < 0) {
    // Refused by a stronger held aura of its rule-4 group (IsHighestExclusiveAura, U l.4742–4746): created and removed at once, never
    // applied; the caller gets it detached, run out.
    if (!removeNoStackAuras(world, caster, target, spell, held, at)) { held.until = at; return held; }
    removeSingleTargetAuras(world, caster, spell, at);
    applyAuraLinks(world, caster, target, spell, at, rng);
    // The rest of Aura::HandleAuraSpecificMods' apply (SAU l.1418–1658, specificMods.ts), in the same call as the links and before the
    // aura's effects apply (U l.4602–4609): a heal it casts lands, and an absorb that heal's procs bring registers, before this aura's.
    auraHooks.specificMods(world, caster, target, held, true, false, at);
    target.auras.push(held);
    emit(world, { e: "aura", unit: target.id, spell: spell.id, on: true, source: caster.id, ...(stackMax >= 2 ? { stacks } : {}) });
    // The unit's numbers its effects change at the apply (the haste's swing timer, hooks.ts auraHooks). A refresh changes no
    // haste amount (58578 does not stack).
    auraHooks.changed(world, target, held, true, at);
    // AfterEffectApply (AURA_EFFECT_HANDLE_REAL) of a new aura, effect by effect (AuraEffect::HandleEffect SAE l.799–801,
    // Aura::CallScriptAfterEffectApplyHandlers SA l.2580–2592); a refresh runs none.
    // Effect by effect (AuraEffect::HandleEffect SAE l.786–801): the handler, then the AfterEffectApply hooks.
    for (const e of spell.effects) {
      if (!inEffects(held, e)) continue;
      if (AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_INCREASE_HEALTH) applyIncreaseHealth(target, held.amounts![e.i]!);
      // HandleAuraConvertRune's apply (SAE l.5798–5827): a player Death Knight's runes; another holder nothing (l.5805–5811).
      if (AURA_EFFECTS.has(e.effect) && e.aura === AURA.CONVERT_RUNE) {
        const runes = casterState(target)?.runes;
        if (target.kind === "player" && target.cls === "deathknight" && runes) convertRunesByAura(world, target, runes, auraKey(target.id, held), false, e, held.amounts![e.i]!, at);
      }
      // HandleAuraDummy's apply (SAE l.5192–5420; auraDummy.ts: Kill Command's 34026, S8a2 Task 9).
      if (AURA_EFFECTS.has(e.effect) && e.aura === AURA.DUMMY) auraHooks.dummyApplied(world, caster, target, held, e.i, at);
      // HandleAuraModSilence's apply (SAE l.3174–3185; S8a2 Task 12: Silencing Shot's 34490, Shield of the Templar's 63529): a module's cast of
      // PreventionType SILENCE under way ends; creature.ts startCast refuses one while the silence is held. HandleAuraModPacifyAndSilence's
      // apply runs it too (SAE l.3217–3231: Hex 51514 on a cultist ends its Deathchill Bolt; the crowd control on the cultists, 17 Dec 2026).
      if (AURA_EFFECTS.has(e.effect) && (e.aura === MOD_SILENCE || e.aura === MOD_PACIFY_SILENCE)) silenceApplied(world, target, caster, at);
      // HandleAuraModTotalThreat's apply (SAE l.3588–3602; Fade 586, the Shadow Priest, 11 Dec 2026): a living player holder's living caster
      // updates its references (combat.ts updateMyTempModifiers).
      if (AURA_EFFECTS.has(e.effect) && e.aura === MOD_TOTAL_THREAT && target.kind === "player" && target.alive && caster.alive) updateMyTempModifiers(world, caster);
      // HandleFeignDeath's apply (SAE l.2957–3053; S8a2 Task 14: Feign Death 5384): feignDeath.ts.
      if (AURA_EFFECTS.has(e.effect) && e.aura === FEIGN_DEATH) feignDeathApplied(world, target, caster, held, at);
      // HandleModStealth's apply (SAE l.1788–1834; Stealth 1784 and Vanish 26888, 17 Dec 2026): stealth.ts.
      if (AURA_EFFECTS.has(e.effect) && e.aura === MOD_STEALTH) stealthApplied(world, target, at);
      // An inert module creature (the dummy, 19 Dec 2026) holds it: UNIT_FLAG_DISARMED alone (l.3158–3159), no creature_equip_template row
      // (GetCurrentEquipmentId 0: no UpdateDamagePhysical, l.3161–3162), and it never swings.
      // HandleAuraModDisarm (SAE l.3098–3165; S8a2 Task 15, Chimera Shot - Scorpid 53359) [Q 8]: the trained bosses are immune to MECHANIC_DISARM
      // (their creature_immunities, immunity.ts: the hit is SPELL_MISS_IMMUNE before any aura); one landing on another unit is not built.
      if (AURA_EFFECTS.has(e.effect) && e.aura === MOD_DISARM && (target.kind === "player" || target.kind === "pet" || !unitDef(world, target)?.inert)) throw new Error(`spell ${spell.id}: a disarm (HandleAuraModDisarm SAE l.3098–3165) landing on ${target.name} is not built [Q 8]`);
      // HandleAuraModSchoolImmunity's apply (SAE l.4012–4065; charmed runners Task 11): schoolImmunityApplied.
      if (AURA_EFFECTS.has(e.effect) && e.aura === AURA.SCHOOL_IMMUNITY) schoolImmunityApplied(world, target, held, spell, e, at);
      // HandleAuraModStun's and HandleModConfuse's apply (SAE l.3664–3666, l.3642–3644): EvaluateSuppressed of a player's references on the
      // creatures' lists (combat.ts evaluateSuppressed).
      if (AURA_EFFECTS.has(e.effect) && (e.aura === AURA.MOD_STUN || e.aura === AURA.MOD_CONFUSE) && target.kind === "player") evaluateSuppressed(world, target);
      for (const name of scriptNamesOf(spell.id)) {
        const hook = auraScripts[name]?.afterApply?.[e.i];
        if (hook) inScript(name, () => hook(world, target, held, at));
      }
    }
  } else if (spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_INCREASE_HEALTH)) {
    // A reapply changes the amount through AURA_EFFECT_HANDLE_CHANGE_AMOUNT (the handler unapplies the old amount and applies the
    // new one, SAE l.4484–4509 with SetAmount → ChangeAmount): not built.
    throw new Error(`spell ${spell.id}: the refresh of a held MOD_INCREASE_HEALTH aura (AURA_EFFECT_HANDLE_CHANGE_AMOUNT) is not built`);
  } else if (stackMax < 2 && spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_INCREASE_HEALTH_2)) {
    // A reapply of Commanding Shout (HandleAuraModIncreaseMaxHealth with AURA_EFFECT_HANDLE_REAPPLY, SAE l.713–745, l.4511–4532): the
    // handler's removal with the old amount and its apply with the new one (stamina.ts reapplyMaxHealth2).
    reapplyMaxHealth2(target, held, amountsBefore);
  } else if (stackMax >= 2 && held.stacks !== stacksBefore) {
    // HandleAuraSpecificMods(onReapply), SpellAuras.cpp:1406–1415 (Shadow Embrace).
    for (const id of auraLinksOf(spell.id)) if (id > 0) {
      const link = target.auras.find(a => a.source === caster.id && a.spell === id);
      if (link && (link.stacks ?? 1) !== stacks) setStackAmount(world, target, link, Math.min(stacks, spellInfo(id).cast.stackAmount || 1), at);
    }
    emit(world, { e: "aura", unit: target.id, spell: spell.id, on: true, source: caster.id, stacks });
    // Aura::SetStackAmount (SA l.1048–1076) → AuraEffect::ChangeAmount (SAE l.713–745): each effect's handler unapplied with the
    // old amount, then applied with the new one (the stamina's maximum health, stamina.ts).
    auraHooks.restacked(world, target, held, amountsBefore ?? {}, at);
    for (const e of spell.effects) for (const name of scriptNamesOf(spell.id)) {
      const hook = auraScripts[name]?.changeAmount?.[e.i];
      if (hook) inScript(name, () => hook(world, target, held, at));
    }
  }
  // A refresh: ModStackAmount → SetStackAmount's HandleAuraSpecificMods(apply, onReapply) after the amounts' recalculation (SA l.1076–1078;
  // specificMods.ts). Its unapply half before them (l.1068–1070, remove mode none) reaches no built case: Rapture's needs
  // AURA_REMOVE_BY_ENEMY_SPELL.
  if (index >= 0) {
    // SetStackAmount's ChangeAmount(…, onStackOrReapply true) per effect (SA l.1072–1074): HandleEffect with AURA_EFFECT_HANDLE_REAPPLY, so a
    // script's AfterEffectApply of AURA_EFFECT_HANDLE_REAL_OR_REAPPLY_MASK runs (hooks.ts afterReapply), before the apply half of the specific
    // mods (l.1076–1078).
    for (const e of spell.effects) {
      if (!inEffects(held, e)) continue;
      for (const name of scriptNamesOf(spell.id)) {
        const hook = auraScripts[name]?.afterReapply?.[e.i];
        if (hook) inScript(name, () => hook(world, target, held, at));
      }
    }
    auraHooks.specificMods(world, caster, target, held, true, true, at);
  }
  return held;
}

/** AURA_INTERRUPT_FLAG_TAKE_DAMAGE, _CAST, _MOVE, _SPELL_ATTACK (SpellDefines.h l.52–64). */
export const AURA_INTERRUPT = { TAKE_DAMAGE: 0x2, CAST: 0x4, MOVE: 0x8, MELEE_ATTACK: 0x1000, SPELL_ATTACK: 0x2000 } as const;
/** AURA_INTERRUPT_FLAG_IMMUNE_OR_LOST_SELECTION (SpellDefines.h l.71). */
const IMMUNE_OR_LOST_SELECTION = 0x00100000;
/** SPELL_ATTR1_IMMUNITY_PURGES_EFFECT (SD l.422), SPELL_ATTR2_FAIL_ON_ALL_TARGETS_IMMUNE (SD l.465), SPELL_ATTR0_NO_IMMUNITIES (SD l.399). */
const PURGES_EFFECT = { ex: 1, bit: 0x00008000 }, FAIL_ON_ALL_TARGETS_IMMUNE = { ex: 2, bit: 0x00200000 }, NO_IMMUNITIES = { ex: 0, bit: 0x20000000 };

/**
 * AuraEffect::HandleAuraModSchoolImmunity's REAL apply (SAE l.4012–4065) of effect `e` (its misc the school mask) of a new aura on a player
 * (charmed runners Task 11: Ice Block 45438, Cyclone 33786; on a creature it is immunity.ts templateOf's error):
 * - ApplySpellImmune(IMMUNITY_SCHOOL, misc) (l.4019): immunity.ts reads the held aura (schoolImmunitiesOf);
 * - EvaluateSuppressed (l.4021–4022): combat.ts evaluateSuppressed;
 * - MECHANIC_BANISH (l.4024–4040, Cyclone): UNIT_STATE_ISOLATED, which no game code here reads (only ArenaSpectator.cpp l.98): not modelled;
 * - misc SPELL_SCHOOL_MASK_NORMAL (l.4042–4043), or SPELL_ATTR1_IMMUNITY_PURGES_EFFECT with SPELL_ATTR2_FAIL_ON_ALL_TARGETS_IMMUNE
 *   (l.4046–4048): RemoveAurasWithInterruptFlags(AURA_INTERRUPT_FLAG_IMMUNE_OR_LOST_SELECTION);
 * - a positive spell with SPELL_ATTR1_IMMUNITY_PURGES_EFFECT (l.4051–4065): purgeNegative with the misc.
 */
function schoolImmunityApplied(world: World, holder: Unit, held: Aura, spell: SpellInfo, e: EffectData, at: number): void {
  // A pet or guardian as a player (17 Dec 2026), a module creature too (19 Dec 2026, Cyclone 33786 on the dummy): immunity.ts reads the held aura
  // of every unit; a creature is on no threat list, so evaluateSuppressed finds nothing.
  evaluateSuppressed(world, holder);
  if (e.misc === 1 || (hasAttr(spell, PURGES_EFFECT) && hasAttr(spell, FAIL_ON_ALL_TARGETS_IMMUNE))) removeAurasWithInterruptFlags(world, holder, IMMUNE_OR_LOST_SELECTION, at);
  if (hasAttr(spell, PURGES_EFFECT) && isPositiveSpell(spell)) purgeNegative(world, holder, held, e.misc, at);
}

/**
 * The purge of HandleAuraModSchoolImmunity (SAE l.4051–4065): every applied aura but the immunity's own whose spell's school mask meets
 * `misc`, that CanDispelAura allows (SI l.1384–1395: not passive, not SPELL_ATTR0_NO_IMMUNITIES: Dominate Mind 71289 stays) and whose
 * application is negative, goes (RemoveAura, AURA_REMOVE_BY_DEFAULT), in the held order. The application's positivity (AuraApplication::
 * _InitFlags SA l.124–159):
 * - a runner aura: SpellInfo::IsPositive of its spell (procs.ts isPositiveSpell) [I]: _InitFlags reads the effects of the holder's mask, any
 *   negative one for a self or hostile caster, any positive one for a friendly caster; the two differ only for a spell of mixed effects;
 * - a model aura with a record: a provider's raid buff, cast by a friend, positive; a provider debuff on a player is an error;
 * - a boss module's damage spell's aura: negative (every module damage spell targets the enemy, procs.ts procModuleHit);
 * - a module cast's aura: its exported school, attributes and positivity (data.ts ModuleCast; procs.ts isPositiveSpell, which wants it
 *   checked: Curse of Torpor 71237 under a mage's Ice Block, 22 Dec 2026);
 * - a modelled crowd control (MODELLED_CONTROL: no record): not built, an error.
 */
function purgeNegative(world: World, holder: Unit, immunity: Aura, misc: number, at: number): void {
  for (const a of [...holder.auras]) {
    if (a === immunity || !holder.auras.includes(a)) continue;
    let school: number, kept: boolean, negative: boolean;
    const record = recordOf(a.spell);
    if (record) {
      school = record.school;
      kept = recordHasAttr(record, ATTR.PASSIVE) || recordHasAttr(record, NO_IMMUNITIES);
      if (a.since !== undefined) negative = !kept && (school & misc) !== 0 && !isPositiveSpell(spellInfo(a.spell));
      else {
        if (isProviderDebuff(a.spell)) throw new Error(`${holder.name}: the provider debuff ${a.spell} on a player at a school immunity's purge is not built`);
        negative = false;
      }
    } else if (isModuleSpell(a.spell)) {
      const info = moduleSpellInfo(a.spell);
      school = info.school;
      kept = hasAttr(info, ATTR.PASSIVE) || hasAttr(info, NO_IMMUNITIES);
      negative = true;
    } else if (isModuleCast(a.spell)) {
      const cast = moduleCastOf(a.spell);
      school = cast.school;
      kept = (cast.attributes & ATTR.PASSIVE.bit) !== 0 || (cast.attributes & NO_IMMUNITIES.bit) !== 0;
      negative = !isPositiveSpell({ id: a.spell, ...cast });
    } else {
      const what = MODELLED_CONTROL[a.spell] !== undefined ? "a modelled crowd control (no record)" : "an aura without a record";
      throw new Error(`${holder.name}: the purge of a school immunity (SAE l.4051–4065) over ${what} ${a.spell} is not built`);
    }
    if ((school & misc) === 0 || kept || !negative) continue;
    removeAuraEntry(world, holder, a, "default", at);
  }
}

/**
 * Unit::RemoveAurasWithInterruptFlags (U l.5249–5266) for the runner's auras: each held aura whose AuraInterruptFlags meet `flags` goes
 * (RemoveAura, AURA_REMOVE_BY_DEFAULT). Its channel part (l.5268–5279) is the runner's own (the cast and movement cancels). Callers (S8a2
 * Task 14, Feign Death 5384 the one exported aura with these flags): runner.ts at a cast's prepare (CAST and SPELL_ATTACK, S l.3775–3788) and
 * at a runner's movement (MOVE); cast.ts's mana leech tick (TAKE_DAMAGE, SAE l.6791; S8a2 Task 15); swing.ts at a swing (MELEE_ATTACK, U l.2791).
 * The damage paths' own TAKE_DAMAGE removal (Unit::DealDamage U l.1037–1048) is combat.ts applyDamage's (17 Dec 2026).
 */
export function removeAurasWithInterruptFlags(world: World, unit: Unit, flags: number, at: number): void {
  for (const aura of [...unit.auras]) {
    if (aura.since === undefined) continue;
    if (((recordOf(aura.spell)?.auraInterruptFlags ?? 0) & flags) !== 0) removeAuraEntry(world, unit, aura, "default", at);
  }
}

/** An aura's effect mask (Aura::GetEffectMask): the bits of its record's aura effects. */
export const recordMask = (spell: number): number => (recordOf(spell)?.effects ?? []).filter((e) => AURA_EFFECTS.has(e.effect) && e.aura).reduce((m, e) => m | (1 << e.i), 0);

/**
 * Unit::_RemoveNoStackAurasDueToAura (U l.4731–4752), called first in _AddAura (l.4483) for a new aura. First IsHighestExclusiveAura
 * (l.4742–4746; U l.4357–4365 with removeOtherAuraApplications false): each aura effect of the new one against each held effect of the
 * same aura type whose spell is in a SPELL_GROUP_STACK_RULE_EXCLUSIVE_HIGHEST group with it (stacking.ts highestExclusive, U l.4367–4411):
 * a stronger held one refuses the new aura (false: Aura::Remove before it applies). Then every runner aura on the target that the new one
 * cannot stack with (Aura::CanStackWith SA l.2061–2213, stacking.ts canStackWith; a rule-4 group's too, SA l.2107) goes (Aura::Remove,
 * AURA_REMOVE_BY_DEFAULT): one aspect per caster (SPELL_SPECIFIC_ASPECT; S8a1 Task 10: Viper replaces Dragonhawk), one sting per caster, a
 * same-caster spell group, the weaker or equal AP debuff (group 1062: Vindication, Demoralizing Shout and Roar, Curse of Weakness). A unit
 * aura is never an area's here (`area` false; the area auras are areaAura.ts's). Left out, [I]: the model's auras (no `since`: the
 * providers' buffs and debuffs, raidBuffs.ts keeps their own stacking) and auras without an exported record (a boss module's mechanics).
 */
function removeNoStackAuras(world: World, caster: Unit, target: Unit, spell: SpellInfo, aura: Aura, at: number): boolean {
  const mask = recordMask(spell.id), maxDuration = spell.cast.maxDuration;
  for (const e of spell.effects) {
    if (!AURA_EFFECTS.has(e.effect) || !e.aura || !inEffects(aura, e)) continue;
    for (const a of target.auras) {
      const record = recordOf(a.spell);
      if (!record || checkSpellGroupStackRules(spell.id, a.spell) !== STACK_RULE.EXCLUSIVE_HIGHEST) continue;
      for (const h of record.effects) {
        if (!AURA_EFFECTS.has(h.effect) || h.aura !== e.aura || !inEffects(a, h)) continue;
        const r = highestExclusive({ spell: spell.id, amount: aura.amounts?.[e.i] ?? 0, mask, maxDuration },
          { spell: a.spell, amount: heldAmount(a, h), mask: recordMask(a.spell), maxDuration: a.max === Infinity ? -1 : a.max ?? -1 });
        if (r === "refuse") return false;
      }
    }
  }
  for (const a of [...target.auras]) {
    if (a.since === undefined || !recordOf(a.spell) || (a.spell === spell.id && a.source === caster.id)) continue;
    if (canStackWith({ spell: spell.id, caster: caster.id, area: false }, { spell: a.spell, caster: a.source, area: false })) continue;
    removeAuraEntry(world, target, a, "default", at);
  }
  return true;
}

/** SPELL_ATTR5_LIMIT_N (SharedDefines.h l.560): SpellInfo::IsSingleTarget (SI l.1397–1404). */
const LIMIT_N = { ex: 5, bit: 0x00000020 };
export const isSingleTarget = (spell: SpellInfo): boolean => hasAttr(spell, LIMIT_N);
/** SPELL_AURA_CONTROL_VEHICLE 236 (SAD): a single-target aura too (U l.4488); not built. */
const CONTROL_VEHICLE = 236;
const singleTargetSpecific = (id: number): number | null => {
  const r = recordOf(id)!;
  const spec = spellSpecificOf({ ...r, id, firstRank: firstRankOf(id) });
  return spec === SPELL_SPECIFIC.JUDGEMENT || spec === SPELL_SPECIFIC.MAGE_POLYMORPH ? spec : null;
};
/**
 * Unit::_AddAura's single-target rule (U l.4488–4510; S7a1 Task 7, Grace 47930): a new aura of a spell with SPELL_ATTR5_LIMIT_N is
 * registered in its caster's single-cast list, and every other aura there that IsSingleTargetWith it (SA l.1215–1238: a rank of the same
 * spell, or both of the JUDGEMENT or MAGE_POLYMORPH spell specific) goes (Aura::Remove, AURA_REMOVE_BY_DEFAULT): the caster's earlier
 * application on another unit. Only auras of LIMIT_N spells are in that list. At creation, before the new aura is applied (_AddAura
 * precedes _ApplyAura). A CONTROL_VEHICLE aura is not built.
 */
function removeSingleTargetAuras(world: World, caster: Unit, spell: SpellInfo, at: number): void {
  if (spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === CONTROL_VEHICLE)) throw new Error(`spell ${spell.id}: a CONTROL_VEHICLE aura (U l.4488) is not built`);
  if (!hasAttr(spell, LIMIT_N)) return;
  const first = firstRankOf(spell.id), spec = singleTargetSpecific(spell.id);
  for (const unit of world.units) {
    if (!unit) continue;
    for (const a of unit.auras.filter((x) => x.source === caster.id && x.since !== undefined)) {
      const r = recordOf(a.spell);
      if (!r || !((r.attributesEx[4] ?? 0) & LIMIT_N.bit)) continue;
      if (firstRankOf(a.spell) === first || (spec !== null && singleTargetSpecific(a.spell) === spec)) removeAuraEntry(world, unit, a, "default", at);
    }
  }
}

/**
 * spell_linked_spell's aura links at a new aura's apply (data.ts auraLinksOf; a link without an aura effect creates nothing, below): Unit::_ApplyAura calls Aura::HandleAuraSpecificMods before it
 * applies the aura's own effects (U l.4602, l.4604–4609), and not on a refresh (`onReapply`, SA l.1365): the caster adds each linked aura
 * to the holder (SA l.1370–1377 → Unit::AddAura U l.14824–14858; a passive linked aura without a duration entry lasts forever there,
 * Aura::CalcMaxDuration SA l.908–909: not built). An immunity link (a negative id, ApplySpellImmune IMMUNITY_ID, l.1374–1375) is not built.
 * Righteous Fury 25780 and Frost Presence 48263 bring "Tank Class Passive Threat" 57340; the removal is combat.ts removeAuraEntry's.
 */
function applyAuraLinks(world: World, caster: Unit, target: Unit, spell: SpellInfo, at: number, rng: Rng): void {
  for (const link of auraLinksOf(spell.id)) {
    if (link < 0) throw new Error(`spell ${spell.id}: its spell_linked_spell immunity to spell ${-link} on ${target.name} (SA l.1374–1375) is not built`);
    const linked = spellInfo(link);
    // A linked spell without a unit-owned aura effect: Unit::AddAura's TryRefreshStackOrCreate finds an empty effect mask
    // (BuildEffectMaskForOwner SA l.242–262, IsUnitOwnedAuraEffect SI l.404–407) and creates nothing (SA l.278–280). Pain Suppression's
    // 44416 (MODIFY_THREAT_PERCENT 125 only): its −5 % threat does nothing in AzerothCore as written (S7a2 Task 3 [Fable, 6 Dec 2026, Q1]).
    if (!linked.effects.some((e) => AURA_EFFECTS.has(e.effect))) continue;
    if (linked.cast.duration === 0 && (linked.attributes & 0x40)) throw new Error(`spell ${spell.id}: its linked passive aura ${link} without a duration (Aura::CalcMaxDuration SA l.908–909) is not built`);
    applyAura(world, caster, target, linked, at, rng);
  }
}

/**
 * AuraEffect::CalculateAmount of each aura effect (SAE l.452–582), in effect order, at create, at every reapply (ModStackAmount →
 * SetStackAmount SA l.1070–1072) and at a dispel's lower stack (reduceStacks): CalcValue (SI l.409–522: per level, the roll, the caster's
 * ALL_EFFECTS and EFFECTn spell mods, ApplyEffectModifiers U l.11396–11415; the cast as the spell mod taking spell), the scripts'
 * DoEffectCalcAmount, times the stacks (SAE l.580); and each periodic effect at apply (periodicOf: its timer from `at`).
 */
function calculateAmounts(world: World, caster: Unit, target: Unit, spell: SpellInfo, held: Aura, at: number, rng: Rng, maxDuration: number, stacks: number,
  casterAuras: readonly AuraEffectView[], speed: number | undefined, ctx: CastContext | undefined, amounts: Record<number, number> | undefined): { amounts: Record<number, number>; timers: Periodic[] } {
  // Only the holder's effects (Aura.effects): the AuraEffects BuildEffectMaskForOwner keeps (SA l.242–282) are the ones created.
  // A script's DoEffectCalcPeriodic (AuraEffect::CalculatePeriodic SAE l.599–630) may make a periodic type not tick: null (Mirror Image
  // 55342's effect 2, spell_mage_mirror_image; the guardians, 17 Dec 2026). Another amplitude on a held aura is not built.
  const scriptPeriodic = (e: EffectData): boolean => {
    for (const name of scriptNamesOf(spell.id)) {
      const calc = auraScripts[name]?.calcPeriodic?.[e.i];
      if (!calc) continue;
      const every = calc(target);
      if (every === null) return false;
      throw new Error(`${name}: a DoEffectCalcPeriodic amplitude ${every} on a held aura of spell ${spell.id} is not built`);
    }
    return true;
  };
  const periodic = spell.effects.filter((e) => e.effect === EFFECT.APPLY_AURA && PERIODIC_KINDS.has(e.aura) && inEffects(held, e) && scriptPeriodic(e));
  const values: Record<number, number> = {};
  for (const e of spell.effects) if (AURA_EFFECTS.has(e.effect) && e.aura && inEffects(held, e)) values[e.i] = effectValue(caster, spell, e, rng, ctx, amounts?.[e.i]);
  // The crowd controls' amount (CalculateAmount SAE l.488–522; charmed runners Task 8 [Fable, 7 Dec 2026, Q2]): only for a spell with
  // ProcFlags and no PROC_TRIGGER_SPELL aura (l.499), the damage that breaks it (ccDamageCap); a stun or root without proc flags keeps its
  // own amount and is no proc candidate: damage does not break it. The caster's OVERRIDE_CLASS_SCRIPTS 7801 affecting the spell (the glyphs
  // of Fear and Frost Nova, l.508–519) would raise it: not built (an error).
  const record = recordOf(spell.id);
  if (record?.procFlags && !spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.PROC_TRIGGER_SPELL))
    for (const e of spell.effects) {
      if (!AURA_EFFECTS.has(e.effect) || !BREAKABLE_CC.has(e.aura) || !inEffects(held, e)) continue;
      if (casterAuras.some((x) => x.aura === AURA.OVERRIDE_CLASS_SCRIPTS && x.misc === 7801 && isAffected(spell, x.family, x.classMask)))
        throw new Error(`spell ${spell.id}: ${caster.name}'s class script 7801 raising a crowd control's damage cap (SAE l.508–519) is not built`);
      values[e.i] = ccDamageCap();
    }
  // DoEffectCalcAmount (SAE l.578) of each script the aura loaded, after the default amount, before the stacks (l.580). A HoT's done
  // bonus comes before it (SAE l.566–569): its hook runs in periodicOf on the amount after healingDone (Wild Growth's SetTickHeal,
  // D l.2081–2087), a DoT's after damageDone (l.559–563); on a periodic energize (Innervate) the hook's result is the amount (periodicOf's generic
  // return). The hook sees GetTotalTicks (SAE l.7094–7108): the amplitude is set before the amount (CalculatePeriodic before
  // CalculateAmount, SAE l.390–393), and the aura entry (its script members, Aura.scripts).
  const healCalc: Record<number, (amount: number) => number> = {};
  for (const name of scriptNamesOf(spell.id)) {
    const calc = auraScripts[name]?.calcAmount;
    if (!calc) continue;
    for (const [k, hook] of Object.entries(calc)) {
      const i = Number(k);
      if (values[i] === undefined) throw new Error(`${name}: a DoEffectCalcAmount hook on effect ${i}, which spell ${spell.id} has no aura on`);
      const e = spell.effects.find((x) => x.i === i)!;
      if (periodic.includes(e) && e.aura !== PERIODIC_ENERGIZE && e.aura !== PERIODIC_HEAL && e.aura !== AURA.PERIODIC_DAMAGE) throw new Error(`${name}: DoEffectCalcAmount on a periodic effect of aura type ${e.aura} is not built`);
      const initial = hasAttr(spell, EXTRA_INITIAL_PERIOD);
      const totalTicks = periodic.includes(e) ? totalTicksOf(maxDuration, amplitudeOf(caster, spell, e, speed, ctx), initial) : e.amplitude ? totalTicksOf(maxDuration, e.amplitude, initial) : 1;
      // A HoT's and a DoT's hook after the done bonus (SAE l.556–578; Rupture's, the rogues 11 Dec 2026): periodicOf calls it.
      if ((e.aura === PERIODIC_HEAL || e.aura === AURA.PERIODIC_DAMAGE) && periodic.includes(e)) {
        const before = healCalc[i];
        healCalc[i] = (amount) => inScript(name, () => hook({ world, caster, holder: target, spell: spell.id, i, amount: before ? before(amount) : amount, totalTicks, held }));
        continue;
      }
      values[i] = inScript(name, () => hook({ world, caster, holder: target, spell: spell.id, i, amount: values[i]!, totalTicks, held }));
    }
  }
  const computed = Object.fromEntries(Object.entries(values).map(([i, v]) => [i, v * stacks]));
  const scripted = scriptedPeriodics(spell, held, target);
  const timers = spell.effects.flatMap((e) => {
    if (periodic.includes(e)) return [periodicOf(world, caster, target, spell, e, at, maxDuration, stacks, values[e.i]!, casterAuras, speed, ctx, healCalc[e.i])];
    const amplitude = scripted.get(e.i);
    return amplitude === undefined ? [] : [scriptedPeriodicOf(caster, spell, e, amplitude, at, maxDuration, stacks, values[e.i]!, speed, ctx)];
  });
  return { amounts: computed, timers };
}

/**
 * Aura::ModStackAmount(−removed, AURA_REMOVE_BY_ENEMY_SPELL) of a dispel (SA l.1083–1113), or with another `mode` (Kill Command's
 * RemoveAuraFromStack and ModStackAmount(−1), AURA_REMOVE_BY_DEFAULT, HUN l.1556–1561; S8a2 Task 9): at 0 or below the aura goes (`mode`);
 * else no refresh (the stacks fall, l.1100), SetStackAmount (SA l.1048–1078): each effect's amount recalculated with the caster now
 * (ChangeAmount(CalculateAmount): a periodic's amount and old amount, its timer, tick count and crit chance kept, SAE l.713–745), the aura
 * event with the stacks, and the restack listeners (hooks.ts auraHooks.restacked). Without its caster SetStackAmount scales the amounts
 * (l.1054–1062): not built.
 */
export function reduceStacks(world: World, holder: Unit, aura: Aura, removed: number, at: number, mode: RemoveMode = "enemySpell"): void {
  const left = (aura.stacks ?? 1) - removed;
  if (left <= 0) { removeAuraEntry(world, holder, aura, mode, at); return; }
  setStackAmount(world, holder, aura, left, at);
}

/**
 * Aura::SetStackAmount (SA l.1048–1078) with the caster present: the stacks set (above the record's StackAmount too: the server's callers set
 * it by hand, SAE l.5236–5240), each effect's amount recalculated with the caster now, the aura event with the stacks, the restack listeners.
 * Its HandleAuraSpecificMods calls (l.1066–1068, l.1074–1076) are not made: no built case of specificMods.ts reads a restack. No refresh: the
 * duration and the charges stay (ModStackAmount's refresh, SA l.1103–1113, is applyAura's).
 */
export function setStackAmount(world: World, holder: Unit, aura: Aura, stacks: number, at: number): void {
  const left = stacks;
  const caster = world.units[aura.source];
  if (!caster) throw new Error(`aura ${aura.spell} on ${holder.name}: SetStackAmount without its caster (SA l.1054–1062) is not built`);
  if (aura.max === undefined) throw new Error(`aura ${aura.spell} on ${holder.name}: not a runner aura (no maximum duration)`);
  const spell = spellInfo(aura.spell);
  const speed = periodicSpeed(caster, spell);
  if (spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && (e.aura === AURA.MOD_INCREASE_HEALTH || e.aura === AURA.MOD_INCREASE_HEALTH_2)))
    throw new Error(`spell ${spell.id}: the stacks of a held MOD_INCREASE_HEALTH aura (AURA_EFFECT_HANDLE_CHANGE_AMOUNT) are not built`);
  const before = aura.amounts ?? {};
  aura.stacks = left;
  const { amounts, timers } = calculateAmounts(world, caster, holder, spell, aura, at, unitRng(world, caster), aura.max, left, auraEffectsOf(caster), speed, undefined, aura.base);
  aura.amounts = amounts;
  const held = aura.periodic ? [aura.periodic, ...(aura.periodicAlso ?? [])] : aura.periodicAlso ?? [];
  timers.forEach((t, k) => { const p = held[k]; if (p) { p.amount = t.amount; if (t.old !== undefined) p.old = t.old; } });
  emit(world, { e: "aura", unit: holder.id, spell: aura.spell, on: true, source: caster.id, stacks: left });
  auraHooks.restacked(world, holder, aura, before, at);
}

/**
 * AuraEffect::ChangeAmount(CalculateAmount(caster), false) of one PERIODIC_DAMAGE effect (SAE l.713–745, l.452–582; S8a1 Task 14, Chimera
 * Shot's HUN l.519–520): its amount and old amount recalculated with the caster now, as reduceStacks does for every effect (the timer, the
 * tick count and the crit chance kept). The handler's unapply and reapply change nothing else for that type. S8a2 Task 15: Viper Sting's
 * PERIODIC_MANA_LEECH (its amount the effect's value, no bonus: the timer's amount) and Scorpid Sting's MOD_HIT_CHANCE, whose amount must come
 * out unchanged (the sheet and the tables read the held amount; a changed one would need the handler's reapply: not built). Another type is
 * not built.
 */
export function recalculateEffect(world: World, holder: Unit, aura: Aura, i: number, at: number, updateAmplitude = false): void {
  const caster = world.units[aura.source];
  if (!caster) throw new Error(`aura ${aura.spell} on ${holder.name}: CalculateAmount without its caster is not built`);
  if (aura.max === undefined) throw new Error(`aura ${aura.spell} on ${holder.name}: not a runner aura (no maximum duration)`);
  const spell = spellInfo(aura.spell);
  const e = spell.effects.find((x) => x.i === i);
  if (!e || !AURA_EFFECTS.has(e.effect) || (e.aura !== AURA.PERIODIC_DAMAGE && e.aura !== PERIODIC_MANA_LEECH && e.aura !== AURA.MOD_HIT_CHANCE))
    throw new Error(`aura ${aura.spell} effect ${i}: ChangeAmount of an effect of aura type ${e?.aura} is not built`);
  const speed = periodicSpeed(caster, spell);
  const { amounts, timers } = calculateAmounts(world, caster, holder, spell, aura, at, unitRng(world, caster), aura.max, aura.stacks ?? 1, auraEffectsOf(caster), speed, undefined, aura.base);
  if (e.aura === AURA.MOD_HIT_CHANCE) {
    if (amounts[i] !== aura.amounts?.[i]) throw new Error(`aura ${aura.spell} effect ${i}: ChangeAmount of MOD_HIT_CHANCE to another amount (${aura.amounts?.[i]} → ${amounts[i]}) is not built`);
    return;
  }
  aura.amounts = { ...(aura.amounts ?? {}), [i]: amounts[i]! };
  const p = [aura.periodic, ...(aura.periodicAlso ?? [])].find((x) => x?.effect === i), t = timers.find((x) => x.effect === i);
  if (!p || !t) throw new Error(`aura ${aura.spell} effect ${i}: no periodic timer to recalculate`);
  p.amount = t.amount;
  if (updateAmplitude) p.every = t.every;
  if (t.old !== undefined) p.old = t.old;
}

/**
 * HandleAuraModIncreaseHealth's apply (SAE l.4484–4497): the maximum health + the amount through UNIT_MOD_HEALTH's TOTAL_VALUE (times its
 * TOTAL_PCT, a held MOD_INCREASE_HEALTH_PERCENT such as the ICC zone buff: stamina.ts increaseHealthMax), and the health + the amount itself
 * when alive (ModifyHealth(GetAmount())).
 */
function applyIncreaseHealth(target: Unit, amount: number): void {
  // A MOD_INCREASE_HEALTH_PERCENT outside a runner's sheet (a sheet passive's is in it too; a pet's sheet folds both) would scale it unseen.
  if ((!target.sheet || target.kind === "pet") && auraEffectsOf(target).some((x) => x.aura === AURA.MOD_INCREASE_HEALTH_PERCENT)) throw new Error(`${target.name}: MOD_INCREASE_HEALTH with MOD_INCREASE_HEALTH_PERCENT without a runner's sheet is not built`);
  target.maxHp += increaseHealthMax(target, amount, true);
  if (target.alive) target.hp += amount;
}

/** Whether the held aura has effect `e` (Aura.effects, the holder's effect mask; absent: all). */
const inEffects = (held: Aura, e: EffectData): boolean => held.effects === undefined || ((held.effects >> e.i) & 1) === 1;

/**
 * DoEffectCalcPeriodic (AuraEffect::CalculatePeriodic SAE l.630; hooks.ts calcPeriodic) of an applied aura's effect whose type is not
 * periodic (l.604–628): the amplitude the script sets, by effect index (17 Dec 2026: Savage Combat 58683's 1 s, ROG l.73–77). A sheet's
 * passive aura (SPELL_ATTR0_PASSIVE) is the runner's passiveTimers' (runner.ts), not here.
 */
function scriptedPeriodics(spell: SpellInfo, held: Aura, holder: Unit): Map<number, number> {
  const out = new Map<number, number>();
  if (hasAttr(spell, ATTR.PASSIVE)) return out;
  for (const name of scriptNamesOf(spell.id)) {
    const calc = auraScripts[name]?.calcPeriodic;
    if (!calc) continue;
    for (const e of spell.effects) {
      if (!AURA_EFFECTS.has(e.effect) || !e.aura || PERIODIC_KINDS.has(e.aura) || !inEffects(held, e) || !calc[e.i]) continue;
      const amplitude = inScript(name, () => calc[e.i]!(holder));
      if (amplitude !== null) out.set(e.i, amplitude);
    }
  }
  return out;
}

/**
 * The timer of an effect a script made periodic (scriptedPeriodics): the script's amplitude (0 or less is 1000, SAE l.636–637) with the
 * ACTIVATION_TIME spell mod and the haste attribute (l.639–653, amplitudeOf), the first tick one amplitude on, the amount the effect's;
 * `scripted` marks it for cast.ts tick: AuraEffect::Update's ++m_tickNumber, UpdatePeriodic and PeriodicTick, whose switch has no case for
 * the type (SAE l.1149–1209). SPELL_ATTR5_EXTRA_INITIAL_PERIOD on such a spell is not built.
 */
function scriptedPeriodicOf(caster: Unit, spell: SpellInfo, e: EffectData, amplitude: number, at: number, maxDuration: number, stacks: number, value: number,
  speed: number | undefined, ctx: CastContext | undefined): Periodic {
  if (hasAttr(spell, EXTRA_INITIAL_PERIOD)) throw new Error(`spell ${spell.id}: a script's periodic effect with SPELL_ATTR5_EXTRA_INITIAL_PERIOD is not built`);
  const every = amplitudeOf(caster, spell, { ...e, amplitude }, speed, ctx);
  return { amount: value * stacks, every, next: at + every, effect: e.i, crit: 0, tick: 0, total: totalTicksOf(maxDuration, every), old: value * stacks, kind: e.aura, scripted: true };
}

/** The aura types whose periodic effects the runner ticks (cast.ts tick); PERIODIC_HEAL from S3a1 (heal.ts healTick). */
const PERIODIC_KINDS: ReadonlySet<number> = new Set([AURA.PERIODIC_DAMAGE, AURA.OBS_MOD_HEALTH, AURA.OBS_MOD_POWER, AURA.PERIODIC_TRIGGER_SPELL, PERIODIC_HEAL,
  PERIODIC_ENERGIZE, PERIODIC_MANA_LEECH, PERIODIC_LEECH_AURA, PERIODIC_TRIGGER_SPELL_WITH_VALUE,
  // PERIODIC_DUMMY 226: its tick is its script's OnEffectPeriodic (cast.ts checkEffects; Demonic Circle: Summon 48018).
  226]);

/**
 * A periodic effect's amplitude at apply (CalculatePeriodic SAE l.600–653): Amplitude, 0 or less is 1000 (l.605–609, l.633–635), with the
 * ACTIVATION_TIME spell mod, then times `speed` for the haste attribute (l.645–653), each int32.
 */
function amplitudeOf(caster: Unit, spell: SpellInfo, e: EffectData, speed: number | undefined, ctx?: CastContext): number {
  let every = Math.trunc(applyModF(caster, spell, OP.ACTIVATION_TIME, e.amplitude > 0 ? e.amplitude : 1000, ctx));
  if (speed !== undefined) every = Math.trunc(f(every * speed));
  if (!(every > 0)) throw new Error(`spell ${spell.id}: its periodic interval after spell mods is ${every} ms; the runner needs one above 0`);
  return every;
}

/**
 * AuraEffect::GetTotalTicks (SAE l.7094–7108): GetMaxDuration() / m_amplitude in int32, one more with SPELL_ATTR5_EXTRA_INITIAL_PERIOD
 * (`initial`); an endless aura's −1 gives 0 (and 1 with the attribute: no endless aura here has it).
 */
export const totalTicksOf = (maxDuration: number, amplitude: number, initial = false): number => (maxDuration === Infinity ? 0 : Math.trunc(maxDuration / amplitude)) + (initial ? 1 : 0);

/**
 * One periodic effect at apply (AuraEffect::CalculatePeriodic SAE l.598–664, CalculateAmount l.452–582), from the
 * effect's value (CalcValue, computed once in applyAura): the amplitude (0 or less is 1000, l.605–609 and l.633–635) with the ACTIVATION_TIME spell mod,
 * then times `speed` for the haste attribute (l.645–653); a DoT's amount after
 * damage done (l.556–575) and its crit chance; any other kind's amount is the effect's value times the stacks
 * (l.580). The first tick one amplitude on; with SPELL_ATTR5_EXTRA_INITIAL_PERIOD at `at` itself, and one tick more in the total (SAE
 * l.662–685, l.7094–7108). The runner's TICK at that ms comes before a channel's CAST_END and the aura's EXPIRE (runner.ts's kinds).
 */
function periodicOf(world: World, caster: Unit, target: Unit, spell: SpellInfo, e: EffectData, at: number, maxDuration: number, stacks: number, value: number,
  casterAuras: readonly AuraEffectView[], speed: number | undefined, ctx?: CastContext, calc?: (amount: number) => number): Periodic {
  const every = amplitudeOf(caster, spell, e, speed, ctx);
  const initial = hasAttr(spell, EXTRA_INITIAL_PERIOD);
  if (initial && maxDuration === Infinity) throw new Error(`spell ${spell.id}: an endless aura with SPELL_ATTR5_EXTRA_INITIAL_PERIOD is not built`);
  const total = totalTicksOf(maxDuration, every, initial);
  const first = initial ? at : at + every;
  if (e.aura === PERIODIC_HEAL) {
    // CalculateAmount (SAE l.566–569): SpellHealingBonusDone(…, DOT, index, m_pctMods, 1) over the effect's value; m_pctMods without
    // MOD_HEALING_DONE_PERCENT (CalculatePeriodicData SAE l.584–592), which the tick adds (l.6667–6668); × the stacks (l.580). The crit
    // chance (CalcPeriodicCritChance SAE l.1060–1080): 0 without an ABILITY_PERIODIC_CRIT aura for the spell. The scripts'
    // DoEffectCalcAmount (`calc`, SAE l.578) between the done bonus and the stacks.
    const done = healingDone(caster, target, spell, e.i, value, ctx, { kind: "dot", includeDonePct: false });
    const amount = (calc ? calc(done) : done) * stacks;
    const crit = periodicCritChance(caster, spell, casterAuras, ctx);
    return { amount, every, next: first, effect: e.i, crit, tick: 0, total, old: value * stacks, kind: PERIODIC_HEAL };
  }
  if (e.aura !== AURA.PERIODIC_DAMAGE && e.aura !== PERIODIC_LEECH_AURA) return { amount: value * stacks, every, next: first, effect: e.i, crit: 0, tick: 0, total, old: value * stacks, kind: e.aura };
  // SpellDamageBonusDone with stack 1, the scripts' DoEffectCalcAmount (`calc`, l.578), then × the stacks (SAE l.559–580); SetOldAmount(amount ×
  // stacks) before the bonus (l.553). PERIODIC_LEECH takes the same (l.557–563).
  const done = damageDone(world, caster, target, spell, e.i, value, "dot", 1, ctx);
  const amount = (calc ? calc(done) : done) * stacks;
  const crit = periodicCritChance(caster, spell, casterAuras, ctx);
  return { amount, every, next: first, effect: e.i, crit, tick: 0, total, old: value * stacks, ...(e.aura === PERIODIC_LEECH_AURA ? { kind: PERIODIC_LEECH_AURA } : {}) };
}

/** Aura::DropCharge → ModCharges(-1, mode) (SA l.1026–1046): its last charge takes it away. */
export function dropCharge(world: World, holder: Unit, aura: Aura, mode: RemoveMode, at: number): void {
  if (aura.charges === undefined) return;
  aura.charges = Math.max(0, aura.charges - 1);
  if (aura.charges === 0) removeAuraEntry(world, holder, aura, mode, at);
}

/**
 * Player::RemoveSpellMods (P l.10226–10262): each charged spell-mod aura the cast took loses a charge
 * (DropCharge(AURA_REMOVE_BY_EXPIRE)), unless its spell has a proc entry. Those are the proc system's (l.10240–10245):
 * Hot Streak's and Clearcasting's charges go at the cast's CAST phase (procs.ts). The cast forgets them.
 */
export function removeSpellMods(world: World, caster: Unit, ctx: CastContext, at: number): void {
  for (const key of [...ctx.applied]) {
    const aura = caster.auras.find((a) => auraKey(caster.id, a) === key);
    const record = aura && recordOf(aura.spell);
    if (!aura || !record || aura.charges === undefined || procOf(aura.spell)) continue;
    if (!record.effects.some((x) => x.aura === AURA.ADD_FLAT_MODIFIER || x.aura === AURA.ADD_PCT_MODIFIER)) continue;
    ctx.applied.splice(ctx.applied.indexOf(key), 1);
    dropCharge(world, caster, aura, "expire", at);
  }
}

// A boss script's runner aura (deathwhisper/script.ts applyDominateMind) reaches applyAura through the slot (hooks.ts castHooks).
castHooks.applyAura = applyAura;
