// Melee (stage S2a1, docs/superpowers/specs/2026-11-23-blood-dk-s2-design.md "Melee"), general for every class that
// swings a weapon: both attack tables behind one outcome table (meleeTable.ts, re-exported here), the white swing's
// damage, armour, the weapon-damage effects and the melee spell's hit, crit and block, after AzerothCore's Unit.cpp (U),
// SpellEffects.cpp (SE) and StatSystem.cpp (SS). Floats are AzerothCore's float32 (Math.fround) in its own order;
// Math.trunc is each conversion to an integer. The player's rolls come from its own stream (rng.ts unitRng); the boss's
// rollMelee (combat.ts) keeps the world's.
// melee.ts imports combat.ts and procs.ts; combat.ts imports only the leaves meleeTable.ts and reach.ts (the melee reach,
// distSq, isMoving). cast.ts and melee.ts import each other's functions (the melee spell's rolls): both are function
// declarations or arrow constants read only inside functions, which ES modules bind before either file runs, as cast.ts and
// procs.ts do.

export { hasInArc, meleeOutcome, type MeleeOutcome, type MeleeTable } from "./meleeTable.ts";
import { swingRage } from "./rage.ts";
import { hasInArc, meleeOutcome, type MeleeOutcome, type MeleeTable } from "./meleeTable.ts";
import type { Unit, World } from "../types.ts";
import type { CreatureCombat } from "../boss.ts";
import { isAttackable, unitDef } from "../units.ts";
import { emit } from "../world.ts";
import { createRng, range, unitRng, type Rng } from "../rng.ts";
import { addDamageThreat, applyDamage, attacked, holdsAbsorb, takenModifier, type DamageExtra } from "../combat.ts";
import { defensiveOfAura } from "../defensiveTable.ts";
import { MODEL_DEFENSIVES } from "../defensiveModels.ts";
import { totalAttackPower, weaponDamageRange, type Sheet, type Weapon } from "../character/sheet.ts";
import { ATTR, creatureCombatOf, DMG_CLASS, EFFECT, effectPoints, hasAttr, moduleSpellInfo, recordOf, WEAPON_EFFECTS, type SpellInfo } from "./data.ts";
import { DIFFICULTY, isImmuneToSchoolMask, isImmuneToSpell } from "./immunity.ts";
import { doneHooks } from "../hooks.ts";
import { addPct, applyModF, AURA, auraEffectsOf, auraEffectsOfType, auraProductF, auraSum, controlStateOf, heldAmount, heldSum, isAffected, isControlled, OP, schoolThreatFactor, type CastContext } from "./mods.ts";
import { allEffectsMechanics, calcValue, classScript7277, RAGE_OF_RIVENDARE, rageOfRivendare, DIRTY_DEEDS_MELEE, dirtyDeeds, diseasesByCaster, dkDummyAmount, effectValue, validateAttribute6 } from "./damage.ts";
import { addComboPointGain } from "./combo.ts";
import { spellBaseDamageBonusDone } from "./damage.ts";
import { rollChance, rollSpellResist, weaponCritDoneChance } from "./rolls.ts";
import { absorbDamage } from "./absorb.ts";
import { castItemCombatSpell, isPositiveSpell, meleeHitMask, PROC, procMelee, procModuleHit } from "./procs.ts";
import { noteDamaged } from "./extraAttacks.ts";
import { leewayOf, withinMeleeRange } from "./reach.ts";
import { casterState } from "./state.ts";
import { getAttackTime, timerClock } from "./swing.ts";
import { avoidanceSheet } from "./avoidance.ts";
import { ownerOf } from "../pet.ts";
import { ownBoundingRadius } from "./scale.ts";
import { summonCreatureOf, summonStateOf } from "./summonData.ts";

const f = Math.fround;

/** CREATURE_FLAG_EXTRA_NO_PARRY, _NO_BLOCK, _NO_DODGE (CreatureData.h l.48, 50, 69); VICTIMSTATE_DODGE (Unit.h l.88). */
const NO_PARRY = 0x4, NO_BLOCK = 0x10, NO_DODGE = 0x00800000, VICTIMSTATE_DODGE = 2;

/** BASE_ATTACK 0 or OFF_ATTACK 1 (WeaponAttackType): a melee hand. */
export type Hand = 0 | 1;
/** WeaponAttackType (Unit.h): BASE_ATTACK 0, OFF_ATTACK 1, RANGED_ATTACK 2 (S8a1 Task 3). */
export type AttackType = 0 | 1 | 2;
export const RANGED_ATTACK = 2;

/**
 * A creature's combat data: a test's own (boss.ts UnitDef.creature), else its entry's export at the world's difficulty
 * (data.ts creatureCombatOf, the index immunity.ts DIFFICULTY gives); an error for a player or a unit without a kind.
 */
export function creatureOf(world: World, unit: Unit): CreatureCombat {
  if (unit.kind === "pet") return petCreature(unit);
  if (unit.kind === "totem") return totemCreature(world, unit);
  const def = unit.kind === "player" ? undefined : unitDef(world, unit);
  if (!def) throw new Error(`${unit.name} (kind "${unit.kind}") has no unit kind of the fight: it has no creature combat data`);
  return def.creature ?? creatureCombatOf(def.entry, DIFFICULTY[world.difficulty]);
}

/**
 * A hunter pet's creature data (S8a2): no world boss; CREATURE_TYPE_BEAST 1 (a tamed beast: the wolf family's); flags_extra 0 (the tamed
 * wolf's template is mod-playerbots' random pick, PB PlayerbotFactory.cpp l.1496–1627: none of the tameable wolves carries combat flags
 * [read: an open point]); its armour is its sheet's (Guardian::UpdateArmor). Its bounding radius: scale.ts.
 * A summoned guardian (its summon state, a Mirror Image or a ghoul; 22 Dec 2026) has its own template's type and flags_extra
 * (Unit::GetCreatureType reads the template, Unit.cpp; GetUnitParryChance's humanoid 5 %, U l.3563–3589).
 */
function petCreature(unit: Unit): CreatureCombat {
  const sheet = unit.sheet;
  if (!sheet) throw new Error(`${unit.name}: a pet without a sheet`);
  const summon = summonStateOf(unit);
  const template = summon?.kind === "guardian" ? summonCreatureOf(summon.entry) : undefined;
  return {
    worldBoss: false, type: template?.type ?? 1, flagsExtra: template?.flagsExtra ?? 0, armor: sheet.armor,
    get boundingRadius(): number { return ownBoundingRadius(unit)!; },
  };
}

/**
 * A totem's creature data (21 Dec 2026: Deathwhisper's cultists swing at a Healing Stream Totem whose heals put it on their threat lists,
 * Spell.cpp l.2862–2865 and ThreatManager::ForwardThreatForAssistingMe TM l.772–798 with the totem as the assistant): its template's
 * (summonData.ts summonCreatureOf: type, flags_extra), no world boss. Its armour is Creature::SelectLevel's (CR l.1511–1566) at the level the
 * template rolls, urand(minlevel, maxlevel) (l.1520); Totem::InitStats then sets the owner's level without new stats (Totem.cpp l.75). The
 * level is drawn at its first need from the totem's own stream [I] (AzerothCore draws it at the summon from the one server generator): only a
 * creature's swing at a totem reads it.
 */
function totemCreature(world: World, unit: Unit): CreatureCombat {
  const state = summonStateOf(unit);
  if (!state) throw new Error(`${unit.name}: a totem without its summon state`);
  const c = summonCreatureOf(state.entry);
  const lo = Math.min(c.minLevel, c.maxLevel), hi = Math.max(c.minLevel, c.maxLevel);
  return {
    worldBoss: false, type: c.type, flagsExtra: c.flagsExtra,
    get armor(): number {
      state.templateLevel ??= lo === hi ? lo : range(unitRng(world, unit), lo, hi);
      const armor = c.armorByLevel[state.templateLevel - lo];
      if (armor === undefined) throw new Error(`${unit.name}: no armour for template level ${state.templateLevel} (run node tools/character-data.ts)`);
      return armor;
    },
    get boundingRadius(): number { return ownBoundingRadius(unit)!; },
  };
}

/** S2a1 builds a player's melee at a creature; a player victim (PvP, resilience: U l.14888–14941) is an error. */
function creatureVictim(victim: Unit): void {
  if (victim.kind === "player") throw new Error(`${victim.name}: melee at a player is not built (S2a1: a player's melee at a creature)`);
}

/**
 * A player victim of a player's (or a pet's) melee: a charmed player's at the raid, the raid's at him (charmed runners Task 6). His numbers
 * are his sheet's with the held ratings (avoidance.ts avoidanceSheet, as a creature's swing at him reads them).
 */
const playerVictim = (victim: Unit): Sheet => avoidanceSheet(victim);

/**
 * Unit::ApplyResilience's damage part (U l.14888–14941) for a melee or ranged hit (CR_CRIT_TAKEN_MELEE, _RANGED: the same rating, the
 * sheet's `resilience` percent, GetCombatRatingReduction U l.15111–15121): only when the attacker CanApplyResilience (a player, Player.cpp
 * l.415, or a player's pet, U l.7498) and the victim is a player or a player's pet (its owner's rating, l.14894–14902). A crit first loses
 * GetMeleeCritDamageReduction (min(rating × 2.2, 33) %), then every hit GetMeleeDamageReduction (min(rating × 2, 100) %), each
 * CalculatePct(uint32 damage, float percent) (Unit.h l.1280, l.1291, U l.15123–15127). CalculateMeleeDamage l.1958–1970, CalculateSpellDamageTaken
 * l.1600–1614 (charmed runners Task 6).
 */
export function resilienceReduced(world: World, attacker: Unit, victim: Unit, damage: number, crit: boolean): number {
  const controlledByPlayer = attacker.kind === "player" || (attacker.kind === "pet" && ownerOf(world, attacker)?.kind === "player");
  const target = victim.kind === "player" ? victim : victim.kind === "pet" ? ownerOf(world, victim) : undefined;
  if (!controlledByPlayer || target?.kind !== "player" || damage <= 0) return damage;
  const rating = f(avoidanceSheet(target).resilience);
  if (rating === 0) return damage;
  const pct = (d: number, rate: number, cap: number) => Math.trunc(f(f(d * f(Math.min(f(rating * f(rate)), cap))) / 100));
  if (crit) damage -= pct(damage, 2.2, 33);
  damage -= pct(damage, 2, 100);
  return damage;
}

/** Unit::GetUnitDodgeChance (U l.3546–3561) of a player: m_realDodge (the sheet's realDodge). */
const playerDodge = (victim: Unit): number => playerVictim(victim).realDodge;
/** Unit::GetUnitParryChance (U l.3563–3589) of a player: m_realParry with a weapon in either hand (CanParry: the sheet's realParry is 0 without the skill). */
const playerParry = (victim: Unit): number => { const s = playerVictim(victim); return s.mainHand || s.offHand ? s.realParry : 0; };
/** Unit::GetUnitBlockChance (U l.3606–3627) of a player: PLAYER_BLOCK_PERCENTAGE with a shield (the sheet's block, as creatureTable reads it). */
const playerBlock = (victim: Unit): number => playerVictim(victim).block;

/** Creature::getLevelForTarget (Creature.cpp l.3226–3237): a world boss is the target's level + WorldBossLevelDiff 3 (worldserver.conf.dist l.3060), anyone else its own. */
export function levelForTarget(world: World, unit: Unit, target: Unit): number {
  if (unit.kind === "player" || !creatureOf(world, unit).worldBoss) return unit.level;
  return Math.min(255, Math.max(1, target.level + 3));
}

/** Unit::GetCreatureTypeMask (Unit.h l.834–838): a player is humanoid 7 (U l.11598–11608; forms not built). */
export function creatureTypeMask(world: World, unit: Unit): number {
  const type = unit.kind === "player" ? 7 : creatureOf(world, unit).type;
  return type >= 1 ? 1 << (type - 1) : 0;
}

/**
 * Unit::GetWeaponSkillValue (U l.3707–3745): a player's skill for the hand (the sheet's), 0 for an empty off hand; a
 * creature's GetUnitMeleeSkill (Unit.h l.1205), its level for the target × 5. MOD_SKILL on a weapon skill line is not
 * built: an error.
 */
export function weaponSkillOf(world: World, unit: Unit, hand: AttackType, target: Unit): number {
  if (unit.kind !== "player") return levelForTarget(world, unit, target) * 5;
  const sheet = unit.sheet!;
  const skill = sheet.auraEffects.find((e) => e.aura === AURA.MOD_SKILL && e.misc !== 95);
  if (skill) throw new Error(`${unit.name}: MOD_SKILL of skill line ${skill.misc} (spell ${skill.spell}) is not built for the weapon skill`);
  if (hand === 1 && !sheet.offHand) return 0;
  if (hand === 2 && !sheet.ranged) return 0;
  return sheet.weaponSkill[hand];
}

/** Unit::GetDefenseSkillValue (U l.3532–3544): a player's skill and rating (the sheet's defense, with its held ratings: avoidance.ts); a creature's level for the attacker × 5. */
export const defenseSkillOf = (world: World, unit: Unit, attacker: Unit): number => (unit.kind === "player" ? avoidanceSheet(unit).defense : levelForTarget(world, unit, attacker) * 5);

/**
 * IsNonMeleeSpellCast(false, false, true) (U l.3065, 3096, 3112, 3489): a boss module's cast (Unit.cast) or the runner's
 * cast or channel. UNIT_STATE_CONTROLLED (a stun) is not modelled: no S2a1 target is stunned.
 */
export const isCasting = (unit: Unit): boolean => unit.cast !== null || !!casterState(unit)?.casting;

/** m_modMeleeHitChance: a player's MOD_HIT_CHANCE and melee hit rating (the sheet's meleeHit) plus the held MOD_HIT_CHANCE; a creature's MOD_HIT_CHANCE. */
const meleeHitOf = (unit: Unit): number => (unit.sheet ? f(f(unit.sheet.meleeHit) + heldSum(unit, AURA.MOD_HIT_CHANCE)) : auraSum(unit, AURA.MOD_HIT_CHANCE));
/** m_modRangedHitChance (SS l.877–881): the sheet's, with the held MOD_HIT_CHANCE (as meleeHitOf). */
const rangedHitOf = (unit: Unit): number => (unit.sheet ? f(f(unit.sheet.rangedHit) + heldSum(unit, AURA.MOD_HIT_CHANCE)) : auraSum(unit, AURA.MOD_HIT_CHANCE));

/** Whether CURRENT_MELEE_SPELL holds a next-swing spell (U l.14958; swing.ts MeleeState.next). */
const nextMeleeHeld = (unit: Unit): boolean => !!casterState(unit)?.melee.next;

/**
 * Unit::MeleeSpellMissChance (U l.14949–14996) in percent, a float:
 * - the victim's GetUnitMissChance (U l.3591–3604): 5, less its MOD_ATTACKER_MELEE_HIT_CHANCE (_RANGED_ for RANGED_ATTACK);
 * - + 19 for a white swing of a dual-wielder, unless the next-swing slot is full (l.14958–14961);
 * - the skill difference against a creature: 0.1 a point, past 10 points 1 + 0.4 each (l.14967–14970);
 * - the RESIST_MISS_CHANCE spell mod on 100, for a spell (l.14975–14982);
 * - less the attacker's m_modMeleeHitChance (m_modRangedHitChance for RANGED_ATTACK, l.14986–14989); 0 … 60.
 * SPELL_ATTR7_NO_ATTACK_MISS is 0. `ranged`: RANGED_ATTACK (a ranged-class spell, the judgements; S6a Task 4).
 */
export function meleeMissChance(_world: World, attacker: Unit, victim: Unit, _hand: Hand, skillDiff: number, spell?: SpellInfo, ctx?: CastContext, ranged = false): number {
  if (spell && hasAttr(spell, ATTR.NO_ATTACK_MISS)) return 0;
  // GetUnitMissChance (U l.3591–3604): a player victim adds GetMissPercentageFromDefence (the sheet's missFromDefense; charmed runners Task 6).
  const player = victim.kind === "player";
  let miss = f(f(5 + (player ? f(playerVictim(victim).missFromDefense) : 0)) - auraSum(victim, ranged ? AURA_MOD_ATTACKER_RANGED_HIT_CHANCE : AURA.MOD_ATTACKER_MELEE_HIT_CHANCE));
  if (!spell && !ranged && attacker.sheet?.offHand && !nextMeleeHeld(attacker)) miss = f(miss + 19);
  const diff = -skillDiff;
  // A player victim: 0.04 a point he lacks, else 0.02 (l.14966–14968); a creature: 0.1 a point, past 10 points 1 + 0.4 each (l.14969–14970).
  if (player) miss = f(miss + (diff > 0 ? f(diff * f(0.04)) : f(diff * f(0.02))));
  else miss = f(miss + (diff > 10 ? f(1 + f((diff - 10) * f(0.4))) : f(diff * f(0.1))));
  let hit = f(100);
  if (spell) hit = applyModF(attacker, spell, OP.RESIST_MISS_CHANCE, hit, ctx);
  miss = f(miss - f(hit - 100));
  miss = f(miss - (ranged ? rangedHitOf(attacker) : meleeHitOf(attacker)));
  return miss < 0 ? 0 : miss > 60 ? 60 : miss;
}

/** Unit::GetUnitDodgeChance (U l.3546–3561) of a creature: 5, 5.85 for a world boss, + MOD_DODGE_PERCENT, at least 0; a totem's 0 (l.3553–3554). */
export function dodgeOf(world: World, victim: Unit): number {
  creatureVictim(victim);
  if (victim.kind === "totem") return 0;
  const d = f(f(creatureOf(world, victim).worldBoss ? 5.85 : 5) + auraSum(victim, AURA.MOD_DODGE_PERCENT));
  return d > 0 ? d : 0;
}
/** Unit::GetUnitParryChance (U l.3563–3589) of a creature: 13.4 for a world boss, 5 for a humanoid, else 0, + MOD_PARRY_PERCENT, at least 0. */
export function parryOf(world: World, victim: Unit): number {
  creatureVictim(victim);
  const c = creatureOf(world, victim);
  const p = f(f(c.worldBoss ? 13.4 : c.type === 7 ? 5 : 0) + auraSum(victim, AURA.MOD_PARRY_PERCENT));
  return p > 0 ? p : 0;
}
/** Unit::GetUnitBlockChance (U l.3606–3627) of a creature: 5 + MOD_BLOCK_PERCENT, at least 0; a totem's 0 (l.3624–3625). */
export function blockOf(_world: World, victim: Unit): number {
  creatureVictim(victim);
  if (victim.kind === "totem") return 0;
  const b = f(5 + auraSum(victim, AURA.MOD_BLOCK_PERCENT));
  return b > 0 ? b : 0;
}
/** Creature::GetShieldBlockValue (Creature.h l.157–160): level / 2 + strength / 20; a creature's strength is 0 (Creature.cpp l.640–657 sets no stats). */
export const shieldBlockValue = (victim: Unit): number => Math.trunc(victim.level / 2);

/** Unit::GetCritChanceFromSkillDiff (U l.3693–3705): against a creature of higher defence, 0.12 a point, + 3 past 15 points; else 0.04 a point. */
export function critFromSkillDiff(world: World, attacker: Unit, victim: Unit): number {
  const skillDiff = defenseSkillOf(world, victim, attacker) - levelForTarget(world, attacker, victim) * 5;
  if (victim.kind === "player" || skillDiff <= 0) return f(-skillDiff * f(0.04));
  let suppression = f(skillDiff * f(0.12));
  if (skillDiff >= 15) suppression = f(suppression + 3);
  return -suppression;
}

/**
 * Unit::GetUnitCriticalChance (U l.3629–3691) for a hand, a float: PLAYER_CRIT_PERCENTAGE (the sheet's meleeCrit, plus
 * the held MOD_WEAPON_CRIT_PERCENT and MOD_CRIT_PCT, which update it, SS l.658–725; the off hand's field is taken as
 * the main hand's: no weapon-specific crit in S2a1), the victim's MOD_ATTACKER_MELEE_CRIT_CHANCE and
 * MOD_CRIT_CHANCE_FOR_CASTER from this attacker, the skill difference, the victim's
 * MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE; at least 0.
 */
