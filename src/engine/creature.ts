// What every scripted creature does the same way (AzerothCore's CreatureAI and Unit): its victim from
// its threat list, a cast with a cast time and its go, and melee (chase, swing on its timer). Boss
// scripts (src/engine/bosses/<id>/script.ts) build their fights on these.

import type { Aura, Unit, World } from "./types.ts";
import { emit } from "./world.ts";
import { meleeRange, victim } from "./combat.ts";
import { dist } from "./geometry.ts";
import { chase } from "./movement.ts";
import { AURA_EFFECTS, moduleCastOf, PREVENTION, recordOf, spellInfo } from "./spells/data.ts";
import { appliedEffects, controlStateOf, hasteFactor, heldAmount, isControlled } from "./spells/mods.ts";
import { handlerApplied } from "./spells/stacking.ts";
import { auraHooks, castHooks, type StrikeHit } from "./spells/hooks.ts";
import { casterState } from "./spells/state.ts";
import { range, type Rng } from "./rng.ts";

/**
 * A creature's melee weapon, as AzerothCore figures it: creature_classlevelstats' damage (the level's and expansion's
 * damage_base) and attack power, creature_template's DamageModifier, BaseAttackTime and BaseVariance.
 */
export interface CreatureWeapon {
  readonly base: number;
  readonly attackPower: number;
  readonly damageModifier: number;
  readonly attackTime: number;
  readonly variance?: number;
}

/**
 * One swing's bounds before armour: Creature::SelectLevel sets the weapon to damage_base … 1.5 × it (Creature.cpp
 * l.1553–1556); Creature::UpdateDamagePhysical (StatSystem.cpp l.1163–1172) adds attack power / 14 × BaseVariance and
 * multiplies by DamageModifier and GetAPMultiplier, the attack time in seconds; in floats, then truncated for urand
 * (Unit::CalculateDamage, Unit.cpp l.3245).
 */
export function weaponBounds(weapon: CreatureWeapon): [number, number] {
  const ap = (weapon.attackPower / 14) * (weapon.variance ?? 1), mult = (weapon.damageModifier * weapon.attackTime) / 1000;
  return [Math.trunc(Math.fround((weapon.base + ap) * mult)), Math.trunc(Math.fround((weapon.base * 1.5 + ap) * mult))];
}

/**
 * Whether a creature's white swing procs its aura of default hit mask: a proc aura without a spell_proc HitMask (an explicit row with
 * HitMask 0, or the entry SpellMgr::LoadSpellProcs makes from Spell.dbc, SpellMgr.cpp l.2262–2280) takes, for a done hit,
 * PROC_HIT_NORMAL | PROC_HIT_CRITICAL | PROC_HIT_ABSORB (SpellMgr::CanSpellTriggerProcOnEvent, SpellMgr.cpp l.941–950). Against the
 * swing's DamageInfo hit mask (U l.115–180, as procs.ts meleeHitMask): a miss, dodge, parry or an immune swing has none of them, nor a
 * block that took it all (VICTIMSTATE_BLOCKS: PROC_HIT_FULL_BLOCK and no NORMAL, l.135–137 and l.150–172); a partly blocked hit has
 * NORMAL, a wholly absorbed one ABSORB.
 */
export function procsOnDoneHit(hit: StrikeHit): boolean {
  if (hit.immune || hit.outcome === "miss" || hit.outcome === "dodge" || hit.outcome === "parry") return false;
  return !hit.fullBlock || !!hit.absorbed;
}

/** One roll of a creature's weapon damage before armour (weaponBounds). */
export function rollWeapon(rng: Rng, weapon: CreatureWeapon): number {
  const [low, high] = weaponBounds(weapon);
  return range(rng, low, high);
}

/**
 * A cast with a cast time (SMSG_SPELL_START): the unit casts until `ms` have passed; false when it cannot begin: CheckCast's refusal of a
 * module's non-triggered cast (moduleCastRefusal: the school lock, the caster's stun, confuse, fear, silence and pacify). A module's cast-time
 * cast is not triggered.
 */
export function startCast(world: World, unit: Unit, spell: number, ms: number, target: number | null, at?: { x: number; y: number; z?: number }): boolean {
  if (moduleCastRefusal(world, unit, spell)) return false;
  unit.cast = { spell, until: world.time + ms, target, started: world.time, ...(at ? { at } : {}) };
  emit(world, { e: "cast", unit: unit.id, spell, target, ms });
  return true;
}

