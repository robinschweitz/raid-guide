// Spell modifiers and aura sums for the spell runner: AzerothCore's Player::ApplySpellMod (P l.10035–10115)
// and SpellInfo::IsAffectedBySpellMod (SI l.1338–1370), and the Unit::GetTotalAuraModifier family over a
// unit's auras: its sheet's passive ones (talents, glyphs, raid buffs: Sheet.auraEffects) and the ones it
// holds in the fight (Unit.auras, each effect at its base points or the amount its cast gave).

import type { Aura, Unit } from "../types.ts";
import { ATTR, AURA_EFFECTS, hasAttr, recordOf, type SpellInfo } from "./data.ts";

/** SpellModOp (SpellDefines.h l.82–114). */
export const OP = {
  DAMAGE: 0, DURATION: 1, THREAT: 2, EFFECT1: 3, CHARGES: 4, RANGE: 5, RADIUS: 6, CRITICAL_CHANCE: 7, ALL_EFFECTS: 8, CASTING_TIME: 10, COOLDOWN: 11, EFFECT2: 12,
  COST: 14, CRIT_DAMAGE_BONUS: 15, RESIST_MISS_CHANCE: 16, CHANCE_OF_SUCCESS: 18, ACTIVATION_TIME: 19, GLOBAL_COOLDOWN: 21, DOT: 22, EFFECT3: 23, BONUS_MULTIPLIER: 24,
} as const;

/** AuraType numbers the runner reads (SpellAuraDefines.h). */
export const AURA = {
  PERIODIC_DAMAGE: 3, DUMMY: 4, MOD_THREAT: 10, MOD_DAMAGE_DONE: 13, OBS_MOD_HEALTH: 20, OBS_MOD_POWER: 21, PERIODIC_TRIGGER_SPELL: 23,
  PROC_TRIGGER_SPELL: 42, MOD_SPELL_HIT_CHANCE: 55, MOD_SPELL_CRIT_CHANCE: 57, MOD_CASTING_SPEED_NOT_STACK: 65,
  MOD_SPELL_CRIT_CHANCE_SCHOOL: 71, MOD_POWER_COST_SCHOOL_PCT: 72, MOD_POWER_COST_SCHOOL: 73, MOD_DAMAGE_PERCENT_DONE: 79,
  MOD_DAMAGE_PERCENT_TAKEN: 87, ADD_FLAT_MODIFIER: 107, ADD_PCT_MODIFIER: 108, OVERRIDE_CLASS_SCRIPTS: 112, MOD_HEALING_DONE: 135, MOD_CRIT_DAMAGE_BONUS: 163,
  MOD_ATTACKER_SPELL_CRIT_CHANCE: 179, MOD_ATTACKER_SPELL_HIT_CHANCE: 186, MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE: 197,
  MOD_INCREASES_SPELL_PCT_TO_HIT: 199, MOD_DAMAGE_FROM_CASTER: 271, ABILITY_PERIODIC_CRIT: 286, MOD_CRIT_CHANCE_FOR_CASTER: 308, MOD_CRIT_PCT: 290,
} as const;

/**
 * A cast's context (Spell::m_appliedMods and what the proc system asks of the cast): the keys of the auras whose
 * spell modifiers or crit chance it took; its cast time (Spell::GetCastTime, for CheckEffectProc SAE l.1250–1254);
 * whether it is triggered (TRIGGERED_FULL_MASK, SpellDefines.h l.158), and by which aura's spell; its original caster
 * (Spell::m_originalCaster), the caster of the auras it applies, when that is not the casting unit.
 */
export interface CastContext { spell: number; applied: string[]; castTime?: number; triggered?: true; triggeredBy?: number; originalCaster?: number }

/** An aura a unit holds, as AzerothCore tells auras apart (an AuraApplication): holder, spell, caster, when applied. */
export const auraKey = (holder: number, aura: { spell: number; source: number; since?: number }): string => `${holder}:${aura.spell}:${aura.source}:${aura.since ?? 0}`;
/** A passive aura of the sheet (talent, glyph, gear, raid buff): one per spell. */
export const passiveKey = (spell: number): string => `p:${spell}`;
/** Spell::m_appliedMods.insert (a set). */
export function registerApplied(ctx: CastContext, key: string): void {
  if (!ctx.applied.includes(key)) ctx.applied.push(key);
}

/**
 * One aura effect on a unit, with what the rules need of its spell: its aura's key (auraKey, passiveKey), its
 * charges when the aura uses them, its spell's EquippedItemClass.
 */