/**
 * PLAYER_CRIT_PERCENTAGE (Player::UpdateCritPercentage, SS l.658–725): the sheet's melee crit with the held MOD_WEAPON_CRIT_PERCENT and
 * MOD_CRIT_PCT, as meleeCritChance reads it (S12a2 Task 6: spell_dk_rune_of_the_fallen_crusader).
 */
export const playerCritPercentage = (unit: Unit): number =>
  f(f(f(unit.sheet!.meleeCrit) + heldSum(unit, AURA.MOD_WEAPON_CRIT_PERCENT)) + heldSum(unit, AURA.MOD_CRIT_PCT));

/** Unit::IsPet of a unit: a player's Pet (Player::GetPet, Unit.pet: the hunter's and the warlock's), not a guardian. */
export const isTruePet = (world: World, unit: Unit): boolean => unit.kind === "pet" && ownerOf(world, unit)?.pet === unit.id;

export function meleeCritChance(world: World, attacker: Unit, victim: Unit, _hand: Hand): number {
  let crit = attacker.sheet ? playerCritPercentage(attacker)
    : f(f(5 + auraSum(attacker, AURA.MOD_WEAPON_CRIT_PERCENT)) + auraSum(attacker, AURA.MOD_CRIT_PCT));
  crit = f(crit + auraSum(victim, AURA.MOD_ATTACKER_MELEE_CRIT_CHANCE));
  crit = f(crit + auraSum(victim, AURA.MOD_CRIT_CHANCE_FOR_CASTER, (e) => e.source === attacker.id));
  // ApplyResilience's crit part (U l.3676–3679): a player victim's GetMeleeCritChanceReduction, the sheet's resilience (charmed runners Task 6).
  if (victim.kind === "player") crit = f(crit - f(playerVictim(victim).resilience));
  // A creature victim with a player owner (a pet, a guardian) takes its owner's (ApplyResilience U l.14894–14902).
  else if (victim.kind === "pet") { const owner = ownerOf(world, victim); if (owner?.kind === "player") crit = f(crit - f(playerVictim(owner).resilience)); }
  crit = f(crit + critFromSkillDiff(world, attacker, victim));
  crit = f(crit + auraSum(victim, AURA.MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE));
  return crit < 0 ? 0 : crit;
}

/** What expertise takes off a dodge or parry, in hundredths: a player's int32(m_Expertise / 4 × 100) (P l.5392–5404); a creature's or a pet's MOD_EXPERTISE × 25 (U l.3059, l.3093). */
export const expertiseOf = (attacker: Unit, hand: Hand): number =>
  attacker.kind === "player" && attacker.sheet ? Math.trunc(f(f(attacker.sheet.meleeExpertise[hand] / 4) * 100)) : auraSum(attacker, AURA.MOD_EXPERTISE) * 25;

/**
 * The player's white-swing table against a creature: RollMeleeOutcomeAgainst's wrapper (U l.2990–3010) and its checks
 * (l.3012–3189).
 * - **The chances:** each as int32 of its float × 100.
 * - **Dodge:** a creature dodges from behind too (only a player victim cannot, l.3049–3054); not with
 *   CREATURE_FLAG_EXTRA_NO_DODGE; less expertise; + MOD_COMBAT_RESULT_CHANCE (VICTIMSTATE_DODGE) × 100; × MOD_ENEMY_DODGE.
 * - **Parry and block:** never from behind (the victim's front half, HasInArc(π), l.3081–3084); parry less expertise;
 *   not with NO_PARRY, NO_BLOCK.
 * - **A casting victim:** none of the three (IsNonMeleeSpellCast).
 * - **Glancing:** a player's (not ranged) against a creature of its level or above: 6 % + 1.2 % per skill point short
 *   of the victim's defence (the skill capped at the attacker's maximum), at most 40 % (l.3130–3150).
 * - **Crushing:** never for a player (IsControlledByPlayer, l.3153–3175).
 * Not built: evading creatures, SPELL_AURA_IGNORE_HIT_DIRECTION (no S2a1 unit holds it).
 * A pet or a guardian victim (a charmed player's swing at a Mirror Image, Lady Deathwhisper's Dominate Mind, 22 Dec 2026) is a creature
 * victim here: its dodge, parry and block are a creature's (dodgeOf, parryOf, blockOf, its template's type for a guardian, petCreature),
 * its defence its level × 5; it glances unless it is a Pet (isTruePet).
 * A pet (S8a2 Task 4) rolls on the same table: its skills are its level × 5 (GetUnitMeleeSkill), its crit a creature's (its sheet, Task 3),
 * its expertise MOD_EXPERTISE × 25 (expertiseOf); it glances as a player does (IsPlayer() || IsPet(), l.3130–3133) and never crushes (a
 * pet of a player IsControlledByPlayer, l.3153–3157).
 */
export function playerTable(world: World, attacker: Unit, victim: Unit, hand: Hand): MeleeTable {
  if ((attacker.kind !== "player" && attacker.kind !== "pet") || !attacker.sheet) throw new Error(`${attacker.name}: the player's attack table needs a player or a pet with a sheet`);
  if (victim.kind === "player") return pvpTable(world, attacker, victim, hand);
  creatureVictim(victim);
  const creature = creatureOf(world, victim);
  const skill = weaponSkillOf(world, attacker, hand, victim);
  const victimMax = levelForTarget(world, victim, attacker) * 5;
  const attackerMax = levelForTarget(world, attacker, victim) * 5;
  const miss = Math.trunc(f(meleeMissChance(world, attacker, victim, hand, skill - victimMax) * 100));
  const crit = Math.trunc(f(meleeCritChance(world, attacker, victim, hand) * 100));
  let dodge = Math.trunc(f(dodgeOf(world, victim) * 100));
  let parry = Math.trunc(f(parryOf(world, victim) * 100));
  let block = Math.trunc(f(blockOf(world, victim) * 100));
  const expertise = expertiseOf(attacker, hand);
  // Casting or controlled (a stun): no dodge, parry or block (U l.3067–3069, l.3099–3101, l.3116–3118).
  const casting = isCasting(victim) || isControlled(victim);
  if (creature.flagsExtra & NO_DODGE) dodge = 0;
  else {
    dodge -= expertise;
    dodge += auraSum(attacker, AURA.MOD_COMBAT_RESULT_CHANCE, (e) => e.misc === VICTIMSTATE_DODGE) * 100;
    dodge = Math.trunc(f(dodge * auraProductF(attacker, AURA.MOD_ENEMY_DODGE)));
    if (casting) dodge = 0;
  }
  if (!hasInArc(victim, attacker, Math.PI)) { parry = 0; block = 0; }
  else {
    parry -= expertise;
    if (creature.flagsExtra & NO_PARRY || casting) parry = 0;
    if (creature.flagsExtra & NO_BLOCK || casting) block = 0;
  }
  // No glancing at a Pet (l.3130–3133: !victim->IsPet(); a player's Pet is its Player::GetPet, Unit.pet); a guardian is no Pet, and glances.
  const glancing = !isTruePet(world, victim) && attacker.level <= levelForTarget(world, victim, attacker)
    ? Math.min(4000, 600 + (defenseSkillOf(world, victim, attacker) - Math.min(skill, attackerMax)) * 120) : null;
  return { miss, dodge, parry, block, glancing, crushing: null, crit, skillBonus: 4 * (skill - victimMax) };
}

/**
 * RollMeleeOutcomeAgainst (U l.2990–3189) of a player's (or a pet's) white swing at a player: a charmed player's at the raid, the raid's at a
 * charmed player (charmed runners Task 6).
 * - **Skills:** the attacker's weapon skill (weaponSkillOf), both maxima the levels × 5 (GetMaxSkillValueForLevel), the victim's defence
 *   (the sheet's `defense`); skillBonus = 4 × (weapon skill − the victim's maximum) (l.3029).
 * - **Miss:** MeleeSpellMissChance (U l.14949–14996, meleeMissChance): 5 + the victim's missFromDefense − MOD_ATTACKER_MELEE_HIT_CHANCE, + 19
 *   for a dual-wield white swing, the player-victim skill rule (0.04 a point he lacks, else 0.02), − the attacker's melee hit.
 * - **Crit:** GetUnitCriticalChance (U l.3629–3691, meleeCritChance): PLAYER_CRIT_PERCENTAGE, the victim's crit auras, ApplyResilience (the victim's
 *   resilience, l.14909–14912), GetCritChanceFromSkillDiff's player rule (−0.04 × (defence − the attacker's maximum), l.3696–3697).
 * - **Dodge:** m_realDodge; none from behind for a player victim (l.3047–3049); − expertise, + MOD_COMBAT_RESULT_CHANCE, × MOD_ENEMY_DODGE.
 * - **Parry and block:** m_realParry with a weapon, PLAYER_BLOCK_PERCENTAGE with a shield; neither from behind (l.3081–3084); parry −
 *   expertise.
 * - **A casting or controlled victim** neither dodges, parries nor blocks (l.3065, l.3096, l.3112).
 * - **No glancing** (only at a victim that is not a player or a pet, l.3130–3133); **no crushing** (IsControlledByPlayer, l.3153–3157).
 */
export function pvpTable(world: World, attacker: Unit, victim: Unit, hand: Hand): MeleeTable {
  if ((attacker.kind !== "player" && attacker.kind !== "pet") || !attacker.sheet) throw new Error(`${attacker.name}: the player-versus-player table needs a player or a pet attacker with a sheet`);
  if (victim.kind !== "player" || !victim.sheet) throw new Error(`${victim.name}: pvpTable is a swing at a player with a sheet`);
  const sheet = playerVictim(victim);
  const skill = weaponSkillOf(world, attacker, hand, victim);
  const victimMax = levelForTarget(world, victim, attacker) * 5;
  const miss = Math.trunc(f(meleeMissChance(world, attacker, victim, hand, skill - victimMax) * 100));
  const crit = Math.trunc(f(meleeCritChance(world, attacker, victim, hand) * 100));
  let dodge = Math.trunc(f(f(sheet.realDodge) * 100));
  let parry = Math.trunc(f(f(playerParry(victim)) * 100));
  let block = Math.trunc(f(f(sheet.block) * 100));
  const expertise = expertiseOf(attacker, hand);
  const cannot = isCasting(victim) || isControlled(victim);
  const front = hasInArc(victim, attacker, Math.PI);
  if (!front) dodge = 0;
  else {
    dodge -= expertise;
    dodge += auraSum(attacker, AURA.MOD_COMBAT_RESULT_CHANCE, (e) => e.misc === VICTIMSTATE_DODGE) * 100;
    dodge = Math.trunc(f(dodge * auraProductF(attacker, AURA.MOD_ENEMY_DODGE)));
    if (cannot) dodge = 0;
  }
  if (!front) { parry = 0; block = 0; }
  else {
    parry -= expertise;
    if (cannot) { parry = 0; block = 0; }
  }
  return { miss, dodge, parry, block, glancing: null, crushing: null, crit, skillBonus: 4 * (skill - victimMax) };
}

/** CREATURE_FLAG_EXTRA_NO_CRUSHING_BLOWS, _NO_CRIT (CreatureData.h l.51, 63). */
const NO_CRUSHING_BLOWS = 0x20, NO_CRIT = 0x00020000;
/** SPELL_AURA_IGNORE_HIT_DIRECTION 288 (SpellAuraDefines.h l.351): Unit::HasIgnoreHitDirectionAura (Unit.h l.1831). */
const IGNORE_HIT_DIRECTION = 288;
/**
 * The victim's numbers the creature table reads (realDodge, realParry, missFromDefense, block, defense, resilience, blockValue): a player's
 * sheet with the rating auras it holds in the fight (avoidance.ts avoidanceSheet, which refuses the other held auras that would change
 * them); a pet's creature numbers (petVictimSheet, S8a2 Task 5).
 */
function victimSheet(world: World, victim: Unit): Sheet {
  return victim.kind === "pet" ? petVictimSheet(world, victim) : victim.kind === "totem" ? totemVictimSheet(world, victim) : avoidanceSheet(victim);
}
/**
 * Whether a creature's attack meets the victim's front (HasInArc(π)), or the victim ignores the hit direction (Unit::HasIgnoreHitDirectionAura:
 * Deterrence's 67801): the dodge of a player, the parry, the block and the ranged deflect of both hit rolls (U l.3048, l.3083, l.3311, l.3409,
 * l.3423–3437).
 */
const facesAttack = (victim: Unit, attacker: Unit): boolean => hasInArc(victim, attacker, Math.PI) || auraEffectsOfType(victim, IGNORE_HIT_DIRECTION).length > 0;


/**
 * A pet victim's numbers (S8a2 Task 5): a pet is a Creature (Guardian → Minion → TempSummon), so a creature's getters read it:
 * GetUnitDodgeChance 5 + MOD_DODGE_PERCENT (U l.3546–3561, dodgeOf), GetUnitParryChance a beast's 0 + MOD_PARRY_PERCENT, no weapon needed
 * (l.3563–3589, parryOf; the wolf's creature type 1), GetUnitBlockChance 5 + MOD_BLOCK_PERCENT (l.3606–3627, blockOf); GetUnitMissChance
 * without GetMissPercentageFromDefence (a player's, l.3591–3604); GetDefenseSkillValue its level × 5 (l.3532–3544); resilience its player
 * owner's GetMeleeCritChanceReduction (ApplyResilience U l.14888–14912: a creature victim's owner player); Creature::GetShieldBlockValue
 * level / 2 + uint32(strength / 20) (Creature.h l.157–160, its sheet's strength).
 */
/**
 * A totem victim's numbers (21 Dec 2026), a creature's getters as for a pet: GetUnitDodgeChance 0 for a totem (U l.3553–3554), GetUnitParryChance
 * its type's 0 (CREATURE_TYPE_TOTEM 11, not humanoid) + MOD_PARRY_PERCENT (l.3580–3588), GetUnitBlockChance 0 for a totem (l.3624–3625);
 * GetUnitMissChance without GetMissPercentageFromDefence; GetDefenseSkillValue its level × 5 (the owner's level, Totem.cpp l.75); resilience
 * its player owner's (ApplyResilience U l.14897–14901). Only these fields are read of it (creatureTable, creatureMissChance); its armour is
 * creatureOf's (totemCreature).
 */
function totemVictimSheet(world: World, victim: Unit): Sheet {
  const owner = ownerOf(world, victim);
  if (owner?.kind !== "player") throw new Error(`${victim.name}: a totem victim without its player owner (its resilience, ApplyResilience U l.14897–14901)`);
  const parry = parryOf(world, victim);
  return { realDodge: 0, dodge: 0, realParry: parry, parry, block: 0, missFromDefense: 0, defense: victim.level * 5, resilience: avoidanceSheet(owner).resilience,
    blockValue: 0 } as unknown as Sheet;
}
function petVictimSheet(world: World, victim: Unit): Sheet {
  const sheet = victim.sheet;
  if (!sheet) throw new Error(`${victim.name}: a pet without a sheet`);
  const owner = ownerOf(world, victim);
  if (owner?.kind !== "player") throw new Error(`${victim.name}: a pet victim without its player owner (its resilience, ApplyResilience U l.14894–14902)`);
  const dodge = dodgeOf(world, victim), parry = parryOf(world, victim), block = blockOf(world, victim);
  return {
    ...sheet, realDodge: dodge, realParry: parry, dodge, parry, block, missFromDefense: 0, defense: victim.level * 5,
    resilience: avoidanceSheet(owner).resilience, blockValue: Math.trunc(victim.level / 2) + Math.trunc(f(f(sheet.stats[0]!) / 20)),
  };
}

/**
 * Unit::MeleeSpellMissChance (U l.14949–14996) of a creature at a player, in percent, a float: SPELL_ATTR7_NO_ATTACK_MISS 0
 * (l.14952–14955); GetUnitMissChance (5 + GetMissPercentageFromDefence, the sheet's missFromDefense, less the victim's
 * MOD_ATTACKER_MELEE_HIT_CHANCE, U l.3591–3604); the skill difference for a player victim, 0.04 a point the victim lacks, else
 * 0.02 (l.14966–14968); no RESIST_MISS_CHANCE mod (a creature has no spell mod owner, l.14975–14982); less the creature's
 * m_modMeleeHitChance (its MOD_HIT_CHANCE; a ranged attack's m_modRangedHitChance: no creature here holds either); 0 … 60. `victimAura`: the
 * victim's hit aura, MOD_ATTACKER_RANGED_HIT_CHANCE for a ranged attack. No dual-wield +19: a creature's off-hand weapon is not in its data
 * (boss.ts CreatureCombat), every creature here swings with one hand.
 */
function creatureMissChance(attacker: Unit, victim: Unit, sheet: Sheet, skillDiff: number, spell?: SpellInfo, victimAura: number = AURA.MOD_ATTACKER_MELEE_HIT_CHANCE): number {
  if (spell && hasAttr(spell, ATTR.NO_ATTACK_MISS)) return 0;
  let miss = f(f(5 + f(sheet.missFromDefense)) - auraSum(victim, victimAura));
  const diff = -skillDiff;
  // A player victim's rule, else a creature's (a pet, S8a2 Task 5): 0.1 a point, past 10 points 1 + 0.4 each (l.14966–14970).
  if (victim.kind === "player") miss = f(miss + (diff > 0 ? f(diff * f(0.04)) : f(diff * f(0.02))));
  else miss = f(miss + (diff > 10 ? f(1 + f((diff - 10) * f(0.4))) : f(diff * f(0.1))));
  miss = f(miss - meleeHitOf(attacker));
  return miss < 0 ? 0 : miss > 60 ? 60 : miss;
}

/**
 * Unit::RollMeleeOutcomeAgainst's table (U l.2990–3189) for a creature's white swing at a player, with the player's chances
 * in float, each as int32(chance × 100) (the wrapper, l.2996–3009). Built for S2b's reference comparison; the fights' creature
 * swings roll on it since S2c1 Task 6 (calculateCreatureSwing), where combat.ts rollMelee's [I] model rolled them before (its
 * doubles, no facing, no casting or controlled victim, none of the creature's own auras, no exact crit or crushing band).
 * - **Skills:** the creature's weapon skill GetUnitMeleeSkill(victim) (Unit.h l.1205) and maximum skill (Unit.h l.1219) are
 *   its level for the target × 5; the player's maximum its level × 5; its defence GetDefenseSkillValue (U l.3532–3544: skill
 *   and rating, the sheet's `defense`). skillBonus = 4 × (weapon skill − the player's maximum) (l.3029).
 * - **Miss:** MeleeSpellMissChance (U l.14949–14996): GetUnitMissChance (5 + GetMissPercentageFromDefence, the sheet's
 *   missFromDefense, less MOD_ATTACKER_MELEE_HIT_CHANCE, U l.3591–3604); for a player victim the skill difference counts 0.04
 *   a point the victim lacks, else 0.02 (l.14966–14968); less the creature's m_modMeleeHitChance (its MOD_HIT_CHANCE); 0 … 60.
 *   A creature's off-hand weapon (HasOffhandWeaponForAttack, the +19, l.14958–14961) is not in its data (boss.ts
 *   CreatureCombat): every creature here swings with one hand.
 * - **Dodge:** m_realDodge (U l.3548–3549, the sheet's realDodge); none from behind (l.3047–3049); less MOD_EXPERTISE × 25, +
 *   MOD_COMBAT_RESULT_CHANCE (dodge) × 100, × MOD_ENEMY_DODGE (the creature's, l.3055–3062).
 * - **Parry:** m_realParry with a weapon in either hand (CanParry, U l.3563–3576; the sheet's realParry is 0 without the
 *   skill); **block:** PLAYER_BLOCK_PERCENTAGE with a shield (U l.3606–3615, the sheet's block). Neither from behind
 *   (l.3081–3084); parry less the expertise (l.3088–3091).
 * - **A casting or controlled victim** (IsNonMeleeSpellCast, UNIT_STATE_CONTROLLED: mods.ts isControlled) neither dodges,
 *   parries nor blocks (l.3065, 3096, 3112).
 * - **Glancing:** none (only a player or pet glances, l.3130–3133).
 * - **Crushing:** the creature's level for the target 4 or more above the player's, not NO_CRUSHING_BLOWS: (its maximum skill
 *   − min(defence, the player's maximum)) × 200 − 1 500 when that gap is 15 or more (l.3153–3175).
 * - **Crit:** GetUnitCriticalChance (U l.3629–3691): 5 + MOD_WEAPON_CRIT_PERCENT + MOD_CRIT_PCT of the creature, + the
 *   victim's MOD_ATTACKER_MELEE_CRIT_CHANCE and MOD_CRIT_CHANCE_FOR_CASTER from it, − the victim's resilience (ApplyResilience
 *   U l.14909–14912, GetMeleeCritChanceReduction), + GetCritChanceFromSkillDiff (U l.3693–3698), + the victim's
 *   MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE; at least 0. NO_CRIT turns a crit into a normal hit (l.3182–3185): a band of 0.
 * - **A pet victim** (S8a2 Task 5): a creature's numbers (petVictimSheet); it dodges from behind (only a player cannot, l.3049–3054); the
 *   creature-victim miss rule (MeleeSpellMissChance l.14966–14970: 0.1 a point, past 10 points 1 + 0.4 each); its owner's resilience.
 * Errors: a player attacker, a victim that is not a player or a pet with a sheet, an off-hand swing, a held aura the sheet's numbers
 * do not hold (avoidance.ts avoidanceSheet).
 */