/** Why CheckCast refuses a module's non-triggered cast (moduleCastRefusal). */
export type ModuleCastFailure = "SPELL_FAILED_NOT_READY" | "SPELL_FAILED_STUNNED" | "SPELL_FAILED_CONFUSED" | "SPELL_FAILED_FLEEING" | "SPELL_FAILED_SILENCED"
  | "SPELL_FAILED_PACIFIED";

/**
 * SPELL_ATTR6_NOT_AN_ATTACK (SD l.594), SPELL_ATTR1_IMMUNITY_PURGES_EFFECT (SD l.422), SPELL_ATTR5_ALLOW_WHILE_STUNNED, _FLEEING, _CONFUSED
 * (SD l.558, l.572–573), each in its AttributesEx word (attributesEx[n − 1]).
 */
const NOT_AN_ATTACK = 0x4, IMMUNITY_PURGES_EFFECT = 0x8000, ALLOW_WHILE_STUNNED = 0x8, ALLOW_WHILE_FLEEING = 0x20000, ALLOW_WHILE_CONFUSED = 0x40000;
/** MECHANIC_STUN 12, MECHANIC_FREEZE 13, MECHANIC_HORROR 24 (SD l.1325–1338): the stuns a SPELL_ATTR5_ALLOW_WHILE_STUNNED spell is cast under (S l.7191). */
const USABLE_IN_STUN = (1 << 12) | (1 << 13) | (1 << 24);
/** SPELL_AURA_MOD_STUN 12, SCHOOL_IMMUNITY 39, DISPEL_IMMUNITY 41, MECHANIC_IMMUNITY 77 (SAD). */
const MOD_STUN = 12, GRANTS_IMMUNITY: readonly number[] = [39, 41, 77];

/**
 * The caster's control flags as CheckCasterAuras reads them (S l.7180–7216: UNIT_FLAG_STUNNED, then _CONFUSED, then _FLEEING). A player's from
 * its held control auras (mods.ts controlStateOf, as castable.ts reads them). A creature's stun flag from its held stun auras (SetStunned
 * U l.14102–14120 sets it, SetControlled's removal clears it with the last stun aura, l.14036–14040); its confused and fleeing flags are its
 * movement generators' (ConfusedMovementGenerator DoInitialize CMG l.90, DoFinalize l.160–168; FleeingMovementGenerator DoInitialize FMG l.40,
 * DoFinalize l.59–62): the engine's controlled moves (spells/creatureControl.ts), so a script's MovementExpired (Dark Martyrdom's,
 * boss_lady_deathwhisper.cpp l.706) clears them while the aura stays.
 */
export function controlFlagOf(unit: Unit): "stun" | "confuse" | "flee" | null {
  const state = controlStateOf(unit);
  if (unit.kind === "player" || state === "stun") return state;
  return unit.move.kind === "confused" ? "confuse" : unit.move.kind === "flee" ? "flee" : null;
}

/** SpellInfo::GetAllEffectsMechanicMask (SI) of a held aura's record: its Mechanic's bit and each effect's. */
function mechanicMaskOf(spell: number): number {
  const r = recordOf(spell);
  if (!r) throw new Error(`aura ${spell}: a stun without a record (its mechanics, CheckCasterAuras S l.7198–7206) is not built`);
  return [r.mechanic ?? 0, ...r.effects.map((e) => e.mechanic ?? 0)].reduce((m, b) => (b > 0 ? m | (1 << b) : m), 0);
}

/**
 * CheckCasterAuras' foundNotStun (S l.7193–7206): a held SPELL_AURA_MOD_STUN aura whose spell's mechanic mask (GetAllEffectsMechanicMask) is
 * not empty and holds none of `mask`'s mechanics (the mechanics are at most 30: int32 bits).
 */
export function stunBeyond(unit: Unit, mask: number): boolean {
  return unit.auras.some((a) => {
    const record = recordOf(a.spell);
    if (!record) return false;
    if (!appliedEffects(unit, a, record).some((e) => e.aura === MOD_STUN)) return false;
    const held = mechanicMaskOf(a.spell);
    return held !== 0 && (held & mask) === 0;
  });
}

