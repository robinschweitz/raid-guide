// The spell's rolls against its target: hit (WorldObject::MagicSpellHitResult, O l.3541–3660), crit
// (Unit::SpellDoneCritChance U l.8892–8980, SpellTakenCritChance U l.8982–9198), partial resists
// (Unit::GetEffectiveResistChance U l.2306–2342, CalcAbsorbResist U l.2344–2389). The player's rolls use
// its own random stream (rng.ts unitRng).

import type { Unit } from "../types.ts";
import { next, type Rng } from "../rng.ts";
import { ATTR, DMG_CLASS, hasAttr, recordOf, type SpellInfo } from "./data.ts";
import { avoidanceSheet } from "./avoidance.ts";
import { applyModF, auraEffectsOf, auraSum, AURA, heldSum, isAffected, OP, registerApplied, type CastContext } from "./mods.ts";
import { registeredOwner } from "../petOwners.ts";

const f = Math.fround;

/**
 * The chance to miss in hundredths of a percent (O l.3564–3630): a level-based hit chance (O l.3584–3586),
 * the spell mod RESIST_MISS_CHANCE (int32, O l.3590), the caster's MOD_INCREASES_SPELL_PCT_TO_HIT (O l.3594)
 * and the victim's MOD_ATTACKER_SPELL_HIT_CHANCE by school (O l.3601), times 100, plus the caster's
 * m_modSpellHitChance (O l.3622: rating and MOD_SPELL_HIT_CHANCE), clamped to 100–10000 (O l.3625–3628).
 * The multiplier is the dist config's 11 against creatures, 7 against players (O l.3573–3580).
 * Not built: the victim's mechanic and debuff resist (O l.3638–3663), MOD_AOE_AVOIDANCE, the victim
 * player's hit-taken rating, SPELL_ATTR7_NO_ATTACK_MISS; none applies to a boss or a damage-dealing mage.
 */
export function missChance(caster: Unit, victim: Unit, spell: SpellInfo, ctx?: CastContext): number {
  if (hasAttr(spell, ATTR.ALWAYS_HIT)) return 0;
  const levelDiff = victim.level - caster.level;
  const multiplier = victim.kind === "player" ? 7 : 11;
  let modHit = levelDiff < 3 ? 96 - levelDiff : 94 - (levelDiff - 2) * multiplier;
  // modHitChance is an int32 and ApplySpellMod's totalmul a float: (float(modHit) × mul + flat), truncated
  // back to the int32 (P l.10041, l.10113).
  modHit = Math.trunc(applyModF(caster, spell, OP.RESIST_MISS_CHANCE, modHit, ctx));
  modHit += auraSum(caster, AURA.MOD_INCREASES_SPELL_PCT_TO_HIT, (e) => (e.misc & spell.school) !== 0);
  modHit += auraSum(victim, AURA.MOD_ATTACKER_SPELL_HIT_CHANCE, (e) => (e.misc & spell.school) !== 0);
  // m_modSpellHitChance: the sheet's spellHit already holds the passive MOD_SPELL_HIT_CHANCE auras and the
  // rating; the auras held in the fight come on top.
  // A totem caster (totems.ts, 17 Dec 2026) adds its owner's m_modSpellHitChance instead (O l.3614–3620).
  const hitter = caster.kind === "totem" ? registeredOwner(caster) : caster;
  const spellHit = (hitter.sheet?.spellHit ?? 0) + heldSum(hitter, AURA.MOD_SPELL_HIT_CHANCE);
  const hit = Math.min(10000, Math.max(100, modHit * 100 + Math.trunc(spellHit * 100)));
  return 10000 - hit;
}

/** The hit roll: irand(1, 10000) < the miss chance is a miss (O l.3632–3635). */
export const rollMiss = (rng: Rng, chance: number): boolean => 1 + Math.floor(next(rng) * 10000) < chance;