export function creatureTable(world: World, attacker: Unit, victim: Unit, hand: Hand): MeleeTable {
  if (attacker.kind === "player") throw new Error(`${attacker.name}: creatureTable is a creature's swing at a player`);
  if (!((victim.kind === "player" || victim.kind === "pet") && victim.sheet) && victim.kind !== "totem") throw new Error(`${victim.name}: a creature's swing at a unit that is not a player, a pet with a sheet or a totem is not built`);
  if (hand !== 0) throw new Error(`${attacker.name}: a creature's off-hand swing is not built`);
  const sheet = victimSheet(world, victim);
  const creature = creatureOf(world, attacker);
  const skill = weaponSkillOf(world, attacker, hand, victim);
  const attackerMax = levelForTarget(world, attacker, victim) * 5;
  const victimMax = levelForTarget(world, victim, attacker) * 5;
  const defense = defenseSkillOf(world, victim, attacker);
  // MeleeSpellMissChance with skillDiff = weapon skill − the victim's maximum (l.2996).
  const miss = creatureMissChance(attacker, victim, sheet, skill - victimMax);
  // GetUnitCriticalChance of a creature.
  let crit = f(f(5 + auraSum(attacker, AURA.MOD_WEAPON_CRIT_PERCENT)) + auraSum(attacker, AURA.MOD_CRIT_PCT));
  crit = f(crit + auraSum(victim, AURA.MOD_ATTACKER_MELEE_CRIT_CHANCE));
  crit = f(crit + auraSum(victim, AURA.MOD_CRIT_CHANCE_FOR_CASTER, (e) => e.source === attacker.id));
  crit = f(crit - f(sheet.resilience));
  crit = f(crit + critFromSkillDiff(world, attacker, victim));
  crit = f(crit + auraSum(victim, AURA.MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE));
  if (crit < 0) crit = 0;
  let dodge = Math.trunc(f(f(sheet.realDodge) * 100));
  // A creature victim parries without a weapon (GetUnitParryChance l.3580–3588); a player needs one (CanParry, l.3568–3578).
  let parry = victim.kind === "totem" || sheet.mainHand || sheet.offHand ? Math.trunc(f(f(sheet.realParry) * 100)) : 0;
  let block = Math.trunc(f(f(sheet.block) * 100));
  const expertise = expertiseOf(attacker, hand);
  const cannot = isCasting(victim) || isControlled(victim);
  // Only a player cannot dodge from behind (l.3049–3054): a pet dodges a swing from behind as any creature (S8a2 Task 5).
  const front = facesAttack(victim, attacker);
  if (!front && victim.kind === "player") dodge = 0;
  else {
    dodge -= expertise;
    dodge += auraSum(attacker, AURA.MOD_COMBAT_RESULT_CHANCE, (e) => e.misc === VICTIMSTATE_DODGE) * 100;
    dodge = Math.trunc(f(dodge * auraProductF(attacker, AURA.MOD_ENEMY_DODGE)));
    if (cannot) dodge = 0;
  }
  if (!front) { parry = 0; block = 0; }
  else {
    parry -= expertise;
    if (cannot) { parry = 0; block = 0; }
  }
  let crushing: number | null = null;
  if (levelForTarget(world, attacker, victim) >= levelForTarget(world, victim, attacker) + 4 && !(creature.flagsExtra & NO_CRUSHING_BLOWS)) {
    const gap = attackerMax - Math.min(defense, victimMax);
    if (gap >= 15) crushing = gap * 200 - 1500;
  }
  return {
    miss: Math.trunc(f(miss * 100)), dodge, parry, block, glancing: null, crushing,
    crit: creature.flagsExtra & NO_CRIT ? 0 : Math.trunc(f(crit * 100)), skillBonus: 4 * (skill - victimMax),
  };
}

/** Auto Attack 6603 (Spell.dbc): the spell id the stream gives a white swing, as the client's combat log names melee. */
export const AUTO_ATTACK = 6603;

/** The attack type's weapon (GetWeaponForAttack, PlayerStorage.cpp l.492–520): the main hand, the off hand, the ranged slot's (S8a1 Task 3); unarmed swings and a ranged attack without a ranged weapon (CanUseAttackType) are not built (errors). */
export function weaponOfHand(unit: Unit, hand: AttackType): Weapon {
  if (hand === 2) {
    const r = unit.sheet?.ranged;
    if (!r) throw new Error(`${unit.name}: a ranged attack without a ranged weapon (CanUseAttackType) is not built`);
    return r;
  }
  const w = hand ? unit.sheet?.offHand : unit.sheet?.mainHand;
  if (!w) throw new Error(`${unit.name}: a swing without a weapon in hand ${hand} (unarmed) is not built`);
  return w;
}

/** The sheet's attack power fields of the attack type (GetTotalAttackPowerValue U l.11969–11994: RANGED_ATTACK reads the ranged ones). */
export const attackPowerOf = (sheet: Sheet, hand: AttackType): Pick<Sheet, "attackPowerFields"> =>
  hand === 2 ? { attackPowerFields: sheet.rangedAttackPowerFields } : sheet;

/** Unit::GetAPMultiplier (U l.13305–13328): GetAttackTime / 1000; normalized by the weapon: 3.3 two-handed, 2.8 ranged, 1.7 a dagger, else 2.4. */
export function apMultiplier(w: Weapon, normalized: boolean): number {
  if (!normalized) return f(w.attackTime / 1000);
  // In a feral form no weapon is usable (GetWeaponForAttack(attType, true), PS l.521): the fist's 2.4 (U l.13311–13312).
  if (w.formLevel !== undefined) return f(2.4);
  if (w.inventoryType === 17) return f(3.3);
  if (w.inventoryType === 15 || w.inventoryType === 25 || w.inventoryType === 26) return f(2.8);
  return w.subclass === 15 ? f(1.7) : f(2.4);
}

/** The aura types that change a unit's armour (SAD l.85, 164, 205, 206); held on a target they are the boss-debuff stage's (Sunder Armor, Faerie Fire). */
const ARMOR_AURAS: ReadonlySet<number> = new Set([AURA.MOD_RESISTANCE, AURA.MOD_RESISTANCE_PCT, AURA.MOD_BASE_RESISTANCE_PCT, AURA.MOD_RESISTANCE_EXCLUSIVE]);

/**
 * The victim's armour (UNIT_FIELD_RESISTANCES): a player's from its sheet (its passive auras in it, and the held armour auras
 * character/held.ts folded into its input; any other armour aura held on it in the fight is not built, an error), a creature's with its
 * armour auras (creatureArmor, S5a4).
 */
function armorOf(world: World, victim: Unit): number {
  // A pet's armour is its sheet's (Guardian::UpdateArmor SS l.1228–1256): its passives and the held armour auras it folds (petSheet.ts).
  if (victim.kind === "pet") {
    if (!victim.sheet) throw new Error(`${victim.name}: a pet's armour without a sheet is not built`);
    return victim.sheet.armor;
  }
  if (victim.kind === "player") {
    if (!victim.sheet) throw new Error(`${victim.name}: a player's armour without a sheet is not built`);
    const { sheet, ...held } = victim;
    // What character/held.ts folded into the sheet's input is in sheet.armor already (Inner Fire's MOD_RESISTANCE, S7a2 Task 10;
    // Unbreakable Armor's MOD_RESISTANCE_PCT, S12a2 Task 1): UpdateArmor (SS l.269–291) recomputes UNIT_FIELD_RESISTANCES from those
    // very mods. Any other held armour aura is not built.
    const folded = new Set((sheet.input.held ?? []).map((h) => h.spell));
    const e = auraEffectsOf(held).find((x) => ARMOR_AURAS.has(x.aura) && (x.misc & 1) !== 0 && !folded.has(x.spell));
    if (e) throw new Error(`${victim.name} holds armour aura ${e.spell} (type ${e.aura}) in the fight: the sheet holds passives only, not built`);
    return sheet.armor;
  }
  return creatureArmor(world, victim);
}

/**
 * A creature's armour (S5a4): Creature::UpdateArmor (SS l.1064–1068), int32 of GetTotalAuraModValue(UNIT_MOD_ARMOR) (U l.11868–11884) in
 * float: 0 when TOTAL_PCT ≤ 0 (l.11876); else the template's armour (BASE_VALUE) × BASE_PCT, + TOTAL_VALUE, × TOTAL_PCT, for the physical
 * school (misc bit 0):
 * - BASE_PCT: MOD_BASE_RESISTANCE_PCT through GetTotalAuraMultiplierByMiscMask (HandleAuraModBaseResistancePCT SAE l.4145–4164, its
 *   recomputation at a removal; an apply multiplies AddPct by AddPct, the same product without a rule-3 group);
 * - TOTAL_VALUE: each MOD_RESISTANCE effect's amount added (HandleAuraModResistance SAE l.4127–4143: HandleStatFlatModifier, no group);
 * - TOTAL_PCT: MOD_RESISTANCE_PCT through GetTotalAuraMultiplierByMiscMask (HandleModResistancePercent SAE l.4166–4185), rule 3 included
 *   (U l.6026–6051, mods.ts auraProductF): Expose Armor (1015), Faerie Fire's armour (1019 with Sting, Curse of Weakness, Spore Cloud).
 * MOD_RESISTANCE_EXCLUSIVE 143 on a creature's armour is not built (an error).
 */
export function creatureArmor(world: World, victim: Unit): number {
  creatureVictim(victim);
  const phys = (e: { misc: number }) => (e.misc & 1) !== 0;
  const effects = auraEffectsOf(victim);
  const exclusive = effects.find((x) => x.aura === AURA.MOD_RESISTANCE_EXCLUSIVE && phys(x));
  if (exclusive) throw new Error(`${victim.name} holds armour aura ${exclusive.spell} (MOD_RESISTANCE_EXCLUSIVE): a creature's exclusive armour is not built`);
  const totalPct = auraProductF(victim, AURA.MOD_RESISTANCE_PCT, phys);
  if (totalPct <= 0) return 0;
  let value = f(f(creatureOf(world, victim).armor) * auraProductF(victim, AURA.MOD_BASE_RESISTANCE_PCT, phys));
  for (const e of effects) if (e.aura === AURA.MOD_RESISTANCE && phys(e)) value = f(value + e.amount);
  return Math.trunc(f(value * totalPct));
}

/**
 * Unit::CalcArmorReducedDamage (U l.2233–2304), in float:
 * - the victim's armour, + the attacker's MOD_TARGET_RESISTANCE for physical, the IGNORE_ARMOR spell mod (with a spell);
 * - a player's armour penetration: CalculatePct(max penetration, MOD_ARMOR_PENETRATION_PCT + the rating's percent),
 *   the max penetration min((armour + 400 + 85 L + 382.5 (L − 59)) / 3, armour) for the victim's level L ≥ 60;
 * - the reduction 0.1 × armour / (8.5 × L′ + 40) over 1 + itself, at most 75 %, with L′ = L + 4.5 (L − 59) for the
 *   attacker's level L above 59;
 * - ceil of damage × (1 − reduction).
 * Not built (errors): MOD_ABILITY_IGNORE_TARGET_RESIST on the spell, item-dependent armour penetration.
 */
export function armorReduced(world: World, attacker: Unit, victim: Unit, damage: number, spell?: SpellInfo, ctx?: CastContext): number {
  let armor = f(armorOf(world, victim));
  armor = f(armor + auraSum(attacker, AURA.MOD_TARGET_RESISTANCE, (e) => (e.misc & 1) !== 0));
  if (spell) {
    armor = applyModF(attacker, spell, OP.IGNORE_ARMOR, armor, ctx);
    if (auraEffectsOfType(attacker, AURA.MOD_ABILITY_IGNORE_TARGET_RESIST).some((e) => (e.misc & 1) !== 0 && isAffected(spell, e.family, e.classMask)))
      throw new Error(`spell ${spell.id}: MOD_ABILITY_IGNORE_TARGET_RESIST on armour (U l.2245–2249) is not built`);
  }
  if (attacker.kind === "player") {
    const pen = auraEffectsOfType(attacker, AURA.MOD_ARMOR_PENETRATION_PCT);
    if (pen.some((e) => e.itemClass !== -1)) throw new Error(`${attacker.name}: item-dependent armour penetration (U l.2265–2269) is not built`);
    // The filter of l.2255–2264 (AuraEffect::IsAffectedOnSpell SAE l.1093–1103 is mods.ts isAffected).
    const bonusPct = pen.filter((e) => !spell || isAffected(spell, e.family, e.classMask) || (e.misc & spell.school) !== 0 || (!e.misc && !(e.classMask[0] | e.classMask[1] | e.classMask[2])))
      .reduce((a, e) => a + e.amount, 0);
    const level = victim.level;
    let maxPen = level < 60 ? f(400 + 85 * level) : f(400 + 85 * level + f(f(4.5 * 85) * (level - 59)));
    maxPen = Math.min(f(f(armor + maxPen) / 3), armor);
    const armorPen = f(f(maxPen * f(bonusPct + attacker.sheet!.armorPenetration)) / 100);
    armor = f(armor - Math.min(armorPen, maxPen));
  }
  if (armor < 0) armor = 0;
  let level = f(attacker.level);
  if (level > 59) level = f(level + f(4.5 * f(level - 59)));
  let tmp = f(f(f(0.1) * armor) / f(f(f(8.5) * level) + 40));
  tmp = f(tmp / f(1 + tmp));
  if (tmp < 0) tmp = 0;
  if (tmp > 0.75) tmp = f(0.75);
  return Math.ceil(Math.max(f(damage * f(1 - tmp)), 0));
}

/**
 * The OVERRIDE_CLASS_SCRIPTS cases of MeleeDamageBonusDone (U l.10068–10119) not built: none since Rage of Rivendare (18 Dec 2026).
 * Merciless Combat and Tundra Stalker's 7277 are built (S12a1 Task 3, damage.ts classScript7277); Marked for Death's 7598–7602 (S8a1 Task 3,
 * markedForDeath); Dirty Deeds' 6427 and 6428 (the Subtlety Rogue, 17 Dec 2026, damage.ts dirtyDeeds).
 */
const DONE_SCRIPTS_NOT_BUILT: ReadonlySet<number> = new Set([]);
/**
 * Steady Shot's additions in EffectSchoolDMG (SE l.593–632, family 9, flag [1] 0x1; S8a1 Task 4): + effect 1's CalcValue() (no caster: no
 * spell mods) when the target holds a MOD_DECREASE_SPEED aura of icon 15 and dispel 0 (dazed); for a player caster + irand(int32 of the ranged
 * weapon's minimum, int32 of its maximum), both damage indices summed (GetWeaponDamageRange: the item's own numbers; int32(min) when max is 0
 * and min above it); + int32(GetAmmoDPS × GetAttackTime(RANGED_ATTACK) × 0.001f).
 */
export function steadyShotBonus(caster: Unit, target: Unit, spell: SpellInfo, rng: Rng): number {
  let bonus = 0;
  const dazed = auraEffectsOf(target).some((x) => {
    if (x.aura !== AURA_MOD_DECREASE_SPEED) return false;
    const r = recordOf(x.spell);
    if (!r) throw new Error(`${target.name}: aura ${x.spell} (MOD_DECREASE_SPEED) has no record: its icon and dispel (SE l.599–603) are unknown`);
    return r.icon === 15 && (r.dispel ?? 0) === 0;
  });
  if (dazed) bonus += calcValue(null, spell, 1, rng);
  if (caster.kind !== "player") return bonus;
  const w = weaponOfHand(caster, 2);
  const min = f(w.min + w.second[0]), max = f(w.max + w.second[1]);
  bonus += max === 0 && min > max ? Math.trunc(min) : range(rng, Math.trunc(min), Math.trunc(max));
  bonus += Math.trunc(f(f(f(w.ammoDps) * getAttackTime(caster, 2)) * f(0.001)));
  return bonus;
}
/** MECHANIC_BLEED (SharedDefines.h). */
const MECHANIC_BLEED = 15;
/**
 * Unit::HasAuraState(AURA_STATE_BLEEDING): an aura held whose SpellInfo::GetAuraState is bleeding (SI l.2037–2039): a mechanic of bleed among
 * the spell's and its effects' (GetAllEffectsMechanicMask), the earlier states of GetAuraState not its (SI l.2000–2036: a seal, Immolate and
 * Shadowflame, Faerie Fire, a sting, Victory Rush, Regrowth and Rejuvenation, Deadly Poison, an enrage: an error for a bleeding one).
 */
export function isBleeding(unit: Unit): boolean {
  return unit.auras.some((a) => {
    const r = recordOf(a.spell);
    if (!r || !allEffectsMechanics(r).has(MECHANIC_BLEED)) return false;
    const earlier = (r.family === 5 && ((r.familyFlags[0] & 4) || (r.familyFlags[2] & 2))) || (r.family === 7 && (r.familyFlags[0] & 0x450))
      || (r.family === 4 && (r.familyFlags[1] & 0x00040000)) || (r.family === 8 && (r.familyFlags[0] & 0x10000)) || r.dispel === 9;
    if (earlier) throw new Error(`aura ${a.spell}: a bleed with an earlier aura state of GetAuraState (SI l.2000–2036) is not built`);
    return true;
  });
}
/** DISPEL_POISON 4 (SharedDefines.h DispelType); SPELL_AURA_ABILITY_IGNORE_AURASTATE 262 (SpellAuraDefines.h). */
const DISPEL_POISON = 4, ABILITY_IGNORE_AURASTATE = 262;
/**
 * Mutilate's poison test in EffectWeaponDmg (SE l.3628–3651; the Assassination Rogue, 17 Dec 2026): the fast check, the target's
 * HasAuraState(AURA_STATE_DEADLY_POISON, spell, caster) (U l.7463–7487: a caster's ABILITY_IGNORE_AURASTATE affecting the spell answers yes;
 * the state is per caster, PER_CASTER_AURA_STATE_MASK, so the caster's own Deadly Poison, SI l.2029–2031), then the full scan: any applied
 * aura on the target, of any caster, whose spell's Dispel is DISPEL_POISON (its corrected record, as AzerothCore's SpellInfo). The caster's
 * own Deadly Poison is of DISPEL_POISON too, so the fast check changes the answer only through the ignore aura.
 */
export function mutilatePoisoned(caster: Unit, target: Unit, spell: SpellInfo): boolean {
  if (auraEffectsOf(caster).some((e) => e.aura === ABILITY_IGNORE_AURASTATE && isAffected(spell, e.family, e.classMask))) return true;
  return target.auras.some((a) => recordOf(a.spell)?.dispel === DISPEL_POISON);
}
/** SPELL_AURA_MOD_DECREASE_SPEED 33 (SpellAuraDefines.h). */
const AURA_MOD_DECREASE_SPEED = 33;