/**
 * Spell::CheckCast's refusal of a module's non-triggered cast (a creature's CastSpell(…, false), a bot's crowd control), null when it may go:
 * - the school lock (S l.5913): SPELL_FAILED_NOT_READY;
 * - CheckCasterAuras (S l.6269–6273, l.7138–7226): nothing with SPELL_ATTR6_NOT_AN_ATTACK (l.7144–7145); else stunned (controlFlagOf)
 *   SPELL_FAILED_STUNNED unless the spell has SPELL_ATTR5_ALLOW_WHILE_STUNNED and every held stun aura's mechanic mask is empty or within
 *   stun, freeze and horror (l.7185–7212); confused SPELL_FAILED_CONFUSED without SPELL_ATTR5_ALLOW_WHILE_CONFUSED (l.7213–7214); fleeing
 *   SPELL_FAILED_FLEEING without SPELL_ATTR5_ALLOW_WHILE_FLEEING (l.7215–7216); then, with no reason yet, silenced (isSilenced) and
 *   PreventionType SILENCE SPELL_FAILED_SILENCED, pacified (isPacified) and PreventionType PACIFY SPELL_FAILED_PACIFIED (l.7220–7226).
 * Not built (an error): the immunity exemption of a refused spell with SPELL_ATTR1_IMMUNITY_PURGES_EFFECT and an immunity aura effect
 * (l.7153–7168, l.7229–7290; no module cast has one), Glyph of Pain Suppression's case (l.7174–7175: no module's spell).
 */
export function moduleCastRefusal(world: World, unit: Unit, spell: number): ModuleCastFailure | null {
  if (schoolLocked(world, unit, spell)) return "SPELL_FAILED_NOT_READY";
  const info = moduleCastOf(spell);
  const ex = (n: number): number => info.attributesEx[n - 1] ?? 0;
  if (ex(6) & NOT_AN_ATTACK) return null;
  let failed: ModuleCastFailure | null = null;
  const flag = controlFlagOf(unit);
  if (flag === "stun") {
    if (!(ex(5) & ALLOW_WHILE_STUNNED) || stunBeyond(unit, USABLE_IN_STUN)) failed = "SPELL_FAILED_STUNNED";
  } else if (flag === "confuse" && !(ex(5) & ALLOW_WHILE_CONFUSED)) failed = "SPELL_FAILED_CONFUSED";
  else if (flag === "flee" && !(ex(5) & ALLOW_WHILE_FLEEING)) failed = "SPELL_FAILED_FLEEING";
  if (!failed) {
    if (isSilenced(unit) && info.preventionType === PREVENTION.SILENCE) failed = "SPELL_FAILED_SILENCED";
    else if (isPacified(unit) && info.preventionType === PREVENTION.PACIFY) failed = "SPELL_FAILED_PACIFIED";
  }
  if (failed && ex(1) & IMMUNITY_PURGES_EFFECT && info.effects.some((e) => AURA_EFFECTS.has(e.effect) && GRANTS_IMMUNITY.includes(e.aura)))
    throw new Error(`${unit.name}: spell ${spell} refused (${failed}) despite its own immunity (CheckCasterAuras' exemption, S l.7229–7290) is not built`);
  return failed;
}

/**
 * A module's cast ends by an interrupt: Unit::InterruptSpell(CURRENT_GENERIC_SPELL, false) of a SPELL_STATE_PREPARING cast
 * (U l.4007–4034: Spell::cancel, SMSG_SPELL_FAILURE), and its log (Spell::ExecuteLogEffectInterruptCast). The one path of every
 * interrupt of a module cast: bots.ts's class interrupts and the runner's SPELL_EFFECT_INTERRUPT_CAST (spells/cast.ts), both
 * through interruptCastEffect. The boss scripts see `unit.cast` gone.
 */
export function interruptModuleCast(world: World, unit: Unit, by: Unit): void {
  const cast = unit.cast;
  if (!cast) throw new Error(`${unit.name} is not casting: nothing to interrupt`);
  unit.cast = null;
  emit(world, { e: "interrupt", unit: unit.id, by: by.id, spell: cast.spell });
}

/** Creature::ProhibitSpellSchool (CR l.2970–2979): each school of the mask locked until `at` + `ms`. */
export function prohibitSpellSchool(unit: Unit, schoolMask: number, at: number, ms: number): void {
  for (let i = 0; i < 7; i++) if (schoolMask & (1 << i)) (unit.prohibited ??= [])[i] = at + ms;
}

