// The spell's numbers: an effect's value (SpellEffectInfo::CalcValue, SI l.409–522), damage done
// (Unit::SpellDamageBonusDone U l.8536–8708 with SpellPctDamageModsDone U l.8208–8534), damage taken
// (SpellDamageBonusTaken U l.8710–8810), crit damage (SpellCriticalDamageBonus U l.9200–9235), cast time
// (SpellInfo::CalcCastTime SI l.2777–2790 and WorldObject::ModSpellCastTime O l.3502–3538), the GCD
// (Spell::TriggerGlobalCooldown S l.9264–9305), the cooldown (Player::AddSpellAndCategoryCooldowns
// P l.11111–11195), the power cost (SpellInfo::CalcPowerCost SI l.2829–2915) and threat
// (ThreatManager::CalculateModifiedThreat TM l.716–768).
// AzerothCore computes these in float32 and int32: `f` (Math.fround) rounds each float operation in
// AzerothCore's own order, and Math.trunc stands for each conversion to an integer. A double where the
// server has a float can move a truncation by one point (Fireball's spell power share at 1500: 1724 in
// doubles, the server's 1725).

import type { Unit } from "../types.ts";
import { range, type Rng } from "../rng.ts";
import { ATTR, bonusOf, DMG_CLASS, hasAttr, threatPctOf, type EffectData, type SpellInfo } from "./data.ts";
import { applyModF, auraEffectsOf, auraProductF, auraSum, AURA, isAffected, OP, type AuraEffectView } from "./mods.ts";

const f = Math.fround;

/** AuraType numbers only these rules read (SpellAuraDefines.h). */
const MOD_COOLDOWN = 196; // SpellAuraDefines.h l.259
const MOD_MECHANIC_DAMAGE_TAKEN_PERCENT = 255; // SpellAuraDefines.h l.318

/**
 * The cast speed (UNIT_MOD_CAST_SPEED) as a float: from 1.0f, each haste source applies
 * `amount *= 100.0f / (100.0f + v)` (ApplyCastTimePercentMod and ApplyPercentModFloatVar, U l.13129–13163).
 * Here it is one step from the sheet's total spell haste. The server's field is the product of its sources,
 * rounded in the order they were applied and removed, so a cast time or GCD can differ from it by 1 ms.
 */
export const castSpeedOf = (unit: Unit): number => f(100 / f(100 + f(unit.sheet?.spellHaste ?? 0)));

/** The first school of a school mask (GetFirstSchoolInMask, SharedDefines.h): its bit. */
const firstSchoolBit = (mask: number): number => mask & -mask;

/** AddPct on a float (Util.h l.52–61): m + CalculatePct(m, pct). */
const addPctF = (m: number, pct: number): number => f(m + f(f(m * pct) / 100));

/**
 * An effect's value (SpellEffectInfo::CalcValue, SI l.409–522): base points, + int32(level × the float
 * points per level) between the spell's levels (SI l.419–430), a roll of 1 … DieSides (SI l.433–448;
 * exported `points` already holds the +1 for DieSides > 0), then as a float the effect modifiers
 * (Unit::ApplyEffectModifiers U l.11396: ALL_EFFECTS, then EFFECT1/2/3), returned as int32 (SI l.521).
 * No combo points (SI l.456) and no creature scaling (SI l.464, players only) in S1.
 */
export function effectValue(caster: Unit, spell: SpellInfo, e: EffectData, rng: Rng): number {
  let points = e.points;
  if (e.perLevel) {
    let level = caster.level;
    if (spell.cast.maxLevel > 0 && level > spell.cast.maxLevel) level = spell.cast.maxLevel;
    else if (level < spell.cast.baseLevel) level = spell.cast.baseLevel;
    level -= Math.max(spell.cast.baseLevel, spell.cast.spellLevel);
    points += Math.trunc(f(level * f(e.perLevel)));
  }
  if (e.dieSides > 1) points += range(rng, 0, e.dieSides - 1);
  else if (e.dieSides < 0) points += range(rng, e.dieSides, 1); // irand(DieSides, 1), no +1 in `points`
  let value = applyModF(caster, spell, OP.ALL_EFFECTS, points);
  value = applyModF(caster, spell, [OP.EFFECT1, OP.EFFECT2, OP.EFFECT3][e.i]!, value);
  return Math.trunc(value);
}