/** Marked for Death's class scripts (U l.10096–10106). */
const MARKED_FOR_DEATH: ReadonlySet<number> = new Set([7598, 7599, 7600, 7601, 7602]);
/**
 * Marked for Death's condition (U l.10101, l.8384): the victim holds GetAuraEffect(SPELL_AURA_MOD_STALKED 68, SPELLFAMILY_HUNTER, 0x400, 0, 0),
 * a Hunter's Mark of any caster (family flag [0] 0x400).
 */
export function markedForDeath(victim: Unit): boolean {
  return auraEffectsOf(victim).some((x) => {
    if (x.aura !== AURA.MOD_STALKED) return false;
    const r = recordOf(x.spell);
    return r !== undefined && r.family === 9 && (r.familyFlags[0] & 0x400) !== 0;
  });
}

const recordIcon = (spell: number): number | undefined => recordOf(spell)?.icon;

/**
 * Unit::MeleeDamageBonusDone (U l.9964–10152): + MOD_DAMAGE_DONE_CREATURE by the victim's type, + the AP bonus against the
 * victim (MELEE_ATTACK_POWER_ATTACKER_BONUS on it, MOD_MELEE_ATTACK_POWER_VERSUS) / 14 × GetAPMultiplier;
 * × MOD_DAMAGE_PERCENT_DONE for a non-physical school only (physical is in the weapon's TOTAL_PCT, l.10019–10037);
 * × MOD_DAMAGE_DONE_VERSUS; then the DAMAGE spell mod (with a spell); uint32 of at least 0.
 * IGNORE_CASTER_MODIFIERS drops the flat and the percent (l.10127–10133).
 * The class scripts count only for a spell: IsAffectedOnSpell(nullptr) is false (l.10061, SAE l.1093–1096), so a white
 * swing skips them.
 * Merciless Combat and Tundra Stalker (7277), Marked for Death (7598–7602, S8a1 Task 3) and Glacier Rot are built (S12a1 Task 3).
 * Not built (errors when met): MOD_DAMAGE_DONE_VERSUS_AURASTATE (aura states), the class scripts above, a held item-dependent percent
 * aura on a non-physical school (the sheet's passive ones count: their item fits).
 */
export function meleeDamageDone(world: World, attacker: Unit, victim: Unit, damage: number, hand: AttackType, spell: SpellInfo | null, school: number, ctx?: CastContext): number {
  if (!damage) return 0;
  const typeMask = creatureTypeMask(world, victim);
  const auras = auraEffectsOf(attacker);
  let flat = auraSum(attacker, AURA.MOD_DAMAGE_DONE_CREATURE, (e) => (e.misc & typeMask) !== 0);
  // RANGED_ATTACK (U l.9993–9999): the victim's RANGED_ATTACK_POWER_ATTACKER_BONUS 127 and the attacker's MOD_RANGED_ATTACK_POWER_VERSUS 131.
  const apBonus = hand === 2
    ? auraSum(victim, AURA_RANGED_ATTACK_POWER_ATTACKER_BONUS) + auraSum(attacker, AURA_MOD_RANGED_ATTACK_POWER_VERSUS, (e) => (e.misc & typeMask) !== 0)
    : auraSum(victim, AURA.MELEE_ATTACK_POWER_ATTACKER_BONUS) + auraSum(attacker, AURA.MOD_MELEE_ATTACK_POWER_VERSUS, (e) => (e.misc & typeMask) !== 0);
  if (apBonus) flat += Math.trunc(f(f(apBonus / 14) * apMultiplier(weaponOfHand(attacker, hand), !!spell?.effects.some((e) => e.effect === 121))));
  let mod = f(1);
  if (!(school & 1)) {
    const pct = auras.filter((e) => e.aura === AURA.MOD_DAMAGE_PERCENT_DONE && (e.misc & school) !== 0 && (!spell || validateAttribute6(spell, "direct", e, attacker)));
    // An item-dependent aura (U l.10030–10035) counts when its item fits, which the sheet's passive auras do (sheet.ts makes them active
    // only so: One-Handed Weapon Specialization 20198 on Seal of Vengeance's holy 42463, S6a Task 4); a held one is not built.
    if (pct.some((e) => e.itemClass !== -1 && !e.key.startsWith("p:"))) throw new Error(`${attacker.name}: a held item-dependent MOD_DAMAGE_PERCENT_DONE on a non-physical melee hit (U l.10024–10035) is not built`);
    mod = f(mod * pct.reduce((m, e) => f(m + f(f(m * e.amount) / 100)), f(1)));
  }
  mod = f(mod * auraProductF(attacker, AURA.MOD_DAMAGE_DONE_VERSUS, (e) => (e.misc & typeMask) !== 0 && (!spell || validateAttribute6(spell, "direct", e, attacker))));
  if (auras.some((e) => e.aura === AURA.MOD_DAMAGE_DONE_VERSUS_AURASTATE)) throw new Error(`${attacker.name}: MOD_DAMAGE_DONE_VERSUS_AURASTATE (U l.10045–10049) is not built`);
  if (spell) for (const e of auras) if (e.aura === AURA.OVERRIDE_CLASS_SCRIPTS && DONE_SCRIPTS_NOT_BUILT.has(e.misc) && isAffected(spell, e.family, e.classMask))
    throw new Error(`${attacker.name}: the class script ${e.misc} of MeleeDamageBonusDone (U l.10068–10119) is not built`);
  // OVERRIDE_CLASS_SCRIPTS 7277 (U l.10072–10088), in the attacker's list order (l.10059–10066: ValidateAttribute6SpellDamageMods, then
  // IsAffectedOnSpell, which is false for a white swing): Merciless Combat + its amount at !HealthAbovePct(35); else Tundra Stalker + its
  // amount while the victim holds Frost Fever 55095 of any caster (damage.ts classScript7277).
  // Marked for Death (7598–7602, U l.10096–10106): + its amount while the victim holds a Hunter's Mark (markedForDeath); in the same list order.
  // Dirty Deeds' 6427 and 6428 (U l.10107–10117; the Subtlety Rogue, 17 Dec 2026): damage.ts dirtyDeeds, in the same list order.
  // Rage of Rivendare 7293 (U l.10089–10094; 18 Dec 2026): damage.ts rageOfRivendare, in the same list order.
  if (spell) for (const e of auras) if (e.aura === AURA.OVERRIDE_CLASS_SCRIPTS && (e.misc === 7277 || e.misc === RAGE_OF_RIVENDARE || MARKED_FOR_DEATH.has(e.misc) || DIRTY_DEEDS_MELEE.has(e.misc)) && validateAttribute6(spell, "direct", e, attacker) && isAffected(spell, e.family, e.classMask)) {
    if (e.misc === 7277) mod = addPct(mod, classScript7277(victim, e, null));
    else if (e.misc === RAGE_OF_RIVENDARE) mod = addPct(mod, rageOfRivendare(victim, e));
    else if (DIRTY_DEEDS_MELEE.has(e.misc)) mod = addPct(mod, dirtyDeeds(attacker, victim, e, spell));
    else if (markedForDeath(victim)) mod = addPct(mod, e.amount);
  }
  // Glacier Rot (U l.10122–10133): SPELLFAMILY_DEATHKNIGHT, w0 0x2 or w1 0x6, GetDummyAuraEffect(SPELLFAMILY_DEATHKNIGHT, icon 196, 0),
  // AddPct of its amount when the victim holds a disease of this caster (GetDiseasesByCaster(owner) > 0).
  if (spell && spell.family === 15 && ((spell.familyFlags[0] & 0x2) || (spell.familyFlags[1] & 0x6))) {
    const rot = dkDummyAmount(attacker, 196);
    if (rot !== undefined && diseasesByCaster(victim, attacker) > 0) mod = addPct(mod, rot);
  }
  if (spell && hasAttr(spell, ATTR.IGNORE_CASTER_MODIFIERS)) { flat = 0; mod = f(1); }
  let tmp = f(f(damage + flat) * mod);
  if (spell) tmp = applyModF(attacker, spell, OP.DAMAGE, tmp, ctx);
  return Math.max(0, Math.trunc(tmp));
}

/**
 * Sanctified Wrath's bypass (U l.10228–10236 melee, l.8796–8805 spells): a taken multiplier below 1 with the attacker's
 * MOD_IGNORE_TARGET_RESIST_MODIFIERS: 1 − (1 − mod), AddPct by −amount for each of them of the school (float).
 */
export function ignoreTargetResistModifiers(attacker: Unit, mod: number, school: number): number {
  if (mod >= 1) return mod;
  const ignore = auraEffectsOfType(attacker, AURA.MOD_IGNORE_TARGET_RESIST_MODIFIERS);
  if (!ignore.length) return mod;
  let reduction = f(1 - mod);
  for (const e of ignore) if (e.misc & school) reduction = addPct(reduction, -e.amount);
  return f(1 - reduction);
}

/** Cheat Death's icon (processDummyAuras U l.8812–8845), the one victim dummy aura MeleeDamageBonusTaken reads. */
const ICON_CHEAT_DEATH = 2109;

/**
 * Unit::MeleeDamageBonusTaken (U l.10154–10241): + MOD_DAMAGE_TAKEN by school and MOD_MELEE_DAMAGE_TAKEN;
 * × MOD_DAMAGE_PERCENT_TAKEN by school, MOD_DAMAGE_FROM_CASTER from this attacker on the spell (with a spell),
 * MOD_MELEE_DAMAGE_TAKEN_PCT; uint32 of at least 0.
 * Not built (errors): mechanic damage taken (the spells' mechanic masks are not exported), Cheat Death on the victim
 * (processDummyAuras), a modelled defensive (combat.ts takenModifier counts
 * those, Task 1).
 * Not built, as no S2a1 spell has it: SPELL_ATTR0_CU_NO_POSITIVE_TAKEN_BONUS (spell_custom_attr is not exported; no DK
 * spell has a row).
 */
export function meleeDamageTaken(_world: World, attacker: Unit, victim: Unit, damage: number, hand: AttackType, spell: SpellInfo | null, school: number): number {
  if (!damage) return 0;
  const modelled = victim.auras.find((a) => a.since === undefined && MODEL_DEFENSIVES[defensiveOfAura(a.spell)?.spell ?? -1]?.taken);
  if (modelled) throw new Error(`${victim.name} holds the modelled defensive ${modelled.spell} (defensiveModels.ts), which only combat.ts dealDamage counts`);
  const victimAuras = auraEffectsOf(victim);
  if (victimAuras.some((e) => e.aura === AURA.DUMMY && recordIcon(e.spell) === ICON_CHEAT_DEATH)) throw new Error(`${victim.name}: Cheat Death (processDummyAuras U l.8812–8845) is not built`);
  // RANGED_ATTACK reads MOD_RANGED_DAMAGE_TAKEN 113 and _PCT 114 in place of the melee ones (U l.10163–10166, l.10211–10218).
  const ranged = hand === 2;
  const flat = auraSum(victim, AURA.MOD_DAMAGE_TAKEN, (e) => (e.misc & school) !== 0) + auraSum(victim, ranged ? AURA_MOD_RANGED_DAMAGE_TAKEN : AURA.MOD_MELEE_DAMAGE_TAKEN);
  let mod = auraProductF(victim, AURA.MOD_DAMAGE_PERCENT_TAKEN, (e) => (e.misc & school) !== 0);
  if (spell) {
    mod = f(mod * auraProductF(victim, AURA.MOD_DAMAGE_FROM_CASTER, (e) => e.source === attacker.id && isAffected(spell, e.family, e.classMask)));
    // Mechanic damage taken (U l.10184–10198): the spell's mechanics (GetAllEffectsMechanicMask), and bleed 15 for the druid's Shred and Maul
    // (flags [0] 0x00008800, "Effects which increase Bleed damage also increase Shred damage"): × every MOD_MECHANIC_DAMAGE_TAKEN_PERCENT of one.
    const mechanics = allEffectsMechanics(spell);
    if (spell.family === 7 && (spell.familyFlags[0] & 0x00008800) !== 0) mechanics.add(MECHANIC_BLEED);
    if (mechanics.size) mod = f(mod * auraProductF(victim, AURA.MOD_MECHANIC_DAMAGE_TAKEN_PERCENT, (e) => mechanics.has(e.misc)));
  }
  mod = f(mod * auraProductF(victim, ranged ? AURA_MOD_RANGED_DAMAGE_TAKEN_PCT : AURA.MOD_MELEE_DAMAGE_TAKEN_PCT));
  mod = ignoreTargetResistModifiers(attacker, mod, school);
  return Math.max(0, Math.trunc(f(f(damage + flat) * mod)));
}

/**
 * What a white swing came to: its outcome, the damage dealt (after armour and the outcome; from swing, after the absorbs),
 * the points a block took off, whether the block took it all (VICTIMSTATE_BLOCKS, U l.1893–1897), and from swing the
 * points an absorb took.
 */
/**
 * `immune`: the victim's school immunity covered the swing (CalculateMeleeDamage U l.1728–1747: VICTIMSTATE_IS_IMMUNE, no draw, no damage;
 * hitOutCome stays MELEE_HIT_EVADE, l.1705), with outcome "miss" for the callers that read only the outcome.
 */
/**
 * `clean`: CalculateMeleeDamage's cleanDamage: rage reads it at a dodge, parry or full block (what the swing would have dealt;
 * spells/rage.ts), DamageInfo::GetUnmitigatedDamage at a hit (U l.290–293: Blade Flurry's second hit, 17 Dec 2026).
 */
export interface SwingResult { outcome: MeleeOutcome; damage: number; blocked: number; fullBlock: boolean; absorbed?: number; immune?: true; clean?: number }
/** An immune swing (SwingResult.immune). */
const IMMUNE_SWING: SwingResult = Object.freeze({ outcome: "miss", damage: 0, blocked: 0, fullBlock: false, immune: true }) as SwingResult;

/**
 * Unit::CalculateMeleeDamage (U l.1684–2022) of a player's white swing at a creature, from `rng`:
 * - the damage (l.1752–1781): CalculateDamage (U l.3192–3248) of damage index 0, urand of the whole hand's range
 *   (weaponDamageRange with TOTAL_PCT), then MeleeDamageBonusDone, MeleeDamageBonusTaken and armour;
 * - the roll (l.1783) on the player's table;
 * - the outcome (l.1790–1955):
 *   - a miss, dodge or parry deals nothing;
 *   - a crit doubles, then AddPct of the victim's MOD_ATTACKER_MELEE_CRIT_DAMAGE, (the product of the attacker's
 *     MOD_CRIT_DAMAGE_BONUS for the school − 1) × 100 and MOD_CRIT_PERCENT_VERSUS;
 *   - a block takes the shield's value, twice on a block crit (isBlockCritical U l.3331–3336: roll_chance_i, which draws
 *     irand(0, 99) even at a chance of 0), at most the damage; a value above the damage is a full block (l.1872–1897:
 *     the empty second damage counts as blocked once the first left some of the value);
 *   - glancing takes irand(20, 30) % off against a +3 (10 × the level difference, at least 1, at most 3);
 *   - crushing adds half (never a player's).
 * The weapon's second damage (dmg_min2) and a non-physical weapon are not built (errors), nor an aura held in the fight
 * that changes the weapon's numbers (checkHeldMeleeStats).
 */
export function calculateSwing(world: World, attacker: Unit, victim: Unit, hand: Hand, rng: Rng): SwingResult {
  checkHeldMeleeStats(attacker);
  const sheet = attacker.sheet!;
  const w = weaponOfHand(attacker, hand);
  if (w.second[0] || w.second[1]) throw new Error(`${attacker.name}: a weapon's second damage (dmg_min2/max2, item ${w.entry}) is not built`);
  // A non-physical white swing (17 Dec 2026): a pet unit's only (the Shadowfiend's shadow melee, SetMeleeDamageSchool PET l.1124–1127); its
  // damage is CalculateDamage(attType, false, addPctMods false) through Creature::CalculateMinMaxDamage (U l.1763–1769, SS l.1117–1181:
  // the sheet's `minDamage`/`maxDamage` of a non-physical weapon, character/petSheet.ts petWeapon), no armour (IsDamageReducedByArmor,
  // l.1783–1786), and the partial resist of CalcAbsorbResist (swing).
  if (w.school !== 1 && attacker.kind !== "pet") throw new Error(`${attacker.name}: a weapon of school mask ${w.school} (item ${w.entry}) is not built`);
  // The school immune check (l.1728–1747), before any draw: the weapon's one damage part (no second, above) immune makes the swing
  // immune. A player victim's school immunity (immunity.ts; charmed runners Task 11); a creature's template holds none.
  if (isImmuneToSchoolMask(world, victim, w.school)) return IMMUNE_SWING;
  // A pet's UNIT_FIELD_MINDAMAGE/MAXDAMAGE (CalculateDamage U l.3224–3227) are its sheet's, the happiness factor in them (SS l.1376–1398).
  const [min, max] = attacker.kind === "pet" ? [w.minDamage, w.maxDamage] : weaponDamageRange(sheet, w, apMultiplier(w, false), true);
  let damage = range(rng, Math.trunc(min), Math.trunc(max));
  damage = meleeDamageDone(world, attacker, victim, damage, hand, null, w.school);
  damage = meleeDamageTaken(world, attacker, victim, damage, hand, null, w.school);
  // cleanDamage (U l.1784–1786): the armour's part, then a dodge or parry the whole (l.1861–1879), a full block its blocked part on top.
  const beforeArmor = damage;
  if (w.school & 1) damage = armorReduced(world, attacker, victim, damage);
  let clean = beforeArmor - damage;
  const outcome = meleeOutcome(range(rng, 0, 10000), playerTable(world, attacker, victim, hand));
  let blocked = 0, fullBlock = false;
  switch (outcome) {
    // A miss clears it (l.1814–1822), a dodge or parry holds the whole (l.1861–1879).
    case "miss": case "dodge": case "parry": clean = outcome === "miss" ? 0 : damage; damage = 0; break;
    case "crit": {
      damage *= 2;
      const mod = f(f(auraSum(victim, AURA.MOD_ATTACKER_MELEE_CRIT_DAMAGE) + f(f(auraProductF(attacker, AURA.MOD_CRIT_DAMAGE_BONUS, (e) => (e.misc & w.school) !== 0) - 1) * 100))
        + auraSum(attacker, AURA.MOD_CRIT_PERCENT_VERSUS, (e) => (e.misc & creatureTypeMask(world, victim)) !== 0));
      if (mod !== 0) damage += Math.trunc(f(f(damage * mod) / 100));
      break;
    }
    case "block": {
      // A player victim's GetShieldBlockValue (P l.5275–5282: the sheet's blockValue; charmed runners Task 6), a creature's level / 2.
      blocked = victim.kind === "player" ? playerVictim(victim).blockValue : shieldBlockValue(victim);
      if (auraSum(victim, AURA.MOD_BLOCK_CRIT_CHANCE) > range(rng, 0, 99)) blocked += blocked;
      fullBlock = blocked > damage;
      blocked = Math.min(blocked, damage);
      damage -= blocked;
      clean += blocked;
      break;
    }
    case "glancing": {
      const levelDiff = Math.min(Math.max(levelForTarget(world, victim, attacker) - attacker.level, 1), 3);
      const reductionMax = levelDiff * 10, reductionMin = Math.max(1, reductionMax - 10);
      const reduce = f(1 - f(range(rng, reductionMin, reductionMax) / 100));
      const reduced = Math.trunc(f(reduce * damage));
      clean += damage - reduced; // l.1929–1934
      damage = reduced;
      break;
    }
    case "crushing": damage += Math.trunc(damage / 2); break;
    case "normal": break;
  }
  // Resilience at a player victim (CalculateMeleeDamage l.1958–1970; charmed runners Task 6).
  const beforeResilience = damage;
  damage = resilienceReduced(world, attacker, victim, damage, outcome === "crit");
  clean += beforeResilience - damage; // l.1960–1969
  return { outcome, damage: Math.max(0, damage), blocked, fullBlock, clean: Math.max(0, clean) };
}