/** Creature::IsSpellProhibited (CR l.2981–2993): a school of the mask locked at `now` (m_ProhibitSchoolTime ≥ now). */
export function isSpellProhibited(unit: Unit, schoolMask: number, now: number): boolean {
  const locked = unit.prohibited;
  if (!locked) return false;
  for (let i = 0; i < 7; i++) if (schoolMask & (1 << i) && (locked[i] ?? -1) >= now) return true;
  return false;
}

/**
 * Whether a module's non-triggered cast of `spell` fails now for its locked school (CheckCast S l.5913) [Fable, 24 Nov 2026]:
 * startCast's check, and the instant casts of bosses/casts.ts MODULE_INSTANTS before they go off. A unit never interrupted
 * holds no `prohibited`, so nothing is looked up (a bot's own casts, the reference runs).
 */
export function schoolLocked(world: World, unit: Unit, spell: number): boolean {
  return unit.prohibited !== undefined && isSpellProhibited(unit, moduleCastOf(spell).school, world.time);
}

/** SPELL_AURA_MOD_SILENCE 27, SPELL_AURA_MOD_PACIFY_SILENCE 60 (SpellAuraDefines.h l.90, l.123). */
const MOD_SILENCE = 27, MOD_PACIFY_SILENCE = 60;

/**
 * UNIT_FLAG_SILENCED: set by HandleAuraModSilence's apply and kept while the unit holds a silence or pacify-silence aura (SAE l.3167–3194:
 * the remove clears it only when HasSilenceAura and HasPacifySilenceAura are both false). Read from the held auras (S8a2 Task 12).
 */
export function isSilenced(unit: Unit): boolean {
  for (const aura of unit.auras) {
    const record = recordOf(aura.spell);
    // The record's effects first: appliedEffects keeps some of them, so a record without the type has none (a quick answer for every aura).
    if (record && record.effects.some((e) => e.aura === MOD_SILENCE || e.aura === MOD_PACIFY_SILENCE) && appliedEffects(unit, aura, record).some((e) => e.aura === MOD_SILENCE || e.aura === MOD_PACIFY_SILENCE)) return true;
  }
  return false;
}

/** SPELL_AURA_MOD_PACIFY 25 (SpellAuraDefines.h l.88). */
const MOD_PACIFY = 25;
/**
 * UNIT_FLAG_PACIFIED: set by HandleAuraModPacify's apply (SAE l.3196–3215) and HandleAuraModPacifyAndSilence's, kept while the unit holds a
 * pacify or pacify-silence aura (the remove clears it only when HasPacifyAura and HasPacifySilenceAura are both false). Read from the held
 * auras (S8a2 Task 14: Deterrence 19263's effect 2).
 */
export function isPacified(unit: Unit): boolean {
  for (const aura of unit.auras) {
    const record = recordOf(aura.spell);
    // The record's effects first: appliedEffects keeps some of them, so a record without the type has none (a quick answer for every aura).
    if (record && record.effects.some((e) => e.aura === MOD_PACIFY || e.aura === MOD_PACIFY_SILENCE) && appliedEffects(unit, aura, record).some((e) => e.aura === MOD_PACIFY || e.aura === MOD_PACIFY_SILENCE)) return true;
  }
  return false;
}

/**
 * HandleAuraModSilence's apply (SAE l.3174–3185): the holder's current spells (CURRENT_MELEE_SPELL to CURRENT_MAX_SPELL) of PreventionType
 * SILENCE are interrupted, InterruptSpell(type, false) (U l.4007–4035 → Spell::cancel S l.3829–3911). The handler locks no school (no
 * ProhibitSpellSchool there; only Spell::EffectInterruptCast does, SE l.3961–3964). A module's cast under way: interruptModuleCast.
 * A runner player (the silence primitive, charmed runners [Fable, 7 Dec 2026]: a player's silence on a player): his cast or channel under way
 * (CURRENT_GENERIC_SPELL, CURRENT_CHANNELED_SPELL) of PreventionType SILENCE is cancelled (cast.ts cancelCast through castHooks); a held
 * next-melee spell (CURRENT_MELEE_SPELL) or auto-repeat spell (CURRENT_AUTOREPEAT_SPELL) of that type is not built (none in the kits: the
 * next-melee spells and Auto Shot 75 are PreventionType 0 or PACIFY). A player's crowd control under way (bots.ts crowdControl's startCast,
 * a runner's or a model's: CROWD_CONTROL_CASTS) is a module's cast: interruptModuleCast, and its control does not land. A runner pet as a
 * player; a pet off the runner is not built.
 */