export interface AuraEffectView {
  spell: number; aura: number; amount: number; misc: number; miscB: number; source: number; family: number; classMask: [number, number, number];
  key: string; charges?: number; itemClass: number;
}

/**
 * A unit's aura effects: its sheet's passive ones (amounts after spell modifiers) and the auras it holds
 * (each effect at its base points times its stacks; an aura whose spell characters.json does not carry,
 * a boss's mechanic, has none of the effects these rules read).
 */
export function auraEffectsOf(unit: Unit): AuraEffectView[] {
  const out: AuraEffectView[] = [];
  for (const e of unit.sheet?.auraEffects ?? []) {
    // A mod whose spell is not found affects nothing (SI l.1364–1367); no fallback to family 0.
    const record = recordOf(e.spell);
    if (!record) continue;
    out.push({ ...e, source: unit.id, family: record.family, classMask: record.effects.find((x) => x.i === e.i)?.classMask ?? [0, 0, 0], key: passiveKey(e.spell), itemClass: record.itemClass });
  }
  for (const aura of unit.auras) {
    const record = recordOf(aura.spell);
    if (!record) continue;
    const key = auraKey(unit.id, aura);
    for (const e of record.effects) if (AURA_EFFECTS.has(e.effect) && e.aura) out.push({
      spell: aura.spell, aura: e.aura, amount: heldAmount(aura, e), misc: e.misc, miscB: e.miscB, source: aura.source, family: record.family,
      classMask: e.classMask, key, itemClass: record.itemClass, ...(aura.charges !== undefined ? { charges: aura.charges } : {}),
    });
  }
  return out;
}

/**
 * A held aura effect's amount (AuraEffect::GetAmount): the one the runner computed at apply and at each reapply
 * (auras.ts applyAura: CalcValue with the caster's spell mods, times the stacks, SAE l.452–582); for an aura put on
 * by other code, its base points (the cast's own amounts, U l.4447–4454, else the DBC's) times its stacks.
 */
export const heldAmount = (aura: Aura, e: { i: number; points: number }): number => aura.amounts?.[e.i] ?? (aura.base?.[e.i] ?? e.points) * (aura.stacks ?? 1);

/** Sum of the amounts of one aura type that pass the filter (Unit::GetTotalAuraModifier). */
export const auraSum = (unit: Unit, aura: number, keep: (e: AuraEffectView) => boolean = () => true): number =>
  auraEffectsOf(unit).filter((e) => e.aura === aura && keep(e)).reduce((a, e) => a + e.amount, 0);

/**
 * The product of (100 + amount) / 100 of one aura type in float32 (Unit::GetTotalAuraMultiplier
 * U l.6026–6051): AddPct(multiplier, amount) per effect, multiplier + CalculatePct(multiplier, amount)
 * (Util.h l.52–61), in the order the unit holds them. Not built: the spell-group stack rule (U l.6041),
 * which no kit aura has.
 */
export const auraProductF = (unit: Unit, aura: number, keep: (e: AuraEffectView) => boolean = () => true): number =>
  auraEffectsOf(unit).filter((e) => e.aura === aura && keep(e)).reduce((m, e) => Math.fround(m + Math.fround(Math.fround(m * e.amount) / 100)), 1);

/** SpellInfo::IsAffected (SI l.1338–1350): family 0 affects all; else the family and, when set, the mask. */
export function isAffected(spell: { family: number; familyFlags: [number, number, number] }, family: number, mask: [number, number, number]): boolean {
  if (!family) return true;
  if (family !== spell.family) return false;
  if ((mask[0] | mask[1] | mask[2]) && !((mask[0] & spell.familyFlags[0]) | (mask[1] & spell.familyFlags[1]) | (mask[2] & spell.familyFlags[2]))) return false;
  return true;
}

/** A spell modifier: an ADD_FLAT_MODIFIER or ADD_PCT_MODIFIER effect, with its spell's family and class mask. */
export type SpellModView = Pick<AuraEffectView, "aura" | "amount" | "misc" | "family" | "classMask"> & { key?: string; charges?: number };