/** ThreatManager::CalculateModifiedThreat without a spell (TM l.716–768): the damage × the attacker's MOD_THREAT for the swing's school (mods.ts schoolThreatFactor). */
const meleeThreat = (attacker: Unit, damage: number, school: number): number => f(f(damage) * schoolThreatFactor(attacker, school));

/**
 * AttackerStateUpdate's white swing (U l.2842–2874): CalculateMeleeDamage, whose end absorbs a hit's damage above 0
 * (CalcAbsorbResist with the swing's DIRECT_DAMAGE, U l.1977–1997: absorb.ts; a physical hit takes no partial resist,
 * U l.2359), then DealMeleeDamage (U l.2024–2200) through applyDamage (the event: Auto Attack 6603 with crit, glancing,
 * blocked or absorbed; a miss event with its outcome for an avoided swing), threat for damage on a creature the raid fights
 * (U l.1277–1280), then the procs.
 */
export function swing(world: World, attacker: Unit, victim: Unit, hand: Hand, at: number): SwingResult {
  // AttackerStateUpdate's AtTargetAttacked (U l.2790), at any outcome, before the roll.
  attacked(world, attacker, victim, true);
  // _lastDamagedTargetGuid (U l.2858): every swing's victim, at any outcome (extraAttacks.ts).
  noteDamaged(attacker, victim, at);
  const rng = unitRng(world, attacker);
  let r = calculateSwing(world, attacker, victim, hand, rng);
  const school = weaponOfHand(attacker, hand).school;
  const done = world.boss === undefined ? undefined : doneHooks[world.boss];
  if (done && r.damage > 0) r = { ...r, damage: Math.round(r.damage * done(attacker)) };
  // CalcAbsorbResist (U l.1977–1997, l.2344–2389): a non-physical swing's partial resist first (l.2356–2385; rolls.ts rollSpellResist), then
  // the absorbs.
  let resisted = 0;
  if (r.damage > 0 && !(school & 1)) {
    resisted = rollSpellResist(rng, r.damage, attacker, victim, school, undefined, world.profile);
    if (resisted) r = { ...r, damage: r.damage - resisted };
  }
  if (r.damage > 0) {
    const ab = absorbDamage(world, attacker, victim, r.damage, school, null, "melee", at);
    if (ab.absorbed) r = { ...r, damage: ab.damage, absorbed: ab.absorbed };
  }
  const off = hand === 1 ? { offhand: true as const } : {};
  if (r.immune) emit(world, { e: "miss", source: attacker.id, unit: victim.id, spell: AUTO_ATTACK, outcome: "immune", ...off });
  else if (r.outcome === "miss" || r.outcome === "dodge" || r.outcome === "parry") {
    emit(world, { e: "miss", source: attacker.id, unit: victim.id, spell: AUTO_ATTACK, ...(r.outcome !== "miss" ? { outcome: r.outcome } : {}), ...off });
    // DealMeleeDamage's parry haste (U l.2044–2075), before the damage it would deal (none for a parry).
    if (r.outcome === "parry") parryHaste(world, victim, at);
  } else {
    const extra: DamageExtra = { ...(r.outcome === "crit" ? { crit: true as const } : {}), ...(r.outcome === "glancing" ? { glancing: true as const } : {}), ...(r.blocked ? { blocked: r.blocked } : {}),
      ...(resisted ? { resisted } : {}), ...(r.absorbed ? { absorbed: r.absorbed } : {}), ...off };
    applyDamage(world, attacker, victim, AUTO_ATTACK, r.damage, extra);
    if (r.damage > 0 && isAttackable(world, victim)) addDamageThreat(world, victim, attacker, meleeThreat(attacker, r.damage, school));
  }
  // A rage user's rage from the swing (DealDamage U l.1124–1154, DealMeleeDamage l.2092–2106; spells/rage.ts).
  if (!r.immune) swingRage(world, attacker, hand, r);
  // DealMeleeDamage's Player::CastItemCombatSpell (U l.2138–2141), before AttackerStateUpdate's procs (U l.2862–2863): procVictim
  // TAKEN_MELEE_AUTO_ATTACK, with TAKEN_DAMAGE for damage before absorbs (U l.1974–1978), the swing's hit mask (S12a2 Task 5).
  castItemCombatSpell(world, attacker, victim, hand, PROC.TAKEN_MELEE_AUTO_ATTACK | (r.damage + (r.absorbed ?? 0) > 0 ? PROC.TAKEN_DAMAGE : 0), meleeHitMask(r), at);
  procMelee(world, attacker, victim, hand, r, school, at);
  return r;
}

/**
 * MeleeDamageBonusDone (U l.9964–10152) of a creature: the module's figure holds its done steps ([I], bosses/*). The aura
 * types the function reads on the attacker (MOD_DAMAGE_DONE_CREATURE, MOD_MELEE_ATTACK_POWER_VERSUS, MOD_DAMAGE_PERCENT_DONE,
 * MOD_DAMAGE_DONE_VERSUS, MOD_DAMAGE_DONE_VERSUS_AURASTATE, OVERRIDE_CLASS_SCRIPTS) and on the victim
 * (MELEE_ATTACK_POWER_ATTACKER_BONUS), held as a runner aura (with `since`), are not built: an error, never a silent figure.
 */
const CREATURE_DONE_AURAS: ReadonlySet<number> = new Set([AURA.MOD_DAMAGE_DONE_CREATURE, AURA.MOD_MELEE_ATTACK_POWER_VERSUS, AURA.MOD_DAMAGE_PERCENT_DONE,
  AURA.MOD_DAMAGE_DONE_VERSUS, AURA.MOD_DAMAGE_DONE_VERSUS_AURASTATE, AURA.OVERRIDE_CLASS_SCRIPTS]);
function checkCreatureDone(attacker: Unit, victim: Unit): void {
  const held = (u: Unit, types: ReadonlySet<number>): number | undefined => u.auras.find((a) => a.since !== undefined && recordOf(a.spell)?.effects.some((e) => types.has(e.aura)))?.spell;
  const done = held(attacker, CREATURE_DONE_AURAS);
  if (done !== undefined) throw new Error(`${attacker.name} holds the runner aura ${done}, which a creature's MeleeDamageBonusDone (U l.9964–10152) reads: not built (the module's figure is its done step)`);
  const bonus = held(victim, new Set([AURA.MELEE_ATTACK_POWER_ATTACKER_BONUS]));
  if (bonus !== undefined) throw new Error(`${victim.name} holds the runner aura ${bonus} (MELEE_ATTACK_POWER_ATTACKER_BONUS): a creature's MeleeDamageBonusDone with it is not built`);
}

/**
 * The taken step at MeleeDamageBonusTaken's place (U l.1772 for a swing, SE l.3873 for a weapon spell): meleeDamageTaken for a
 * runner victim; for a model one combat.ts takenModifier ([I]: its modelled defensives and its sheet's MOD_DAMAGE_PERCENT_TAKEN),
 * uint32 of the float.
 */
function creatureHitTaken(world: World, attacker: Unit, victim: Unit, damage: number, spell: SpellInfo | null): number {
  if (casterState(victim)) return meleeDamageTaken(world, attacker, victim, damage, 0, spell, spell?.school ?? 1);
  return damage ? Math.trunc(f(damage * takenModifier(victim, spell?.school ?? 1))) : 0;
}

/**
 * A creature's melee at a player or a pet (creatureTable's, the spell table's): the pairs it is built for; the player's avoidance sheet
 * (avoidance.ts), a pet's creature numbers (petVictimSheet, S8a2 Task 5).
 */
function creatureAtPlayer(world: World, attacker: Unit, victim: Unit): Sheet {
  if (attacker.kind === "player" || attacker.kind === "pet") throw new Error(`${attacker.name}: a creature's melee at a player needs a creature attacker`);
  if (!((victim.kind === "player" || victim.kind === "pet") && victim.sheet) && victim.kind !== "totem") throw new Error(`${victim.name}: a creature's melee at a unit that is not a player, a pet with a sheet or a totem is not built`);
  return victimSheet(world, victim);
}

/**
 * Unit::CalculateMeleeDamage (U l.1684–2022) of a creature's white swing at a player, from `rng`:
 * - the damage (l.1752–1781): CalculateDamage's urand of the creature's weapon range is the module's figure `base`, rounded
 *   once to the uint32 it is; then MeleeDamageBonusDone (the module's: checkCreatureDone), MeleeDamageBonusTaken
 *   (creatureHitTaken) and armour (CalcArmorReducedDamage with the player's armour and the creature's level, U l.2233–2304);
 *   a creature has no second weapon damage (l.1756–1760);
 * - the roll (l.1783) on creatureTable;
 * - the outcome (l.1801–1946): a miss, dodge or parry deals nothing; a crit doubles, then AddPct of the victim's
 *   MOD_ATTACKER_MELEE_CRIT_DAMAGE, (the product of the creature's MOD_CRIT_DAMAGE_BONUS for physical − 1) × 100 and its
 *   MOD_CRIT_PERCENT_VERSUS for the player's type; a block takes the player's GetShieldBlockValue (P l.5275–5282, the sheet's
 *   blockValue), twice on a block crit (isBlockCritical U l.3331–3336: roll_chance_i draws irand(0, 99) even at a chance of 0),
 *   at most the damage, a full block when the value exceeded it (l.1872–1897); crushing adds half (l.1936–1944); a creature
 *   never glances (creatureTable: no band);
 * - resilience: none (CanApplyResilience, l.1958–1966: the attacker is no player's).
 */
export function calculateCreatureSwing(world: World, attacker: Unit, victim: Unit, base: number, rng: Rng): SwingResult {
  const sheet = creatureAtPlayer(world, attacker, victim);
  checkCreatureDone(attacker, victim);
  // The school immune check (l.1728–1747), before any draw: the creature's one physical damage part (as the absorbs read it below).
  if (victim.kind === "player" && isImmuneToSchoolMask(world, victim, 1)) return IMMUNE_SWING;
  let damage = Math.max(0, Math.round(base));
  damage = creatureHitTaken(world, attacker, victim, damage, null);
  damage = armorReduced(world, attacker, victim, damage);
  const outcome = meleeOutcome(range(rng, 0, 10000), creatureTable(world, attacker, victim, 0));
  let blocked = 0, fullBlock = false;
  switch (outcome) {
    case "miss": case "dodge": case "parry": damage = 0; break;
    case "crit": {
      damage *= 2;
      const mod = f(f(auraSum(victim, AURA.MOD_ATTACKER_MELEE_CRIT_DAMAGE) + f(f(auraProductF(attacker, AURA.MOD_CRIT_DAMAGE_BONUS, (e) => (e.misc & 1) !== 0) - 1) * 100))
        + auraSum(attacker, AURA.MOD_CRIT_PERCENT_VERSUS, (e) => (e.misc & creatureTypeMask(world, victim)) !== 0));
      if (mod !== 0) damage += Math.trunc(f(f(damage * mod) / 100));
      break;
    }
    case "block": {
      blocked = sheet.blockValue;
      if (auraSum(victim, AURA.MOD_BLOCK_CRIT_CHANCE) > range(rng, 0, 99)) blocked += blocked;
      fullBlock = blocked > damage;
      blocked = Math.min(blocked, damage);
      damage -= blocked;
      break;
    }
    case "crushing": damage += Math.trunc(damage / 2); break;
    case "glancing": throw new Error(`${attacker.name}: a creature's glancing blow (only a player's, U l.3130–3133)`);
    case "normal": break;
  }
  return { outcome, damage: Math.max(0, damage), blocked, fullBlock };
}

/**
 * AttackerStateUpdate's white swing of a creature at a player (U l.2766–2874): AtTargetAttacked (l.2790), CalculateMeleeDamage
 * (calculateCreatureSwing, from the creature's own stream), whose end absorbs a hit's damage above 0 for a runner victim
 * (CalcAbsorbResist with DIRECT_DAMAGE, l.1977–1997: absorb.ts; a model victim's only while it holds a runner's absorb or split); then DealMeleeDamage
 * (U l.2024–2200): parry haste for a parried swing (parryHaste, l.2044–2075), else the damage through applyDamage (Auto Attack
 * 6603 with crit, crushing, blocked or absorbed); a miss event with its outcome for an avoided swing; no threat (a player has no
 * threat list). Then the procs (ProcSkillsAndAuras l.2864, procMelee) for a runner victim; a model victim's procs are not
 * built (it runs none of its auras' procs). A dead victim takes no swing (l.2781–2782): "miss" without an event.
 */
export function creatureSwing(world: World, attacker: Unit, victim: Unit, base: number, at: number): SwingResult {
  if (!victim.alive) return { outcome: "miss", damage: 0, blocked: 0, fullBlock: false };
  attacked(world, attacker, victim, true);
  let r = calculateCreatureSwing(world, attacker, victim, base, unitRng(world, attacker));
  const runner = !!casterState(victim);
  if (runner && r.damage > 0) {
    const ab = absorbDamage(world, attacker, victim, r.damage, 1, null, "melee", at);
    if (ab.absorbed) r = { ...r, damage: ab.damage, absorbed: ab.absorbed };
  } else if (r.damage > 0 && holdsAbsorb(victim)) {
    // A model victim holding a runner's absorb or split: the same absorb function (S7a1 Task 2 [Fable, 6 Dec 2026, Q1]).
    const sp = absorbDamage(world, attacker, victim, r.damage, 1, null, "melee", at);
    if (sp.absorbed) r = { ...r, damage: sp.damage, absorbed: sp.absorbed };
  }
  if (r.immune) emit(world, { e: "miss", source: attacker.id, unit: victim.id, spell: AUTO_ATTACK, outcome: "immune" });
  else if (r.outcome === "miss" || r.outcome === "dodge" || r.outcome === "parry") {
    emit(world, { e: "miss", source: attacker.id, unit: victim.id, spell: AUTO_ATTACK, ...(r.outcome !== "miss" ? { outcome: r.outcome } : {}) });
    if (r.outcome === "parry") parryHaste(world, victim, at);
  } else {
    const extra: DamageExtra = { ...(r.outcome === "crit" ? { crit: true as const } : {}), ...(r.outcome === "crushing" ? { crushing: true as const } : {}), ...(r.blocked ? { blocked: r.blocked } : {}),
      ...(r.absorbed ? { absorbed: r.absorbed } : {}) };
    applyDamage(world, attacker, victim, AUTO_ATTACK, r.damage, extra);
  }
  if (runner) procMelee(world, attacker, victim, 0, r, 1, at);
  return r;
}

/** CREATURE_FLAG_EXTRA_NO_PARRY_HASTEN (CD l.49). */
const NO_PARRY_HASTEN = 0x8;

/**
 * Parry haste (DealMeleeDamage U l.2044–2075): the victim of a parried white swing, a player or a creature without
 * CREATURE_FLAG_EXTRA_NO_PARRY_HASTEN, swings sooner. Its timer (the ms left, getAttackTimer) against its attack time
 * (GetAttackTime × 0.20f, a float; GetAttackTime is the time without the haste, Unit.h l.923–927: swing.ts getAttackTime, not
 * the hasted swing time the timer restarts at) in float: within (20 %, 60 %] it becomes uint32(20 %), above 60 % it loses 2 × 20 %; the
 * off hand's when the victim has one and its timer is the shorter. A player's timers are the runner's (swing.ts:
 * state.melee.main / off, the ms they reach 0), a creature's the module's (unit.swingAt, unit.attackTime from creature.ts
 * melee). A timer at 0 or below (a swing due, a creature that never swung) is not above 20 %: nothing changes. Only the white
 * swing hastens: no spell path sets an attack timer on a parry (Spell.cpp and SpellEffects.cpp reset the caster's own only,
 * S l.4095–4195). A model unit (no runner state) has no swing timer here.
 */
export function parryHaste(world: World, victim: Unit, at: number): void {
  if (victim.kind !== "player" && creatureOf(world, victim).flagsExtra & NO_PARRY_HASTEN) return;
  const haste = (left: number, time: number): number | null => {
    const p20 = f(f(time) * f(0.2)), p60 = f(3 * p20), t = f(left);
    if (t > p20 && t <= p60) return Math.trunc(p20);
    if (t > p60) return Math.trunc(f(t - f(2 * p20)));
    return null;
  };
  if (victim.kind !== "player") {
    const next = haste(Math.max(0, victim.swingAt - at), victim.attackTime ?? 0);
    if (next !== null) victim.swingAt = at + next;
    return;
  }
  const m = casterState(victim)?.melee;
  if (!m) return;
  // The timers' values on their clock: frozen while a cast holds them (swing.ts timerClock, U l.613–624).
  const clock = timerClock(m, 0, at);
  const main = Math.max(0, m.main - clock), off = m.off === null ? null : Math.max(0, m.off - clock);
  if (off !== null && off < main) { const next = haste(off, getAttackTime(victim, 1)); if (next !== null) m.off = clock + next; }
  else { const next = haste(main, getAttackTime(victim, 0)); if (next !== null) m.main = clock + next; }
}

// leewayOf and withinMeleeRange live in reach.ts (combat.ts's victim switch reads them without an import cycle); re-exported.
export { leewayOf, withinMeleeRange };

/**
 * The aura types whose amounts the sheet's weapon numbers hold (attack power 99 and 166, the physical MOD_DAMAGE_DONE and
 * MOD_DAMAGE_PERCENT_DONE): held in the fight they are not built (S2's buffs stage). Held melee haste (138, 192) is
 * swing.ts attackSpeedOf's (S2a2); it changes no weapon damage beyond a float ulp, as GetAttackTime is the field over the
 * percent, which a haste aura scales alike (U l.13136–13152, Unit.h l.923–927).
 */
const HELD_MELEE_STATS: ReadonlySet<number> = new Set([99, 166, AURA.MOD_DAMAGE_DONE, AURA.MOD_DAMAGE_PERCENT_DONE]);
/** An error when the unit holds, in the fight, an aura that changes its weapon's numbers (the sheet holds only its passive ones). */
export function checkHeldMeleeStats(unit: Unit): void {
  checkHeld(unit, HELD_MELEE_STATS);
}
/**
 * The ranged weapon's twin (S8a1 Task 3): the ranged attack power auras MOD_RANGED_ATTACK_POWER 124 and MOD_RANGED_ATTACK_POWER_PCT 167, the
 * physical MOD_DAMAGE_DONE and MOD_DAMAGE_PERCENT_DONE (UNIT_MOD_DAMAGE_RANGED), held in the fight: not built (an error), unless
 * character/held.ts folded them into the sheet.
 */
const HELD_RANGED_STATS: ReadonlySet<number> = new Set([AURA.MOD_RANGED_ATTACK_POWER, AURA.MOD_RANGED_ATTACK_POWER_PCT, AURA.MOD_DAMAGE_DONE, AURA.MOD_DAMAGE_PERCENT_DONE]);
export function checkHeldRangedStats(unit: Unit): void {
  checkHeld(unit, HELD_RANGED_STATS);
}
function checkHeld(unit: Unit, types: ReadonlySet<number>): void {
  // An effect character/held.ts folded into the sheet's input (its bit in the held mask: the physical MOD_DAMAGE_PERCENT_DONE, S12a2 Task 7
  // and S8a1 Task 10; MOD_RANGED_ATTACK_POWER, S8a1 Task 10) is in the weapons' numbers already; any other effect of the same aura is not.
  const folded = new Map<number, number>();
  for (const h of unit.sheet?.input.held ?? []) folded.set(h.spell, (folded.get(h.spell) ?? 0) | h.mask);
  for (const aura of unit.auras) for (const e of recordOf(aura.spell)?.effects ?? [])
    if (types.has(e.aura) && ((e.aura !== AURA.MOD_DAMAGE_DONE && e.aura !== AURA.MOD_DAMAGE_PERCENT_DONE) || (e.misc & 1) !== 0)
      && !((folded.get(aura.spell) ?? 0) & (1 << e.i)))
      throw new Error(`${unit.name} holds aura ${aura.spell} (type ${e.aura}), which changes its weapon's numbers in the fight: not built`);
}