export function silenceApplied(world: World, holder: Unit, by: Unit, at: number): void {
  // A runner pet (a hunter's, petAI.ts; 20 Dec 2026, a charmed rogue's Improved Kick at the hunter's wolf at Deathwhisper 10H): its casts are
  // the runner's as a player's, and HandleAuraModSilence (SAE l.3167–3186) is the same for every unit.
  if (holder.kind === "player" || (holder.kind === "pet" && casterState(holder))) {
    // Scope [Fable, 7 Dec 2026]: a player's silence on a player. A creature's on a player (its diminishing returns, GAPS.md) is not built.
    if (by.kind !== "player") throw new Error(`a silence on ${holder.name} from ${by.name} (a ${by.kind}'s silence on a player) is not built`);
    const state = casterState(holder);
    if (state) {
      const silenced = (spell: number): boolean => {
        const prevention = spellInfo(spell).cast.preventionType;
        if (prevention === undefined) throw new Error(`spell ${spell}: PreventionType not exported, read under a silence (creature.ts silenceApplied)`);
        return prevention === PREVENTION.SILENCE;
      };
      if (state.melee.next && silenced(state.melee.next.spell)) throw new Error(`${holder.name}: a silence of a held next-melee spell ${state.melee.next.spell} (CURRENT_MELEE_SPELL) is not built`);
      if (state.autoRepeat && silenced(state.autoRepeat.spell)) throw new Error(`${holder.name}: a silence of an auto-repeat spell ${state.autoRepeat.spell} (CURRENT_AUTOREPEAT_SPELL) is not built`);
      if (state.casting) {
        if (state.casting.started <= at && silenced(state.casting.spell)) castHooks.cancel!(world, holder, at);
        return;
      }
    }
  } else if (holder.kind === "pet") throw new Error(`a silence on ${holder.name} (a pet off the runner) is not built`);
  // A module's cast under way: a creature's, or a player's crowd control (bots.ts crowdControl through startCast).
  const cast = holder.cast;
  if (!cast || (cast.started ?? at) > at || cast.until <= at) return;
  if (moduleCastOf(cast.spell).preventionType === PREVENTION.SILENCE) interruptModuleCast(world, holder, by);
}

/** SPELL_INTERRUPT_FLAG_INTERRUPT (SpellDefines.h l.37). */
const INTERRUPT_FLAG_INTERRUPT = 0x8;

/**
 * Spell::EffectInterruptCast (SE l.3938–3971) at LAUNCH_TARGET on a module's cast: a living unit's cast under way
 * (CURRENT_GENERIC_SPELL in SPELL_STATE_PREPARING with a cast time: a module's startCast), whose spell has PreventionType
 * SILENCE and SPELL_INTERRUPT_FLAG_INTERRUPT (l.3953–3958), is ended (l.3966) after its school is locked for `lockMs`, the
 * interrupting spell's ModSpellDuration (l.3961–3964; the caller computes it). True when it ended a cast. Not built: a
 * module channel (CURRENT_CHANNELED_SPELL with CHANNEL_INTERRUPT_FLAG_INTERRUPT; no module channels) and a player's cast
 * (Player::ProhibitSpellSchool: no raid member is an enemy here).
 */
export function interruptCastEffect(world: World, target: Unit, by: Unit, lockMs: number, at: number): boolean {
  if (!target.alive) return false;
  if (target.kind === "player") throw new Error(`an interrupt of ${target.name}'s cast (a player's) is not built`);
  const cast = target.cast;
  if (!cast || (cast.started ?? at) > at || cast.until <= at) return false;
  const info = moduleCastOf(cast.spell);
  if (info.preventionType !== PREVENTION.SILENCE || !(info.interruptFlags & INTERRUPT_FLAG_INTERRUPT)) return false;
  prohibitSpellSchool(target, info.school, at, lockMs);
  interruptModuleCast(world, target, by);
  return true;
}

