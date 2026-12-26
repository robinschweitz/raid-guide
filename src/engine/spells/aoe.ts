// The AoE damage reduction (S8a2 Task 5): Unit::CalculateAOEDamageReduction and which hits take it. A leaf module (data and mods only), so
// combat.ts (a module's hit on a model unit), taken.ts (on a runner unit) and cast.ts (the runner's own casts) share it.

import type { Unit } from "../types.ts";
import { DMG_CLASS, EFFECT, hasAttr, WEAPON_EFFECTS, type EffectData, type SpellInfo } from "./data.ts";
import { auraProductF } from "./mods.ts";

const f = Math.fround;

/** SPELL_ATTR7_TREAT_AS_NPC_AOE (SharedDefines.h l.655); SPELL_ATTR5_TREAT_AS_AREA_EFFECT (l.570); SPELL_ATTR4_IGNORE_DAMAGE_TAKEN_MODIFIERS (l.526). */
export const TREAT_AS_NPC_AOE = { ex: 7, bit: 0x04000000 };
const TREAT_AS_AREA_EFFECT = { ex: 5, bit: 0x00008000 }, IGNORE_DAMAGE_TAKEN_MODIFIERS = { ex: 4, bit: 0x00000100 };
/** SPELL_AURA_MOD_AOE_DAMAGE_AVOIDANCE 229, MOD_CREATURE_AOE_DAMAGE_AVOIDANCE 310 (SAD l.292, l.373). */
const MOD_AOE_DAMAGE_AVOIDANCE = 229, MOD_CREATURE_AOE_DAMAGE_AVOIDANCE = 310;

/**
 * Unit::CalculateAOEDamageReduction (U l.16029–16036): int32(float(damage) × the target's MOD_AOE_DAMAGE_AVOIDANCE of the
 * school), then for an NPC's AoE × its MOD_CREATURE_AOE_DAMAGE_AVOIDANCE (GetTotalAuraMultiplierByMiscMask U l.6116–6124).
 */
export function aoeDamageReduction(target: Unit, damage: number, school: number, npcCaster = false): number {
  const bySchool = (e: { misc: number }): boolean => (e.misc & school) !== 0;
  let d = Math.trunc(f(f(damage) * auraProductF(target, MOD_AOE_DAMAGE_AVOIDANCE, bySchool)));
  if (npcCaster) d = Math.trunc(f(f(d) * auraProductF(target, MOD_CREATURE_AOE_DAMAGE_AVOIDANCE, bySchool)));
  return d;
}

/**
 * The implicit targets whose selection category is AREA or CONE (SpellImplicitTargetInfo::IsArea SI l.65–68, the table
 * SI l.220–321): SpellEffectInfo::IsTargetingArea (SI l.373–376).
 */
const AREA_TARGETS: ReadonlySet<number> = new Set([7, 8, 15, 16, 20, 24, 30, 31, 33, 34, 37, 51, 52, 54, 56, 59, 60, 61, 93, 104, 108]);
export const isTargetingArea = (e: EffectData): boolean => AREA_TARGETS.has(e.target) || AREA_TARGETS.has(e.targetB);
/** SpellEffectInfo::IsAreaAuraEffect (SI l.378–388): APPLY_AREA_AURA_PARTY 35, _RAID 65, _PET 119, _FRIEND 128, _ENEMY 129, _OWNER 143. */
const AREA_AURA_EFFECTS: ReadonlySet<number> = new Set([35, 65, 119, 128, 129, 143]);
/** SPELL_EFFECT_SCHOOL_DAMAGE 2, HEALTH_LEECH 9, PERSISTENT_AREA_AURA 27. */
const SCHOOL_DAMAGE = 2, HEALTH_LEECH = 9, PERSISTENT_AREA_AURA = 27;
/** SPELL_AURA_PERIODIC_DAMAGE 3, PERIODIC_LEECH 53, PERIODIC_DAMAGE_PERCENT 89 (SAD l.66, 116, 152). */
const PERIODIC_DAMAGE_AURAS: ReadonlySet<number> = new Set([3, 53, 89]);

/**
 * SpellEffectInfo::IsAura (SI l.363–366): a unit-owned aura effect (IsUnitOwnedAuraEffect SI l.404–407: APPLY_AURA or an area aura,
 * IsAreaAuraEffect SI l.378–388) or a PERSISTENT_AREA_AURA, with an aura type. data.ts AURA_EFFECTS is the kits' part of it and lacks
 * PERSISTENT_AREA_AURA.
 */
const isAuraEffect = (e: EffectData): boolean =>
  (e.effect === EFFECT.APPLY_AURA || AREA_AURA_EFFECTS.has(e.effect) || e.effect === PERSISTENT_AREA_AURA) && e.aura !== 0;