/**
 * Spell::m_attackType (S l.629–647; S8a1 Task 3, and procs.ts's DamageInfo attack type, S12a2): a melee spell's off hand for SPELL_ATTR3_REQUIRES_OFF_HAND_WEAPON, else the main hand; a ranged-class
 * spell's RANGED_ATTACK when it is a ranged weapon spell (isRangedWeaponSpell), else BASE_ATTACK (the judgements); any other class's
 * RANGED_ATTACK for SPELL_ATTR2_AUTO_REPEAT (the wands), else BASE_ATTACK.
 */
export function attackTypeOf(spell: SpellInfo): AttackType {
  if (spell.cast.dmgClass === DMG_CLASS.MELEE) return hasAttr(spell, ATTR.REQUIRES_OFF_HAND_WEAPON) ? 1 : 0;
  if (spell.cast.dmgClass === DMG_CLASS.RANGED) return isRangedWeaponSpell(spell) ? 2 : 0;
  return hasAttr(spell, ATTR.AUTO_REPEAT) ? 2 : 0;
}

/** ITEM_SUBCLASS_MASK_WEAPON_RANGED (ItemTemplate.h l.367–369): bow 2, gun 3, thrown 16, crossbow 18. */
const WEAPON_RANGED_MASK = (1 << 2) | (1 << 3) | (1 << 16) | (1 << 18);
/** SpellInfo::IsRangedWeaponSpell (SI l.1321–1326): a hunter spell without flag [1] 0x10000000 (53352), a ranged weapon subclass mask, or USES_RANGED_SLOT. */
export function isRangedWeaponSpell(spell: SpellInfo): boolean {
  return (spell.family === 9 && !(spell.familyFlags[1] & 0x10000000)) || (spell.itemSubclassMask & WEAPON_RANGED_MASK) !== 0 || hasAttr(spell, ATTR.USES_RANGED_SLOT);
}

/** SPELL_AURA_MOD_RANGED_DAMAGE_TAKEN 113, _PCT 114, RANGED_ATTACK_POWER_ATTACKER_BONUS 127, MOD_RANGED_ATTACK_POWER_VERSUS 131, MOD_ATTACKER_RANGED_CRIT_CHANCE 188 (SpellAuraDefines.h l.176–177, 190, 194, 251). */
const AURA_MOD_RANGED_DAMAGE_TAKEN = 113, AURA_MOD_RANGED_DAMAGE_TAKEN_PCT = 114, AURA_RANGED_ATTACK_POWER_ATTACKER_BONUS = 127, AURA_MOD_RANGED_ATTACK_POWER_VERSUS = 131,
  AURA_MOD_ATTACKER_RANGED_CRIT_CHANCE = 188;

/** An aura effect's amount on the unit by spell and effect index (Unit::GetAuraEffect(spell, i)): the sheet's passive one or a held one; undefined if not held. */
function effectAmount(unit: Unit, spell: number, i: number): number | undefined {
  const passive = unit.sheet?.auraEffects.find((e) => e.spell === spell && e.i === i);
  if (passive) return passive.amount;
  const held = unit.auras.find((a) => a.spell === spell);
  const e = held && recordOf(spell)?.effects.find((x) => x.i === i);
  return held && e ? heldAmount(held, e) : undefined;
}

/**
 * Spell::EffectWeaponDmg (SE l.3545–3897) for one target at the launch, all weapon effects at once (the handler runs only
 * at the last weapon effect, l.3557–3570):
 * - **the family's cases** (l.3578–3812). The Death Knight's (l.3706–3780):
 *   - Plague Strike's glyph 58657 (AddPct of the total);
 *   - Blood Strike's per-disease bonus (l.3716–3730): AddPct of `Effects[EFFECT_2].CalcValue()` (its empty effect 2's base
 *     points, 25: data.ts valueOnly) × the target's diseases from the caster / 2, +12.5 % a disease;
 *   - Heart Strike's (l.3765–3774): the same without the halving, its 10: +10 % a disease;
 *   - Rune Strike's 15 % of the attack power as spell bonus.
 *   Errors (not in the premade): the T8 4P bonus 64736, the glyphs of Blood Strike and Death Strike, Blood-Caked Strike
 *   (Blood-Caked Blade), Obliterate (S4's Frost DK). The Black Knight's Obliterate (family 0) and the other families'
 *   cases are not built (an error);
 * - **the effects** (l.3814–3833): WEAPON_DAMAGE, _NOSCHOOL and NORMALIZED_WEAPON_DMG add their value as the fixed bonus
 *   (normalized for the last); WEAPON_PERCENT_DAMAGE sets the weapon percent;
 * - **for a physical spell** the fixed and spell bonus × the hand's TOTAL_PCT, int32 (l.3835–3856; the off hand's DK
 *   bonus doubled first);
 * - **the weapon roll**: CalculateDamage(attType, normalized, addTotalPct = physical) (l.3858–3868, U l.3192–3248),
 *   urand of the range;
 * - **in effect order**: + the fixed bonus, × the weapon percent (l.3870–3886); then + the spell bonus, × the total
 *   percent (l.3888–3889);
 * - **the bonuses**: MeleeDamageBonusDone and MeleeDamageBonusTaken with the spell (l.3895–3896).
 * The weapon's second damage, Dancing Rune Weapon and SPELL_ATTR0_CU_SHARE_DAMAGE are not built.
 */
export function weaponEffectDamage(world: World, caster: Unit, target: Unit, spell: SpellInfo, ctx: CastContext, rng: Rng, amounts?: Readonly<Record<number, number>>, devastate = 0): number {
  const hand = attackTypeOf(spell);
  const sheet = caster.sheet!;
  const w = weaponOfHand(caster, hand);
  if (w.second[0] || w.second[1]) throw new Error(`${caster.name}: a weapon's second damage (item ${w.entry}) is not built`);
  if (hand === 2) checkHeldRangedStats(caster); else checkHeldMeleeStats(caster);
  // `devastate`: Devastate's bonus, from cast.ts devastateBonus (its Sunder Armor cast first, SE l.3596–3608).
  let totalPct = f(100), spellBonus = devastate, normalized = false;
  const holds = (id: number): boolean => effectAmount(caster, id, 0) !== undefined;
  // The percent a strike's diseases add (SE l.3718–3724, l.3767–3773): `float disease_amt = Effects[EFFECT_2].CalcValue()`
  // without a caster (an empty effect's base points, data.ts valueOnly), + the T8 4P bonus 64736 (GetAuraEffectDummy: not in
  // the premade, an error when held), × the target's diseases from this caster (damage.ts diseasesByCaster), halved for
  // Blood Strike (`/ 2.0f`).
  const diseasePct = (halve: boolean): number => {
    if (holds(64736)) throw new Error(`spell ${spell.id}: the Death Knight T8 Melee 4P bonus (SE l.3720–3722, l.3769–3771) is not built`);
    const amount = f(calcValue(null, spell, 2, rng));
    const count = diseasesByCaster(target, caster);
    return halve ? f(f(amount * count) / 2) : f(amount * count);
  };
  if (spell.family === 0 && (spell.id === 67725 || spell.id === 67883)) throw new Error(`spell ${spell.id}: its per-disease case (SE l.3584–3590) is not built`);
  else if (spell.family === 15) {
    const [f0, f1] = spell.familyFlags;
    if (f0 & 0x1) { const glyph = effectAmount(caster, 58657, 0); if (glyph !== undefined) totalPct = addPct(totalPct, glyph); }
    else if (f0 & 0x400000) { totalPct = addPct(totalPct, diseasePct(true)); if (holds(59332)) throw new Error(`spell ${spell.id}: the Glyph of Blood Strike (SE l.3726–3729) is not built`); }
    else if (f0 & 0x10) { if (holds(59336)) throw new Error(`spell ${spell.id}: the Glyph of Death Strike (SE l.3735–3739) is not built`); }
    else if (f1 & 0x20000) totalPct = addPct(totalPct, obliterateDiseasePct(world, caster, target, spell, rng));
    // Blood-Caked Strike (SE l.3758–3763): AddPct(totalDamagePercentMod, GetDiseasesByCaster × 50.0f); one bonus [Fable, 6 Dec 2026].
    else if (spell.icon === 1736) totalPct = addPct(totalPct, f(diseasesByCaster(target, caster) * 50));
    else if (f0 & 0x1000000) totalPct = addPct(totalPct, diseasePct(false));
    else if (f1 & 0x20000000) spellBonus += Math.trunc(f(f(0.15) * totalAttackPower(sheet)));
  } else if (spell.family === 10) {
    // The paladin's cases (SE l.3655–3669): Seal of Command Unleashed 20467's bonus (Judgement with Seal of Command, 19 Dec 2026), int32(0.08f ×
    // GetTotalAttackPowerValue(BASE_ATTACK)) + int32(0.13f × SpellBaseDamageBonusDone(its school mask)), and Divine Storm 53385's normalized
    // damage; no other paladin spell has one.
    if (spell.id === 20467) spellBonus += Math.trunc(f(f(0.08) * totalAttackPower(sheet))) + Math.trunc(f(f(0.13) * spellBaseDamageBonusDone(caster, spell.school)));
    if (spell.id === 53385) normalized = true;
  } else if (spell.family === 9) {
    // Kill Shot (SE l.3697–3705): spell_bonus += int32(GetTotalAttackPowerValue(RANGED_ATTACK) × 0.4f); no other hunter case.
    if (spell.familyFlags[1] & 0x800000) spellBonus += Math.trunc(f(totalAttackPower({ attackPowerFields: sheet.rangedAttackPowerFields }) * f(0.4)));
  } else if (spell.family === 4) {
    // The warrior's one case (SE l.3594–3609): Devastate (flags [1] 0x40), its Sunder Armor 58567 and the stacks' bonus, cast.ts devastateBonus
    // (the `devastate` parameter); no other warrior spell has one (Whirlwind, Slam, Heroic Strike: none; the warriors, 11 Dec 2026).
  } else if (spell.family === 8) {
    // The rogue's cases (SE l.3612–3653): Fan of Knives, Hemorrhage and Ghostly Strike (flags [1] 0x40000, [0] 0x6000000): a player's
    // GetWeaponForAttack(m_attackType, true) that is a dagger (ITEM_SUBCLASS_WEAPON_DAGGER 15) adds 50 % to the total percent (l.3622–3626).
    // Built for Fan of Knives 51723 and its off-hand cast link 52874 (17 Dec 2026, the rogue's full bar; each throws its own hand's weapon:
    // 52874 has SPELL_ATTR3_REQUIRES_OFF_HAND_WEAPON, attackTypeOf). Sinister Strike and the others have no case (the rogues, 11 Dec 2026).
    // Hemorrhage ([0] 0x2000000; the Subtlety Rogue, 17 Dec 2026): its combo point on the target (AddComboPointGain, l.3618–3621) and the
    // dagger's 50 %, as Fan of Knives. Ghostly Strike ([0] 0x4000000) is not in a premade's book: an error.
    // Mutilate's two hands (flags [1] 0x6: 48664 and 48665; the Assassination Rogue, 17 Dec 2026), the else branch: + 20 % to the total
    // percent on a poisoned target (l.3628–3651: mutilatePoisoned).
    if (spell.familyFlags[0]! & 0x4000000) throw new Error(`spell ${spell.id}: EffectWeaponDmg's rogue case for Ghostly Strike (SE l.3612–3627) is not built`);
    if ((spell.familyFlags[1]! & 0x40000) || (spell.familyFlags[0]! & 0x2000000)) {
      if (spell.familyFlags[0]! & 0x2000000) addComboPointGain(ctx, target, 1);
      if (caster.kind === "player" && w.subclass === 15) totalPct = addPct(totalPct, 50);
    } else if ((spell.familyFlags[1]! & 0x6) && mutilatePoisoned(caster, target, spell)) totalPct = addPct(totalPct, 20);
  } else if (spell.family === 11) {
    // The shaman's case (SE l.3671–3681; the Enhancement Shaman, 11 Dec 2026): the Skyshatter Harness's OVERRIDE_CLASS_SCRIPTS 5634 (not in the
    // premade: an error where held); any shaman weapon spell + 25 % while a DUMMY of the shaman family with SpellIconID 688 at effect 0 is held
    // (GetAuraEffect(SPELL_AURA_DUMMY, SPELLFAMILY_SHAMAN, 688, EFFECT_0): Flametongue Weapon's aura). AzerothCore's comment names Lava Lash; the
    // code reads no spell: Stormstrike and Windfury Attack take it too (docs/GAPS.md, to check against the live game).
    if (auraEffectsOf(caster).some((e) => e.aura === AURA.OVERRIDE_CLASS_SCRIPTS && e.misc === 5634)) throw new Error(`spell ${spell.id}: the Skyshatter Harness's 38430 (SE l.3674–3676) is not built`);
    if (auraEffectsOf(caster).some((e) => e.aura === AURA.DUMMY && e.i === 0 && e.family === 11 && recordOf(e.spell)?.icon === 688)) totalPct = addPct(totalPct, 25);
  } else if (spell.family === 7) {
    // The druid's case (SE l.3682–3696; the Feral Druid, 11 Dec 2026): Mangle (Cat) (flags [1] 0x400) gains a combo point (AddComboPointGain);
    // Shred and Maul ([0] 0x00008800) on a bleeding target (HasAuraState(AURA_STATE_BLEEDING): a held aura whose GetAuraState is bleeding, SI
    // l.2037–2039, isBleeding) + Rend and Tear's amount (GetDummyAuraEffect(SPELLFAMILY_DRUID, 2859, 0)).
    if (spell.familyFlags[1]! & 0x400) addComboPointGain(ctx, target, 1);
    else if ((spell.familyFlags[0]! & 0x00008800) && isBleeding(target)) {
      const rendAndTear = auraEffectsOf(caster).find((e) => e.aura === AURA.DUMMY && e.i === 0 && e.family === 7 && recordOf(e.spell)?.icon === 2859);
      if (rendAndTear) totalPct = addPct(totalPct, rendAndTear.amount);
    }
  }
  let weaponPct = f(100), fixed = 0;
  // The cast's own base points (CastCustomSpell's SPELLVALUE_BASE_POINTn, CalcBaseValue SI l.525–531: CalcValue gives them back): Seal of
  // Vengeance's 42463 (PAL l.1988).
  for (const e of spell.effects) {
    if (e.effect === EFFECT.WEAPON_DAMAGE || e.effect === EFFECT.WEAPON_DAMAGE_NOSCHOOL) fixed += effectValue(caster, spell, e, rng, ctx, amounts?.[e.i]);
    else if (e.effect === EFFECT.NORMALIZED_WEAPON_DMG) { fixed += effectValue(caster, spell, e, rng, ctx, amounts?.[e.i]); normalized = true; }
    else if (e.effect === EFFECT.WEAPON_PERCENT_DAMAGE) weaponPct = f(f(weaponPct * effectValue(caster, spell, e, rng, ctx, amounts?.[e.i])) / 100);
  }
  const physical = (spell.school & 1) !== 0;
  if (physical && (fixed || spellBonus)) {
    if (hand === 1 && spell.family === 15) fixed *= 2;
    fixed = Math.trunc(f(fixed * w.totalPct));
    spellBonus = Math.trunc(f(spellBonus * w.totalPct));
  }
  // CalculateDamage(m_attackType, …) (SE l.3858–3868): RANGED_ATTACK's range with the ranged attack power and the ammunition.
  const [min, max] = weaponDamageRange(attackPowerOf(sheet, hand), w, apMultiplier(w, normalized), physical);
  let weapon = range(rng, Math.trunc(min), Math.trunc(max));
  for (const e of spell.effects) {
    if (e.effect === EFFECT.WEAPON_DAMAGE || e.effect === EFFECT.WEAPON_DAMAGE_NOSCHOOL || e.effect === EFFECT.NORMALIZED_WEAPON_DMG) weapon += fixed;
    else if (e.effect === EFFECT.WEAPON_PERCENT_DAMAGE) weapon = Math.trunc(f(f(weapon * weaponPct) / 100));
  }
  weapon += spellBonus;
  weapon = Math.trunc(f(f(weapon * totalPct) / 100));
  let damage = Math.max(weapon, 0);
  damage = meleeDamageDone(world, caster, target, damage, hand, spell, spell.school, ctx);
  return meleeDamageTaken(world, caster, target, damage, hand, spell, spell.school);
}

/**
 * Obliterate's disease bonus (SE l.3741–3757): consumeDiseases unless roll_chance_i(Annihilation's e0) (GetDummyAuraEffect
 * (SPELLFAMILY_DEATHKNIGHT, icon 2710, EFFECT_0): the sheet's passive talent or a held aura). The roll draws only when the talent is
 * there, and draws at 100 too (rolls.ts rollChance). Then disease_amt = Effects[EFFECT_2].CalcValue() without a caster (no spell mods),
 * + the T8 4P 64736 (not held: an error), and AddPct(totalDamagePercentMod, disease_amt × GetDiseasesByCaster(caster, consume) / 2.0f):
 * the removal of mode 1 happens here, before the strike's done bonuses (Tundra Stalker then no longer sees a consumed Frost Fever).
 */
function obliterateDiseasePct(world: World, caster: Unit, target: Unit, spell: SpellInfo, rng: Rng): number {
  const annihilation = dkDummyAmount(caster, 2710);
  const consume = annihilation === undefined ? true : !rollChance(rng, annihilation);
  const amount = f(calcValue(null, spell, 2, rng));
  if (effectAmount(caster, 64736, 0) !== undefined) throw new Error(`spell ${spell.id}: the Death Knight T8 Melee 4P bonus (SE l.3752–3754) is not built`);
  const count = diseasesByCaster(target, caster, consume ? { world, at: world.time } : undefined);
  return f(f(amount * count) / 2);
}

/**
 * SpellTakenCritChance's early returns that set the chance outright (U l.9079–9093): Exorcism (SPELLFAMILY_PALADIN, Category 19, a magic
 * spell) at a demon or undead victim (CREATURE_TYPEMASK_DEMON_OR_UNDEAD) is 100 (S6a Task 7); null otherwise. Flash of Light's Sacred
 * Shield bonus (l.9080–9086) is a heal's.
 */
export function takenCritOverride(world: World, victim: Unit, spell: SpellInfo): number | null {
  if (spell.family !== 10 || spell.cast.dmgClass !== DMG_CLASS.MAGIC || spell.cast.category !== 19 || (spell.familyFlags[0]! & 0x40000000)) return null;
  return creatureTypeMask(world, victim) & ((1 << 2) | (1 << 5)) ? 100 : null;
}

/** Unit::GetShieldBlockValue(soft_cap, hard_cap) (Unit.h l.1190–1201), uint32: at or above the hard cap the mean of both caps; above the soft cap half the excess. */
export function blockValueCapped(value: number, soft: number, hard: number): number {
  if (value >= hard) return Math.trunc((soft + hard) / 2);
  if (value > soft) return soft + Math.trunc((value - soft) / 2);
  return value;
}

/**
 * Shield of Righteousness's addition in EffectSchoolDMG (SE l.663–671; S6a Task 6), before the done bonus (l.677–684): CalculatePct(the
 * block value capped at uint32(level × 29.5f) and uint32(level × 34.5f), Effects[EFFECT_1].CalcValue() without a caster: no spell mods)
 * (Util.h l.52–55: T(base × float(pct) / 100.0f)). The block value is the sheet's with the held auras (avoidanceSheet). 64882's +225
 * (the T8 protection 4P) is not in the premade: an error if held.
 */
export function shieldOfRighteousnessBonus(caster: Unit, spell: SpellInfo): number {
  if (auraEffectsOf(caster).some((e) => e.spell === 64882 && e.i === 0)) throw new Error(`${caster.name}: 64882's +225 block value (SE l.668–669) is not built`);
  const level = caster.level;
  const bv = blockValueCapped(avoidanceSheet(caster).blockValue, Math.trunc(f(level * 29.5)), Math.trunc(f(level * 34.5)));
  return Math.trunc(f(f(bv * fixedValue(null, spell, 1)) / 100));
}