/**
 * The crit chance in percent against the victim (U l.8892–9198), for a harmful magic spell of a player.
 * Done (U l.8892–8980): a caster without a spell mod owner cannot crit (-100, l.8895); the sheet's spell crit
 * (PLAYER_SPELL_CRIT_PERCENTAGE1 + school; the sheet computes every school's field, sheet.ts spellCritBySchool)
 * plus the crit auras held in the fight, then the spell mod CRITICAL_CHANCE (l.8975); a
 * physical-school magic spell starts from 0 (l.8910–8911) and takes the spell mod too.
 * Taken (U l.8982–9198): the victim's ATTACKER_SPELL_CRIT_CHANCE, only its largest positive and largest
 * negative value (l.9003–9004), the creature's level penalty (l.9109–9116: +2: -0.3, +3 or more:
 * -2.1 - 0.7 per level beyond 3), CRIT_CHANCE_FOR_CASTER from this caster (l.9185) and
 * ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE (l.9194).
 * `positive` (SpellInfo::IsPositive, a heal's): the victim's ATTACKER_SPELL_CRIT_CHANCE and resilience (l.8995–9008), the level
 * penalty (l.9109) and ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE (l.9193–9194) are a harmful spell's only.
 * The magic class's OVERRIDE_CLASS_SCRIPTS of the caster (l.9007–9043, positive spells too): classScriptCrit, Renewed Hope's cases built.
 * Resilience at a player victim (l.9006) since charmed runners Task 7. Not built: IsCritCapable, Shatter and Glyph of Shadowburn (an error), the family switch (Glyph of Fire Blast, Improved
 * Faerie Fire, Sacred Shield on Flash of Light, ...; l.9045–9104), but for Lava Burst's case.
 */
export function critChance(caster: Unit, victim: Unit, spell: SpellInfo, ctx?: CastContext, positive = false): number {
  let chance = critDoneChance(caster, spell, ctx);
  // The early returns of the done part end the roll there too; the taken part returns 0 for class NONE as well
  // (U l.9178–9180). A physical-school magic spell goes on to the taken part (U l.8993–9116 has no school check).
  if (!caster.sheet || hasAttr(spell, ATTR.CANT_CRIT) || spell.cast.dmgClass === DMG_CLASS.NONE) return chance;
  if (!positive) {
    const attacker = auraEffectsOf(victim).filter((e) => e.aura === AURA.MOD_ATTACKER_SPELL_CRIT_CHANCE && (e.misc & spell.school) !== 0).map((e) => e.amount);
    chance += Math.min(0, ...attacker) + Math.max(0, ...attacker);
    // ApplyResilience's crit part (U l.9006, l.14888–14941: any attacker) at a player victim: GetSpellCritChanceReduction, the sheet's
    // resilience percent (avoidance.ts; charmed runners Task 7). A pet victim's (its owner's, l.14896–14901) is not built: no runner spell
    // that can crit hits a pet (Gaps).
    if (spell.cast.dmgClass === DMG_CLASS.MAGIC && victim.kind === "player") chance -= avoidanceSheet(victim).resilience;
  }
  if (spell.cast.dmgClass === DMG_CLASS.MAGIC) chance += classScriptCrit(caster, victim, spell);
  // The family switch (U l.9045–9104), the shaman's Lava Burst (flags[1] 0x1000, l.9096–9103): the victim's Flame Shock by this caster
  // (PERIODIC_DAMAGE, SHAMAN flags[0] 0x10000000) makes it 100 unless the victim's ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE is −100 or below.
  if (spell.cast.dmgClass === DMG_CLASS.MAGIC && spell.family === 11 && (spell.familyFlags[1]! & 0x1000) && victim.auras.some((a) => {
    if (a.source !== caster.id) return false;
    const r = recordOf(a.spell);
    return r?.family === 11 && (r.familyFlags[0]! & 0x10000000) !== 0 && r.effects.some((e) => e.aura === AURA.PERIODIC_DAMAGE);
  }) && auraSum(victim, AURA.MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE) > -100) return 100;
  if (victim.kind !== "player" && !positive) {
    const diff = victim.level - caster.level;
    if (diff === 2) chance -= 0.3; else if (diff >= 3) chance -= 2.1 + (diff - 3) * 0.7;
  }
  chance += auraSum(victim, AURA.MOD_CRIT_CHANCE_FOR_CASTER, (e) => e.source === caster.id);
  if (!positive) chance += auraSum(victim, AURA.MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE);
  return chance;
}