/**
 * Player::ApplySpellMod (P l.10035–10115) of the unit's ADD_FLAT/PCT_MODIFIER auras on one op, in
 * float32 as AzerothCore computes it (P l.10041–10113): totalmul is a float, each percent is
 * CalculatePct(1.0f, v) (Util.h l.52–55), and the result is float; int32 callers truncate it, as the
 * assignment back to T does. `ctx` is the cast as the spell mod taking spell (Player::m_spellModTakingSpell,
 * P l.10102–10104): the auras whose mods it takes register in it (ApplyModToSpell P l.10264–10275). Without it
 * nothing is registered and no aura counts as applied (a sheet's number, a DoT's tick).
 */
export function applyModF(unit: Unit, spell: SpellInfo, op: number, base: number, ctx?: CastContext): number {
  // SpellInfo::IsAffectedBySpellMod (SI l.1356–1360): DURATION ignores IGNORE_CASTER_MODIFIERS.
  if (op !== OP.DURATION && hasAttr(spell, ATTR.IGNORE_CASTER_MODIFIERS)) return Math.fround(base);
  // Player::IsAffectedBySpellmod (P l.10027–10029): no +duration for an infinite spell.
  if (op === OP.DURATION && spell.cast.duration === -1) return Math.fround(base);
  return spellMod(spell, op, Math.fround(base), auraEffectsOf(unit), Math.fround, ctx);
}

/**
 * The arithmetic of Player::ApplySpellMod (P l.10041–10113) over a list of modifiers, for both the runner
 * (applyModF: float32) and the character sheet (sheet.ts: doubles, `f` the identity, the caller truncating).
 * Effects other than ADD_FLAT/PCT_MODIFIER, and those of another op or not affecting the spell
 * (SpellInfo::IsAffected), are skipped. The value is not rounded beyond `f`: AzerothCore's T is int32 for
 * some ops and float for others, so the caller truncates where it works in int32. The spell's own checks
 * (IGNORE_CASTER_MODIFIERS, an infinite duration) are the caller's. `ctx` is the cast (applyModF); the sheet
 * passes none.
 */
export function spellMod(spell: { family: number; familyFlags: [number, number, number] }, op: number, base: number, mods: readonly SpellModView[], f: (x: number) => number, ctx?: CastContext): number {
  let flat = 0, mul = 1;
  for (const e of mods) {
    if ((e.aura !== AURA.ADD_FLAT_MODIFIER && e.aura !== AURA.ADD_PCT_MODIFIER) || e.misc !== op || !isAffected(spell, e.family, e.classMask)) continue;
    // Player::IsAffectedBySpellmod (P l.10023–10024): out of charges, it affects only a cast it already applied to.
    if (ctx && e.charges === 0 && e.key !== undefined && !ctx.applied.includes(e.key)) continue;
    // Already instant or free (P l.10050–10056).
    if ((op === OP.CASTING_TIME || op === OP.COST) && f(f(base + flat) * mul) <= 0) continue;
    if (e.aura === AURA.ADD_FLAT_MODIFIER) {
      // At most one 100 % crit mod (P l.10061–10062); THREAT is sent × 100 (P l.10067–10068, int32 division).
      if (op === OP.CRITICAL_CHANCE && flat >= 100) continue;
      flat += op === OP.THREAT ? Math.trunc(e.amount / 100) : e.amount;
    } else {
      // No percent on a base of 0 (P l.10075), nor "instant" on a cast of 10 s or more (P l.10079–10080).
      if (base === 0 || mul === 0) continue;
      if (op === OP.CASTING_TIME && base >= 10000 && e.amount <= -100) continue;
      // Percent CRITICAL_CHANCE and GLOBAL_COOLDOWN need their aura applied to the cast already (P l.10081–10086,
      // HasSpellModApplied P l.10278–10284): without a cast, never.
      if ((op === OP.CRITICAL_CHANCE || op === OP.GLOBAL_COOLDOWN) && !(ctx && e.key !== undefined && ctx.applied.includes(e.key))) continue;
      // DAMAGE and DOT multiply, the rest add (P l.10088–10093).
      if (op === OP.DAMAGE || op === OP.DOT) mul = f(mul * f((100 + e.amount) / 100)); else mul = f(mul + f(e.amount / 100));
    }
    // ApplyModToSpell (P l.10264–10275): the cast keeps the aura, unless it is out of charges.
    if (ctx && e.key !== undefined && e.charges !== 0) registerApplied(ctx, e.key);
  }
  // P l.10110–10113.
  if (op === OP.CASTING_TIME || op === OP.DURATION || op === OP.COST) return base + flat > 0 ? f(f(base + flat) * mul) : 0;
  return f(f(base * mul) + flat);
}
