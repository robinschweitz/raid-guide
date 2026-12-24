// Healing (stage S2a2, docs/superpowers/specs/2026-11-23-blood-dk-s2-design.md "The Blood kit"; stage S3a1, the Restoration Druid):
// the launch's heal of an effect (Spell::EffectHeal SE l.1547–1667, EffectHealPct SE l.1669–1686), the healing done (Unit::SpellHealingBonusDone
// U l.9364–9482, SpellPctHealingModsDone U l.9278–9362, SpellBaseHealingBonusDone U l.9614–9642) and taken (SpellHealingBonusTaken U
// l.9484–9608), the crit bonus (SpellCriticalHealingBonus U l.9239–9276), and the hit (Spell::DoAllEffectOnTarget S l.2827–2878:
// HealBySpell U l.8169–8183, DealHeal U l.7873–7905), with the caster's heal log. The parts no kit meets are errors where met.
// Floats are AzerothCore's (Math.fround), Math.trunc each conversion to an integer.

import type { Aura, Periodic, Unit, World } from "../types.ts";
import { emit } from "../world.ts";
import { unitRng, type Rng } from "../rng.ts";
import { ATTR, bonusOf, DMG_CLASS, EFFECT, hasAttr, recordOf, spellInfo, type EffectData, type SpellInfo } from "./data.ts";
import { rollChance } from "./rolls.ts";
import { forwardAssistThreat, hasSwiftmendState } from "./cast.ts";
import { removeAuraEntry } from "../combat.ts";
import { holds } from "./scripts/common.ts";
import { procPeriodicHeal } from "./procs.ts";
import { addPct, applyModF, AURA, auraEffectsOf, auraProductF, auraSum, isAffected, moduleHealingPcts, OP, type CastContext } from "./mods.ts";
import { effectValue } from "./damage.ts";
import { isRangedWeaponSpell } from "./melee.ts";
import { totalAttackPower } from "../character/sheet.ts";
import { casterState } from "./state.ts";
import { registeredOwner } from "../petOwners.ts";

const f = Math.fround;

/**
 * SPELL_AURA_PERIODIC_HEAL 8, MOD_CRITICAL_HEALING_AMOUNT 50, MOD_HEALING 115, MOD_HEALING_PCT 118, MOD_HEALING_DONE_PERCENT 136,
 * MOD_HOT_PCT 259, MOD_HEALING_RECEIVED 283, SCHOOL_HEAL_ABSORB 301 (SAD l.20, 113, 178, 181, 199, 322, 346, 364).
 */
const PERIODIC_HEAL = 8, MOD_CRITICAL_HEALING_AMOUNT = 50, MOD_HEALING = 115, MOD_HEALING_PCT = 118, MOD_HEALING_DONE_PERCENT = 136,
  MOD_HOT_PCT = 259, MOD_HEALING_RECEIVED = 283, SCHOOL_HEAL_ABSORB = 301;
/** SPELLFAMILY_POTION 13, SPELLFAMILY_DRUID 7, SPELLFAMILY_DEATHKNIGHT 15 (SharedDefines.h); Tenacity 58549 (U l.9502–9504). */
const FAMILY_POTION = 13, FAMILY_DRUID = 7, FAMILY_DEATHKNIGHT = 15, TENACITY = 58549;
/** Impurity's SpellIconID (GetDummyAuraEffect(SPELLFAMILY_DEATHKNIGHT, 1986, 0), U l.9405). */
const IMPURITY_ICON = 1986;
/** SPELL_ATTR6_IGNORE_HEALTH_MODIFIERS (SharedDefines.h l.619). */
const IGNORE_HEALTH_MODIFIERS = { ex: 6, bit: 0x08000000 };
/**
 * The OVERRIDE_CLASS_SCRIPTS misc values the healing done reads (U l.9303–9327 in the percent, l.9387–9396 in the bonus) that are not built:
 * an error where met. Test of Faith's 21, 6935 and 6918 are built (pctHealingDone, the Holy Priest, 17 Dec 2026).
 */