/** Weakened Soul (Renewed Hope's case reads HasAura(6788), any caster: U l.9037–9041). */
const WEAKENED_SOUL = 6788;
/**
 * The caster's OVERRIDE_CLASS_SCRIPTS that affect the spell (AuraEffect::IsAffectedOnSpell: its family and class mask), in the magic
 * class's taken part, positive spells included (U l.9007–9047):
 * - 7997 and 7998, Renewed Hope's ranks 57470 and 57472: + the amount when the victim holds Weakened Soul (l.9037–9041);
 * - 849, 910 and 911 (Shatter) and 7917 (Glyph of Shadowburn): not built, an error (no runner holds them);
 * - every other misc value: nothing, as the switch's default (l.9042–9043). Improved Flash Heal 63506's misc 7997 is a DUMMY, not in this
 *   loop [Fable, 6 Dec 2026, Q9].
 * The family switch after it (l.9045–9104: Glyph of Fire Blast, Improved Faerie Fire, Improved Insect Swarm, Shiv, Sacred Shield's Flash of
 * Light crit, Exorcism, Lava Burst) is not built.
 */
function classScriptCrit(caster: Unit, victim: Unit, spell: SpellInfo): number {
  let chance = 0;
  for (const e of auraEffectsOf(caster)) {
    if (e.aura !== AURA.OVERRIDE_CLASS_SCRIPTS || !isAffected(spell, e.family, e.classMask)) continue;
    switch (e.misc) {
      case 7997: case 7998:
        if (victim.auras.some((a) => a.spell === WEAKENED_SOUL)) chance += e.amount;
        break;
      case 849: case 910: case 911: case 7917:
        throw new Error(`${caster.name}: the taken crit's class script ${e.misc} of aura ${e.spell} (U l.9014–9036) is not built`);
      default:
        break;
    }
  }
  return chance;
}

/**
 * The damage classes critDoneChance does not build, in its order (a spell that cannot crit or is of damage
 * class NONE never gets there): an error. runner.ts enableCaster runs it before a fight (cast.ts checkCastable).
 */
export function checkCritBuilt(spell: SpellInfo): void {
  if (hasAttr(spell, ATTR.CANT_CRIT) || spell.cast.dmgClass === DMG_CLASS.NONE) return;
  if (spell.cast.dmgClass === DMG_CLASS.MELEE) return; // melee.ts meleeSpellCritChance
  // A ranged-class spell rolls meleeSpellCritChance: BASE_ATTACK's for one that is not a ranged weapon spell (S l.636–638; S6a Task 7),
  // RANGED_ATTACK's for a ranged weapon spell (S8a1 Task 3).
  if (spell.cast.dmgClass === DMG_CLASS.RANGED) return;
  if (spell.cast.dmgClass !== DMG_CLASS.MAGIC) throw new Error(`spell ${spell.id}: crit of damage class ${spell.cast.dmgClass} is not built yet`);
}

/**
 * The done part of the crit chance (Unit::SpellDoneCritChance U l.8892–8980), as critChance describes it.
 * A DoT's tick uses this part alone: AuraEffect::CalcPeriodicCritChance passes no victim and the tick rolls
 * it as it is (SAE l.1060–1075, l.6390). With `ctx` (the cast as the spell mod taking spell) the crit auras
 * register in the cast (U l.8918–8930).
 */