/**
 * Shield Slam's addition in EffectSchoolDMG (SE l.360–369, family 4 flag [1] 0x200, category 1209; the warriors, 11 Dec 2026), before the
 * done bonus: the limit 2.0f with Shield Block 2565 held, else 1.0f; GetShieldBlockValue(uint32(float(level) × 24.5f × limit), uint32(float(
 * level) × 34.5f × limit)) (Unit.h l.1190–1203, blockValueCapped), then ApplyEffectModifiers of the effect on that float (ALL_EFFECTS, then
 * EFFECTn, U l.11396–11415), int32.
 */
export function shieldSlamBonus(caster: Unit, spell: SpellInfo, i: number, ctx: CastContext): number {
  const limit = caster.auras.some((a) => a.spell === 2565) ? f(2) : f(1);
  const level = caster.level;
  const bv = blockValueCapped(avoidanceSheet(caster).blockValue, Math.trunc(f(f(level * f(24.5)) * limit)), Math.trunc(f(f(level * f(34.5)) * limit)));
  let value = applyModF(caster, spell, OP.ALL_EFFECTS, bv, ctx);
  value = applyModF(caster, spell, [OP.EFFECT1, OP.EFFECT2, OP.EFFECT3][i]!, value, ctx);
  return Math.trunc(value);
}

/**
 * Shockwave 46968's addition in EffectSchoolDMG (SE l.373–379; the warriors, 11 Dec 2026): pct CalculateSpellDamage of effect 2 (CalcValue
 * with the caster's spell mods); when above 0, int32(CalculatePct(GetTotalAttackPowerValue(BASE_ATTACK), pct)).
 */
export function shockwaveBonus(caster: Unit, spell: SpellInfo, rng: Rng, ctx: CastContext): number {
  const pct = calcValue(caster, { ...recordOf(spell.id)!, id: spell.id }, 2, rng, ctx);
  if (pct <= 0) return 0;
  const sheet = caster.sheet;
  if (!sheet) throw new Error(`${caster.name}: Shockwave without a sheet`);
  return Math.trunc(f(f(totalAttackPower(sheet) * pct) / 100));
}

/**
 * Hammer of the Righteous's addition in EffectSchoolDMG (SE l.641–660; S6a Task 6), a player's, before the done bonus: the main hand's
 * CalculateMinMaxDamage(BASE_ATTACK, normalized false, addTotalPct false) summed over the item's damage slots (SS l.544–559: slot 1 the
 * item's second damage, unmodified), `average` their float mean, `count` CalculateSpellDamage of effect 2 (CalcValue with the caster's
 * spell mods), then count × int32(average × 1000) / GetAttackTime(BASE_ATTACK), integer division.
 */
export function hammerOfTheRighteousBonus(caster: Unit, spell: SpellInfo): number {
  if (caster.kind !== "player") return 0;
  const w = weaponOfHand(caster, 0);
  const [min, max] = weaponDamageRange(caster.sheet!, w, apMultiplier(w, false), false);
  const minTotal = f(f(0 + min) + w.second[0]), maxTotal = f(f(0 + max) + w.second[1]);
  const average = f(f(minTotal + maxTotal) / 2);
  const count = fixedValue(caster, spell, 2);
  return Math.trunc((count * Math.trunc(f(average * 1000))) / getAttackTime(caster, 0));
}
/** CalcValue of an effect without a roll (DieSides 0 or 1: calcValue draws nothing); a rolled one is not built here (whose stream). */
function fixedValue(caster: Unit | null, spell: SpellInfo, i: number): number {
  if (effectPoints(spell, i).dieSides > 1) throw new Error(`spell ${spell.id} effect ${i}: a rolled CalcValue in a paladin strike's addition is not built`);
  return calcValue(caster, spell, i, createRng(0));
}

/** The result of a spell's hit roll at a target (SpellMissInfo): the S2a1 ones. */
/** SpellMissInfo as the runner builds it; "block" is SPELL_MISS_BLOCK, a complete block (Shield Bash 72; the warriors, 11 Dec 2026). */
export type HitResult = "hit" | "miss" | "dodge" | "parry" | "block" | "immune";
const WEAPON_EFFECT_IDS: ReadonlySet<number> = new Set([17, 31, 58, 121]);
/** SPELL_ATTR0_CU_DIRECT_DAMAGE (SM l.3380–3388): a school-damage, weapon-damage or heal effect. */
const isDirectDamage = (spell: SpellInfo): boolean => spell.effects.some((e) => e.effect === EFFECT.SCHOOL_DAMAGE || e.effect === 10 || WEAPON_EFFECT_IDS.has(e.effect));
/** SPELL_AURA_MOD_ATTACKER_RANGED_HIT_CHANCE 185, SPELL_AURA_DEFLECT_SPELLS 287 (SpellAuraDefines.h l.248, l.350). */
const AURA_MOD_ATTACKER_RANGED_HIT_CHANCE = 185, AURA_DEFLECT_SPELLS = 287;
/** MeleeHitOutcome's DODGE and PARRY (Unit.h l.297–301), which IGNORE_COMBAT_RESULT's misc names. */
const MELEE_HIT_DODGE = 2, MELEE_HIT_BLOCK = 3, MELEE_HIT_PARRY = 4;

/**
 * Unit::MeleeSpellHitResult (U l.3359–3528) of a player's melee spell at a creature: one urand(0, 10000) (l.3382) through
 * the main hand's miss chance (MeleeSpellMissChance with the spell: its RESIST_MISS_CHANCE mod, no dual-wield penalty),
 * then dodge and parry, each the creature's own − 4 × the skill difference − expertise, 0 if below 0 or while it casts.
 * The hand is BASE_ATTACK for every melee spell (l.3366–3371), an off-hand strike too. A creature dodges from behind but
 * never parries from there (l.3427–3441). Not with NO_ATTACK_DODGE / NO_ATTACK_PARRY, the creature's NO_DODGE / NO_PARRY,
 * or the attacker's IGNORE_COMBAT_RESULT for the spell; nothing for SPELL_ATTR0_NO_ACTIVE_DEFENSE (l.3394–3396); a hit
 * for ALWAYS_HIT.
 * Not built (errors): a complete block (l.3392, no weapon spell has one), the victim's mechanic resist (l.3398–3401).
 * A ranged-class spell (the judgements, S6a Task 4) rolls RANGED_ATTACK (l.3368–3371): its skill the level × 5 when it is not a ranged
 * weapon spell (l.3374–3376), the ranged miss chance; then only the victim's DEFLECT_SPELLS in front (l.3404–3417), never a dodge or a
 * parry. A ranged weapon spell (SpellInfo::IsRangedWeaponSpell SI l.1321–1326) rolls the same with GetWeaponSkillValue(RANGED_ATTACK)
 * (l.3377–3379; S8a1 Task 3).
 */
export function meleeSpellHit(world: World, rng: Rng, attacker: Unit, victim: Unit, spell: SpellInfo, ctx?: CastContext): HitResult {
  if (hasAttr(spell, ATTR.ALWAYS_HIT)) return "hit";
  // A player victim (charmed runners Task 6): his own chances (GetUnitDodgeChance, GetUnitParryChance: the sheet's), no dodge from behind
  // (l.3427–3434), no creature flags (l.3443–3454), resilience refused (playerVictim).
  const player = victim.kind === "player";
  const ranged = spell.cast.dmgClass === 3;
  // The skill (l.3372–3379): the level × 5 for a ranged-class spell that is not a ranged weapon spell (the judgements), else
  // GetWeaponSkillValue of the roll's attack type (RANGED_ATTACK for the ranged class).
  const skillDiff = (ranged && !isRangedWeaponSpell(spell) ? attacker.level * 5 : weaponSkillOf(world, attacker, ranged ? 2 : 0, victim)) - levelForTarget(world, victim, attacker) * 5;
  const roll = range(rng, 0, 10000);
  let tmp = Math.trunc(f(meleeMissChance(world, attacker, victim, 0, skillDiff, spell, ctx, ranged) * 100));
  if (roll < tmp) return "miss";
  // canBlock (l.3392): SPELL_ATTR3_COMPLETELY_BLOCKED without SPELL_ATTR0_CU_DIRECT_DAMAGE; a block is then SPELL_MISS_BLOCK (l.3518–3527).
  let canBlock = hasAttr(spell, ATTR.COMPLETELY_BLOCKED) && !isDirectDamage(spell);
  if (hasAttr(spell, ATTR.NO_ACTIVE_DEFENSE)) return "hit";
  if (auraEffectsOfType(victim, AURA.MECHANIC_RESISTANCE).length > 0) throw new Error(`${victim.name}: the mechanic resist (U l.3398–3401) is not built`);
  if (ranged) {
    // In front and not stunned (l.3407): DEFLECT_SPELLS (none on the bosses: an error where held); then no dodge or parry (l.3416–3417).
    if (auraEffectsOfType(victim, AURA_DEFLECT_SPELLS).length > 0) throw new Error(`${victim.name}: DEFLECT_SPELLS (U l.3407–3414) is not built`);
    return "hit";
  }
  let canDodge = !hasAttr(spell, ATTR.NO_ATTACK_DODGE), canParry = !hasAttr(spell, ATTR.NO_ATTACK_PARRY);
  if (!hasInArc(victim, attacker, Math.PI)) { canParry = false; canBlock = false; if (player) canDodge = false; }
  if (!player) {
    const c = creatureOf(world, victim);
    if (c.flagsExtra & NO_DODGE) canDodge = false;
    if (c.flagsExtra & NO_PARRY) canParry = false;
    if (c.flagsExtra & NO_BLOCK) canBlock = false;
  }
  for (const e of auraEffectsOf(attacker)) if (e.aura === AURA.IGNORE_COMBAT_RESULT && isAffected(spell, e.family, e.classMask)) {
    if (e.misc === MELEE_HIT_DODGE) canDodge = false;
    else if (e.misc === MELEE_HIT_PARRY) canParry = false;
    else if (e.misc === MELEE_HIT_BLOCK) canBlock = false;
  }
  const expertise = expertiseOf(attacker, 0);
  // IsNonMeleeSpellCast or UNIT_STATE_CONTROLLED (l.3477, l.3495): the victim's control (mods.ts isControlled), a player's or a stunned
  // inert creature's (auras.ts applyAura; the warriors, 11 Dec 2026).
  const casting = isCasting(victim) || isControlled(victim);
  if (canDodge) {
    let d = Math.trunc(f((player ? playerDodge(victim) : dodgeOf(world, victim)) * 100)) - skillDiff * 4;
    d += auraSum(attacker, AURA.MOD_COMBAT_RESULT_CHANCE, (e) => e.misc === VICTIMSTATE_DODGE) * 100;
    d = Math.trunc(f(d * auraProductF(attacker, AURA.MOD_ENEMY_DODGE)));
    d -= expertise;
    if (d < 0 || casting) d = 0;
    tmp += d;
    if (roll < tmp) return "dodge";
  }
  if (canParry) {
    let p = Math.trunc(f((player ? playerParry(victim) : parryOf(world, victim)) * 100)) - skillDiff * 4 - expertise;
    if (p < 0 || casting) p = 0;
    tmp += p;
    if (roll < tmp) return "parry";
  }
  if (canBlock) {
    // int32(GetUnitBlockChance × 100) − skillDiff × 4 (l.3518–3527), 0 while casting or controlled.
    let b = Math.trunc(f((player ? playerBlock(victim) : blockOf(world, victim)) * 100)) - skillDiff * 4;
    if (b < 0 || casting) b = 0;
    tmp += b;
    if (roll < tmp) return "block";
  }
  return "hit";
}

/**
 * Unit::isSpellBlocked (U l.3305–3329): never for NO_ACTIVE_DEFENSE or ALWAYS_HIT, from behind or against NO_BLOCK; else
 * roll_chance_f of the creature's block + (the attacker's weapon skill − the victim's own maximum skill, its level × 5)
 * × 0.04, 0 while it casts.
 */
export function isSpellBlocked(world: World, rng: Rng, attacker: Unit, victim: Unit, spell: SpellInfo): boolean {
  if (hasAttr(spell, ATTR.NO_ACTIVE_DEFENSE) || hasAttr(spell, ATTR.ALWAYS_HIT)) return false;
  const player = victim.kind === "player";
  if (!hasInArc(victim, attacker, Math.PI) || (!player && creatureOf(world, victim).flagsExtra & NO_BLOCK)) return false;
  // A player victim's GetUnitBlockChance (the sheet's block with a shield) and control (charmed runners Task 6).
  let chance = f((player ? playerBlock(victim) : blockOf(world, victim)) + f((weaponSkillOf(world, attacker, attackTypeOf(spell), victim) - victim.level * 5) * f(0.04)));
  if (chance < 0 || isCasting(victim) || isControlled(victim)) chance = 0;
  return rollChance(rng, chance);
}

/**
 * The crit chance of a player's melee spell at a creature, a float (S l.8758–8760):
 * - SpellDoneCritChance for melee (U l.8934–8961): PLAYER_CRIT_PERCENTAGE (meleeCritChance's: the sheet's with the held
 *   crit auras), + the MOD_SPELL_CRIT_CHANCE_SCHOOL auras for the spell's school, then the CRITICAL_CHANCE spell mod
 *   (l.8970–8972);
 * - SpellTakenCritChance for melee (U l.9118–9195): the victim's MOD_ATTACKER_MELEE_CRIT_CHANCE, the skill difference,
 *   MOD_CRIT_CHANCE_FOR_CASTER from this caster and, for a negative spell, MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE.
 * SPELL_ATTR2_CANT_CRIT is 0. The druid's case (Rend and Tear) is built; the warrior's (Victory Rush, l.9133–9145) an error; a
 * player victim (resilience, sitting) is not built.
 */
export function meleeSpellCritChance(world: World, caster: Unit, victim: Unit, spell: SpellInfo, ctx?: CastContext): number {
  if (hasAttr(spell, ATTR.CANT_CRIT)) return 0;
  // A player victim (charmed runners Task 6): ApplyResilience's crit part (SpellTakenCritChance U l.9163–9169) below; a sitting victim's
  // crit (U l.9173–9175) is not built: no unit here sits.
  if (spell.family === 4 && spell.familyFlags[1] & 0x100) throw new Error(`spell ${spell.id}: its class case of SpellTakenCritChance (U l.9120–9145) is not built`);
  const ranged = attackTypeOf(spell) === 2;
  let crit = weaponCritDoneChance(caster, spell, ranged, ctx);
  // The druid's class case (U l.9124–9132; the Feral Druid, 11 Dec 2026): Ferocious Bite (flag [0] 0x00800000, icon 1680) at a bleeding victim
  // + Rend and Tear's GetDummyAuraEffect(SPELLFAMILY_DRUID, 2859, 1).
  if (spell.family === 7 && (spell.familyFlags[0] & 0x00800000) && spell.icon === 1680 && isBleeding(victim)) {
    const rendAndTear = auraEffectsOf(caster).find((e) => e.aura === AURA.DUMMY && e.i === 1 && e.family === 7 && recordOf(e.spell)?.icon === 2859);
    if (rendAndTear) crit = f(crit + rendAndTear.amount);
  }
  // The victim's MOD_ATTACKER_RANGED_CRIT_CHANCE for RANGED_ATTACK (U l.9152–9156).
  crit = f(crit + auraSum(victim, ranged ? AURA_MOD_ATTACKER_RANGED_CRIT_CHANCE : AURA.MOD_ATTACKER_MELEE_CRIT_CHANCE));
  if (victim.kind === "player") crit = f(crit - f(playerVictim(victim).resilience));
  crit = f(crit + critFromSkillDiff(world, caster, victim));
  crit = f(crit + auraSum(victim, AURA.MOD_CRIT_CHANCE_FOR_CASTER, (e) => e.source === caster.id));
  return isPositiveSpell(spell) ? crit : f(crit + auraSum(victim, AURA.MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE));
}

/**
 * Unit::CalculateSpellDamageTaken's melee part (U l.1511–1641) of a player's melee spell at a creature:
 * - armour for a physical school (IsDamageReducedByArmor U l.2210–2231; not with SPELL_ATTR4_IGNORE_DAMAGE_TAKEN_MODIFIERS;
 *   SPELL_ATTR0_CU_IGNORE_ARMOR comes from spell_custom_attr, not exported: no DK spell has a row);
 * - the block roll (physical only, isSpellBlocked);
 * - a crit's bonus: ×2, AddPct of the victim's MOD_ATTACKER_MELEE_CRIT_DAMAGE + the caster's MOD_CRIT_DAMAGE_BONUS sum
 *   for the school + MOD_CRIT_PERCENT_VERSUS, then the CRIT_DAMAGE_BONUS spell mod on the bonus;
 * - the shield's block value off, twice on a block crit (isBlockCritical U l.3331–3336: roll_chance_i draws irand(0, 99)
 *   even at a chance of 0), at most the damage.
 * Resilience: none on a creature. The partial resist of a non-physical school and the absorbs (CalcAbsorbResist
 * l.1644–1652, absorb.ts) are the caller's (cast.ts hitTarget). `clean`: the function's cleanDamage (the armour's part l.1531–1537,
 * the block's l.1597, resilience's l.1615), for DamageInfo::GetUnmitigatedDamage (U l.290–293).
 */
export function meleeSpellDamageTaken(world: World, caster: Unit, victim: Unit, spell: SpellInfo, damage: number, crit: boolean, rng: Rng, ctx?: CastContext): { damage: number; blocked: number; clean: number } {
  // A player victim (charmed runners Task 6): his armour (armorOf), his shield's block value, resilience after the block (l.1600–1614).
  const physical = (spell.school & 1) !== 0;
  let clean = 0;
  if (physical && !hasAttr(spell, ATTR.IGNORE_DAMAGE_TAKEN_MODIFIERS)) { const before = damage; damage = armorReduced(world, caster, victim, damage, spell, ctx); clean = before - damage; }
  const isBlocked = physical && isSpellBlocked(world, rng, caster, victim, spell);
  if (crit) {
    let bonus = damage + damage;
    const mod = f(f(auraSum(victim, AURA.MOD_ATTACKER_MELEE_CRIT_DAMAGE) + auraSum(caster, AURA.MOD_CRIT_DAMAGE_BONUS, (e) => (e.misc & spell.school) !== 0))
      + auraSum(caster, AURA.MOD_CRIT_PERCENT_VERSUS, (e) => (e.misc & creatureTypeMask(world, victim)) !== 0));
    if (bonus !== 0 && mod !== 0) bonus += Math.trunc(f(f(bonus * mod) / 100));
    bonus -= damage;
    bonus = Math.trunc(applyModF(caster, spell, OP.CRIT_DAMAGE_BONUS, bonus, ctx));
    damage += bonus;
  }
  let blocked = 0;
  if (isBlocked) {
    blocked = victim.kind === "player" ? playerVictim(victim).blockValue : shieldBlockValue(victim);
    if (auraSum(victim, AURA.MOD_BLOCK_CRIT_CHANCE) > range(rng, 0, 99)) blocked *= 2;
    blocked = Math.min(blocked, damage);
    damage -= blocked;
    clean += blocked;
  }
  const beforeResilience = damage;
  damage = resilienceReduced(world, caster, victim, damage, crit);
  clean += beforeResilience - damage;
  return { damage: Math.max(0, damage), blocked, clean: Math.max(0, clean) };
}

/**
 * Unit::GetMechanicResistChance (U l.3338–3357): the largest of the victim's MOD_MECHANIC_RESISTANCE for each effect's mechanic
 * (GetEffectMechanic SI l.1958–1965: the effect's, else the spell's; characters.json carries a mechanic only when it is not 0).
 */
function mechanicResistOf(victim: Unit, spell: SpellInfo): number {
  let resist = 0;
  for (const e of spell.effects) {
    const mechanic = e.mechanic || spell.mechanic || 0;
    if (!mechanic) continue;
    const held = auraSum(victim, AURA.MECHANIC_RESISTANCE, (x) => x.misc === mechanic);
    if (resist < held) resist = held;
  }
  return resist;
}