const HEAL_CLASS_SCRIPTS: ReadonlySet<number> = new Set([7798, 7871, 4415, 4953, 3736]);
/** Test of Faith's class scripts (U l.9313–9318: "case 21: // Test of Faith", 6935, 6918; the Holy premade's rank 3 47560 holds 6918). */
const TEST_OF_FAITH_SCRIPTS: ReadonlySet<number> = new Set([21, 6935, 6918]);
/** The Priest T9 Healing 4P bonus (U l.9353–9356: GetAuraEffect(67202, EFFECT_0) for the Empowered Renew heal 63544). */
const PRIEST_T9_HEALING_4P = 67202, EMPOWERED_RENEW_HEAL = 63544;
/** Rejuvenation, Regrowth, Lifebloom, Wild Growth: SpellFamilyFlags 0x50, 0x4000010, 0 (U l.9520–9524). */
const NOURISH_HOTS: [number, number, number] = [0x50, 0x4000010, 0];
/** AURA_STATE_SWIFTMEND (SharedDefines.h l.1295): the TargetAuraState EffectHeal's Swiftmend case reads (SE l.1578). */
const AURA_STATE_SWIFTMEND = 15;
/** Lifebloom's final bloom (SPELL_DRUID_LIFEBLOOM_FINAL_HEAL, spell_druid.cpp), which EffectHeal leaves as it is (SE l.1645). */
const LIFEBLOOM_BLOOM = 33778;
/** The Glyph of Swiftmend (SE l.1633): Swiftmend keeps the HoT. */
const GLYPH_OF_SWIFTMEND = 54824;

/** Unit::CountPctFromMaxHealth (Unit.h): CalculatePct(GetMaxHealth(), pct), uint32 of float(maxHp) × float(pct) / 100. */
export const pctOfMaxHealth = (unit: Unit, pct: number): number => Math.trunc(f(f(f(unit.maxHp) * f(pct)) / 100));

/**
 * Unit::SpellPctHealingModsDone (U l.9278–9362): 1 for SPELL_ATTR3_IGNORE_CASTER_MODIFIERS, SPELL_ATTR6_IGNORE_HEALTH_MODIFIERS
 * and a potion; else the product of MOD_HEALING_DONE_PERCENT (GetTotalAuraMultiplier) when `includeDonePct` (U l.9298–9299: false
 * for a HoT's amount at apply, CalculatePeriodicData SAE l.584–592, whose tick multiplies it, SAE l.6667–6668). Its class scripts,
 * in the caster's aura order (l.9301–9333, IsAffectedOnSpell): Test of Faith (21, 6935, 6918) AddPct of its amount when the victim's
 * HealthBelowPct(50) (Unit.h l.1130: GetHealth() < CountPctFromMaxHealth(50)); the glyphs of Regrowth and Lesser Healing Wave are an error
 * (checkHealClassScripts). Its by-id cases: Healing Stream Totem 52042, and the priest's Empowered Renew heal 63544 with the T9 healing 4P
 * 67202's effect 0 (l.9353–9356; the Holy Priest, 17 Dec 2026).
 */
function pctHealingDone(caster: Unit, victim: Unit, spell: SpellInfo, includeDonePct: boolean): number {
  if (hasAttr(spell, ATTR.IGNORE_CASTER_MODIFIERS) || hasAttr(spell, IGNORE_HEALTH_MODIFIERS) || spell.family === FAMILY_POTION) return f(1);
  let mod = includeDonePct ? f(auraProductF(caster, MOD_HEALING_DONE_PERCENT)) : f(1);
  for (const e of auraEffectsOf(caster))
    if (e.aura === AURA.OVERRIDE_CLASS_SCRIPTS && TEST_OF_FAITH_SCRIPTS.has(e.misc) && isAffected(spell, e.family, e.classMask) && victim.hp < pctOfMaxHealth(victim, 50))
      mod = addPct(mod, e.amount);
  if (spell.id === EMPOWERED_RENEW_HEAL) {
    const t9 = auraEffectsOf(caster).find((e) => e.spell === PRIEST_T9_HEALING_4P && e.i === 0);
    if (t9) mod = addPct(mod, t9.amount);
  }
  // Healing Stream Totem's heal 52042 (U l.9341–9352; totems.ts, 17 Dec 2026), with `caster` the totem's owner (the redirect at the
  // function's head, l.9280–9283, and `owner = GetOwner() ? GetOwner() : this`, l.9303): the Glyph of Healing Stream Totem 55456's effect 0,
  // then Restorative Totems' DUMMY, GetDummyAuraEffect(SPELLFAMILY_SHAMAN, icon 338, effect 1) (U l.5597–5609), each AddPct.
  if (spell.id === 52042) {
    const glyph = auraEffectsOf(caster).find((e) => e.spell === GLYPH_OF_HEALING_STREAM_TOTEM && e.i === 0);
    if (glyph) mod = addPct(mod, glyph.amount);
    const restorative = restorativeTotemsOf(caster);
    if (restorative !== undefined) mod = addPct(mod, restorative);
  }
  return mod;
}