/**
 * SpellPctDamageModsDone (U l.8208–8534) for a player's spell, as a float: MOD_DAMAGE_PERCENT_DONE by school
 * (U l.8235), and Molten Fury (OVERRIDE_CLASS_SCRIPTS 4919/4920, AddPct of its amount against a target with
 * AURA_STATE_HEALTHLESS_35_PERCENT, U l.8281–8287: alive and health below CountPctFromMaxHealth(35), the
 * uint32 of maxHp × 35.0f / 100.0f, U l.639, Unit.h l.1130 and l.1135). IGNORE_CASTER_MODIFIERS gives 1
 * (U l.8214).
 * Not built, as no S1 spell or aura meets them: the equipped-item filters of MOD_DAMAGE_PERCENT_DONE
 * (U l.8238–8256; the kit's auras need no item), MOD_DAMAGE_DONE_VERSUS (creature types, U l.8259),
 * _VERSUS_AURASTATE (U l.8266), the other classes' scripted cases, Ice Lance, Torment the Weak (needs a
 * snared target, U l.8424–8428).
 */
function pctDone(caster: Unit, victim: Unit, spell: SpellInfo): number {
  if (hasAttr(spell, ATTR.IGNORE_CASTER_MODIFIERS)) return 1;
  let mod = auraProductF(caster, AURA.MOD_DAMAGE_PERCENT_DONE, (e) => (e.misc & spell.school) !== 0);
  const healthless35 = victim.alive && victim.hp < Math.trunc(f(f(victim.maxHp * 35) / 100));
  for (const e of auraEffectsOf(caster))
    if (e.aura === AURA.OVERRIDE_CLASS_SCRIPTS && (e.misc === 4919 || e.misc === 4920) && healthless35) mod = addPctF(mod, e.amount);
  return mod;
}

/**
 * The spell power share of damage done (U l.8650–8700), DoneTotal's int32: the coefficient is
 * spell_bonus_data's (direct or DoT, U l.8654–8680, a float) when the spell has a row, else the effect's
 * BonusMultiplier (U l.8652); × 100, the BONUS_MULTIPLIER spell mod, ÷ 100 (U l.8692–8697); then
 * int32(spell power × coefficient × level penalty × stack) (U l.8699). The level penalty
 * (CalculateLevelPenalty) is 1 for every kit spell (all above level 20).
 */
export function spellPowerShare(caster: Unit, spell: SpellInfo, index: number, kind: "direct" | "dot", stack = 1): number {
  const row = bonusOf(spell.id);
  let coefficient = f(row ? (kind === "dot" ? row.dot : row.direct) : spell.effects.find((e) => e.i === index)?.bonusMultiplier ?? 0);
  const power = Math.trunc(caster.sheet?.spellPower ?? 0);
  if (!coefficient || !power) return 0;
  const factorMod = f(1 * stack);
  coefficient = f(coefficient * 100);
  coefficient = applyModF(caster, spell, OP.BONUS_MULTIPLIER, coefficient);
  coefficient = f(coefficient / 100);
  return Math.trunc(f(f(power * coefficient) * factorMod));
}

/**
 * Damage done (U l.8536–8708): IGNORE_CASTER_MODIFIERS returns the value (U l.8541); a spell of damage class
 * NONE without a bonus row gets no spell power and no DAMAGE mod (U l.8681–8686); else (value + the spell
 * power share) × the done mods, then the DAMAGE or DOT spell mod on the float, as uint32 (U l.8702–8707).
 * Not built (no kit spell has them; an error if one appears): attack power coefficients (U l.8661, 8673),
 * SPELL_ATTR6_IGNORE_CASTER_DAMAGE_MODIFIERS (U l.8569, SI l.1655). Left out: MOD_FLAT_SPELL_DAMAGE_VERSUS
 * (creature types, U l.8573) and the class-script flat bonuses (U l.8579–8636), which no Fire Mage aura has.
 */
export function damageDone(caster: Unit, victim: Unit, spell: SpellInfo, index: number, value: number, kind: "direct" | "dot", stack = 1): number {
  if (hasAttr(spell, ATTR.IGNORE_CASTER_MODIFIERS)) return value;
  if (hasAttr(spell, ATTR.IGNORE_CASTER_DAMAGE_MODIFIERS)) throw new Error(`spell ${spell.id}: SPELL_ATTR6_IGNORE_CASTER_DAMAGE_MODIFIERS is not built yet`);
  const row = bonusOf(spell.id);
  if (row && (row.ap > 0 || row.apDot > 0)) throw new Error(`spell ${spell.id}: attack power coefficients are not built yet`);
  const done = pctDone(caster, victim, spell);
  if (!row && spell.cast.dmgClass === DMG_CLASS.NONE) return Math.max(0, Math.trunc(f(f(value) * done)));
  const total = spellPowerShare(caster, spell, index, kind, stack);
  const damage = applyModF(caster, spell, kind === "dot" ? OP.DOT : OP.DAMAGE, f(f(value + total) * done));
  return Math.max(0, Math.trunc(damage));
}