export function critDoneChance(caster: Unit, spell: SpellInfo, ctx?: CastContext): number {
  if (caster.kind === "totem") return totemCritDoneChance(caster, spell, ctx);
  // A unit without a spell mod owner cannot crit (U l.8895); a player's pet will get its owner's sheet later.
  if (!caster.sheet) return -100;
  checkCritBuilt(spell);
  if (hasAttr(spell, ATTR.CANT_CRIT)) return 0;
  // A ranged-class spell's crit is the melee one (BASE_ATTACK): melee.ts meleeSpellCritChance, never this magic part.
  if (spell.cast.dmgClass === DMG_CLASS.RANGED) throw new Error(`spell ${spell.id}: crit of damage class 3 in the magic part is not built yet (melee.ts meleeSpellCritChance)`);
  if (spell.cast.dmgClass === DMG_CLASS.NONE) return 0; // U l.8966–8970
  // A physical-school magic spell has no base crit (U l.8910–8911), but the flat CRITICAL_CHANCE spell mods still
  // apply to its 0 (U l.8974–8976; a percent mod has no base to act on, P l.10075). No crit aura registers.
  if (spell.school & 1) return applyModF(caster, spell, OP.CRITICAL_CHANCE, 0, ctx);
  // crit_chance is a float (U l.8906): the float field PLAYER_SPELL_CRIT_PERCENTAGE1 + school (U l.8916),
  // the int32 aura sums added in float, then ApplySpellMod's float form (U l.8976).
  // PLAYER_SPELL_CRIT_PERCENTAGE1 + GetFirstSchoolInMask (U l.8916, SharedDefines.h l.306–313): the sheet's field of the
  // spell's lowest school bit (physical returned above).
  const school = 31 - Math.clz32(spell.school & -spell.school);
  let chance = f(caster.sheet.spellCritBySchool[school] ?? 0);
  // A pet (non-player, U l.8930–8934): m_baseSpellCritChance and MOD_SPELL_CRIT_CHANCE_SCHOOL only (its sheet's 5 holds the passives').
  if (caster.kind !== "pet") {
    chance = f(chance + heldSum(caster, AURA.MOD_SPELL_CRIT_CHANCE));
    chance = f(chance + heldSum(caster, AURA.MOD_CRIT_PCT)); // Player::UpdateSpellCritChance adds it too (StatSystem.cpp l.855)
  }
  chance = f(chance + heldSum(caster, AURA.MOD_SPELL_CRIT_CHANCE_SCHOOL, (e) => (e.misc & spell.school) !== 0));
  // Registered in the cast, "needed for Arcane Potency" (U l.8918–8930): every MOD_SPELL_CRIT_CHANCE aura, and those
  // of MOD_SPELL_CRIT_CHANCE_SCHOOL for the spell's school.
  if (ctx) for (const e of auraEffectsOf(caster))
    if (e.aura === AURA.MOD_SPELL_CRIT_CHANCE || (e.aura === AURA.MOD_SPELL_CRIT_CHANCE_SCHOOL && (e.misc & spell.school) !== 0)) registerApplied(ctx, e.key);
  return applyModF(caster, spell, OP.CRITICAL_CHANCE, chance, ctx);
}

/**
 * A totem's done crit chance (totems.ts, 17 Dec 2026): a creature with a spell mod owner (its owner player, GetSpellModOwner U
 * l.12636–12650), so it can crit (U l.8895–8896). A magic spell of a school other than physical: m_baseSpellCritChance 5 (U l.418, l.8931–8935)
 * plus its own MOD_SPELL_CRIT_CHANCE_SCHOOL; physical 0 (l.8910–8911); then the owner's CRITICAL_CHANCE spell mods (l.8974–8976, applyModF
 * reads the owner's for a totem, mods.ts). A spell that is not of the magic class is not built (no totem spell of the kits has one).
 */
function totemCritDoneChance(caster: Unit, spell: SpellInfo, ctx?: CastContext): number {
  if (hasAttr(spell, ATTR.CANT_CRIT)) return 0;
  if (spell.cast.dmgClass === DMG_CLASS.NONE) return 0;
  if (spell.cast.dmgClass !== DMG_CLASS.MAGIC) throw new Error(`spell ${spell.id}: a totem's crit of damage class ${spell.cast.dmgClass} is not built`);
  let chance = spell.school & 1 ? 0 : f(5 + heldSum(caster, AURA.MOD_SPELL_CRIT_CHANCE_SCHOOL, (e) => (e.misc & spell.school) !== 0));
  chance = applyModF(caster, spell, OP.CRITICAL_CHANCE, chance, ctx);
  return chance;
}

/** roll_chance_f: rand_chance() < chance, rand_chance in [0, 100) (S l.8760). */
export const rollChance = (rng: Rng, chance: number): boolean => next(rng) * 100 < Math.max(0, chance);

/**
 * The resist steps' weights, 0 % to 100 % in tenths (U l.2363–2376): the average resist is the victim's
 * resistance plus 5 per level it has above the caster, over that plus the caster level's constant
 * (150 + (L − 60)(L − 67.5) above 60: 400 at 80), at most 0.75 (U l.2323–2341).
 */