/** SPELL_SHAMAN_GLYPH_OF_HEALING_STREAM_TOTEM (SHA l.47); SHAMAN_ICON_ID_RESTORATIVE_TOTEMS (SHA l.93); SPELLFAMILY_SHAMAN 11. */
export const GLYPH_OF_HEALING_STREAM_TOTEM = 55456;
const ICON_RESTORATIVE_TOTEMS = 338, FAMILY_SHAMAN = 11;
/**
 * Restorative Totems' amount: the unit's first DUMMY aura effect 1 of SPELLFAMILY_SHAMAN with icon 338 (GetDummyAuraEffect U l.5597–5609;
 * GetAuraEffect(SPELL_AURA_DUMMY, SPELLFAMILY_SHAMAN, icon, 1), spell_sha_healing_stream_totem SHA l.858–860), or undefined.
 */
export function restorativeTotemsOf(unit: Unit): number | undefined {
  return auraEffectsOf(unit).find((e) => e.aura === AURA.DUMMY && e.i === 1 && e.family === FAMILY_SHAMAN && recordOf(e.spell)?.icon === ICON_RESTORATIVE_TOTEMS)?.amount;
}

/** The healing done's class scripts (OVERRIDE_CLASS_SCRIPTS of the caster that affect the spell): an error where met. */
function checkHealClassScripts(caster: Unit, spell: SpellInfo): void {
  for (const e of auraEffectsOf(caster))
    if (e.aura === AURA.OVERRIDE_CLASS_SCRIPTS && HEAL_CLASS_SCRIPTS.has(e.misc) && isAffected(spell, e.family, e.classMask))
      throw new Error(`spell ${spell.id}: the healing class script ${e.misc} of aura ${e.spell} (U l.9303–9327, l.9387–9396) is not built`);
}

/** Unit::CalculateLevelPenalty (U l.3248–3266) for a player: 1 for SpellLevel 0 or at or above MaxLevel; else AddPct(min(1, (SpellLevel + 6) / level), −penalty below 20). */
export function levelPenalty(caster: Unit, spell: SpellInfo): number {
  if (caster.kind !== "player") return 1;
  const lvl = spell.cast.spellLevel, max = spell.cast.maxLevel;
  if (lvl <= 0 || lvl >= max) return 1;
  const penalty = lvl < 20 ? f(f(20 - lvl) * f(3.75)) : 0;
  let factor = f(f(lvl + 6) / caster.level);
  if (factor > 1) factor = 1;
  return addPct(factor, -penalty);
}

/**
 * SpellBaseHealingBonusDone (U l.9614–9642): the sheet's healing power (items' spell power, MOD_HEALING_DONE, the stat and attack-power
 * shares of the passive auras, sheet.ts) and the MOD_HEALING_DONE auras held in the fight for the school (misc 0 or the school's bit).
 */
export function healingPowerOf(caster: Unit, spell: SpellInfo): number {
  const { sheet, ...fight } = caster;
  const held = caster.auras.length === 0 ? 0 : auraSum(fight, AURA.MOD_HEALING_DONE, (e) => !e.misc || (e.misc & spell.school) !== 0);
  return Math.trunc(sheet?.healingPower ?? 0) + held;
}

/** A heal's damage type (DIRECT_DAMAGE or DOT), its stacks (SpellHealingBonusDone's `stack`), and whether MOD_HEALING_DONE_PERCENT counts. */
export interface HealOpts { kind?: "direct" | "dot"; stack?: number; includeDonePct?: boolean }