/**
 * Damage taken (U l.8710–8810), as a float: MOD_DAMAGE_PERCENT_TAKEN by school (U l.8720) and
 * MOD_DAMAGE_FROM_CASTER from this caster on the spell's family and mask (U l.8725–8733), as uint32
 * (U l.8806–8808).
 * Mechanic damage taken (U l.8735–8762) needs the spell's mechanic mask, which characters.json does not carry:
 * a victim holding MOD_MECHANIC_DAMAGE_TAKEN_PERCENT is an error until it does.
 * Not built (no S1 target has them): the victim's dummy auras (processDummyAuras U l.8812),
 * SpellBaseDamageBonusTaken (flat, U l.8764), Sanctified Wrath (U l.8795).
 */
export function damageTaken(caster: Unit, victim: Unit, spell: SpellInfo, damage: number, _kind: "direct" | "dot"): number {
  if (auraEffectsOf(victim).some((e) => e.aura === MOD_MECHANIC_DAMAGE_TAKEN_PERCENT))
    throw new Error(`spell ${spell.id}: mechanic damage taken (MOD_MECHANIC_DAMAGE_TAKEN_PERCENT on unit ${victim.id}) is not built yet`);
  let mod = auraProductF(victim, AURA.MOD_DAMAGE_PERCENT_TAKEN, (e) => (e.misc & spell.school) !== 0);
  mod = f(mod * auraProductF(victim, AURA.MOD_DAMAGE_FROM_CASTER, (e: AuraEffectView) => e.source === caster.id && isAffected(spell, e.family, e.classMask)));
  return Math.max(0, Math.trunc(f(f(damage) * mod)));
}

/**
 * Crit damage (U l.9200–9235): +100 % for melee and ranged, else +50 % (integer half); the caster's
 * CRIT_DAMAGE_BONUS auras by school, AddPct on the int32 (int32(bonus × mod / 100.0f), U l.9218–9222); then
 * the CRIT_DAMAGE_BONUS spell mod on the bonus part alone (U l.9226–9230). Not built: MOD_CRIT_PERCENT_VERSUS
 * (creature types, U l.9221); the units carry no creature type yet.
 */
export function critDamage(caster: Unit, _victim: Unit, spell: SpellInfo, damage: number): number {
  let bonus = damage + (spell.cast.dmgClass === DMG_CLASS.MELEE || spell.cast.dmgClass === DMG_CLASS.RANGED ? damage : Math.trunc(damage / 2));
  const mod = auraSum(caster, AURA.MOD_CRIT_DAMAGE_BONUS, (e) => (e.misc & spell.school) !== 0);
  if (bonus !== 0 && mod !== 0) bonus += Math.trunc(f(f(bonus * mod) / 100));
  bonus -= damage;
  bonus = Math.trunc(applyModF(caster, spell, OP.CRIT_DAMAGE_BONUS, bonus));
  return bonus + damage;
}

/**
 * Cast time in whole ms (SI l.2777–2790, O l.3502–3538): the base, +500 for a ranged-slot spell that does
 * not auto-repeat, the CASTING_TIME spell mod (int32), then int32(float(time) × UNIT_MOD_CAST_SPEED) for
 * magic spells and for class NONE with SPELL_HASTE_AFFECTS_PERIODIC; at least 0. The cast speed's float is
 * castSpeedOf's (a 1 ms difference from the server is possible there).
 * Not built (an error): ranged-slot and ranged spells (× the ranged attack speed, O l.3532). Left out: the
 * instant-cast cheat, mounts.
 */
export function castTimeOf(caster: Unit, spell: SpellInfo): number {
  if (hasAttr(spell, ATTR.USES_RANGED_SLOT)) throw new Error(`spell ${spell.id}: ranged-slot cast times are not built yet`);
  let time = spell.cast.castTime;
  if (time < 0) return 0; // O l.3504–3505, then SI l.2789
  time = Math.trunc(applyModF(caster, spell, OP.CASTING_TIME, time));
  const dmgClass = spell.cast.dmgClass;
  if (dmgClass === DMG_CLASS.MAGIC || (dmgClass === DMG_CLASS.NONE && hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC))) time = Math.trunc(f(f(time) * castSpeedOf(caster)));
  else if (dmgClass === DMG_CLASS.RANGED) throw new Error(`spell ${spell.id}: ranged cast times are not built yet`);
  return Math.max(0, time);
}

/**
 * The GCD (S l.9264–9305): StartRecoveryTime; 0 is none (S l.9270–9276, the charmed-pet case aside). Between
 * 1000 and 1500 it takes the GLOBAL_COOLDOWN spell mod (int32), int32(float(gcd) × UNIT_MOD_CAST_SPEED) for
 * category 133 at 1500 when the spell is neither melee, ranged, a ranged-slot spell nor an ability
 * (S l.9292–9296), then stays in 1000–1500 (S l.9298–9301). Outside that range it is unmodified.
 */
