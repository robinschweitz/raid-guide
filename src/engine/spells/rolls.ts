// The spell's rolls against its target: hit (WorldObject::MagicSpellHitResult, O l.3541–3660), crit
// (Unit::SpellDoneCritChance U l.8892–8980, SpellTakenCritChance U l.8982–9198), partial resists
// (Unit::GetEffectiveResistChance U l.2306–2342, CalcAbsorbResist U l.2344–2389). The player's rolls use
// its own random stream (rng.ts unitRng).

import type { Unit, World } from "../types.ts";
import type { CreatureCombat } from "../boss.ts";
import { next, type Rng } from "../rng.ts";
import { charmTables } from "../hooks.ts";
import { ATTR, creatureCombatOf, DIFFICULTY, DMG_CLASS, EFFECT, hasAttr, recordOf, type SpellInfo } from "./data.ts";
import { avoidanceSheet } from "./avoidance.ts";
import { applyModF, auraEffectsOf, auraEffectsOfType, auraProductF, auraSum, AURA, controlStateOf, heldSum, isAffected, OP, registerApplied, type AuraEffectView, type CastContext } from "./mods.ts";
import { registeredOwner } from "../petOwners.ts";
import { hasInArc } from "./meleeTable.ts";
import { isAffectingArea } from "./aoe.ts";
import { hasFrozenState } from "./frozen.ts";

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
 * Resilience at a player victim (l.9006) since charmed runners Task 7. Not built: IsCritCapable, the Glyph of Shadowburn (an error), of the family switch (l.9045–9104) the Glyph of
 * Fire Blast, Shiv and Sacred Shield on Flash of Light.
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
  // The family switch, the druid's (U l.9056–9077; 20 Dec 2026): Improved Faerie Fire (GetDummyAuraEffect(SPELLFAMILY_DRUID, icon 109, 0)) on every
  // druid spell at a victim with AURA_STATE_FAERIE_FIRE (any druid's Faerie Fire), then Improved Insect Swarm (icon 1771) on Starfire at a
  // victim with any druid's Moonfire.
  if (spell.cast.dmgClass === DMG_CLASS.MAGIC && spell.family === 7) {
    const talent = (icon: number): number => auraEffectsOf(caster).find((e) => e.aura === AURA.DUMMY && e.i === 0 && e.family === 7 && recordOf(e.spell)?.icon === icon)?.amount ?? 0;
    // AURA_STATE_FAERIE_FIRE as stealth.ts hasFaerieFireState, whose import here would close a cycle.
    if (victim.auras.some((a) => { const r = recordOf(a.spell); return r?.family === 7 && (r.familyFlags[0]! & 0x400) !== 0; })) chance += talent(109);
    if ((spell.familyFlags[0]! & 0x4) && spell.icon === 1485
      && auraEffectsOf(victim).some((e) => e.aura === AURA.PERIODIC_DAMAGE && e.family === 7 && (recordOf(e.spell)!.familyFlags[0] & 0x2) !== 0)) chance += talent(1771);
  }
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
 * - 849, 910 and 911, Shatter's three ranks (the Frost Mage, 17 Dec 2026): 17, 34 and 50 by the fallthrough (911 adds 16, 910 17, 849 17,
 *   l.9017–9025), added only while the victim answers HasAuraState(AURA_STATE_FROZEN, spell, caster) (l.9026–9028: frozen.ts);
 * - 7917 (Glyph of Shadowburn): not built, an error (no runner holds it);
 * - every other misc value: nothing, as the switch's default (l.9042–9043). Improved Flash Heal 63506's misc 7997 is a DUMMY, not in this
 *   loop [Fable, 6 Dec 2026, Q9].
 * The family switch after it (l.9045–9104) is critChance's: the druid's and Lava Burst; Exorcism melee.ts takenCritOverride. Not built: the Glyph
 * of Fire Blast, Shiv, Sacred Shield's Flash of Light crit.
 */