/**
 * Unit::SpellHealingBonusDone (U l.9364–9482) of a player's heal:
 * - a potion's amount as it is (l.9372–9373); DoneTotalMod is SpellPctHealingModsDone (l.9377), with includeHealingDonePct false for
 *   a HoT's amount at apply (CalculatePeriodicData SAE l.584–592: the tick multiplies it, SAE l.6667–6668);
 * - the class scripts' DoneAdvertisedBenefit (l.9381–9396): an error where met (checkHealClassScripts);
 * - spell_bonus_data's direct or dot coefficient (l.9414–9433; its AP shares are an error: no druid row has one); without a row, a
 *   DAMAGE_CLASS_NONE spell returns the amount (l.9436–9440), else the effect's BonusMultiplier;
 * - DoneTotal += int32(power × coeff (×100, BONUS_MULTIPLIER, ÷100) × the level penalty × stack) when the power is not 0 (l.9443–9452);
 * - a leech or funnel spell's DoneTotal 0 (l.9454–9467);
 * - float(amount + DoneTotal) × DoneTotalMod, the DOT or DAMAGE spell mod, uint32 of at least 0 (l.9470–9481).
 * Rune Tap and Death Strike's heal keep their numbers: neither has a row, Death Strike's 45470 is DAMAGE_CLASS_NONE, and Rune Tap's
 * BonusMultiplier is 0, so DoneTotal stays 0.
 */
export function healingDone(caster: Unit, _victim: Unit, spell: SpellInfo, i: number, amount: number, ctx?: CastContext, opts: HealOpts = {}): number {
  // A totem's heal takes its owner's bonus (totems.ts, 17 Dec 2026): SpellHealingBonusDone returns the owner's (U l.9366–9370).
  if (caster.kind === "totem") return healingDone(registeredOwner(caster), _victim, spell, i, amount, ctx, opts);
  const kind = opts.kind ?? "direct", stack = opts.stack ?? 1;
  if (spell.family === FAMILY_POTION) return amount;
  checkHealClassScripts(caster, spell);
  const mod = pctHealingDone(caster, _victim, spell, opts.includeDonePct ?? true);
  const row = bonusOf(spell.id);
  let coeff: number;
  // spell_bonus_data's AP share (U l.9422–9436; 17 Dec 2026: Seal of Light's heal 20167, ap_bonus 0.15): DoneTotal += int32(the share ×
  // ApCoeffMod × stack × GetTotalAttackPowerValue(BASE_ATTACK); a ranged weapon spell's RANGED_ATTACK is not built). ApCoeffMod is 1 but for a
  // Death Knight spell under Impurity (l.9400–9409), an error there.
  let apShare = 0;
  if (row) {
    const ap = kind === "dot" ? row.apDot : row.ap;
    if (ap > 0) {
      if (spell.family === FAMILY_DEATHKNIGHT && auraEffectsOf(caster).some((e) => e.aura === AURA.DUMMY && e.i === 0 && e.family === FAMILY_DEATHKNIGHT && recordOf(e.spell)?.icon === IMPURITY_ICON)) throw new Error(`spell ${spell.id}: a Death Knight heal's AP share (Impurity's ApCoeffMod, U l.9400–9409) is not built`);
      if (isRangedWeaponSpell(spell) && spell.cast.dmgClass !== DMG_CLASS.MELEE) throw new Error(`spell ${spell.id}: a ranged heal's AP share (U l.9427, l.9434) is not built`);
      if (!caster.sheet) throw new Error(`spell ${spell.id}: a heal's AP share needs the caster's sheet`);
      apShare = Math.trunc(f(f(f(ap) * stack) * f(totalAttackPower(caster.sheet))));
    }
    coeff = f(kind === "dot" ? row.dot : row.direct);
  } else {
    if (spell.cast.dmgClass === DMG_CLASS.NONE) return amount;
    coeff = f(spell.effects.find((e) => e.i === i)?.bonusMultiplier ?? 0);
  }
  let total = apShare;
  const power = healingPowerOf(caster, spell);
  if (power) {
    const factorMod = f(levelPenalty(caster, spell) * stack);
    coeff = f(f(applyModF(caster, spell, OP.BONUS_MULTIPLIER, f(coeff * 100), ctx)) / 100);
    total += Math.trunc(f(f(power * coeff) * factorMod));
  }
  // A leech or funnel spell's DoneTotal is 0 (U l.9458–9470): PERIODIC_LEECH 53, PERIODIC_HEALTH_FUNNEL 62, or a HEALTH_LEECH 9 effect.
  if (spell.effects.some((e) => (e.effect === EFFECT.APPLY_AURA && (e.aura === 53 || e.aura === 62)) || e.effect === 9)) total = 0;
  let heal = f(f(amount + total) * mod);
  heal = applyModF(caster, spell, kind === "dot" ? OP.DOT : OP.DAMAGE, heal, ctx);
  return Math.max(0, Math.trunc(heal));
}

