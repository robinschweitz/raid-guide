// Healing (stage S2a2, docs/superpowers/specs/2026-11-23-blood-dk-s2-design.md "The Blood kit"): the launch's heal of an effect
// (Spell::EffectHeal SE l.1547–1667, EffectHealPct SE l.1669–1686), the healing done (Unit::SpellHealingBonusDone U
// l.9364–9482, SpellPctHealingModsDone U l.9278–9362) and taken (SpellHealingBonusTaken U l.9484–9608), the crit bonus
// (SpellCriticalHealingBonus U l.9239–9276), and the hit (Spell::DoAllEffectOnTarget S l.2827–2878: HealBySpell U
// l.8169–8183, DealHeal U l.7873–7905). In the parts the Death Knight's kit meets; the rest are errors where met. Floats are
// AzerothCore's (Math.fround), Math.trunc each conversion to an integer.

import type { Unit, World } from "../types.ts";
import { emit } from "../world.ts";
import type { Rng } from "../rng.ts";
import { ATTR, bonusOf, DMG_CLASS, EFFECT, hasAttr, type EffectData, type SpellInfo } from "./data.ts";
import { addPct, applyModF, AURA, auraEffectsOf, auraProductF, isAffected, OP, type CastContext } from "./mods.ts";
import { effectValue } from "./damage.ts";

const f = Math.fround;

/**
 * SPELL_AURA_MOD_CRITICAL_HEALING_AMOUNT 50, MOD_HEALING 115, MOD_HEALING_PCT 118, MOD_HEALING_DONE_PERCENT 136,
 * MOD_HOT_PCT 259, MOD_HEALING_RECEIVED 283, SCHOOL_HEAL_ABSORB 301 (SAD l.113, 178, 181, 199, 322, 346, 364).
 */
const MOD_CRITICAL_HEALING_AMOUNT = 50, MOD_HEALING = 115, MOD_HEALING_PCT = 118, MOD_HEALING_DONE_PERCENT = 136, MOD_HEALING_RECEIVED = 283,
  SCHOOL_HEAL_ABSORB = 301;
/** SPELLFAMILY_POTION 13, SPELLFAMILY_DRUID 7, SPELLFAMILY_DEATHKNIGHT 15 (SharedDefines.h); Tenacity 58549 (U l.9502–9504). */
const FAMILY_POTION = 13, FAMILY_DRUID = 7, FAMILY_DEATHKNIGHT = 15, TENACITY = 58549;
/** SPELL_ATTR6_IGNORE_HEALTH_MODIFIERS (SharedDefines.h l.619). */
const IGNORE_HEALTH_MODIFIERS = { ex: 6, bit: 0x08000000 };
/** The OVERRIDE_CLASS_SCRIPTS misc values the healing done reads (U l.9303–9327 in the percent, l.9387–9396 in the bonus). */
const HEAL_CLASS_SCRIPTS: ReadonlySet<number> = new Set([21, 6935, 6918, 7798, 7871, 4415, 4953, 3736]);

/** Unit::CountPctFromMaxHealth (Unit.h): CalculatePct(GetMaxHealth(), pct), uint32 of float(maxHp) × float(pct) / 100. */
export const pctOfMaxHealth = (unit: Unit, pct: number): number => Math.trunc(f(f(f(unit.maxHp) * f(pct)) / 100));

/**
 * Unit::SpellPctHealingModsDone (U l.9278–9362): 1 for SPELL_ATTR3_IGNORE_CASTER_MODIFIERS, SPELL_ATTR6_IGNORE_HEALTH_MODIFIERS
 * and a potion; else the product of MOD_HEALING_DONE_PERCENT (GetTotalAuraMultiplier). Its class scripts (Test of Faith,
 * the glyphs of Regrowth and Lesser Healing Wave) and its by-id cases (Healing Stream Totem 52042, the priest's 63544) are
 * none of the kit's: an error where met.
 */