export function resistTable(casterLevel: number, victimLevel: number, resistance: number): number[] {
  const resist = Math.max(resistance, 0) + Math.max((victimLevel - casterLevel) * 5, 0);
  const L = casterLevel;
  const constant = L > 60 ? 150 + (L - 60) * (L - 67.5) : L > 20 ? 50 + (L - 20) * 2.5 : 50;
  const average = Math.min(resist / (resist + constant), 0.75);
  const p = Array.from({ length: 11 }, (_, i) => Math.max(0, 0.5 - 2.5 * Math.abs(0.1 * i - average)));
  if (average <= 0.1) { p[0] = 1 - 7.5 * average; p[1] = 5 * average; p[2] = 2.5 * average; }
  return p;
}

/**
 * The victim's resistance to `school` (a school mask) that GetEffectiveResistChance reads (U l.2306–2342): Unit::GetResistance(mask), the
 * lowest of the mask's schools (U l.15968–15977), from a player victim's sheet (sheet.ts resistances), + the caster's
 * MOD_TARGET_RESISTANCE by misc mask (GetTotalAuraModifierByMiscMask, U l.2316); at least 0 (l.2323). Only when the attacker is a player
 * (charmed runners [Fable, 6 Dec 2026, Q6]); 0 otherwise: creature victims carry none yet, and boss spells keep ignoring the players'
 * resistances until their own declared golden step (Gaps). Spell penetration (GetSpellPenetrationItemMod, l.2317) is on no item of the
 * kits (characters.json: no stat 47), so none is subtracted.
 */
export function victimResistance(attacker: Unit, victim: Unit, school: number): number {
  if (attacker.kind !== "player" || victim.kind !== "player" || !victim.sheet) return 0;
  let resist = -1;
  for (let i = 0; i < 7; i++) if (school & (1 << i) && (resist < 0 || resist > victim.sheet.resistances[i]!)) resist = victim.sheet.resistances[i]!;
  resist = Math.max(resist, 0) + auraSum(attacker, AURA.MOD_TARGET_RESISTANCE, (e) => (e.misc & school) !== 0);
  return Math.max(resist, 0);
}

/**
 * CalcAbsorbResist's partial resist at a player victim (U l.2356–2359): none for a school with the physical bit, none for holy against a
 * player (`!(schoolMask & HOLY) || victim->IsCreature()`): no roll and no random draw; else rollResist with victimResistance. A creature or
 * pet victim keeps the runner's rule as it was (rollResist at 0, the physical bit at the melee and ranged sites only: Gaps).
 */
export function rollSpellResist(rng: Rng, damage: number, attacker: Unit, victim: Unit, school: number): number {
  if (victim.kind === "player" && school & 0b11) return 0;
  return rollResist(rng, damage, attacker.level, victim.level, victimResistance(attacker, victim, school));
}

/**
 * The damage resisted (U l.2378–2385): a step from the table, damage × step / 10 in whole points.
 * Left out, with reasons:
 * - Penetration: a creature victim's resistance is 0 (the units carry none yet); a player victim's is victimResistance's.
 *   Spell penetration (GetSpellPenetrationItemMod, U l.2317) is not on the sheet; the kits' gear has none.
 * - Holy and physical: U l.2359 skips resists for spells with the physical bit and for holy against players (rollSpellResist at a
 *   player victim).
 * - Binary spells: they never get a partial resist (SPELL_ATTR0_CU_BINARY_SPELL, U l.2359). Every fire
 *   spell of the kit has a school-damage or periodic-damage effect, so none is binary (SpellMgr.cpp l.3440–3492).
 * - Absorbs, and MOD_ABILITY_IGNORE_TARGET_RESIST (U l.2391).
 */
export function rollResist(rng: Rng, damage: number, casterLevel: number, victimLevel: number, resistance: number): number {
  const p = resistTable(casterLevel, victimLevel, resistance);
  const r = next(rng);
  let i = 0, sum = p[0]!;
  while (r >= sum && i < 10) sum += p[++i]!;
  return Math.trunc((damage * i) / 10);
}