/** flag96::HasFlag over a spell's family flags: any bit of the mask. */
function hasAnyFlag(id: number, mask: [number, number, number]): boolean {
  const flags = recordOf(id)?.familyFlags;
  return flags !== undefined && ((flags[0] & mask[0]) | (flags[1] & mask[1]) | (flags[2] & mask[2])) !== 0;
}

/**
 * Unit::SpellHealingBonusTaken (U l.9484–9608):
 * - AddPct of the smallest negative, then the largest positive MOD_HEALING_PCT (l.9487–9499: GetMaxNegativeAuraModifier,
 *   GetMaxPositiveAuraModifier); Tenacity is an error (never held in a raid);
 * - Nourish (a druid spell of family flags [1] 0x2000000): × 1.2 when the target holds a PERIODIC_HEAL of the caster's whose spell has
 *   any of Rejuvenation's, Regrowth's, Lifebloom's or Wild Growth's family flags (l.9512–9529, flag96::HasFlag; the aura's family is
 *   not read there);
 * - DOT: AddPct of the smallest negative, then the largest positive MOD_HOT_PCT (l.9531–9541);
 * - without a bonus row a DAMAGE_CLASS_NONE spell returns uint32(amount × that) (l.9549–9556);
 * - MOD_HEALING (flat, of the school) with its default coefficient: an error where met (l.9558–9576);
 * - × MOD_HEALING_RECEIVED of this caster on the spell (l.9578–9584); a positive bonus dropped for SPELL_ATTR6_IGNORE_HEALTH_MODIFIERS
 *   (SPELL_ATTR0_CU_NO_POSITIVE_TAKEN_BONUS comes from spell_custom_attr: no kit heal has a row) (l.9599–9604); uint32 of at least 0.
 * `stack` only scales the flat MOD_HEALING share, which is an error here.
 */
export function healingTaken(caster: Unit, victim: Unit, spell: SpellInfo, amount: number, opts: { kind?: "direct" | "dot" } = {}): number {
  const held = auraEffectsOf(victim);
  let mod = f(1);
  const pcts = [...held.filter((e) => e.aura === MOD_HEALING_PCT).map((e) => e.amount), ...moduleHealingPcts(victim)];
  const minval = Math.min(0, ...pcts), maxval = Math.max(0, ...pcts);
  if (minval) mod = addPct(mod, minval);
  if (maxval) mod = addPct(mod, maxval);
  // Tenacity's AddPct of its effect 0 (a battleground buff, never held in a raid).
  if (held.some((e) => e.spell === TENACITY)) throw new Error(`${victim.name}: Tenacity's healing taken (U l.9502–9504) is not built`);
  if (spell.family === FAMILY_DRUID && spell.familyFlags[1] & 0x2000000
    && held.some((e) => e.aura === PERIODIC_HEAL && e.source === caster.id && hasAnyFlag(e.spell, NOURISH_HOTS)))
    mod = f(mod * f(1.2));
  if (opts.kind === "dot") {
    const hots = held.filter((e) => e.aura === MOD_HOT_PCT).map((e) => e.amount);
    const lo = Math.min(0, ...hots), hi = Math.max(0, ...hots);
    if (lo) mod = addPct(mod, lo);
    if (hi) mod = addPct(mod, hi);
  }
  if (!bonusOf(spell.id) && spell.cast.dmgClass === DMG_CLASS.NONE) return Math.max(0, Math.trunc(f(f(amount) * mod)));
  const flat = held.filter((e) => e.aura === MOD_HEALING && (e.misc & spell.school) !== 0).reduce((a, e) => a + e.amount, 0);
  if (flat) throw new Error(`${victim.name}: the MOD_HEALING taken bonus (U l.9559–9576) is not built`);
  mod = f(mod * auraProductF(victim, MOD_HEALING_RECEIVED, (e) => e.source === caster.id && isAffected(spell, e.family, e.classMask)));
  if (hasAttr(spell, IGNORE_HEALTH_MODIFIERS) && mod > 1) mod = f(1);
  return Math.max(0, Math.trunc(f(f(amount) * mod)));
}