/**
 * Unit::MeleeSpellHitResult (U l.3359–3528) of a creature's melee spell at a player: one urand(0, 10000) (l.3382) through
 * - the miss chance (creatureMissChance with the spell: MeleeSpellMissChance's player-victim skill rule, no dual-wield penalty),
 *   with skillDiff = the creature's GetWeaponSkillValue(BASE_ATTACK, victim) (its level for the target × 5) − the player's
 *   maximum skill (its level × 5, Unit.h l.1219);
 * - nothing more for SPELL_ATTR0_NO_ACTIVE_DEFENSE (l.3394–3396); the mechanic resist (l.3398–3401: none for a spell without a
 *   mechanic; a chance above 0 is not built, an error);
 * - dodge and parry from the player's own chances (GetUnitDodgeChance and GetUnitParryChance U l.3546–3589: m_realDodge, the
 *   sheet's realDodge; m_realParry with a weapon in either hand), each − 4 × skillDiff; the dodge + the creature's
 *   MOD_COMBAT_RESULT_CHANCE (dodge) × 100, × its MOD_ENEMY_DODGE; both − its MOD_EXPERTISE × 25; 0 if below 0, while the
 *   player casts or is controlled (IsNonMeleeSpellCast, UNIT_STATE_CONTROLLED);
 * - a player victim neither dodges nor parries from behind (l.3427–3441: HasInArc(π));
 * - not with NO_ATTACK_DODGE / NO_ATTACK_PARRY or the creature's IGNORE_COMBAT_RESULT for the spell.
 * A hit for ALWAYS_HIT. Not built (errors): a complete block (l.3392) and the held auras that
 * change the sheet's avoidance other than a rating (avoidance.ts avoidanceSheet).
 */
export function creatureSpellHit(world: World, rng: Rng, attacker: Unit, victim: Unit, spell: SpellInfo): HitResult {
  if (hasAttr(spell, ATTR.ALWAYS_HIT)) return "hit";
  creatureAtPlayer(world, attacker, victim);
  if (spell.cast.dmgClass !== DMG_CLASS.MELEE) throw new Error(`spell ${spell.id}: a creature's spell of damage class ${spell.cast.dmgClass} on the melee table is not built`);
  const sheet = victimSheet(world, victim);
  const skillDiff = weaponSkillOf(world, attacker, 0, victim) - levelForTarget(world, victim, attacker) * 5;
  const roll = range(rng, 0, 10000);
  let tmp = Math.trunc(f(creatureMissChance(attacker, victim, sheet, skillDiff, spell) * 100));
  if (roll < tmp) return "miss";
  if (hasAttr(spell, ATTR.COMPLETELY_BLOCKED) && !isDirectDamage(spell)) throw new Error(`spell ${spell.id}: a complete block (SPELL_MISS_BLOCK, U l.3392) is not built`);
  if (hasAttr(spell, ATTR.NO_ACTIVE_DEFENSE)) return "hit";
  if (mechanicResistOf(victim, spell) > 0) throw new Error(`spell ${spell.id}: ${victim.name}'s mechanic resist (SPELL_MISS_RESIST, U l.3398–3401) is not built`);
  let canDodge = !hasAttr(spell, ATTR.NO_ATTACK_DODGE), canParry = !hasAttr(spell, ATTR.NO_ATTACK_PARRY);
  // From behind (l.3427–3441): no parry; no dodge for a player victim only (a pet dodges, S8a2 Task 5).
  if (!facesAttack(victim, attacker)) { if (victim.kind === "player") canDodge = false; canParry = false; }
  for (const e of auraEffectsOf(attacker)) if (e.aura === AURA.IGNORE_COMBAT_RESULT && isAffected(spell, e.family, e.classMask)) {
    if (e.misc === MELEE_HIT_DODGE) canDodge = false;
    else if (e.misc === MELEE_HIT_PARRY) canParry = false;
  }
  const expertise = expertiseOf(attacker, 0);
  const cannot = isCasting(victim) || isControlled(victim);
  if (canDodge) {
    let d = Math.trunc(f(f(sheet.realDodge) * 100)) - skillDiff * 4;
    d += auraSum(attacker, AURA.MOD_COMBAT_RESULT_CHANCE, (e) => e.misc === VICTIMSTATE_DODGE) * 100;
    d = Math.trunc(f(d * auraProductF(attacker, AURA.MOD_ENEMY_DODGE)));
    d -= expertise;
    if (d < 0 || cannot) d = 0;
    tmp += d;
    if (roll < tmp) return "dodge";
  }
  if (canParry) {
    const chance = sheet.mainHand || sheet.offHand ? f(sheet.realParry) : 0;
    let p = Math.trunc(f(chance * 100)) - skillDiff * 4 - expertise;
    if (p < 0 || cannot) p = 0;
    tmp += p;
    if (roll < tmp) return "parry";
  }
  return "hit";
}

/**
 * Unit::MeleeSpellHitResult (U l.3359–3528) of a creature's ranged-class spell at a player (Blood Nova 72380): one urand(0, 10000) (l.3382); the
 * miss chance (creatureMissChance; GetUnitMissChance(RANGED_ATTACK) reads the victim's MOD_ATTACKER_RANGED_HIT_CHANCE, U l.3591–3604); NO_ACTIVE_DEFENSE ends it (l.3394–3396), the mechanic resist as creatureSpellHit; then only,
 * the victim not stunned and the creature in its front half (or it ignores the hit direction, l.3409), below that + its DEFLECT_SPELLS × 100 a
 * deflect (l.3404–3415): never a dodge or parry (l.3417–3418).
 */
export function creatureRangedSpellHit(world: World, rng: Rng, attacker: Unit, victim: Unit, spell: SpellInfo): "hit" | "miss" | "deflect" {
  if (hasAttr(spell, ATTR.ALWAYS_HIT)) return "hit";
  const sheet = creatureAtPlayer(world, attacker, victim);
  if (spell.cast.dmgClass !== DMG_CLASS.RANGED) throw new Error(`spell ${spell.id}: a creature's spell of damage class ${spell.cast.dmgClass} on the ranged table`);
  const skillDiff = attacker.level * 5 - levelForTarget(world, victim, attacker) * 5;
  const roll = range(rng, 0, 10000);
  let tmp = Math.trunc(f(creatureMissChance(attacker, victim, sheet, skillDiff, spell, AURA_MOD_ATTACKER_RANGED_HIT_CHANCE) * 100));
  if (roll < tmp) return "miss";
  if (hasAttr(spell, ATTR.NO_ACTIVE_DEFENSE)) return "hit";
  if (mechanicResistOf(victim, spell) > 0) throw new Error(`spell ${spell.id}: ${victim.name}'s mechanic resist (SPELL_MISS_RESIST, U l.3398–3401) is not built`);
  if (controlStateOf(victim) !== "stun" && facesAttack(victim, attacker)) {
    tmp += auraSum(victim, AURA_DEFLECT_SPELLS) * 100;
    if (roll < tmp) return "deflect";
  }
  return "hit";
}

/**
 * The crit chance of a creature's melee spell at a player, a float (S l.8758–8760: the roll takes max(0, it)):
 * - SpellDoneCritChance (U l.8892–8980): −100 for a creature without a spell mod owner ("mobs can't crit with spells",
 *   l.8894–8896); 0 for SPELL_ATTR2_CANT_CRIT or a spell that cannot crit (IsCritCapable SI l.1200–1220: a weapon or school
 *   damage effect);
 * - SpellTakenCritChance's melee part (U l.9146–9195): the victim's MOD_ATTACKER_MELEE_CRIT_CHANCE, less its resilience
 *   (ApplyResilience U l.14888–14912, GetMeleeCritChanceReduction: the sheet's), + GetCritChanceFromSkillDiff (for a player
 *   victim −(defence − the creature's maximum skill) × 0.04, U l.3693–3698), + MOD_CRIT_CHANCE_FOR_CASTER from this creature, +
 *   MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE (a module's spell is negative: it targets the enemy).
 * So it never crits; the roll is drawn all the same. A sitting victim (100) is not modelled: no player here sits. The class
 * cases (Rend and Tear, Victory Rush, l.9120–9145) are a druid's and a warrior's: a module spell of a class family is an error.
 * A DAMAGE_CLASS_NONE spell (Necrotic Strike 70659): SpellTakenCritChance returns 0 for its class (l.9183–9185). The magic
 * class is not built.
 */
export function creatureSpellCritChance(world: World, attacker: Unit, victim: Unit, spell: SpellInfo): number {
  const sheet = creatureAtPlayer(world, attacker, victim);
  if (hasAttr(spell, ATTR.CANT_CRIT)) return 0;
  if (!spell.effects.some((e) => WEAPON_EFFECTS.has(e.effect) || e.effect === EFFECT.SCHOOL_DAMAGE)) return 0;
  if (spell.cast.dmgClass === DMG_CLASS.NONE) return 0;
  if (spell.cast.dmgClass !== DMG_CLASS.MELEE) throw new Error(`spell ${spell.id}: a creature's spell crit of damage class ${spell.cast.dmgClass} at a player is not built`);
  if (spell.family !== 0) throw new Error(`spell ${spell.id}: a creature's melee spell of class family ${spell.family} (SpellTakenCritChance's class cases, U l.9120–9145) is not built`);
  let crit = f(-100);
  crit = f(crit + auraSum(victim, AURA.MOD_ATTACKER_MELEE_CRIT_CHANCE));
  crit = f(crit - f(sheet.resilience));
  crit = f(crit + critFromSkillDiff(world, attacker, victim));
  crit = f(crit + auraSum(victim, AURA.MOD_CRIT_CHANCE_FOR_CASTER, (e) => e.source === attacker.id));
  return f(crit + auraSum(victim, AURA.MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE));
}

/**
 * Unit::isSpellBlocked (U l.3305–3329) of a creature's melee spell at a player: never for NO_ACTIVE_DEFENSE or ALWAYS_HIT, nor
 * from behind (no roll then); else roll_chance_f of the player's GetUnitBlockChance (PLAYER_BLOCK_PERCENTAGE with a shield, the
 * sheet's block; U l.3606–3615) + (the creature's GetWeaponSkillValue(attackType) without a target, its level × 5, Unit.h
 * l.1205 − the player's own maximum, its level × 5) × 0.04; 0 while the player casts or is controlled.
 */
function creatureSpellBlocked(rng: Rng, attacker: Unit, victim: Unit, spell: SpellInfo, sheet: Sheet): boolean {
  if (hasAttr(spell, ATTR.NO_ACTIVE_DEFENSE) || hasAttr(spell, ATTR.ALWAYS_HIT)) return false;
  if (!facesAttack(victim, attacker)) return false;
  let chance = f(f(sheet.block) + f((attacker.level * 5 - victim.level * 5) * f(0.04)));
  if (chance < 0 || isCasting(victim) || isControlled(victim)) chance = 0;
  return rollChance(rng, chance);
}

/**
 * Unit::CalculateSpellDamageTaken's melee part (U l.1511–1641) of a creature's melee spell at a player:
 * - armour for a physical school (IsDamageReducedByArmor U l.2210–2231; not with SPELL_ATTR4_IGNORE_DAMAGE_TAKEN_MODIFIERS;
 *   SPELL_ATTR0_CU_IGNORE_ARMOR comes from spell_custom_attr, not exported), with the player's armour (armorReduced);
 * - for the melee class (l.1541–1610): the block roll (physical only, creatureSpellBlocked); a crit's bonus: ×2, AddPct of the
 *   victim's MOD_ATTACKER_MELEE_CRIT_DAMAGE + the creature's MOD_CRIT_DAMAGE_BONUS sum for the school + its
 *   MOD_CRIT_PERCENT_VERSUS for the player's type; no CRIT_DAMAGE_BONUS spell mod (no mod owner); the player's
 *   GetShieldBlockValue off (P l.5275–5282, the sheet's blockValue), twice on a block crit (isBlockCritical U l.3331–3336:
 *   roll_chance_i draws irand(0, 99) even at a chance of 0), at most the damage;
 * - for DAMAGE_CLASS_NONE (l.1612–1629): no block; its crit (SpellCriticalDamageBonus) cannot come (creatureSpellCritChance 0):
 *   an error;
 * - resilience: none (CanApplyResilience: the attacker is no player's).
 */
export function creatureSpellDamageTaken(world: World, attacker: Unit, victim: Unit, spell: SpellInfo, damage: number, crit: boolean, rng: Rng): { damage: number; blocked: number } {
  const sheet = creatureAtPlayer(world, attacker, victim);
  const physical = (spell.school & 1) !== 0;
  if (physical && !hasAttr(spell, ATTR.IGNORE_DAMAGE_TAKEN_MODIFIERS)) damage = armorReduced(world, attacker, victim, damage, spell);
  if (spell.cast.dmgClass === DMG_CLASS.NONE) {
    if (crit) throw new Error(`spell ${spell.id}: a DAMAGE_CLASS_NONE spell's crit bonus (SpellCriticalDamageBonus) is not built`);
    return { damage: Math.max(0, damage), blocked: 0 };
  }
  if (spell.cast.dmgClass !== DMG_CLASS.MELEE) throw new Error(`spell ${spell.id}: a creature's spell damage of class ${spell.cast.dmgClass} at a player is not built`);
  const isBlocked = physical && creatureSpellBlocked(rng, attacker, victim, spell, sheet);
  if (crit) {
    let bonus = damage + damage;
    const mod = f(f(auraSum(victim, AURA.MOD_ATTACKER_MELEE_CRIT_DAMAGE) + auraSum(attacker, AURA.MOD_CRIT_DAMAGE_BONUS, (e) => (e.misc & spell.school) !== 0))
      + auraSum(attacker, AURA.MOD_CRIT_PERCENT_VERSUS, (e) => (e.misc & creatureTypeMask(world, victim)) !== 0));
    if (bonus !== 0 && mod !== 0) bonus += Math.trunc(f(f(bonus * mod) / 100));
    damage = bonus;
  }
  let blocked = 0;
  if (isBlocked) {
    blocked = sheet.blockValue;
    if (auraSum(victim, AURA.MOD_BLOCK_CRIT_CHANCE) > range(rng, 0, 99)) blocked *= 2;
    blocked = Math.min(blocked, damage);
    damage -= blocked;
  }
  return { damage: Math.max(0, damage), blocked };
}

/**
 * WorldObject::SpellHitResult (O l.3750–3835) of a creature's weapon spell at a player: the melee class's MeleeSpellHitResult
 * (creatureSpellHit); DAMAGE_CLASS_NONE (l.3812–3826) hits for a class family, and for an effect other than school damage
 * without a PERIODIC_DAMAGE aura (Necrotic Strike's WEAPON_PERCENT_DAMAGE: no roll at all); else its magic roll, not built. A
 * player's immunity, reflect and evade (l.3754–3795) are not built: no player here has them.
 */
function creatureWeaponSpellHit(world: World, rng: Rng, attacker: Unit, victim: Unit, spell: SpellInfo): HitResult {
  if (spell.cast.dmgClass === DMG_CLASS.MELEE) return creatureSpellHit(world, rng, attacker, victim, spell);
  if (spell.cast.dmgClass === DMG_CLASS.NONE) {
    if (spell.family) return "hit";
    if (spell.effects.some((e) => e.effect !== EFFECT.SCHOOL_DAMAGE && e.aura !== AURA.PERIODIC_DAMAGE)) return "hit";
  }
  throw new Error(`spell ${spell.id}: a creature's spell hit roll of damage class ${spell.cast.dmgClass} at a player (MagicSpellHitResult) is not built`);
}

/**
 * A boss module's weapon spell at a player (the modules' scripts through combat.ts strike with a spell: Bone Slice 69055 of the
 * melee class, Necrotic Strike 70659 of DAMAGE_CLASS_NONE), one target as Spell's TargetInfo takes it:
 * - the hit roll (AddUnitTarget S l.2462, creatureWeaponSpellHit); a miss, dodge or parry sends its miss event and the victim's
 *   procs with its hit mask (DoAllEffectOnTarget S l.2771–2787);
 * - the launch (DoAllEffectOnLaunchTarget S l.8696–8770): EffectWeaponDmg's damage is the module's figure `base`, rounded once
 *   (its done steps are the module's: checkCreatureDone), then MeleeDamageBonusTaken (SE l.3873, creatureHitTaken); then the
 *   crit roll (S l.8758–8760, creatureSpellCritChance);
 * - the hit: CalculateSpellDamageTaken (creatureSpellDamageTaken: armour, block, crit bonus, block value), the absorbs for a
 *   runner victim (CalcAbsorbResist with SPELL_DIRECT_DAMAGE, absorb.ts), DealDamage (applyDamage with crit, blocked and
 *   absorbed), then the victim's taken procs (procModuleHit with its result, crit, block and the launch's damage) for a runner
 *   victim; a model victim's procs are not built (it runs none of its auras' procs).
 * Never a glancing or crushing blow. A dead victim takes nothing (S l.2663): "miss" without an event. Only a weapon-damage spell
 * of the melee class or DAMAGE_CLASS_NONE is built (an error otherwise). Returns the outcome as combat.ts strike's callers read
 * it: "normal", "crit" (also a blocked crit), "block", "miss", "dodge" or "parry".
 */
export function creatureSpellStrike(world: World, attacker: Unit, victim: Unit, base: number, spellId: number, at: number): MeleeOutcome {
  const spell = moduleSpellInfo(spellId);
  if ((spell.cast.dmgClass !== DMG_CLASS.MELEE && spell.cast.dmgClass !== DMG_CLASS.NONE) || !spell.effects.some((e) => WEAPON_EFFECTS.has(e.effect))
    || spell.effects.some((e) => e.effect === EFFECT.SCHOOL_DAMAGE))
    throw new Error(`spell ${spellId}: a module's spell through combat.ts strike other than weapon damage of the melee class or DAMAGE_CLASS_NONE is not built`);
  creatureAtPlayer(world, attacker, victim);
  checkCreatureDone(attacker, victim);
  if (!victim.alive) return "miss";
  // SpellHitResult's immunity first (O l.3755–3758), before any draw: a player victim's school immunity (immunity.ts). An immune hit raises
  // no procs: no proc row of the export lists PROC_HIT_IMMUNE (checked 7 Dec 2026) and the default taken mask is NORMAL | CRITICAL
  // (SpellMgr.cpp l.944–953).
  if (victim.kind === "player" && isImmuneToSpell(world, victim, spell, attacker)) {
    emit(world, { e: "miss", source: attacker.id, unit: victim.id, spell: spellId, outcome: "immune" });
    return "miss";
  }
  const rng = unitRng(world, attacker);
  const runner = !!casterState(victim);
  const result = creatureWeaponSpellHit(world, rng, attacker, victim, spell);
  if (result !== "hit") {
    const missed = result as "miss" | "dodge" | "parry";
    emit(world, { e: "miss", source: attacker.id, unit: victim.id, spell: spellId, ...(missed !== "miss" ? { outcome: missed } : {}) });
    if (runner) procModuleHit(world, attacker, victim, spell, { damage: 0, absorbed: 0, periodic: false, result: missed }, at);
    return missed;
  }
  const launched = creatureHitTaken(world, attacker, victim, Math.max(0, Math.round(base)), spell);
  const crit = rollChance(rng, creatureSpellCritChance(world, attacker, victim, spell));
  const taken = creatureSpellDamageTaken(world, attacker, victim, spell, launched, crit, rng);
  let damage = taken.damage, absorbed = 0;
  if (runner && damage > 0) ({ damage, absorbed } = absorbDamage(world, attacker, victim, damage, spell.school, spell, "direct", at));
  else if (damage > 0 && holdsAbsorb(victim)) ({ damage, absorbed } = absorbDamage(world, attacker, victim, damage, spell.school, spell, "direct", at));
  applyDamage(world, attacker, victim, spellId, damage, { ...(crit ? { crit: true as const } : {}), ...(taken.blocked ? { blocked: taken.blocked } : {}), ...(absorbed ? { absorbed } : {}) });
  if (runner) procModuleHit(world, attacker, victim, spell, { damage, absorbed, periodic: false, result: "hit", crit, blocked: taken.blocked, launched }, at);
  return crit ? "crit" : taken.blocked ? "block" : "normal";
}