function pctHealingDone(caster: Unit, spell: SpellInfo): number {
  if (hasAttr(spell, ATTR.IGNORE_CASTER_MODIFIERS) || hasAttr(spell, IGNORE_HEALTH_MODIFIERS) || spell.family === FAMILY_POTION) return f(1);
  if (spell.id === 52042 || spell.id === 63544) throw new Error(`spell ${spell.id}: SpellPctHealingModsDone's case for it (U l.9339–9358) is not built`);
  return f(auraProductF(caster, MOD_HEALING_DONE_PERCENT));
}

/** The healing done's class scripts (OVERRIDE_CLASS_SCRIPTS of the caster that affect the spell): an error where met. */
function checkHealClassScripts(caster: Unit, spell: SpellInfo): void {
  for (const e of auraEffectsOf(caster))
    if (e.aura === AURA.OVERRIDE_CLASS_SCRIPTS && HEAL_CLASS_SCRIPTS.has(e.misc) && isAffected(spell, e.family, e.classMask))
      throw new Error(`spell ${spell.id}: the healing class script ${e.misc} of aura ${e.spell} (U l.9303–9327, l.9387–9396) is not built`);
}

/**
 * Unit::SpellHealingBonusDone (U l.9364–9482) of a player's direct heal:
 * - a potion's amount as it is (l.9372–9373);
 * - spell_bonus_data's shares (a coefficient, the attack power with Impurity's ApCoeffMod): not built (no kit heal has a row);
 * - without a row, DAMAGE_CLASS_NONE returns the amount at once (l.9436–9440: Death Strike's heal 45470);
 * - the healing power share, DoneAdvertisedBenefit × the effect's BonusMultiplier with SPELLMOD_BONUS_MULTIPLIER × the level
 *   penalty (l.9442–9452): 0 for a coefficient of 0 (Rune Tap's), else not built;
 * - float(amount) × SpellPctHealingModsDone, the DAMAGE spell mod on the float (l.9474–9479), uint32 of at least 0.
 */
export function healingDone(caster: Unit, _victim: Unit, spell: SpellInfo, i: number, amount: number, ctx?: CastContext): number {
  if (spell.family === FAMILY_POTION) return amount;
  checkHealClassScripts(caster, spell);
  const mod = pctHealingDone(caster, spell);
  const row = bonusOf(spell.id);
  if (row) throw new Error(`spell ${spell.id}: a heal's spell_bonus_data row (U l.9412–9433) is not built`);
  if (spell.cast.dmgClass === DMG_CLASS.NONE) return amount;
  const coeff = spell.effects.find((e) => e.i === i)?.bonusMultiplier ?? 0;
  if (f(applyModF(caster, spell, OP.BONUS_MULTIPLIER, f(coeff * 100))) !== 0)
    throw new Error(`spell ${spell.id}: the healing power share (SpellBaseHealingBonusDone U l.9614–9642, l.9442–9452) is not built`);
  let heal = f(f(amount) * mod);
  heal = applyModF(caster, spell, OP.DAMAGE, heal, ctx);
  return Math.max(0, Math.trunc(heal));
}

/**
 * Unit::SpellHealingBonusTaken (U l.9484–9608) of a direct heal: AddPct of the smallest negative and then the largest
 * positive MOD_HEALING_PCT (GetMaxNegativeAuraModifier, GetMaxPositiveAuraModifier), Tenacity's (an error); without a row a
 * DAMAGE_CLASS_NONE spell returns uint32(amount × that) (l.9549–9556); else the MOD_HEALING flat of its school (with a
 * coefficient: not built, an error), × MOD_HEALING_RECEIVED from this caster on the spell (l.9578–9584), a positive bonus
 * dropped for SPELL_ATTR6_IGNORE_HEALTH_MODIFIERS (SPELL_ATTR0_CU_NO_POSITIVE_TAKEN_BONUS comes from spell_custom_attr: no
 * kit heal has a row, checked 23 Nov 2026); uint32 of at least 0. Nourish's bonus (a druid's, l.9512–9530) is not built.
 */