/**
 * A model's heal (bots.ts, spell 0) on a runner unit (spells/taken.ts modelHeal): SpellHealingBonusTaken's part that needs no
 * spell (U l.9484–9556), AddPct of the smallest negative and then the largest positive MOD_HEALING_PCT, uint32 of at least 0.
 * A held MOD_HEALING, MOD_HEALING_RECEIVED, SCHOOL_HEAL_ABSORB or Tenacity reads the spell (its school, family or
 * caster), which a model has none of: an error.
 */
export function modelHealingTaken(victim: Unit, amount: number): number {
  const held = auraEffectsOf(victim);
  const spellBound = held.find((e) => e.aura === MOD_HEALING || e.aura === MOD_HEALING_RECEIVED || e.aura === SCHOOL_HEAL_ABSORB || e.spell === TENACITY);
  if (spellBound) throw new Error(`${victim.name} holds aura ${spellBound.spell} (aura type ${spellBound.aura}), which reads the heal's spell: a model's heal on it is not built`);
  const pcts = [...held.filter((e) => e.aura === MOD_HEALING_PCT).map((e) => e.amount), ...moduleHealingPcts(victim)];
  let mod = f(1);
  const minval = Math.min(0, ...pcts), maxval = Math.max(0, ...pcts);
  if (minval) mod = addPct(mod, minval);
  if (maxval) mod = addPct(mod, maxval);
  return Math.max(0, Math.trunc(f(f(amount) * mod)));
}

/**
 * One heal effect's heal at the launch: its value (`damage`, at least 0), for HEAL_PCT a percent of the target's maximum health
 * (EffectHealPct SE l.1674–1683), done by the original caster, then taken. EffectHeal's special cases (SE l.1564–1645): Swiftmend
 * (swiftmendHeal) and Lifebloom's bloom 33778, which takes neither done nor taken (l.1645): its amount is the script's (CastCustomSpell's
 * base point 0, D l.679) through CalcValue of the casting unit (`unitCaster`, Spell::m_caster: Unit::CalculateSpellDamage). Vessel of
 * the Naaru 45064, Death Pact and Corrupted Healing 23401 (l.1653–1661) are errors where met; every other heal (Healing Touch,
 * Regrowth's heal) takes the default done and taken (l.1640–1645). 0 for a dead target. `out.rolled` gets the effect's value before
 * the done bonus (the heal log's `rolled`, for the tests and S3b's comparisons).
 */
export function launchHeal(world: World, healer: Unit, target: Unit, spell: SpellInfo, e: EffectData, rng: Rng, ctx: CastContext, at: number,
  amounts?: Record<number, number>, unitCaster: Unit = healer, out?: { rolled?: number; beforeTaken?: number }, launchTarget?: (value: number) => number): number {
  if (e.effect === EFFECT.HEAL && (spell.id === 45064 || (spell.family === FAMILY_DEATHKNIGHT && spell.familyFlags[0] & 0x00080000)))
    throw new Error(`spell ${spell.id}: EffectHeal's case for it (SE l.1564–1645) is not built`);
  if (e.effect === EFFECT.HEAL && healer.auras.some((a) => a.spell === 23401)) throw new Error(`${healer.name}: Corrupted Healing 23401 (SE l.1653–1661) is not built`);
  if (!target.alive) return 0;
  if (e.effect === EFFECT.HEAL && spell.id === LIFEBLOOM_BLOOM) return Math.max(0, effectValue(unitCaster, spell, e, rng, ctx, amounts?.[e.i]));
  let value = effectValue(healer, spell, e, rng, ctx, amounts?.[e.i]);
  // The script's OnEffectLaunchTarget (SetEffectValue) before the default handler (S7a2 Task 2: Prayer of Mending's heal).
  if (launchTarget) value = launchTarget(value);
  if (out) out.rolled = (out.rolled ?? 0) + value;
  if (value < 0) return 0;
  // Swiftmend's case (SE l.1577–1635) needs the state at the launch too (HasAuraState, l.1578); without it the default path below.
  if (e.effect === EFFECT.HEAL && spell.cast.auraStates?.[1] === AURA_STATE_SWIFTMEND && hasSwiftmendState(unitCaster, target, spell))
    return swiftmendHeal(world, healer, target, spell, value, ctx, at);
  const base = e.effect === EFFECT.HEAL_PCT ? pctOfMaxHealth(target, value) : value;
  const done = healingDone(healer, target, spell, e.i, base, ctx);
  // EffectHeal's m_damageBeforeTakenMods −= addhealth (SE l.1648; EffectHealPct sets none, l.1674–1683).
  if (out && e.effect === EFFECT.HEAL) out.beforeTaken = (out.beforeTaken ?? 0) + done;
  return healingTaken(healer, target, spell, done);
}