/** A cast whose time has come goes off (SMSG_SPELL_GO): it ends and is returned for its effect; else null. */
export function endCast(world: World, unit: Unit): { spell: number; target: number | null } | null {
  const cast = unit.cast;
  if (!cast || cast.until > world.time) return null;
  unit.cast = null;
  emit(world, { e: "spell", unit: unit.id, spell: cast.spell, target: cast.target, ...(cast.at ? { at: { x: cast.at.x, y: cast.at.y }, ...(cast.at.z !== undefined ? { z: cast.at.z } : {}) } : {}) });
  return { spell: cast.spell, target: cast.target };
}

/**
 * UpdateVictim (CreatureAI.cpp l.350–380): SelectVictim's victim (U l.11313–11322), its threat list's current one (combat.ts
 * victim, GetCurrentVictim: kept between the 1 s timer's reselections), none while passive; a change is a target event.
 */
export function updateVictim(world: World, unit: Unit, passive: boolean): number | null {
  const id = passive ? null : victim(world, unit);
  if (unit.target !== id) { unit.target = id; emit(world, { e: "target", unit: unit.id, target: id }); }
  return id;
}

/** SPELL_AURA_MOD_MELEE_HASTE 138, MOD_MELEE_RANGED_HASTE 192, MELEE_SLOW 193, 252 (HandleModCombatSpeedPct) (SAD). */
const MELEE_HASTE = 138, MELEE_RANGED_HASTE = 192, MELEE_SLOW = 193, COMBAT_SPEED_252 = 252;
const MOD_ATTACK_POWER = 99, MOD_ATTACK_POWER_PCT = 166;

/**
 * A creature's melee attack power with its held auras, from creature_classlevelstats' `base`: each applied MOD_ATTACK_POWER effect adds
 * its amount to UNIT_MOD_ATTACK_POWER's TOTAL_VALUE (HandleAuraModAttackPower SAE l.4922–4930); Creature::UpdateAttackPowerAndDamage
 * (SS l.1084–1105) keeps base and mods apart, and GetTotalAttackPowerValue (U l.11981–11990, no victim for the weapon: SS l.1163) sums
 * them, 0 when below. The raid's AP debuffs are one at a time (group 1062, rule 4: auras.ts removeNoStackAuras). MOD_ATTACK_POWER_PCT
 * on a creature (the multiplier) is not built (an error).
 */
export function creatureAttackPower(unit: Unit, base: number): number {
  let mods = 0;
  for (const aura of unit.auras) {
    const record = recordOf(aura.spell);
    if (!record) continue;
    for (const e of appliedEffects(unit, aura, record)) {
      if (e.aura === MOD_ATTACK_POWER_PCT) throw new Error(`${unit.name} holds aura ${aura.spell} (MOD_ATTACK_POWER_PCT): a creature's attack power multiplier is not built`);
      if (e.aura === MOD_ATTACK_POWER) mods += heldAmount(aura, e);
    }
  }
  return Math.max(0, base + mods);
}

/**
 * A creature's swing time and GetAttackTime from its base attack time with its held haste and slow auras (S5a4): each applied effect,
 * in the order held, multiplies UNIT_FIELD_BASEATTACKTIME and m_modAttackSpeedPct alike by its factor (ApplyAttackTimePercentMod
 * U l.13134–13151, mods.ts hasteFactor); MOD_MELEE_HASTE through its handler's group value (HandleModMeleeSpeedPct SAE l.4840–4857:
 * a rule-3 group's larger only, stacking.ts handlerApplied, each held aura itself by identity: two DKs' Frost Fever count once, charmed
 * runners Task 7), MOD_MELEE_RANGED_HASTE as it is (HandleModMeleeRangedSpeedPct
 * l.4794–4804). GetAttackTime is uint32 of the field over the percent (Unit.h l.923–927), the swing int32 of that × the percent
 * (resetAttackTimer U l.769–772). MELEE_SLOW and 252 on a creature (their cast time part, HandleModCombatSpeedPct l.4806–4828) are not
 * built (an error). `without`: an aura left out (the state before it came); `extra`: an aura added at the end (the state before it went).
 */