export function healingTaken(caster: Unit, victim: Unit, spell: SpellInfo, amount: number): number {
  const held = auraEffectsOf(victim);
  const pcts = held.filter((e) => e.aura === MOD_HEALING_PCT).map((e) => e.amount);
  let mod = f(1);
  const minval = Math.min(0, ...pcts), maxval = Math.max(0, ...pcts);
  if (minval) mod = addPct(mod, minval);
  if (maxval) mod = addPct(mod, maxval);
  // Tenacity's AddPct of its effect 0 (a battleground buff, never held in a raid).
  if (held.some((e) => e.spell === TENACITY)) throw new Error(`${victim.name}: Tenacity's healing taken (U l.9502–9504) is not built`);
  if (spell.family === FAMILY_DRUID && spell.familyFlags[1] & 0x2000000) throw new Error(`spell ${spell.id}: Nourish's taken bonus (U l.9512–9530) is not built`);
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
  const pcts = held.filter((e) => e.aura === MOD_HEALING_PCT).map((e) => e.amount);
  let mod = f(1);
  const minval = Math.min(0, ...pcts), maxval = Math.max(0, ...pcts);
  if (minval) mod = addPct(mod, minval);
  if (maxval) mod = addPct(mod, maxval);
  return Math.max(0, Math.trunc(f(f(amount) * mod)));
}

/**
 * One heal effect's heal at the launch: its value (`damage`, at least 0), for HEAL_PCT a percent of the target's maximum health
 * (EffectHealPct SE l.1674–1683), done by the original caster, then taken. EffectHeal's by-id cases (SE l.1564–1645: Vessel of
 * the Naaru 45064, Swiftmend, Death Pact, Lifebloom 33778) and Corrupted Healing 23401 (l.1653–1661) are none of the kit's:
 * an error where met. 0 for a dead target.
 */
export function launchHeal(healer: Unit, target: Unit, spell: SpellInfo, e: EffectData, rng: Rng, ctx: CastContext, amounts?: Record<number, number>): number {
  if (e.effect === EFFECT.HEAL && (spell.id === 45064 || spell.id === 33778 || spell.family === FAMILY_DRUID || (spell.family === FAMILY_DEATHKNIGHT && spell.familyFlags[0] & 0x00080000)))
    throw new Error(`spell ${spell.id}: EffectHeal's case for it (SE l.1564–1645) is not built`);
  if (e.effect === EFFECT.HEAL && healer.auras.some((a) => a.spell === 23401)) throw new Error(`${healer.name}: Corrupted Healing 23401 (SE l.1653–1661) is not built`);
  if (!target.alive) return 0;
  const value = effectValue(healer, spell, e, rng, ctx, amounts?.[e.i]);
  if (value < 0) return 0;
  const base = e.effect === EFFECT.HEAL_PCT ? pctOfMaxHealth(target, value) : value;
  return healingTaken(healer, target, spell, healingDone(healer, target, spell, e.i, base, ctx));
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
 * HealBySpell (U l.8169–8183) at the hit: a heal absorb on the target is not built (CalcHealAbsorb U l.2704: an error); DealHeal
 * (U l.7873–7905): ModifyHealth up to the maximum; the heal log (SendHealSpellLog) as the heal event with the gain. Returns the gain.
 */
export function healBySpell(world: World, healer: Unit, target: Unit, spell: SpellInfo, heal: number, crit: boolean): number {
  if (auraEffectsOf(target).some((e) => e.aura === SCHOOL_HEAL_ABSORB && (e.misc & spell.school) !== 0)) throw new Error(`${target.name}: heal absorbs (CalcHealAbsorb U l.2704) are not built`);
  if (!target.alive || heal <= 0) return 0;
  const gain = Math.min(heal, target.maxHp - target.hp);
  target.hp += gain;
  emit(world, { e: "heal", source: healer.id, unit: target.id, spell: spell.id, amount: gain, ...(crit ? { crit: true as const } : {}) });
  return gain;
}