/** Rejuvenation 0x10 and Regrowth 0x40 in SpellFamilyFlags[0] (SE l.1588, l.1617–1623). */
const REJUVENATION_FLAG = 0x10;

/**
 * EffectHeal's Swiftmend case (SE l.1577–1635), `value` its effect's (bp 0 + 1: 1, `addhealth = damage` l.1562):
 * - of the target's PERIODIC_HEAL effects of a druid spell with family flags [0] & 0x50, the shortest-lasting of the caster's, else
 *   of anyone's (strict <: the first of equal ones, in the holder's aura order; l.1583–1598); none: nothing (l.1600–1604, its log);
 * - tickheal = its amount, × the aura caster's MOD_HEALING_DONE_PERCENT (int32), then SpellHealingBonusTaken(auraCaster, its spell, DOT)
 *   (l.1606–1612), both only while the aura's caster is in the world;
 * - × 4 for Rejuvenation (flags [0] & 0x10), else 6 (Regrowth) (l.1617–1623), + the value; SPELLMOD_DAMAGE of the caster (Genesis,
 *   l.1626–1628), int32;
 * - without the Glyph of Swiftmend 54824 the caster's target loses that aura (RemoveAura by id and caster, AURA_REMOVE_BY_DEFAULT, l.1633–1635).
 * No healing done or taken of Swiftmend itself: the else-if chain skips them (l.1637–1650).
 */
function swiftmendHeal(world: World, healer: Unit, target: Unit, spell: SpellInfo, value: number, ctx: CastContext, at: number): number {
  const candidates = target.auras.filter((a) => a.periodic?.kind === PERIODIC_HEAL && hasAnyFlag(a.spell, [0x50, 0, 0]) && recordOf(a.spell)!.family === FAMILY_DRUID);
  if (target.auras.some((a) => a.periodicAlso?.some((p) => p.kind === PERIODIC_HEAL) && hasAnyFlag(a.spell, [0x50, 0, 0])))
    throw new Error(`${target.name}: a Rejuvenation or Regrowth with a second PERIODIC_HEAL effect (SE l.1580) is not built`);
  const shortest = (list: Aura[]): Aura | undefined => list.reduce<Aura | undefined>((m, a) => (!m || a.until < m.until ? a : m), undefined);
  const aura = shortest(candidates.filter((a) => a.source === healer.id)) ?? shortest(candidates.filter((a) => a.source !== healer.id));
  if (!aura) return 0;
  const auraCaster = world.units[aura.source];
  let tick = aura.periodic!.amount;
  if (auraCaster) {
    tick = Math.trunc(f(f(tick) * f(auraProductF(auraCaster, MOD_HEALING_DONE_PERCENT))));
    tick = healingTaken(auraCaster, target, spellInfo(aura.spell), tick, { kind: "dot" });
  }
  const count = recordOf(aura.spell)!.familyFlags[0] & REJUVENATION_FLAG ? 4 : 6;
  const heal = Math.trunc(applyModF(healer, spell, OP.DAMAGE, value + tick * count, ctx));
  if (!holds(healer, GLYPH_OF_SWIFTMEND)) removeAuraEntry(world, target, aura, "default", at);
  return heal;
}

/**
 * Unit::SpellCriticalHealingBonus (U l.9239–9276) as the hit calls it, without a victim (S l.2832): +100 % for melee and
 * ranged, else +50 % (int32); the CRIT_DAMAGE_BONUS spell mod on the bonus; added when above 0; then × the caster's
 * MOD_CRITICAL_HEALING_AMOUNT (GetTotalAuraMultiplier), uint32.
 */
export function critHeal(caster: Unit, spell: SpellInfo, heal: number, ctx?: CastContext): number {
  let bonus = spell.cast.dmgClass === DMG_CLASS.MELEE || spell.cast.dmgClass === DMG_CLASS.RANGED ? heal : Math.trunc(heal / 2);
  bonus = Math.trunc(applyModF(caster, spell, OP.CRIT_DAMAGE_BONUS, bonus, ctx));
  if (bonus > 0) heal += bonus;
  return Math.trunc(f(f(heal) * auraProductF(caster, MOD_CRITICAL_HEALING_AMOUNT)));
}