/**
 * A module spell whose damage is a periodic aura's tick: an aura effect (isAuraEffect: APPLY_AURA, the area auras and
 * PERSISTENT_AREA_AURA, SpellEffectInfo::IsAura SI l.363–366) of PERIODIC_DAMAGE, PERIODIC_LEECH or PERIODIC_DAMAGE_PERCENT. A module
 * deals each tick as the aura's own spell id (Frost Fever 67767, Boiling Blood 72385, Impaled 69065; Coldflame 69146 and Death and Decay
 * 71001, a dynamic object's aura, whose ticks run the same AuraEffect::HandlePeriodicDamageAurasTick, SAE l.6307–6455). combat.ts
 * dealDamage deals every such hit as a tick (DamageExtra.tick: DOT).
 * A spell that strikes and then ticks on the struck (SCHOOL_DAMAGE 2 or a weapon effect beside an APPLY_AURA: Acid Burst 70744, Gut Spray 70633,
 * Infest 70541, Soul Reaper 69409, 26 Dec 2026) is not one: its module says which hits are ticks (`tick: true`), the first is the spell's own.
 */
export function isPeriodicDamage(info: SpellInfo): boolean {
  const aura = info.effects.filter((e) => isAuraEffect(e) && PERIODIC_DAMAGE_AURAS.has(e.aura));
  return aura.length > 0 && (aura.some((e) => e.effect === PERSISTENT_AREA_AURA) || !info.effects.some((e) => STRIKES.has(e.effect)));
}
/** SCHOOL_DAMAGE, WEAPON_DAMAGE_NOSCHOOL, WEAPON_PERCENT_DAMAGE, WEAPON_DAMAGE and NORMALIZED_WEAPON_DMG (SharedDefines.h SpellEffects). */
const STRIKES: ReadonlySet<number> = new Set([2, 17, 31, 58, 121]);

/**
 * A periodic damage spell whose aura is a dynamic object's (a PERSISTENT_AREA_AURA effect of a periodic damage aura): each of its ticks
 * asks the caster's SpellHitResult (HandlePeriodicDamageAurasTick SAE l.6318–6321, "Consecrate ticks can miss"; rolls.ts
 * persistentAreaTickHit). An APPLY_AURA tick rolls nothing.
 */
export const isPersistentAreaDamage = (info: SpellInfo): boolean =>
  info.effects.some((e) => e.effect === PERSISTENT_AREA_AURA && PERIODIC_DAMAGE_AURAS.has(e.aura));

/** SpellInfo::IsAffectingArea (SI l.1052–1058): an effect targeting an area, a PERSISTENT_AREA_AURA or an area aura. */
export const isAffectingArea = (info: SpellInfo): boolean =>
  info.effects.some((e) => e.effect !== 0 && (isTargetingArea(e) || e.effect === PERSISTENT_AREA_AURA || AREA_AURA_EFFECTS.has(e.effect)));

/**
 * Whether a boss module's hit with this spell takes the AoE reduction, as AzerothCore's two places decide it per effect:
 * - a periodic tick (AuraEffect::HandlePeriodicDamageAurasTick SAE l.6396–6405): the periodic damage effect an area aura, targeting an
 *   area, a PERSISTENT_AREA_AURA, or the spell TREAT_AS_AREA_EFFECT or TREAT_AS_NPC_AOE; never with IGNORE_DAMAGE_TAKEN_MODIFIERS;
 * - a direct hit (Spell::DoEffectOnLaunchTarget S l.8719–8730): its damage effect (school damage, health leech, weapon damage) an area
 *   aura, targeting an area, or a chain above 1 of a non-magic spell.
 */
export function moduleAreaHit(info: SpellInfo, periodic: boolean): boolean {
  if (periodic) {
    if (hasAttr(info, IGNORE_DAMAGE_TAKEN_MODIFIERS)) return false;
    const attr = hasAttr(info, TREAT_AS_AREA_EFFECT) || hasAttr(info, TREAT_AS_NPC_AOE);
    return info.effects.some((e) => PERIODIC_DAMAGE_AURAS.has(e.aura)
      && (attr || AREA_AURA_EFFECTS.has(e.effect) || isTargetingArea(e) || e.effect === PERSISTENT_AREA_AURA));
  }
  return info.effects.some((e) => (e.effect === SCHOOL_DAMAGE || e.effect === HEALTH_LEECH || WEAPON_EFFECTS.has(e.effect))
    && (AREA_AURA_EFFECTS.has(e.effect) || isTargetingArea(e) || ((e.chain ?? 0) > 1 && info.cast.dmgClass !== DMG_CLASS.MAGIC)));
}

/**
 * A boss module's damage at a pet or a runner player, reduced as an NPC's AoE when the spell is one (moduleAreaHit; npcCaster: the module's
 * creature is no player's, or the spell TREAT_AS_NPC_AOE): a pet's Avoidance 65220 (MOD_CREATURE_AOE_DAMAGE_AVOIDANCE −90 %), a player's
 * MOD_AOE_DAMAGE_AVOIDANCE (Feint 48659's −50 %, the rogues, 11 Dec 2026; CalculateAOEDamageReduction reads it for any target). A model
 * player's (combat.ts) is not reduced: its figure is [I].
 */
export function moduleAoeAtPet(victim: Unit, info: SpellInfo | null, periodic: boolean, damage: number, npcCaster: boolean): number {
  if ((victim.kind !== "pet" && victim.kind !== "player") || info === null || damage <= 0 || !moduleAreaHit(info, periodic)) return damage;
  return aoeDamageReduction(victim, damage, info.school, npcCaster || hasAttr(info, TREAT_AS_NPC_AOE));
}