function classScriptCrit(caster: Unit, victim: Unit, spell: SpellInfo): number {
  let chance = 0;
  for (const e of auraEffectsOf(caster)) {
    if (e.aura !== AURA.OVERRIDE_CLASS_SCRIPTS || !isAffected(spell, e.family, e.classMask)) continue;
    switch (e.misc) {
      case 7997: case 7998:
        if (victim.auras.some((a) => a.spell === WEAKENED_SOUL)) chance += e.amount;
        break;
      case 849: case 910: case 911:
        if (hasFrozenState(caster, victim, spell)) chance += (e.misc === 911 ? 16 : 0) + (e.misc !== 849 ? 17 : 0) + 17;
        break;
      case 7917:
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
 * A magic DoT's tick uses this part alone (periodicCritChance): AuraEffect::CalcPeriodicCritChance passes no victim and the tick rolls
 * it as it is (SAE l.1060–1091, l.6390). With `ctx` (the cast as the spell mod taking spell) the crit auras
 * register in the cast (U l.8918–8930).
 */
export function critDoneChance(caster: Unit, spell: SpellInfo, ctx?: CastContext): number {
  if (caster.kind === "totem") return totemCritDoneChance(caster, spell, ctx);
  // A unit without a spell mod owner cannot crit (U l.8895); a player's pet will get its owner's sheet later.
  if (!caster.sheet) return -100;
  checkCritBuilt(spell);
  if (hasAttr(spell, ATTR.CANT_CRIT)) return 0;
  // A melee- or ranged-class spell's crit is weaponCritDoneChance's, never this magic part.
  if (spell.cast.dmgClass === DMG_CLASS.MELEE || spell.cast.dmgClass === DMG_CLASS.RANGED) throw new Error(`spell ${spell.id}: crit of damage class ${spell.cast.dmgClass} in the magic part (rolls.ts weaponCritDoneChance)`);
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
 * Unit::SpellDoneCritChance's melee and ranged classes (U l.8938–8966, l.8974–8976) of a player or pet: PLAYER_RANGED_CRIT_PERCENTAGE for
 * RANGED_ATTACK, PLAYER_CRIT_PERCENTAGE otherwise (the sheet's field, with the held MOD_WEAPON_CRIT_PERCENT and MOD_CRIT_PCT), + the
 * MOD_SPELL_CRIT_CHANCE_SCHOOL auras for the spell's school, then the CRITICAL_CHANCE spell mod. A held MOD_WEAPON_CRIT_PERCENT of an item
 * class would need its fit to the attack type's weapon (P l.7249–7275): not built for a ranged one.
 */
export function weaponCritDoneChance(caster: Unit, spell: SpellInfo, ranged: boolean, ctx?: CastContext): number {
  const sheet = caster.sheet!;
  if (ranged) {
    const held = auraEffectsOf(caster).find((e) => e.aura === AURA.MOD_WEAPON_CRIT_PERCENT && e.itemClass !== -1 && !e.key.startsWith("p:"));
    if (held) throw new Error(`${caster.name}: a held item-dependent MOD_WEAPON_CRIT_PERCENT ${held.spell} on a ranged attack (P l.7249–7275) is not built`);
  }
  let crit = f(f(f(ranged ? sheet.rangedCrit : sheet.meleeCrit) + heldSum(caster, AURA.MOD_WEAPON_CRIT_PERCENT)) + heldSum(caster, AURA.MOD_CRIT_PCT));
  crit = f(crit + auraSum(caster, AURA.MOD_SPELL_CRIT_CHANCE_SCHOOL, (e) => (e.misc & spell.school) !== 0));
  return applyModF(caster, spell, OP.CRITICAL_CHANCE, crit, ctx);
}

/**
 * AuraEffect::CalcPeriodicCritChance (SAE l.1060–1091): a periodic effect's crit chance, the done part alone. 0 without an
 * ABILITY_PERIODIC_CRIT aura of the caster for the spell, but for Rupture (SPELLFAMILY_ROGUE, flag [0] 0x100000), which crits by itself
 * since 3.3.3. By the spell's damage class (SpellDoneCritChance U l.8892–8980): magic as a spell, melee with BASE_ATTACK, ranged with RANGED_ATTACK.
 */
export function periodicCritChance(caster: Unit, spell: SpellInfo, casterAuras: readonly AuraEffectView[], ctx?: CastContext): number {
  const rupture = spell.family === 8 && (spell.familyFlags[0] & 0x100000) !== 0;
  if (!rupture && !casterAuras.some((x) => x.aura === AURA.ABILITY_PERIODIC_CRIT && isAffected(spell, x.family, x.classMask))) return 0;
  const cls = spell.cast.dmgClass;
  if (!caster.sheet || hasAttr(spell, ATTR.CANT_CRIT) || (cls !== DMG_CLASS.MELEE && cls !== DMG_CLASS.RANGED)) return critDoneChance(caster, spell, ctx);
  return weaponCritDoneChance(caster, spell, cls === DMG_CLASS.RANGED, ctx);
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
 * MOD_TARGET_RESISTANCE by misc mask (GetTotalAuraModifierByMiscMask, U l.2316); at least 0 (l.2323). Creatures' spells read it too since
 * 24 Dec 2026 (taken.ts moduleDamage); creature victims carry none yet. Spell penetration (GetSpellPenetrationItemMod, l.2317) is on no item of the
 * kits (characters.json: no stat 47), so none is subtracted.
 */
export function victimResistance(attacker: Unit, victim: Unit, school: number): number {
  if (victim.kind !== "player" || !victim.sheet) return 0;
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
export function rollSpellResist(rng: Rng, damage: number, attacker: Unit, victim: Unit, school: number, spell?: SpellInfo, profile?: World["profile"]): number {
  if (victim.kind === "player" && school & 0b11) return 0;
  const resisted = rollResist(rng, damage, resistLevel(attacker, profile), victim.level, victimResistance(attacker, victim, school));
  return resisted && spell ? ignoreTargetResist(attacker, resisted, school, spell) : resisted;
}

/**
 * The caster's level in the resist constant. On Rising Gods a level 83 creature's spell is resisted as a level 80 caster's: in every boss's
 * logs 24–25.5 % of shadow damage (130 of Shadow Protection: 130 / 530 = 24.5 %; at level 83's 506.5 it were 20.4 %) and 15–17.5 % of the other
 * schools with 75 of Mark of the Wild (75 / 475 = 15.8 %; else 12.9 %) (the fixtures of 60 kills, 24 Dec 2026).
 */
const resistLevel = (attacker: Unit, profile?: World["profile"]): number =>
  (profile === "rising-gods" && attacker.kind !== "player" ? Math.min(attacker.level, 80) : attacker.level);

/**
 * The attacker's MOD_ABILITY_IGNORE_TARGET_RESIST on a resisted part (U l.2388–2401; Chaos Bolt Passive 58284, the Destruction Warlock, 17 Dec
 * 2026): mult = GetTotalAuraMultiplier of the effects whose misc meets the school mask and that affect the spell (IsAffectedOnSpell);
 * damageResisted −= damageResisted × (mult − 1) in float, then uint32 (l.2414). A part below 0 (an amount above 100) is not built.
 */
function ignoreTargetResist(attacker: Unit, resisted: number, school: number, spell: SpellInfo): number {
  const mult = auraProductF(attacker, AURA.MOD_ABILITY_IGNORE_TARGET_RESIST, (e) => (e.misc & school) !== 0 && isAffected(spell, e.family, e.classMask));
  if (mult === 1) return resisted;
  const left = Math.fround(resisted - Math.fround(resisted * Math.fround(mult - 1)));
  if (left < 0) throw new Error(`spell ${spell.id}: MOD_ABILITY_IGNORE_TARGET_RESIST above 100 % (a resisted part below 0, U l.2401) is not built`);
  return Math.trunc(left);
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
 * - Absorbs; MOD_ABILITY_IGNORE_TARGET_RESIST (U l.2388–2401) is rollSpellResist's, for the spell it is given.
 */
export function rollResist(rng: Rng, damage: number, casterLevel: number, victimLevel: number, resistance: number): number {
  const p = resistTable(casterLevel, victimLevel, resistance);
  const r = next(rng);
  let i = 0, sum = p[0]!;
  while (r >= sum && i < 10) sum += p[++i]!;
  return Math.trunc((damage * i) / 10);
}

/** SPELL_ATTR0_AURA_IS_DEBUFF (SharedDefines.h l.396); SPELL_ATTR4_NO_CAST_LOG (l.518). */
const AURA_IS_DEBUFF = { ex: 0, bit: 0x04000000 }, NO_CAST_LOG = { ex: 4, bit: 0x00000001 };
/**
 * SPELL_AURA_MOD_AOE_AVOIDANCE 160, MOD_DEBUFF_RESISTANCE 178, DEFLECT_SPELLS 287, IGNORE_HIT_DIRECTION 288 (SpellAuraDefines.h l.223,
 * l.241, l.350, l.351).
 */
const MOD_AOE_AVOIDANCE = 160, MOD_DEBUFF_RESISTANCE = 178, DEFLECT_SPELLS = 287, IGNORE_HIT_DIRECTION = 288;
/** CR_HIT_TAKEN_SPELL (Unit.h l.244). */
const CR_HIT_TAKEN_SPELL = 13;
/** CREATURE_FLAG_EXTRA_TRIGGER (CreatureData.h l.53). */
const FLAG_EXTRA_TRIGGER = 0x80;
/**
 * The implicit targets _IsPositiveTarget calls negative (SI l.3254–3274): TARGET_UNIT_NEARBY_ENEMY 2, _TARGET_ENEMY 6, _SRC_AREA_ENEMY 15,
 * _DEST_AREA_ENEMY 16, _CONE_ENEMY_24 24, TARGET_DEST_DYNOBJ_ENEMY 28, TARGET_DEST_TARGET_ENEMY 53, TARGET_UNIT_CONE_ENEMY_54 54 and _104 104
 * (SharedDefines.h l.1415–1512).
 */
const ENEMY_TARGETS: ReadonlySet<number> = new Set([2, 6, 15, 16, 24, 28, 53, 54, 104]);
/**
 * The effects SpellMgr::LoadSpellInfoCustomAttributes passes over when it makes a spell binary (SPELL_ATTR0_CU_BINARY_SPELL, SM l.3441–3487):
 * SCHOOL_DAMAGE 2, WEAPON_DAMAGE_NOSCHOOL 17, WEAPON_PERCENT_DAMAGE 31, WEAPON_DAMAGE 58, NORMALIZED_WEAPON_DMG 121, TRIGGER_SPELL 64 and
 * TRIGGER_SPELL_WITH_VALUE 142 (SharedDefines.h l.783–908); an aura effect (APPLY_AURA, PERSISTENT_AREA_AURA, the area auras) of
 * PERIODIC_DAMAGE 3, DUMMY 4, PERIODIC_LEECH 53, PERIODIC_HEALTH_FUNNEL 62, PERIODIC_DAMAGE_PERCENT 89 or PERIODIC_DUMMY 226. A spell
 * with another effect may be binary (its value decides, SM l.3474–3477): not built.
 */
const NON_BINARY_EFFECTS: ReadonlySet<number> = new Set([EFFECT.SCHOOL_DAMAGE, 17, 31, 58, 121, EFFECT.TRIGGER_SPELL, 142]);
const NON_BINARY_AURA_EFFECTS: ReadonlySet<number> = new Set([EFFECT.APPLY_AURA, EFFECT.PERSISTENT_AREA_AURA, 35, 65, 119, 128, 129, 143]);
const NON_BINARY_AURAS: ReadonlySet<number> = new Set([3, 4, 53, 62, 89, 226]);

/**
 * A module creature's combat data (its unit kind's entry at the map's difficulty): melee.ts creatureOf's, read through hooks.ts charmTables
 * (the registry's unit definitions), since combat.ts, which asks persistentAreaTickHit, may not import melee.ts or the registry.
 */
function moduleCreature(world: World, unit: Unit): CreatureCombat {
  const def = world.boss === undefined ? undefined : charmTables[world.boss]?.units[unit.kind];
  if (!def) throw new Error(`${unit.name} (kind "${unit.kind}"): no unit kind of the fight's module, so no creature data for its spell hit roll`);
  return def.creature ?? creatureCombatOf(def.entry, DIFFICULTY[world.difficulty]);
}

/** The result of a persistent area tick's hit roll (SpellMissInfo): every result but `hit` deals and logs nothing. */
export type TickHitResult = "hit" | "miss" | "resist" | "deflect";

/**
 * WorldObject::SpellHitResult (O l.3689–3748, canReflect false) of a boss module's persistent area tick at a unit, as
 * AuraEffect::HandlePeriodicDamageAurasTick asks it of every tick of a PERSISTENT_AREA_AURA effect after the damage immunity
 * (SAE l.6312–6321; combat.ts dealDamage). `caster` is the dynamic object's caster, a module creature: the Coldflame NPC 36672 for
 * Coldflame 69146 (npc_coldflame casts 69147, whose TRIGGER_SPELL is 69146: boss_lord_marrowgar.cpp l.346; Spell.dbc 69147), Lady
 * Deathwhisper for Death and Decay 71001 (boss_lady_deathwhisper.cpp l.371–375). `rng`: the caster's own stream.
 * - SPELL_ATTR3_ALWAYS_HIT: a hit (l.3691–3692). IsImmunedToSpell (l.3695–3696) finds nothing the tick's IsImmunedToDamage before it
 *   (SAE l.6312; combat.ts through immunity.ts isImmuneToOutsideHit) did not: its school part reads IMMUNITY_SCHOOL, which IsImmunedToDamage
 *   reads too (U l.9743–9745), and a player here holds no other immunity (immunity.ts isImmuneToSpell: an error for one); a pet victim's
 *   immunities are not read on this path (isImmuneToOutsideHit: a player's only), as for the damage immunity.
 * - A positive spell at a unit not hostile hits (l.3700–3702): a module's periodic damage spell is negative here, an effect at an enemy
 *   target (_IsPositiveTarget SI l.3254–3274) or SPELL_ATTR0_AURA_IS_DEBUFF (SI l.3059–3061); any other is an error (its positivity is
 *   not checked).
 * - The caster at itself, an evading creature (l.3704–3710): never; a module's tick reaches players and their pets.
 * - By damage class (l.3726–3747): MAGIC, and NONE of family 0 whose effects are all school damage or a PERIODIC_DAMAGE aura, roll
 *   MagicSpellHitResult (magicTickHit); the other NONE spells hit; MELEE and RANGED (MeleeSpellHitResult) are not built, an error.
 */
export function persistentAreaTickHit(world: World, rng: Rng, caster: Unit, victim: Unit, spell: SpellInfo): TickHitResult {
  if (hasAttr(spell, ATTR.ALWAYS_HIT)) return "hit";
  if (!hasAttr(spell, AURA_IS_DEBUFF) && !spell.effects.some((e) => ENEMY_TARGETS.has(e.target) || ENEMY_TARGETS.has(e.targetB)))
    throw new Error(`spell ${spell.id}: a persistent area tick's positivity (SpellInfo::_IsPositiveEffect SI l.3057–3262, SpellHitResult O l.3700–3702) is not checked`);
  switch (spell.cast.dmgClass) {
    case DMG_CLASS.NONE:
      if (spell.family) return "hit";
      if (spell.effects.some((e) => e.effect !== EFFECT.SCHOOL_DAMAGE && e.aura !== AURA.PERIODIC_DAMAGE)) return "hit";
      return magicTickHit(world, rng, caster, victim, spell);
    case DMG_CLASS.MAGIC: return magicTickHit(world, rng, caster, victim, spell);
    default: throw new Error(`spell ${spell.id}: a persistent area tick of damage class ${spell.cast.dmgClass} (MeleeSpellHitResult, O l.3728–3730) is not built`);
  }
}

/**
 * Unit::GetEffectiveResistChance (U l.2306–2342) of a module creature's binary spell at a player or pet: the victim's lowest resistance of the
 * mask's schools (GetResistance(mask), U l.15968–15977; its sheet's) + the creature's MOD_TARGET_RESISTANCE of the school, at least 0; no
 * level part for a binary spell (l.2326–2327); over itself + the constant of the caster's level (l.2329–2339), at most 0.75. A float.
 */
function binaryResist(caster: Unit, victim: Unit, school: number): number {
  if (!victim.sheet) throw new Error(`${victim.name}: GetEffectiveResistChance needs a sheet`);
  let resist = Infinity;
  for (let i = 0; i < 7; i++) if (school & (1 << i)) resist = Math.min(resist, victim.sheet.resistances[i]!);
  resist = Math.max(0, f(resist + auraSum(caster, AURA.MOD_TARGET_RESISTANCE, (e) => (e.misc & school) !== 0)));
  const level = caster.level;
  const constant = level > 60 ? f(150 + f((level - 60) * (level - 67.5))) : level > 20 ? f(50 + f((level - 20) * 2.5)) : 50;
  return Math.min(f(resist / f(resist + constant)), 0.75);
}

/**
 * WorldObject::MagicSpellHitResult (O l.3541–3678) of a module creature's persistent area tick at a player or a pet, and of its direct spell
 * at a holder of an aura this roll reads (taken.ts holderHitRoll, 19 Dec 2026):
 * - SPELL_ATTR3_ALWAYS_HIT and SPELL_ATTR7_NO_ATTACK_MISS hit (l.3556–3562); the victim is alive (the tick returned before, SAE l.6309)
 *   and the caster no vehicle (l.3550–3551).
 * - The levels (l.3565–3568): the caster's for the victim (Creature::getLevelForTarget CR l.3226–3237: a world boss's is the victim's + 3,
 *   CONFIG_WORLD_BOSS_LEVEL_DIFF; else its own), a trigger creature's (CREATURE_FLAG_EXTRA_TRIGGER) at least the spell's SpellLevel; the
 *   victim's own (Unit::getLevelForTarget Unit.h l.1118; a pet is no world boss, Creature.h l.123–129).
 * - modHitChance (l.3584–3608): 96 − levelDiff below 3, else 94 − (levelDiff − 2) × 7 at a player, × 11 at a creature (the dist config's
 *   multipliers, Rate.MissChanceMultiplier.OnlyAffectsPlayer 0: worldserver.conf.dist l.2254–2256); no spell mod owner (a creature's
 *   GetSpellModOwner is none); + the caster's MOD_INCREASES_SPELL_PCT_TO_HIT of the school, + the victim's MOD_ATTACKER_SPELL_HIT_CHANCE of
 *   the school, − its MOD_AOE_AVOIDANCE for a spell affecting an area (aoe.ts isAffectingArea), − a player's CR_HIT_TAKEN_SPELL rating
 *   bonus (no item or aura here gives that rating: an error where one does).
 * - HitChance (l.3611–3628): × 100, + the caster's m_modSpellHitChance × 100 (a creature's: the sum of its MOD_SPELL_HIT_CHANCE auras,
 *   HandleModSpellHitChance SAE l.4706–4716; Unit l.417 starts it at 0), clamped to 100–10000.
 * - One irand(1, 10000) (l.3632): below 10000 − HitChance a miss (l.3634–3635); then below that + the mechanic resist (GetMechanicResistChance
 *   U l.3338–3356: the largest MOD_MECHANIC_RESISTANCE of an effect's mechanic) + the debuff resist (l.3642–3664: a spell whose every effect
 *   is an aura, the victim's largest positive and negative MOD_DEBUFF_RESISTANCE of its dispel type; not for SPELL_ATTR4_NO_CAST_LOG) a
 *   resist (l.3666–3667). A binary spell of a school other than physical and holy adds its effective resist chance (l.3661–3662, binaryResist).
 * - Then, the victim not stunned and the caster in its front half (HasInArc π) or the victim holding IGNORE_HIT_DIRECTION, below that +
 *   its DEFLECT_SPELLS × 100 a deflect (l.3670–3676).
 */
export function magicTickHit(world: World, rng: Rng, caster: Unit, victim: Unit, spell: SpellInfo): TickHitResult {
  if (hasAttr(spell, ATTR.ALWAYS_HIT) || hasAttr(spell, ATTR.NO_ATTACK_MISS)) return "hit";
  if (caster.kind === "player" || caster.kind === "pet" || caster.kind === "totem") throw new Error(`${caster.name}: the hit roll of a ${caster.kind}'s spell ${spell.id} through a module's damage is not built`);
  if (victim.kind !== "player" && victim.kind !== "pet") throw new Error(`${victim.name}: the hit roll of a module's spell ${spell.id} at a ${victim.kind} is not built`);
  const creature = moduleCreature(world, caster);
  let casterLevel = creature.worldBoss ? Math.min(255, Math.max(1, victim.level + 3)) : caster.level;
  if (creature.flagsExtra & FLAG_EXTRA_TRIGGER) casterLevel = Math.max(casterLevel, spell.cast.spellLevel);
  const levelDiff = victim.level - casterLevel;
  const multiplier = victim.kind === "player" ? 7 : 11;
  const bySchool = (e: { misc: number }): boolean => (e.misc & spell.school) !== 0;
  let modHit = levelDiff < 3 ? 96 - levelDiff : 94 - (levelDiff - 2) * multiplier;
  modHit += auraSum(caster, AURA.MOD_INCREASES_SPELL_PCT_TO_HIT, bySchool);
  modHit += auraSum(victim, AURA.MOD_ATTACKER_SPELL_HIT_CHANCE, bySchool);
  if (isAffectingArea(spell)) modHit -= auraSum(victim, MOD_AOE_AVOIDANCE);
  if (victim.kind === "player" && ((victim.sheet?.ratings[CR_HIT_TAKEN_SPELL] ?? 0) !== 0
    || auraEffectsOfType(victim, AURA.MOD_RATING).some((e) => (e.misc & (1 << CR_HIT_TAKEN_SPELL)) !== 0)))
    throw new Error(`${victim.name}: CR_HIT_TAKEN_SPELL (MagicSpellHitResult O l.3606–3608) is not built`);
  let hitChance = modHit * 100 + Math.trunc(f(auraSum(caster, AURA.MOD_SPELL_HIT_CHANCE) * 100));
  hitChance = Math.min(10000, Math.max(100, hitChance));
  let tmp = 10000 - hitChance;
  const rand = 1 + Math.floor(next(rng) * 10000);
  if (rand < tmp) return "miss";
  let mechanic = 0;
  for (const e of spell.effects) {
    const m = e.mechanic ?? spell.mechanic ?? 0;
    if (m) mechanic = Math.max(mechanic, auraSum(victim, AURA.MECHANIC_RESISTANCE, (x) => x.misc === m));
  }
  tmp += mechanic * 100;
  if (!hasAttr(spell, NO_CAST_LOG)) {
    if (spell.effects.every((e) => e.aura !== 0)) {
      const debuff = auraEffectsOfType(victim, MOD_DEBUFF_RESISTANCE).filter((e) => e.misc === (spell.dispel ?? 0)).map((e) => e.amount);
      tmp += (Math.max(0, ...debuff) + Math.min(0, ...debuff)) * 100;
    }
    const binary = spell.effects.some((e) => !NON_BINARY_EFFECTS.has(e.effect) && !(NON_BINARY_AURA_EFFECTS.has(e.effect) && NON_BINARY_AURAS.has(e.aura)));
    if (binary && (spell.school & 3) === 0) tmp += Math.trunc(f(binaryResist(caster, victim, spell.school) * 10000));
  }
  if (rand < tmp) return "resist";
  const deflect = auraSum(victim, DEFLECT_SPELLS);
  if (deflect !== 0 && controlStateOf(victim) !== "stun" && (hasInArc(victim, caster, Math.PI) || auraEffectsOfType(victim, IGNORE_HIT_DIRECTION).length > 0)) {
    tmp += deflect * 100;
    if (rand < tmp) return "deflect";
  }
  return "hit";
}