/**
 * HealBySpell (U l.8169–8183): a heal absorb is an error (CalcHealAbsorb U l.2704); DealHeal (U l.7873–7905): ModifyHealth up to the
 * maximum; the heal event with the gain and, above 0, the overheal (SendHealSpellLog U l.8152–8167: overheal = heal − gain; S3c1, after
 * Fable's decision 1 of 25 Nov 2026 kept it in the heal log until then, S3a2's handover note 1); the caster's heal log with the heal,
 * the gain and the overheal. Returns the gain.
 */
export function healBySpell(world: World, healer: Unit, target: Unit, spell: SpellInfo, heal: number, crit: boolean, opts: { at: number; tick?: boolean; rolled?: number }): number {
  if (auraEffectsOf(target).some((e) => e.aura === SCHOOL_HEAL_ABSORB && (e.misc & spell.school) !== 0)) throw new Error(`${target.name}: heal absorbs (CalcHealAbsorb U l.2704) are not built`);
  if (!target.alive || heal <= 0) return 0;
  const gain = Math.min(heal, target.maxHp - target.hp);
  target.hp += gain;
  // A HoT tick's SPELL_PERIODIC_AURA_LOG (SAE l.6694) carries `tick` (S3a1 Task 4: no golden run has a PERIODIC_HEAL).
  emit(world, { e: "heal", source: healer.id, unit: target.id, spell: spell.id, amount: gain, ...(heal - gain > 0 ? { overheal: heal - gain } : {}), ...(crit ? { crit: true as const } : {}), ...(opts.tick ? { tick: true as const } : {}) });
  casterState(healer)?.heals.push({ spell: spell.id, target: target.id, at: opts.at, heal, gain, overheal: heal - gain, crit, tick: opts.tick ?? false,
    ...(opts.rolled !== undefined ? { rolled: opts.rolled } : {}) });
  return gain;
}

/** SPELL_AURA_MOD_CRIT_PERCENT_VERSUS 169 (SAD): SpellCriticalHealingBonus with a victim reads it (U l.9256–9260). */
const MOD_CRIT_PERCENT_VERSUS = 169;

/**
 * HandlePeriodicHealAurasTick (SAE l.6598–6736) of a PERIODIC_HEAL of a unit aura: nothing for a dead holder (l.6600, the tick still
 * counts); max(amount, 0) × the caster's MOD_HEALING_DONE_PERCENT (l.6667–6668, int32), SpellHealingBonusTaken DOT (l.6670), the crit
 * (SpellCriticalHealingBonus with the victim, l.6673–6675: +50 %; its MOD_CRIT_PERCENT_VERSUS part is an error where held), DealHeal
 * (healBySpell, `tick`), the threat (0.5 × gain, a paladin's halved, with the modifiers: ForwardThreatForAssistingMe's default,
 * l.6701–6705), the procs (procs.ts procPeriodicHeal, l.6729–6735). Immunity to periodic ticks (l.6603), Health Funnel (l.6610, l.6712)
 * and a permanent aura at full health (l.6614) are none of the runner's.
 */
export function healTick(world: World, caster: Unit, holder: Unit, held: Aura, p: Periodic, at: number): void {
  // The tick is counted by cast.ts tick (AuraEffect::Update SAE l.940, before UpdatePeriodic's hooks).
  if (!holder.alive) return;
  const spell = spellInfo(held.spell);
  let heal = Math.trunc(f(f(Math.max(p.amount, 0)) * f(auraProductF(caster, MOD_HEALING_DONE_PERCENT))));
  heal = healingTaken(caster, holder, spell, heal, { kind: "dot" });
  const crit = rollChance(unitRng(world, caster), p.crit);
  if (crit) {
    if (auraEffectsOf(caster).some((e) => e.aura === MOD_CRIT_PERCENT_VERSUS)) throw new Error(`${caster.name}: a HoT crit's MOD_CRIT_PERCENT_VERSUS (U l.9256–9260) is not built`);
    heal = critHeal(caster, spell, heal);
  }
  const gain = healBySpell(world, caster, holder, spell, heal, crit, { at, tick: true });
  forwardAssistThreat(world, caster, holder, f(f(gain * 0.5) * (caster.cls === "paladin" ? 0.5 : 1)), spell, { modifiers: true });
  procPeriodicHeal(world, caster, holder, spell, { heal, crit, gain }, at);
}