export function creatureAttackTime(unit: Unit, base: number, without?: Aura, extra?: Aura): { swing: number; attackTime: number; pct: number } {
  const f = Math.fround;
  const effects: { spell: number; aura: number; misc: number; amount: number }[] = [];
  for (const aura of extra ? [...unit.auras, extra] : unit.auras) {
    if (aura === without) continue;
    const record = recordOf(aura.spell);
    if (!record) continue;
    for (const e of appliedEffects(unit, aura, record)) {
      if (e.aura === MELEE_SLOW || e.aura === COMBAT_SPEED_252) throw new Error(`${unit.name} holds aura ${aura.spell} (type ${e.aura}): a creature's combat speed (HandleModCombatSpeedPct SAE l.4806–4828) is not built`);
      if (e.aura === MELEE_HASTE || e.aura === MELEE_RANGED_HASTE) effects.push({ spell: aura.spell, aura: e.aura, misc: e.misc, amount: heldAmount(aura, e) });
    }
  }
  const applied = new Set([...handlerApplied(effects.filter((e) => e.aura === MELEE_HASTE), false, true), ...effects.filter((e) => e.aura === MELEE_RANGED_HASTE)]);
  let field = f(base), pct = f(1);
  for (const e of effects) if (applied.has(e)) { const by = hasteFactor(e.amount); field = f(field * by); pct = f(pct * by); }
  const attackTime = Math.trunc(f(field / pct));
  return { swing: Math.trunc(f(attackTime * pct)), attackTime, pct };
}

/**
 * ApplyAttackTimePercentMod's timer (U l.13138–13151) when a haste or slow aura comes or goes on a creature that swings (attackBase set
 * by melee): its remaining time keeps its share, uint32(GetAttackTime × m_modAttackSpeedPct after × max(timer, 0) / (GetAttackTime ×
 * m_modAttackSpeedPct before)), in float. swing.ts rescaleOnHaste does the same for a runner's hands. The server applies and removes each
 * factor as it comes; this recomputes from the held auras, so after a removal its floats can differ by an ulp (a swing by 1 ms).
 */
function rescaleCreatureSwing(_world: World, unit: Unit, aura: Aura, applied: boolean, at: number): void {
  if (unit.kind === "player" || unit.attackBase === undefined) return;
  if (!recordOf(aura.spell)?.effects.some((e) => e.aura === MELEE_HASTE || e.aura === MELEE_RANGED_HASTE)) return;
  const f = Math.fround;
  const now = creatureAttackTime(unit, unit.attackBase), before = applied ? creatureAttackTime(unit, unit.attackBase, aura) : creatureAttackTime(unit, unit.attackBase, undefined, aura);
  if (now.swing === before.swing) return;
  const remaining = f(f(Math.max(unit.swingAt - at, 0)) / f(before.attackTime * before.pct));
  unit.swingAt = at + Math.trunc(f(f(now.attackTime * now.pct) * remaining));
  unit.attackTime = now.attackTime;
}
auraHooks.on(rescaleCreatureSwing);

/**
 * Melee: it chases the target and swings when the swing is due and the target in reach (true), then waits its swing time: the module's
 * `interval` (its template's attack time) with its haste and slow auras (creatureAttackTime, S5a4).
 */
export function melee(world: World, unit: Unit, target: Unit, interval: number): boolean {
  // Its base and its attack time (GetAttackTime), for parry haste (spells/melee.ts parryHaste) and the rescale above.
  unit.attackBase = interval;
  const time = creatureAttackTime(unit, interval);
  unit.attackTime = time.attackTime;
  // MoveChase goes into MOTION_SLOT_ACTIVE (MotionMaster.cpp l.316–351); a fleeing or confused move holds MOTION_SLOT_CONTROLLED above it
  // (MoveFleeing l.901–923, MoveConfused l.295–311, Mutate l.984–1012: the lower slot waits), and the chase goes on when it expires
  // (MovementExpired → the active slot's generator again): no chase while the controlled move holds (spells/creatureControl.ts).
  if (unit.move.kind !== "flee" && unit.move.kind !== "confused") chase(unit, target);
  // UnitAI::DoMeleeAttackIfReady (UnitAI.cpp l.41–62): the victim in melee range and the attack ready, AttackerStateUpdate and then
  // resetAttackTimer whatever it did; AttackerStateUpdate swings nothing while pacified (UNIT_FLAG_PACIFIED, U l.2769–2772) or under
  // UNIT_STATE_LOST_CONTROL (a stun, confuse or fear, l.2776–2779). The timer runs on meanwhile (Unit::Update U l.614–625), so a swing that came
  // due under the control is lost, not kept for its end.
  if (world.time < unit.swingAt || dist(unit.pos, target.pos) > meleeRange(unit, target)) return false;
  unit.swingAt = world.time + time.swing;
  return !isPacified(unit) && !isControlled(unit);
}