export function gcdOf(caster: Unit, spell: SpellInfo): number {
  let gcd = spell.cast.gcd;
  if (!gcd) return 0;
  if (gcd >= 1000 && gcd <= 1500) {
    gcd = Math.trunc(applyModF(caster, spell, OP.GLOBAL_COOLDOWN, gcd));
    if (spell.cast.gcdCategory === 133 && spell.cast.gcd === 1500 && spell.cast.dmgClass !== DMG_CLASS.MELEE && spell.cast.dmgClass !== DMG_CLASS.RANGED
      && !hasAttr(spell, ATTR.USES_RANGED_SLOT) && !hasAttr(spell, ATTR.IS_ABILITY))
      gcd = Math.trunc(f(f(gcd) * castSpeedOf(caster)));
    gcd = Math.min(1500, Math.max(1000, gcd));
  }
  return gcd;
}

/**
 * The spell's own cooldown (P l.11139–11194): RecoveryTime and CategoryRecoveryTime each take the COOLDOWN
 * spell mod when above 0 (the category's unless NO_CATEGORY_COOLDOWN_MODS), negatives become 0, and the
 * spell's time is RecoveryTime, or the category's when that is 0 (P l.11192–11193).
 * MOD_COOLDOWN (P l.11176–11183) applies only to spells the player knows, which the runner cannot tell yet:
 * a caster holding it is an error. Left out: item cooldowns, auto-repeat shots.
 */
export function cooldownOf(caster: Unit, spell: SpellInfo): number {
  if (auraSum(caster, MOD_COOLDOWN) !== 0) throw new Error(`spell ${spell.id}: MOD_COOLDOWN on unit ${caster.id} is not built yet`);
  let rec = spell.cast.recovery, catrec = spell.cast.categoryRecovery;
  if (rec > 0) rec = Math.trunc(applyModF(caster, spell, OP.COOLDOWN, rec));
  if (catrec > 0 && !hasAttr(spell, ATTR.NO_CATEGORY_COOLDOWN_MODS)) catrec = Math.trunc(applyModF(caster, spell, OP.COOLDOWN, catrec));
  rec = Math.max(0, rec);
  catrec = Math.max(0, catrec);
  return rec || catrec;
}

/**
 * The mana cost (SI l.2829–2915): ManaCost + int32(CalculatePct(base mana, ManaCostPercentage)) (SI l.2852,
 * GetCreateMana), + UNIT_FIELD_POWER_COST_MODIFIER of the mask's first school (MOD_POWER_COST_SCHOOL,
 * SI l.2868–2871, SAE l.5121–5131), the COST spell mod (SI l.2891–2893, int32), × (1 +
 * UNIT_FIELD_POWER_COST_MULTIPLIER of that school: the float sum of CalculatePct(1.0f, MOD_POWER_COST_SCHOOL_PCT),
 * SI l.2908, SAE l.5108–5119), at least 0. Mana only (an error otherwise): the kit's spells all cost mana.
 */
export function powerCostOf(caster: Unit, spell: SpellInfo): number {
  if (spell.cast.powerType !== 0) throw new Error(`spell ${spell.id}: power type ${spell.cast.powerType} is not built yet`);
  const school = firstSchoolBit(spell.school);
  let cost = spell.cast.manaCost;
  if (spell.cast.manaCostPct) cost += Math.trunc(f(f((caster.sheet?.baseMana ?? 0) * spell.cast.manaCostPct) / 100));
  cost += auraSum(caster, AURA.MOD_POWER_COST_SCHOOL, (e) => (e.misc & school) !== 0);
  cost = Math.trunc(applyModF(caster, spell, OP.COST, cost));
  const multiplier = auraEffectsOf(caster).filter((e) => e.aura === AURA.MOD_POWER_COST_SCHOOL_PCT && (e.misc & school) !== 0).reduce((a, e) => f(a + f(e.amount / 100)), 0);
  cost = Math.trunc(f(cost * f(1 + multiplier)));
  return Math.max(0, cost);
}

/**
 * Threat of damage, a float (TM l.716–768): × spell_threat's pctMod when not 1 (TM l.721–723), the THREAT
 * spell mod of the threatening unit (TM l.725–726), × its MOD_THREAT auras for the spell's school mask,
 * multiplied (GetTotalAuraMultiplierByMiscMask: _singleSchoolModifiers for one school, TM l.733–753 and
 * l.836–841; the same product for a mask of several schools, TM l.755–765).
 */
export function threatOf(caster: Unit, spell: SpellInfo, damage: number): number {
  let threat = f(damage);
  const pct = threatPctOf(spell.id);
  if (pct !== 1) threat = f(threat * f(pct));
  threat = applyModF(caster, spell, OP.THREAT, threat);
  return f(threat * auraProductF(caster, AURA.MOD_THREAT, (e) => (e.misc & spell.school) !== 0));
}
