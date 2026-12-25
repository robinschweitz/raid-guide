// A cast from its end to its targets (stage S1, moved out of runner.ts in S1b so that procs and scripts can use it):
// - launch: Spell::_cast from the targets on (S l.4012–4130) with HandleLaunchPhase (S l.8617–8770), then the CAST
//   phase procs (S l.4106–4145); a missile's applied mods are taken at once (S l.4161–4166), an immediate spell
//   hits at once (handle_immediate S l.4176, l.4239–4308);
// - land and hitTarget: Spell::DoAllEffectOnTarget (S l.2623–3090) with DoSpellHitOnUnit (S l.3091–3340) and the HIT
//   procs, then the FINISH procs (S l.4456–4494) and Spell::finish's RemoveSpellMods (S l.4713–4716);
// - castTriggered: Unit::CastSpell with TRIGGERED_FULL_MASK (SpellDefines.h l.158), cast and hit at once
//   (Spell::prepare S l.3801–3803, handle_immediate S l.4239–4308);
// - queueCast: a cast on the caster's event queue (Unit::m_Events);
// - tick: AuraEffect::PeriodicTick (SAE l.1143–1209) of the kinds the runner builds: a DoT's damage with its procs
//   (HandlePeriodicDamageAurasTick SAE l.6307–6457), mana, health and the periodic trigger.
// cast.ts and procs.ts, and cast.ts and melee.ts, import each other's functions: they are function declarations or
// arrow constants read only inside functions, which ES modules bind before either file runs, and none calls the
// other's at load.
// Not modelled: Player::m_spellModTakingSpell (P l.10102–10104) beyond the cast's own context: a triggered cast
// during an outer cast registers its spell mods in its own context, not the outer one's.

import { touchAllAuras, touchAuras } from "./auraDue.ts";
import { guardianScriptOf } from "../guardianScripts.ts";
import type { Aura, Periodic, Unit, World } from "../types.ts";
import { CHARGE_EFFECT, chargeTo } from "./charge.ts";
import { destTargetBack, effectJumpDest, isBuiltJumpDest, JUMP_DEST } from "./jump.ts";
import type { Point } from "../geometry.ts";
import { emit, inWorld } from "../world.ts";
import { immobilized, jumpTo, knockbackFrom, startConfused, startFleeing, stopMoving } from "../movement.ts";
import { angleTo } from "../geometry.ts";
import { range, unitRng, type Rng } from "../rng.ts";
import { auraEffectAmountByIcon, holds } from "./scripts/common.ts";
import { addDamageThreat, addThreat, applyDamage, attacked, removeAuraEntry, victim, type DamageExtra } from "../combat.ts";
import { isAttackable, unitDef } from "../units.ts";
import { isControlledCreature } from "./creatureControl.ts";
import { hasFrozenState } from "./frozen.ts";
import { AURA_STATE_FAERIE_FIRE, FORM_SHADOW_DANCE, FORM_STEALTH, MOD_SHAPESHIFT, removeStealth, sanctuary } from "./stealth.ts";
import { casterFrontPoint, checkTrap, DEST_CASTER_FRONT, setTrapTargetCheck, trapStateAt, updateTrap } from "./traps.ts";
import { isModuleCast, moduleCastOf, ATTR, AURA_EFFECTS, AURA_STATE, castLinksOf, creatureCombatOf, hitLinksOf, DIFFICULTY, DMG_CLASS, EFFECT, firstRankOf, hasAttr, isAbsentSpell, POWER, PREVENTION, recordHasAttr, recordIds, recordOf, plainValue, scriptNamesOf, spellInfo, trapObjectOf, WEAPON_EFFECTS, type EffectData, type SpellInfo, isModuleSpell, moduleSpellInfo } from "./data.ts";
import { addPct, applyModF, AURA, auraEffectsOf, auraEffectsOfType, auraKey, holdsAuraType, isAffected, isControlled, OP, type CastContext } from "./mods.ts";
import { SPELL_SPECIFIC, spellSpecificOf } from "./spellSpecific.ts";
import { checkCritBuilt, critChance, missChance, periodicCritChance, rollChance, rollMiss, rollSpellResist } from "./rolls.ts";
import { calcValue, castSpeedOf, categoryCooldownOf, cooldownOf, critDamage, damageDone, damageTaken, effectValue, threatOf, holdsConflagrateState, setsConflagrateState } from "./damage.ts";
import { applyAura, AURA_INTERRUPT, checkAuraBuilt, PERIODIC_HASTE, PERIODIC_LEECH_AURA, PERIODIC_MANA_LEECH, PERIODIC_TRIGGER_SPELL_WITH_VALUE, removeAurasWithInterruptFlags, removeSpellMods, reduceStacks, setStackAmount } from "./auras.ts";
import { critHeal, healBySpell, healingDone, healingTaken, healTick, launchHeal } from "./heal.ts";
import { addItem, CREATE_ITEM, isPotionSpell, itemCooldownOf, potionUsed, takeItems } from "./items.ts";
/** SPELL_EFFECT_MODIFY_THREAT_PERCENT (SharedDefines.h). */
const MODIFY_THREAT_PERCENT = 125;
import { isPositiveSpell, itemProcsOfSpell, procCast, procFinish, procFlagsOf, procHit, procPeriodic } from "./procs.ts";
import { doneHooks } from "../hooks.ts";
import { auraHooks, auraScripts, castHooks, castProvisions, checkScriptCast, inScript, outsideScripts, provisionHooks } from "./hooks.ts";
import { diminishHit, drHitOf, registerDiminished } from "./diminishing.ts";
import { casterState, missilesOf, type CasterState, type Missile, type Queued } from "./state.ts";
import { keptOf, modifyKept } from "./power.ts";
import { addExtraAttacks, noteDamaged } from "./extraAttacks.ts";
import { addComboPointGain, comboFinish, comboPointsOf, needsComboPoints } from "./combo.ts";
import { totalAttackPower } from "../character/sheet.ts";
import { hasInArc } from "./meleeTable.ts";
import { creatureOf, creatureTypeMask, isBleeding, hammerOfTheRighteousBonus, meleeSpellCritChance, shieldOfRighteousnessBonus, shieldSlamBonus, shockwaveBonus, steadyShotBonus, takenCritOverride, meleeSpellDamageTaken, meleeSpellHit, armorReduced, resilienceReduced, weaponEffectDamage, type HitResult } from "./melee.ts";
import { leewayOf, meleeRangeF, withinMeleeRange } from "./reach.ts";
import { activateRunes, emitRuneList, modifyRunicPower, runesState, sendsRuneList, takeRunePower } from "./runes.ts";
import { EFFECT_CASTS, PERIODIC_DUMMY_CASTS, SCHOOL_DMG_CASTS, EFFECT_DUMMY_CASTS } from "./scripts/casts.ts";
import { holdRangedTimer, releaseMeleeTimers, releaseRangedTimer, resetSwingOnCast, stopAttack, withinBoundaryRadius } from "./swing.ts";
import { RESURRECT_NEW, isResurrection, requestResurrect } from "./resurrect.ts";
import { leewayRadius, silenceExempt, targetFits } from "./castable.ts";
import { anyScript, eachScript, oneScript, scriptCheckCast, spellScriptsOf } from "./scriptCalls.ts";
import { checkAreaBuilt, createArea, pointDistSq, removeArea, type AreaAura } from "./area.ts";
import { taunt, threatSpells } from "./threat.ts";
import { absorbDamage } from "./absorb.ts";
import { interruptCastEffect, interruptModuleCast, isSilenced } from "../creature.ts";
import { distSq, isMoving } from "./reach.ts";
import { isEnemyOf, isInPartyWith, isInRaidWith, isValidAssistTarget, maxRangeFor, minRangeFor } from "./friendly.ts";
import { isImmuneToDamage, isImmuneToEffect, isImmuneToPeriodicTick, isImmuneToSpell, outOfAreas, schoolImmunitiesOf, templateOf } from "./immunity.ts";
import { effectDispel, effectDispelMechanic } from "./dispel.ts";
import { aoeDamageReduction, isTargetingArea, TREAT_AS_NPC_AOE } from "./aoe.ts";
import { controlledByPlayer, controlledOf, petOf } from "../pet.ts";
import { FORM_RECASTS, STANCE_SPELLS } from "../character/specs.ts";
/** A spell whose aura is the caster's sheet: a spec form cast back after a charm (FORM_RECASTS), a stance cast in the fight (STANCE_SPELLS, stance.ts). */
const isSheetStance = (id: number): boolean => FORM_RECASTS.has(id) || STANCE_SPELLS.has(id);
import { ownerAttacked } from "../petAI.ts";
import { CASTER_DEST_TARGETS, isBuiltSummon, summonHooks, SUMMON_PET_EFFECT, UNIT_DEST_AREA_ENTRY } from "./summonData.ts";

const f = Math.fround;

// isMoving and distSq live in reach.ts (combat.ts reads them without an import cycle); re-exported for the runner's modules.
export { distSq, isMoving };

/**
 * Spell::CheckRange (S l.7347–7404): the RANGE spell mod on the maximum (a float), after the cast bar 10 %
 * more but at most 3 yd (not strict, S l.7377–7379), then Unit::IsWithinCombatRange (U l.774–787):
 * distance² < (range + both combat reaches)²; a melee-range spell through Unit::IsWithinMeleeRange (melee.ts).
 * The minimum range is tooClose's (S8a1 Task 5). Not built: facing (S2c). The RANGE mod takes the cast (S l.7375). The base maximum is
 * GetSpellMaxRangeForTarget's (O l.3974–3986, friendly.ts maxRangeFor): the friendly one at a raid member (S3a1).
 */
export function inRange(caster: Unit, target: Unit, spell: SpellInfo, strict: boolean, ctx?: CastContext): boolean {
  let max = applyModF(caster, spell, OP.RANGE, maxRangeFor(caster, target, spell), ctx);
  // A melee-range spell (SPELL_RANGE_MELEE, S l.7383–7396): within melee range of the range − 2 × MIN_MELEE_REACH
  // (− MIN_MELEE_REACH with the leeway), at least 0; never the 10 % after the cast bar (S l.7377–7379).
  if (spell.cast.rangeFlags & 1) return withinMeleeRange(caster, target, Math.max(f(max - (leewayOf(caster, target) > 0 ? 2 : 4)), 0));
  if (!strict) max = f(max + Math.min(3, f(max * f(0.1))));
  const reach = f(max + f(f(caster.combatReach) + f(target.combatReach)));
  return distSq(caster, target) < f(reach * reach);
}

/**
 * CheckRange's minimum range (S l.7413–7421; S8a1 Task 5): SPELL_FAILED_TOO_CLOSE. A ranged spell (SPELL_RANGE_RANGED) at or inside its minimum
 * plus Unit::GetMeleeRange (U l.807–811: both combat reaches + 4/3, at least 5; no leeway) by Unit::IsWithinRange (U l.813–825: distance² ≤);
 * another spell with a minimum inside Unit::IsWithinCombatRange of it (U l.774–787). The minimum is GetSpellMinRangeForTarget's (O l.3988–3997,
 * friendly.ts minRangeFor). Strict or not alike (CheckRange's instant exemption, l.7351, is the caller's).
 */
export function tooClose(caster: Unit, target: Unit, spell: SpellInfo): boolean {
  const min = minRangeFor(caster, target, spell);
  if (spell.cast.rangeFlags & 2) {
    const combined = f(min + meleeRangeF(caster, target));
    return distSq(caster, target) <= f(combined * combined);
  }
  if (!(min > 0)) return false;
  const reach = f(min + f(f(caster.combatReach) + f(target.combatReach)));
  return distSq(caster, target) < f(reach * reach);
}

/**
 * The travel time (S l.2464–2478): WorldObject::GetDistance to the target's position, its exact distance
 * less the caster's object size, at least 0 (O l.1316–1320), at least 5 yd; floor(dist / speed × 1000).
 */
export function travelTime(caster: Unit, target: Unit, spell: SpellInfo): number {
  if (!(spell.cast.speed > 0) || caster === target) return 0;
  let distance = f(f(Math.sqrt(distSq(caster, target))) - f(caster.combatReach));
  if (!(distance > 0)) distance = 0;
  if (distance < 5) distance = 5;
  return Math.floor(f(f(distance / f(spell.cast.speed)) * 1000));
}

/** SPELL_AURA_MOD_TAUNT (SAD l.74); CR_DEFENSE_SKILL, CR_DODGE, CR_PARRY, CR_BLOCK (Unit.h l.232–235) as MOD_RATING's misc bits. */
const MOD_TAUNT = 11, AVOIDANCE_RATINGS = (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4);
/** CR_CRIT_MELEE, _RANGED, _SPELL 8–10 and CR_HASTE_MELEE, _RANGED, _SPELL 17–19 (Unit.h l.232–255): the ratings character/held.ts folds. */
const HELD_RATINGS = (0b111 << 8) | (0b111 << 17);

/** The effect types the runner builds (S1b: + ENERGIZE, TRIGGER_SPELL; POWER_BURN through its script). */
/** (S2a1: + the weapon-damage effects, SE l.3545–3897; S2a2: + HEAL and HEAL_PCT, heal.ts; PERSISTENT_AREA_AURA, area.ts; ATTACK_ME, threat.ts.) */
/** (S2a3: + INTERRUPT_CAST, interruptCast below and creature.ts interruptCastEffect; ACTIVATE_RUNE, activateRuneEffect and runes.ts.) */
/** (S3a2: + DISPEL, dispel.ts effectDispel. S5b Task 26: + ENERGIZE_PCT, Blessing of Sanctuary's 57319. S6a Task 10: + HEAL_MAX_HEALTH, hitTarget.) */
/** (S7a2 Task 2: + TRIGGER_SPELL_WITH_VALUE, launchTargets: Prayer of Mending's 48113. S8a2 Task 11: + REDIRECT_THREAT 130, Misdirection.) */
/** The runners' spells with SPELL_ATTR0_CU_DONT_BREAK_STEALTH 0x40 (SpellInfo.h l.183) in spell_custom_attr (read 17 Dec 2026): Hunter's Mark 53338. */
const DONT_BREAK_STEALTH: ReadonlySet<number> = new Set([53338]);
/**
 * The runners' spells with SPELL_ATTR0_CU_SHARE_DAMAGE 0x8 (SpellInfo.h l.180) in spell_custom_attr (read 18 Dec 2026): Shadowmourne's Chaos
 * Bane 71904 (the Unholy Death Knight). EffectSchoolDMG divides a SPELLFAMILY_GENERIC spell's damage by the targets whose effect mask holds the
 * effect (SE l.341–353), at LAUNCH_TARGET after the script's handlers, before the done bonus.
 */
const SHARE_DAMAGE: ReadonlySet<number> = new Set([71904]);
/** SPELL_EFFECT_SANCTUARY (SharedDefines.h). */
const SANCTUARY = 79;
/** SPELL_EFFECT_LEAP_BACK (SharedDefines.h). */
const LEAP_BACK = 138;
/** SPELL_EFFECT_KNOCK_BACK (SharedDefines.h l.864). */
const KNOCK_BACK = 98;
/** FORM_GHOSTWOLF (UnitDefines.h l.88). */
const FORM_GHOSTWOLF = 16;
/** FORM_METAMORPHOSIS (UnitDefines.h l.94): the Demonology Warlock's Metamorphosis 47241, held in the fight (17 Dec 2026). */
const FORM_METAMORPHOSIS = 22;
/** FORM_SPIRITOFREDEMPTION (UnitDefines.h l.102). */
const FORM_SPIRITOFREDEMPTION = 32;
/** SPELLFAMILY_HUNTER. */
const FAMILY_HUNTER = 9;
/** SPELL_EFFECT_TELEPORT_UNITS, SPELL_EFFECT_FORCE_DESELECT (SharedDefines.h). */
const TELEPORT_UNITS = 5, FORCE_DESELECT = 93;
/** Initialize Images 58836 (Mirror Image 55342's, spell_mage_mirror_image): EffectForceDeselect's Mirror Image case. NPC_MIRROR_IMAGE 31216. */
const INITIALIZE_IMAGES = 58836, NPC_MIRROR_IMAGE = 31216;
/** SPELL_ATTR6_IGNORE_PHASE_SHIFT 0x2000 (SharedDefines.h l.605); CREATURE_FLAG_EXTRA_DUNGEON_BOSS 0x10000000 (CreatureData.h l.74). */
const IGNORE_PHASE_SHIFT = 0x2000, DUNGEON_BOSS = 0x10000000;
/** SPELL_ATTR1_IS_CHANNELED 0x4, SPELL_ATTR1_IS_SELF_CHANNELED 0x40 (SharedDefines.h): a cast in CURRENT_CHANNELED_SPELL. */
const CHANNELED_ATTRS = 0x44;
/**
 * The effects whose SpellEffectInfo::GetUsedTargetObjectType (SpellInfo.cpp l.607–610, the table l.620–790) is neither UNIT nor UNIT_AND_DEST:
 * NONE, DEST, ITEM, GOBJ, GOBJ_ITEM and the corpses (read 17 Dec 2026).
 */
const NON_UNIT_OBJECT_EFFECTS: ReadonlySet<number> = new Set([0, 3, 4, 12, 13, 14, 15, 18, 27, 28, 32, 33, 42, 50, 53, 54, 56, 61, 64, 72, 76, 77, 81, 85,
  86, 87, 88, 89, 99, 101, 104, 105, 106, 107, 109, 113, 116, 122, 127, 135, 148, 149, 151, 152, 156, 158]);
/**
 * Spell::EffectForceDeselect's Mirror Image case (SE l.5040–5086), Initialize Images 58836 at its caster: with images among his controlled
 * units (m_Controlled of entry 31216), every unfriendly unit within his visibility range (all of the room [I]) casting a generic spell
 * (CURRENT_GENERIC_SPELL: not a channel) at him has that cast's unit target moved to a random image (urand(0, size − 1), the caster's stream
 * [I]), unless the spell has SPELL_ATTR6_IGNORE_PHASE_SHIFT and its caster is a boss (a world boss rank, isWorldBoss or IsDungeonBoss:
 * CreatureCombat.worldBoss, the type flag, or flags_extra's DUNGEON_BOSS; the rank alone is not exported [I]), or none of its effects
 * targets a unit (GetUsedTargetObjectType). A module's cast is its `cast` (creature.ts); a runner caster's cast at him is not built.
 */
/** Whether one of a spell's effects targets a unit (GetUsedTargetObjectType UNIT or UNIT_AND_DEST): Mirror Image's and Feign Death's test. */
const targetsUnits = (effects: readonly { effect: number }[]): boolean => effects.some((e) => e.effect !== 0 && !NON_UNIT_OBJECT_EFFECTS.has(e.effect));
/** Whether a boss keeps a cast of this spell at its target (SPELL_ATTR6_IGNORE_PHASE_SHIFT with a world boss' caster; SE l.5060–5068, SAE l.2988–2994). */
function bossKeepsAim(world: World, u: Unit, attributesEx: readonly number[]): boolean {
  if (((attributesEx[5] ?? 0) & IGNORE_PHASE_SHIFT) === 0) return false;
  const c = creatureOf(world, u);
  return c.worldBoss || (c.flagsExtra & DUNGEON_BOSS) !== 0;
}
/**
 * Feign Death's and Vanish's interrupts (HandleFeignDeath SAE l.2979–3009, EffectSanctuary SE l.4242–4272, the same code): every unfriendly unit
 * casting at `target` is interrupted (InterruptSpell without a school lock) when the spell targets units, unless it has
 * SPELL_ATTR6_IGNORE_PHASE_SHIFT and its caster is a boss. A module's cast is its `cast` (all of the room [I], visibility range there). A charmed raid
 * member's cast at him is not built (docs/GAPS.md).
 */
export function interruptCastsAt(world: World, target: Unit, at: number): void {
  for (const u of inWorld(world)) {
    if (u === target || !u.alive || u.kind === "player" || u.kind === "pet") continue;
    const cast = u.cast;
    if (!cast || cast.target !== target.id || (cast.started ?? at) > at || cast.until <= at) continue;
    const info = moduleCastOf(cast.spell);
    if (!bossKeepsAim(world, u, info.attributesEx) && targetsUnits(info.effects)) interruptModuleCast(world, u, target);
  }
}
function initializeImages(world: World, caster: Unit, rng: Rng): void {
  const images = controlledOf(world, caster).filter((u) => (u.ai.guardian as { entry?: number } | undefined)?.entry === NPC_MIRROR_IMAGE);
  if (images.length === 0) return;
  for (const u of inWorld(world)) {
    if (!u.alive || u.kind === "player" || u.kind === "pet") continue;
    if (casterState(u)?.casting?.target === caster.id) throw new Error(`${u.name}: a runner caster's cast at ${caster.name} retargeted to a Mirror Image (SE l.5054–5085) is not built`);
    const cast = u.cast;
    if (!cast || cast.target !== caster.id) continue;
    // A module cast without a record of its own (a Cult Adherent's Curse of Torpor 71237): its export's fields, as interruptCastsAt reads them.
    const record = recordOf(cast.spell) ?? (isModuleSpell(cast.spell) ? moduleSpellInfo(cast.spell) : isModuleCast(cast.spell) ? moduleCastOf(cast.spell) : undefined);
    if (!record) throw new Error(`${u.name}: its cast ${cast.spell} at ${caster.name}, without a record, retargeted to a Mirror Image (SE l.5060–5084) is not built`);
    if (((record.attributesEx[0] ?? 0) & CHANNELED_ATTRS) !== 0) continue;
    if (bossKeepsAim(world, u, record.attributesEx)) continue;
    if (targetsUnits(record.effects)) cast.target = images[range(rng, 0, images.length - 1)]!.id;
  }
}
/** TARGET_SRC_CASTER 22, TARGET_UNIT_SRC_AREA_ENTRY 7 (SharedDefines.h). */
const SRC_CASTER = 22, UNIT_SRC_AREA_ENTRY = 7;
/**
 * The implicit-target conditions (conditions SourceTypeOrReferenceId 13, CONDITION_SOURCE_TYPE_SPELL_IMPLICIT_TARGET) of the entry areas
 * built, by spell and effect mask (SourceGroup), read from acore_world 17 Dec 2026: Initialize Images 58836's effect 0 (mask 1): CONDITION_
 * OBJECT_ENTRY_GUID 31 (TYPEID_UNIT 3, entry 31216, the Mirror Image) and CONDITION_RELATION_TO 33 (ConditionValue1 1: the caster;
 * RELATION_OWNED_BY 3). Another spell's entry area is not built.
 */
const ENTRY_AREA_CONDITIONS: Readonly<Record<string, { entry: number; ownedByCaster: true }>> = { "58836:0": { entry: 31216, ownedByCaster: true } };
/** TARGET_DEST_CASTER 18 (SharedDefines.h). */
const DEST_CASTER_18 = 18;
/**
 * The entry areas at TARGET_DEST_CASTER 18 with TARGET_UNIT_DEST_AREA_ENTRY 8 (a radius above 0) that have no implicit-target conditions (the
 * conditions table holds no row of SourceTypeOrReferenceId 13 for them, read 17 Dec 2026), so TARGET_CHECK_ENTRY keeps every unit the searcher
 * finds (WorldObjectSpellTargetCheck S l.9392–9463: no _condSrcInfo, l.9455–9456), dead ones too (the grids hold dead creatures and players not
 * released: GetSearcherTypeMask S l.2137–2171) and their script filters them: Raise Dead 46584's effect 1 (spell_dk_raise_dead's RaiseDeadCheck).
 */
const UNCONDITIONED_ENTRY_AREAS: ReadonlySet<string> = new Set(["46584:1"]);
const isEntryAreaEffect = (spell: SpellInfo, e: EffectData): boolean =>
  (e.target === SRC_CASTER && e.targetB === UNIT_SRC_AREA_ENTRY && ENTRY_AREA_CONDITIONS[`${spell.id}:${e.i}`] !== undefined)
  || (e.target === DEST_CASTER_18 && e.targetB === UNIT_DEST_AREA_ENTRY && e.radius > 0 && UNCONDITIONED_ENTRY_AREAS.has(`${spell.id}:${e.i}`));
/**
 * The units of an entry area at the caster (SelectImplicitAreaTargets with TARGET_CHECK_ENTRY, WorldObjectSpellAreaTargetCheck S l.9488–9535):
 * within the effect's radius with SPELLMOD_RADIUS in the plane for a non-player (S l.9513–9517; a player-controlled caster adds a
 * non-player-controlled target's combat reach, l.9506–9511), meeting the conditions (a summon's entry, its owner the caster). By unit id [I:
 * the grid's order].
 */
function entryAreaUnits(world: World, caster: Unit, spell: SpellInfo, e: EffectData, ctx?: CastContext): Unit[] {
  const radius = applyModF(caster, spell, OP.RADIUS, e.radius, ctx);
  if (UNCONDITIONED_ENTRY_AREAS.has(`${spell.id}:${e.i}`)) {
    // At the caster's place (TARGET_DEST_CASTER): every unit in the world, alive or dead, within the radius (WorldObjectSpellAreaTargetCheck
    // S l.9488–9525: a player 3D, any other unit in the plane for TARGET_CHECK_ENTRY; a player-controlled caster adds a target's combat reach
    // when that target is not player-controlled). CanSeeOrDetect (SI l.1683–1684): every unit of the room is seen [I]. By unit id [I: the grid's order].
    if (caster.kind !== "player") throw new Error(`spell ${spell.id}: an entry area of a ${caster.kind} caster is not built`);
    return inWorld(world).filter((u) => {
      const playerControlled = u.kind === "player" || u.kind === "pet";
      const range = playerControlled ? radius : f(radius + f(u.combatReach));
      const dz = (u.z ?? 0) - (caster.z ?? 0);
      const dist = u.kind === "player" ? Math.hypot(u.pos.x - caster.pos.x, u.pos.y - caster.pos.y, dz) : Math.hypot(u.pos.x - caster.pos.x, u.pos.y - caster.pos.y);
      return dist <= range;
    });
  }
  const cond = ENTRY_AREA_CONDITIONS[`${spell.id}:${e.i}`]!;
  return inWorld(world).filter((u) => u.alive && (u.ai.summon as { entry?: number } | undefined)?.entry === cond.entry && u.owner === caster.id
    && u.kind !== "player" && Math.hypot(u.pos.x - caster.pos.x, u.pos.y - caster.pos.y) <= radius);
}
/** entryAreaUnits of a spell's effect by index (spell_dk_raise_dead's CheckCast runs the selection before the cast, DK l.2098–2107). */
export function entryAreaUnitsOf(world: World, caster: Unit, spell: SpellInfo, index: number): Unit[] {
  const e = spell.effects.find((x) => x.i === index);
  if (!e || !isEntryAreaEffect(spell, e)) throw new Error(`spell ${spell.id} effect ${index}: not an entry area`);
  return entryAreaUnits(world, caster, spell, e);
}
/** TARGET_DEST_TARGET_BACK (SharedDefines.h): a destination behind the explicit target, SpellImplicitTargetInfo's TARGET_DIR_BACK. */
const DEST_TARGET_BACK = 65;
export const EFFECTS_BUILT: Set<number> = new Set([MODIFY_THREAT_PERCENT, CREATE_ITEM, EFFECT.SCHOOL_DAMAGE, EFFECT.APPLY_AURA, EFFECT.ENERGIZE, EFFECT.ENERGIZE_PCT, EFFECT.POWER_BURN, EFFECT.TRIGGER_SPELL,
  EFFECT.WEAPON_DAMAGE_NOSCHOOL, EFFECT.WEAPON_PERCENT_DAMAGE, EFFECT.WEAPON_DAMAGE, EFFECT.NORMALIZED_WEAPON_DMG, EFFECT.HEAL, EFFECT.HEAL_PCT,
  EFFECT.PERSISTENT_AREA_AURA, EFFECT.ATTACK_ME, EFFECT.INTERRUPT_CAST, EFFECT.ACTIVATE_RUNE, EFFECT.DISPEL, EFFECT.HEAL_MAX_HEALTH, 142, 130,
  // SPELL_EFFECT_LEAP_BACK 138 (Disengage 781, S8a2 Task 14): at LAUNCH_TARGET (launchTargets, Spell::EffectLeapBack SE l.5311–5335).
  LEAP_BACK, 63,
  // SPELL_EFFECT_DISPEL_MECHANIC 108 (Tremor Totem's 8146, 24 Dec 2026): effectHit, dispel.ts effectDispelMechanic.
  108,
  // SPELL_EFFECT_ADD_COMBO_POINTS 80 (the rogues, 11 Dec 2026): effectHit and combo.ts.
  EFFECT.ADD_COMBO_POINTS,
  // SPELL_EFFECT_ADD_EXTRA_ATTACKS 19 (Hack and Slash 66923, 17 Dec 2026): effectHit, extraAttacks.ts.
  EFFECT.ADD_EXTRA_ATTACKS,
  // SPELL_EFFECT_HEALTH_LEECH 9 (the charmed warlock's Death Coil 47860, 17 Dec 2026): hitTarget (healthLeechDamage, leechHeal).
  EFFECT.HEALTH_LEECH,
  // SPELL_EFFECT_TELEPORT_UNITS 5 at TARGET_UNIT_CASTER with TARGET_DEST_TARGET_BACK (Killing Spree's 57840, 17 Dec 2026) and
  // SPELL_EFFECT_FORCE_DESELECT 93 (Killing Spree's 61851): effectHit.
  TELEPORT_UNITS, FORCE_DESELECT,
  // SPELL_EFFECT_SANCTUARY 79 (Vanish 26889, 17 Dec 2026): effectHit, stealth.ts sanctuary.
  SANCTUARY,
  // SPELL_EFFECT_CHARGE 96 (the warriors' Charge, Intercept, Intervene, 17 Dec 2026): at LAUNCH_TARGET (launchTargets, charge.ts chargeTo).
  CHARGE_EFFECT]);
/** SPELL_EFFECT_DISPEL_MECHANIC (SharedDefines.h). */
const DISPEL_MECHANIC = 108;
/** SPELL_EFFECT_REDIRECT_THREAT (SharedDefines.h). */
const REDIRECT_THREAT_EFFECT = 130;
/** SPELL_EFFECT_THREAT (SharedDefines.h). */
const THREAT_EFFECT = 63;
/** SPELL_EFFECT_TRIGGER_SPELL_WITH_VALUE (SharedDefines.h): Spell::EffectTriggerSpell with the effect's value as the trigger's base points 0–2 (SE l.963–971). */
const TRIGGER_SPELL_WITH_VALUE = 142;
/** The effects Spell::EffectTriggerSpell handles (SE l.808): TRIGGER_SPELL 64 and TRIGGER_SPELL_WITH_VALUE 142. */
export const isTriggerEffect = (e: EffectData): boolean => e.effect === EFFECT.TRIGGER_SPELL || e.effect === TRIGGER_SPELL_WITH_VALUE;
/** Revitalize's mana (EffectEnergize's case, SE l.2029–2030); the ids of EffectEnergize's other cases (SE l.2010–2037), not built. */
const REVITALIZE_MANA = 48542, ENERGIZE_BY_ID: ReadonlySet<number> = new Set([9512, 24571, 24532, 71132]);
/** EffectEnergize's percent of GetCreateMana (SE l.2024–2028): Judgements of the Wise 31930, Improved Stormstrike 63375, Glyph of Seal of Command 68082. */
const CREATE_MANA_PCT: ReadonlySet<number> = new Set([31930, 63375, 68082]);
/** SPELL_AURA_PERIODIC_HEAL 8 (S3a1): auras.ts periodicOf, heal.ts healTick. SPELL_AURA_PERIODIC_ENERGIZE 24 (S3a1 Task 7): tick's energize. */
const PERIODIC_HEAL = 8, PERIODIC_ENERGIZE = 24;
/** SPELL_AURA_PERIODIC_DUMMY 226 (SpellAuraDefines.h); GAMEOBJECT_TYPE_GENERIC 5 (SharedDefines.h). */
const PERIODIC_DUMMY = 226, GAMEOBJECT_TYPE_GENERIC = 5;
/**
 * PERIODIC_DUMMY effects without a script whose tick does nothing (HandlePeriodicDummyAuraTick SAE l.5975–6033: SPELLFAMILY_HUNTER and
 * _DEATHKNIGHT cases only): Force of Nature 33831's effect 1 on the destination's enemies (SPELLFAMILY_DRUID; no spell_script_names row).
 */
// Summon Gargoyle 49206's effect 1 on the gargoyle's target (SPELLFAMILY_DEATHKNIGHT, SpellIconID 1577: none of Hysteria 49016 or the icons
// 3041, 22, 2622 of the death knight's case, SAE l.6005–6026; spell_dk_summon_gargoyle hooks only the destination, DK l.480–496; 17 Dec 2026).
const PERIODIC_DUMMY_NO_TICK: ReadonlySet<string> = new Set(["33831:1", "49206:1"]);
/** HandlePeriodicDummyAuraTick's Explosive Shot case (SAE l.5979–5986): SPELLFAMILY_HUNTER 9 with family flags [1] 0x80000000. */
const isExplosiveShotDummy = (spell: SpellInfo): boolean => spell.family === 9 && (spell.familyFlags[1]! & 0x80000000) !== 0;
/** SPELL_AURA_REDUCE_PUSHBACK 149 (SpellAuraDefines.h l.212). */
const REDUCE_PUSHBACK = 149;
/** SPELL_ATTR7_ONLY_IN_SPELLBOOK_UNTIL_LEARNED (SharedDefines.h l.645): lets an energize fill a power that is not the holder's active one. */
const ONLY_IN_SPELLBOOK_UNTIL_LEARNED = { ex: 7, bit: 0x00010000 };
/**
 * The aura types an applied aura may have; each is read where its rule is: the periodic kinds in tick, MOD_DAMAGE_DONE
 * in damage.ts spellPowerShare, MOD_CASTING_SPEED_NOT_STACK in castSpeedOf, MOD_DAMAGE_PERCENT_DONE in pctDone.
 * MOD_HEALING_DONE is read by nobody until healing (S4); it changes no damage.
 * MOD_MELEE_HASTE 138 (S2a2): swing.ts attackSpeedOf reads it on a runner melee unit (Icy Talons' 58578); on a creature
 * (Frost Fever's slow) nobody reads it: the boss modules' swings do not (an open point for the boss debuffs stage).
 * MOD_RANGED_HASTE 140 (Frost Fever's): the runner has no ranged swing, so nobody reads it.
 * MOD_TAUNT 11 (S2a2, Dark Command): combat.ts victim reads it.
 * MOD_RATING 189 (S2a2, the relic's Precognition 71229): held, only of the defence, dodge, parry and block ratings
 * (AVOIDANCE_RATINGS, checkEffects), which only combat.ts rollMelee would read in a fight, from the sheet: its guard
 * throws while one is held (S2c's exact chances read them). The sheet holds the passive ratings.
 * MOD_RATING of crit and haste (HELD_RATINGS; Deathbringer's Will's 71491, 71492, S12a2 Task 10): folded into the sheet by
 * character/held.ts.
 * TRANSFORM 56 (Deathbringer's Will's buffs, S12a2 Task 10): HandleAuraTransform (SAE l.2311) changes the display only: display-only
 * on the server too, so held and inert in the engine, not built behaviour [Fable, 6 Dec 2026, Q2].
 * S2a2's defensives (Task 11):
 * - MOD_INCREASE_HEALTH 34 (Vampiric Blood): auras.ts applyAura and combat.ts removeAuraEntry (HandleAuraModIncreaseHealth
 *   SAE l.4484–4509);
 * - MOD_HEALING_PCT 118 (Vampiric Blood): heal.ts healingTaken;
 * - MOD_DAMAGE_PERCENT_TAKEN 87 (Icebound Fortitude, Blade Barrier's 64859): damage.ts damageTaken, melee.ts meleeDamageTaken;
 *   the models' damage (combat.ts dealDamage) refuses a unit holding one (takenModifier, until S2c);
 * - MECHANIC_IMMUNITY 77 (Icebound Fortitude's stun immunity): held; nothing in the runner stuns, and the boss modules' stuns do
 *   not read it (an open point);
 * - MOD_THREAT 10 and MOD_BASE_RESISTANCE_PCT 142 (Frost Presence's record): its cast refreshes the sheet's aura (hitTarget), so
 *   they never apply from the runner; the sheet holds them.
 * CONVERT_RUNE 249 (S2a3, Blood Tap): auras.ts applyAura and combat.ts removeAuraEntry (SAE l.5798–5830).
 * MOD_STAT 29 (S2c1 Task 8, the ICC 10 tank trinket's Invigorated 71575): of stamina only (misc 2), the maximum health
 * (stamina.ts, HandleAuraModStat SAE l.4225–4255 → UpdateMaxHealth SS l.313–324); another stat is an error (checkEffects).
 * REDUCE_PUSHBACK 149 (S3a2 Task 14, Barkskin's effect 0): held, read by nobody: the runner has no spell pushback (Spell::Delayed and
 * DelayedChannel, S l.8120–8210, are not built), so the reduction has nothing to reduce (an open point, S3a2 Task 20).
 * PROC_TRIGGER_SPELL 42 (S3a2 Task 14, Barkskin's effect 2): the proc system's (procs.ts); its generated entry's chance 0 (DBC procChance
 * 0, SM l.2324) never procs.
 * MOD_POWER_REGEN 85 (S3a2 Task 19, the Coliseum trinket's Energized 67696): runner.ts regenerate, of mana (misc POWER_MANA) on a mana
 * unit (Player::UpdateManaRegen, StatSystem.cpp l.954); of runic power runes.ts; another power is an error (checkEffects).
 * MOD_SPELL_CRIT_CHANCE 57 (S5b Task 27, Focus Magic's 54648 on the mage): rolls.ts spellCritChance's held sum (U l.8918–8930).
 * The paladin's judgement debuffs on a creature (S6a Task 4):
 * - MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE 197 (Heart of the Crusader 54499): rolls.ts and melee.ts read it on the victim;
 * - PREVENTS_FLEEING 92 and USE_NORMAL_MOVEMENT_SPEED 191 (Judgement of Justice 20184): held, read by nobody: no boss module flees or
 *   moves faster than its normal speed (an open point for a module that would);
 * - MOD_ATTACK_POWER 99 (Vindication 26017, −574 from a level-80 paladin): on a creature creature.ts creatureAttackPower lowers its swings
 *   (13 Dec 2026, replacing Fable's decision 6 of 2 Dec); on a runner it would change the weapon's numbers, which melee.ts
 *   checkHeldMeleeStats refuses.
 * The held auras that move a runner's sheet (S6a Tasks 2 and 5: Holy Shield, Redoubt's 20132, Deliverance): MOD_BLOCK_PERCENT 51,
 * MOD_DODGE_PERCENT 49, MOD_PARRY_PERCENT 47, MOD_SHIELD_BLOCKVALUE 158 and _PCT 150, character/held.ts on a runner; on a creature melee.ts
 * blockOf, dodgeOf, parryOf read the percents. PROC_TRIGGER_DAMAGE 43 (Holy Shield's effect 1): procs.ts defaultProc.
 * MOD_DECREASE_SPEED 33 (Avenger's Shield's daze, S6a Task 7): movement.ts pace on a creature (the strongest slow, U l.11092–11095); on a
 * player (Cone of Cold 42931, charmed runners Task 11), the same pace moves him, and castable.ts leewayRadius reads it.
 * MOD_STUN 12 (Holy Wrath's, S6a Task 7): the bosses are immune to MECHANIC_STUN (their creature_immunities: the effect leaves the target's
 * mask, AddUnitTarget S l.2414–2416); a stun lands on a player (stunOrRootHeld), the inert dummy, Saurfang's Blood Beasts and Deathwhisper's
 * cultists (spells/creatureControl.ts); on another creature it is not built (auras.ts applyAura: a stunned unit's AI and swings).
 * MOD_SILENCE 27 (Shield of the Templar's 63529, S6a Task 11; Silencing Shot's 34490, S8a2 Task 12): the bosses are immune to
 * MECHANIC_SILENCE; a silence that lands on a module unit interrupts its cast of PreventionType SILENCE and refuses the next while held
 * (HandleAuraModSilence SAE l.3167–3194, CheckCasterAuras S l.7222–7223: creature.ts silenceApplied, moduleCastRefusal); on a player or a pet it
 * is not built.
 * SCHOOL_ABSORB 69 held (S6a Task 10, Sacred Shield's 58597): absorb.ts absorbDamage, with its amount counted down. SPLIT_DAMAGE_PCT 81 (Divine
 * Sacrifice's party application): absorb.ts absorbDamage's split part, on a runner victim and on a model victim's damage after its taken step
 * (combat.ts dealDamage, melee.ts creatureSwing and creatureSpellStrike; S6c1 Task 9b; one function since S7a1 Task 2 [Fable, 6 Dec 2026, Q1]).
 * MOD_HEALING_RECEIVED 283 (Grace 47930, S7a1 Task 7): heal.ts healingTaken reads it from the healing caster on its class mask (U
 * l.9578–9584), for a runner healer's heals at runner and model targets alike.
 * RAID_PROC_FROM_CHARGE_WITH_VALUE 225 (Prayer of Mending's 48111, S7a2 Task 2): procs.ts defaultProc (SAE l.7044–7090).
 * MOD_DISPEL_RESIST 235 (Pain Suppression's +65 %, S7a2 Task 3): dispel.ts dispelChance reads it for an offensive dispel (Aura::CalcDispelChance SA l.1255–1274).
 * MOD_POWER_COST_SCHOOL_PCT 72 (Power Infusion's −20 %, S7a2 Task 4): read by damage.ts powerCostOf (HandleModPowerCostPCT SAE l.5108–5118 →
 * CalcPowerCost's multiplier); on a model held and inert, as its MOD_CASTING_SPEED_NOT_STACK: a model's output reads no haste or cost
 * (S5 Q3) [Fable, 6 Dec 2026, Q2].
 * MOD_INCREASE_ENERGY_PERCENT 132 (Hymn of Hope's +20 %, S7a2 Task 7): of mana (misc POWER_MANA) on a runner, character/held.ts (the sheet's
 * maximum mana at TOTAL_PCT, HandleAuraModIncreaseEnergyPercent SAE l.4554–4580); of another power not built (checkEffects).
 * MOD_RESISTANCE 22 (Inner Fire's armour, S7a2 Task 10): of armour (misc 1) on a runner, character/held.ts (the sheet's armour at TOTAL_VALUE,
 * HandleAuraModResistance SAE l.4127–4143); another school not built (checkEffects).
 * MOD_RESISTANCE_PCT 101 and MOD_TOTAL_STAT_PERCENTAGE 137 (Unbreakable Armor 51271, S12a2 Task 1): held.ts folds them, of armour (the
 * sheet's armour at TOTAL_PCT, HandleModResistancePercent SAE l.4166–4186) and of one stat other than stamina (the stat's TOTAL_PCT,
 * HandleModTotalPercentStat SAE l.4366–4400); another school, stamina or all stats not built (checkEffects).
 */
export const AURAS_BUILT: Set<number> = new Set([53 /* PERIODIC_LEECH, Devouring Plague: leechTick */, 227 /* PERIODIC_TRIGGER_SPELL_WITH_VALUE, Mind Flay: tick */, 28 /* REFLECT_SPELLS: held, its roll an error (rollHit, taken.ts) */, 74 /* REFLECT_SPELLS_SCHOOL: the same; a 0 % one rolls nothing (taken.ts; the mage's wards) */, AURA.MOD_POWER_REGEN_PERCENT /* of energy and mana only (checkEffects) */,
  AURA.MOD_EXPERTISE /* held: character/held.ts folds it into the sheet (Seal of Vengeance 31801) */,
  AURA.MOD_CONFUSE /* 5: on the inert dummy, a player (auras.ts applyAura; confuseHeld, movement.ts confused move) and Deathwhisper's cultists (spells/creatureControl.ts); mods.ts isControlled reads it (Blind 2094, Polymorph 12826, 17 Dec 2026) */,
  308 /* MOD_CRIT_CHANCE_FOR_CASTER on the victim: rolls.ts and melee.ts read it, by caster only (U l.3671–3674, l.9185–9189; Freezing Trap Effect 14309) */,
  16 /* MOD_STEALTH: held, read by stealth.ts (CheckCast's ONLY_STEALTHED, the hit's and the proc's removal), its apply stealthApplied (Stealth 1784, Vanish 26888) */,
  AURA.MELEE_SLOW /* 193: swing.ts attackSpeedOf and damage.ts castSpeedOf (Judgements of the Pure 54153) */,
  275 /* MOD_IGNORE_SHAPESHIFT: held, castable.ts planCast's form check (S l.5948–5955; Shadow Dance 51713, 17 Dec 2026) */,
  256 /* NO_REAGENT_USE: held, items.ts canNoReagentCast (Decimation 63167 on Soul Fire; 18 Dec 2026) */,
  148 /* RETAIN_COMBO_POINTS: combo.ts (ClearComboPoints, the finish phase, HandleAuraRetainComboPoints's expiry; Premeditation 14183, 17 Dec 2026) */,
  AURA.MOD_DAMAGE_TAKEN /* 14: melee.ts meleeDamageTaken (MeleeDamageBonusTaken U l.10162) and damage.ts spellBaseDamageBonusTaken (U l.8881–8890); its charges the proc system's (Hemorrhage 48660, 17 Dec 2026) */,
  194 /* MOD_TARGET_ABSORB_SCHOOL: an error only against a victim's SCHOOL_ABSORB (absorb.ts) */,
  269 /* MOD_IGNORE_TARGET_RESIST_MODIFIERS: melee.ts ignoreTargetResistModifiers (Sanctified Wrath 57318) */,
  136 /* MOD_HEALING_DONE_PERCENT: held, read by heal.ts pctHealingDone and the healing taken's cap (Avenging Wrath 31884) */,
  AURA.MOD_CRIT_DAMAGE_BONUS /* held: read by every crit (damage.ts, melee.ts; Prey on the Weak 58670) */,
  186 /* MOD_ATTACKER_SPELL_HIT_CHANCE: the runner's spell hit roll (rolls.ts); a module's spell at a holder an error (taken.ts) */,
  185 /* MOD_ATTACKER_RANGED_HIT_CHANCE: the ranged miss roll's (melee.ts meleeOutcome; Evasion 26669) */,
  AURA.MOD_WEAPON_CRIT_PERCENT /* 52 held, without an item requirement (checkEffects): melee.ts playerCritPercentage (Elemental Devastation 29178) */,
  267 /* MOD_IMMUNE_AURA_APPLY_SCHOOL: held, read by immunity.ts refusesHarmful (Anti-Magic Shell 48707) */,
  284 /* LINKED: specificMods.ts (Ebon Plague 51735, Crypt Fever 50510) */,
  272 /* IGNORE_MELEE_RESET: swing.ts resetSwingOnCast (Maelstrom Weapon 53817) */,
  AURA.MOD_MECHANIC_DAMAGE_TAKEN_PERCENT /* 255 on the victim: damage.ts damageTaken, melee.ts meleeDamageTaken (Mangle 48566) */,
  229 /* MOD_AOE_DAMAGE_AVOIDANCE: a module's area damage at a runner (aoe.ts moduleAoeAtPet), the runner's own areas (cast.ts aoeDamageReduction) */, AURA.PERIODIC_DAMAGE, AURA.DUMMY, AURA.ADD_FLAT_MODIFIER, AURA.ADD_PCT_MODIFIER, AURA.MOD_ATTACKER_SPELL_CRIT_CHANCE,
  AURA.MOD_DAMAGE_DONE, AURA.OBS_MOD_HEALTH, AURA.OBS_MOD_POWER, AURA.PERIODIC_TRIGGER_SPELL, AURA.MOD_CASTING_SPEED_NOT_STACK, AURA.MOD_DAMAGE_PERCENT_DONE,
  AURA.MOD_HEALING_DONE, 138, 140, MOD_TAUNT, AURA.MOD_RATING, 56, AURA.MOD_INCREASE_HEALTH, 118, AURA.MOD_DAMAGE_PERCENT_TAKEN, 77, AURA.MOD_THREAT,
  AURA.MOD_BASE_RESISTANCE_PCT, AURA.CONVERT_RUNE, AURA.MOD_STAT, PERIODIC_HEAL, PERIODIC_ENERGIZE, REDUCE_PUSHBACK, AURA.PROC_TRIGGER_SPELL, AURA.MOD_POWER_REGEN,
  AURA.MOD_SPELL_CRIT_CHANCE, AURA.MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE, 92, 191, 99,
  // INTERRUPT_REGEN 94: read by runes.ts regenRunicPower for rage and runic power (P l.1934, l.1953), HandleNoImmediateEffect (SAE l.159).
  94,
  AURA.MOD_BLOCK_PERCENT, AURA.MOD_DODGE_PERCENT, AURA.MOD_PARRY_PERCENT, AURA.MOD_SHIELD_BLOCKVALUE, AURA.MOD_SHIELD_BLOCKVALUE_PCT, 43, 33, 12, AURA.SCHOOL_ABSORB, 81, 27, 283, 225, 235, AURA.MOD_POWER_COST_SCHOOL_PCT,
  AURA.MOD_INCREASE_ENERGY_PERCENT, AURA.MOD_RESISTANCE,
  // held.ts folds them, S12a2 Task 1.
  AURA.MOD_RESISTANCE_PCT, AURA.MOD_TOTAL_STAT_PERCENTAGE,
  // MOD_DAMAGE_FROM_CASTER 271 (Frost Vulnerability 51714, S12a2 Task 5; Serpent Sting's effect 1, base 0, S8a1 Task 8): HandleNoImmediateEffect
  // (SAE l.336); read at the victim from this caster on the spell's family and class mask by damage.ts damageTaken (SpellDamageBonusTaken
  // U l.8725–8733) and melee.ts meleeDamageTaken (MeleeDamageBonusTaken U l.10175–10182).
  AURA.MOD_DAMAGE_FROM_CASTER, AURA.MOD_SPELL_DAMAGE_OF_STAT_PERCENT, AURA.MOD_SPELL_HEALING_OF_STAT_PERCENT, 86, 216, 75, // Channel death item, casting speed, language (Tongues).
  // Hunter's Mark 53338 (S8a1 Task 9): MOD_STALKED 68, the hunter's tracking state, which Marked for Death reads (melee.ts markedForDeath:
  // U l.10096–10106, l.8379–8388); RANGED_ATTACK_POWER_ATTACKER_BONUS 127, read on the victim by a ranged attacker (melee.ts meleeDamageDone
  // U l.9993–9999, damage.ts damageDone U l.8661–8676).
  AURA.MOD_STALKED, AURA.RANGED_ATTACK_POWER_ATTACKER_BONUS,
  // SPELL_AURA_ABILITY_CONSUME_NO_AMMO 274 (Lock and Load's 56453, the Survival Hunter 17 Dec 2026): HandleNoImmediateEffect, read only by
  // Spell::TakeAmmo; a premade's ammunition is never consumed (Gear.ts AMMO [Fable, 6 Dec 2026, S8 Q14]).
  274,
  // SPELL_AURA_INITIALIZE_IMAGES 279 (Initialize Images 58836 on the Mirror Images, the guardians 17 Dec 2026): HandleNoImmediateEffect (SAE
  // l.344), and no server code reads it.
  279,
  // Charmed runners Task 1: SPELL_AURA_AOE_CHARM 177 (HandleCharmConvert SAE l.3787–3799 → Unit::SetCharmedBy) is the charm state, which
  // the engine keeps as the boss module's charms (bots.ts charmed, friendly.ts charmerOf) and its start and end (charmAi.ts, auraHooks); its
  // handler has nothing else to do here. SPELL_AURA_MOD_SCALE 61 (73261's +100 % size): a player's object scale, his combat reach and
  // bounding radius with it (spells/scale.ts, Player::SetObjectScale Player.h l.1100–1105; charmed runners Task 6, correcting Task 1).
  AURA.AOE_CHARM, AURA.MOD_SCALE,
  // MOD_INCREASE_HEALTH_PERCENT 133 (the ICC zone buff, src/engine/iccBuff.ts, 17 Dec 2026): folded by character/held.ts on a runner
  // (HandleAuraModIncreaseHealthPercent SAE l.4583–4605, the health percent kept) and by petSheet.ts on a pet.
  AURA.MOD_INCREASE_HEALTH_PERCENT,
  // MOD_INCREASE_HEALTH_2 230 (Commanding Shout 47440, the Imp's Blood Pact 47982; the kits' gaps, 18 Dec 2026): HandleAuraModIncreaseMaxHealth
  // (SAE l.4511–4532) by stamina.ts updateMaxHealth2 and reapplyMaxHealth2 on a unit, petSheet.ts's fold on a pet.
  AURA.MOD_INCREASE_HEALTH_2,
  // MOD_RANGED_ATTACK_POWER 124 (Aspect of the Dragonhawk 61847 held, S8a1 Task 10): folded by character/held.ts (SAE l.4932–4943). MOD_RANGED_HASTE
  // 140 (above) is read by the ranged timer (swing.ts attackSpeedOf) and the ranged cast time (damage.ts castTimeOf) too (Quick Shots 6150).
  AURA.MOD_RANGED_ATTACK_POWER,
  // Track Undead 19884 held (S8a1 Task 15): TRACK_CREATURES 44 is inert here (HandleAuraTrackCreatures SAE: the client's minimap tracking,
  // PLAYER_TRACK_CREATURES), and MOD_DAMAGE_DONE_VERSUS 168 is read by melee.ts meleeDamageDone (MeleeDamageBonusDone U l.10046–10050) and
  // damage.ts pctDone (SpellDamageBonusDone U l.8261–8265) against the victim's creature type mask.
  44, AURA.MOD_DAMAGE_DONE_VERSUS,
  // The wolf's autocasts (S8a2 Task 7): MOD_INCREASE_SPEED 31 (Dash 61684) is read by movement.ts pace (Unit::UpdateSpeed U l.11197–11280:
  // the largest positive, AddPct); MOD_ATTACK_POWER_PCT 166 and MOD_RANGED_ATTACK_POWER_PCT 167 (Rabid Power 53403, Call of the Wild 53434)
  // are folded by character/held.ts on a player and petSheet.ts on a pet.
  31, AURA.MOD_ATTACK_POWER_PCT, AURA.MOD_RANGED_ATTACK_POWER_PCT,
  // MOD_ATTACK_POWER_OF_STAT_PERCENT 268 and MOD_RANGED_ATTACK_POWER_OF_STAT_PERCENT 212 (Expose Weakness's 34501, the Survival Hunter
  // 17 Dec 2026): folded by character/held.ts (HandleAuraModAttackPowerOfStatPercent SAE l.4994–5009, HandleAuraModRangedAttackPowerOfStatPercent
  // l.4982–4992: UpdateAttackPowerAndDamage, the ranged one for a class that is not a wand user).
  AURA.MOD_ATTACK_POWER_OF_STAT_PERCENT, AURA.MOD_RANGED_ATTACK_POWER_OF_STAT_PERCENT,
  // Deterrence 19263 (S8a2 Task 14): MOD_PARRY_PERCENT 47 (above) folded by character/held.ts; MOD_PACIFY 25 read by castable.ts (CheckCasterAuras
  // S l.7220–7225, creature.ts isPacified); DEFLECT_SPELLS 287 read by the hit rolls only (U l.3404–3418, O l.3668–3675): no runner spell rolls at
  // a player, and a module's hit at its holder is refused (taken.ts moduleDamage). Feign Death 5384's FEIGN_DEATH 66: auras.ts feignDeathApplied.
  25, 287, 66,
  // Dispersion 47585 (the Shadow Priest, 11 Dec 2026): MOD_PACIFY_SILENCE 60 read by castable.ts (CheckCasterAuras S l.7220–7225, creature.ts
  // isSilenced and isPacified, as 25 and 27); a caster runner does not swing, so the pacified melee is not met.
  60,
  // Fade 586: MOD_TOTAL_THREAT 103, the threat references' temporary modifier (combat.ts updateMyTempModifiers, threatValue).
  103,
  // Spirit Tap 15271: MOD_MANA_REGEN_INTERRUPT 134 held, runner.ts regenerate (UpdateManaRegen SS l.962–967).
  AURA.MOD_MANA_REGEN_INTERRUPT,
  // S8a2 Task 15: Viper Sting 3034's PERIODIC_MANA_LEECH 64 (tick below); Scorpid Sting 3043's MOD_HIT_CHANCE 54 at a creature, read by melee.ts
  // creatureTable's miss (MeleeSpellMissChance U l.14984–14986, the creature's m_modMeleeHitChance); Chimera Shot - Scorpid 53359's MOD_DISARM 67:
  // the trained bosses are immune, a landing one is auras.ts's error [Q 8].
  64, AURA.MOD_HIT_CHANCE, 67,
  // MOD_FEAR 7 on a player (charmed runners Task 8: Psychic Scream 10890 from a charmed priest): HandleModFear (SAE) → SetControlled(FLEEING):
  // fearHeld below; on a creature whose AI asks its control state (Deathwhisper's cultists) spells/creatureControl.ts; on another creature not
  // built (auras.ts applyAura).
  AURA.MOD_FEAR,
  // MOD_ROOT 26 on a player (charmed runners Task 11: Entangling Roots 53308 from a charmed druid): HandleAuraModRoot (SAE) → SetControlled(ROOT):
  // stunOrRootHeld below; on Saurfang's Blood Beasts the same; on Deathwhisper's cultists spells/creatureControl.ts; on another creature not built.
  AURA.MOD_ROOT,
  // SCHOOL_IMMUNITY 39 on a player (charmed runners Task 11: Ice Block 45438, Cyclone 33786): HandleAuraModSchoolImmunity (SAE l.4012–4065),
  // auras.ts schoolImmunityApplied; read by immunity.ts at every hit, tick and swing; on a creature not built (immunity.ts templateOf).
  AURA.SCHOOL_IMMUNITY,
  // The shamans' full kits (17 Dec 2026): MOD_MELEE_RANGED_HASTE 192 (Heroism 32182 cast from the bar), HandleModMeleeRangedSpeedPct (SAE
  // l.4794–4804): read held by swing.ts attackSpeedOf on every hand of a player or a pet, and by creature.ts on a creature; a model's output
  // reads no haste (held and inert, as Power Infusion's, S5 Q3).
  AURA.MOD_MELEE_RANGED_HASTE,
  // MOD_SHAPESHIFT 36 held in the fight (Ghost Wolf 2645, the shamans' charm fast-run slot, 17 Dec 2026): AuraEffect::HandleAuraModShapeshift
  // (SAE l.2009–2290) → SetShapeshiftForm, which character/held.ts folds into the holder's sheet (its form: CheckShapeshift, the form passives
  // of HandleShapeshiftBoosts SAE l.1368–1650); of FORM_GHOSTWOLF 16 alone (checkEffects). A spec form's is the sheet's (FORM_RECASTS).
  AURA.MOD_SHAPESHIFT,
  // Killing Spree (the Combat Rogue, 17 Dec 2026): ALLOW_ONLY_ABILITY 263 (51690's effect 2) read by castable.ts planCast (CheckCast S l.5896–5899);
  // MECHANIC_IMMUNITY_MASK 147 (61851's effect 1, mechanics 1733) held on the rogue: a player's mechanic immunity is the runner's open point, as
  // Icebound Fortitude's MECHANIC_IMMUNITY 77 (immunity.ts header); on a creature an error (immunity.ts templateOf).
  263, 147,
  // Spirit of Redemption (the Holy Priest, 17 Dec 2026; spells/spiritOfRedemption.ts): WATER_BREATHING 82 of 27827 (HandleAuraWaterBreathing
  // SAE: a flag the breath timer reads, which is not built: held and inert); MOD_UNATTACKABLE 93 of 27792 (combat.ts isUnattackable);
  // SPIRIT_OF_REDEMPTION 176 of 27795 (spiritOfRedemption.ts); DAMAGE_IMMUNITY 40 of 62371 on a player (immunity.ts damageImmunitiesOf; on a
  // creature an error, immunity.ts templateOf).
  82, 93, 176, 40,
  // ABILITY_IGNORE_AURASTATE 262 (the Arms Warrior, 17 Dec 2026: Taste for Blood 60503, Sudden Death 52437, Juggernaut 64976's effect 0): read
  // by Unit::HasAuraState's callers (hasHealthless20State; castable.ts hasEnrageState, the NOT_IN_COMBAT lift, the combo points; the others throw).
  262]);

/**
 * The DUMMY effects whose Spell::EffectDummy (SE l.691–806) does nothing, by "spell:index", each checked: no case of its family
 * (l.701–772), no spell_pet_auras row (l.776–781), no spell_scripts row (l.785–786), and no OnDummyEffect of its target
 * (l.792–795):
 * - Blade Barrier's 64859 effect 1 (family 15, TARGET_UNIT_CASTER; the DB rows checked 23 Nov 2026).
 * - 47804 Rune Test Spell's effect 0 (family 15 flags [0x4000, 0, 0], TARGET_UNIT_CASTER; its effects 1 and 2 SIC l.778–784
 *   removes; the DB rows checked 24 Nov 2026, spell_script_names none).
 * - Pestilence 50842's effect 0 (family 15, TARGET_UNIT_TARGET_ENEMY: no case; no spell_pet_auras or spell_scripts row, its
 *   spell_script_names row hooks effect 2 only; no AzerothCore creature script has an OnDummyEffect, read 24 Nov 2026) and its
 *   effect 1 (a destination, TARGET_DEST_CASTER_FRONT 47: EffectDummy returns outside HIT_TARGET without a unit, SE l.694–698).
 * - Righteous Defense's trigger 31980 effect 0 (spell_dbc only: family 0, DUMMY at TARGET_SRC_CASTER 22 with TARGET_UNIT_SRC_AREA_ENEMY 15,
 *   radius 100; no EffectDummy case, no spell_scripts, spell_script_names or spell_pet_auras row, read 6 Dec 2026; S6a Task 8).
 * - Prayer of Mending's visual 41637 effect 0 (family 0, DUMMY at TARGET_UNIT_TARGET_ANY 25, a missile at speed 40: no generic case for its id,
 *   SE l.705–736; no spell_scripts, spell_script_names or spell_pet_auras row, read 6 Dec 2026; its targets are raid players, never a creature
 *   for OnDummyEffect; S7a2 Task 2).
 * - Obliterate 51425 effect 2 (DUMMY 25 at TARGET_UNIT_TARGET_ENEMY 6): EffectDummy (SE l.691–806) has no Death Knight case, and no
 *   spell_scripts or spell_script_names row names it (read 6 Dec 2026); EffectWeaponDmg reads its base points for the disease bonus
 *   (SE l.3751, melee.ts obliterateDiseasePct; S12a1 Task 2).
 * - The off-hand Obliterate 66974 effect 2 (Threat of Thassarian's, the same DUMMY 25 at 6 and family flag 0x20000 in [1]): no EffectDummy case,
 *   no spell_scripts or spell_script_names row for 66974 or its chain 66198 (read 6 Dec 2026); EffectWeaponDmg's Obliterate branch reads it
 *   as it reads 51425's (SE l.3741–3757; S12a1 Task 4).
 * - The off-hand Death Strike 66953 effect 2 (DUMMY 3 at 6, Threat of Thassarian's): the main hand's heal is spell_dk_death_strike's, named only
 *   for the chain -49998 (spell_script_names base l.84); no row names 66953 or its chain 66188, and EffectDummy has no case for it (read
 *   6 Dec 2026), so the off-hand strike heals nothing (S12a1 Task 4). The Frost kit casts no Death Strike; the script's cast list holds it.
 * - Howling Blast 51411 effect 0 (DUMMY 150 at TARGET_UNIT_TARGET_ENEMY 6): no handler in SpellEffects or spell_dk.cpp (a grep of 51411 and
 *   SPELL_DK_HOWLING_BLAST finds only Rime's cooldown reset of the chain 49184, DK l.2742), no spell_scripts or spell_script_names row for
 *   51411 or 49184 (read 6 Dec 2026; S12a1 Task 6).
 * - Advantage 70657 effect 1 (DUMMY 6 at TARGET_UNIT_CASTER, the tooltip's number): EffectDummy has no case for it, and a grep of 70657 in
 *   the server's source finds only the enum SPELL_DK_ADVANTAGE_T10_4P_MELEE, read by the T10 4P's Validate (DK l.91, l.1016; read 6 Dec 2026;
 *   S12a2 Task 7).
 * - Steady Shot 49052 effect 1 (DUMMY 175, no implicit target: it hits nobody, cast.ts hasNoTarget): EffectSchoolDMG reads its value for a
 *   dazed target (SE l.611–612); no EffectDummy case, no script in spell_hunter.cpp or spell_script_names for 49052 or its first rank 56641
 *   (a grep of both, 6 Dec 2026; S8a1 Task 4).
 * - Divine Storm 53385 effects 0 and 1 (DUMMY at the caster): no EffectDummy case (SE's paladin cases name 53385 only in EffectWeaponDmg,
 *   l.3663); spell_pal_divine_storm reads effect 1's value (PAL l.660–664) (the Retribution Paladin, 11 Dec 2026).
 * - Holiness 70757 effect 1 (DUMMY at the caster; the T10 Holy 4P's proc): a grep of 70757 and 70756 in the server's source and in
 *   spell_script_names finds nothing (11 Dec 2026, the Holy Paladin): no handler.
 */
const DUMMY_NO_EFFECT: ReadonlySet<string> = new Set(["53385:0", "53385:1", "70757:1", "64859:1", "47804:0", "61384:0", "50842:0", "50842:1", "31980:0", "41637:0", "51425:2", "66974:2", "66953:2", "51411:0", "70657:1",
  "49052:1", "37826:0", "46968:2",
  // Judgement of Righteousness 20187 effect 2 (DUMMY without an implicit target, the tooltip's number; 17 Dec 2026): EffectDummy's paladin
  // cases are Hammer of the Righteous's flags and Righteous Defense 31789 (SE l.641, l.739–766), no spell_script_names row for 20187.
  "20187:2",
  // The rogue's finishers' DUMMY (EffectDummy's rogue case is Hunger for Blood 51662 only, SE l.769–776): Eviscerate's, Slice and Dice's,
  // Rupture's, Expose Armor's and Kidney Shot's (the rogues, 11 Dec 2026).
  "48668:1", "6774:0", "48672:1", "8647:1", "8643:1",
  // Cheat Death's cooldown marker 31231 effect 0 (DUMMY at the caster; the Subtlety Rogue, 17 Dec 2026): spell_rog_cheat_death casts it and
  // sets its spell cooldown (ROG l.197–199); no EffectDummy case, no spell_script_names row for 31231 (a query, 17 Dec 2026).
  "31231:0",
  // The Feral Druid's (EffectDummy's family switch has GENERIC, PALADIN and ROGUE only, SE l.~640–720): Savage Roar's effect 0 (11 Dec 2026).
  "52610:0",
  // The bear's: Frenzied Regeneration's effect 1 (its points, read by spell_dru_frenzied_regeneration) and Survival Instincts' health 50322's
  // effect 2 (no script, no family case).
  "22842:1", "50322:2",
  // Raise Dead's reagent spell 48289 (DUMMY at the caster; spell_dk_raise_dead's ConsumeReagents casts it, DK l.2165–2170) and Army of the
  // Dead's 42651 effect 0 (DUMMY at TARGET_DEST_CASTER_RANDOM 72: a destination, no unit): a grep of 48289 and 42651 in the server's source finds
  // only the enum SPELL_DK_RAISE_DEAD_USE_REAGENT (DK l.69) and a ToC list; no spell_script_names, spell_linked_spell or EffectDummy case (17 Dec
  // 2026, the ghouls).
  "48289:0", "42651:0",
  // Dummy Trigger 18350, Frost Trap Aura 13810's periodic trigger (17 Dec 2026): EffectDummy has no case for it and no spell_script_names row
  // names it (the source has no 18350; acore_world read 17 Dec 2026).
  "18350:0",
  // Summon Heal 36491 (serverside, spell_dbc), the Ebon Gargoyle's Summon Heal 36492's periodic trigger (PET l.1381; 17 Dec 2026): no
  // spell_script_names row, and a grep of the server's source finds 36491 nowhere (36492 only as SPELL_SUMMON_HEAL, PetDefines.h l.202).
  "36491:0"]); // Seed of Corruption's detonation visual; Shockwave's percent (no target, read by SE l.373–379).
/**
 * The SCRIPT_EFFECT effects whose Spell::EffectScriptEffect (SE l.4024–4218) does nothing, by "spell:index", each checked: no by-id or family
 * case (its family switch has GENERIC and ROGUE only, l.4036, l.4175), no spell_script_names row, no spell_scripts row for the DB scripts
 * (l.4216–4217).
 * - Disengage 56446 effect 1 (at TARGET_UNIT_CASTER), the spell_linked_spell cast of Disengage 781 (spell_linked_spell base l.199): a grep of
 *   56446 in the server's source and SQL finds only that link (read 7 Dec 2026; S8a2 Task 14). Its effect 0 is the same LEAP_BACK as 781's,
 *   from the same position at the same moment: the same jump (movement.ts jumpTo).
 * - Soulstone Resurrection 47883 effect 1 (the Demonic Soulstone's use spell): no spell_script_names row, no case in EffectScriptEffect; a grep
 *   of 47883 in the server's source finds only Player::GetResurrectionSpellId (P l.12980: 47882 at death), read 10 Dec 2026. The
 *   self-resurrection is a gap (docs/GAPS.md).
 */
// - Immolate 47811 effect 2 (at TARGET_UNIT_TARGET_ENEMY 6; the warlock's full kit, 17 Dec 2026): no warlock case in EffectScriptEffect, no
//   spell_script_names row for 47811 or its chain -348, no spell_scripts row (acore_world, read 17 Dec 2026); a grep of 47811 in the server's
//   source finds nothing.
// - Army of the Dead 42650 effect 2 (at TARGET_UNIT_CASTER; 17 Dec 2026): EffectScriptEffect's family switch has GENERIC and ROGUE only (SE
//   l.4036, l.4175), no spell_script_names or spell_scripts row for 42650 (acore_world, read 17 Dec 2026); a grep of 42650 in the server's
//   source finds nothing.
// - Intimidation 19577 effect 1 (at TARGET_UNIT_PET 5; the Beast Mastery Hunter, 17 Dec 2026): no hunter case in EffectScriptEffect; its
//   spell_script_names row (spell_hun_intimidation, spell_script_names.sql l.377) is an AuraScript with CheckProc only (HUN l.1284–1303), no
//   spell_scripts row (spell_scripts.sql, read 17 Dec 2026).
const SCRIPT_NO_EFFECT: ReadonlySet<string> = new Set(["56446:1", "47843:1", "47883:1", "47811:2", "42650:2", "19577:1"]); // UA's script handles dispel, not effect 1.
/**
 * The DUMMY effects whose Spell::EffectDummy case is built (effectHit): Righteous Defense's step 1 (SE l.738–766; S6a Task 8); Hunger for
 * Blood's 63848 (SE l.769–776; the Assassination Rogue, 17 Dec 2026).
 */
const DUMMY_BUILT: ReadonlySet<string> = new Set(["31789:0", "51662:0"]);
/**
 * The SCRIPT_EFFECT effects whose Spell::EffectScriptEffect case is built (effectHit), each a SCRIPT_EFFECT since SIC l.728–735: Master of
 * Subtlety's 31666 (the rogue case SE l.4180–4192; the Subtlety Rogue) and Overkill's counter 58428 (SE l.4194–4206; the Assassination
 * Rogue), 17 Dec 2026.
 */
const SCRIPT_BUILT: ReadonlySet<string> = new Set(["31666:0", "58428:0"]);

/**
 * The effects the runner builds; anything else is an error (enableCaster checks the kit, every cast its spell). A DUMMY
 * effect is built when the spell's script handles it in OnEffectHitTarget (Death Strike's effect 2), or when EffectDummy does
 * nothing for it (DUMMY_NO_EFFECT): Spell::EffectDummy has no case for the kit's spells (effectHit).
 */
export function checkEffects(spell: SpellInfo): void {
  // CheckCast's aura states (S l.5997–6001) and CheckTarget's (SI l.1848–1854) are built for two: Swiftmend's TargetAuraState
  // AURA_STATE_SWIFTMEND (Spell.dbc's CasterAuraState, TargetAuraState, ExcludeCasterAuraState, ExcludeTargetAuraState:
  // [0, 15, 0, 0]; hasSwiftmendState, planCast and checkCast) and the judgements' CasterAuraState AURA_STATE_JUDGEMENT ([5, 0, 0, 0]:
  // hasJudgementState, planCast; S6a Task 4). Any other is not built (Rune Strike 56815 reads [0, 0, 0, 0]; it needs 56817 through
  // CasterAuraSpell only).
  // Hammer of Wrath's TargetAuraState AURA_STATE_HEALTHLESS_20_PERCENT ([0, 2, 0, 0]: hasHealthless20State, planCast; S6a Task 7).
  const states = spell.cast.auraStates;
  // Hunger for Blood 51662's TargetAuraState AURA_STATE_BLEEDING ([0, 18, 0, 0]: hasBleedingState, planCast) and Envenom 57993's
  // AURA_STATE_DEADLY_POISON ([0, 16, 0, 0]: hasDeadlyPoisonState, planCast; the Assassination Rogue, 17 Dec 2026).
  if (states?.some((x) => x !== 0) && !(states[0] === 0 && (states[1] === AURA_STATE.SWIFTMEND || states[1] === AURA_STATE.HEALTHLESS_20_PERCENT || states[1] === AURA_STATE.BLEEDING || states[1] === AURA_STATE.DEADLY_POISON || states[1] === AURA_STATE.CONFLAGRATE || states[1] === AURA_STATE.FROZEN) && states[2] === 0 && states[3] === 0)
  // Conflagrate's TargetAuraState AURA_STATE_CONFLAGRATE ([0, 14, 0, 0]: hasConflagrateState; the Destruction Warlock, 17 Dec 2026).
  // Deep Freeze's TargetAuraState AURA_STATE_FROZEN ([0, 4, 0, 0]: frozen.ts hasFrozenState, castable.ts and targetFits; the Frost Mage, 17 Dec 2026).
    // The caster's AURA_STATE_ENRAGE (Enraged Regeneration 55694, [17, 0, 0, 0]: castable.ts hasEnrageState; the warriors, 17 Dec 2026).
    && !((states[0] === AURA_STATE.JUDGEMENT || states[0] === AURA_STATE.DEFENSE || states[0] === AURA_STATE.ENRAGE) && states[1] === 0 && states[2] === 0 && states[3] === 0)
    // Stealth's and Vanish's CasterAuraStateNot AURA_STATE_FAERIE_FIRE ([0, 0, 12, 0]: castable.ts, stealth.ts hasFaerieFireState; 17 Dec 2026).
    && !(states[0] === 0 && states[1] === 0 && states[2] === AURA_STATE_FAERIE_FIRE && states[3] === 0))
    throw new Error(`spell ${spell.id}: aura states ${states.join(", ")} (CheckCast S l.5997–6001) are not built in the runner`);
  for (const e of spell.effects) {
    // A held rating: the avoidance ones (avoidance.ts) or crit and haste (character/held.ts), not both in one effect; any other is not built.
    if (e.effect === EFFECT.APPLY_AURA && e.aura === AURA.MOD_RATING
      && !((e.misc & ~AVOIDANCE_RATINGS) === 0 || (e.misc & ~HELD_RATINGS) === 0))
      throw new Error(`spell ${spell.id} effect ${e.i}: MOD_RATING of the ratings ${e.misc} held in the fight is not built in the runner (avoidance.ts, character/held.ts)`);
    // MOD_STAT of one stat is held in the fight: stamina by stamina.ts, the others by character/held.ts (S6a Task 2); all stats at
    // once (−1) is not built.
    if (e.effect === EFFECT.APPLY_AURA && e.aura === AURA.MOD_STAT && e.misc === -1)
      throw new Error(`spell ${spell.id} effect ${e.i}: MOD_STAT of all stats held in the fight is not built in the runner (stamina.ts, character/held.ts)`);
    // MOD_POWER_REGEN of a power other than mana (runner.ts regenerate), energy (regenerateEnergy) or runic power (runes.ts): not built.
    if (e.effect === EFFECT.APPLY_AURA && e.aura === AURA.MOD_POWER_REGEN && e.misc !== POWER.MANA && e.misc !== POWER.RUNIC_POWER && e.misc !== POWER.RAGE && e.misc !== POWER.ENERGY)
      throw new Error(`spell ${spell.id} effect ${e.i}: MOD_POWER_REGEN of power ${e.misc} held in the fight is not built in the runner`);
    // MOD_POWER_REGEN_PERCENT held in the fight: of energy (runner.ts regenerateEnergy: Adrenaline Rush 13750; the rogues, 11 Dec 2026), of mana
    // (runner.ts manaAdd: UpdateManaRegen's spirit part, StatSystem.cpp l.950–952; Holy Concentration 63725, the Holy Priest, 17 Dec 2026);
    // another power not built.
    if (e.effect === EFFECT.APPLY_AURA && e.aura === AURA.MOD_POWER_REGEN_PERCENT && e.misc !== POWER.ENERGY && e.misc !== POWER.MANA)
      throw new Error(`spell ${spell.id} effect ${e.i}: MOD_POWER_REGEN_PERCENT of power ${e.misc} held in the fight is not built in the runner`);
    // MOD_RESISTANCE of armour (SPELL_SCHOOL_MASK_NORMAL): character/held.ts; of another school (the resistances, SAE l.4127–4143) not built.
    if (e.effect === EFFECT.APPLY_AURA && e.aura === AURA.MOD_RESISTANCE && (e.misc <= 0 || (e.misc & ~127) !== 0))
      throw new Error(`spell ${spell.id} effect ${e.i}: MOD_RESISTANCE of school mask ${e.misc} held in the fight is not built in the runner`);
    // MOD_RESISTANCE_PCT held in the fight: only of armour (held.ts); MOD_TOTAL_STAT_PERCENTAGE: one stat other than stamina (held.ts).
    if (e.effect === EFFECT.APPLY_AURA && e.aura === AURA.MOD_RESISTANCE_PCT && e.misc !== 1)
      throw new Error(`spell ${spell.id} effect ${e.i}: MOD_RESISTANCE_PCT of the schools ${e.misc} held in the fight is not built in the runner (character/held.ts)`);
    // MOD_BASE_RESISTANCE_PCT held in the fight: only of armour (held.ts; Metamorphosis 47241, 17 Dec 2026); a spec stance's is its sheet's.
    if (e.effect === EFFECT.APPLY_AURA && e.aura === AURA.MOD_BASE_RESISTANCE_PCT && e.misc !== 1 && !isSheetStance(spell.id))
      throw new Error(`spell ${spell.id} effect ${e.i}: MOD_BASE_RESISTANCE_PCT of the schools ${e.misc} held in the fight is not built in the runner (character/held.ts)`);
    if (e.effect === EFFECT.APPLY_AURA && e.aura === AURA.MOD_TOTAL_STAT_PERCENTAGE && (e.misc === 2 || e.misc === -1))
      throw new Error(`spell ${spell.id} effect ${e.i}: MOD_TOTAL_STAT_PERCENTAGE of ${e.misc === 2 ? "stamina" : "all stats"} held in the fight is not built in the runner (character/held.ts)`);
    // MOD_WEAPON_CRIT_PERCENT held in the fight (HandleAuraModWeaponCritPercent SAE l.4674–4685 → UpdateAllWeaponDependentCritAuras): one without an
    // item requirement adds to every attack type's crit (melee.ts playerCritPercentage); one for a weapon class (its EquippedItemClass) is not built.
    if (e.effect === EFFECT.APPLY_AURA && e.aura === AURA.MOD_WEAPON_CRIT_PERCENT && (recordOf(spell.id)?.itemClass ?? -1) !== -1)
      throw new Error(`spell ${spell.id} effect ${e.i}: MOD_WEAPON_CRIT_PERCENT for an item class held in the fight is not built in the runner`);
    // MOD_INCREASE_ENERGY_PERCENT of mana: character/held.ts; of another power (UNIT_MOD_POWER_START + misc, SAE l.4569) not built.
    if (e.effect === EFFECT.APPLY_AURA && e.aura === AURA.MOD_INCREASE_ENERGY_PERCENT && e.misc !== POWER.MANA)
      throw new Error(`spell ${spell.id} effect ${e.i}: MOD_INCREASE_ENERGY_PERCENT of power ${e.misc} held in the fight is not built in the runner`);
    // A held MOD_SHAPESHIFT (character/held.ts): FORM_GHOSTWOLF 16 only. Its handler for that form (SAE l.2009–2290): power stays mana (16 is
    // among the mana forms, l.2036–2061), no polymorph or movement-impairing removal (l.2071–2097 lists druid forms), its display (l.2157–2169)
    // the client's, HandleShapeshiftBoosts's 67116 (l.1433–1435; specs.ts FORM_PASSIVES), InitDataForForm's attack speed 0 (SpellShapeshiftForm
    // .dbc: SetRegularAttackTime, P l.10778–10785), the druid-only parts skipped (l.2178–2183, l.2254–2286). Another form's handler is not built, but for
    // Stealth's FORM_STEALTH 30 (stealth.ts heldForm; merged 17 Dec 2026).
    // FORM_SPIRITOFREDEMPTION 32 (27827, spells/spiritOfRedemption.ts; 17 Dec 2026): a mana form (l.2036–2061), none of the druid parts, its
    // boosts 27792 and 27795 (SAE l.1425–1428) cast by spiritOfRedemption.ts, InitDataForForm's attack speed 0 (a priest has no melee here).
    // Shadow Dance's FORM_SHADOW_DANCE 13 (the Subtlety Rogue, 17 Dec 2026): as FORM_STEALTH, a mana-type form (l.2045), no boost
    // (HandleShapeshiftBoosts SAE l.1377–1430 has no case), SpellShapeshiftForm flags1 SHAPESHIFT_FLAG_STANCE and attackSpeed 0 (InitDataForForm
    // P l.10777–10785: the regular attack times).
    // FORM_METAMORPHOSIS 22 (Metamorphosis 47241, 17 Dec 2026) alike: mana stays the power (l.2036–2061: 22 is among the mana forms, l.2052), no
    // polymorph or movement-impairing removal (l.2071–2097: druid forms only), its model the client's (l.2157–2169), HandleShapeshiftBoosts's
    // 54817 and 54879 (l.1421–1424; specs.ts FORM_PASSIVES); InitDataForForm's attack time (P l.10778–10785) moves no swing: the warlock
    // has none (not a MELEE_SPECS spec).
    if (e.effect === EFFECT.APPLY_AURA && e.aura === AURA.MOD_SHAPESHIFT && !isSheetStance(spell.id) && e.misc !== FORM_GHOSTWOLF && e.misc !== FORM_STEALTH && e.misc !== FORM_SPIRITOFREDEMPTION && e.misc !== FORM_SHADOW_DANCE && e.misc !== FORM_METAMORPHOSIS)
      throw new Error(`spell ${spell.id} effect ${e.i}: MOD_SHAPESHIFT of form ${e.misc} held in the fight is not built in the runner (FORM_GHOSTWOLF 16 is, character/held.ts)`);
    if (EFFECTS_BUILT.has(e.effect) && (e.effect !== EFFECT.APPLY_AURA || AURAS_BUILT.has(e.aura))) continue;
    // SPELL_EFFECT_JUMP_DEST 42 at the explicit unit's back (jump.ts; Spirit Wolf Leap 58867, 17 Dec 2026): at HANDLE_LAUNCH (launchTargets).
    if (isBuiltJumpDest(e)) continue;
    // Rebirth's RESURRECT_NEW 113 (resurrect.ts), launched on its own (launchResurrection).
    if (e.effect === RESURRECT_NEW && spell.effects.length === 1 && !spell.cast.speed) continue;
    // A generic object at the caster's place (summonObject); a trap's (GameObject::Update's trap, GO l.556–1000) is not built.
    if (isCasterObject(e) && e.target === 18 && trapObjectOf(e.misc).type === GAMEOBJECT_TYPE_GENERIC) continue;
    // A hunter's trap before the caster (TARGET_DEST_CASTER_FRONT 47, 17 Dec 2026): traps.ts, its spell checked as its object casts it (checkTrap,
    // checkObjectCastable; runner.ts checkKit checks its triggers).
    if (isCasterObject(e) && e.target === DEST_CASTER_FRONT) { checkObjectCastable(spellInfo(checkTrap(spell, e))); continue; }
    // Stealth's MOD_SHAPESHIFT of FORM_STEALTH 30 held in the fight (17 Dec 2026): the form CheckCast reads (stealth.ts heldForm, castable.ts).
    if (e.effect === EFFECT.APPLY_AURA && e.aura === MOD_SHAPESHIFT && (e.misc === FORM_STEALTH || e.misc === FORM_SHADOW_DANCE)) continue;
    // A built summon (summonData.ts; Spell::EffectSummonType SE l.2448–2557, the totems first): summons.ts at HANDLE_HIT (landAll).
    if (isBuiltSummon(e)) { summonHooks.check?.(spell, e); continue; }
    // SPELL_EFFECT_SUMMON_PET 56 (Spell::EffectSummonPet, petSummon.ts; Master of Ghouls' 52150, 17 Dec 2026): its layer's errors at enable.
    if (e.effect === SUMMON_PET_EFFECT && e.target === 87 && e.targetB === 86) { summonHooks.checkPet?.(spell, e); continue; }
    // PERIODIC_DUMMY 226 held in the fight: its script's OnEffectPeriodic is the tick (HandlePeriodicDummyAuraTick's spell cases, SAE l.5933 on,
    // have none of the kit's).
    if (e.effect === EFFECT.APPLY_AURA && e.aura === PERIODIC_DUMMY && scriptNamesOf(spell.id).some((name) => auraScripts[name]?.effectPeriodic?.[e.i])) continue;
    // PERIODIC_DUMMY 226 of the hunter's Explosive Shot: HandlePeriodicDummyAuraTick's own case (SAE l.5980–5986; tick), its cast listed in
    // scripts/casts.ts PERIODIC_DUMMY_CASTS.
    if (e.effect === EFFECT.APPLY_AURA && e.aura === PERIODIC_DUMMY && isExplosiveShotDummy(spell) && PERIODIC_DUMMY_CASTS[spell.id]) continue;
    // PERIODIC_DUMMY 226 whose tick does nothing: HandlePeriodicDummyAuraTick (SAE l.5975–6033) has cases for the hunter's and the death
    // knight's family only, and the spell has no script (tick's PERIODIC_DUMMY case returns).
    if (e.effect === EFFECT.APPLY_AURA && e.aura === PERIODIC_DUMMY && PERIODIC_DUMMY_NO_TICK.has(`${spell.id}:${e.i}`)) continue;
    // PERIODIC_DUMMY 226 that its script makes no periodic aura (DoEffectCalcPeriodic, auras.ts calculateAmounts) and whose apply hook is
    // its effect: Mirror Image 55342's effect 2 (spell_mage_mirror_image, the guardians 17 Dec 2026).
    if (e.effect === EFFECT.APPLY_AURA && e.aura === PERIODIC_DUMMY && scriptNamesOf(spell.id).some((name) => auraScripts[name]?.calcPeriodic?.[e.i] && auraScripts[name]?.afterApply?.[e.i])) continue;
    // A spec form's aura (specs.ts FORM_RECASTS: Tree of Life 33891's MOD_SHAPESHIFT and MECHANIC_IMMUNITY) is the caster's sheet: its cast
    // puts the form a charm took back on the sheet (hitTarget, charmAi.ts restoreForm; charmed runners Task 4).
    if (e.effect === EFFECT.APPLY_AURA && isSheetStance(spell.id)) continue;
    if (e.effect === EFFECT.DUMMY && (dummyHook(spell, e.i) || anyScript(spell, (s) => s.effectHit?.[e.i]) || DUMMY_NO_EFFECT.has(`${spell.id}:${e.i}`) || DUMMY_BUILT.has(`${spell.id}:${e.i}`))) continue;
    // SCRIPT_EFFECT with its OnEffectHitTarget hook: EffectScriptEffect's by-id and family cases (SE l.4024 on) have none of the kit's.
    if (e.effect === EFFECT.SCRIPT_EFFECT && (dummyHook(spell, e.i) || SCRIPT_NO_EFFECT.has(`${spell.id}:${e.i}`) || SCRIPT_BUILT.has(`${spell.id}:${e.i}`))) continue;
    // KNOCK_BACK with its OnEffectHitTarget hook (Thunderstorm 59159's effect 2, spell_sha_thunderstorm SHA l.1253–1268): the hook prevents
    // the default effect or throws (scripts/shaman.ts: the Glyph of Thunderstorm 62132's PreventHitDefaultEffect, the knockback itself not
    // built). Spell::EffectKnockBack (SE l.5237 on, HIT_TARGET) has no handler here: effectHit's KNOCK_BACK case throws if it is reached.
    if (e.effect === KNOCK_BACK && (dummyHook(spell, e.i) || e.target === CONE_ENEMY_104)) continue;
    // A cast's APPLY_AREA_AURA_PARTY 35 or _RAID 65 (an area aura the caster holds and spreads, areaAura.ts): built at the caster
    // (casterAreaAura: Tranquility's effect 0; TARGET_UNIT_CASTER 1 alone: Divine Sacrifice 64205 and Divine Guardian's 70940, S6a Task 10)
    // for an aura type the runner builds.
    if ((e.effect === 35 || e.effect === 65) && (casterAreaAura(spell, e) || (e.target === 1 && e.targetB === 0)) && AURAS_BUILT.has(e.aura)) continue;
    // APPLY_AREA_AURA_PET 119 at TARGET_UNIT_CASTER (S8a2 Task 10: Focused Fire's 35061, cast by the pet at itself; areaAura.ts).
    if (e.effect === 119 && e.target === 1 && e.targetB === 0 && AURAS_BUILT.has(e.aura)) continue;
    // APPLY_AREA_AURA_OWNER 143 at TARGET_UNIT_CASTER (Demonic Knowledge 35696, cast by the pet at itself; areaAura.ts).
    if (e.effect === 143 && e.target === 1 && e.targetB === 0 && AURAS_BUILT.has(e.aura)) continue;
    if (e.effect === 35 || e.effect === 65 || e.effect === 119) throw new Error(`spell ${spell.id} effect ${e.i}: a cast area aura (effect ${e.effect}, aura ${e.aura}; areaAura.ts) is not built in the runner`);
    throw new Error(`spell ${spell.id} effect ${e.i}: effect ${e.effect} aura ${e.aura} is not built in the runner`);
  }
}

/**
 * An area aura effect (APPLY_AREA_AURA_PARTY 35, _RAID 65) whose unit is the caster: its implicit target type is EXPLICIT (SI l.658–688),
 * and its TARGET_DEST_DYNOBJ_ALLY 29 gives no unit (SelectImplicitDestDestTargets S l.1831–1834), so SelectEffectTypeImplicitTargets
 * adds the cast's unit target, or without one the caster (S l.2090–2106): Tranquility 48447's effect 0, a self channel with no unit
 * target (rangeIndex 1). With a unit target it would be that unit: not built.
 */
export function casterAreaAura(spell: SpellInfo, e: EffectData): boolean {
  if (!((e.effect === 35 || e.effect === 65) && e.target === 29 && e.targetB === 0)) return false;
  if (takesUnitTarget(spell)) throw new Error(`spell ${spell.id} effect ${e.i}: an area aura at TARGET_DEST_DYNOBJ_ALLY of a spell with a unit target (S l.2090–2106) is not built`);
  return true;
}
/** An effect's unit target type: the caster's 1 for casterAreaAura, else its TargetA. */
// A built summon with TargetB TARGET_UNIT_CASTER (Feral Spirit 51533, summonData.ts isBuiltSummon): its unit is the caster.
const unitTargetOf = (spell: SpellInfo, e: EffectData): number => (casterAreaAura(spell, e) || (isBuiltSummon(e) && e.targetB === 1) ? 1 : e.target);
/**
 * A DUMMY effect without implicit targets (TargetA and TargetB 0): its implicit target type is EFFECT_IMPLICIT_TARGET_NONE (SI l.626), so
 * SelectEffectTypeImplicitTargets adds nobody (S l.2076–2078) and it takes no part in the targets (S8a1 Task 4: Steady Shot's effect 1, the
 * dazed bonus EffectSchoolDMG reads, SE l.611–612).
 */
const hasNoTarget = (e: EffectData): boolean => (e.effect === EFFECT.DUMMY && e.target === 0 && e.targetB === 0) || isCasterObject(e) || (isBuiltSummon(e) && e.targetB === 0)
  // A DUMMY at TARGET_DEST_CASTER_RANDOM 72 (Army of the Dead's 42651 effect 0): a destination only (SelectImplicitCasterDestTargets S l.1735–1772),
  // no unit; the summon after it reads it (guardians.ts guardianDest).
  || isCasterRandomDummy(e)
  // Typhoon 61384's DUMMY at the trajectory's destination and its trigger without a target (isTrajectoryCast).
  || isTrajectoryDummy(e)
  // A JUMP_DEST at a destination (jump.ts): TARGET_OBJECT_TYPE_DEST adds no unit (SelectImplicitTargetDestTargets S l.1781–1816).
  || isBuiltJumpDest(e);
/**
 * SPELL_EFFECT_SUMMON_OBJECT_SLOT1–4 (104–107) at TARGET_DEST_CASTER 18: a HANDLE_HIT effect at the caster's place (Spell::EffectSummonObject
 * SE l.4787–4861; summonObject), no unit of its own. A GAMEOBJECT_TYPE_GENERIC object only (the warlock's Demonic Circle 191083); a trap is
 * refused at enable (checkEffects).
 */
const isCasterObject = (e: EffectData): boolean => e.effect >= 104 && e.effect <= 107 && (e.target === 18 || e.target === DEST_CASTER_FRONT) && e.targetB === 0;
/** TARGET_DEST_CASTER_RANDOM 72 (SharedDefines.h). */
const DEST_CASTER_RANDOM_72 = 72;
/** A DUMMY at TARGET_DEST_CASTER_RANDOM whose EffectDummy does nothing (DUMMY_NO_EFFECT): hasNoTarget. */
const isCasterRandomDummy = (e: EffectData): boolean => e.effect === EFFECT.DUMMY && e.target === DEST_CASTER_RANDOM_72 && e.targetB === 0;

/**
 * TARGET_DEST_TRAJ 89 (SelectImplicitTrajTargets S l.1970–2051): it only moves a cast's destination, and only when the client sent a trajectory
 * (HasTraj); never a unit. Typhoon 61384 (24 Dec 2026): its effect 0 a DUMMY there that EffectDummy has no case for, its effect 1 TRIGGER_SPELL
 * without implicit targets, which EffectTriggerSpell launches at once at the caster (HANDLE_LAUNCH, SE l.943–961): 53227, a cone before him.
 */
const DEST_TRAJ = 89;
const isTrajectoryDummy = (e: EffectData): boolean => e.effect === EFFECT.DUMMY && e.target === DEST_TRAJ && e.targetB === 0;
const isTrajectoryCast = (spell: SpellInfo): boolean => spell.effects.some(isTrajectoryDummy)
  && spell.effects.every((e) => isTrajectoryDummy(e) || (e.effect === EFFECT.TRIGGER_SPELL && e.target === 0 && e.targetB === 0));

/** SPELL_AURA_ABILITY_IGNORE_AURASTATE 262 (SpellAuraDefines.h). */
const ABILITY_IGNORE_AURASTATE = 262;
/** The spells whose aura sets AURA_STATE_SWIFTMEND (SpellInfo::GetAuraState SI l.2026–2027): a druid's, family flags [0] & 0x50 (Rejuvenation, Regrowth). */
export function setsSwiftmendState(spell: number): boolean {
  const r = recordOf(spell);
  return !!r && r.family === 7 && (r.familyFlags[0] & 0x50) !== 0;
}
/**
 * Unit::HasAuraState(AURA_STATE_SWIFTMEND, spell, caster) of the target (U l.7463–7487): a caster's ABILITY_IGNORE_AURASTATE affecting
 * the spell would answer true (l.7469–7472): none in the kits, an error where held. The state is not per caster
 * (PER_CASTER_AURA_STATE_MASK holds Conflagrate and Deadly Poison only, SharedDefines.h l.1306–1307): any unit's Rejuvenation or
 * Regrowth on the target sets it (UNIT_FIELD_AURASTATE, l.7486).
 */
export function hasSwiftmendState(caster: Unit, target: Unit, spell: SpellInfo): boolean {
  const ignore = auraEffectsOfType(caster, ABILITY_IGNORE_AURASTATE).find((e) => isAffected(spell, e.family, e.classMask));
  if (ignore) throw new Error(`${caster.name}: ABILITY_IGNORE_AURASTATE of aura ${ignore.spell} (U l.7469–7472) is not built`);
  return target.auras.some((a) => setsSwiftmendState(a.spell));
}

/**
 * Unit::HasAuraState(AURA_STATE_JUDGEMENT, spell, caster) of the caster (U l.7463–7487): not per caster (PER_CASTER_AURA_STATE_MASK,
 * SharedDefines.h l.1306–1307), so UNIT_FIELD_AURASTATE (l.7486), which an aura whose spell's GetAuraState is AURA_STATE_JUDGEMENT sets:
 * a seal (SPELL_SPECIFIC_SEAL, SpellInfo::LoadAuraState SI l.2001–2003). The caster's sheet auras (the self buff Seal of Vengeance) and its
 * held ones. ABILITY_IGNORE_AURASTATE affecting the spell (l.7469–7472): none in the kits, an error where held.
 */
export function hasJudgementState(caster: Unit, spell: SpellInfo): boolean {
  const ignore = auraEffectsOfType(caster, ABILITY_IGNORE_AURASTATE).find((e) => isAffected(spell, e.family, e.classMask));
  if (ignore) throw new Error(`${caster.name}: ABILITY_IGNORE_AURASTATE of aura ${ignore.spell} (U l.7469–7472) is not built`);
  // LoadSpellSpecific gives SEAL in its paladin branch only (SI l.2187–2207).
  const seal = (id: number): boolean => { const r = recordOf(id); return !!r && r.family === 10 && spellSpecificOf({ id, ...r }) === SPELL_SPECIFIC.SEAL; };
  return (caster.sheet?.auras ?? []).some(seal) || caster.auras.some((a) => seal(a.spell));
}

/** Sunder Armor 58567 and the Glyph of Devastate 58388 (SE l.3599–3615). */
const DEVASTATE_SUNDER = 58567, GLYPH_OF_DEVASTATE = 58388;
/**
 * A player's Devastate in EffectWeaponDmg (SE l.3596–3608): the caster casts Sunder Armor 58567 at the target, triggered; then, with that
 * aura on the target, the Glyph of Devastate 58388 held adds one stack (Aura::ModStackAmount(1), auras.ts setStackAmount: the maximum
 * caps it) and spell_bonus += (the stacks − 1) × CalculateSpellDamage(2) (CalcValue of effect 2 with the caster's mods).
 */
function devastateBonus(world: World, caster: Unit, target: Unit, spell: SpellInfo, rng: Rng, ctx: CastContext, at: number): number {
  castTriggered(world, caster, target, DEVASTATE_SUNDER, at);
  const aura = target.auras.find((a) => a.spell === DEVASTATE_SUNDER);
  if (!aura) return 0;
  if (caster.auras.some((a) => a.spell === GLYPH_OF_DEVASTATE) || (caster.sheet?.auras ?? []).includes(GLYPH_OF_DEVASTATE)) {
    // ModStackAmount caps the stacks at the spell's StackAmount (SA l.1084–1090).
    const max = spellInfo(DEVASTATE_SUNDER).cast.stackAmount;
    if ((aura.stacks ?? 1) < max) setStackAmount(world, target, aura, (aura.stacks ?? 1) + 1, at);
  }
  return ((aura.stacks ?? 1) - 1) * calcValue(caster, { ...recordOf(spell.id)!, id: spell.id }, 2, rng, ctx);
}

/**
 * The caster's AURA_STATE_DEFENSE (Revenge 57823's CasterAuraState; the warriors, 11 Dec 2026): set for 5 s after a dodge, parry or block of a
 * melee-based hit (procs.ts reactives, CasterState.defenseUntil). ABILITY_IGNORE_AURASTATE affecting the spell (U l.7469–7472) is an error.
 */
export function hasDefenseState(caster: Unit, spell: SpellInfo, at: number): boolean {
  const ignore = auraEffectsOfType(caster, ABILITY_IGNORE_AURASTATE).find((e) => isAffected(spell, e.family, e.classMask));
  if (ignore) throw new Error(`${caster.name}: ABILITY_IGNORE_AURASTATE of aura ${ignore.spell} (U l.7469–7472) is not built`);
  return (casterState(caster)?.defenseUntil ?? -1) > at;
}

/**
 * The target's AURA_STATE_HEALTHLESS_20_PERCENT (S6a Task 7, Hammer of Wrath): Unit::Update sets it each update to alive and HealthBelowPct(20)
 * (U l.638; Unit.h l.1130, l.1135: health < uint32(max × 20.0f / 100.0f)), read here at the moment of the check (the server's lags by up to
 * one update [I]). A caster's ABILITY_IGNORE_AURASTATE affecting the spell answers yes (U l.7469–7472).
 */
export function hasHealthless20State(caster: Unit, target: Unit, spell: SpellInfo): boolean {
  // A held ABILITY_IGNORE_AURASTATE affecting the spell answers yes (U l.7469–7472): Sudden Death's 52437 for Execute (the Arms Warrior, 17 Dec 2026).
  if (auraEffectsOfType(caster, ABILITY_IGNORE_AURASTATE).some((e) => isAffected(spell, e.family, e.classMask))) return true;
  return target.alive && target.hp < Math.trunc(f(f(target.maxHp * 20) / 100));
}

/**
 * The target's AURA_STATE_BLEEDING (Hunger for Blood 51662's TargetAuraState; the Assassination Rogue, 17 Dec 2026): not per caster
 * (PER_CASTER_AURA_STATE_MASK, SharedDefines.h l.1306–1307), so UNIT_FIELD_AURASTATE (U l.7486), set while the target holds any unit's aura
 * whose spell's GetAuraState is AURA_STATE_BLEEDING (SI l.2037–2039: melee.ts isBleeding). ABILITY_IGNORE_AURASTATE affecting the spell
 * (U l.7469–7472): none in the kits, an error where held.
 */
export function hasBleedingState(caster: Unit, target: Unit, spell: SpellInfo): boolean {
  const ignore = auraEffectsOfType(caster, ABILITY_IGNORE_AURASTATE).find((e) => isAffected(spell, e.family, e.classMask));
  if (ignore) throw new Error(`${caster.name}: ABILITY_IGNORE_AURASTATE of aura ${ignore.spell} (U l.7469–7472) is not built`);
  return isBleeding(target);
}


/** Deadly Poison's family flag [0] 0x10000, whose auras carry AURA_STATE_DEADLY_POISON (SpellInfo::LoadAuraState SI l.2028–2030). */
const DEADLY_POISON_STATE_FLAG = 0x10000;
/**
 * The target's AURA_STATE_DEADLY_POISON as the caster asks it (Envenom 57993's TargetAuraState 16; the Assassination Rogue, 17 Dec 2026): a per
 * caster state (PER_CASTER_AURA_STATE_MASK, SharedDefines.h l.1306–1307), so Unit::HasAuraState (U l.7476–7483) holds only while the target
 * holds an aura of this caster whose spell's aura state it is: the rogue family with flag [0] 0x10000 (SI l.2028–2030; no earlier case of
 * LoadAuraState, l.2000–2027, matches a rogue spell). ABILITY_IGNORE_AURASTATE affecting the spell (U l.7469–7472): none in the kits, an error
 * where held.
 */
export function hasDeadlyPoisonState(caster: Unit, target: Unit, spell: SpellInfo): boolean {
  const ignore = auraEffectsOfType(caster, ABILITY_IGNORE_AURASTATE).find((e) => isAffected(spell, e.family, e.classMask));
  if (ignore) throw new Error(`${caster.name}: ABILITY_IGNORE_AURASTATE of aura ${ignore.spell} (U l.7469–7472) is not built`);
  return target.auras.some((a) => {
    if (a.source !== caster.id) return false;
    const r = recordOf(a.spell);
    return !!r && r.family === 8 && (r.familyFlags[0]! & DEADLY_POISON_STATE_FLAG) !== 0;
  });
}

/**
 * Unit::HasAuraState(AURA_STATE_CONFLAGRATE, spell, caster) of the target (U l.7463–7487; Conflagrate's TargetAuraState, the Destruction
 * Warlock, 17 Dec 2026): the state is per caster (PER_CASTER_AURA_STATE_MASK, SharedDefines.h l.1306–1307), so m_auraStateAuras (l.7476–7481):
 * an aura on the target of this caster whose spell's aura state is AURA_STATE_CONFLAGRATE (setsConflagrateState). ABILITY_IGNORE_AURASTATE
 * affecting the spell (l.7469–7472): none in the kits, an error where held.
 */
export function hasConflagrateState(caster: Unit, target: Unit, spell: SpellInfo): boolean {
  const ignore = auraEffectsOfType(caster, ABILITY_IGNORE_AURASTATE).find((e) => isAffected(spell, e.family, e.classMask));
  if (ignore) throw new Error(`${caster.name}: ABILITY_IGNORE_AURASTATE of aura ${ignore.spell} (U l.7469–7472) is not built`);
  return target.auras.some((a) => a.source === caster.id && setsConflagrateState(a.spell));
}

/**
 * SpellInfo::CheckTargetCreatureType (SI l.1906–1919), part of CheckTarget (l.1819) for every implicit target. First the warlock's Curse of
 * Doom case (l.1908–1916: SPELLFAMILY_WARLOCK 5 and category 1179, whatever its TargetCreatureType): never a player (IsPlayer, TYPEID_PLAYER:
 * a charmed one too), any other unit passes (the charmed warlock's Curse of Doom 47867, 17 Dec 2026). Then no TargetCreatureType, a unit
 * without a creature type, or one whose type mask meets it (l.1917–1918; Holy Wrath's 36, demons and undead, S6a Task 7; Banish's 12, demons
 * and elementals: a player is humanoid, melee.ts creatureTypeMask, so CheckTarget gives SPELL_FAILED_TARGET_IS_PLAYER, SI l.1819–1825).
 */
export function checkTargetCreatureType(world: World, spell: SpellInfo, unit: Unit): boolean {
  if (spell.family === 5 && spell.cast.category === 1179) return unit.kind !== "player";
  const wanted = spell.cast.targetCreatureType ?? 0;
  if (!wanted) return true;
  const mask = creatureTypeMask(world, unit);
  return !mask || (mask & wanted) !== 0;
}

/** The implicit targets whose check type is TARGET_CHECK_ENTRY (SpellInfo.cpp l.220–273: 7, 8, 38, 40, 46, 60). */
const ENTRY_TARGETS: ReadonlySet<number> = new Set([7, 8, 38, 40, 46, 60]);

/**
 * Implicit targets the runner builds: TARGET_UNIT_CASTER 1, TARGET_UNIT_TARGET_ENEMY 6, TARGET_UNIT_TARGET_ALLY 21 (SharedDefines.h
 * l.1429; S3a1: a heal at a raid member), TARGET_UNIT_TARGET_ANY 25, TARGET_UNIT_TARGET_RAID 57 (SI l.270; S7a2 Task 2: Prayer of Mending),
 * TARGET_UNIT_TARGET_CHAINHEAL_ALLY 45 (SI l.258: TARGET_CHECK_ALLY, category DEFAULT, its chain by chainTargets; Chain Heal 55459).
 */
const EXPLICIT_TARGETS: ReadonlySet<number> = new Set([6, 21, 25, 45, 57]);

/**
 * Every effect TARGET_DEST_TARGET_ENEMY 53 with TARGET_UNIT_DEST_AREA_ENEMY 16: an area at the explicit target (Living Bomb's explosion). Or every
 * effect TARGET_DEST_TARGET_ANY 63 with 16 (Wandering Plague's 50526, 18 Dec 2026): the same destination, the explicit target's position
 * (SelectImplicitTargetDestTargets S l.1781–1790 takes 53 and 63 alike); 63's check is TARGET_CHECK_DEFAULT (SI l.276), its explicit mask
 * TARGET_FLAG_UNIT (TARGET_REFERENCE_FLAGS), against 53's ENEMY (SI l.266): the area's own check, TargetB 16's, is ENEMY for both.
 */
export const isTargetArea = (spell: SpellInfo): boolean => spell.effects.length > 0 && spell.effects.every((e) => (e.target === 53 || e.target === 63) && e.targetB === 16);
/**
 * Every effect TARGET_DEST_CASTER 18 with TARGET_UNIT_DEST_AREA_ENEMY 16: an area at the caster (Blood Boil 49941, Spell.dbc
 * fields 86 and 89, read 23 Nov 2026). Or every effect TARGET_SRC_CASTER 22 with TARGET_UNIT_SRC_AREA_ENEMY 15, whose radius takes the
 * caster's leeway (S l.1393–1404: castable.ts leewayRadius; effectTargets); a TRIGGER_SPELL at 22 alone among them (Whirlwind 1680's
 * off-hand 44949) takes no unit and fires at HANDLE_LAUNCH (launchTargets, SE l.943–961).
 */
const isSrcAreaEffect = (e: EffectData): boolean => e.target === 22 && e.targetB === 15;
const isSrcTrigger = (e: EffectData): boolean => e.target === 22 && e.targetB === 0 && isTriggerEffect(e);
export const isCasterArea = (spell: SpellInfo): boolean => spell.effects.length > 0
  && (spell.effects.every((e) => e.target === 18 && e.targetB === 16)
    || (spell.effects.some(isSrcAreaEffect) && spell.effects.every((e) => isSrcAreaEffect(e) || isSrcTrigger(e) || isIdleCasterDummy(spell, e) || isCasterSelfEffect(spell, e))));
/**
 * An effect at TARGET_UNIT_CASTER 1 alone beside a caster area that is not an idle DUMMY (Thunderstorm 59159's ENERGIZE_PCT, effect 1; the
 * Elemental Shaman's charm table, 17 Dec 2026): its own selection (SelectSpellTargets S l.869–946; effects share one only with the same
 * target pair and radius, l.995–1007), the caster (SelectImplicitCasterObjectTargets S l.1854–1863), who joins the cast's targets with that
 * effect's bit alone (AddUnitTarget S l.2395–2459; selectTargets). An aura effect there is refused by targetKind.
 */
const isCasterSelfEffect = (spell: SpellInfo, e: EffectData): boolean => e.target === 1 && e.targetB === 0 && !isIdleCasterDummy(spell, e);
/**
 * The caster's aura effects (APPLY_AURA at TARGET_UNIT_CASTER 1) beside DUMMY effects at the enemies around the caster (TARGET_DEST_CASTER 18
 * with TARGET_UNIT_DEST_AREA_ENEMY 16): Killing Spree 51690 (the Combat Rogue, 17 Dec 2026: effect 0 PERIODIC_DUMMY and effect 2
 * ALLOW_ONLY_ABILITY at the rogue, effect 1 a DUMMY at the enemies within 10 yd that its script hooks, spell_rog_killing_spree ROG l.375–421).
 * SelectSpellTargets (S l.869–946) adds the caster for effects 0 and 2 (SelectImplicitCasterObjectTargets S l.1854–1905) and the area's units
 * for effect 1 (SelectImplicitCasterDestTargets S l.1431, then SelectImplicitAreaTargets S l.1341–1424), each unit with its effects' bits
 * (AddUnitTarget S l.2395–2459): the caster holds the aura, the area's units take the DUMMY (selectTargets).
 */
const isCasterAreaDummy = (e: EffectData): boolean => e.effect === EFFECT.DUMMY && e.target === 18 && e.targetB === 16;
const isCasterAuraEffect = (e: EffectData): boolean => e.effect === EFFECT.APPLY_AURA && e.target === 1 && e.targetB === 0;
const isCasterAuraAndArea = (spell: SpellInfo): boolean => spell.effects.some(isCasterAreaDummy) && spell.effects.some(isCasterAuraEffect)
  && spell.effects.every((e) => isCasterAreaDummy(e) || isCasterAuraEffect(e));
/**
 * A DUMMY at the caster (TARGET_UNIT_CASTER 1) that EffectDummy does nothing with (DUMMY_NO_EFFECT) beside a caster area (Divine Storm 53385's
 * effects 0 and 1, the Retribution Paladin, 11 Dec 2026: effect 1's value is its script's heal percent). [I] The caster's own hit by them (an
 * AfterHit that returns at the caster, procs of a hit without damage) is left out: the spell takes the area's units only.
 */
const isIdleCasterDummy = (spell: SpellInfo, e: EffectData): boolean => e.effect === EFFECT.DUMMY && e.target === 1 && e.targetB === 0 && DUMMY_NO_EFFECT.has(`${spell.id}:${e.i}`);
/**
 * An ally area at the explicit target (Wild Growth 53251, Spell.dbc read 25 Nov 2026: effect 0 TARGET_DEST_TARGET_ANY 63 with
 * TARGET_UNIT_DEST_AREA_ALLY 31, effect 1 TARGET_DEST_DEST 87 with 31): the first effect puts the destination on the explicit target's
 * position (SelectImplicitTargetDestTargets S l.1781–1789), a later 63 there again, 87 keeps it (S l.1791–1840).
 */
/**
 * Every effect TARGET_DEST_CHANNEL_TARGET 76 with TARGET_UNIT_DEST_AREA_PARTY 34 (Tranquility's tick 48445): the party around the channel's
 * destination (SelectImplicitChannelTargets S l.1121–1123: the channel's spellDst).
 */
export const isPartyAreaAtChannel = (spell: SpellInfo): boolean => spell.effects.length > 0 && spell.effects.every((e) => e.target === 76 && e.targetB === 34);
/**
 * Every effect TARGET_DEST_CHANNEL_TARGET 76 with TARGET_UNIT_DEST_AREA_ENEMY 16 (Volley's tick 58433, S8a2 Task 13): the enemies around the
 * channel's destination (SelectImplicitChannelTargets S l.1121–1123, then SelectImplicitAreaTargets S l.1341–1386).
 */
export const isEnemyAreaAtChannel = (spell: SpellInfo): boolean => spell.effects.length > 0 && spell.effects.every((e) => e.target === 76 && e.targetB === 16);
/** A channel category trigger: its effects read the channel's destination (SetDstChannel, SAE l.6256–6259). */
const atChannelDest = (spell: SpellInfo): boolean => isPartyAreaAtChannel(spell) || isEnemyAreaAtChannel(spell);
/**
 * Effects at a destination without a unit (TARGET_DEST_DYNOBJ_ENEMY 28, TARGET_DEST_DEST 87) and the others at the caster alone (Volley 58434,
 * S8a2 Task 13), both kinds present.
 */
export const isDestAndCaster = (spell: SpellInfo): boolean => spell.effects.every((e) => e.targetB === 0 && (DEST_TARGETS.has(e.target) || e.target === 1))
  && spell.effects.some((e) => DEST_TARGETS.has(e.target)) && spell.effects.some((e) => e.target === 1);
/**
 * Effects at TARGET_UNIT_DEST_AREA_ENEMY 16 as TargetA and at a destination without a unit (TARGET_DEST_DYNOBJ_ENEMY 28, TARGET_DEST_DEST 87),
 * both kinds present (Flamestrike 42926, charmed runners Task 11: effect 0 SCHOOL_DAMAGE at 16, effect 1 PERSISTENT_AREA_AURA at 28). TargetA
 * 16's reference is DEST (SI l.220–273): SelectImplicitAreaTargets centres it on the explicit destination (S l.1373–1381, m_targets.GetDstPos),
 * the referer the caster (l.1346–1350), no leeway for 16 (l.1396–1404).
 */
/**
 * An effect of TARGET_UNIT_DEST_AREA_ENEMY 16 alone, or as TargetB beside TARGET_SRC_CASTER 22 (Hand of Salvation's 53055, Intervene's 59667;
 * 17 Dec 2026), whose TargetA sets the source at the caster and takes no unit (SelectEffectImplicitTargets S l.1041–1046: SetSrc), while
 * TargetB selects the enemies around the destination, GetDstPos (SelectImplicitAreaTargets S l.1341–1386, l.1380–1381).
 */
const atDestArea = (e: EffectData): boolean => (e.target === 16 && !e.targetB) || (e.target === 22 && e.targetB === 16);
export const isDestArea = (spell: SpellInfo): boolean => isDestAreaEnemyOnly(spell) || (spell.effects.every((e) => e.targetB === 0 && (DEST_TARGETS.has(e.target) || e.target === 16))
  && spell.effects.some((e) => DEST_TARGETS.has(e.target)) && spell.effects.some((e) => e.target === 16));
/**
 * Every effect TARGET_DEST_DEST 87 with TARGET_UNIT_DEST_AREA_ENEMY 16 as TargetB (the totems, 17 Dec 2026: Fire Nova's 61654, which the
 * shaman casts at his fire totem, spell_sha_fire_nova SHA l.791–799): TargetA keeps the explicit destination (SelectImplicitDestDestTargets
 * S l.1791–1840), TargetB the enemies around it (SelectImplicitAreaTargets S l.1341–1386), as Flamestrike's 16.
 */
const isDestAreaEnemyOnly = (spell: SpellInfo): boolean => spell.effects.length > 0 && spell.effects.every((e) => e.target === 87 && e.targetB === 16);
/** An effect at the destination area's enemies: TargetA 16, or 87 or 22 with 16 (isDestArea, atDestArea); a trap object's 22 with 15 (isObjectSrcArea). */
const atDestAreaEnemy = (e: EffectData): boolean => e.target === 16 || ((e.target === 87 || e.target === 22) && e.targetB === 16) || (e.target === 22 && e.targetB === 15);
/**
 * Effects at TARGET_SRC_CASTER 22 with TARGET_UNIT_SRC_AREA_ENEMY 15 beside a persistent area at TARGET_DEST_DYNOBJ_ENEMY 28, both present
 * (Explosive Trap Effect 49065, cast by its trap object; 17 Dec 2026): the source is the object's place (SelectEffectImplicitTargets S l.1041–1046:
 * SetSrc(*m_caster)), and 28's destination, which no effect set, CheckDst's m_caster too (S l.1793–1797). Both centres are the object, the
 * area check from it the same for the SRC and DEST references (S l.9503–9519), and a GameObject has no leeway (O l.1791–1793: a player's
 * only): selected as a destination area at the object (castTriggeredNow's ctx.dest). From a unit's cast (no object) it is an error (selectTargets).
 */
const isObjectSrcArea = (spell: SpellInfo): boolean => spell.effects.some((e) => e.target === 22 && e.targetB === 15)
  && spell.effects.some((e) => e.target === 28 && e.targetB === 0 && e.effect === EFFECT.PERSISTENT_AREA_AURA)
  && spell.effects.every((e) => (e.target === 22 && e.targetB === 15) || (e.target === 28 && e.targetB === 0 && e.effect === EFFECT.PERSISTENT_AREA_AURA));
/**
 * Every effect a TRIGGER_SPELL at TARGET_UNIT_TARGET_ENEMY 6 or at TARGET_DEST_CASTER 18, both present (Frost Trap 63487, its trap object's
 * spell): EffectTriggerSpell at HANDLE_LAUNCH for 18 (its trigger at the cast's destination, the object's place) and at HANDLE_LAUNCH_TARGET
 * for 6 (SE l.808–975; castFromObject).
 */
const isObjectTriggers = (spell: SpellInfo): boolean => spell.effects.length > 0 && spell.effects.every((e) => e.effect === EFFECT.TRIGGER_SPELL && e.targetB === 0 && (e.target === 6 || e.target === 18))
  && spell.effects.some((e) => e.target === 6) && spell.effects.some((e) => e.target === 18);
/**
 * Every effect TARGET_UNIT_TARGET_ALLY 21 with TARGET_UNIT_LASTTARGET_AREA_PARTY 37 (Prayer of Healing 48072, Spell.dbc read 6 Dec 2026; S7a1
 * Task 7): the explicit target (TargetA), then the party of the last target added for the effect around it (TargetB: reference LAST,
 * SelectImplicitAreaTargets S l.1354–1365, the centre that unit, l.1384–1386).
 */
export const isPartyAreaAtTarget = (spell: SpellInfo): boolean => spell.effects.length > 0 && spell.effects.every((e) => e.target === 21 && e.targetB === 37);
export const isAllyAreaAtTarget = (spell: SpellInfo): boolean => spell.effects.length > 0 && spell.effects[0]!.target === 63
  && spell.effects.every((e) => (e.target === 63 || e.target === 87) && e.targetB === 31);
/**
 * Every effect TARGET_DEST_CASTER 18 with TARGET_UNIT_DEST_AREA_ALLY 31 (the T10 Restoration 4P's Rejuvenation 70691, Spell.dbc read
 * 25 Nov 2026): an ally area at the caster's position (SelectImplicitCasterDestTargets S l.1431), with no explicit target.
 */
/**
 * Also every effect TARGET_SRC_CASTER 22 with TARGET_UNIT_SRC_AREA_ALLY 30 (Divine Hymn's tick 64844, Spell.dbc read 6 Dec 2026; S7a2
 * Task 6): SelectImplicitAreaTargets with the reference SRC, whose centre is the source (S l.1377–1378), which TARGET_SRC_CASTER (object
 * type SRC, reference CASTER, SI l.235) puts at the caster (SelectEffectImplicitTargets S l.1041–1046: m_targets.SetSrc(*m_caster)). No
 * leeway: GetLeewayBonusRadius applies to TARGET_UNIT_SRC_AREA_ENEMY and the caster's party and raid areas only (S l.1396–1404), not to 30.
 * A later effect at TARGET_UNIT_SRC_AREA_ALLY 30 alone (Hymn of Hope's tick 64904 after SIC l.1215–1226: effect 2, S7a2 Task 7) searches
 * around the same source, which the first effect's 22 set (S l.1041–1046): its own selection, the pairs differing (S l.988–1007).
 * And every effect 22 with TARGET_UNIT_SRC_AREA_PARTY 33 (Tremor Totem's pulse 8146, Spell.dbc read 24 Dec 2026): the same source and the
 * same exact distance (S l.9503–9519), with TARGET_CHECK_PARTY (S l.9425–9434; SI l.246), a totem's party its owner's (friendly.ts).
 */
export const isAllyAreaAtCaster = (spell: SpellInfo): boolean => spell.effects.length > 0
  && (spell.effects.every((e) => e.target === 18 && e.targetB === 31) || spell.effects.every((e) => e.target === 22 && e.targetB === SRC_AREA_PARTY) || (spell.effects[0]!.target === 22 && spell.effects[0]!.targetB === 30
    && spell.effects.every((e) => (e.target === 22 && e.targetB === 30) || (e.target === 30 && e.targetB === 0))));
/**
 * Every effect TARGET_UNIT_CASTER_AREA_PARTY 20 with no TargetB (S8a2 Task 7: the wolf's Call of the Wild 53434 and Furious Howl 64495):
 * SelectImplicitAreaTargets with the reference CASTER, the caster both centre and referer (S l.1341–1386), TARGET_CHECK_PARTY (S l.9425–9432:
 * no totem, no uncontrollable guardian, IsValidAssistTarget, the referer's IsInPartyWith), IsWithinDist3d of the radius (S l.9520–9523: the
 * target's combat reach added, O l.1354–1357) plus the caster's GetLeewayBonusRadius (S l.1396–1404: a moving player's; a pet has none [I]); then the
 * OnObjectAreaTargetSelect hooks (S l.1408). allyAreaLists runs it as an ally area at the caster.
 */
// TARGET_UNIT_CASTER_AREA_RAID 56 (SI l.269: reference CASTER, category AREA, TARGET_CHECK_RAID; Ancestral Awakening's search 52759) the same
// way with the raid check (S l.9436–9445: no totem, no uncontrollable guardian, IsValidAssistTarget, the referer's IsInRaidWith).
// Beside them, effects at TARGET_UNIT_CASTER 1 alone (Vampiric Embrace's heal 15290: effect 0 the party at 20, effect 1 the priest at 1; the
// Shadow Priest, 11 Dec 2026): each effect its own selection (S l.995–1007), the caster's the caster (SelectImplicitCasterObjectTargets
// S l.1854–1863), merged per unit (allyAreaLists).
export const isPartyAreaAtCaster = (spell: SpellInfo): boolean => {
  const area = spell.effects.filter((e) => !(e.target === 1 && e.targetB === 0));
  return area.length > 0
    && (area.every((e) => e.target === CASTER_AREA_PARTY && e.targetB === 0) || area.every((e) => e.target === CASTER_AREA_RAID && e.targetB === 0));
};
/** TARGET_UNIT_PET, TARGET_UNIT_CASTER_AREA_PARTY, TARGET_UNIT_MASTER, TARGET_UNIT_CASTER_AREA_RAID (SharedDefines.h). */
const UNIT_PET = 5, CASTER_AREA_PARTY = 20, UNIT_MASTER = 27, CASTER_AREA_RAID = 56;
/** TARGET_UNIT_SRC_AREA_PARTY (SharedDefines.h l.1441). */
const SRC_AREA_PARTY = 33;
/** The largest EffectChainTarget of the spell's effects (S l.1929–1952: Heart Strike's 2). */
const chainOf = (spell: SpellInfo): number => Math.max(0, ...spell.effects.map((e) => e.chain ?? 0));

/** SpellEffectInfo::IsTargetingArea (SI l.373–376; aoe.ts), for dispel.ts. */
export const isAreaEffect = isTargetingArea;
/**
 * A spell with an effect that targets an area or a cone: the engine's ActionThreatType::Aoe for the threat hold (threatHold.ts).
 * mod-playerbots marks its AoE actions by hand (PB Ai/Class/Mage/MageActions.h l.372–405: Blizzard, Cone of Cold,
 * Flamestrike, Dragon's Breath, Blast Wave; Bot/Engine/Action/Action.h l.51, l.87); each of them has such an effect. Where the
 * hand marks differ, ours follows the spell: PB leaves Blood Boil single (PB Ai/Class/Dk/DKActions.h l.222–226, a
 * CastMeleeSpellAction) and Pestilence none (l.83–87); Death and Decay (a persistent area aura at TARGET_DEST_DYNOBJ_ENEMY 28,
 * category DEFAULT, SI l.241) is single in both.
 */
export const isAreaSpell = (spell: SpellInfo): boolean => spell.effects.some(isTargetingArea);

/**
 * The units a spell's effects take (Spell::SelectSpellTargets S l.869–946): the caster (TARGET_UNIT_CASTER 1), the
 * explicit target (6, 25), a chain from it (`chainTargets`), an area at the explicit target (53 with 16, `isTargetArea`)
 * or at the caster (18 with 16, `isCasterArea`: TARGET_DEST_CASTER puts the destination on the caster's position,
 * SelectImplicitCasterDestTargets S l.1431; or 22 with 15, Holy Wrath's: TARGET_SRC_CASTER puts the source there, and
 * TARGET_UNIT_SRC_AREA_ENEMY's reference is the source, S l.1341–1386; S6a Task 7):
 * - TARGET_DEST_TARGET_ENEMY puts the destination on the explicit target's position (SelectImplicitTargetDestTargets
 *   S l.1781–1789); TARGET_UNIT_DEST_AREA_ENEMY's reference is the destination, its referer the caster
 *   (SelectImplicitAreaTargets S l.1341–1386);
 * - the radius is CalcRadius (SI l.554–571, exported at level 80) with the caster's SPELLMOD_RADIUS, times RadiusMod 1;
 *   no leeway for 16 (S l.1394–1404). Effects of one target pair share their targets only with the same radius
 *   (S l.995–1007): different radii are not built;
 * - WorldObjectSpellAreaTargetCheck (S l.9488–9549): the exact distance (3D) to the destination at most the radius,
 *   plus the unit's combat reach for a player's spell against a unit no player controls (S l.9502–9519); then
 *   TARGET_CHECK_ENEMY (S l.9411–9416): a living creature the raid fights (isAttackable; no totems here), never the
 *   caster;
 * - MaxAffectedTargets: each area list cut to it at random (limitTargets; charmed runners [Fable, 7 Dec 2026, Q1]).
 * Not modelled: line of sight from the destination (CheckEffectTarget S l.8417–8429; no S1 arena has walls), the
 * grid's cell area (Cell::VisitObjects visits the cells within the radius only, CellImpl.h l.42–54), creatures
 * avoiding or immune to AoE (S l.9530–9547). The order is by unit id (AzerothCore's is the grid's): our own
 * deterministic choice, which orders the targets' hit and crit rolls.
 */
export function effectTargets(world: World, caster: Unit, explicit: Unit | null, spell: SpellInfo, ctx?: CastContext): Unit[] {
  const kind = targetKind(spell);
  if (kind === "split" || kind === "casterAndArea" || kind === "entryArea") throw new Error(`spell ${spell.id}: selectTargets gives a ${kind} spell's targets with their masks`);
  if (kind === "caster") return [caster];
  if (kind === "casterAndMaster" || kind === "master") {
    const master = caster.owner === undefined ? undefined : world.units[caster.owner];
    const masters = master?.alive ? [master] : [];
    return kind === "master" ? masters : [caster, ...masters];
  }
  // TARGET_UNIT_PET: GetGuardianPet, else GetCharm (SelectImplicitCasterObjectTargets S l.1868–1874), checked by AddUnitTarget's CheckTarget
  // (a dead pet is no target: pet.ts petOf). A charm is not built: none of the runners charms.
  if (kind === "pet" || kind === "casterAndPet") {
    const pet = petOf(world, caster);
    const pets = pet ? [pet] : [];
    return kind === "pet" ? pets : [caster, ...pets];
  }
  // A destination's effects take no unit (their work is HANDLE_HIT's at the destination, landAll); a totem summon's neither.
  if (kind === "dest" || kind === "summon") return [];
  if (kind === "destAndCaster") return [caster];
  if (kind === "cone") return limitTargets(world, caster, spell, coneTargets(world, caster, spell, ctx));
  if (kind === "destArea") {
    // SelectImplicitAreaTargets (S l.1341–1386) at the cast's destination (castable.ts planCast, kept in the context: launch), as
    // enemyAreaAtChannel; the radius the area effect's with SPELLMOD_RADIUS (SI l.554–571).
    const dest = ctx?.dest;
    if (!dest) throw new Error(`spell ${spell.id}: TARGET_UNIT_DEST_AREA_ENEMY without the cast's destination (castable.ts planCast)`);
    if (isObjectSrcArea(spell) && !ctx?.object) throw new Error(`spell ${spell.id}: TARGET_SRC_CASTER with a persistent area from a unit caster (its source the caster, its area at CheckDst) is not built`);
    // CalcRadius(m_caster) takes the owner's spell mods for a GameObject (GetSpellModOwner O l.3369–3373), as the caster's here.
    const radius = applyModF(caster, spell, OP.RADIUS, spell.effects.find(atDestAreaEnemy)!.radius, ctx);
    return limitTargets(world, caster, spell, areaAroundPoint(world, caster, dest, radius, !ctx?.object).filter((u) => checkTargetCreatureType(world, spell, u)));
  }
  if (kind === "enemyAreaAtChannel") {
    // SelectImplicitAreaTargets (S l.1341–1386) at the channel's destination: WorldObjectSpellAreaTargetCheck (S l.9503–9519) with
    // TARGET_CHECK_ENEMY (S l.9411–9416), as areaAround.
    const dest = ctx?.channelDest;
    if (!dest) throw new Error(`spell ${spell.id}: TARGET_DEST_CHANNEL_TARGET without the channel's destination (SAE l.6256–6259)`);
    const radius = applyModF(caster, spell, OP.RADIUS, spell.effects[0]!.radius, ctx);
    const found = areaAroundPoint(world, caster, dest, radius).filter((u) => checkTargetCreatureType(world, spell, u));
    // The script's OnObjectAreaTargetSelect of effect 0 (S l.1371–1374; Mind Sear's 53022, spell_pri_mind_sear), before the limit (l.1409–1418).
    const area = oneScript(spell, "OnObjectAreaTargetSelect", (s) => s.areaTargets?.[0]);
    if (spell.effects.length > 1 && spell.effects.some((e) => e.i > 0 && oneScript(spell, "OnObjectAreaTargetSelect", (s) => s.areaTargets?.[e.i])))
      throw new Error(`spell ${spell.id}: an area hook on a later effect of a channel's area is not built`);
    const kept = area ? inScript(area.name, () => area.hook(world, caster, found, [], explicit)) : found;
    if (kept === "finish") throw new Error(`spell ${spell.id}: a FinishCast from a channel's area hook is not built`);
    return limitTargets(world, caster, spell, kept);
  }
  if (kind === "chain" && spell.cast.targetCreatureType) throw new Error(`spell ${spell.id}: TargetCreatureType of a chain spell (CheckTarget SI l.1819 at each jump) is not built`);
  if (kind === "explicit") {
    if (!explicit) throw new Error(`spell ${spell.id}: a target spell cast without a target`);
    // AddUnitTarget's CheckTarget (S l.2406–2410) with its creature type (SI l.1819–1825); a cast CheckCast passed has it already (S l.6109–6113).
    return checkTargetCreatureType(world, spell, explicit) ? [explicit] : [];
  }
  if (kind === "chain") {
    if (!explicit) throw new Error(`spell ${spell.id}: a chain cast without a target`);
    // The primary target is added before the chain (S l.1949); the chain adds maxTargets − 1 more (l.1943).
    const count = chainCount(caster, spell, ctx);
    if (count <= 1) return [explicit];
    // The chain's targets go through the scripts' OnObjectAreaTargetSelect of the effect (S l.1947–1948: the primary target was added
    // before, so the hook sees the jumps only): spell_pal_seal_of_command's FilterTargets on 20424 (PAL l.235–240), which reads the
    // cast's MaxAffectedTargets (ctx.maxAffectedTargets).
    const jumps = chainTargets(world, caster, explicit, spell, count - 1);
    const area = oneScript(spell, "OnObjectAreaTargetSelect", (s) => s.areaTargets?.[spell.effects[0]!.i]);
    if (spell.effects.some((e) => e.i > 0 && oneScript(spell, "OnObjectAreaTargetSelect", (s) => s.areaTargets?.[e.i]))) throw new Error(`spell ${spell.id}: an area hook on a later effect of a chain is not built`);
    const kept = area ? inScript(area.name, () => area.hook(world, caster, jumps, [], explicit, undefined, undefined, ctx)) : jumps;
    if (kept === "finish") throw new Error(`spell ${spell.id}: a FinishCast from a chain's area hook is not built`);
    return [explicit, ...kept];
  }
  if (kind === "partyAreaAtChannel") {
    // SelectImplicitAreaTargets (S l.1341–1386) at the channel's destination, the referer the caster (reference DEST, l.1347–1350);
    // TARGET_CHECK_PARTY (S l.9425–9432): IsValidAssistTarget and the caster's IsInPartyWith (friendly.ts), alive; the exact 3D distance at
    // most the radius (S l.9503–9519, no reach bonus between players), by unit id.
    const dest = ctx?.channelDest;
    if (!dest) throw new Error(`spell ${spell.id}: TARGET_DEST_CHANNEL_TARGET without the channel's destination (SAE l.6256–6259)`);
    const radius = applyModF(caster, spell, OP.RADIUS, spell.effects[0]!.radius, ctx);
    return limitTargets(world, caster, spell, inWorld(world).filter((u) => u.alive && isValidAssistTarget(world, caster, u) && isInPartyWith(caster, u, world)
      && f(Math.sqrt(pointDistSq(dest, u.pos, u.z, `spell ${spell.id}'s channel destination and ${u.name}`))) <= radius));
  }
  if (kind === "partyAreaAtTarget") {
    // TargetA adds the explicit target (S l.1700–1712); TargetB's area (SelectImplicitAreaTargets S l.1341–1424) is around it, the referer
    // the last unit added for the effect (that target): TARGET_CHECK_PARTY (S l.9425–9432), IsValidAssistTarget from the caster and the
    // referer's IsInPartyWith (friendly.ts), alive; the exact 3D distance to it at most the radius with SPELLMOD_RADIUS (no reach bonus
    // between players, S l.9503–9519; no leeway for 37, l.1394–1404). The explicit target first (AddUnitTarget merges it), then by unit id.
    if (!explicit) throw new Error(`spell ${spell.id}: a party area at a target, cast without a target`);
    const radius = applyModF(caster, spell, OP.RADIUS, spell.effects[0]!.radius, ctx);
    const centre = { x: explicit.pos.x, y: explicit.pos.y, ...(explicit.z !== undefined ? { z: explicit.z } : {}) };
    // MaxAffectedTargets cuts TargetB's area list, the explicit target in it when it is in the area (limitTargets).
    const area = limitTargets(world, caster, spell, inWorld(world).filter((u) => u.alive && isValidAssistTarget(world, caster, u) && isInPartyWith(explicit, u, world)
      && f(Math.sqrt(pointDistSq(centre, u.pos, u.z, `spell ${spell.id}'s target ${explicit.name} and ${u.name}`))) <= radius));
    return [explicit, ...area.filter((u) => u !== explicit).sort((a, b) => a.id - b.id)];
  }
  if (kind === "allyArea" || kind === "allyCasterArea") {
    const lists = allyAreaLists(world, caster, allyAreaCentre(caster, explicit, spell, kind), spell, ctx, explicit);
    if (!lists) throw new Error(`spell ${spell.id}: a script's FinishCast in the target selection (effectTargets) is selectTargets' case`);
    return [...new Set(lists.flat())].sort((a, b) => a.id - b.id);
  }
  // The area effects' radius (one for all, targetKind): the first effect at an area (its TargetB 15 or 16), effect 0 of every area spell
  // before Thunderstorm, whose effect 1 is at the caster alone (isCasterSelfEffect).
  const radius = applyModF(caster, spell, OP.RADIUS, spell.effects.find((e) => e.targetB === 15 || e.targetB === 16)!.radius, ctx);
  // CheckTarget's creature type for each area target (SI l.1819; Holy Wrath, S6a Task 7).
  // TARGET_UNIT_SRC_AREA_ENEMY's radius + GetLeewayBonusRadius (S l.1398–1402); TARGET_UNIT_DEST_AREA_ENEMY's none.
  const leeway = spell.effects.some(isSrcAreaEffect) ? leewayRadius(caster) : 0;
  if (kind === "casterArea") return limitTargets(world, caster, spell, areaHook(world, caster, spell, explicit, areaAround(world, caster, caster, leeway ? f(radius + leeway) : radius).filter((u) => checkTargetCreatureType(world, spell, u))));
  if (!explicit) throw new Error(`spell ${spell.id}: an area at a target, cast without a target`);
  return limitTargets(world, caster, spell, areaHook(world, caster, spell, explicit, areaAround(world, caster, explicit, radius).filter((u) => checkTargetCreatureType(world, spell, u))));
}

/**
 * A script's OnObjectAreaTargetSelect (S l.1371–1374) on an enemy area at the caster or at the explicit target, before MaxAffectedTargets
 * (l.1409–1418): Starfall's star choice 53198 (spell_dru_starfall_dummy) and its splash 53190 (spell_dru_starfall_aoe), the Balance Druid,
 * 11 Dec 2026. Every effect of these kinds shares one selection here, so a hook on any but the first effect, or a FinishCast, is not built.
 */
function areaHook(world: World, caster: Unit, spell: SpellInfo, explicit: Unit | null, found: Unit[]): Unit[] {
  const area = oneScript(spell, "OnObjectAreaTargetSelect", (s) => s.areaTargets?.[spell.effects[0]!.i]);
  // A hook registered on EFFECT_ALL (one filter for every effect: spell_dk_aotd_taunt, 17 Dec 2026) filters the shared selection once.
  if (spell.effects.some((e) => e.i > 0 && oneScript(spell, "OnObjectAreaTargetSelect", (s) => s.areaTargets?.[e.i]) && oneScript(spell, "OnObjectAreaTargetSelect", (s) => s.areaTargets?.[e.i])?.hook !== area?.hook))
    throw new Error(`spell ${spell.id}: an area hook on a later effect of a shared area selection is not built`);
  if (!area) return found;
  const kept = inScript(area.name, () => area.hook(world, caster, found, [], explicit));
  if (kept === "finish") throw new Error(`spell ${spell.id}: a FinishCast from an area hook is not built`);
  return kept;
}

/**
 * The units a cast takes and each unit's effect mask (m_UniqueTargetInfo, Spell::AddUnitTarget S l.2395–2459):
 * - a "split" spell's effects in index order (SelectSpellTargets S l.869–946), each adding its units; a unit already listed gains
 *   the effect's bit and no new hit roll (S l.2421–2436);
 * - every other kind: every effect for each of effectTargets' units;
 * then each effect the unit is immune to leaves its mask (IsImmunedToSpellEffect, S l.2413–2416; spells/immunity.ts). A target
 * immune to every effect stays listed: SpellHitResult makes it SPELL_MISS_IMMUNE (O l.3755–3772, rollHit).
 * `masks` is null when every unit takes every effect (the paths before S2a3), else one mask per unit.
 */
export function selectTargets(world: World, caster: Unit, explicit: Unit | null, spell: SpellInfo, ctx?: CastContext, at?: number): { units: Unit[]; masks: number[] | null; finished?: true } {
  const all = spell.effects.reduce((m, e) => m | (1 << e.i), 0);
  const immuneBits = (u: Unit): number => spell.effects.reduce((m, e) => (isImmuneToEffect(world, u, spell, e, caster) ? m | (1 << e.i) : m), 0);
  const kind = targetKind(spell);
  if (kind === "allyArea" || kind === "allyCasterArea") {
    // Each effect's own selection (S l.995–1007), merged per unit (AddUnitTarget S l.2395–2459): the first effect's order, then the
    // later effects' new units. A script's FinishCast in the selection (SpellScript::FinishCast, SpellScript.cpp l.640–644) finishes the
    // spell: Spell::_cast returns before the launch (S l.4035–4042), `finished`.
    const lists = allyAreaLists(world, caster, allyAreaCentre(caster, explicit, spell, kind), spell, ctx, explicit);
    if (!lists) return { units: [], masks: null, finished: true };
    const units: Unit[] = [], bits: number[] = [];
    lists.forEach((list, k) => {
      const i = spell.effects[k]!.i;
      for (const u of list) { const at = units.indexOf(u); if (at >= 0) bits[at]! |= 1 << i; else { units.push(u); bits.push(1 << i); } }
    });
    const masks = units.map((u, k) => bits[k]! & ~immuneBits(u));
    return { units, masks: masks.every((m) => m === all) ? null : masks };
  }
  if (kind === "entryArea") {
    // Each effect in index order adds its units (SelectSpellTargets S l.869–946, AddUnitTarget S l.2395–2459): the caster's, or the entry
    // area's (entryAreaUnits).
    // A script's OnObjectAreaTargetSelect of the area effect (S l.1371–1374) and OnObjectTargetSelect of the caster's (SelectImplicitCasterObject
    // Targets S l.1854–1905: CallScriptObjectTargetSelectHandlers, a nulled target adds nobody) run in that order (spell_dk_raise_dead).
    const units: Unit[] = [], bits: number[] = [], chosen: Unit[][] = [];
    const add = (u: Unit, i: number): void => { const k = units.indexOf(u); if (k >= 0) bits[k]! |= 1 << i; else { units.push(u); bits.push(1 << i); } };
    for (const e of spell.effects) {
      if (e.target === 1) {
        const hook = oneScript(spell, "OnObjectTargetSelect", (s) => s.objectTarget?.[e.i]);
        const kept = hook ? inScript(hook.name, () => hook.hook(world, caster, caster)) : caster;
        if (kept) add(kept, e.i);
        chosen.push(kept ? [kept] : []);
        continue;
      }
      const found = entryAreaUnits(world, caster, spell, e, ctx);
      const hook = oneScript(spell, "OnObjectAreaTargetSelect", (s) => s.areaTargets?.[e.i]);
      const kept = hook ? inScript(hook.name, () => hook.hook(world, caster, found, chosen, explicit, at)) : found;
      if (kept === "finish") throw new Error(`spell ${spell.id}: a FinishCast from an entry area's hook is not built`);
      for (const u of kept) add(u, e.i);
      chosen.push(kept);
    }
    return { units, masks: units.map((u, k) => bits[k]! & ~immuneBits(u)) };
  }
  if (kind === "destAndCaster") {
    // The caster takes the effects at TARGET_UNIT_CASTER only (AddUnitTarget's mask, S l.2395–2459); the destination's take no unit.
    const mine = spell.effects.reduce((m, e) => (e.target === 1 ? m | (1 << e.i) : m), 0);
    return { units: [caster], masks: [mine & ~immuneBits(caster)] };
  }
  if (kind === "casterArea" && spell.effects.some((e) => isCasterSelfEffect(spell, e))) {
    // Thunderstorm 59159: the area's units take the area effects (0 and 2: one selection, the same pair and radius, S l.995–1007), the caster
    // the effects at TARGET_UNIT_CASTER alone (1), each unit added by the first effect that selects it, in effect order (SelectSpellTargets
    // S l.869–946, AddUnitTarget S l.2395–2459). The caster is never in the enemy area (areaAround). The src triggers and idle DUMMYs keep
    // their bits on the area's units as before.
    const self = spell.effects.reduce((m, e) => (isCasterSelfEffect(spell, e) ? m | (1 << e.i) : m), 0);
    const areaUnits = effectTargets(world, caster, explicit, spell, ctx);
    const areaMasks = areaUnits.map((u) => (all & ~self) & ~immuneBits(u));
    const firstSelf = spell.effects.find((e) => isCasterSelfEffect(spell, e))!.i, firstArea = spell.effects.find(isSrcAreaEffect)!.i;
    const units = firstSelf < firstArea ? [caster, ...areaUnits] : [...areaUnits, caster];
    const masks = firstSelf < firstArea ? [self & ~immuneBits(caster), ...areaMasks] : [...areaMasks, self & ~immuneBits(caster)];
    return { units, masks };
  }
  if (kind === "destArea") {
    // The area's units take the effects at TARGET_UNIT_DEST_AREA_ENEMY only (AddUnitTarget's mask, S l.2395–2459); the destination's take none.
    const area = spell.effects.reduce((m, e) => (atDestAreaEnemy(e) ? m | (1 << e.i) : m), 0);
    const units = effectTargets(world, caster, explicit, spell, ctx);
    return { units, masks: units.map((u) => area & ~immuneBits(u)) };
  }
  if (kind === "casterAndArea") {
    // effect order (S l.869–946): the caster first (its aura effects' bits), then the area's units (the DUMMY's bits), by unit id as
    // areaAround. The area's radius with SPELLMOD_RADIUS (SI l.554–571), no leeway for 16 (S l.1394–1404). The script's OnObjectAreaTargetSelect
    // of the area effect (S l.1371–1374), `chosen` holding the caster's list of the effects before it; its FinishCast finishes the spell
    // (SpellScript.cpp l.640–644; Spell::_cast returns before the launch, S l.4035–4042): `finished`.
    const areaEffects = spell.effects.filter(isCasterAreaDummy);
    if (areaEffects.length > 1 && areaEffects.slice(1).some((e) => oneScript(spell, "OnObjectAreaTargetSelect", (s) => s.areaTargets?.[e.i])))
      throw new Error(`spell ${spell.id}: an area hook on a later area effect of a shared selection is not built`);
    const radius = applyModF(caster, spell, OP.RADIUS, areaEffects[0]!.radius, ctx);
    const found = areaAround(world, caster, caster, radius).filter((u) => checkTargetCreatureType(world, spell, u));
    const hook = oneScript(spell, "OnObjectAreaTargetSelect", (s) => s.areaTargets?.[areaEffects[0]!.i]);
    const before = spell.effects.some((e) => isCasterAuraEffect(e) && e.i < areaEffects[0]!.i) ? [[caster]] : [];
    const kept = hook ? inScript(hook.name, () => hook.hook(world, caster, found, before, explicit, at)) : found;
    if (kept === "finish") return { units: [], masks: null, finished: true };
    const mine = spell.effects.reduce((m, e) => (isCasterAuraEffect(e) ? m | (1 << e.i) : m), 0);
    const area = spell.effects.reduce((m, e) => (isCasterAreaDummy(e) ? m | (1 << e.i) : m), 0);
    const others = kept.filter((u) => u !== caster);
    return { units: [caster, ...others], masks: [mine & ~immuneBits(caster), ...others.map((u) => area & ~immuneBits(u))] };
  }
  if (targetKind(spell) !== "split") {
    const units = effectTargets(world, caster, explicit, spell, ctx);
    const masks = units.map((u) => all & ~immuneBits(u));
    return { units, masks: masks.every((m) => m === all) ? null : masks };
  }
  if (!explicit) throw new Error(`spell ${spell.id}: a target spell cast without a target`);
  const units: Unit[] = [], masks: number[] = [];
  const addUnit = (u: Unit, i: number): void => {
    const at = units.indexOf(u);
    if (at >= 0) masks[at]! |= 1 << i;
    else { units.push(u); masks.push(1 << i); }
  };
  for (const e of spell.effects) {
    if (EXPLICIT_TARGETS.has(e.target)) addUnit(explicit, e.i);
    else if (e.target === 1) addUnit(caster, e.i);
    // TARGET_DEST_TARGET_ENEMY moves the destination to the explicit target (S l.1781–1789), whatever an earlier effect set;
    // the area's radius is the effect's own with SPELLMOD_RADIUS (SI l.554–571).
    else if (e.target === 53) for (const u of limitTargets(world, caster, spell, areaAround(world, caster, explicit, applyModF(caster, spell, OP.RADIUS, e.radius, ctx)))) addUnit(u, e.i);
    // 47 (TARGET_DEST_CASTER_FRONT): a destination only, no unit (targetKind).
  }
  return { units, masks: units.map((u, i) => masks[i]! & ~immuneBits(u)) };
}

/** SPELL_AURA_MOD_MAX_AFFECTED_TARGETS (SAD l.340). */
const MOD_MAX_AFFECTED_TARGETS = 277;
/**
 * Spell::SelectImplicitAreaTargets's MaxAffectedTargets (S l.1413–1418; charmed runners [Fable, 7 Dec 2026, Q1]): the spell's limit + the
 * caster's MOD_MAX_AFFECTED_TARGETS affecting it (GetTotalAuraModifierByAffectMask), then Acore::Containers::RandomResize (Containers.h
 * l.79–109): each candidate in turn is kept when urand(1, left to process) is at most the number still to keep, one draw per candidate,
 * from the caster's random source. The candidates' order is [I]: raid order, then unit id (the raid's units are made in raid order, so the
 * area lists' unit id order is it; the server's is its grid's).
 */
function limitTargets(world: World, caster: Unit, spell: SpellInfo, list: Unit[]): Unit[] {
  let max = spell.cast.maxTargets;
  if (!max || !list.length) return list;
  max += auraEffectsOf(caster).filter((e) => e.aura === MOD_MAX_AFFECTED_TARGETS && isAffected(spell, e.family, e.classMask)).reduce((a, e) => a + e.amount, 0);
  if (list.length <= max) return list;
  return randomResize(world, caster, list, max);
}

/**
 * Acore::Containers::RandomResize (Containers.h l.79–109) of a list longer than `max`, from the caster's random source: each candidate in turn
 * is kept when urand(1, left to process) is at most the number still to keep. A list of `max` or fewer is kept as it is, with no draw.
 */
export function randomResize<T>(world: World, caster: Unit, list: T[], max: number): T[] {
  if (list.length <= max) return list;
  const rng = unitRng(world, caster);
  const kept: T[] = [];
  let keep = max, left = list.length;
  for (const u of list) {
    if (range(rng, 1, left) <= keep) { kept.push(u); keep--; }
    left--;
  }
  return kept;
}

/**
 * WorldObjectSpellAreaTargetCheck for an area at a destination (S l.9503–9519) and TARGET_CHECK_ENEMY (S l.9411–9416)
 * around `center`: the exact distance at most the radius, plus the unit's combat reach for a player's spell against a
 * unit no player controls; a living attackable unit, never the caster. Sorted by unit id (our own deterministic choice).
 */
function areaAround(world: World, caster: Unit, center: Unit, radius: number): Unit[] {
  return areaAroundPoint(world, caster, { x: center.pos.x, y: center.pos.y, ...(center.z !== undefined ? { z: center.z } : {}) }, radius);
}

/** TARGET_UNIT_CONE_ENEMY_24 / _54 / _104 (SharedDefines.h), the cones of SelectImplicitConeTargets (S l.1272–1335). */
const CONE_ENEMY_104 = 104, CONE_TARGETS: ReadonlySet<number> = new Set([24, 54, 104]);
/** The spells with a SPELL_ATTR0_CU_CONE_BACK or _LINE (SpellMgr l.3510–3511: SpellVisual 3879) or a spell_cone row: none is built. */
const CONE_BACK_VISUAL = 3879;

/**
 * Spell::SelectImplicitConeTargets (S l.1272–1335) for TARGET_UNIT_CONE_ENEMY_104 (Cone of Cold 42931, charmed runners Task 11):
 * - the angle G3D::toRadians(104), as a float; a spell_cone row would set it (none for 42931: spell_cone.sql and the updates, checked
 *   7 Dec 2026), SPELL_ATTR0_CU_CONE_BACK (SpellVisual 3879, SpellMgr l.3510–3511) and _LINE turn it (not built: an error);
 * - the radius CalcRadius with SPELLMOD_RADIUS times RadiusMod 1, plus the caster's GetLeewayBonusRadius (castable.ts leewayRadius);
 * - WorldObjectSpellConeTargetCheck (S l.9558–9573): a target within the caster's boundary radius (Unit::IsWithinBoundaryRadius,
 *   swing.ts) or in front within the angle (isInFront: HasInArc without a target radius, meleeTable.ts hasInArc); then the area check
 *   with the reference CASTER (S l.9521–9524): Unit::IsWithinDist3d from the caster, the exact distance² below (radius + the target's
 *   object size, its combat reach)², strictly (O l.1359–1362); then TARGET_CHECK_ENEMY (isEnemyOf: a charmed player's raid, Task 5), alive,
 *   never the caster; CheckTarget's creature type.
 * By unit id (our own deterministic order, as areaAround). Not modelled: line of sight.
 */
function coneTargets(world: World, caster: Unit, spell: SpellInfo, ctx?: CastContext): Unit[] {
  if (spell.cast.visual?.[0] === CONE_BACK_VISUAL) throw new Error(`spell ${spell.id}: SPELL_ATTR0_CU_CONE_BACK (SpellMgr l.3510–3511) is not built`);
  const angle = f(CONE_ENEMY_104 * Math.PI / 180);
  const radius = f(applyModF(caster, spell, OP.RADIUS, spell.effects[0]!.radius, ctx) + leewayRadius(caster));
  // The same answer as the server's order (every check is pure); the enemy and the distance first, so a unit outside asks no boundary radius.
  return inWorld(world).filter((u) => u !== caster && u.alive && isEnemyOf(world, caster, u)
    && distSq(caster, u) < f(f(radius + f(u.combatReach)) * f(radius + f(u.combatReach)))
    && (withinBoundaryRadius(world, caster, u) || hasInArc(caster, u, angle)) && !outOfAreas(world, u) && checkTargetCreatureType(world, spell, u));
}

/**
 * areaAround at a point (a channel's destination, S8a2 Task 13): the same check from the point, 3D when both heights are known. `unitCaster`
 * false: m_caster is a GameObject (a trap's cast), whose check adds no target reach (S l.9503–9508: _caster->ToUnit() is null).
 */
function areaAroundPoint(world: World, caster: Unit, center: Point, radius: number, unitCaster = true): Unit[] {
  const reachCounts = (u: Unit): boolean => unitCaster && caster.kind === "player" && u.kind !== "player";
  // isEnemyOf: a charmed player is an enemy (charmed runners Task 5)
  return inWorld(world).filter((u) => u !== caster && u.alive && isEnemyOf(world, caster, u)
    && f(Math.sqrt(distSqToPoint(u, center))) <= (reachCounts(u) ? f(radius + f(u.combatReach)) : radius) && !outOfAreas(world, u));
}

/** reach.ts distSq from a unit to a point: the height part only when both are known. */
function distSqToPoint(a: Unit, p: Point): number {
  const dx = f(f(a.pos.x) - f(p.x)), dy = f(f(a.pos.y) - f(p.y));
  const dz = a.z === undefined || p.z === undefined ? 0 : f(f(a.z) - f(p.z));
  return f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz));
}

/**
 * The area lists of an ally area at the explicit target (isAllyAreaAtTarget) or at the caster (isAllyAreaAtCaster), one per effect in effect
 * order (Spell::SelectImplicitAreaTargets S l.1341–1386), or null when a script's hook finished the cast (FinishCast):
 * - the centre is the destination, the explicit target's position (TARGET_DEST_TARGET_ANY, S l.1781–1789; TARGET_DEST_DEST keeps it) or the
 *   caster's (TARGET_DEST_CASTER, S l.1431);
 * - the radius is CalcRadius with the caster's SPELLMOD_RADIUS (SI l.554–571);
 * - WorldObjectSpellAreaTargetCheck for reference DEST (S l.9503–9519): the exact distance (3D) at most the radius, without a combat-reach
 *   bonus between players (both controlled by a player); TARGET_CHECK_ALLY (S l.9420–9424): IsValidAssistTarget (friendly.ts: a raid
 *   player, the caster too), alive (CheckTarget SI l.1806–1807);
 * - then the spell script's OnObjectAreaTargetSelect of that effect (S l.1371–1374; SpellScript.areaTargets), which sees the lists the
 *   earlier effects ended with.
 * The order before the hooks is by unit id (the engine's area rule; AzerothCore's is the grid's).
 */
function allyAreaLists(world: World, caster: Unit, centre: Unit, spell: SpellInfo, ctx?: CastContext, explicit: Unit | null = null): Unit[][] | null {
  const dest = { x: centre.pos.x, y: centre.pos.y, ...(centre.z !== undefined ? { z: centre.z } : {}) };
  // OnObjectAreaTargetSelect replaces the effect's list: one script's per effect (scriptCalls.ts oneScript).
  const areaHook = (i: number) => oneScript(spell, "OnObjectAreaTargetSelect", (s) => s.areaTargets?.[i]);
  const lists: Unit[][] = [];
  const radiusOf = (e: EffectData): number => applyModF(caster, spell, OP.RADIUS, e.radius, ctx);
  for (const [k, e] of spell.effects.entries()) {
    const area = areaHook(e.i), hook = area?.hook;
    // An earlier effect of the same target pair and radius (CalcRadius with the caster's mods) and the same area hooks selected for this one
    // too (S l.988–1007: processedEffectMask; CheckScriptEffectImplicitTargets S l.9127–9148 compares which effects the hooks affect: here
    // the same hook function, as an EFFECT_ALL registration gives every effect, Divine Hymn's 64844): it takes that list, with no new
    // search and no second hook call. ImplicitTargetConditions are not exported (no kit spell has one [I]).
    const shared = spell.effects.slice(0, k).findIndex((o) => o.target === e.target && o.targetB === e.targetB
      && radiusOf(o) === radiusOf(e) && areaHook(o.i)?.hook === hook);
    if (shared >= 0) { lists.push(lists[shared]!); continue; }
    // An effect at TARGET_UNIT_CASTER beside a party area (isPartyAreaAtCaster): the caster (S l.1854–1863), checked by CheckTarget (alive).
    if (e.target === 1 && e.targetB === 0) {
      if (area) throw new Error(`spell ${spell.id}: an area hook on an effect at the caster is not built`);
      lists.push(caster.alive ? [caster] : []);
      continue;
    }
    const radius = radiusOf(e);
    // TARGET_UNIT_CASTER_AREA_PARTY (isPartyAreaAtCaster): the party check and IsWithinDist3d (O l.1354–1357: IsInDist with the target's
    // GetObjectSize, its combat reach; Position.h l.221–224: the squared distance below the squared sum).
    const party = e.target === CASTER_AREA_PARTY || e.target === CASTER_AREA_RAID;
    const near = (u: Unit): boolean => {
      const sq = pointDistSq(dest, u.pos, u.z, `spell ${spell.id}'s destination and ${u.name}`);
      if (!party) return f(Math.sqrt(sq)) <= radius;
      const reach = f(radius + u.combatReach);
      return sq < f(reach * reach);
    };
    const grouped = (u: Unit): boolean => (e.target === CASTER_AREA_RAID ? isInRaidWith(caster, u) : isInPartyWith(caster, u, world));
    const list = inWorld(world).filter((u) => u.alive && isValidAssistTarget(world, caster, u) && (!(party || e.targetB === SRC_AREA_PARTY) || grouped(u)) && near(u));
    // The cast's original caster (Spell::m_originalCaster, GetOriginalCaster: the caster itself when none is named) for the hook (17 Dec 2026).
    const original = ctx?.originalCaster !== undefined ? world.units[ctx.originalCaster] ?? null : caster;
    const kept = area ? inScript(area.name, () => area.hook(world, caster, list, lists, explicit, undefined, original)) : list;
    if (kept === "finish") return null;
    // After the script's area hook (S l.1409–1418).
    lists.push(limitTargets(world, caster, spell, kept));
  }
  return lists;
}

/**
 * The centre of an ally area: the explicit target's position (TARGET_DEST_TARGET_ANY 63, S l.1781–1789) or the caster's (TARGET_DEST_CASTER
 * 18, SelectImplicitCasterDestTargets S l.1431: no explicit target needed).
 */
function allyAreaCentre(caster: Unit, explicit: Unit | null, spell: SpellInfo, kind: "allyArea" | "allyCasterArea"): Unit {
  if (kind === "allyCasterArea") return caster;
  if (!explicit) throw new Error(`spell ${spell.id}: an ally area at a target, cast without a target`);
  return explicit;
}

/** SPELL_ATTR2_CHAIN_FROM_CASTER (SharedDefines.h l.456: Heart Strike 55262), SPELL_ATTR4_BOUNCY_CHAIN_MISSILES (l.536). */
const CHAIN_FROM_CASTER = { ex: 2, bit: 0x00001000 }, BOUNCY_CHAIN_MISSILES = { ex: 4, bit: 0x00040000 };
/** TARGET_UNIT_TARGET_CHAINHEAL_ALLY (SharedDefines.h). */
const CHAINHEAL_ALLY = 45;

/** SelectImplicitChainTargets's maxTargets (S l.1931–1933): ChainTarget with SPELLMOD_JUMP_TARGETS, a uint32. */
const chainCount = (caster: Unit, spell: SpellInfo, ctx?: CastContext): number => Math.max(0, Math.trunc(applyModF(caster, spell, OP.JUMP_TARGETS, chainOf(spell), ctx)));

/**
 * SearchChainTargets (S l.2204–2299) of a melee spell, which does not bounce far (l.2234–2236):
 * - the jump radius is 10 yd for melee (l.2208–2226); spell_jump_distance (l.2229–2231) is not exported, and no kit
 *   spell has a row;
 * - the chain source is the primary target, or the caster with SPELL_ATTR2_CHAIN_FROM_CASTER (l.2243), which stays the
 *   source (l.2292–2293);
 * - the candidates (SearchAreaTargets with the reason Chain, l.2244): IsWithinDist3d of the source, the exact
 *   distance² < (10 + the unit's object size, its combat reach)² for every unit (S l.9497–9501, O l.1359–1362,
 *   Position.h l.226–229), and TARGET_CHECK_ENEMY; without the primary target (l.2246), in front of the caster
 *   (HasInArc π, l.2249–2251);
 * - `count` times the candidate closest to the source (GetDistanceOrder O l.1446–1467: strictly closer than the one
 *   found, so the first in the list on a tie), which becomes the next source (l.2292–2293, but for CHAIN_FROM_CASTER).
 * A melee chain with SPELL_ATTR4_BOUNCY_CHAIN_MISSILES bounces far (l.2234–2236; Hammer of the Righteous 53595, S6a Task 6): the search
 * radius is the jump radius × `count` (l.2239–2241), with no in-front filter (l.2249), and the first candidate taken must be within the
 * jump radius of the source (IsWithinDist with both object sizes, O l.1261–1290; l.2270–2271), a closer one replacing it (l.2273–2274);
 * none within it ends the chain.
 * A ranged chain jumps 7.5 yd (l.2210–2212; Avenger's Shield 48827, bouncing); a magic one 10 yd, bouncing (Chain Lightning 49271). None
 * chains and chain heals are not built. Line of sight is not modelled (no arena here has walls).
 */
function chainTargets(world: World, caster: Unit, primary: Unit, spell: SpellInfo, count: number): Unit[] {
  // A chain heal (TARGET_UNIT_TARGET_CHAINHEAL_ALLY 45, S l.1944: isChainHeal; Chain Heal 55459): the jump radius 12.5 yd (l.2219–2222),
  // bouncing far (a magic spell, l.2233–2236), the search radius 12.5 × count around the primary target, TARGET_CHECK_ALLY (SI l.258:
  // IsValidAssistTarget, the caster too), without the primary (l.2246); each jump takes the candidate with the largest health deficit above
  // 0 within the jump radius of the source (IsWithinDist with both object sizes, l.2258–2272), the first in the list on a tie, and becomes
  // the source. None with a deficit ends the chain.
  if (spell.effects.some((e) => e.target === CHAINHEAL_ALLY)) {
    if (!spell.effects.every((e) => e.target === CHAINHEAL_ALLY)) throw new Error(`spell ${spell.id}: a chain heal beside other targets is not built`);
    if (hasAttr(spell, CHAIN_FROM_CASTER)) throw new Error(`spell ${spell.id}: a chain heal from the caster is not built`);
    const jumpHeal = 12.5, searchHeal = f(jumpHeal * count);
    const pool = inWorld(world).filter((u) => u !== primary && u.alive && isValidAssistTarget(world, caster, u)
      && distSq(u, primary) < f(f(searchHeal + f(u.combatReach)) * f(searchHeal + f(u.combatReach))));
    const within = (from: Unit, u: Unit): boolean => { const max = f(f(jumpHeal + f(from.combatReach)) + f(u.combatReach)); return distSq(from, u) < f(max * max); };
    const out: Unit[] = [];
    let from = primary;
    while (out.length < count) {
      let best = -1, deficit = 0;
      for (let i = 0; i < pool.length; i++) {
        const u = pool[i]!, d = u.maxHp - u.hp;
        if (d > deficit && within(from, u)) { best = i; deficit = d; }
      }
      if (best < 0) break;
      const [next] = pool.splice(best, 1);
      out.push(next!);
      from = next!;
    }
    return out;
  }
  if (spell.cast.dmgClass !== DMG_CLASS.MELEE && spell.cast.dmgClass !== DMG_CLASS.RANGED && spell.cast.dmgClass !== DMG_CLASS.MAGIC)
    throw new Error(`spell ${spell.id}: a chain of damage class ${spell.cast.dmgClass} (S l.2208–2238) is not built`);
  // The jump radius: 10 yd for melee, 7.5 yd for ranged (S l.2208–2216; Avenger's Shield, S6a Task 7), 10 yd for a magic chain that is no
  // chain heal (l.2217–2224; Chain Lightning). spell_jump_distance is not exported. A magic chain bounces far (l.2233–2236).
  const jump = spell.cast.dmgClass === DMG_CLASS.RANGED ? 7.5 : 10;
  const bouncing = hasAttr(spell, BOUNCY_CHAIN_MISSILES) || spell.cast.dmgClass === DMG_CLASS.MAGIC;
  const search = bouncing ? f(jump * count) : jump;
  const fromCaster = hasAttr(spell, CHAIN_FROM_CASTER);
  let source = fromCaster ? caster : primary;
  // isEnemyOf: a charmed player is an enemy (charmed runners Task 5)
  const candidates = inWorld(world).filter((u) => u !== caster && u !== primary && u.alive && isEnemyOf(world, caster, u)
    && distSq(u, source) < f(f(search + f(u.combatReach)) * f(search + f(u.combatReach))) && (bouncing || hasInArc(caster, u, Math.PI)));
  const withinJump = (from: Unit, u: Unit): boolean => { const max = f(f(jump + f(from.combatReach)) + f(u.combatReach)); return distSq(from, u) < f(max * max); };
  const out: Unit[] = [];
  while (out.length < count && candidates.length) {
    let best = -1;
    for (let i = 0; i < candidates.length; i++) {
      if (best < 0) { if (!bouncing || withinJump(source, candidates[i]!)) best = i; }
      else if (distSq(source, candidates[i]!) < distSq(source, candidates[best]!)) best = i;
    }
    if (best < 0) break;
    const [next] = candidates.splice(best, 1);
    out.push(next!);
    if (!fromCaster) source = next!;
  }
  return out;
}

/**
 * The destination targets that take no unit: TARGET_DEST_DYNOBJ_ENEMY 28 (Death and Decay 49938) and TARGET_DEST_DEST 87
 * (SI l.220–321: TARGET_OBJECT_TYPE_DEST). A spell all of whose effects have one is cast at the destination (castable.ts
 * planCast's `dest`).
 */
const DEST_TARGETS: ReadonlySet<number> = new Set([28, 87]);

/**
 * The target pairs a "split" spell's effects may have (Pestilence 50842): the explicit target (6, 25), a destination in front of the
 * caster that hits no unit (47 with no TargetB), an area at the explicit target (53 with 16).
 */
const SPLIT_PAIRS: ReadonlySet<string> = new Set(["6/0", "25/0", "47/0", "53/16", "21/0", "1/0", "57/0"]);

/** The kind of targets effectTargets (selectTargets for "split") selects for the spell; the kinds and areas it does not build are an error. */
export function targetKind(spell: SpellInfo): "caster" | "casterAndMaster" | "master" | "pet" | "casterAndPet" | "casterAndArea" | "explicit" | "chain" | "area" | "casterArea" | "allyArea" | "allyCasterArea" | "partyAreaAtChannel" | "partyAreaAtTarget" | "enemyAreaAtChannel" | "dest" | "destAndCaster" | "destArea" | "cone" | "split" | "summon" | "objectTriggers" | "entryArea" {
  // Every effect TARGET_UNIT_CASTER 1 with TARGET_UNIT_MASTER 27 (Culling the Herd's 70893, S8a2 Task 7): TargetA adds the caster, TargetB
  // its GetCharmerOrOwnerUnit (SelectImplicitCasterObjectTargets S l.1854–1905: l.1865–1867, checked by AddUnitTarget's CheckTarget). Every
  // effect at TARGET_UNIT_MASTER alone (Invigoration's 53412): the master only.
  // TARGET_UNIT_SRC_AREA_ENTRY 7 at TARGET_SRC_CASTER 22 by its implicit-target conditions (ENTRY_AREA_CONDITIONS), beside effects at the
  // caster: each effect its own selection (SelectSpellTargets S l.869–946), merged per unit (selectTargets).
  // Raise Dead 46584 (17 Dec 2026): TARGET_UNIT_DEST_AREA_ENTRY 8 at TARGET_DEST_CASTER 18 without conditions (UNCONDITIONED_ENTRY_AREAS), its
  // DUMMY at the caster beside it.
  // A resurrection's one effect takes the explicit dead player (S l.2091–2096; launchResurrection).
  if (isResurrection(spell) && spell.effects.length === 1) return "explicit";
  if (spell.effects.some((e) => isEntryAreaEffect(spell, e)) && spell.effects.every((e) => isEntryAreaEffect(spell, e) || (e.target === 1 && e.targetB === 0))) return "entryArea";
  if (spell.effects.length > 0 && spell.effects.every((e) => e.target === 1 && e.targetB === UNIT_MASTER)) return "casterAndMaster";
  if (spell.effects.length > 0 && spell.effects.every((e) => e.target === UNIT_MASTER && e.targetB === 0)) return "master";
  if (spell.effects.some((e) => e.target === UNIT_MASTER || e.targetB === UNIT_MASTER)) throw new Error(`spell ${spell.id}: TARGET_UNIT_MASTER beside other targets is not built`);
  // Every effect at TARGET_UNIT_PET alone (Kill Command's pet aura 58914, S8a2 Task 9): the caster's pet only.
  if (spell.effects.length > 0 && spell.effects.every((e) => e.target === UNIT_PET && e.targetB === 0)) return "pet";
  // Every effect TARGET_UNIT_CASTER 1 with TARGET_UNIT_PET 5 (Exploit Weakness 70728 after its correction, SIC l.414–421; S8a2 Task 16): TargetA
  // adds the caster, TargetB its GetGuardianPet (SelectImplicitCasterObjectTargets S l.1854–1905: l.1868–1874).
  if (spell.effects.length > 0 && spell.effects.every((e) => e.target === 1 && e.targetB === UNIT_PET)) return "casterAndPet";
  if (spell.effects.some((e) => e.target === UNIT_PET || e.targetB === UNIT_PET)) throw new Error(`spell ${spell.id}: TARGET_UNIT_PET beside other targets is not built`);
  const kinds = new Set(spell.effects.filter((e) => !hasNoTarget(e)).map((e) => unitTargetOf(spell, e)));
  if (kinds.size === 1 && kinds.has(1)) return "caster";
  if (isTrajectoryCast(spell)) return "summon";
  if (isCasterAuraAndArea(spell)) {
    if (spell.cast.maxTargets > 0 || chainOf(spell) > 1) throw new Error(`spell ${spell.id}: MaxAffectedTargets or a chain with the caster's auras and an area at the caster is not built`);
    if (new Set(spell.effects.filter(isCasterAreaDummy).map((e) => e.radius)).size !== 1) throw new Error(`spell ${spell.id}: area effects with different radii (S l.995–1007) are not built`);
    return "casterAndArea";
  }
  // Every effect a built summon (summonData.ts): its destination at the caster takes no unit (SelectImplicitCasterDestTargets S l.1738–1775).
  // A summon at the cast's ground point (TARGET_UNIT_DEST_AREA_ENTRY 8 with radius 0, summonData.ts) needs the destination: "dest".
  if (spell.effects.length > 0 && spell.effects.every(isBuiltSummon)) return spell.effects.some((e) => e.target === UNIT_DEST_AREA_ENTRY) ? "dest" : "summon";
  // Every effect a SUMMON_PET at TARGET_DEST_DEST 87 / TARGET_DEST_DEST_RANDOM 86 (Master of Ghouls' 52150; petSummon.ts): a destination only
  // (SelectImplicitDestDestTargets S l.1818–1851), no unit; EffectSummonPet places the pet itself (HANDLE_HIT, landAll).
  if (spell.effects.length > 0 && spell.effects.every((e) => e.effect === SUMMON_PET_EFFECT && e.target === 87 && e.targetB === 86)) return "summon";
  // A summon after a destination-only DUMMY at TARGET_DEST_CASTER_RANDOM (Army of the Dead's 42651): its place is guardianDest's (guardians.ts).
  if (spell.effects.some(isBuiltSummon) && spell.effects.every((e) => isBuiltSummon(e) || (isCasterRandomDummy(e) && DUMMY_NO_EFFECT.has(`${spell.id}:${e.i}`)))) return "summon";
  if (isPartyAreaAtTarget(spell)) {
    if (spell.effects.some((e) => (e.chain ?? 0) > 1)) throw new Error(`spell ${spell.id}: a chain from an area target (S l.1929–1952) is not built`);
    if (new Set(spell.effects.map((e) => e.radius)).size !== 1) throw new Error(`spell ${spell.id}: area effects with different radii (S l.995–1007) are not built`);
    return "partyAreaAtTarget";
  }
  if (isPartyAreaAtChannel(spell)) {
    if (spell.effects.some((e) => (e.chain ?? 0) > 1)) throw new Error(`spell ${spell.id}: a chain from an area target (S l.1929–1952) is not built`);
    if (new Set(spell.effects.map((e) => e.radius)).size !== 1) throw new Error(`spell ${spell.id}: area effects with different radii (S l.995–1007) are not built`);
    return "partyAreaAtChannel";
  }
  // Every effect a DUMMY at TARGET_DEST_CASTER_FRONT 47 whose script's OnEffectHit is its work (Summon Water Elemental 31687,
  // spell_mage_summon_water_elemental MAG l.920–965; the Frost Mage, 17 Dec 2026): the destination is the caster's front
  // (SelectImplicitCasterDestTargets S l.1431 on), no unit; EffectDummy returns outside HIT_TARGET (SE l.694–698), and the script runs at
  // HANDLE_HIT (landAll), as a summon's: "summon".
  if (spell.effects.length > 0 && spell.effects.every((e) => e.effect === EFFECT.DUMMY && e.target === DEST_CASTER_FRONT && e.targetB === 0 && anyScript(spell, (s) => s.effectHit?.[e.i]))) return "summon";
  if (spell.effects.length > 0 && spell.effects.every((e) => DEST_TARGETS.has(e.target) && e.targetB === 0)) return "dest";
  // A trap object's triggers (Frost Trap 63487, 17 Dec 2026): castFromObject's alone (traps.ts), refused for a unit's cast (checkTriggered).
  if (isObjectTriggers(spell)) return "objectTriggers";
  // A destination channel (S8a2 Task 13: Volley 58434, effect 0 PERSISTENT_AREA_AURA at TARGET_DEST_DYNOBJ_ENEMY 28, effect 1 the channel's
  // aura at TARGET_UNIT_CASTER 1): the destination's effects take no unit, the caster takes the others (SelectSpellTargets S l.869–946).
  if (isDestAndCaster(spell)) {
    if (spell.cast.maxTargets > 0 || chainOf(spell) > 1) throw new Error(`spell ${spell.id}: MaxAffectedTargets or a chain with a destination and the caster is not built`);
    return "destAndCaster";
  }
  // TARGET_UNIT_CONE_ENEMY_104 on every effect (Cone of Cold 42931, charmed runners Task 11): the enemies in a cone before the caster. An
  // effect without targets beside them (Shockwave 46968's effect 2, a DUMMY at no target: its value read by effect 1, SE l.373–379) takes
  // none (hasNoTarget).
  const coned = spell.effects.filter((e) => !hasNoTarget(e));
  if (coned.length > 0 && coned.every((e) => e.target === CONE_ENEMY_104 && e.targetB === 0)) {
    if (spell.effects.some((e) => (e.chain ?? 0) > 1)) throw new Error(`spell ${spell.id}: a chain from a cone (S l.1929–1952) is not built`);
    if (new Set(coned.map((e) => e.radius)).size !== 1) throw new Error(`spell ${spell.id}: cone effects with different radii (S l.995–1007) are not built`);
    return "cone";
  }
  if (spell.effects.some((e) => CONE_TARGETS.has(e.target) || CONE_TARGETS.has(e.targetB))) throw new Error(`spell ${spell.id}: a cone other than TARGET_UNIT_CONE_ENEMY_104 on every effect is not built`);
  // Force of Nature 33831 (17 Dec 2026): its summon at the cast's destination (8, summonData.ts) beside an effect at the destination area's
  // enemies (16): the area's units take that one (the destArea masks), the summon none (landAll, at HANDLE_HIT).
  const unsummoned = spell.effects.filter((e) => !isBuiltSummon(e));
  const destSummon = unsummoned.length > 0 && unsummoned.length < spell.effects.length && spell.effects.some((e) => isBuiltSummon(e) && e.target === UNIT_DEST_AREA_ENTRY)
    && unsummoned.every(atDestArea);
  if (isDestArea(spell) || (spell.effects.length > 0 && spell.effects.every(atDestArea)) || destSummon || isObjectSrcArea(spell)) {
    if (spell.effects.some((e) => (e.chain ?? 0) > 1)) throw new Error(`spell ${spell.id}: a chain from an area target (S l.1929–1952) is not built`);
    if (new Set(spell.effects.filter(atDestAreaEnemy).map((e) => e.radius)).size !== 1) throw new Error(`spell ${spell.id}: area effects with different radii (S l.995–1007) are not built`);
    return "destArea";
  }
  // TARGET_DEST_CHANNEL_TARGET 76 with TARGET_UNIT_DEST_AREA_ENEMY 16 (Volley's tick 58433): the enemies around the channel's destination.
  if (isEnemyAreaAtChannel(spell)) {
    if (spell.effects.some((e) => (e.chain ?? 0) > 1)) throw new Error(`spell ${spell.id}: a chain from an area target (S l.1929–1952) is not built`);
    if (new Set(spell.effects.map((e) => e.radius)).size !== 1) throw new Error(`spell ${spell.id}: area effects with different radii (S l.995–1007) are not built`);
    return "enemyAreaAtChannel";
  }
  // TARGET_UNIT_CHANNEL_TARGET 77 (SelectImplicitChannelTargets S l.1104–1120): the caster's channel object, which the periodic trigger gives
  // as the explicit unit (tick, Aura.channelTarget; Penance's 52985 and 53000, S7a2 Task 1). Every effect at 77 with no TargetB.
  if (spell.effects.length > 0 && spell.effects.every((e) => e.target === CHANNEL_TARGET && e.targetB === 0)) {
    if (spell.cast.maxTargets > 0 || chainOf(spell) > 1) throw new Error(`spell ${spell.id}: MaxAffectedTargets or a chain at the channel target is not built`);
    return "explicit";
  }
  if (spell.effects.some((e) => e.target === CHANNEL_TARGET || e.targetB === CHANNEL_TARGET)) throw new Error(`spell ${spell.id}: TARGET_UNIT_CHANNEL_TARGET beside other targets is not built`);
  if ([...kinds].every((k) => EXPLICIT_TARGETS.has(k))) {
    if (chainOf(spell) <= 1) return "explicit";
    // Effects share their targets only with the same implicit target pair (S l.995–1007), and the chain's count is the
    // first effect's of that mask (S l.1931): a mix is not built.
    if (new Set(spell.effects.map((e) => `${e.target}/${e.targetB}`)).size !== 1 || new Set(spell.effects.map((e) => e.chain ?? 0)).size !== 1)
      throw new Error(`spell ${spell.id}: a chain whose effects differ in their targets or chain counts (S l.995–1007) is not built`);
    return "chain";
  }
  if (isAllyAreaAtTarget(spell) || isAllyAreaAtCaster(spell) || isPartyAreaAtCaster(spell)) {
    if (spell.effects.some((e) => (e.chain ?? 0) > 1)) throw new Error(`spell ${spell.id}: a chain from an area target (S l.1929–1952) is not built`);
    // Effects of one target pair and radius share one selection and its script hooks (S l.995–1007; allyAreaLists).
    return isAllyAreaAtTarget(spell) ? "allyArea" : "allyCasterArea";
  }
  const area = isTargetArea(spell) ? "area" : isCasterArea(spell) ? "casterArea" : null;
  if (area) {
    if (new Set(spell.effects.filter((e) => !isSrcTrigger(e) && !isIdleCasterDummy(spell, e) && !isCasterSelfEffect(spell, e)).map((e) => e.radius)).size !== 1) throw new Error(`spell ${spell.id}: area effects with different radii (S l.995–1007) are not built`);
    // The caster's own effects beside the area (isCasterSelfEffect): an aura there would make the caster a second aura holder beside the
    // area's units (auraOnCaster, hitTarget): not built.
    if (area === "casterArea" && spell.effects.some((e) => isCasterSelfEffect(spell, e) && (AURA_EFFECTS.has(e.effect) || e.effect === EFFECT.PERSISTENT_AREA_AURA || isTriggerEffect(e))))
      throw new Error(`spell ${spell.id}: an aura, a persistent area or a trigger at the caster beside a caster area is not built`);
    if (spell.effects.some((e) => (e.chain ?? 0) > 1)) throw new Error(`spell ${spell.id}: a chain from an area target (S l.1929–1952) is not built`);
    return area;
  }
  // Effects with different targets (Pestilence 50842): each effect its own (SelectSpellTargets S l.869–946; effects share a
  // selection only with the same target pair and radius, l.995–1007), merged per unit with an effect mask (AddUnitTarget
  // S l.2395–2459, selectTargets). Built for: the explicit target (6, 25), a destination effect that hits no unit (47 with no
  // TargetB, a DUMMY: EffectDummy returns outside HIT_TARGET, SE l.694), and an area at the explicit target (53 with 16). Only
  // DUMMY and SCRIPT_EFFECT effects, and the ones below whose launch and hit paths read the target's mask.
  // Righteous Defense 31789 (S6a Task 8): a DUMMY at the friend (21) and, at the caster (1), a TRIGGER_SPELL of 31980 whose hit its script
  // hooks (spell_pal_righteous_defense, PAL l.1153–1167). The trigger itself is cast once at LAUNCH (launchTargets), at no unit of the split.
  const scriptedAbsentTrigger = (e: EffectData): boolean => e.effect === EFFECT.TRIGGER_SPELL && dummyHook(spell, e.i);
  // A built summon at a caster corner beside them (Summon Gargoyle 49206's effect 0 at TARGET_DEST_CASTER_FRONT_LEFT 44, 17 Dec 2026): a
  // destination, no unit (selectTargets adds none for it); Spell::EffectSummonType works at HANDLE_HIT (SE l.2448–2451, landAll).
  const cornerSummon = (e: EffectData): boolean => isBuiltSummon(e) && e.targetB === 0 && CASTER_DEST_TARGETS.has(e.target);
  if (spell.effects.every((e) => (SPLIT_PAIRS.has(`${e.target}/${e.targetB}`) && (e.target !== 47 || e.effect === EFFECT.DUMMY)) || cornerSummon(e)) && spell.effects.some((e) => EXPLICIT_TARGETS.has(e.target))) {
    // HEAL (Binding Heal 48120: effect 0 at the friend 21, effect 1 at the caster 1; S7a1 Task 7): launchDamage heals by the target's mask and
    // the hit applies the target's launched heal.
    // APPLY_AURA of a channel (S7a2 Task 1: Penance's 52988, effect 0 at the friend 21 and effect 1 at the caster 1; 53003, 6 and 1): each
    // holder's aura holds its own effects (AddUnitTarget's mask, S l.2395–2459; BuildEffectMaskForOwner SA l.242–282; hitTarget), and a cancel
    // removes it from every holder (Spell::cancel S l.3854–3878, cancelCast).
    const channelAura = (e: EffectData): boolean => e.effect === EFFECT.APPLY_AURA && isChanneled(spell);
    // REDIRECT_THREAT at the raid member 57 and, at the caster (1), an APPLY_AURA that is the spell's only aura effect (S8a2 Task 11:
    // Misdirection 34477, effect 0 at the explicit friend, effect 1 the DUMMY aura on the hunter): the friend's mask holds no aura effect
    // and the caster's all of them, so each holder's aura is whole (AddUnitTarget's mask, S l.2395–2459; EffectRedirectThreat SE l.6232–6243).
    // Envenom 57993 (the Assassination Rogue, 17 Dec 2026): two APPLY_AURA at the caster (effects 0 and 1 after SM l.3541–3553) and its
    // SCHOOL_DAMAGE at the enemy 6: every aura effect of the spell is the caster's, so her aura is whole and the enemy's mask holds none.
    const casterAura = (e: EffectData): boolean => e.effect === EFFECT.APPLY_AURA && e.target === 1 && e.targetB === 0
      && spell.effects.every((o) => !AURA_EFFECTS.has(o.effect) || (o.effect === EFFECT.APPLY_AURA && o.target === 1 && o.targetB === 0));
    // APPLY_AURA at the explicit target when every aura effect of the spell is there and the caster's effects hold none (the rogue's
    // finishers, 11 Dec 2026: Rupture 48672, Expose Armor 8647, Kidney Shot 8643 with a DUMMY at the caster 1): the target's aura is whole.
    const targetAura = (e: EffectData): boolean => e.effect === EFFECT.APPLY_AURA && EXPLICIT_TARGETS.has(e.target) && e.targetB === 0
      && spell.effects.every((o) => !AURA_EFFECTS.has(o.effect) || (o.target === e.target && o.targetB === 0));
    // SCHOOL_DAMAGE (Howling Blast 51411: effect 0 a DUMMY at the enemy 6, effect 1 at the area 53/16 around it; S12a1 Task 6): launchDamage
    // adds only the effects of the target's mask (DoAllEffectOnLaunchTarget S l.8710–8714, EffectSchoolDMG per target) and the hit deals the
    // target's launched damage; its AoE reduction is the area effect's (isTargetingArea).
    // TRIGGER_SPELL at the caster (1) whose trigger needs no unit target (Arcane Blast 42897's 36032, charmed runners Task 11): EffectTriggerSpell
    // casts it once at HANDLE_LAUNCH at the explicit target (SE l.943–961, launchTargets), and does nothing at the caster's hit (l.810–812); the
    // caster stays a unit of the split with that effect's bit (SelectImplicitCasterObjectTargets S l.1854–1905, AddUnitTarget).
    const launchedTrigger = (e: EffectData): boolean => e.effect === EFFECT.TRIGGER_SPELL && e.target === 1 && e.targetB === 0 && !isAbsentSpell(e.trigger) && !launchTriggerNeedsTarget(spell, e);
    // CHARGE and a TRIGGER_SPELL at the explicit enemy with a DUMMY at the caster (Charge 11578, 17 Dec 2026): the charge and the trigger are
    // LAUNCH_TARGET's at the explicit unit (launchTargets: EffectCharge SE l.5170, EffectTriggerSpell's needsTarget path), the DUMMY the
    // caster's hit (spell_warr_charge); each unit's mask holds its own effects (AddUnitTarget, S l.2395–2459).
    const explicitLaunch = (e: EffectData): boolean => (e.effect === CHARGE_EFFECT || (e.effect === EFFECT.TRIGGER_SPELL && launchTriggerNeedsTarget(spell, e))) && EXPLICIT_TARGETS.has(e.target) && e.targetB === 0;
    // ADD_COMBO_POINTS at the explicit enemy beside the caster's only APPLY_AURA (the Subtlety Rogue, 17 Dec 2026: Premeditation 14183 and Honor
    // Among Thieves' 51699, each with its aura at the caster 1): EffectAddComboPoints is HIT_TARGET's at the unit of its mask (SE l.4280–4293,
    // effectHit), the gain the finish phase's (combo.ts).
    const explicitCombo = (e: EffectData): boolean => e.effect === EFFECT.ADD_COMBO_POINTS && EXPLICIT_TARGETS.has(e.target) && e.targetB === 0;
    if (!spell.effects.every((e) => e.effect === EFFECT.DUMMY || e.effect === EFFECT.SCRIPT_EFFECT || e.effect === EFFECT.HEAL || e.effect === EFFECT.SCHOOL_DAMAGE || e.effect === REDIRECT_THREAT_EFFECT || e.effect === THREAT_EFFECT || scriptedAbsentTrigger(e) || launchedTrigger(e) || channelAura(e) || casterAura(e) || targetAura(e) || explicitLaunch(e) || explicitCombo(e) || cornerSummon(e))) throw new Error(`spell ${spell.id}: effects with their own targets other than DUMMY, SCRIPT_EFFECT, HEAL, SCHOOL_DAMAGE, REDIRECT_THREAT, a launched TRIGGER_SPELL at the caster, a channel's APPLY_AURA, the caster's only APPLY_AURA and the target's only APPLY_AURAs are not built`);
    if (spell.effects.some((e) => (e.chain ?? 0) > 1)) throw new Error(`spell ${spell.id}: a chain with split targets is not built`);
    return "split";
  }
  throw new Error(`spell ${spell.id}: implicit targets ${spell.effects.map((e) => `${e.target}/${e.targetB}`).join(", ")} are not built`);
}

/** SPELL_AURA_REFLECT_SPELLS 28, SPELL_AURA_REFLECT_SPELLS_SCHOOL 74. */
const REFLECT_AURAS: readonly number[] = [28, 74];
/**
 * WorldObject::SpellHitResult (O l.3750–3835) as the runner builds it: ALWAYS_HIT, a positive spell at a unit that is not
 * hostile (l.3760–3766; IsHostileTo: a creature the players attack, units.ts isAttackable; every positive spell here but Death
 * Coil 49895 goes on the caster) and the caster itself are hit; a DAMAGE_CLASS_NONE spell of a class family is
 * hit (l.3812–3815), and one of family 0 with an effect other than school or periodic damage (l.3817–3826); MAGIC and
 * the other NONE spells take the magic roll (MagicSpellHitResult O l.3541); MELEE MeleeSpellHitResult (melee.ts,
 * U l.3359–3528). First the target's template immunity (spells/immunity.ts, O l.3755–3772): SPELL_MISS_IMMUNE, no roll; a target
 * immune to some effects only has lost them from its effect mask (selectTargets, AddUnitTarget S l.2413–2416) and rolls as any.
 * Evade and reflection are not built (no target here has them).
 */
export function rollHit(world: World, rng: Rng, caster: Unit, target: Unit, spell: SpellInfo, ctx: CastContext): HitResult {
  // AddUnitTarget's roll is the original caster's when there is one (S l.2461–2462): Haunt's heal 48210, which its holder casts, is the warlock's.
  if (ctx.originalCaster !== undefined) caster = world.units[ctx.originalCaster] ?? caster;
  if (isImmuneToSpell(world, target, spell, caster)) return "immune";
  // The reflect roll (O l.3792–3803; Spell Reflection 23920, the warriors, 11 Dec 2026): not built, an error at an enemy holder.
  if (target !== caster && holdsAuraType(target, REFLECT_AURAS) && isEnemyOf(world, caster, target))
    throw new Error(`spell ${spell.id} at ${target.name}, who holds a reflect aura: the reflect roll (O l.3792–3803) is not built`);
  // isEnemyOf: a charmed player is an enemy (charmed runners Task 5)
  if (target === caster || (isPositiveSpell(spell) && !isEnemyOf(world, caster, target))) return "hit";
  switch (spell.cast.dmgClass) {
    case DMG_CLASS.NONE:
      if (spell.family) return "hit";
      if (spell.effects.some((e) => e.effect !== EFFECT.SCHOOL_DAMAGE && e.aura !== AURA.PERIODIC_DAMAGE)) return "hit";
      return rollMiss(rng, missChance(caster, target, spell, ctx)) ? "miss" : "hit";
    case DMG_CLASS.MAGIC: return rollMiss(rng, missChance(caster, target, spell, ctx)) ? "miss" : "hit";
    // MeleeSpellHitResult for melee and ranged (O l.3826–3830): the judgements are ranged (S6a Task 4).
    case DMG_CLASS.MELEE: case DMG_CLASS.RANGED: return meleeSpellHit(world, rng, caster, target, spell, ctx);
    default: throw new Error(`spell ${spell.id}: the hit roll of damage class ${spell.cast.dmgClass} is not built`);
  }
}

/** The heal effects (EffectHeal, EffectHealPct: their work is the launch's, SE l.1550, l.1671). */
const isHealEffect = (e: EffectData): boolean => e.effect === EFFECT.HEAL || e.effect === EFFECT.HEAL_PCT;
/**
 * SpellInfo::ComputeIsCritCapable (SI l.1200–1220, of the effects the runner builds: school damage, health leech, power burn, the weapon-damage
 * effects, the heals).
 */
const isCritCapable = (spell: SpellInfo): boolean => spell.effects.some((e) => e.effect === EFFECT.SCHOOL_DAMAGE || e.effect === EFFECT.HEALTH_LEECH || e.effect === EFFECT.POWER_BURN || WEAPON_EFFECTS.has(e.effect) || isHealEffect(e));

/**
 * A target as the launch left it (Spell::TargetInfo): its hit roll (`miss`: a result other than a hit), damage after done and
 * taken, its heal after done and taken (the negative part of TargetInfo::damage, S l.2688–2689; 0 for none), crit roll.
 * `mask`: TargetInfo::effectMask (selectTargets), bit i effect i; absent when the target takes every effect.
 */
export interface TargetHit { unit: Unit; miss: boolean; result: HitResult; damage: number; heal: number; crit: boolean; mask?: number; rolled?: number;
  /** TargetInfo::alive (S l.2446): false for a target selected dead (Raise Dead's corpse); absent: alive. */
  dead?: true;
  /** The heal before SpellHealingBonusTaken (TargetInfo::damageBeforeTakenMods, S l.8742; Beacon of Light's HealInfo, l.2836–2846). */
  beforeTaken?: number;
  /** Base points a LAUNCH_TARGET handler set in m_spellValue for the hit's effects (Conflagrate's effect 1, SE l.432–433), by effect index. */
  amounts?: Record<number, number> }

/** Whether a target takes effect `e` (DoAllEffectOnLaunchTarget S l.8710–8712, DoAllEffectOnTarget S l.2632: its effect mask). */
const inMask = (mask: number | undefined, e: EffectData): boolean => mask === undefined || ((mask >> e.i) & 1) === 1;

/**
 * DoAllEffectOnLaunchTarget for one hit target (S l.8696–8770), effect by effect:
 * - `handler`: the effect's LAUNCH_TARGET handler that does no damage (launchTargets: a trigger, an interrupt, a leap, a charge), at its
 *   place among the others: Icy Touch's Frost Fever (effect 1) comes after its own damage (effect 0) and before the crit roll, so neither
 *   Glacier Rot nor Tundra Stalker counts the disease the cast itself brings (the kit comparison, 20 Dec 2026);
 * - m_damage: the school-damage effect's value, done and taken; EffectWeaponDmg at the spell's last weapon effect, for
 *   all of them (SE l.3557–3570); a heal effect's heal (heal.ts launchHeal, by the original caster) takes m_damage below 0
 *   (SE l.1663, l.1685), so it meets neither the AoE reduction nor, unbuilt, a chain;
 * - above 0, for an effect targeting an area, or one with ChainTarget above 1 in a spell that is not magic: the AoE
 *   reduction (CalculateAOEDamageReduction, l.8716–8728), and a player's damage × 10 / the targets above 10 targets;
 * - for an effect of the chain's mask (m_applyMultiplierMask, S l.1935–1940; `multipliers`, its CalcDamageMultiplier per
 *   effect): int32(m_damage × m_damageMultipliers[i]), whose float starts at 1 and takes × the multiplier after each
 *   target launched before with that effect in its mask (l.8736–8740). `launched` counts those per effect: a missed target returns before (l.8698–8706), so
 *   it advances no multiplier;
 * A heal effect of the chain's mask takes the same multiplier (Chain Heal 55459).
 * then the crit roll, for every hit target (S l.8757–8760: a draw on every launch), at chance 0 for a spell that cannot crit (U l.8903, l.8989); a
 * melee spell's chance is melee.ts meleeSpellCritChance. The area auras (IsAreaAuraEffect) are not built (checkEffects).
 */
export function launchDamage(world: World, caster: Unit, target: Unit, spell: SpellInfo, ctx: CastContext, rng: Rng, amounts: Record<number, number> | undefined,
  launched: Record<number, number>, targets: number, multipliers: Record<number, number> | null, at: number, mask?: number, shared?: Record<number, number>, handler: (e: EffectData) => void = () => undefined): { damage: number; heal: number; crit: boolean; rolled?: number; beforeTaken?: number; amounts?: Record<number, number> } {
  let damage = 0, heal = 0;
  const out: { rolled?: number; beforeTaken?: number; amounts?: Record<number, number> } = {};
  // EffectWeaponDmg's last weapon effect is the spell's (SE l.3557–3570), whatever the target's mask: one outside it is not built.
  const lastWeapon = spell.effects.reduce((last, e) => (WEAPON_EFFECTS.has(e.effect) ? e.i : last), -1);
  if (lastWeapon >= 0 && !inMask(mask, spell.effects.find((e) => e.i === lastWeapon)!)) throw new Error(`spell ${spell.id}: its weapon damage at a target immune to the last weapon effect is not built`);
  for (const e of spell.effects) {
    if (inMask(mask, e)) handler(e);
    if (!target.alive || !inMask(mask, e)) continue;
    if (isHealEffect(e)) {
      // The script's OnEffectLaunchTarget on this heal effect (SpellScript.launchTarget; Prayer of Mending's heal, S7a2 Task 2).
      const launchHook = oneScript(spell, "OnEffectLaunchTarget", (s) => s.launchTarget?.[e.i]);
      const original = ctx.originalCaster !== undefined ? world.units[ctx.originalCaster] ?? null : null;
      const setValue = launchHook ? (v: number): number => Math.trunc(inScript(launchHook.name, () => launchHook.hook(world, caster, original, target, spell, v))) : undefined;
      let h = launchHeal(world, ctx.originalCaster !== undefined ? world.units[ctx.originalCaster]! : caster, target, spell, e, rng, ctx, at, amounts, caster, out, setValue);
      // A chain heal's multiplier (S l.8736–8740): m_damage is the heal's negative, int32(m_damage × m_damageMultipliers[i]) truncates toward 0.
      const healStep = multipliers?.[e.i];
      if (healStep !== undefined) {
        let mult = f(1);
        for (let j = 0; j < (launched[e.i] ?? 0); j++) mult = f(mult * healStep);
        h = Math.trunc(f(h * mult));
      }
      heal += h;
      continue;
    }
    let d = 0;
    if (e.effect === EFFECT.SCHOOL_DAMAGE) {
      // A GameObject's cast (a trap): Spell::CalculateSpellDamage is m_caster's (Spell.h l.491), CalcValue without a unit caster (SI l.415:
      // no level part, no effect modifiers); the done bonus stays the original caster's (SE l.677–684).
      if (ctx.object && amounts?.[e.i] !== undefined) throw new Error(`spell ${spell.id}: a trap object's cast with given amounts is not built`);
      let value = ctx.object ? calcValue(null, { ...recordOf(spell.id)!, id: spell.id }, e.i, rng) : effectValue(caster, spell, e, rng, ctx, amounts?.[e.i]);
      // The script's OnEffectLaunchTarget on this effect (CallScriptEffectHandlers at LAUNCH_TARGET in HandleEffects, before the default
      // EffectSchoolDMG reads `damage`, S l.8710–8714): GetEffectValue in, SetEffectValue out (Gargoyle Strike's spell_pet_dk_gargoyle_strike,
      // pet_dk.cpp l.404–422; 17 Dec 2026).
      const damageHook = oneScript(spell, "OnEffectLaunchTarget", (s) => s.launchTarget?.[e.i]);
      if (damageHook) {
        if (ctx.object) throw new Error(`spell ${spell.id}: a trap object's cast with a launch hook is not built`);
        const original = ctx.originalCaster !== undefined ? world.units[ctx.originalCaster] ?? null : null;
        value = Math.trunc(inScript(damageHook.name, () => damageHook.hook(world, caster, original, target, spell, value)));
      }
      // Meteor-like spells (SE l.341–353): a generic spell with SPELL_ATTR0_CU_SHARE_DAMAGE divides `damage` (int32 by uint32: truncated) among
      // the targets whose mask holds this effect (`shared`, launchTargets).
      if (spell.family === 0 && shared) value = Math.trunc(value / shared[e.i]!);
      // EffectSchoolDMG's paladin family additions, before the done bonus (SE l.636–671, l.677–684; S6a Task 6).
      if (spell.family === 10 && (spell.familyFlags[1]! & 0x00040000)) value += hammerOfTheRighteousBonus(caster, spell);
      else if (spell.family === 10 && (spell.familyFlags[1]! & 0x00100000)) value += shieldOfRighteousnessBonus(caster, spell);
      // The hunter's Steady Shot (SE l.593–632, family 9 flag [1] 0x1; S8a1 Task 4).
      else if (spell.family === 9 && (spell.familyFlags[1]! & 0x1)) value += steadyShotBonus(caster, target, spell, rng);
      // The warrior's Shield Slam and Shockwave (SE l.360–379; the warriors, 11 Dec 2026). Victory Rush (flag [1] 0x100) is not in a kit.
      else if (spell.family === 4 && (spell.familyFlags[1]! & 0x200) && spell.cast.category === 1209) value += shieldSlamBonus(caster, spell, e.i, ctx);
      else if (spell.family === 4 && (spell.familyFlags[1]! & 0x100)) throw new Error(`spell ${spell.id}: Victory Rush's attack power (SE l.370–372) is not built`);
      else if (spell.id === 46968) value += shockwaveBonus(caster, spell, rng, ctx);
      // The rogue's Envenom (SE l.515–556, family 8 flag [1] 0x8, before Eviscerate's test; the Assassination Rogue, 17 Dec 2026): envenomDamage.
      else if (spell.family === 8 && (spell.familyFlags[1]! & 0x8)) value = envenomDamage(world, caster, target, value, rng, at);
      // The rogue's Eviscerate (SE l.558–572, family 8 flag [0] 0x20000): attack power × combo points × 0.07, + 40 a point with 37169.
      else if (spell.family === 8 && (spell.familyFlags[0]! & 0x00020000)) value += eviscerateBonus(caster);
      // The druid's Ferocious Bite and Wrath (SE l.486–508; the Feral Druid, 11 Dec 2026).
      else if (spell.family === 7 && (spell.familyFlags[0]! & 0x00800000) && caster.kind === "player") value += ferociousBiteBonus(caster, spell, e);
      else if (spell.family === 7 && (spell.familyFlags[0]! & 0x1)) value = improvedInsectSwarm(caster, target, value);
      // The warlock's Incinerate and Conflagrate (SE l.383–441; the Destruction Warlock, 17 Dec 2026).
      let conflagrate: ConflagrateLaunch | null = null;
      if (spell.family === 5 && (spell.familyFlags[1]! & 0x40) && spell.icon === 2128) value = incinerateBonus(target, value);
      else if (spell.family === 5 && spell.cast.auraStates?.[1] === AURA_STATE.CONFLAGRATE) conflagrate = conflagrateLaunch(world, caster, target, spell, e.i, rng, ctx, at);
      if (conflagrate) {
        // apply_direct_bonus = false (SE l.437): neither the done nor the taken bonus (l.677–684); the effect's own value plus the share.
        d = Math.max(0, value + conflagrate.direct);
        out.amounts = conflagrate.amounts;
      } else {
        const done = damageDone(world, caster, target, spell, e.i, Math.max(0, value), "direct", 1, ctx);
        d = damageTaken(caster, target, spell, done, "direct", world.profile);
      }
      // Shadow Bite (SE l.445–458): a pet whose player owner holds Improved Felhunter's ADD_FLAT_MODIFIER (warlock family, icon 214, effect
      // 0) casts 54425 at itself, triggered, with basepoints 4 for rank 1 54037, else 8.
      if (spell.family === 5 && (spell.familyFlags[1]! & 0x400000) && caster.kind === "pet") improvedFelhunter(world, caster, at);
      // Mind Blast in Shadowform (SE l.462–482).
      if (spell.family === 6 && (spell.familyFlags[0]! & 0x2000)) mindTrauma(world, caster, target, rng, at);
    } else if (e.i === lastWeapon) {
      // Devastate's Sunder Armor and its stacks' bonus (SE l.3596–3608), before the weapon damage (the warriors, 11 Dec 2026).
      const devastate = spell.family === 4 && (spell.familyFlags[1]! & 0x40) ? devastateBonus(world, caster, target, spell, rng, ctx, at) : 0;
      d = weaponEffectDamage(world, caster, target, spell, ctx, rng, amounts, devastate);
    }
    if (d > 0 && (isTargetingArea(e) || ((e.chain ?? 0) > 1 && spell.cast.dmgClass !== DMG_CLASS.MAGIC))) {
      // An NPC's AoE (S l.8719): an original caster no player controls, or SPELL_ATTR7_TREAT_AS_NPC_AOE.
      const by = ctx.originalCaster !== undefined ? world.units[ctx.originalCaster]! : caster;
      d = aoeDamageReduction(target, d, spell.school, !controlledByPlayer(world, by) || hasAttr(spell, TREAT_AS_NPC_AOE));
      if (caster.kind === "player" && targets > 10) d = Math.trunc((d * 10) / targets);
    }
    const step = multipliers?.[e.i];
    if (step !== undefined) {
      let mult = f(1);
      for (let j = 0; j < (launched[e.i] ?? 0); j++) mult = f(mult * step);
      d = Math.trunc(f(d * mult));
    }
    damage += d;
  }
  // TargetInfo::damage is their sum (S l.8741), its sign the hit's damage or heal (S l.2688–2689): both on one target is not built.
  if (damage > 0 && heal > 0) throw new Error(`spell ${spell.id}: a cast that both damages and heals a target is not built`);
  // The crit roll's caster is the original caster when there is one (S l.8746–8754: no totem or Dancing Rune Weapon here): Lifebloom's
  // bloom, cast by its holder, crits by the druid's chance (S3a1).
  const by = ctx.originalCaster !== undefined ? world.units[ctx.originalCaster]! : caster;
  // A ranged-class spell that is not a ranged weapon spell has m_attackType BASE_ATTACK (S l.636–638): the melee crit (U l.8938–8961,
  // l.9147–9171); the judgements, Avenger's Shield, Hammer of Wrath (S6a Task 7). Exorcism's 100 at undead (takenCritOverride).
  const override = isCritCapable(spell) ? takenCritOverride(world, target, spell) : null;
  const chance = !isCritCapable(spell) ? 0 : override !== null ? override : spell.cast.dmgClass === DMG_CLASS.MELEE || spell.cast.dmgClass === DMG_CLASS.RANGED ? meleeSpellCritChance(world, by, target, spell, ctx)
    : critChance(by, target, spell, ctx, isPositiveSpell(spell));
  const crit = rollChance(rng, chance);
  return { damage, heal, crit, ...(out.rolled !== undefined ? { rolled: out.rolled } : {}), ...(out.beforeTaken !== undefined ? { beforeTaken: out.beforeTaken } : {}),
    ...(out.amounts ? { amounts: out.amounts } : {}) };
}

/** Unit::CalculateAOEDamageReduction (U l.16029–16036): aoe.ts, re-exported here. */
export { aoeDamageReduction };

/**
 * The launch phase of a cast (HandleLaunchPhase S l.8617–8695): its LAUNCH handlers, then each target's
 * LAUNCH_TARGET handlers and damage. The one launch handler built is SPELL_EFFECT_TRIGGER_SPELL
 * (Spell::EffectTriggerSpell, SpellEffects.cpp l.808–975), which runs at the launch, not at the hit: the caster casts
 * the trigger, triggered. A trigger that needs an explicit unit target (NeedsToBeTriggeredByCaster SI l.1083–1086)
 * is cast in LAUNCH_TARGET at each hit target of the effect (l.937–942); any other once in LAUNCH at the cast's
 * explicit target, else the caster (l.943–961).
 */
function launchTargets(world: World, caster: Unit, explicit: Unit | null, spell: SpellInfo, targets: Unit[], masks: number[] | null, ctx: CastContext, rng: Rng, at: number,
  amounts?: Record<number, number>,
  // AddUnitTarget's hit rolls come with the target selection, before the launch (S l.2462); launch rolls them before TakePower.
  results: HitResult[] = targets.map((unit) => rollHit(world, rng, caster, unit, spell, ctx))): TargetHit[] {
  // A trigger no store has (data.ts isAbsentSpell: Empower Rune Weapon's 53258): EffectTriggerSpell logs and does nothing (SE
  // l.931–937), before NeedsToBeTriggeredByCaster is asked, in either mode.
  const needsTarget = (e: EffectData): boolean => launchTriggerNeedsTarget(spell, e);
  const triggers = (e: EffectData): boolean => isTriggerEffect(e) && !isAbsentSpell(e.trigger);
  // TRIGGER_SPELL_WITH_VALUE (S7a2 Task 2): BASE_POINT0–2 = `damage` (SE l.963–971), the effect's value as HandleEffects computes it
  // (CalculateSpellDamage: the caster's spell mods, no done bonus); TRIGGERED_FULL_MASK & ~TRIGGERED_NO_PERIODIC_RESET, the cast's original
  // caster (l.960–961), as castTriggered casts any trigger.
  const fire = (e: EffectData, target: Unit): void => {
    if (e.effect !== TRIGGER_SPELL_WITH_VALUE) { castTriggered(world, caster, target, e.trigger, at); return; }
    const v = effectValue(caster, spell, e, rng, ctx, amounts?.[e.i]);
    castTriggered(world, caster, target, e.trigger, at, { amounts: { 0: v, 1: v, 2: v }, ...(ctx.originalCaster !== undefined ? { originalCaster: ctx.originalCaster } : {}) });
  };
  // HANDLE_LAUNCH, effect by effect (S l.8621–8628): a trigger without a unit target, EffectActivateRune. A script's OnEffectLaunch may
  // prevent the trigger (launchPrevented).
  for (const e of spell.effects) {
    if (triggers(e) && !needsTarget(e)) { if (!launchPrevented(world, caster, spell, e)) fire(e, explicit ?? caster); }
    else if (e.effect === EFFECT.ACTIVATE_RUNE) activateRuneEffect(world, caster, spell, e, rng, ctx, at);
    // Spell::EffectJumpDest (SE l.1145–1210) at HANDLE_LAUNCH: the caster's MoveJump to the destination (jump.ts), selected after the unit
    // targets' hit rolls (SelectSpellTargets' effect order, S l.869–946).
    else if (isBuiltJumpDest(e)) effectJumpDest(world, caster, spell, e, explicit, rng, ctx);
  }
  // The chain's damage multipliers (S l.8629–8632): CalcDamageMultiplier (SI l.541–547: DamageMultiplier with
  // SPELLMOD_DAMAGE_MULTIPLIER) of each effect in m_applyMultiplierMask, once per cast; the mask is the chain's effects
  // when its count with the JUMP_TARGETS mod is above 1 (S l.1935–1940).
  const multipliers = targetKind(spell) === "chain" && chainCount(caster, spell, ctx) > 1
    ? Object.fromEntries(spell.effects.map((e) => [e.i, applyModF(caster, spell, OP.DAMAGE_MULTIPLIER, f(e.damageMultiplier ?? 1), ctx)])) : null;
  // Each effect's multiplier advances only for the targets whose mask holds it (S l.8736–8740): `launched` counts them per effect (19 Dec 2026: Avenger's Shield 48827,
  // whose silence and daze a boss is immune to).
  // SPELL_ATTR0_CU_SHARE_DAMAGE's count per effect: m_UniqueTargetInfo's targets whose effect mask holds it (SE l.345–348), hit or not.
  const shared = SHARE_DAMAGE.has(spell.id) ? Object.fromEntries(spell.effects.map((e) => [e.i, masks ? masks.filter((m) => ((m >> e.i) & 1) === 1).length : targets.length])) : undefined;
  // DoAllEffectOnLaunchTarget for each hit target in m_UniqueTargetInfo's order (S l.8701–8708): its LAUNCH_TARGET
  // handlers, its damage, its crit.
  const launched: Record<number, number> = {};
  return targets.map((unit, i) => {
    const mask = masks?.[i];
    const masked = mask !== undefined ? { mask } : {};
    // TargetInfo::alive at the selection (S l.2446): a corpse a script's area kept (spell_dk_raise_dead) is hit dead.
    if (!unit.alive) Object.assign(masked, { dead: true as const });
    if (results[i] !== "hit") return { unit, miss: true, result: results[i]!, damage: 0, heal: 0, crit: false, ...masked };
    // A hit target with no effect left (immune to its own ones): HandleLaunchPhase skips it (S l.8652–8654) and DoSpellHitOnUnit
    // returns SPELL_MISS_EVADE (S l.3094–3095): not built.
    if (mask === 0) throw new Error(`spell ${spell.id}: ${unit.name} is hit with no effect left in its mask (immune to its effects); not built`);
    // Its LAUNCH_TARGET handlers in effect order (HandleEffects per effect of the target's mask, S l.8710–8714). A trigger at the
    // effect's own targets (its implicit target: the caster for 1, the explicit target for 6 and 25); INTERRUPT_CAST at the hit target.
    const handler = (e: EffectData): void => {
      if (triggers(e) && needsTarget(e) && unit === (e.target === 1 ? caster : explicit)) { if (!launchPrevented(world, caster, spell, e)) fire(e, unit); }
      else if (e.effect === EFFECT.INTERRUPT_CAST) interruptCast(world, caster, unit, spell, e, at);
      // Spell::EffectLeapBack (SE l.5311–5335) at LAUNCH_TARGET: speedXY = MiscValue / 10, speedZ = damage / 10 (the effect's value), the
      // unit's JumpTo, backwards for a hunter's spell (forward = family != SPELLFAMILY_HUNTER; Disengage 781: 20 and 7.5).
      else if (e.effect === LEAP_BACK) jumpTo(world, unit, e.misc / 10, effectValue(caster, spell, e, rng, ctx, amounts?.[e.i]) / 10, spell.family !== FAMILY_HUNTER);
      // Spell::EffectCharge (SE l.5164–5203) at LAUNCH_TARGET: the caster's MoveCharge to the hit target (charge.ts).
      else if (e.effect === CHARGE_EFFECT) chargeTo(world, caster, unit, spell);
    };
    const hit = launchDamage(world, caster, unit, spell, ctx, rng, amounts, launched, targets.length, multipliers, at, mask, shared, handler);
    for (const e of spell.effects) if (inMask(mask, e)) launched[e.i] = (launched[e.i] ?? 0) + 1;
    return { unit, miss: false, result: "hit" as const, ...hit, ...masked };
  });
}

/**
 * A SpellScript's OnEffectLaunch / OnEffectLaunchTarget for a trigger effect (SpellScript.effectLaunch): whether it prevented the default
 * effect (PreventHitDefaultEffect), before EffectTriggerSpell (HandleEffects, S l.5865–5869). A trigger effect whose script has no such hook
 * runs as before.
 */
function launchPrevented(world: World, caster: Unit, spell: SpellInfo, e: EffectData): boolean {
  // Every script's handler runs; any one's PreventHitDefaultEffect prevents (CallScriptEffectHandlers S l.5865).
  return eachScript(world, spell, "OnEffectLaunch", (s) => s.effectLaunch?.[e.i], (hook) => hook(world, caster, spell)).includes("prevent");
}

/** The spell EffectActivateRune casts at its end (SE l.6161; scripts/casts.ts EFFECT_CASTS): 47804 "Rune Test Spell". */
const RUNE_TEST_SPELL = EFFECT_CASTS[EFFECT.ACTIVATE_RUNE]![0]!;

/**
 * Spell::EffectActivateRune at LAUNCH (SE l.6088–6162): for a player Death Knight with runes (l.6090–6103; another caster:
 * nothing), its runes (runes.ts activateRunes) with the effect's value as the count, then CastSpell(caster, 47804, true)
 * (l.6161) unless Empower Rune Weapon's later effect returned before it (l.6146–6148).
 */
function activateRuneEffect(world: World, caster: Unit, spell: SpellInfo, e: EffectData, rng: Rng, ctx: CastContext, at: number): void {
  const runes = casterState(caster)?.runes;
  if (caster.kind !== "player" || caster.cls !== "deathknight" || !runes) return;
  // m_runesState = GetRunesState() "needed later" (SE l.6105–6106): SMSG_SPELL_GO's rune list starts from the mask before
  // this effect (each ACTIVATE_RUNE effect takes it anew; launch's emitRuneList).
  ctx.runesState = runesState(runes, at);
  const count = effectValue(caster, spell, e, rng, ctx);
  if (activateRunes(world, runes, spell.id, e, count, at)) castTriggered(world, caster, caster, RUNE_TEST_SPELL, at);
}

/** SPELL_ATTR7_NO_TARGET_DURATION_MOD (SharedDefines.h l.630). */
const NO_TARGET_DURATION_MOD = { ex: 7, bit: 0x00000002 };
/**
 * The auras WorldObject::ModSpellDuration reads on the target (O l.3402–3470): SPELL_AURA_MECHANIC_DURATION_MOD 232 and
 * _NOT_STACK 234, SPELL_AURA_MOD_AURA_DURATION_BY_DISPEL 245 and _NOT_STACK 246 (SpellAuraDefines.h l.295, 297, 308, 309).
 */
const DURATION_MOD_AURAS: ReadonlySet<number> = new Set([232, 234, 245, 246]);

/**
 * Spell::EffectInterruptCast (SE l.3938–3971) at LAUNCH_TARGET for a hit target: the school lock is
 * ModSpellDuration(this spell, target, CalcSpellDuration(this spell), false, 1 << i) (l.3961–3964; CalcSpellDuration O l.3383–3400
 * is the base duration without combo points); a target holding one of its duration auras is not built. The rest, the checks of
 * the cast it ends and the interrupt, is creature.ts interruptCastEffect, the bots' table interrupts' path too.
 */
function interruptCast(world: World, caster: Unit, target: Unit, spell: SpellInfo, e: EffectData, at: number): void {
  const duration = spell.cast.duration;
  if (!hasAttr(spell, NO_TARGET_DURATION_MOD) && duration >= 0 && auraEffectsOf(target).some((x) => DURATION_MOD_AURAS.has(x.aura)))
    throw new Error(`spell ${spell.id} effect ${e.i}: ModSpellDuration's mechanic and dispel mods on ${target.name} (O l.3411–3460) are not built`);
  interruptCastEffect(world, target, caster, duration, at);
}

/**
 * Whether a TRIGGER_SPELL effect's trigger needs an explicit unit target (NeedsToBeTriggeredByCaster SI l.1083–1086), so
 * that it is cast at each hit target of the effect; the cases launchTargets does not build are an error.
 */
export function launchTriggerNeedsTarget(spell: SpellInfo, e: EffectData): boolean {
  const trig = spellInfo(e.trigger);
  if (hasAttr(spell, ATTR.IS_CHANNELED)) throw new Error(`spell ${spell.id}: a trigger of a channeled spell (SI l.1112–1123) is not built`);
  // The cooldown removal for a trigger of the triggering spell's category (l.965–969).
  if (trig.cast.categoryRecovery && trig.cast.category === spell.cast.category) throw new Error(`spell ${spell.id}: its trigger ${trig.id} shares its category; the cooldown removal is not built`);
  const kinds = trig.effects.map((x) => x.target);
  // TARGET_SRC_CASTER 22 (Righteous Defense's 31980, an area at the caster; S6a Task 8) needs no explicit unit, nor TARGET_UNIT_PET 5 (Kill
  // Command's 58914, S8a2 Task 9: its explicit target mask is TARGET_FLAG_NONE, SI l.1078–1086; SelectImplicitCasterObjectTargets picks the pet).
  // TARGET_DEST_TARGET_ENEMY 53 with TARGET_UNIT_DEST_AREA_ENEMY 16 (Starfall's splash 53190 from its star 53195): its explicit target mask is
  // TARGET_FLAG_UNIT_ENEMY (SI GetExplicitTargetMask; NeedsExplicitUnitTarget SI l.1078–1081), so it is cast at each hit target, as an area at it.
  const destAtTarget = (x: EffectData): boolean => x.target === 53 && x.targetB === 16;
  // TARGET_UNIT_CONE_ENEMY_104 (Typhoon's 53227): reference CASTER, no explicit target.
  // TARGET_DEST_CASTER 18 (the Mirror Image's summons 58831, 58833, 58834 from 58832, 17 Dec 2026): reference CASTER, no explicit target.
  if (trig.effects.some((x) => x.target !== 1 && x.target !== UNIT_PET && x.target !== 22 && x.target !== 18 && x.target !== CONE_ENEMY_104 && !EXPLICIT_TARGETS.has(x.target) && !destAtTarget(x)))
    throw new Error(`spell ${trig.id}: implicit targets ${kinds.join(", ")} are not built for a triggered spell`);
  // A TargetB TARGET_DEST_TARGET_BACK 65 (Warp 35779, the Shadowfiend's Shadowcrawl trigger, 17 Dec 2026) adds TARGET_FLAG_UNIT to the
  // explicit target mask (TARGET_REFERENCE_FLAGS: reference TARGET), so the trigger is cast at the hit target: its destination is behind it.
  return trig.effects.some((x) => EXPLICIT_TARGETS.has(x.target) || destAtTarget(x) || x.targetB === 65);
}

/** SpellInfo::IsChanneled (SI l.1301–1304): SPELL_ATTR1_IS_CHANNELED or SPELL_ATTR1_IS_SELF_CHANNELED. */
export const isChanneled = (spell: SpellInfo): boolean => hasAttr(spell, ATTR.IS_CHANNELED) || hasAttr(spell, ATTR.IS_SELF_CHANNELED);
/**
 * Whether a channeled spell starts a channel at its cast: handle_immediate starts one for a duration above 0 (S l.4243–4266); with
 * duration 0 (no DurationIndex: Penance 53007, S7a2 Task 1) it starts none, and the spell finishes at once (S l.4306–4307). Such a spell
 * still waits in CURRENT_CHANNELED_SPELL for its first update (S l.3810–3812; runner.ts startCast's "preparing").
 */
export const startsChannel = (spell: SpellInfo): boolean => isChanneled(spell) && spell.cast.duration !== 0;
/** TARGET_UNIT_CHANNEL_TARGET (SharedDefines.h; SI l.290: object type UNIT). */
const CHANNEL_TARGET = 77;

/**
 * SPELL_ATTR0_COOLDOWN_ON_EVENT (SD l.395), IsCooldownStartedOnEvent (SI l.1257–1260); Spell.dbc's Category gives no CategoryEntry flags
 * while it is 0 (every kit spell with the attribute: Inner Focus 14751, Nature's Swiftness 17116, Shadowform 15473).
 */
export const COOLDOWN_ON_EVENT = { ex: 0, bit: 0x02000000 };

/**
 * handle_immediate's channel start (S l.4243–4266): the duration with the caster's DURATION mod, then for the PERIODIC_HASTE
 * aura or SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC int32(duration × UNIT_MOD_CAST_SPEED) ("first mod_duration then haste");
 * the spell goes to SPELL_STATE_CASTING and SendChannelStart sets its timer to the duration (S l.5404). The caster stays in
 * the cast until the channel's end (runner.ts). The channel's interrupt mask (AddInterruptMask(ChannelInterruptFlags),
 * S l.4262) is read by runner.ts for moving, the one interrupt the engine raises.
 * A channel of duration 0 starts none (startsChannel). Not built (an error): an endless channel (-1, S l.4265–4271),
 * the PERIODIC_HASTE aura, a cooldown started on the event (IsCooldownStartedOnEvent SI l.1257–1260: SendSpellCooldown
 * skips it, S l.4538–4542, and Spell::cancel and finish reset it).
 */
function startChannel(world: World, caster: Unit, state: CasterState, spell: SpellInfo, target: Unit, at: number, ctx: CastContext): void {
  if (!(spell.cast.duration > 0)) throw new Error(`spell ${spell.id}: a channel of duration ${spell.cast.duration} is not built in the runner`);
  if (hasAttr(spell, COOLDOWN_ON_EVENT)) throw new Error(`spell ${spell.id}: a channel whose cooldown starts on its event is not built in the runner`);
  if (auraEffectsOf(caster).some((x) => x.aura === PERIODIC_HASTE && isAffected(spell, x.family, x.classMask))) throw new Error(`spell ${spell.id}: the PERIODIC_HASTE aura (S l.4257) is not built in the runner`);
  let duration = Math.trunc(applyModF(caster, spell, OP.DURATION, spell.cast.duration, ctx));
  if (hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC)) duration = Math.trunc(f(duration * castSpeedOf(caster)));
  if (!(duration > 0)) throw new Error(`spell ${spell.id}: its channel lasts ${duration} ms after spell mods; the runner needs one above 0`);
  state.casting = { spell: spell.id, target: target.id, started: at, ends: at + duration, cost: 0, ctx, channel: "casting" };
  caster.cast = { spell: spell.id, until: at + duration, target: target.id, started: at };
  holdRangedTimer(state, spell, at);
  // SMSG_CHANNEL_START (SendChannelStart S l.5383–5404), after SMSG_SPELL_GO.
  emit(world, { e: "cast", unit: caster.id, spell: spell.id, target: target.id, ms: duration });
}

/**
 * Spell::_cast from the targets on (S l.4012–4130): the hit rolls, the cost (takePower: TakePower S l.5504–5570 with
 * the explicit target's result), the cooldown, the launch phase and the travel; then the CAST phase procs, before any
 * target is hit (S l.4106–4145). A spell with a speed flies (S l.4148–4166, its applied mods taken now); one without,
 * and every channel (S l.4148), hits at once (handle_immediate S l.4176): a channel starts first (startChannel), then
 * its targets are hit.
 */
/**
 * The spells a unit's own casts are launching now (Spell::cast of a non-triggered spell, which is the caster's current spell while it
 * hits: Spell::prepare's SetCurrentCastedSpell, S l.3790–3791, before its cast(true), l.3815–3816), innermost last. Not state: it holds only inside launch.
 * Player::CastItemCombatSpell's FindCurrentSpellBySpellId(5938) reads it (Shiv's 100 % poison, P l.7584–7586; procs.ts).
 */
const launching = new WeakMap<Unit, number[]>();
/** Unit::FindCurrentSpellBySpellId for a cast launching now (launching above). */
export const isLaunching = (unit: Unit, spell: number): boolean => launching.get(unit)?.includes(spell) ?? false;

export function launch(world: World, caster: Unit, state: CasterState, spell: SpellInfo, target: Unit, at: number, cost: number, ctx: CastContext, dest?: Point): void {
  // A bot turns to what it casts at (mod-playerbots, PlayerbotAI.cpp l.3768); a cone from the caster (Typhoon) goes where he faces. The order
  // is the playbook rule's (ownRules.ts); a player's own cast goes where he looks.
  if (isTrajectoryCast(spell) && caster.ai.turnTo === target.id) { caster.facing = angleTo(caster.pos, target.pos); delete caster.ai.turnTo; }
  const list = launching.get(caster) ?? [];
  launching.set(caster, list);
  list.push(spell.id);
  try { launchNow(world, caster, state, spell, target, at, cost, ctx, dest); } finally { list.pop(); }
}

function launchNow(world: World, caster: Unit, state: CasterState, spell: SpellInfo, target: Unit, at: number, cost: number, ctx: CastContext, dest?: Point): void {
  // Spell::_cast (S l.3966–3976): a player's harmful spell (DmgClass not NONE, not SUPPRESS_TARGET_PROCS) at a unit target tells his pets
  // and guardians (m_Controlled, pet.ts controlledOf; PetAI::OwnerAttacked; petAI.ts, S8a2 Task 6). A pre-death aura's spell (IsFromPreDeathAura) is none of the runner's.
  if (caster.kind === "player" && controlledOf(world, caster).length > 0 && !dest && target !== caster && (explicitTargetMask(spell) & TF.UNIT_MASK) !== 0
    && spell.cast.dmgClass !== DMG_CLASS.NONE && !hasAttr(spell, ATTR.SUPPRESS_TARGET_PROCS)) ownerAttacked(world, caster, target, at);
  const rng = unitRng(world, caster);
  // A cast whose buff is a raid provision (hooks.ts castProvisions; Horn of Winter 57623, Fable's decision on S12a1 Task 10, 6 Dec 2026,
  // route (B)): Spell::_cast's own part is the runner's: TakePower (TakeRunePower's runic power gain; no unit target, so a hit, S l.5504–5570),
  // the cast item, the cooldown (category 1253's 20 s), SMSG_SPELL_GO, the CAST procs, the FINISH procs and the spell mods' end (S l.4713–4716),
  // the swing reset, AfterCast and the cast links; the GCD is startCast's (S l.3821). Its aura effects at the raid are the provision hook's
  // (raidBuffs.ts: the cast lists), so no unit is hit and no held aura stands beside the received buff (one source). [I] Left out with
  // the hits: each raid member's HIT phase procs and HandleThreatSpells' positive threat split over them (S l.5820–5840).
  const provision = castProvisions.has(spell.id) ? provisionHooks.get(spell.id) : undefined;
  if (castProvisions.has(spell.id) && !provision) throw new Error(`spell ${spell.id}: a provision cast without its provision hook (raidBuffs.ts)`);
  if (provision) {
    if (dest || spell.cast.speed > 0 || startsChannel(spell)) throw new Error(`spell ${spell.id}: a provision cast at a destination, with a speed or channelled is not built`);
    rememberCast(state, spell.id);
    takePower(world, caster, state, spell, target, [], [], cost, at, ctx, rng);
    takeItems(caster, spell);
    const provisionCooldown = itemCooldownOf(spell.id) ?? cooldownOf(caster, spell, ctx);
    if (provisionCooldown && !hasAttr(spell, COOLDOWN_ON_EVENT)) { state.cooldowns[spell.id] = at + provisionCooldown; shareCategoryCooldown(caster, state, spell, ctx, at); }
    runeList(world, caster, spell, ctx, at);
    emit(world, { e: "spell", unit: caster.id, spell: spell.id, target: target.id });
    procCast(world, caster, spell, ctx, false, at);
    provision(world, caster, null, at);
    procFinish(world, caster, spell, ctx, false, at);
    removeSpellMods(world, caster, ctx, at);
    resetSwingOnCast(caster, state, spell, ctx, at);
    runAfterCast(world, caster, spell, [], at);
    castLinks(world, caster, spell, null, at);
    return;
  }
  if (isResurrection(spell)) { launchResurrection(world, caster, state, spell, target, at, cost, ctx, rng); return; }
  // The cast's destination in its context (m_targets): a channel's for its aura's channelDest, an area at it for its targets (destArea).
  if (dest) ctx.dest = { ...dest };
  const { units: targets, masks, finished } = selectTargets(world, caster, target, spell, ctx, at);
  // A script's FinishCast in the target selection (SpellScript::FinishCast, SpellScript.cpp l.640–644: SendCastResult with its result, then
  // finish(false)): Spell::_cast sends SendInterrupted and returns (S l.4035–4042), before TakePower, the cooldown and the launch; finish(false)
  // restores the spell mods (Spell::finish S l.4676–4688: none taken here, removeSpellMods is not called). Spell::prepare's TriggerGlobalCooldown
  // still follows the instant cast (S l.3817–3821: runner.ts startCast). Killing Spree 51690 with no enemy within 10 yd (ROG l.401–410:
  // SPELL_FAILED_OUT_OF_RANGE, the "range" refusal's result).
  if (finished) {
    emit(world, { e: "castFailed", unit: caster.id, spell: spell.id, reason: "range" });
    return;
  }
  // PrepareTriggersExecutedOnHit (S l.4047): the ADD_TARGET_TRIGGER auras' triggers, saved with the cast.
  prepareHitTriggers(world, caster, spell, ctx);
  // The scripts' OnCast (S l.4049), after the target selection, before TakePower's SendSpellCooldown and the effects (spell_dk_raise_dead).
  if (anyScript(spell, (s) => s.onCast)) {
    if (startsChannel(spell) || spell.cast.speed > 0 || dest) throw new Error(`spell ${spell.id}: an OnCast hook of a channel, a missile or a destination cast is not built`);
    eachScript(world, spell, "OnCast", (s) => s.onCast, (hook) => hook(world, caster, spell, at));
  }
  rememberCast(state, spell.id);
  const channel = startsChannel(spell);
  // A channel's cancel ends its aura on each holder (cancelCast): a channel carries one target, or with split targets (S7a2 Task 1:
  // Penance's channels) the explicit target and the caster. A missile may carry several (a chain: each lands after its own delay,
  // AddUnitTarget S l.2468–2481).
  const splitPair = targets.length === 2 && targetKind(spell) === "split" && targets[0] === target && targets[1] === caster;
  if (channel && targets.length !== 1 && !splitPair) throw new Error(`spell ${spell.id}: a channel with ${targets.length} targets is not built`);
  // The hit rolls come with the target selection (AddUnitTarget S l.2462), before TakePower reads them (S l.5519–5534).
  const results = targets.map((unit) => rollHit(world, rng, caster, unit, spell, ctx));
  takePower(world, caster, state, spell, target, targets, results, cost, at, ctx, rng);
  // TakeReagents after TakePower (S l.4069–4074), and the cast item (TakeCastItem, S l.4152 / l.4300: nothing between reads it here).
  takeItems(caster, spell);
  // SendSpellCooldown skips a spell whose cooldown starts on its event (S l.4537–4542): its aura sets it (specificMods.ts, S7a2 Task 5).
  // An item's spell takes the item's cooldowns (items.ts itemCooldownOf, P l.11122–11145).
  const cooldown = itemCooldownOf(spell.id) ?? cooldownOf(caster, spell, ctx);
  if (isPotionSpell(spell.id)) potionUsed(state, spell.id, at);
  else if (cooldown && !hasAttr(spell, COOLDOWN_ON_EVENT)) { state.cooldowns[spell.id] = at + cooldown; shareCategoryCooldown(caster, state, spell, ctx, at); }
  const hits = launchTargets(world, caster, target, spell, targets, masks, ctx, rng, at, undefined, results);
  // SMSG_SPELL_GO after the launch phase (HandleLaunchPhase S l.4090, then SendSpellGo l.4093), before the CAST procs; a
  // spell at a destination names its point (its height as `z`) and no unit. Its rune list first (runeList).
  runeList(world, caster, spell, ctx, at);
  if (dest) emit(world, { e: "spell", unit: caster.id, spell: spell.id, target: null, at: { x: dest.x, y: dest.y }, ...(dest.z !== undefined ? { z: dest.z } : {}) });
  else emit(world, { e: "spell", unit: caster.id, spell: spell.id, target: target.id });
  procCast(world, caster, spell, ctx, hits.some((h) => !h.miss && h.crit), at);
  if (spell.cast.speed > 0 && !channel) {
    removeSpellMods(world, caster, ctx, at);
    checkMissileAfterCast(spell);
    if (needsComboPoints(spell) || spell.effects.some((e) => e.effect === EFFECT.ADD_COMBO_POINTS)) throw new Error(`spell ${spell.id}: a missile's combo points (its finish phase at the landing) are not built`);
    const lands = hits.map((hit) => at + travelTime(caster, hit.unit, spell));
    // Several targets (Spell::handle_delayed S l.4310–4385): the threat at the first landing (the earliest, the first launched on a tie: the
    // runner offers equal landings in launch order), the FINISH at the last (the latest, the last launched on a tie).
    const first = lands.indexOf(Math.min(...lands)), last = lands.lastIndexOf(Math.max(...lands));
    hits.forEach((hit, k) => {
      const group = hits.length > 1 ? { explicit: target.id, ...(k === first ? { threat: hits.map((h) => ({ unit: h.unit.id, miss: h.miss })) } : {}), ...(k === last ? { finish: { crit: hits.some((h) => !h.miss && h.crit) } } : {}) } : undefined;
      if (hit.amounts) throw new Error(`spell ${spell.id}: a missile whose launch changed its base points (TargetHit.amounts) is not built`);
      state.missiles.push({ spell: spell.id, target: hit.unit.id, launched: at, lands: lands[k]!, miss: hit.miss, result: hit.result, damage: hit.damage, heal: hit.heal, crit: hit.crit, ctx, ...(hit.beforeTaken !== undefined ? { beforeTaken: hit.beforeTaken } : {}), ...(hit.mask !== undefined ? { mask: hit.mask } : {}), ...(group ? { group } : {}) });
    });
    // The swing timers' reset after the missile's launch (S l.4179–4196).
    resetSwingOnCast(caster, state, spell, ctx, at);
    castLinks(world, caster, spell, takesUnitTarget(spell) ? target : null, at);
    return;
  }
  if (channel) startChannel(world, caster, state, spell, target, at, ctx);
  if ((targetKind(spell) === "dest" || targetKind(spell) === "destAndCaster" || targetKind(spell) === "destArea") !== (dest !== undefined)) throw new Error(`spell ${spell.id}: a destination ${dest ? "given to a spell whose effects take units" : "missing"} (castable.ts planCast)`);
  // A persistent area at TARGET_DEST_CASTER 18 with TARGET_UNIT_DEST_AREA_ENEMY 16 (Consecration, S6a Task 7): its destination is the
  // caster's position (SelectImplicitCasterDestTargets S l.1431); the units in the area are the cast's targets too (SelectImplicitAreaTargets
  // S l.1341–1386), which EffectPersistentAA leaves alone at HIT_TARGET (SE l.1937–1940), so they take only the threat, the hit roll and
  // the hit procs.
  const areaDest = dest ?? (isCasterArea(spell) && spell.effects.some((e) => e.effect === EFFECT.PERSISTENT_AREA_AURA && e.target === 18)
    ? { x: caster.pos.x, y: caster.pos.y, ...(caster.z !== undefined ? { z: caster.z } : {}) } : undefined);
  // GetExplTargetUnit: the unit target InitExplicitTargets keeps (S l.773–783, takesUnitTarget), for the scripts.
  landAll(world, caster, state, spell, hits, takesUnitTarget(spell) ? target : null, at, ctx, areaDest);
  // The swing timers' reset after handle_immediate (S l.4179–4196).
  resetSwingOnCast(caster, state, spell, ctx, at);
  runAfterCast(world, caster, spell, targets, at);
  castLinks(world, caster, spell, takesUnitTarget(spell) ? target : null, at);
}

/**
 * Spell::_cast of a resurrection (resurrect.ts) at a dead raid member: the power, the reagent, the cooldown, SMSG_SPELL_GO, the CAST procs,
 * the one effect, the FINISH procs and the end of the cast's spell mods, as launchNow's other casts. A friend's spell always hits.
 * [I] No HIT phase procs at the dead (Unit::ProcSkillsAndAuras would find none of the kits' auras on him).
 */
function launchResurrection(world: World, caster: Unit, state: CasterState, spell: SpellInfo, target: Unit, at: number, cost: number, ctx: CastContext, rng: Rng): void {
  const e = spell.effects[0]!;
  rememberCast(state, spell.id);
  takePower(world, caster, state, spell, target, [], [], cost, at, ctx, rng);
  takeItems(caster, spell);
  const cooldown = cooldownOf(caster, spell, ctx);
  if (cooldown) { state.cooldowns[spell.id] = at + cooldown; shareCategoryCooldown(caster, state, spell, ctx, at); }
  runeList(world, caster, spell, ctx, at);
  emit(world, { e: "spell", unit: caster.id, spell: spell.id, target: target.id });
  procCast(world, caster, spell, ctx, false, at);
  requestResurrect(caster, target, spell, effectValue(caster, spell, e, rng, ctx), e.misc);
  procFinish(world, caster, spell, ctx, false, at);
  removeSpellMods(world, caster, ctx, at);
  resetSwingOnCast(caster, state, spell, ctx, at);
}

/**
 * The caster's own cast went off (state.ts castOrder, rotation.ts castSince): its number in the caster's order of casts. Our own bookkeeping
 * beside Spell::_cast; it changes nothing the server does. A triggered cast (castTriggered) is not the caster's choice and is not counted.
 */
function rememberCast(state: CasterState, spell: number): void {
  state.castCount = (state.castCount ?? 0) + 1;
  (state.castOrder ??= {})[spell] = state.castCount;
}

/** The spell script's AfterCast (S l.4200–4204) of an immediate cast, before its cast links (S l.4204–4215; SpellScript.afterCast). */
function runAfterCast(world: World, caster: Unit, spell: SpellInfo, targets: readonly Unit[], at: number): void {
  eachScript(world, spell, "AfterCast", (s) => s.afterCast, (hook) => hook(world, caster, spell, targets, at));
}

/** A missile's AfterCast comes at its launch, before its hits (S l.4200–4204 after the delayed launch): not built. */
function checkMissileAfterCast(spell: SpellInfo): void {
  if (anyScript(spell, (s) => s.afterCast)) throw new Error(`spell ${spell.id}: a missile's AfterCast (S l.4200–4204, before its hits) is not built`);
}

/**
 * spell_linked_spell's cast links at the end of Spell::_cast (S l.4204–4215, after AfterCast; data.ts castLinksOf): each positive id cast,
 * triggered, at the cast's unit target (m_targets.GetUnitTarget()), else the caster; a negative id's auras leave the caster
 * (RemoveAurasDueToSpell, AURA_REMOVE_BY_DEFAULT). Ardent Defender's heal 66235 brings its debuff 66233.
 */
function castLinks(world: World, caster: Unit, spell: SpellInfo, unitTarget: Unit | null, at: number): void {
  for (const id of castLinksOf(spell.id)) {
    if (id < 0) { for (const a of caster.auras.filter((x) => x.spell === -id)) removeAuraEntry(world, caster, a, "default", at); continue; }
    castTriggeredNow(world, caster, unitTarget ?? caster, id, at, {});
  }
}

/**
 * Spell::HandleThreatSpells (threat.ts threatSpells) where _handle_immediate_phase calls it (S l.4387–4395), for every cast:
 * - an immediate one in handle_immediate (S l.4176, l.4277), after HandleLaunchPhase (S l.4090: the launch's damage and
 *   crit rolls, its LAUNCH triggers), the SPELL_GO and the CAST procs, before the HIT effects and the first target;
 * - a missile at its first handle_delayed (S l.4327–4330, m_delayTrajectory 0 for a unit target): SpellEvent::Execute
 *   records the delay's start and replans the event to the delay moment (S l.8547–8573), the earliest target's arrival, so
 *   the threat comes at the missile's landing (land), just before its hit. A missile here has one target.
 * Its targets are m_UniqueTargetInfo with each one's missCondition (the launch's hit rolls).
 */
function handleThreat(world: World, caster: Unit, spell: SpellInfo, hits: readonly { unit: Unit; miss: boolean }[], ctx: CastContext): void {
  threatSpells(world, caster, spell, hits.map((h) => ({ unit: h.unit, miss: h.miss })), ctx);
}

/**
 * handle_immediate's hits (S l.4239–4308): first _handle_immediate_phase's threat (handleThreat) and HANDLE_HIT effects, once per cast (S l.4388–4400):
 * a persistent area aura at the destination (Spell::EffectPersistentAA SE l.1937–1971, area.ts createArea); then each target
 * in m_UniqueTargetInfo's order (DoAllEffectOnTarget), each with its log entry, then the FINISH procs once (S l.4456–4494)
 * and, but for a channel (finished later), Spell::finish's RemoveSpellMods (S l.4713–4716). For one target this is land's
 * order for an immediate spell (land stays for missiles).
 */
function landAll(world: World, caster: Unit, state: CasterState, spell: SpellInfo, hits: TargetHit[], explicit: Unit | null, at: number, ctx: CastContext, dest?: Point): void {
  handleThreat(world, caster, spell, hits, ctx);
  // One dynamic object and aura for all its PERSISTENT_AREA_AURA effects (SE l.1946–1970: m_spellAura made at the first; area.ts).
  if (spell.effects.some((e) => e.effect === EFFECT.PERSISTENT_AREA_AURA)) {
    if (!dest) throw new Error(`spell ${spell.id}: a persistent area aura without a destination`);
    createArea(world, caster, state, spell, dest, at, ctx);
  }
  // The HANDLE_HIT summons in effect order (HandleEffects of each effect, S l.4398–4400): the object at the caster's place.
  for (const e of spell.effects) if (isCasterObject(e)) summonObject(world, caster, spell, e, at);
  // The creature summons likewise (Spell::EffectSummonType at HANDLE_HIT, SE l.2448–2451; summons.ts).
  for (const e of spell.effects) if (isBuiltSummon(e)) {
    if (!summonHooks.summon) throw new Error(`spell ${spell.id}: a summon without summons.ts (its hook)`);
    summonHooks.summon(world, caster, spell, e, at, explicit, dest);
  }
  // Spell::EffectSummonPet at HANDLE_HIT (SE l.3371–3483; petSummon.ts).
  for (const e of spell.effects) if (e.effect === SUMMON_PET_EFFECT) {
    if (!summonHooks.summonPet) throw new Error(`spell ${spell.id}: a SUMMON_PET without petSummon.ts (its hook)`);
    summonHooks.summonPet(world, caster, spell, e, at);
  }
  // The scripts' OnEffectHit at HANDLE_HIT in effect order (SpellScript.effectHit).
  for (const e of spell.effects) {
    if (!anyScript(spell, (s) => s.effectHit?.[e.i])) continue;
    const value = effectValue(caster, spell, e, unitRng(world, caster), ctx);
    eachScript(world, spell, "OnEffectHit", (s) => s.effectHit?.[e.i], (hook) => hook(world, caster, spell, value, at));
  }
  for (const hit of hits) {
    state.log.push({ spell: spell.id, launched: at, landed: at, miss: hit.miss });
    hitTarget(world, caster, spell, ctx, hit, at, explicit);
  }
  comboFinish(world, caster, spell, ctx, hits.some((h) => h.miss && h.unit === explicit), at);
  procFinish(world, caster, spell, ctx, hits.some((h) => !h.miss && h.crit), at);
  if (!startsChannel(spell)) removeSpellMods(world, caster, ctx, at);
}

/**
 * SMSG_SPELL_GO's CAST_FLAG_RUNE_LIST part (S l.5006–5015, l.5055–5076), the `runes` event just before the cast's `spell`
 * event (the same packet): when the flag is set, the mask Spell::m_runesState held (ctx.runesState: TakeRunePower's, an
 * ACTIVATE_RUNE effect's, else 0) and the runes now (runes.ts emitRuneList). A triggered cast takes no power (TakePower
 * skipped, S l.4069–4072), so a triggered rune spell's list starts from 0. Not modelled: IsNeedSendToClient (S l.8469–8476),
 * which sends no SPELL_GO at all for a triggered spell without a visual; the stream's `spell` event has no such check either.
 */
function runeList(world: World, caster: Unit, spell: SpellInfo, ctx: CastContext, at: number): void {
  const runes = casterState(caster)?.runes;
  if (sendsRuneList(caster, spell, runes)) emitRuneList(world, caster, runes!, spell, ctx.runesState ?? 0, at);
}

/**
 * Spell::TakePower (S l.5504–5570) at the cast, after the hit rolls:
 * - mana in full, and the five-second rule's last spend (l.5566–5569);
 * - a rune spell's runes and runic power with the explicit target's hit (TakeRunePower, runes.ts);
 * - a runic-power, rage or energy spell's cost on a hit, else irand(0, cost / 4) of the cost after SPELLMOD_SPELL_COST_REFUND_ON_FAIL
 *   (l.5519–5534, l.5560–5563), at least 0 left (ModifyPower); nothing, and no draw, for a cost of 0, also one the
 *   refund brought to 0 (l.5543–5544);
 * - a health cost (POWER_HEALTH, Blood Tap) as ModifyHealth(−cost) (l.5547–5552);
 * - a pet's focus in full (S8a2 Task 7).
 * A hit is a result other than a miss, dodge or parry (l.5527: block, absorb and reflect count as hits; the block is built);
 * a cast without a unit target hits. A cast by an item or a triggering aura takes none (l.5510): the runner's launch is
 * neither.
 */
function takePower(world: World, caster: Unit, state: CasterState, spell: SpellInfo, target: Unit, targets: Unit[], results: HitResult[], cost: number, at: number, ctx: CastContext, rng: Rng): void {
  // A cost of 0 takes nothing (S l.5543–5544; a refund on a miss cannot raise it); runes are counted by TakeRunePower (l.5537–5541).
  if (spell.cast.powerType !== POWER.RUNE && !cost) return;
  const i = targets.indexOf(target);
  // A block counts as a hit (l.5527: SPELL_MISS_BLOCK; Shield Bash's complete block, the warriors).
  const hit = i < 0 || results[i] === "hit" || results[i] === "block";
  switch (spell.cast.powerType) {
    case POWER.MANA:
      // A druid's mana beside her form's power (CasterState.kept: ModifyPower(POWER_MANA), the field of its own, l.5560–5561).
      if (state.powerType !== POWER.MANA) modifyKept(caster, POWER.MANA, -cost);
      else caster.power = (caster.power ?? 0) - cost;
      if (cost > 0) state.lastSpend = at;
      return;
    case POWER.RUNE: takeRunePower(world, caster, state, spell, hit, at, ctx); return;
    // ModifyHealth(−cost) (S l.5547–5552), whatever the hit; CheckPower kept the health above the cost (castable.ts planCast).
    // AzerothCore logs no line for it, and no consumer rebuilds health from the stream (frames carry `hp`): no event.
    case POWER.HEALTH: caster.hp -= cost; return;
    case POWER.RAGE:
    case POWER.ENERGY:
    case POWER.RUNIC_POWER: {
      // Rage and energy as runic power (l.5522: all refund on a miss; the warriors and the rogues, 11 Dec 2026).
      // The refund on a miss comes first (l.5530), so a cost it brings to 0 takes nothing and draws nothing (l.5543–5544).
      const left = hit ? cost : Math.trunc(applyModF(caster, spell, OP.SPELL_COST_REFUND_ON_FAIL, cost, ctx));
      if (!left) return;
      const taken = hit ? left : range(rng, 0, Math.trunc(left / 4));
      // A druid's kept energy (CasterState.kept): ModifyPower of its field (l.5560–5563); the client shows the active power only.
      if (spell.cast.powerType !== state.powerType && keptOf(state, spell.cast.powerType)) { modifyKept(caster, spell.cast.powerType, -taken); return; }
      // ModifyPower(PowerType, −taken) (l.5560–5563), with its SMSG_POWER_UPDATE (runes.ts modifyRunicPower).
      modifyRunicPower(world, caster, -taken, true, spell.cast.powerType);
      return;
    }
    // Focus (S8a2 Task 7: a pet's): a caster that is no player always "hits" (the refund is a player's, l.5520–5535), ModifyPower(−cost)
    // (l.5560–5561; U l.10841–10868: at least 0) with its SMSG_POWER_UPDATE.
    case POWER.FOCUS: {
      if (caster.kind === "player") throw new Error(`spell ${spell.id}: a player's focus is not built`);
      const value = Math.max(0, (caster.power ?? 0) - cost);
      if (value === caster.power) return;
      caster.power = value;
      emit(world, { e: "powerUpdate", unit: caster.id, power: POWER.FOCUS, value });
      return;
    }
    default: throw new Error(`spell ${spell.id}: power type ${spell.cast.powerType} is not built`);
  }
}

/**
 * A missile's arrival (S l.2623–3090), its FINISH (S l.4456–4494) and Spell::finish's RemoveSpellMods (S l.4713–4716).
 * A channel stays in SPELL_STATE_CASTING after its FINISH phase (S l.4306–4307), so its Spell::finish, with the
 * RemoveSpellMods, comes at the channel's end or cancel (runner.ts).
 */
export function land(world: World, caster: Unit, state: CasterState | undefined, missile: Missile): void {
  const spell = spellInfo(missile.spell);
  if (anyScript(spell, (s) => s.effectHit && Object.keys(s.effectHit).length > 0)) throw new Error(`spell ${spell.id}: a missile's OnEffectHit (HANDLE_HIT) is not built`);
  // One of several targets (Missile.group): the threat with the first landing, the FINISH with the last.
  const group = missile.group;
  if (!group) handleThreat(world, caster, spell, [{ unit: world.units[missile.target]!, miss: missile.miss }], missile.ctx);
  else if (group.threat) handleThreat(world, caster, spell, group.threat.map((t) => ({ unit: world.units[t.unit]!, miss: t.miss })), missile.ctx);
  // A runner caster's log; a model caster has none (state.ts missilesOf).
  state?.log.push({ spell: spell.id, launched: missile.launched, landed: missile.lands, miss: missile.miss });
  // The explicit target (GetExplTargetUnit): the cast's unit target, for a chain's others too.
  // The heal launched with the missile (its TargetInfo's damage below 0, S l.2688–2689; handle_delayed S l.4310–4385; S7a2 Task 1: Penance's
  // 52985), with the crit rolled at the launch (S l.2462).
  // The target's effect mask from the launch (TargetInfo::effectMask, AddUnitTarget S l.2413–2416), which DoAllEffectOnTarget reads at the
  // landing (S l.2632): a target immune to some effects takes the rest (17 Dec 2026, the Mirror Images' Frostbolt 59638 at a boss immune to
  // its snare).
  hitTarget(world, caster, spell, missile.ctx, { unit: world.units[missile.target]!, miss: missile.miss, result: missile.result, damage: missile.damage, heal: missile.heal, crit: missile.crit, ...(missile.beforeTaken !== undefined ? { beforeTaken: missile.beforeTaken } : {}), ...(missile.mask !== undefined ? { mask: missile.mask } : {}) }, missile.lands, world.units[group ? group.explicit : missile.target]!, missile.amounts);
  if (group && !group.finish) return;
  procFinish(world, caster, spell, missile.ctx, group ? group.finish!.crit : !missile.miss && missile.crit, missile.lands);
  if (!startsChannel(spell)) removeSpellMods(world, caster, missile.ctx, missile.lands);
}

/**
 * Spell::cancel(bySelf = false) of the caster's cast under way (S l.3829–3911), as moving and death call it (death:
 * Unit::setDeathState → InterruptNonMeleeSpells(false) U l.11200–11201, l.4079–4092 → InterruptSpell U l.4007–4035):
 * - SPELL_STATE_PREPARING, a cast with a cast time or a channel before its first update: CancelGlobalCooldown
 *   (S l.3841–3842, l.9313). Its cost, cooldown and aura come at the cast (launch), so there are none to undo.
 * - A channel in SPELL_STATE_CASTING (S l.3854–3878): its aura goes from each hit target with AURA_REMOVE_BY_CANCEL, the
 *   cast's spell mods are taken (RemoveSpellMods); the GCD and the cooldown stay.
 * The caster may cast again from `at`, a channel's caster at its GCD's end.
 */
export function cancelCast(world: World, caster: Unit, at: number): void {
  const state = casterState(caster);
  const casting = state?.casting;
  if (!state || !casting) return;
  const spell = spellInfo(casting.spell);
  const category = spell.cast.gcdCategory;
  state.casting = null;
  caster.cast = null;
  if (casting.channel === "casting") {
    // Each hit target's aura (RemoveOwnedAura per target, S l.3859–3863): the cast's target, and for a channel with split targets (S7a2
    // Task 1: Penance's) the caster too.
    const target = world.units[casting.target];
    const holders = targetKind(spell) === "split" && target !== caster ? [target, caster] : [target];
    for (const holder of holders) {
      const held = holder?.auras.find((a) => a.spell === casting.spell && a.source === caster.id);
      if (held) removeAuraEntry(world, holder!, held, "cancel", at);
    }
    // Spell::cancel's RemoveDynObject (S l.3886–3891): the channel's dynamic object goes (Volley's area, S8a2 Task 13).
    for (const area of state.areas.filter((x) => x.spell === casting.spell)) removeArea(world, caster, state, area, at);
    removeSpellMods(world, caster, casting.ctx, at);
    releaseRangedTimer(state, at);
    releaseMeleeTimers(state, at);
    state.melee.resume = Math.max(state.melee.resume, at);
    state.readyAt = Math.max(at, state.gcd[category] ?? 0);
    return;
  }
  if (spell.cast.gcd && (state.gcd[category] ?? 0) > at) state.gcd[category] = at;
  releaseMeleeTimers(state, at);
  state.melee.resume = Math.max(state.melee.resume, at);
  state.readyAt = at;
}
castHooks.cancel = cancelCast;

/**
 * Whether a cast is triggered by an aura (Spell's m_triggeredByAuraSpell, which GetDiminishingReturnsGroupForSpell reads, S l.3201): a cast
 * without a triggering spell has none; a triggering record whose effect TRIGGER_SPELL 64 or TRIGGER_MISSILE 32 names the spell triggered it
 * as a spell effect (no aura); one whose aura effect (PROC_TRIGGER_SPELL 42, PERIODIC_TRIGGER_SPELL 23, PERIODIC_TRIGGER_SPELL_WITH_VALUE 227,
 * PROC_TRIGGER_SPELL_WITH_VALUE 231) names it, as an aura. Any other trigger (a script's) is an error when the group depends on it.
 */
function triggeredByAura(spell: SpellInfo, ctx: CastContext): boolean {
  if (ctx.triggeredBy === undefined) return false;
  const by = recordOf(ctx.triggeredBy);
  if (by?.effects.some((e) => (e.effect === 64 || e.effect === 32) && e.trigger === spell.id)) return false;
  if (by?.effects.some((e) => AURA_EFFECTS.has(e.effect) && [42, 23, 227, 231].includes(e.aura) && e.trigger === spell.id)) return true;
  const r = recordOf(spell.id);
  const mech = (r?.mechanic ? 1 << r.mechanic : 0) | (r?.effects ?? []).reduce((m, e) => (e.mechanic ? m | (1 << e.mechanic) : m), 0);
  if (mech & ((1 << 12) | (1 << 7))) throw new Error(`spell ${spell.id} triggered by ${ctx.triggeredBy}: whether an aura triggered it (m_triggeredByAuraSpell, its diminishing group S l.3201) is not built`);
  return false;
}

/**
 * HandleModFear (SAE) → Unit::SetControlled(apply, UNIT_STATE_FLEEING, caster, true) on a player (U l.13984–14100; charmed runners Task 8):
 * - apply, not yet fleeing (l.13988–13989): ClearUnitState(MELEE_ATTACKING) with SendMeleeAttackStop (the swing stops: swing.ts
 *   stopAttack), SetFeared (MoveFleeing from the caster, movement.ts startFleeing) and CastStop (cancelCast) (l.14013–14022); a stunned or
 *   confused player's fear only sets the state (l.14014): it flees once that control ends (controlTail; 22 Dec 2026), a pet's is not built;
 * - removal: nothing while another fear aura is held (HasFearAura); else SetFeared(false): the fleeing move expires and StopMoving
 *   (U l.14234–14247).
 */
function fearHeld(world: World, unit: Unit, aura: Aura, applied: boolean, at: number): void {
  const isFear = (a: Aura) => (recordOf(a.spell)?.effects ?? []).some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_FEAR);
  if (!isFear(aura)) return;
  // A creature whose AI asks its control state: spells/creatureControl.ts (SetFeared, FleeingMovementGenerator<Creature>).
  if (isControlledCreature(world, unit)) return;
  // An inert module creature (UnitDef.inert, the dummy 31146; 19 Dec 2026): its creature_immunities -26 hold MECHANIC_GRIP alone, so a fear lands.
  // SetFeared's MoveFleeing has nothing to move: creature_template_movement 31146 is Rooted (a creature's UNIT_STATE_ROOT, kept by SetControlled's
  // l.14041–14042; FleeingMovementGenerator waits under UNIT_STATE_NOT_MOVE), and NullCreatureAI neither swings nor casts. The rolls read the
  // state (mods.ts isControlled).
  if (unit.kind !== "pet" && unitDef(world, unit)?.inert) return;
  // A pet or guardian (21 Dec 2026: a mind-controlled priest's Psychic Scream at the Army of the Dead's ghouls) as a player: SetControlled
  // makes no difference by its AI. Its MoveFleeing goes into the controlled slot over its chase or follow, which goes on at the fear's end
  // (MotionMaster's slots: movement.ts startFleeing); its swing stops (swing.ts holdsControl), its casts are refused (castable.ts).
  if (unit.kind !== "player" && unit.kind !== "pet") throw new Error(`${unit.name}: a fear on a ${unit.kind} (SetControlled FLEEING, a creature's fleeing move) is not built`);
  if (applied) {
    if (unit.move.kind === "flee") return;
    if (unit.auras.some((a) => a !== aura && (holdsType(a, AURA.MOD_STUN) || holdsType(a, AURA.MOD_CONFUSE)))) {
      if (unit.kind === "player") return;
      throw new Error(`${unit.name}: a fear on a stunned or confused ${unit.kind} (U l.14014) is not built`);
    }
    stopAttack(unit);
    if (aura.source === undefined) throw new Error(`${unit.name}: fear ${aura.spell} without a caster (MoveFleeing needs its enemy, MM l.903–904)`);
    startFleeing(world, unit, world.units[aura.source]!, at);
    if (unit.kind === "player" || casterState(unit)?.casting) cancelCast(world, unit, at);
  } else if (!unit.auras.some((a) => a !== aura && isFear(a)) && unit.move.kind === "flee") {
    // SetFeared(false): MovementExpired, StopMoving (U l.14234–14247); a pet's generator under the fear goes on.
    const under = unit.move.resume;
    stopMoving(world, unit);
    if (under) unit.move = under.kind === "chase" ? { ...under, moving: false } : under;
  }
}
auraHooks.on(fearHeld);

/**
 * HandleModConfuse (SAE l.3635–3645) → Unit::SetControlled(apply, UNIT_STATE_CONFUSED) on a player (U l.14001–14009, l.14054–14058; 17 Dec 2026,
 * Polymorph 12826 and Blind 2094 on a charmed player):
 * - apply, not yet confused (l.13988–13989: another confuse aura's state holds): ClearUnitState(MELEE_ATTACKING) with SendMeleeAttackStop
 *   (swing.ts stopAttack), SetConfused (MoveConfused: movement.ts startConfused) and CastStop (cancelCast); a stunned holder's confuse only
 *   sets the state (l.14002) and its move starts at the stun's end (controlTail; 22 Dec 2026); a fleeing one's (the confused move over the
 *   fleeing one in the controlled slot) is not built;
 * - removal: nothing while another confuse aura is held (HasConfuseAura); else SetConfused(false): the confused move expires and StopMoving
 *   (U l.14269–14277). SetTarget() (l.14266, l.14279–14280) is not modelled [I], as the stun's.
 * An inert module creature (the dummy) has nothing to move or stop.
 */
function confuseHeld(world: World, unit: Unit, aura: Aura, applied: boolean, at: number): void {
  const isConfuse = (a: Aura) => holdsType(a, AURA.MOD_CONFUSE);
  if (!isConfuse(aura)) return;
  if (unit.kind !== "player" && unit.kind !== "pet" && unitDef(world, unit)?.inert) return;
  // A creature whose AI asks its control state: spells/creatureControl.ts (SetConfused, ConfusedMovementGenerator<Creature>).
  if (isControlledCreature(world, unit)) return;
  if (unit.kind !== "player") throw new Error(`${unit.name}: a confuse on a ${unit.kind} (SetControlled CONFUSED, a creature's confused move) is not built`);
  const others = unit.auras.filter((a) => a !== aura);
  if (applied) {
    if (others.some(isConfuse)) return;
    if (others.some((a) => holdsType(a, AURA.MOD_STUN))) return;
    if (unit.move.kind === "flee") throw new Error(`${unit.name}: a confuse on a fleeing player (MoveConfused over FleeingMovementGenerator) is not built`);
    stopAttack(unit);
    startConfused(world, unit);
    cancelCast(world, unit, at);
  } else if (!others.some(isConfuse)) {
    if (unit.move.kind === "confused") stopMoving(world, unit);
    controlTail(world, unit, aura, at);
  }
}
auraHooks.on(confuseHeld);

/**
 * SetControlled's removal tail on a player (U l.14068–14096; spells/creatureControl.ts reapply for a creature; 22 Dec 2026): as `ended`, a
 * stun, root or confuse, goes and no stun is left, the confuse still held moves it (SetConfused(true)), else the first fear still held
 * (SetFeared(true) from that aura's caster, l.14082–14086). SetConfused and SetFeared alone: no attack stop and no CastStop.
 */
function controlTail(world: World, unit: Unit, ended: Aura, at: number): void {
  if (unit.kind !== "player" || !unit.alive) return;
  const held = (type: number) => unit.auras.find((a) => a !== ended && holdsType(a, type));
  if (held(AURA.MOD_STUN)) return;
  if (held(AURA.MOD_CONFUSE)) startConfused(world, unit);
  else {
    const fear = held(AURA.MOD_FEAR);
    if (!fear) return;
    if (fear.source === undefined) throw new Error(`${unit.name}: fear ${fear.spell} without a caster (MoveFleeing needs its enemy, MM l.903–904)`);
    startFleeing(world, unit, world.units[fear.source]!, at);
  }
}

/** Whether an aura's record holds an aura effect of `type`. */
const holdsType = (a: Aura, type: number): boolean => (recordOf(a.spell)?.effects ?? []).some((e) => AURA_EFFECTS.has(e.effect) && e.aura === type);

/**
 * A player's stun or root from a runner aura (charmed runners Task 11, the stun and root holds [Fable, 7 Dec 2026, Checkpoint A]):
 * - a stun, SetControlled(STUNNED) (U l.13986–13995) → SetStunned(true) (U l.14102–14120): rooted (SetRooted(true, true), StopMoving through
 *   SendMoveRoot l.14179–14181 for a unit no client controls; a client's own moves stop at SMSG_FORCE_MOVE_ROOT), CastStop; a second stun
 *   changes nothing (HasUnitState, l.13988–13989). SetTarget() (l.14109) is not modelled [I]: the engine keeps no target field for it.
 * - a root, SetControlled(ROOT) (l.13996–13998): SetRooted(true) unless stunned: StopMoving.
 * While either holds, the unit does not move (movement.ts moveAll), swings nothing (swing.ts attackerStateUpdate, U l.2776–2779: a stun) and
 * casts nothing (castable.ts, CheckCasterAuras S l.7182–7211: a stun). At the end nothing is restored but the target field (l.14122–14123).
 * Not built: a stun or root on a fleeing pet (its flee generator under the root), and on a creature but Saurfang's Blood Beasts, the pets
 * and guardians (17 Dec 2026) and the controlled creatures (auras.ts applyAura).
 */
function stunOrRootHeld(world: World, unit: Unit, aura: Aura, applied: boolean, at: number): void {
  const stun = holdsType(aura, AURA.MOD_STUN), root = holdsType(aura, AURA.MOD_ROOT);
  if (!stun && !root) return;
  if (!applied) {
    // The last stun or root of its kind: the confuse or fear held under it moves the player again (controlTail).
    if (!unit.auras.some((a) => a !== aura && ((stun && holdsType(a, AURA.MOD_STUN)) || (root && holdsType(a, AURA.MOD_ROOT))))) controlTail(world, unit, aura, at);
    return;
  }
  // An inert module creature (UnitDef.inert, the dummy) has nothing to stop: its control state is read by the rolls only (mods.ts isControlled).
  if (unit.kind !== "player" && unit.kind !== "pet" && unitDef(world, unit)?.inert) return;
  // A creature whose AI asks its control state: spells/creatureControl.ts (SetStunned, SetRooted, CastStop of its cast).
  if (isControlledCreature(world, unit)) return;
  // Saurfang's Blood Beasts (auras.ts applyAura, 17 Dec 2026): rooted and stopped as a player; they cast nothing (a module cast under it,
  // CastStop of a creature's spell, is not built).
  if (unit.kind === "beast" && unit.cast) throw new Error(`${unit.name}: a ${stun ? "stun" : "root"} stopping a creature's cast (CastStop, U l.14119) is not built`);
  // A pet or guardian (17 Dec 2026, auras.ts applyAura): rooted and stopped as a player, its cast (a Mirror Image's Frostbolt) stopped;
  // a guardian whose script asks its control state (guardianScripts.ts asksControl: the ghouls) too.
  if (unit.kind !== "player" && unit.kind !== "beast" && unit.kind !== "pet" && !guardianScriptOf(unit)?.asksControl) throw new Error(`${unit.name}: a ${stun ? "stun" : "root"} on a ${unit.kind} is not built`);
  // A fleeing player stops (its fear goes on at the end, controlTail); a pet's fleeing move under the root is not built.
  if (unit.move.kind === "flee" && unit.kind !== "player") throw new Error(`${unit.name}: a ${stun ? "stun" : "root"} on a fleeing ${unit.kind} (U l.13986–13998 under FleeingMovementGenerator) is not built`);
  const others = unit.auras.filter((a) => a !== aura);
  if (stun) {
    if (others.some((a) => holdsType(a, AURA.MOD_STUN))) return;
    stopMoving(world, unit);
    if (casterState(unit)?.casting) cancelCast(world, unit, at);
  } else if (!others.some((a) => holdsType(a, AURA.MOD_STUN) || holdsType(a, AURA.MOD_ROOT))) stopMoving(world, unit);
}
auraHooks.on(stunOrRootHeld);

/**
 * A channel whose aura went with more than 300 ms left (dispelled, or its holder died): Spell::update's UpdateChanneledTargetList
 * (S l.4620–4626, l.3475–3562). A target without the channel's aura application, or no longer a valid target (dead), keeps its effect in
 * the "need alive" mask (S l.3518–3541); with an effect uncovered, every remaining target's application goes (RemoveAura, the default
 * mode, S l.3545–3556: Penance's periodic aura on the caster) and the update finishes the spell (finish(), S l.4624–4625): not a
 * cancel. finish(true) takes the cast's spell mods as the timer's end does (S l.4713–4716); the channel kept its GCD.
 * Not built: the range part (S l.3526–3531: a holder beyond the spell's range + min(3, 10 %) loses its application); a runner's channel
 * target that walks away keeps it.
 */
export function finishLostChannel(world: World, caster: Unit, at: number): void {
  const state = casterState(caster);
  const casting = state?.casting;
  if (!state || !casting || casting.channel !== "casting") throw new Error(`${caster.name}: finishLostChannel without a channel under way`);
  const spell = spellInfo(casting.spell);
  state.casting = null;
  caster.cast = null;
  const target = world.units[casting.target];
  const holders = targetKind(spell) === "split" && target !== caster ? [target, caster] : [target];
  for (const holder of holders) {
    const held = holder?.auras.find((a) => a.spell === casting.spell && a.source === caster.id);
    if (held) removeAuraEntry(world, holder!, held, "default", at);
  }
  removeSpellMods(world, caster, casting.ctx, at);
  releaseRangedTimer(state, at);
  releaseMeleeTimers(state, at);
  state.melee.resume = Math.max(state.melee.resume, at);
  state.readyAt = Math.max(at, state.gcd[spell.cast.gcdCategory] ?? 0);
}

/**
 * One target's part (DoAllEffectOnTarget S l.2623–3090): a dead target takes nothing (S l.2663); a miss sends its
 * miss and its HIT procs; else the aura (DoSpellHitOnUnit S l.3191–3332), each effect's hit handler, the SpellScript's
 * OnHit (S l.2820: it may set the hit damage), then the heal (S l.2827–2878) or the damage (crit bonus, resist, dealt,
 * threat) with the HIT procs of either (S l.2964–2968), then the SpellScript's AfterHit (S l.3087).
 */
export function hitTarget(world: World, caster: Unit, spell: SpellInfo, ctx: CastContext, t: TargetHit, at: number, explicit: Unit | null, amounts?: Record<number, number>): void {
  const target = t.unit;
  // m_spellValue's base points changed at the launch (TargetHit.amounts), over the cast's own.
  if (t.amounts) amounts = { ...amounts, ...t.amounts };
  // DoAllEffectOnTarget (S l.2663): nothing when the target's life changed since its selection (TargetInfo::alive).
  if (target.alive === (t.dead === true)) return;
  // DoAllEffectOnTarget's SetInCombatWith (S l.2692–2697), before the effects and for a missed target too: a negative spell at a
  // hostile unit engages it with the original caster (HasInitialAggro, or the unit engaged already). TRIGGERED_DONT_ENTER_COMBAT
  // is not in TRIGGERED_FULL_MASK (SpellDefines.h l.158, l.162): a triggered cast engages too.
  if (target !== caster && isAttackable(world, target) && !isPositiveSpell(spell))
    attacked(world, ctx.originalCaster !== undefined ? world.units[ctx.originalCaster]! : caster, target, !hasAttr(spell, ATTR.NO_THREAT) && !hasAttr(spell, ATTR.SUPPRESS_TARGET_PROCS));
  // DoSpellHitOnUnit (S l.3097–3101): a delayed spell's target that became immune between the launch and the hit is SPELL_MISS_IMMUNE
  // (a player's school immunity, immunity.ts; a creature's template does not change after the launch's check, so it is not asked again).
  if (!t.miss && spell.cast.speed && (target.kind === "player" || schoolImmunitiesOf(target).length > 0)
    && ((t.damage > 0 && isImmuneToDamage(world, target, spell, caster)) || isImmuneToSpell(world, target, spell, caster))) t = { ...t, miss: true, result: "immune" };
  // Every script's BeforeHit with the miss (SpellScript.beforeHit).
  eachScript(world, spell, "BeforeHit", (s) => s.beforeHit, (hook) => hook(world, caster, target, spell, t.miss ? t.result as "miss" | "dodge" | "parry" | "block" | "immune" : null, at));
  if (t.miss) {
    emit(world, { e: "miss", source: caster.id, unit: target.id, spell: spell.id, ...(t.result !== "miss" ? { outcome: t.result as "dodge" | "parry" | "block" | "immune" } : {}) });
    procHit(world, caster, target, spell, ctx, { damage: 0, crit: false, miss: true, result: t.result }, at);
    return;
  }
  const rng = unitRng(world, caster);
  // The aura's caster is the cast's original caster (TryRefreshStackOrCreate with m_originalCaster, S l.3252); its
  // holder follows the casting unit's targets.
  const auraCaster = ctx.originalCaster !== undefined ? world.units[ctx.originalCaster]! : caster;
  // The aura first, then the other effects: Spell::EffectApplyAura applies each aura effect at its own index (SE l.1374–1383,
  // _ApplyEffectForTargets), among the effects' HIT_TARGET handlers in index order. The runner applies the whole aura at once,
  // which is that order for every effect but an ATTACK_ME before the first aura effect: EffectTaunt reads the victim before
  // MOD_TAUNT changes it (Dark Command 56222: ATTACK_ME 0, MOD_TAUNT 1), so it runs before the aura.
  const firstAura = Math.min(Infinity, ...spell.effects.filter((e) => e.effect === EFFECT.APPLY_AURA).map((e) => e.i));
  // HIT_TARGET runs each effect of the target's mask (DoAllEffectOnTarget S l.2632, DoSpellHitOnUnit S l.3105–3112).
  // A built summon's effect is no unit's (EffectSummonType works at HANDLE_HIT only, SE l.2450; landAll): the Shadowfiend's 34433 beside its
  // trigger at the caster (17 Dec 2026).
  const effects = spell.effects.filter((e) => inMask(t.mask, e) && !isBuiltSummon(e));
  const early = effects.filter((e) => e.effect === EFFECT.ATTACK_ME && e.i < firstAura);
  for (const e of early) effectHit(world, caster, target, spell, e, at, rng, ctx, explicit, amounts);
  // An endless aura the holder's sheet holds as its self buff (SPECS.self: the presence it keeps) is the same aura: a cast
  // refreshes it (Unit::_TryStackingOrRefreshingExistingAura U l.4418–4472), an endless one has nothing to refresh, and its REAL
  // hooks do not run again (part 1's header, point 8). No second entry.
  const auraEffects = spell.effects.filter((e) => AURA_EFFECTS.has(e.effect));
  // The aura takes the mask's aura effects (TryRefreshStackOrCreate with effectMask, S l.3252): a channel's with split targets holds them on
  // each holder (S7a2 Task 1, applyAura's mask); some of them only is not built for any other spell.
  const partial = auraEffects.some((e) => inMask(t.mask, e)) && !auraEffects.every((e) => inMask(t.mask, e));
  const splitChannel = partial && startsChannel(spell) && targetKind(spell) === "split";
  // The effects the target is immune to left its mask (AddUnitTarget S l.2413–2416), and the aura is made of the rest (S l.3252): Infected
  // Wounds 58181 on a creature immune to snares holds its attack speed effect only (17 Dec 2026, a cat at Saurfang's Blood Beasts).
  const immunePart = partial && !splitChannel && auraEffects.every((e) => inMask(t.mask, e) || isImmuneToEffect(world, target, spell, e));
  if (partial && !splitChannel && !immunePart)
    throw new Error(`spell ${spell.id}: an aura with some of its effects only (the target's effect mask ${t.mask}) is not built`);
  // Diminishing returns (DoSpellHitOnUnit S l.3200–3221, l.3265–3297; spells/diminishing.ts): a player's (or pet's, or a trap's hunter's)
  // control takes its group's level and raises it where the group counts (every unit for the stuns and the cyclone, a player or a pet for
  // the rest); at the immune level no aura, and a spell of auras only is SPELL_MISS_IMMUNE (S l.3286–3297).
  let diminish: { mod: number; limit: number } | undefined;
  let drGroup: string | undefined;
  if (auraEffects.some((e) => inMask(t.mask, e))) {
    const dr = drHitOf(world, auraCaster, auraHolder(caster, target, spell), spell, isPositiveSpell(spell), triggeredByAura(spell, ctx));
    if (dr) {
      diminish = diminishHit(auraHolder(caster, target, spell), dr, at);
      drGroup = dr.dr.group;
      if (diminish.mod === 0) {
        const holder = auraHolder(caster, target, spell);
        const old = holder.auras.find((a) => a.spell === spell.id && a.source === auraCaster.id);
        if (old) removeAuraEntry(world, holder, old, "default", at); // m_spellAura->Remove() of the refreshed aura (S l.3288)
        // With another effect than APPLY_AURA in its mask the hit goes on without its aura (S l.3291–3297; the pet ghoul's Gnaw 47481, whose damage
        // lands, 19 Dec 2026); the taunt group is immune whatever its effects (l.3289–3290).
        if (drGroup === "taunt" || !spell.effects.some((e) => e.effect && e.effect !== EFFECT.APPLY_AURA && inMask(t.mask, e))) {
          emit(world, { e: "miss", source: caster.id, unit: target.id, spell: spell.id, outcome: "immune" });
          procHit(world, caster, target, spell, ctx, { damage: 0, crit: false, miss: true, result: "immune" }, at);
          return;
        }
      }
    }
  }
  // A hostile negative spell not triggered by an aura takes the target's MOD_STEALTH auras (S l.3223–3224; stealth.ts, 17 Dec 2026), unless
  // SPELL_ATTR0_CU_DONT_BREAK_STEALTH (spell_custom_attr 0x40: Hunter's Mark 53338 among the runners' spells, read 17 Dec 2026). A triggered
  // cast's trigger is not told apart (an aura's or a spell's) [I]: any triggered cast keeps the stealth.
  // A module creature's cast (a boss's spell landing through the runner) is hostile to the raid's units alone: every module creature has its
  // boss's faction template, friendly to its own (friendly.ts isEnemyOf's header), and isEnemyOf builds the players' and pets' reactions only.
  const hostile = caster.kind === "player" || caster.kind === "pet" ? isEnemyOf(world, caster, target) : target.kind === "player" || target.kind === "pet";
  if (target !== caster && ctx.triggeredBy === undefined && hostile && !isPositiveSpell(spell) && !DONT_BREAK_STEALTH.has(spell.id))
    removeStealth(world, target, at);
  if (auraEffects.some((e) => inMask(t.mask, e)) && diminish?.mod !== 0) {
    // A split channel's aura is the hit unit's own (auraOnCaster): the friend's effects on the friend, the caster's on the caster.
    const holder = auraHolder(caster, target, spell);
    // An area aura the raid's provider table gives for its owner (raidBuffs.ts: Moonkin Aura 24907, Moonkin Form's trigger) is the table's:
    // its next map, 500 ms at most, brings it. The sheet lacks it from the owner's death until that map; a druid raised by Rebirth takes his
    // form at once.
    const sheetSelf = holder === auraCaster && spell.cast.duration === -1 && ((holder.sheet?.auras ?? []).includes(spell.id)
      || (world.run?.buffs?.provisions.some((p) => p.kind === "area" && p.owner === holder.id && p.spell === spell.id) ?? false));
    // A spec form a charm took (specs.ts FORM_RECASTS; Unit::SetCharmedBy U l.14487–14488): its cast puts it back on the caster's sheet,
    // which holds the form (Fable's decision 4, 25 Nov 2026; charmed runners Task 4). Cast at anyone else, or with the form not taken, is
    // not built.
    // A stance cast in the fight (specs.ts STANCE_SPELLS: a druid's form, a Death Knight's presence) becomes the caster's sheet's
    // (stance.ts setStance, HandleAuraModShapeshift SAE l.2009–2270), the form a charm took included.
    if (STANCE_SPELLS.has(spell.id) && !sheetSelf) {
      if (holder !== auraCaster) throw new Error(`spell ${spell.id}: a stance cast at another unit (${holder.name}) is not built`);
      if (!castHooks.setStance) throw new Error(`spell ${spell.id}: stance.ts is not loaded (castHooks.setStance)`);
      castHooks.setStance(world, holder, spell.id, at);
    } else if (FORM_RECASTS.has(spell.id) && !sheetSelf) {
      if (holder !== auraCaster) throw new Error(`spell ${spell.id}: a spec form cast at another unit (${holder.name}) is not built`);
      const restore = castHooks.restoreForm;
      if (!restore) throw new Error(`spell ${spell.id}: charmAi.ts is not loaded (castHooks.restoreForm)`);
      restore(world, holder, spell.id, at);
    } else if (!sheetSelf) {
      const created = !holder.auras.some((a) => a.spell === spell.id && a.source === auraCaster.id);
      const held = applyAura(world, auraCaster, holder, spell, at, rng, { ctx, ...(amounts ? { amounts } : {}), ...(splitChannel || immunePart ? { mask: t.mask! } : {}), ...(diminish ? { diminish } : {}) });
      if (created && drGroup !== undefined) registerDiminished(holder, held, drGroup);
      // A channel's aura keeps the cast's destination (AuraEffect's m_channelData at its creation, SAE l.402): a self channel's is the
      // caster's position (InitExplicitTargets S l.810–822), a destination channel's its destination (Volley, S8a2 Task 13); and its channel object (SAE l.398–401: UNIT_FIELD_CHANNEL_OBJECT, which
      // SendChannelStart sets to the cast's object target, S l.5389, l.5405–5406), for TARGET_UNIT_CHANNEL_TARGET (S7a2 Task 1).
      if (created && isChanneled(spell)) {
        // A channel at another unit has no destination (InitExplicitTargets' RemoveDst, S l.823): its trigger goes to the channel object below (Mind Sear, 25 Dec 2026).
        if (ctx.dest) held.channelDest = { ...ctx.dest };
        else if (!explicit || explicit === caster) held.channelDest = { x: caster.pos.x, y: caster.pos.y, ...(caster.z !== undefined ? { z: caster.z } : {}) };
        if (explicit) held.channelTarget = explicit.id;
      }
    }
  }
  // A heal effect's OnEffectHitTarget (SpellScript.healHitTarget) in its place among the effects' HIT_TARGET handlers (S l.3121–3135):
  // GetHitHeal and SetHitHeal on m_healing (Nourish's glyph, D l.2039–2063), before OnHit and the crit (S l.2820, l.2827–2833).
  checkScript(spell);
  // The hooks that replace a value (SetHitHeal, SetHitDamage, the crit): one script's each (scriptCalls.ts oneScript).
  const healHitOf = (i: number) => oneScript(spell, "OnEffectHitTarget (a heal)", (s) => s.healHitTarget?.[i]);
  let launchedHeal = t.heal;
  // The health leech's damage at HIT_TARGET (healthLeechDamage), added to m_damage (SE l.1725), which starts as the launch's (S l.2688).
  let leeched = 0;
  for (const e of effects) {
    if (early.includes(e)) continue;
    if (e.effect === EFFECT.HEALTH_LEECH) { leeched += healthLeechDamage(world, caster, target, spell, e, rng, ctx, amounts); continue; }
    // HEAL_MAX_HEALTH (S6a Task 10: Lay on Hands): its OnEffectHitTarget first (CallScriptEffectHandlers before the default handler,
    // S l.5865–5871: SetHitHeal sets m_healing), then EffectHealMaxHealth (SE l.3909–3936): for a living target, m_healing + the caster's
    // maximum health when the effect's value is 0, else the target's missing health. IsImmunedToAuraPeriodicTick (l.3921–3925) is not
    // reached: no kit spell's target is immune to a holy heal.
    if (e.effect === EFFECT.HEAL_MAX_HEALTH) {
      const hook = healHitOf(e.i);
      if (hook) launchedHeal = Math.trunc(inScript(hook.name, () => hook.hook(world, caster, target, spell, launchedHeal, at)));
      if (target.alive) launchedHeal += effectValue(caster, spell, e, rng, ctx, amounts?.[e.i]) === 0 ? caster.maxHp : target.maxHp - target.hp;
      continue;
    }
    effectHit(world, caster, target, spell, e, at, rng, ctx, explicit, amounts);
    const healHook = isHealEffect(e) ? healHitOf(e.i) : undefined;
    if (healHook) launchedHeal = Math.trunc(inScript(healHook.name, () => healHook.hook(world, caster, target, spell, launchedHeal, at)));
  }
  // OnHit (CallScriptOnHitHandlers S l.2820): SetHitDamage before the damage path.
  const onHit = oneScript(spell, "OnHit", (s) => s.onHit);
  // OnHit's crit (S l.2820; SpellScript.onHitCrit): the target's TargetInfo crit, which the heal and the damage read after it (S l.2829); the
  // launch's own crit roll (launchDamage, S l.8760) stays drawn before it [S12a2 Q1, Fable 6 Dec 2026].
  const critHook = oneScript(spell, "OnHit (the crit)", (s) => s.onHitCrit);
  const crit = critHook ? inScript(critHook.name, () => critHook.hook(world, caster, target, spell, t.crit, at)) : t.crit;
  // AfterHit (S l.3087), after the heal or the damage.
  const afterHitHook = (damage = 0): void => {
    doTriggersOnSpellHit(world, caster, target, spell, at, rng, ctx, t.mask);
    // Every script's AfterHit (CallScriptAfterHitHandlers, S l.3087).
    eachScript(world, spell, "AfterHit", (s) => s.afterHit, (hook) => hook(world, caster, target, spell, ctx, at, damage, explicit));
  };
  // The heal (m_healing > 0, S l.2827–2878), by the hit's caster, the original one (S l.2679): the crit bonus
  // (SpellCriticalHealingBonus without a victim), HealBySpell, the threat (gain × 0.5, a paladin's halved, through
  // ForwardThreatForAssistingMe with the modifiers, TM l.772–798), then the HIT procs with the heal.
  if (launchedHeal > 0) {
    if (onHit) throw new Error(`spell ${spell.id}: OnHit of a heal (SetHitHeal) is not built`);
    const healer = auraCaster;
    const heal = crit ? critHeal(healer, spell, launchedHeal, ctx) : launchedHeal;
    // HealInfo's heal before the taken modifiers (S l.2836–2846): damageBeforeTakenMods's, with the crit bonus, else the heal.
    const beforeTaken = t.beforeTaken ? (crit ? critHeal(healer, spell, t.beforeTaken, ctx) : t.beforeTaken) : heal;
    const gain = healBySpell(world, healer, target, spell, heal, crit, { at, ...(t.rolled !== undefined ? { rolled: t.rolled } : {}) });
    forwardAssistThreat(world, healer, target, f(f(gain * 0.5) * (healer.cls === "paladin" ? 0.5 : 1)), spell, { modifiers: true });
    procHit(world, healer, target, spell, ctx, { damage: 0, heal, gain, crit, miss: false, result: "hit", beforeTaken }, at);
    afterHitHook();
    return;
  }
  const launched = onHit ? Math.max(0, Math.trunc(inScript(onHit.name, () => onHit.hook(world, caster, target, spell, t.damage + leeched, at)))) : t.damage + leeched;
  // DoAllEffectOnTarget's damage immunity (S l.2889–2894, by the original caster, l.2679): m_damage 0, no damage log and no procs of
  // this branch; AfterHit still runs (l.3087). A player's school immunity (immunity.ts); a creature's template holds none.
  // SetLastDamagedTargetGuid for damage above 0 (S l.2881–2883), before the immunity (extraAttacks.ts).
  if (launched > 0) noteDamaged(caster, target, at);
  if (launched > 0 && isImmuneToDamage(world, target, spell, auraCaster)) { afterHitHook(); return; }
  let dealt = 0, blocked = 0, absorbed = 0, unmitigated = 0;
  if (launched > 0) {
    // CalculateSpellDamageTaken (U l.1511–1660): the taken steps, then CalcAbsorbResist with SPELL_DIRECT_DAMAGE for damage
    // above 0 (l.1646–1658): the partial resist (a non-physical school's, U l.2359), then the absorbs (absorb.ts).
    let damage: number, clean: number;
    if (spell.cast.dmgClass === DMG_CLASS.MELEE || spell.cast.dmgClass === DMG_CLASS.RANGED) {
      // The melee and ranged part (melee.ts, U l.1511–1641: CalculateSpellDamageTaken's case for both classes, l.1544–1545).
      const r = meleeSpellDamageTaken(world, caster, target, spell, launched, crit, rng, ctx);
      blocked = r.blocked;
      damage = r.damage;
      clean = r.clean;
    } else {
      // The armour of a physical school for every class (IsDamageReducedByArmor U l.2210–2231, CalculateSpellDamageTaken l.1531–1537;
      // not with SPELL_ATTR4_IGNORE_DAMAGE_TAKEN_MODIFIERS), before the crit bonus; its part the cleanDamage. 17 Dec 2026: Blade Flurry's
      // physical second hit 22482 of class none.
      let base = launched;
      clean = 0;
      if ((spell.school & 1) !== 0 && !hasAttr(spell, ATTR.IGNORE_DAMAGE_TAKEN_MODIFIERS)) { base = armorReduced(world, caster, target, launched, spell, ctx); clean = launched - base; }
      damage = crit ? critDamage(caster, target, spell, base, ctx) : base;
      // The magic and none classes' resilience (U l.1628–1634: CanApplyResilience, a player's or a player's pet's hit at a player or
      // his pet; melee.ts resilienceReduced; charmed runners Task 7), its part the cleanDamage (l.1637).
      const before = damage;
      damage = resilienceReduced(world, caster, target, damage, crit);
      clean += before - damage;
    }
    // CalcAbsorbResist's partial resist (U l.2356–2358): never for a physical school. The melee and ranged classes' physical spells skip it
    // (the ranged class too since S8a1 Task 3: a hunter's shot); a physical spell of another class is left as it was (golden: not met).
    const physicalWeapon = (spell.cast.dmgClass === DMG_CLASS.MELEE || spell.cast.dmgClass === DMG_CLASS.RANGED) && (spell.school & 1) !== 0;
    const resisted = damage > 0 && !physicalWeapon ? rollSpellResist(rng, damage, caster, target, spell.school, spell) : 0;
    const ab = absorbDamage(world, caster, target, damage - resisted, spell.school, spell, "direct", at);
    dealt = ab.damage;
    absorbed = ab.absorbed;
    // DamageInfo::GetUnmitigatedDamage (U l.290–293): the damage, the cleanDamage, the absorb and the resist.
    unmitigated = dealt + clean + absorbed + resisted;
    // The leech heal after CalculateSpellDamageTaken and DealDamageMods, before the damage log and DealSpellDamage (S l.2923–2956).
    const leech = spell.effects.find((e) => e.effect === EFFECT.HEALTH_LEECH);
    if (leech) leechHeal(world, caster, auraCaster, target, spell, leech, dealt, ctx, at);
    strike(world, caster, target, spell, dealt, { ...(crit || ctx.forcedCrit ? { crit: true as const } : {}), ...(resisted ? { resisted } : {}), ...(blocked ? { blocked } : {}), ...(absorbed ? { absorbed } : {}) }, ctx);
  }
  procHit(world, caster, target, spell, ctx, { damage: dealt, crit: crit || ctx.forcedCrit === true, miss: false, launched, result: "hit", unmitigated, ...(blocked ? { blocked } : {}), ...(absorbed ? { absorbed } : {}), ...(t.mask !== undefined ? { mask: t.mask } : {}) }, at);
  // Player::CastItemCombatSpell after the HIT procs (S l.2969–2971 with damage, l.2990–2994 without; S12a2 Task 5). The miss and heal paths
  // call nothing: a miss's hit mask is not NORMAL or CRITICAL, a heal is not this branch.
  itemProcsOfSpell(world, caster, target, spell, { struck: launched > 0, crit, blocked, absorbed }, at);
  afterHitHook(dealt);
}

/**
 * Spell::EffectHealthLeech at HIT_TARGET (SE l.1706–1737): nothing for a dead target or a value below 0 (l.1712–1713); else the casting
 * unit's SpellDamageBonusDone, then the target's SpellDamageBonusTaken, both SPELL_DIRECT_DAMAGE (l.1715–1719), which the effect adds to
 * m_damage (l.1725). DoAllEffectOnTarget deals the sum after DoSpellHitOnUnit (S l.2881 on: the crit of the launch's roll, S l.8754–8761,
 * the resist, the absorbs) with the leech heal (leechHeal). The heal the handler once made itself is commented out there (l.1722–1736).
 * Its OnEffectHitTarget hook is not built.
 */
function healthLeechDamage(world: World, caster: Unit, target: Unit, spell: SpellInfo, e: EffectData, rng: Rng, ctx: CastContext, amounts?: Record<number, number>): number {
  if (dummyHook(spell, e.i)) throw new Error(`spell ${spell.id} effect ${e.i}: an OnEffectHitTarget hook on a HEALTH_LEECH effect is not built`);
  if (!target.alive) return 0;
  // HandleEffects' CalculateSpellDamage at HIT_TARGET (S l.5863): the effect's value, drawn here.
  const value = effectValue(caster, spell, e, rng, ctx, amounts?.[e.i]);
  if (value < 0) return 0;
  return damageTaken(caster, target, spell, damageDone(world, caster, target, spell, e.i, value, "direct", 1, ctx), "direct", world.profile);
}

/**
 * DoAllEffectOnTarget's health leech heal (S l.2925–2946) of a spell with a HEALTH_LEECH effect, from the hit's damage after
 * CalculateSpellDamageTaken and DealDamageMods (`damage`, the target alive): the first such effect's CalcValueMultiplier by the original caster
 * (EffectValueMultiplier with SPELLMOD_VALUE_MULTIPLIER, SI l.533–539); uint32(−GetHealthGain(−damage) × it) (U l.10815–10838: the damage, at
 * most the target's health; 0 for none: no overkill); then, for a living casting unit, SpellHealingBonusDone (whose done part is 0 for a leech
 * spell, heal.ts, U l.9458–9470) and SpellHealingBonusTaken as HEAL on itself, and HealBySpell, not a crit (HealInfo, U l.8169–8183). No
 * threat and no proc of this heal (none there).
 */
function leechHeal(world: World, caster: Unit, original: Unit, target: Unit, spell: SpellInfo, e: EffectData, damage: number, ctx: CastContext, at: number): void {
  if (e.valueMultiplier === undefined) throw new Error(`spell ${spell.id} effect ${e.i}: its EffectValueMultiplier is not exported (tools/character-data.ts)`);
  const multiplier = applyModF(original, spell, OP.VALUE_MULTIPLIER, f(e.valueMultiplier), ctx);
  const gain = damage <= 0 ? 0 : Math.min(damage, target.hp);
  if (!caster.alive) return;
  let heal = healingDone(caster, caster, spell, e.i, Math.trunc(f(gain * multiplier)), undefined, { kind: "direct" });
  heal = healingTaken(caster, caster, spell, heal, { kind: "direct" });
  healBySpell(world, caster, caster, spell, heal, false, { at });
}

/**
 * Spell::PrepareTriggersExecutedOnHit (S l.9167–9202), m_preCastSpell:
 * - first, for a spell of a family (S l.9172–9180; S7a1 Task 3): a negative ExcludeCasterAuraSpell, then a negative ExcludeTargetAuraSpell,
 *   which wins (Power Word: Shield 48066's Weakened Soul 6788). A positive one makes none (Divine Protection 498's 61988). An exclude id
 *   without a record (GetSpellInfo null) makes none on the server; here a missing record is an error (tools/character-data.ts exports the
 *   cast spells' exclude auras), and an unchecked positivity too (procs.ts isPositiveSpell);
 * - then the paladin case (S l.9183–9202), which overrides it: a SPELLFAMILY_PALADIN spell with family flags[1] 0x40000000 (Hand of
 *   Reckoning 62124, S6a Task 8) sets it from the caster's PROC_TRIGGER_SPELL effects in order: 26017 (Vindication 26016) ends the search,
 *   67 is kept and the search goes on;
 * - the druid case (S l.9204–9211): Faerie Fire (Feral) 16857 in bear or dire bear form (5, 8) its damage 60089.
 */
const FAERIE_FIRE_DAMAGE = 60089;
function preCastSpell(caster: Unit, spell: SpellInfo): number | null {
  let precast: number | null = null;
  if (spell.family) {
    for (const ex of [spell.cast.excludeCasterAuraSpell, spell.cast.excludeTargetAuraSpell]) {
      if (!ex) continue;
      if (!recordOf(ex)) throw new Error(`spell ${spell.id}: its exclude aura ${ex} has no record (tools/character-data.ts)`);
      if (!isPositiveSpell(spellInfo(ex))) precast = ex;
    }
  }
  if (spell.id === 16857 && (caster.sheet?.form === 5 || caster.sheet?.form === 8)) return FAERIE_FIRE_DAMAGE;
  if (spell.family !== 10 || !(spell.familyFlags[1]! & 0x40000000)) return precast;
  let found: number | null = precast;
  for (const e of auraEffectsOf(caster)) {
    if (e.aura !== AURA.PROC_TRIGGER_SPELL) continue;
    const trigger = recordOf(e.spell)?.effects.find((x) => x.i === 0)?.trigger;
    if (trigger === 26017) return 26017;
    if (trigger === 67) found = 67;
  }
  return found;
}
/**
 * Spell::PrepareTriggersExecutedOnHit's SPELL_AURA_ADD_TARGET_TRIGGER part (S l.9214–9238), at Spell::_cast after the target selection and
 * before the launch (S l.4047; launchNow, castTriggeredNow): every ADD_TARGET_TRIGGER 109 effect the casting unit holds
 * (GetAuraEffectsByType: its sheet's talents and its held auras) that affects the spell (AuraEffect::IsAffectedOnSpell SAE l.1093–1103:
 * SpellInfo::IsAffected by the aura's family and the effect's SpellClassMask, mods.ts isAffected) and whose trigger has a record
 * (GetSpellInfo; tools/character-data.ts exports every 109 trigger of an exported spell, so a missing one is an error here). Its chance is
 * CalculateSpellDamage(nullptr, aura spell, effect, &GetBaseAmount()) (Object.cpp l.3378–3381: SpellEffectInfo::CalcValue with the aura's
 * base amount, the effect's BasePoints, SAE l.386: the per-level part, DieSides, the caster's combo points × PointsPerComboPoint, the
 * caster's effect spell mods; damage.ts calcValue, the mods taken registering in this cast as Spell::m_spellModTakingSpell is set, S
 * l.4044–4045) times the aura's stacks (GetBase()->GetStackAmount(), S l.9236). The list is saved with the cast (CastContext.hitTriggers),
 * so a missile's landing reads the auras as they were at its cast.
 */
function prepareHitTriggers(world: World, caster: Unit, spell: SpellInfo, ctx: CastContext): void {
  const list: NonNullable<CastContext["hitTriggers"]> = [];
  for (const x of auraEffectsOfType(caster, AURA.ADD_TARGET_TRIGGER)) {
    if (!isAffected(spell, x.family, x.classMask)) continue;
    const record = recordOf(x.spell);
    const e = record?.effects.find((y) => y.i === x.i);
    if (!record || !e) throw new Error(`aura ${x.spell} effect ${x.i}: an ADD_TARGET_TRIGGER effect without its record (tools/character-data.ts)`);
    if (!e.trigger || !recordOf(e.trigger)) throw new Error(`aura ${x.spell} effect ${x.i}: its ADD_TARGET_TRIGGER trigger ${e.trigger} has no record (tools/character-data.ts follows 109's triggers)`);
    // The aura's stacks: a sheet's passive aura (a talent) holds one; a held aura its entry's.
    let stacks = 1;
    if (!x.key.startsWith("p:")) {
      const held = caster.auras.find((a) => auraKey(caster.id, a) === x.key);
      if (!held) throw new Error(`aura ${x.spell}: an ADD_TARGET_TRIGGER effect neither passive nor held by ${caster.name} (key ${x.key}) is not built`);
      stacks = held.stacks ?? 1;
    }
    list.push({ aura: x.spell, i: x.i, trigger: e.trigger, chance: calcValue(caster, { ...record, id: x.spell }, x.i, unitRng(world, caster), ctx) * stacks });
  }
  if (list.length) ctx.hitTriggers = list;
  else delete ctx.hitTriggers;
}

/**
 * Spell::CanExecuteTriggersOnHit (S l.9150–9164) for the hit's effect mask: a triggering aura of SpellIconID 559 (Relentless Strikes) only
 * with effect 0 in the mask (l.9153–9154); else true for any mask with an effect. SPELL_ATTR4_CLASS_TRIGGER_ONLY_ON_TARGET (l.9156–9162)
 * changes nothing: the loop's false falls through to `return effMask`, true for a mask with an effect.
 */
function canExecuteTriggersOnHit(spell: SpellInfo, mask: number | undefined, aura: number | undefined): boolean {
  const effMask = mask ?? spell.effects.reduce((m, e) => m | (1 << e.i), 0);
  if (aura !== undefined && recordOf(aura)?.icon === 559) return (effMask & 1) !== 0;
  return effMask !== 0;
}

/** An aura's duration as Aura::GetDuration gives it: the ms left, −1 for an endless one. */
const durationLeft = (a: Aura, at: number): number => (a.until === Infinity ? -1 : a.until - at);

/**
 * DoTriggersOnSpellHit (S l.3358–3425), after the damage or heal and the procs (S l.3077), before AfterHit:
 * - the precast part (S l.3363–3376): Unit::AddAura (U l.14824–14861) of the precast spell at the hit unit: alive, not immune to the spell
 *   (immunity.ts), the aura created or refreshed with no hit roll. 61987's case is not the kit's; Faerie Fire (Feral)'s 60089 is cast
 *   at the unit, triggered (l.3370);
 * - the ADD_TARGET_TRIGGER part (S l.3378–3409; prepareHitTriggers): each saved trigger in order, when CanExecuteTriggersOnHit and
 *   roll_chance_i(chance) (`chance > irand(0, 99)`, Random.h; one draw from the casting unit's own stream, as every roll here, even at 100),
 *   is cast at the hit unit, triggered (m_caster->CastSpell(unit, id, true): no triggering aura, no original caster); a trigger of duration
 *   −1 then takes, on its aura at the unit by the caster, the duration max(its own, the cast spell's own aura's at the unit by the caster,
 *   read once per hit: −1 when there is none) (l.3392–3405);
 * - the hit links last (S l.3411–3424, data.ts hitLinksOf).
 */
function doTriggersOnSpellHit(world: World, caster: Unit, target: Unit, spell: SpellInfo, at: number, rng: Rng, ctx: CastContext, mask: number | undefined): void {
  const precast = preCastSpell(caster, spell);
  if (precast === FAERIE_FIRE_DAMAGE) castTriggeredNow(world, caster, target, precast, at, {});
  else if (precast !== null) {
    const info = spellInfo(precast);
    if (target.alive && !isImmuneToSpell(world, target, info, caster)) {
      if (info.effects.some((e) => isImmuneToEffect(world, target, info, e))) throw new Error(`spell ${precast}: AddAura at a unit immune to some of its effects (U l.14847–14853) is not built`);
      applyAura(world, caster, target, info, at, rng);
    }
  }
  let ownDuration = 0;
  for (const h of ctx.hitTriggers ?? []) {
    if (!canExecuteTriggersOnHit(spell, mask, h.aura) || !(h.chance > range(rng, 0, 99))) continue;
    castTriggeredNow(world, caster, target, h.trigger, at, {});
    if (spellInfo(h.trigger).cast.duration !== -1) continue;
    const triggered = target.auras.find((a) => a.spell === h.trigger && a.source === caster.id);
    if (!triggered) continue;
    if (!ownDuration) {
      const own = target.auras.find((a) => a.spell === spell.id && a.source === caster.id);
      ownDuration = own ? durationLeft(own, at) : -1;
    }
    const d = Math.max(durationLeft(triggered, at), ownDuration);
    triggered.until = d === -1 ? Infinity : at + d;
    touchAuras(target);
  }
  // The hit links last (S l.3411–3424, data.ts hitLinksOf): Repentance 20066 takes Righteous Vengeance 61840 off the hit unit.
  for (const id of hitLinksOf(spell.id)) {
    if (id < 0) { for (const a of target.auras.filter((x) => x.spell === -id)) removeAuraEntry(world, target, a, "default", at); continue; }
    castTriggeredNow(world, target, target, id, at, { originalCaster: caster.id });
  }
}

/** Where a spell's aura goes: its aura effects' one target type (the caster for 1, else the target). */
function auraHolder(caster: Unit, target: Unit, spell: SpellInfo): Unit {
  return auraOnCaster(spell) ? caster : target;
}
/**
 * Whether the spell's aura goes on its caster (its aura effects' one target type is 1); the caster and another target in one spell are an
 * error. Aura effects of different target types none of which is the caster go on the hit target (Wild Growth's 63/31 and 87/31: one
 * aura on each unit both effects take, S l.3252 with the target's effect mask).
 */
export function auraOnCaster(spell: SpellInfo): boolean {
  // A channel with split targets (S7a2 Task 1: Penance's 52988 and 53003): each hit unit holds its own effects (hitTarget), not the caster alone.
  if (startsChannel(spell) && targetKind(spell) === "split") return false;
  // The caster and its master (Culling the Herd's 70893, S8a2 Task 7) or its pet (Exploit Weakness 70728, Task 16): each hit unit holds its own
  // aura (S l.3252 per target).
  if (targetKind(spell) === "casterAndMaster" || targetKind(spell) === "casterAndPet") return false;
  const kinds = new Set(spell.effects.filter((e) => AURA_EFFECTS.has(e.effect)).map((e) => unitTargetOf(spell, e)));
  if (kinds.size === 0 || (kinds.has(1) && kinds.size > 1)) throw new Error(`spell ${spell.id}: aura effects on different targets are not built`);
  return kinds.has(1);
}

/**
 * ThreatManager::ForwardThreatForAssistingMe (TM l.772–798): the amount split evenly over the creatures the assisted unit
 * threatens (its _threatenedByMe: the living non-players with it on their threat list). Without `modifiers` (EnergizeBySpell
 * U l.8203, OBS_MOD_POWER SAE l.6840–6841: ignoreModifiers) each share is added as it is; with them (a heal's, S l.2865)
 * through CalculateModifiedThreat (damage.ts threatOf, TM l.716–768). A crowd-controlled creature (UNIT_STATE_CONTROLLED,
 * mods.ts isControlled) takes no share: the amount is split over the others, and each controlled one gets
 * AddThreat(assistant, 0, spell, ignoreModifiers) (l.779–797), which puts the assistant on its list.
 */
export function forwardAssistThreat(world: World, assistant: Unit, assisted: Unit, amount: number, spell: SpellInfo, opts: { modifiers?: boolean } = {}): void {
  if (hasAttr(spell, ATTR.NO_THREAT)) return;
  const threatened = inWorld(world).filter((u) => u.alive && u.kind !== "player" && u.threat[assisted.id] !== undefined);
  if (!threatened.length) return;
  // CC'd targets cannot gain assist threat (l.789): the others split it evenly.
  const free = threatened.filter((u) => !isControlled(u));
  const each = free.length ? f(amount / free.length) : 0;
  for (const u of free) {
    if (opts.modifiers) addThreat(u, assistant, threatOf(assistant, spell, each), { world });
    else addThreat(u, assistant, each, { ignoreModifiers: true, world });
  }
  for (const u of threatened) if (!free.includes(u)) addThreat(u, assistant, 0, { ignoreModifiers: true, world });
}

/** Every ScriptName of the spell built (a SpellScript or an AuraScript of it); one with no script built is an error, never skipped. */
export function checkScript(spell: SpellInfo): void {
  spellScriptsOf(spell);
}

/** Whether a SpellScript of the spell has an OnEffectHitTarget hook on effect `i`. */
function dummyHook(spell: SpellInfo, i: number): boolean {
  return anyScript(spell, (s) => s.effectHitTarget?.[i]);
}

/** Righteous Defense and the taunt its DUMMY casts at each attacker (SE l.740–762). */
const RIGHTEOUS_DEFENSE = 31789, RIGHTEOUS_DEFENSE_TAUNT = 31790;
/** Hunger for Blood and its buff (SE l.769–776); Overkill's buff, its counter aura and the 20 s it sets (SE l.4194–4206). */
const HUNGER_FOR_BLOOD = 51662, HUNGER_FOR_BLOOD_BUFF = EFFECT_DUMMY_CASTS[HUNGER_FOR_BLOOD]![0]!;
const OVERKILL_BUFF = 58427, OVERKILL_COUNTER = 58428, OVERKILL_DURATION = 20000;
/** Master of Subtlety's buff and the trigger that ends it in 6 s (SE l.4180–4192). */
const MOS_BUFF = 31665, MOS_END = 31666;

/** An effect's hit handler (Spell::HandleEffects, HIT_TARGET): its SpellScript's OnEffectHitTarget first. */
function effectHit(world: World, caster: Unit, target: Unit, spell: SpellInfo, e: EffectData, at: number, rng: Rng, ctx: CastContext, explicit: Unit | null, amounts?: Record<number, number>): void {
  // School damage is the launch's, an aura DoSpellHitOnUnit's, a trigger the launch's (EffectTriggerSpell returns at HIT_TARGET, SpellEffects.cpp l.810–812),
  // weapon damage the launch's (EffectWeaponDmg returns outside LAUNCH_TARGET, SE l.3551–3552).
  // A heal is the launch's too (EffectHeal and EffectHealPct return outside LAUNCH_TARGET, SE l.1550, l.1671).
  // A persistent area aura is HANDLE_HIT's, once per cast (EffectPersistentAA returns outside it, SE l.1943–1944; landAll).
  // An interrupt is the launch's (EffectInterruptCast returns outside LAUNCH_TARGET, SE l.3940–3941), a rune activation too
  // (EffectActivateRune returns outside LAUNCH, SE l.6094–6095).
  // A TRIGGER_SPELL's OnEffectHitTarget hook still runs at the hit (Righteous Defense's, PAL l.1158–1163), and a SCHOOL_DAMAGE's: HandleEffects
  // at HIT_TARGET calls the script's handlers (S l.5863–5869), then EffectSchoolDMG returns outside LAUNCH_TARGET (SE l.330–334); Shadowflame's
  // DoT (spell_warl_shadowflame, WARL l.146–160), before the hit's damage is dealt (DoAllEffectOnTarget S l.2880 on, after DoSpellHitOnUnit).
  if ((e.effect === EFFECT.SCHOOL_DAMAGE && !dummyHook(spell, e.i)) || AURA_EFFECTS.has(e.effect) || (isTriggerEffect(e) && !dummyHook(spell, e.i)) || WEAPON_EFFECTS.has(e.effect) || isHealEffect(e)
    || e.effect === EFFECT.PERSISTENT_AREA_AURA || e.effect === EFFECT.INTERRUPT_CAST || e.effect === EFFECT.ACTIVATE_RUNE || e.effect === LEAP_BACK || e.effect === CHARGE_EFFECT || isCasterObject(e)
    // A jump is the launch's (EffectJumpDest returns outside HANDLE_LAUNCH, SE l.1151–1152).
    || e.effect === JUMP_DEST
    // A health leech's damage is hitTarget's (healthLeechDamage), which adds it to the hit's damage.
    || e.effect === EFFECT.HEALTH_LEECH) return;
  const unit = e.target === 1 ? caster : target;
  const value = effectValue(caster, spell, e, rng, ctx, amounts?.[e.i]);
  // Every script's handler of the effect; any one's PreventHitDefaultEffect prevents the default (CallScriptEffectHandlers S l.5865–5869).
  const hooked = eachScript(world, spell, "OnEffectHitTarget", (s) => s.effectHitTarget?.[e.i], (hook) => hook(world, caster, unit, spell, value, at, explicit));
  if (hooked.includes("prevent") || e.effect === EFFECT.SCHOOL_DAMAGE) return;
  const onHit = hooked.length > 0;
  switch (e.effect) {
    case SANCTUARY:
      // Spell::EffectSanctuary at HIT_TARGET (SE l.4220–4278): stealth.ts sanctuary.
      sanctuary(world, unit, at);
      return;
    case EFFECT.ADD_EXTRA_ATTACKS:
      // Spell::EffectAddExtraAttacks at HIT_TARGET (SE l.4900–4915): a living unit owes `value` extra attacks (extraAttacks.ts).
      if (unit.alive) addExtraAttacks(world, unit, value, at);
      return;
    case EFFECT.ADD_COMBO_POINTS:
      // Spell::EffectAddComboPoints at HIT_TARGET (SE l.4280–4293): a positive amount is the cast's gain on this unit (combo.ts).
      if (value > 0) addComboPointGain(ctx, unit, value);
      return;
    case CREATE_ITEM:
      // Spell::EffectCreateItem at HIT_TARGET (SE l.1869–1876), DoCreateItem (SE l.1739–1790): a player target stores `value` of the item
      // (items.ts addItem; CheckItems made sure it fits). Another unit gets nothing (l.1745–1749).
      if (unit.kind === "player") addItem(unit, e.item!, value);
      return;
    case EFFECT.ENERGIZE: {
      // Spell::EffectEnergize (SE l.1975–2046): its power by misc, mana and runic power built; a dead unit gains nothing
      // (l.1986), a player without that active power (Player::HasActivePowerType P l.2780–2786: its power type; a mana unit
      // for runic power, a Death Knight for mana) nothing, nor a unit whose maximum of it is 0 (l.2003–2004); of its special
      // cases by id (l.2010–2037) Revitalize's 48542 is built (S3a2 Task 17): int32(CalculatePct(the target's GetMaxPower, the
      // amount)) (l.2029–2030), the other ids an error; a negative amount nothing (l.2042–2043). EnergizeBySpell
      // (U l.8196–8206): ModifyPower up to the maximum, the threat, half the amount, forwarded without modifiers.
      // Immunity to periodic ticks (l.1989–1993) is not built (no unit here has one). The unit's maximum is the power of
      // its type: a unit that is not a runner caster (a creature, a player without the runner) is an error.
      // Focus at a pet (S8a2 Task 10: Go for the Throat's 34952 at TARGET_UNIT_PET): no player check (l.2000–2002 is a player's), its maximum
      // (l.2003–2004), then EnergizeBySpell: ModifyPower (SetPower's SMSG_POWER_UPDATE when the value changes, a `powerUpdate`), the log, the
      // threat. Focus of another unit is not built.
      if (e.misc === POWER.FOCUS) {
        if (unit.kind !== "pet") throw new Error(`spell ${spell.id}: focus energize of a ${unit.kind} is not built`);
        if (!unit.alive || !unit.maxPower) return;
        if (ENERGIZE_BY_ID.has(spell.id)) throw new Error(`spell ${spell.id}: its case in EffectEnergize (SE l.2010–2037) is not built`);
        if (value < 0) return;
        const next = Math.min(unit.maxPower, (unit.power ?? 0) + value);
        if (next !== unit.power) { unit.power = next; emit(world, { e: "powerUpdate", unit: unit.id, power: POWER.FOCUS, value: next }); }
        emit(world, { e: "power", source: caster.id, unit: unit.id, spell: spell.id, amount: value });
        forwardAssistThreat(world, caster, unit, f(value / 2), spell);
        return;
      }
      // Energy (the rogues, 11 Dec 2026: Combat Potency's 35548, the T10 2P's 70804) as mana: ModifyPower up to the maximum.
      if (e.misc !== POWER.MANA && e.misc !== POWER.RUNIC_POWER && e.misc !== POWER.RAGE && e.misc !== POWER.ENERGY) throw new Error(`spell ${spell.id}: energize of power ${e.misc} is not built`);
      if (!unit.alive) return;
      const active = casterState(unit)?.powerType;
      // A demon's mana as a player's (13 Dec 2026, the bot warlock's Felhunter: Judgement of Wisdom's 20268 on its Shadow Bite, whose
      // CheckProc asks the actor's power type, PAL l.1375–1378, and whose amount is its GetCreateMana, pet_levelstats' mana, PET
      // l.1166–1168, the pet sheet's baseMana). Another power of a pet is not built.
      // A pet's or guardian's energy (19 Dec 2026: Revitalize's 48540 on the Death Knight's ghouls, POWER_ENERGY by SetMinion U l.7662–7664): no case
      // of EffectEnergize's, ModifyPower up to the maximum.
      if ((unit.kind !== "player" && !(unit.kind === "pet" && (e.misc === POWER.MANA || e.misc === POWER.ENERGY))) || active === undefined) throw new Error(`spell ${spell.id}: energize of ${unit.name}, which is not a runner caster, is not built`);
      if (e.misc !== active || !unit.maxPower) return;
      if (ENERGIZE_BY_ID.has(spell.id)) throw new Error(`spell ${spell.id}: its case in EffectEnergize (SE l.2010–2037) is not built`);
      if (CREATE_MANA_PCT.has(spell.id) && !unit.sheet) throw new Error(`spell ${spell.id}: ${unit.name}'s GetCreateMana needs a sheet`);
      const amount = spell.id === REVITALIZE_MANA ? Math.trunc(f(f(unit.maxPower * value) / 100))
        : CREATE_MANA_PCT.has(spell.id) ? Math.trunc(f(f(unit.sheet!.baseMana * value) / 100)) : value;
      if (amount < 0) return;
      const before = unit.power ?? 0;
      // ModifyPower(powerType, damage, false) (U l.8198): runic power without SMSG_POWER_UPDATE (no `powerUpdate`); then
      // SendEnergizeSpellLog(victim, spellID, damage, powerType) (l.8205), the `power` event: always, with the effect's amount,
      // also when the power was at its maximum and nothing was gained (S2b: the reference server's SMSG_SPELLENERGIZELOGs of
      // Blood Tap and Blood Boil at full runic power). Mana as before (no event of its value).
      if (e.misc === POWER.RUNIC_POWER || e.misc === POWER.RAGE) modifyRunicPower(world, unit, amount, false, e.misc);
      else unit.power = Math.min(unit.maxPower, before + amount);
      emit(world, { e: "power", source: caster.id, unit: unit.id, spell: spell.id, amount });
      forwardAssistThreat(world, caster, unit, f(amount / 2), spell);
      return;
    }
    case EFFECT.ENERGIZE_PCT: {
      // Spell::EffectEnergizePct (SE l.2087–2121; S5b Task 26, Blessing of Sanctuary's 57319): at HIT_TARGET, a living target (l.2098);
      // UNIT_STATE_ISOLATED (l.2101–2105) is not built (no unit here is isolated); a player without that active power gains nothing
      // (l.2112; SPELL_ATTR7_ONLY_IN_SPELLBOOK_UNTIL_LEARNED is not built: an error), nor a unit whose maximum of it is 0 (l.2116); the
      // gain uint32 CalculatePct(GetMaxPower, the amount) (l.2119) through EnergizeBySpell (U l.8196–8206) as above. Mana only.
      if (e.misc === POWER.HAPPINESS) { energizeHappinessPct(world, caster, unit, spell, value); return; }
      if (e.misc !== POWER.MANA) throw new Error(`spell ${spell.id}: an energize by percent of power ${e.misc} is not built`);
      if (hasAttr(spell, ONLY_IN_SPELLBOOK_UNTIL_LEARNED)) throw new Error(`spell ${spell.id}: SPELL_ATTR7_ONLY_IN_SPELLBOOK_UNTIL_LEARNED in EffectEnergizePct (SE l.2112) is not built`);
      if (!unit.alive) return;
      const active = casterState(unit)?.powerType;
      if ((unit.kind !== "player" && unit.kind !== "pet") || active === undefined) throw new Error(`spell ${spell.id}: energize of ${unit.name}, which is not a runner caster, is not built`);
      // A pet's GetMaxPower(POWER_MANA) is 0 unless mana is its power (a demon's; a hunter pet's focus gains nothing).
      if (active !== POWER.MANA || !unit.maxPower) return;
      const amount = Math.trunc(f(f(unit.maxPower * value) / 100));
      unit.power = Math.min(unit.maxPower, (unit.power ?? 0) + amount);
      emit(world, { e: "power", source: caster.id, unit: unit.id, spell: spell.id, amount });
      forwardAssistThreat(world, caster, unit, f(amount / 2), spell);
      return;
    }
    case EFFECT.DISPEL:
      // Spell::EffectDispel (SE l.2720–2815, dispel.ts) at HIT_TARGET.
      effectDispel(world, caster, unit, spell, e, rng, at, ctx);
      return;
    case DISPEL_MECHANIC:
      // Spell::EffectDispelMechanic (SE l.5433–5481, dispel.ts) at HIT_TARGET.
      effectDispelMechanic(world, caster, unit, spell, e, rng, at);
      return;
    case MODIFY_THREAT_PERCENT: {
      // Spell::EffectModifyThreatPercent at HIT_TARGET (SE l.5639–5652): the hit unit's reference to the caster scaled by
      // 0.01 × (100 + value) (ThreatReference::ModifyThreatByPercent, ThreatManager.h l.286; ScaleThreat TM l.63–67). Soulshatter's 32835.
      const current = unit.threat[caster.id];
      if (current !== undefined && value) unit.threat[caster.id] = f(current * f(f(0.01) * (100 + value)));
      return;
    }
    case THREAT_EFFECT:
      // Spell::EffectThreat at HIT_TARGET (SE l.3889–3907; Sunder Armor's 58567, the warriors 11 Dec 2026): a living target that can have a
      // threat list (not a player here) and is not friendly to the living caster (an attackable unit) takes the value as flat threat,
      // AddThreat with the spell and ignoreModifiers (no threat modifiers, no redirect is skipped: AddThreat's own steps). Feint's 48659 is
      // negative (the rogues, 11 Dec 2026): ThreatReference::AddThreat keeps the threat at least 0 (TM l.51–55, combat.ts addThreat).
      if (!unit.alive || !caster.alive || unit.kind === "player" || !isAttackable(world, unit)) return;
      addThreat(unit, caster, f(value), { ignoreModifiers: true, world });
      return;
    case REDIRECT_THREAT_EFFECT: {
      // Spell::EffectRedirectThreat (SE l.6232–6243) at HIT_TARGET: the caster's ThreatManager registers the hit unit for this spell with the
      // effect's value as the percent (RegisterRedirectThreat TM l.843–847: _redirectRegistry[spell][victim] = pct; combat.ts addThreat).
      const others = (caster.redirects ?? []).filter((r) => !(r.spell === spell.id && r.target === unit.id));
      caster.redirects = [...others, { spell: spell.id, target: unit.id, pct: value }];
      return;
    }
    case TELEPORT_UNITS: {
      // Spell::EffectTeleportUnits at HIT_TARGET (SE l.1241–1300) of the caster (TARGET_UNIT_CASTER) to the destination TargetB set
      // (Killing Spree's 57840, 17 Dec 2026). TARGET_DEST_TARGET_BACK: SelectImplicitTargetDestTargets (S l.1781–1816) from the explicit
      // target, the effect's radius (CalcRadius(nullptr): no caster mods) + the target's UNIT_FIELD_BOUNDINGRADIUS at the angle π
      // (CalcDirectionAngle SI l.95–120), turned by the target's orientation (MovePositionToFirstCollision O l.2991–3004), at its height,
      // facing as the target (pos.SetOrientation, l.3002; EffectTeleportUnits keeps it, l.1281–1283). Not modelled: the map's collision
      // check (CheckCollisionAndGetValidCoords; the trained arenas have no walls) and the ground height. Player::NearTeleportTo (same map).
      if (e.target !== 1 || e.targetB !== DEST_TARGET_BACK) throw new Error(`spell ${spell.id} effect ${e.i}: TELEPORT_UNITS at ${e.target}/${e.targetB} is not built`);
      if (!explicit) throw new Error(`spell ${spell.id} effect ${e.i}: TARGET_DEST_TARGET_BACK without an explicit target`);
      const back = destTargetBack(world, explicit, e);
      nearTeleport(world, unit, { x: back.x, y: back.y }, explicit.z, explicit.facing);
      return;
    }
    case FORCE_DESELECT:
      // Spell::EffectForceDeselect (SE l.5013–5060) at HANDLE_HIT only (l.5019–5020): SMSG_CLEAR_TARGET to the hostile clients around (their
      // selection, a client's) and AttackStop of the caster's attackers that keep no threat list (CanHaveThreatList false: a player's pets and
      // totems, none of which attacks a raid player here); the Mirror Image case is 58836's. Nothing of the engine's changes (Killing Spree's
      // 61851, 17 Dec 2026).
      if (spell.id === INITIALIZE_IMAGES) initializeImages(world, caster, rng);
      return;
    case EFFECT.ATTACK_ME:
      // Spell::EffectTaunt (SE l.3512–3543, threat.ts taunt; Hand of Reckoning's 67485 by the spell).
      taunt(world, caster, unit, spell.id, at);
      return;
    case EFFECT.TRIGGER_SPELL: case TRIGGER_SPELL_WITH_VALUE:
      // EffectTriggerSpell returns at HIT_TARGET (SE l.810–812): a hooked one ran its hook above, which prevents it.
      throw new Error(`spell ${spell.id} effect ${e.i}: a TRIGGER_SPELL hook that does not prevent the default effect is not built`);
    case EFFECT.DUMMY:
      // Righteous Defense step 1 (SE l.738–766; S6a Task 8): the friend's attackers (getAttackers: the creatures whose victim it is, by
      // unit id [I]: AzerothCore's std::set is ordered by pointer) that are valid attack targets for the caster; up to 3, each picked by
      // urand(0, size − 1) over those left, from the caster's stream [Fable, 5 Dec 2026]; 31790 cast at each, triggered.
      if (spell.id === RIGHTEOUS_DEFENSE && !onHit) {
        const attackers = inWorld(world).filter((u) => u.alive && u.kind !== "player" && isAttackable(world, u) && victim(world, u) === unit.id);
        for (let n = Math.min(3, attackers.length); n > 0; n--) {
          const [pick] = attackers.splice(range(rng, 0, attackers.length - 1), 1);
          castTriggered(world, caster, pick!, RIGHTEOUS_DEFENSE_TAUNT, at);
        }
        return;
      }
      // Hunger for Blood (SE l.769–776; the Assassination Rogue, 17 Dec 2026): the caster casts 63848 at herself, triggered.
      if (spell.id === HUNGER_FOR_BLOOD && !onHit) {
        castTriggered(world, caster, caster, HUNGER_FOR_BLOOD_BUFF, at);
        return;
      }
      // Spell::EffectDummy (SE l.691–806): its by-id and family cases have no Death Knight branch (read 23 Nov 2026), so a
      // DUMMY that a script's OnEffectHitTarget handled does nothing more there. Not modelled: its pet auras, the DB's
      // spell_scripts and the target creature's OnDummyEffect (l.781–805; none known for the kit). A DUMMY without that hook
      // is an error (its EffectDummy case is not built).
      if (onHit || DUMMY_NO_EFFECT.has(`${spell.id}:${e.i}`) || anyScript(spell, (s) => s.effectHit?.[e.i])) return;
      throw new Error(`spell ${spell.id} effect ${e.i}: a DUMMY without a script hook (Spell::EffectDummy's cases) is not built`);
    case EFFECT.SCRIPT_EFFECT:
      // Spell::EffectScriptEffect (SE l.4024 on): no by-id or family case for the kit (read 24 Nov 2026), so its OnEffectHitTarget hook
      // is all (Pestilence's). One without a hook is an error.
      if (onHit || SCRIPT_NO_EFFECT.has(`${spell.id}:${e.i}`)) return;
      // The rogue family's Master of Subtlety case (SE l.4180–4192; the Subtlety Rogue, 17 Dec 2026): the target's 31665 (any caster's,
      // GetAura(31665)) takes SetMaxDuration(6000) and SetDuration(6000, true): the duration with its caster's SPELLMOD_DURATION (SA l.919–929).
      if (spell.id === MOS_END && e.i === 0) {
        const mos = unit.auras.find((a) => a.spell === MOS_BUFF && a.since !== undefined);
        if (mos) {
          const owner = world.units[mos.source];
          mos.max = 6000;
          mos.until = at + (owner ? Math.trunc(applyModF(owner, spellInfo(MOS_BUFF), OP.DURATION, 6000)) : 6000);
        }
        return;
      }
      // Overkill 58428 (SE l.4194–4206; the Assassination Rogue, 17 Dec 2026): the hit unit's 58427 (any caster's: GetAura(58427)) gets a
      // maximum duration of 20000 and a duration of 20000 with the duration mods (SetDuration(20000, true): Aura::SetDuration SA l.866–873
      // applies the caster's SPELLMOD_DURATION, auras.ts setAuraDuration).
      if (spell.id === OVERKILL_COUNTER) {
        const overkill = unit.auras.find((a) => a.spell === OVERKILL_BUFF);
        if (overkill) {
          overkill.max = OVERKILL_DURATION;
          const owner = world.units[overkill.source];
          overkill.until = at + (owner ? Math.trunc(applyModF(owner, spellInfo(OVERKILL_BUFF), OP.DURATION, OVERKILL_DURATION)) : OVERKILL_DURATION);
        }
        return;
      }
      throw new Error(`spell ${spell.id} effect ${e.i}: a SCRIPT_EFFECT without a script hook (Spell::EffectScriptEffect's cases) is not built`);
    case KNOCK_BACK:
      // Spell::EffectKnockBack (SE l.5237 on, HIT_TARGET): a hook that prevented it returned above (Thunderstorm with its glyph, SHA
      // l.1257–1262). A creature that is a boss (isWorldBoss, IsDungeonBoss) or rooted stays (SE l.5254–5261); its cast ends (l.5264–5265); then
      // MiscValue / 10 away from the caster and the value / 10 up (l.5267–5269; KnockbackFrom). A player, a vehicle or a giant is not met.
      if (unit.kind === "player") throw new Error(`spell ${spell.id} effect ${e.i}: a player's knock back (Unit::KnockbackFrom U l.15091–15108) is not built`);
      if (unit.kind === "boss" || immobilized(unit)) return;
      if (unit.cast) interruptModuleCast(world, unit, caster);
      knockbackFrom(world, unit, caster.pos, e.misc / 10, effectValue(caster, spell, e, rng, ctx) / 10);
      return;
    default:
      throw new Error(`spell ${spell.id} effect ${e.i}: effect ${e.effect} has no hit handler in the runner (its scripts: ${scriptNamesOf(spell.id).join(", ") || "none"})`);
  }
}

/**
 * The damage dealt (Unit::DealDamage) and its threat (U l.1277–1280 → ThreatManager::AddThreat TM l.392–768); nothing
 * for no damage. A DoT's tick has no cast. A spell with SPELL_ATTR3_SUPPRESS_TARGET_PROCS adds no threat to a creature
 * not engaged (TM l.399–400): engaged here is a threat list with an entry (CreatureAI::IsEngaged, Creature.cpp
 * l.2963–2968, is not modelled per creature).
 */
export function strike(world: World, caster: Unit, target: Unit, spell: SpellInfo, damage: number, extra: DamageExtra, ctx?: CastContext): void {
  // A hit an absorb took whole still logs its damage event (SendSpellNonMeleeDamageLog with the absorb, U l.1662–1680); no
  // threat for it here (no damage dealt).
  if (damage <= 0 && !extra.absorbed) return;
  const done = world.boss === undefined ? undefined : doneHooks[world.boss];
  if (done) damage = Math.round(damage * done(caster));
  // The damage after damageTaken (or melee.ts's taken step) and the absorbs: applyDamage, no second taken step (Task 1 of S2a1).
  applyDamage(world, caster, target, spell.id, Math.max(0, damage), extra);
  if (damage <= 0) return;
  if (!isAttackable(world, target)) return;
  if (hasAttr(spell, ATTR.SUPPRESS_TARGET_PROCS) && !target.threat.some((v) => v !== undefined)) return;
  addDamageThreat(world, target, caster, threatOf(caster, spell, damage, ctx));
}

/**
 * AuraEffect::HandleProcTriggerDamageAuraProc's damage (SAE l.6986–6993; S6a Task 5, Holy Shield's effect 1): SpellNonMeleeDamage of the
 * aura's spell and school from the holder at `target`, with no hit roll: SpellDamageBonusDone (SPELL_DIRECT_DAMAGE, this effect index)
 * over the aura effect's amount, SpellDamageBonusTaken, then CalculateSpellDamageTaken with its crit argument's default false (U l.1511:
 * no crit, so no crit bonus; a melee or ranged class's block would be the physical school's only, l.1548–1552, which a holy spell is not),
 * the partial resist and the absorbs (CalcAbsorbResist, l.1646–1658), then DealSpellDamage: the damage event and its threat (strike).
 * HandleProcTriggerDamageAuraProc raises no procs of its own.
 */
export function procTriggerDamage(world: World, holder: Unit, target: Unit, spell: SpellInfo, i: number, amount: number, at: number): void {
  if (!target.alive) return;
  if ((spell.school & 1) && (spell.cast.dmgClass === DMG_CLASS.MELEE || spell.cast.dmgClass === DMG_CLASS.RANGED))
    throw new Error(`spell ${spell.id}: a physical PROC_TRIGGER_DAMAGE (its armour and block, U l.1532–1552) is not built`);
  const rng = unitRng(world, holder);
  const done = damageDone(world, holder, target, spell, i, amount, "direct");
  // CalculateSpellDamageTaken's magic case (U l.1628–1634): the resilience of a player victim of a player (melee.ts resilienceReduced).
  const damage = resilienceReduced(world, holder, target, damageTaken(holder, target, spell, done, "direct", world.profile), false);
  if (damage <= 0) return;
  const resisted = rollSpellResist(rng, damage, holder, target, spell.school, spell);
  const ab = absorbDamage(world, holder, target, damage - resisted, spell.school, spell, "direct", at);
  strike(world, holder, target, spell, ab.damage, { ...(resisted ? { resisted } : {}), ...(ab.absorbed ? { absorbed: ab.absorbed } : {}) });
}

/**
 * The periodic kinds whose handler asks IsImmunedToAuraPeriodicTick: heal, OBS_MOD_HEALTH, energize, OBS_MOD_POWER, mana leech (a function: the
 * imported constants are read at the call, not at this module's load).
 */
const asksTickImmunity = (kind: number): boolean =>
  kind === PERIODIC_HEAL || kind === AURA.OBS_MOD_HEALTH || kind === PERIODIC_ENERGIZE || kind === AURA.OBS_MOD_POWER || kind === PERIODIC_MANA_LEECH;

/**
 * One tick of a periodic effect (AuraEffect::PeriodicTick SAE l.1143–1209), by its aura type; the loop advanced
 * `next` before calling, so the tick's ms is `p.next - p.every`.
 */
export function tick(world: World, caster: Unit, holder: Unit, held: Aura, p: Periodic): void {
  const at = p.next - p.every;
  // AuraEffect::Update (SAE l.937–943): ++m_tickNumber, then UpdatePeriodic with its OnEffectUpdatePeriodic hooks (SAE l.1057), then
  // PeriodicTick. Heals (Wild Growth) and damage (Curse of Agony) need their count before the update hook.
  const kind = p.kind ?? AURA.PERIODIC_DAMAGE;
  // An effect a script made periodic (auras.ts scriptedPeriodicOf) counts here too; its PeriodicTick has no default (SAE l.1149–1209).
  const counted = kind === PERIODIC_HEAL || kind === AURA.PERIODIC_DAMAGE || kind === PERIODIC_LEECH_AURA || p.scripted === true;
  if (counted) p.tick = (p.tick ?? 0) + 1;
  for (const name of scriptNamesOf(held.spell)) {
    const hook = auraScripts[name]?.updatePeriodic?.[p.effect];
    if (!hook) continue;
    if (!counted) throw new Error(`${name}: OnEffectUpdatePeriodic of periodic aura type ${p.kind} is not built`);
    inScript(name, () => hook({ world, caster, holder, held, spell: held.spell, i: p.effect, at, p }));
  }
  // OnEffectPeriodic (CallScriptEffectPeriodicHandlers SAE l.1149): "prevent" skips the default tick (the tick still counts).
  for (const name of scriptNamesOf(held.spell)) {
    const hook = auraScripts[name]?.effectPeriodic?.[p.effect];
    if (hook && inScript(name, () => hook({ world, caster, holder, held, spell: held.spell, i: p.effect, at })) === "prevent") { if (!counted) p.tick = (p.tick ?? 0) + 1; return; }
  }
  if (p.scripted) return;
  // The handlers' immunity first (charmed runners Task 11: a player's school immunity, immunity.ts): a periodic damage tick
  // IsImmunedToDamage (SAE l.6312–6316), a heal, health, energize, power or mana leech tick IsImmunedToAuraPeriodicTick (l.6603–6607,
  // l.6821, l.6854, l.6746): SendTickImmune and nothing else. Its tick still counts (AuraEffect::Update's ++m_tickNumber, SAE l.937).
  // A creature holder: its template holds no school immunity (immunity.ts templateOf's error, asked at the aura's hit), so it is not asked
  // again at each tick.
  const tickSpell = holder.kind === "player" ? spellInfo(held.spell) : null;
  if (tickSpell && (kind === AURA.PERIODIC_DAMAGE || kind === PERIODIC_LEECH_AURA ? isImmuneToDamage(world, holder, tickSpell, caster) : asksTickImmunity(kind) && isImmuneToPeriodicTick(world, holder, tickSpell, caster))) {
    if (!counted) p.tick = (p.tick ?? 0) + 1;
    emit(world, { e: "miss", source: caster.id, unit: holder.id, spell: held.spell, outcome: "immune" });
    return;
  }
  switch (kind) {
    case AURA.PERIODIC_DAMAGE: damageTick(world, caster, holder, held, p, at); return;
    case PERIODIC_LEECH_AURA: leechTick(world, caster, holder, held, p, at); return;
    case PERIODIC_HEAL: healTick(world, caster, holder, held, p, at); return;
    case PERIODIC_ENERGIZE: {
      // HandlePeriodicEnergizeAuraTick (SAE l.6844–6876): the misc's power; a player holder whose active power it is not gets nothing
      // (l.6848–6849), unless the spell has SPELL_ATTR7_ONLY_IN_SPELLBOOK_UNTIL_LEARNED; alive with a maximum of it (l.6851–6852); a permanent aura at
      // full power nothing (l.6860–6862); max(amount, 0) (l.6865); SPELL_PERIODIC_AURA_LOG with the amount (the power event, l.6867–6868);
      // ModifyPower up to the maximum (l.6872); the gain's threat 0.5 × gain, forwarded without modifiers (l.6874–6875: ignoreModifiers
      // true). The tick counts in AuraEffect::PeriodicTick before the handler. The holder's power type is the runner's (state.ts); a holder
      // off the runner, and a power other than mana, rage, runic power and energy, are not built.
      p.tick = (p.tick ?? 0) + 1;
      const spell = spellInfo(held.spell);
      const e = spell.effects.find((x) => x.i === p.effect)!;
      const state = casterState(holder);
      if (!state) throw new Error(`aura ${held.spell}: an energize of ${holder.name}, which is not a runner caster (its power type unknown), is not built`);
      if (holder.kind === "player" && state.powerType !== e.misc && !hasAttr(spell, ONLY_IN_SPELLBOOK_UNTIL_LEARNED)) return;
      // Rage and runic power (Bloodrage's 29131; the warriors, 11 Dec 2026): ModifyPower with its SMSG_POWER_UPDATE (runes.ts modifyRunicPower).
      // Energy alike (Heartpierce's Invigoration 71882 at a rogue; the Subtlety Rogue, 17 Dec 2026).
      if ((e.misc === POWER.RAGE || e.misc === POWER.RUNIC_POWER || e.misc === POWER.ENERGY) && state.powerType === e.misc) {
        const max = holder.maxPower ?? 0, before = holder.power ?? 0;
        if (!holder.alive || !max) return;
        if (held.until === Infinity && before === max) return;
        const amount = Math.max(p.amount, 0);
        emit(world, { e: "power", source: caster.id, unit: holder.id, spell: held.spell, amount });
        modifyRunicPower(world, holder, amount, true, e.misc);
        forwardAssistThreat(world, caster, holder, f(((holder.power ?? 0) - before) * 0.5), spell);
        return;
      }
      if (e.misc !== POWER.MANA) throw new Error(`aura ${held.spell}: PERIODIC_ENERGIZE of power ${e.misc} is not built`);
      // Innervate has the attribute (AttributesEx7 0x10000): at a Death Knight it passes l.6848, and his maximum mana is 0 (l.6851–6852);
      // at a druid in a form her mana beside the form's power (CasterState.kept, spells/power.ts: GetMaxPower and ModifyPower of the mana
      // field, l.6851–6872) gains it, as her active mana would.
      if (state.powerType !== POWER.MANA) {
        const kept = keptOf(state, POWER.MANA);
        if (!kept) {
          if (holder.sheet?.maxMana) throw new Error(`aura ${held.spell}: ${holder.name}'s mana beside its power ${state.powerType}, not kept, is not built`);
          return;
        }
        if (!holder.alive) return;
        if (held.until === Infinity && kept.value === holder.sheet!.maxMana) return;
        const amount = Math.max(p.amount, 0);
        emit(world, { e: "power", source: caster.id, unit: holder.id, spell: held.spell, amount });
        forwardAssistThreat(world, caster, holder, f(modifyKept(holder, POWER.MANA, amount) * 0.5), spell);
        return;
      }
      const max = holder.maxPower ?? 0, before = holder.power ?? 0;
      if (!holder.alive || !max) return;
      if (held.until === Infinity && before === max) return;
      const amount = Math.max(p.amount, 0);
      emit(world, { e: "power", source: caster.id, unit: holder.id, spell: held.spell, amount });
      holder.power = Math.min(max, before + amount);
      forwardAssistThreat(world, caster, holder, f((holder.power - before) * 0.5), spell);
      return;
    }
    case AURA.OBS_MOD_POWER: {
      // HandleObsModPowerAuraTick (SAE l.6810–6842): max(amount, 0) × max power / 100 in uint32; nothing for a dead
      // holder or one without the power, nor for a permanent aura at full power; the gain's threat, half of it, to the
      // creatures the holder threatens (ForwardThreatForAssistingMe with ignoreModifiers, l.6840–6841).
      p.tick = (p.tick ?? 0) + 1;
      const e = spellInfo(held.spell).effects.find((x) => x.i === p.effect)!;
      // POWER_ALL (127, SD l.265) is the holder's power type, mana for every caster here; mana 0 is the only power built.
      if (e.misc !== 0 && e.misc !== 127) throw new Error(`aura ${held.spell}: OBS_MOD_POWER of power ${e.misc} is not built`);
      const max = holder.maxPower ?? 0, before = holder.power ?? 0;
      if (!holder.alive || !max) return;
      if (held.until === Infinity && before === max) return;
      holder.power = Math.min(max, before + Math.trunc((Math.max(p.amount, 0) * max) / 100));
      const gain = holder.power - before;
      if (gain) emit(world, { e: "power", source: caster.id, unit: holder.id, spell: held.spell, amount: gain });
      forwardAssistThreat(world, caster, holder, f(gain * 0.5), spellInfo(held.spell));
      return;
    }
    case AURA.OBS_MOD_HEALTH: {
      // HandlePeriodicHealAurasTick (SAE l.6598–6736): a dead holder nothing (l.6600); a permanent aura at full health nothing
      // (l.6614–6615); else CountPctFromMaxHealth(max(amount, 0)) × its taken mods (obsHealthTakenMod, l.6620–6658), as uint32. The tick's
      // crit chance is 0 (GetCritChance: no OBS_MOD_HEALTH aura of the kits crits). Heal absorbs are healBySpell's. The threat: half the
      // gain, halved again for a paladin caster, forwarded with modifiers (l.6702–6708). OBS_MOD_HEALTH raises no procs (l.6733–6735).
      // An amount of 0 (Evocation's, its glyph not worn) heals 0. Fel Armor 47893's 2 % (S11 Manual warlock).
      p.tick = (p.tick ?? 0) + 1;
      if (!holder.alive || p.amount <= 0) return;
      if (held.until === Infinity && holder.hp >= holder.maxHp) return;
      const info = spellInfo(held.spell);
      const heal = Math.trunc(Math.trunc(holder.maxHp * p.amount / 100) * obsHealthTakenMod(caster, holder, info));
      const gain = healBySpell(world, caster, holder, info, heal, false, { at, tick: true });
      let threat = f(gain * 0.5);
      if (caster.cls === "paladin") threat = f(threat * 0.5);
      if (gain) forwardAssistThreat(world, caster, holder, threat, info, { modifiers: true });
      return;
    }
    // HandlePeriodicTriggerSpellWithValueAuraTick (SAE l.6273–6304; Mind Flay 48156's 58381, the Shadow Priest, 11 Dec 2026): the same cast with
    // the aura effect's amount as base point 0 (l.6287–6288), and no by-id cases.
    case PERIODIC_TRIGGER_SPELL_WITH_VALUE:
    case AURA.PERIODIC_TRIGGER_SPELL: {
      // HandlePeriodicTriggerSpellAuraTick (SAE l.6032–6270): its generic cast at the end (l.6248–6267), triggered
      // (TRIGGERED_FULL_MASK) at the holder, by the aura's caster when the trigger needs an explicit unit target
      // (NeedsToBeTriggeredByCaster SI l.1083–1126), else by the holder itself. The by-id cases above it (l.6046–6244)
      // are none of the runner's spells.
      p.tick = (p.tick ?? 0) + 1;
      const spell = spellInfo(held.spell);
      const e = spell.effects.find((x) => x.i === p.effect)!;
      const trig = periodicTrigger(spell, e);
      const byCaster = needsToBeTriggeredByCaster(spell, trig);
      // A channel category trigger gets the channel's destination (SetDstChannel, SAE l.6256–6259).
      // Without one TARGET_DEST_CHANNEL_TARGET is where the channel object is now (S l.1121–1129: HasDstChannel l.506–509 is false for an unset
      // one): Mind Sear's 53022 round the channelled target. The channel object gone: nothing is hit.
      let channelDest = atChannelDest(trig) ? held.channelDest : undefined;
      if (atChannelDest(trig) && !channelDest && held.channelTarget !== undefined) {
        const at = world.units[held.channelTarget];
        if (!at || !inWorld(world).includes(at)) return;
        channelDest = { x: at.pos.x, y: at.pos.y, ...(at.z !== undefined ? { z: at.z } : {}) };
      }
      if (atChannelDest(trig) && !channelDest) throw new Error(`aura ${held.spell}: its channel trigger ${trig.id} without the channel's destination (SAE l.402)`);
      // TARGET_UNIT_CHANNEL_TARGET 77 (S7a2 Task 1: Penance's 52985 and 53000): SetObjectTargetChannel with the aura's channel data (SAE
      // l.6252–6265; m_channelData SAE l.398–401), which SelectImplicitChannelTargets adds when the unit is there (S l.1104–1120). None, or one
      // gone or dead (DoAllEffectOnTarget skips the dead, S l.2663): nothing is hit, so nothing is cast here.
      let explicit = holder;
      if (targetKind(trig) === "explicit" && trig.effects.every((x) => x.target === CHANNEL_TARGET)) {
        const channelTarget = held.channelTarget !== undefined ? world.units[held.channelTarget] : undefined;
        if (!channelTarget || !channelTarget.alive || !inWorld(world).includes(channelTarget)) return;
        explicit = channelTarget;
      }
      // Unit::CastSpell with the triggering aura: the original caster is that aura's caster (U l.1387–1389).
      castTriggered(world, byCaster ? caster : holder, explicit, e.trigger, at, { triggeredBy: held.spell, originalCaster: caster.id, byAura: { holder, held, effect: p.effect },
        ...(channelDest ? { channelDest } : {}), ...(kind === PERIODIC_TRIGGER_SPELL_WITH_VALUE ? { amounts: { 0: p.amount } } : {}) });
      return;
    }
    case PERIODIC_MANA_LEECH: manaLeechTick(world, caster, holder, held, p, at); return;
    // HandlePeriodicDummyAuraTick (SAE l.5975–6033): the hunter's Explosive Shot (SPELLFAMILY_HUNTER, family flags [1] 0x80000000,
    // l.5980–5986): its caster, if any, casts 53352 at the holder with base point 0 the effect's amount (m_amount: CalcValue, CalculateAmount
    // SAE l.452–582 has no case for it), triggered by this aura effect. No other case is a kit spell's; a script's OnEffectPeriodic did
    // any other tick (checkEffects).
    case PERIODIC_DUMMY: {
      const spell = spellInfo(held.spell);
      if (isExplosiveShotDummy(spell)) {
        castTriggered(world, caster, holder, PERIODIC_DUMMY_CASTS[held.spell]![0]!, at, { amounts: { 0: p.amount }, triggeredBy: held.spell, originalCaster: caster.id,
          byAura: { holder, held, effect: p.effect } });
      }
      return;
    }
    default: throw new Error(`aura ${held.spell}: periodic aura type ${p.kind} is not built in the runner`);
  }
}

/**
 * Unit::HasActivePowerType (Unit.h l.1146; Player::HasActivePowerType P l.2780–2785, no script hook here): a runner caster's power type
 * (state.ts); a module creature's getPowerType, UNIT_FIELD_BYTES_0 byte 3: POWER_MANA from the spawn (no creature code sets it), energy where
 * Vehicle::Install sets it (VE l.79–93), the module's UnitDef.power (Saurfang's "energy"). A unit without either is an error.
 */
function hasActivePowerType(world: World, unit: Unit, power: number): boolean {
  const state = casterState(unit);
  if (state) return state.powerType === power;
  const def = unitDef(world, unit);
  if (!def) throw new Error(`${unit.name}: the power type of a unit off the runner and outside the boss module is not built`);
  return (def.power === "energy" ? POWER.ENERGY : POWER.MANA) === power;
}

/**
 * Unit::GetMaxPower(POWER_MANA) of a unit (S8a2 Task 15: the Viper Sting drain and Chimera Shot - Viper, HUN l.494–495): a runner caster's
 * mana maximum (its `maxPower` with mana as its power type, else 0: a Death Knight's or a pet's focus pool keeps no mana); a module
 * creature's exported mana (data.ts creatureCombatOf: GenerateMana, CR l.1540–1545). A creature with mana whose current mana the fight
 * does not keep (Unit.power) is an error where a spell changes it (manaLeechTick).
 */
export function maxManaOf(world: World, unit: Unit): number {
  const state = casterState(unit);
  // A druid's mana beside her form's power keeps its maximum (UNIT_FIELD_MAXPOWER1: CasterState.kept, spells/power.ts).
  if (state) return state.powerType === POWER.MANA ? unit.maxPower ?? 0 : keptOf(state, POWER.MANA) ? unit.sheet!.maxMana : 0;
  const def = unitDef(world, unit);
  if (!def) throw new Error(`${unit.name}: the mana of a unit off the runner and outside the boss module is not built`);
  const mana = creatureCombatOf(def.entry, DIFFICULTY[world.difficulty]).mana;
  if (mana === undefined) throw new Error(`${unit.name} (${def.entry}): its mana is not exported (node tools/character-data.ts)`);
  return mana;
}

/**
 * HandlePeriodicManaLeechAuraTick (SAE l.6739–6800; S8a2 Task 15, Viper Sting 3034), the tick counted first (AuraEffect::PeriodicTick):
 * - nothing for a caster gone or dead, a dead holder, or one whose active power is not the misc's (l.6743–6744: hasActivePowerType);
 * - IsImmunedToAuraPeriodicTick (l.6746–6750; U l.9776–9810): a template school immunity, the only school immunity a unit here could hold, is
 *   immunity.ts templateOf's error; none;
 * - a PERSISTENT_AREA_AURA's hit roll (l.6752–6754): not this effect type (an error otherwise);
 * - drain = max(amount, 0) (l.6757); with ManaCostPercentage (l.6761–6768): at most CalculatePct(the caster's max, amount × 2) (a float
 *   percentage, the uint32 truncated to int32), the drain ApplyPct'd to the holder's max (int32 of a float product);
 * - mana: less GetSpellCritDamageReduction (l.6773–6774): a creature's ratings are none (GetCombatRatingDamageReduction is a player's): 0; a
 *   player holder is not built;
 * - drained = −ModifyPower(power, −drain) (l.6776; U l.10841–10876: down to 0); the multiplier CalcValueMultiplier (SI l.533–539:
 *   EffectValueMultiplier with the caster's SPELLMOD_VALUE_MULTIPLIER 27); SendPeriodicAuraLog (l.6780–6781): the holder's `power` event with
 *   −drained (the stream's drain); the gain int32(drained × multiplier) (l.6783), the caster's ModifyPower up to his maximum (its `power`
 *   event: the stream's gain, not a packet of its own), then the holder's AddThreat(caster, gained × 0.5) with the modifiers (l.6787:
 *   damage.ts threatOf, combat.ts addThreat), each only when the gain is not 0;
 * - RemoveAurasWithInterruptFlags(AURA_INTERRUPT_FLAG_TAKE_DAMAGE) on the holder (l.6791); the warlock's Drain Mana part (l.6793–6800) is not
 *   this family.
 */
function manaLeechTick(world: World, caster: Unit, holder: Unit, held: Aura, p: Periodic, at: number): void {
  p.tick = (p.tick ?? 0) + 1;
  const spell = spellInfo(held.spell);
  const e = spell.effects.find((x) => x.i === p.effect)!;
  if (e.misc !== POWER.MANA) throw new Error(`aura ${held.spell}: PERIODIC_MANA_LEECH of power ${e.misc} is not built`);
  if (!caster.alive || !inWorld(world).includes(caster) || !holder.alive || !hasActivePowerType(world, holder, e.misc)) return;
  templateOf(world, holder);
  if (e.effect === EFFECT.PERSISTENT_AREA_AURA) throw new Error(`aura ${held.spell}: a PERSISTENT_AREA_AURA mana leech's hit roll (SAE l.6752–6754) is not built`);
  let drain = Math.max(p.amount, 0);
  const holderMax = maxManaOf(world, holder);
  if (spell.cast.manaCostPct) {
    const maxmana = Math.trunc(f(f(maxManaOf(world, caster) * f(drain * 2)) / 100));
    drain = Math.trunc(f(f(holderMax * drain) / 100));
    if (drain > maxmana) drain = maxmana;
  }
  if (holder.kind === "player") throw new Error(`aura ${held.spell}: a player's resilience against a mana drain (GetSpellCritDamageReduction) is not built`);
  // ModifyPower(−drain): nothing at 0 (U l.10843–10844); a creature with mana keeps it in Unit.power where its fight reads it (Deathwhisper);
  // one with mana the fight does not keep is not built.
  let drained = 0;
  if (drain !== 0) {
    if (holder.power === undefined) throw new Error(`${holder.name}: a drain of its mana (${holderMax}), which the fight does not keep, is not built`);
    const before = holder.power;
    holder.power = Math.max(0, Math.min(holderMax, before - drain));
    drained = before - holder.power;
  }
  if (e.valueMultiplier === undefined) throw new Error(`spell ${spell.id} effect ${e.i}: its EffectValueMultiplier is not exported (tools/character-data.ts)`);
  const multiplier = applyModF(caster, spell, OP.VALUE_MULTIPLIER, f(e.valueMultiplier));
  emit(world, { e: "power", source: caster.id, unit: holder.id, spell: spell.id, amount: drained ? -drained : 0 });
  const gain = Math.trunc(f(drained * multiplier));
  if (gain) {
    if (casterState(caster)?.powerType !== POWER.MANA) throw new Error(`aura ${held.spell}: a mana gain of ${caster.name}, whose kept power is not mana, is not built`);
    const was = caster.power ?? 0;
    caster.power = Math.min(caster.maxPower ?? 0, was + gain);
    const gained = caster.power - was;
    emit(world, { e: "power", source: caster.id, unit: caster.id, spell: spell.id, amount: gained });
    if (holder.kind !== "player") addThreat(holder, caster, threatOf(caster, spell, f(gained * 0.5)), { world });
  }
  removeAurasWithInterruptFlags(world, holder, AURA_INTERRUPT.TAKE_DAMAGE, at);
}

/**
 * HandlePeriodicHealAurasTick's taken mods of an OBS_MOD_HEALTH tick (SAE l.6620–6658): 1, plus Tenacity 58549's amount (not built: an
 * error), the holder's lowest and highest SPELL_AURA_MOD_HEALING_PCT 118 and SPELL_AURA_MOD_HOT_PCT 259, its lowest
 * SPELL_AURA_MOD_HEALING_DONE_PERCENT 136, each AddPct; at least 0; then for a warlock spell of family flags[1] 0x20000000 (Fel Armor,
 * Demon Armor) the caster's ADD_PCT_MODIFIER of warlock icon 89 (Demonic Aegis), effect 0.
 */
function obsHealthTakenMod(caster: Unit, holder: Unit, spell: SpellInfo): number {
  const held = auraEffectsOf(holder);
  if (held.some((e) => e.spell === 58549 && e.i === 0)) throw new Error(`${holder.name}: Tenacity 58549 on an OBS_MOD_HEALTH tick (SAE l.6625–6626) is not built`);
  const amounts = (aura: number): number[] => held.filter((e) => e.aura === aura).map((e) => e.amount);
  let mod = 1;
  const add = (pct: number): void => { if (pct) mod = f(mod + f(mod * pct / 100)); };
  for (const aura of [MOD_HEALING_PCT, MOD_HOT_PCT]) { const a = amounts(aura); add(Math.min(0, ...a)); add(Math.max(0, ...a)); }
  add(Math.min(0, ...amounts(MOD_HEALING_DONE_PERCENT)));
  mod = Math.max(mod, 0);
  if (spell.family === SPELLFAMILY_WARLOCK && (spell.familyFlags[1] & 0x20000000) !== 0) {
    const aegis = auraEffectsOf(caster).find((e) => e.aura === AURA.ADD_PCT_MODIFIER && e.i === 0 && e.family === SPELLFAMILY_WARLOCK && recordOf(e.spell)?.icon === 89);
    if (aegis) add(aegis.amount);
  }
  return mod;
}
/** SPELL_AURA_MOD_HEALING_PCT 118, _MOD_HOT_PCT 259, _MOD_HEALING_DONE_PERCENT 136 (SAD l.181, l.322, l.199); SPELLFAMILY_WARLOCK 5. */
const MOD_HEALING_PCT = 118, MOD_HOT_PCT = 259, MOD_HEALING_DONE_PERCENT = 136, SPELLFAMILY_WARLOCK = 5;

/**
 * The implicit targets whose object type is a unit (SI l.220–321), of those the runner meets in a periodic trigger: 1, 6, 16, 21, 25, 31, 34,
 * 77 (TARGET_UNIT_CHANNEL_TARGET, SI l.290; S7a2 Task 1), 30 (TARGET_UNIT_SRC_AREA_ALLY, SI l.243; Divine Hymn's 64844, S7a2 Task 6); the
 * destinations 18, 28, 29, 47, 53, 63, 76, 87 provide none, nor does TARGET_SRC_CASTER 22, object type SRC (SI l.235; GetTargetFlagMask
 * gives TARGET_FLAG_SOURCE_LOCATION, no unit: GetProvidedTargetMask SI l.573–576).
 */
const UNIT_OBJECT_TARGETS: ReadonlySet<number> = new Set([1, 6, 16, 21, 25, 30, 31, 34, CHANNEL_TARGET]);
// TARGET_DEST_CASTER_RANDOM 72 and TARGET_DEST_DEST_RANDOM 86 (TARGET_OBJECT_TYPE_DEST, SI l.285, l.299): Army of the Dead's 42651, 17 Dec 2026.
const DEST_OBJECT_TARGETS: ReadonlySet<number> = new Set([18, 22, 28, 29, 47, 53, 63, 72, 76, 86, 87]);
/**
 * SpellInfo::NeedsToBeTriggeredByCaster (SI l.1083–1126) without its TARGET_CHECK_ENTRY part (periodicTrigger's error): a trigger with a
 * unit in its explicit target mask; else, for a channeled triggering spell, one whose effects with a TargetA other than TARGET_UNIT_CASTER
 * and TARGET_DEST_CASTER provide a unit target (GetProvidedTargetMask SI l.573–576: TargetA's or TargetB's object type; Tranquility's
 * 48445: 76 with 34). True: the aura's caster casts it; else its holder (SAE l.6252).
 */
function needsToBeTriggeredByCaster(triggering: SpellInfo, trig: SpellInfo): boolean {
  if (trig.effects.some((x) => EXPLICIT_TARGETS.has(x.target))) return true;
  if (!isChanneled(triggering)) return false;
  const provides = (k: number): boolean => {
    if (k === 0) return false;
    if (UNIT_OBJECT_TARGETS.has(k)) return true;
    if (DEST_OBJECT_TARGETS.has(k)) return false;
    throw new Error(`spell ${trig.id}: the object type of implicit target ${k} (SI l.220–321) is not listed`);
  };
  return trig.effects.some((x) => x.target !== 1 && x.target !== 18 && (provides(x.target) || provides(x.targetB)));
}

/** A PERIODIC_TRIGGER_SPELL effect's trigger spell; the cases tick does not build are an error. */
function periodicTrigger(spell: SpellInfo, e: EffectData): SpellInfo {
  if (!e.trigger) throw new Error(`aura ${spell.id}: a periodic trigger without a trigger spell (SAE l.6040–6200) is not built`);
  const trig = spellInfo(e.trigger);
  // The TARGET_CHECK_ENTRY branch (SI l.1089–1099, and its reagent cost SAE l.6263–6265) is not built.
  if (ENTRY_TARGETS.has(e.target) || ENTRY_TARGETS.has(e.targetB) || trig.effects.some((x) => ENTRY_TARGETS.has(x.target) || ENTRY_TARGETS.has(x.targetB)))
    throw new Error(`aura ${spell.id}: a periodic trigger with a TARGET_CHECK_ENTRY target (SI l.1089–1099) is not built`);
  return trig;
}

/**
 * A DoT's tick (AuraEffect::HandlePeriodicDamageAurasTick SAE l.6307–6457): the amount, damage taken (DOT),
 * a crit by the chance kept at apply (SpellCriticalDamageBonus), the resist and the absorbs (CalcAbsorbResist with DOT,
 * SAE l.6424–6429: absorb.ts), damage and threat, then its procs
 * (l.6436–6456) at the tick's own ms. A tick of nothing deals nothing and sends no damage event, but counts and
 * raises its procs. The caster's death does not stop it (Unit::RemoveAllAurasOnDeath U l.5423–5444 removes the dead
 * unit's own).
 */
function damageTick(world: World, caster: Unit, holder: Unit, held: Aura, p: Periodic, at: number): void {
  const spell = spellInfo(held.spell);
  const rng = unitRng(world, caster);
  let damage = damageTaken(caster, holder, spell, Math.max(0, p.amount), "dot", world.profile);
  const crit = rollChance(rng, p.crit);
  if (crit) damage = critDamage(caster, holder, spell, damage);
  // HandlePeriodicDamageAurasTick's resilience (SAE l.6409–6414; melee.ts resilienceReduced; charmed runners Task 7).
  damage = resilienceReduced(world, caster, holder, damage, crit);
  let dealt = 0, absorbed = 0;
  if (damage > 0) {
    const resisted = rollSpellResist(rng, damage, caster, holder, spell.school, spell);
    const ab = absorbDamage(world, caster, holder, damage - resisted, spell.school, spell, "dot", at);
    dealt = ab.damage;
    absorbed = ab.absorbed;
    strike(world, caster, holder, spell, dealt, { tick: true, ...(crit ? { crit: true as const } : {}), ...(resisted ? { resisted } : {}), ...(absorbed ? { absorbed } : {}) });
  }
  procPeriodic(world, caster, holder, spell, { damage: dealt, crit, ...(absorbed ? { absorbed } : {}) }, at);
}

/**
 * AuraEffect::HandlePeriodicHealthLeechAuraTick (SAE l.6459–6569; Devouring Plague 48300, the Shadow Priest, 11 Dec 2026), the tick counted
 * (tick's `counted`) and the immunity asked (IsImmunedToDamage, l.6464–6468) before:
 * - a dead holder nothing (l.6461–6462); a PERSISTENT_AREA_AURA's hit roll (l.6470–6472) is not built;
 * - max(amount, 0), damage taken (DOT), the crit by the chance kept at apply, the resilience, the resist and absorbs (l.6476–6514), as damageTick;
 * - a holder with less health than the damage: ModifyDamage(damage − health) (l.6527–6530; DamageInfo::ModifyDamage U l.258–262 adds it,
 *   so the damage becomes 2 × damage − health, the log's and the heal's);
 * - the damage log, DealDamage (whose return is that damage, U l.990–1366) and the procs (l.6534–6541), as damageTick;
 * - a caster gone or dead nothing more (l.6543–6544); the heal: uint32(SpellHealingBonusDone(caster, uint32(damage × CalcValueMultiplier),
 *   DOT)) (l.6546–6548: the multiplier with SPELLMOD_VALUE_MULTIPLIER, SI l.533–539; the done bonus without power for a leech, U l.9459–9470),
 *   SpellHealingBonusTaken (DOT), HealBySpell on the caster, and half the gain as threat, halved again for a paladin, forwarded
 *   (l.6549–6556).
 */
function leechTick(world: World, caster: Unit, holder: Unit, held: Aura, p: Periodic, at: number): void {
  if (!holder.alive) return;
  const spell = spellInfo(held.spell);
  const e = spell.effects.find((x) => x.i === p.effect)!;
  if (e.effect === EFFECT.PERSISTENT_AREA_AURA) throw new Error(`aura ${held.spell}: a PERSISTENT_AREA_AURA health leech's hit roll (SAE l.6470–6472) is not built`);
  const rng = unitRng(world, caster);
  let damage = damageTaken(caster, holder, spell, Math.max(0, p.amount), "dot", world.profile);
  const crit = rollChance(rng, p.crit);
  if (crit) damage = critDamage(caster, holder, spell, damage);
  damage = resilienceReduced(world, caster, holder, damage, crit);
  let dealt = 0, absorbed = 0, resisted = 0;
  if (damage > 0) {
    resisted = rollSpellResist(rng, damage, caster, holder, spell.school, spell);
    const ab = absorbDamage(world, caster, holder, damage - resisted, spell.school, spell, "dot", at);
    dealt = ab.damage;
    absorbed = ab.absorbed;
  }
  if (holder.hp < dealt) dealt += dealt - holder.hp;
  if (dealt > 0 || absorbed) strike(world, caster, holder, spell, dealt, { tick: true, ...(crit ? { crit: true as const } : {}), ...(resisted ? { resisted } : {}), ...(absorbed ? { absorbed } : {}) });
  procPeriodic(world, caster, holder, spell, { damage: dealt, crit, ...(absorbed ? { absorbed } : {}) }, at);
  if (!caster.alive || !inWorld(world).includes(caster)) return;
  if (e.valueMultiplier === undefined) throw new Error(`spell ${spell.id} effect ${e.i}: its EffectValueMultiplier is not exported (tools/character-data.ts)`);
  const multiplier = applyModF(caster, spell, OP.VALUE_MULTIPLIER, f(e.valueMultiplier));
  let heal = healingDone(caster, caster, spell, e.i, Math.trunc(f(dealt * multiplier)), undefined, { kind: "dot" });
  heal = healingTaken(caster, caster, spell, heal, { kind: "dot" });
  const gain = healBySpell(world, caster, caster, spell, heal, false, { at, tick: true });
  let threat = f(gain * 0.5);
  if (caster.cls === "paladin") threat = f(threat * 0.5);
  if (gain) forwardAssistThreat(world, caster, caster, threat, spell, { modifiers: true });
}

/**
 * AuraEffect::HandlePeriodicDamageAurasTick (SAE l.6307–6455) of a persistent area's aura on one unit (a DYNOBJ_AURA_TYPE aura; S6a Task 7,
 * Consecration): the unit alive (l.6309); immune to the damage: the tick immune (l.6312–6316, immunity.ts isImmuneToDamage); the tick's own
 * hit roll, a miss dealing nothing and logging nothing (l.6318–6321, rollHit); the amount (CalculateAmount with no done bonus for a dynamic
 * object's aura, SAE l.556–566) through SpellDamageBonusDone as DOT with stack 1 (l.6373–6374) and SpellDamageBonusTaken (l.6375); no
 * armour for a non-physical school (l.6378–6383); the crit roll at the effect's crit chance (CalcPeriodicCritChance: 0 without an
 * ABILITY_PERIODIC_CRIT aura, SAE l.1060–1080); the AoE reduction of a persistent area aura (l.6391–6401); the resist and the absorbs
 * (CalcAbsorbResist, l.6424); dealt as DOT, then the periodic procs (l.6451–6454).
 */
function areaDamageTick(world: World, caster: Unit, target: Unit, area: AreaAura, at: number): void {
  if (!target.alive) return;
  const spell = spellInfo(area.spell);
  if (isImmuneToDamage(world, target, spell, caster)) { emit(world, { e: "miss", source: caster.id, unit: target.id, spell: spell.id, outcome: "immune" }); return; }
  const rng = unitRng(world, caster);
  const ctx: CastContext = { spell: spell.id, applied: [] };
  if (rollHit(world, rng, caster, target, spell, ctx) !== "hit") return;
  if (spell.school & 1) throw new Error(`spell ${spell.id}: a physical persistent area's tick (its armour, SAE l.6378–6383) is not built`);
  let damage = damageTaken(caster, target, spell, damageDone(world, caster, target, spell, area.effect, Math.max(0, area.amount), "dot", 1), "dot", world.profile);
  const critPct = periodicCritChance(caster, spell, auraEffectsOf(caster));
  const crit = rollChance(rng, critPct);
  if (crit) damage = critDamage(caster, target, spell, damage);
  damage = aoeDamageReduction(target, damage, spell.school, !controlledByPlayer(world, caster));
  // HandlePeriodicDamageAurasTick's resilience after the AoE reduction (SAE l.6409–6414; charmed runners Task 7).
  damage = resilienceReduced(world, caster, target, damage, crit);
  let dealt = 0, absorbed = 0;
  if (damage > 0) {
    const resisted = rollSpellResist(rng, damage, caster, target, spell.school, spell);
    const ab = absorbDamage(world, caster, target, damage - resisted, spell.school, spell, "dot", at);
    dealt = ab.damage;
    absorbed = ab.absorbed;
    strike(world, caster, target, spell, dealt, { tick: true, ...(crit ? { crit: true as const } : {}), ...(resisted ? { resisted } : {}), ...(absorbed ? { absorbed } : {}) });
  }
  procPeriodic(world, caster, target, spell, { damage: dealt, crit, ...(absorbed ? { absorbed } : {}) }, at);
}
castHooks.areaDamageTick = areaDamageTick;

/**
 * `triggeredBy`: the triggering aura's spell; `originalCaster`: that aura's caster, the cast's m_originalCaster
 * (Unit::CastSpell U l.1387–1389), kept when it is not the casting unit.
 */
/**
 * The categories whose cooldown the engine shares (P l.11198–11240): the hunter's traps, Freezing Trap 14311 with Frost Trap
 * 13809 (411) and Immolation Trap 49056 with Explosive Trap 49067 (1250), "one trap per category". The other kits' shared
 * categories (the shaman's shocks 19, the paladin's judgements 1210, Aimed Shot and Multi-Shot 85, the warrior's 132 and
 * 88) are still kept per spell: sharing them changes the damage dealers' rotations and the reference runs (docs/GAPS.md,
 * "Category cooldowns kept by spell").
 */
const SHARED_CATEGORIES: ReadonlySet<number> = new Set([411, 1250]);
let categorySpells: Map<number, number[]> | undefined;

/**
 * Player::AddSpellAndCategoryCooldowns' category branch (P l.11198–11240): with a category and a category time above 0, every
 * other spell of the category (sSpellsByCategoryStore, DBCStores.cpp l.438: the spells' Category; the exported spells here)
 * of the same SpellFamilyName takes the category's time (catrecTime after the COOLDOWN mod, P l.11193), the cast spell its own
 * (recTime, set by the caller). The item spells' categories (ObjectMgr.cpp l.3886, `(itemId > 0) != isItem`) are not shared.
 */
function shareCategoryCooldown(caster: Unit, state: CasterState, spell: SpellInfo, ctx: CastContext | undefined, at: number): void {
  const category = spell.cast.category;
  if (!category || !spell.cast.categoryRecovery || !SHARED_CATEGORIES.has(category)) return;
  if (itemCooldownOf(spell.id) !== null) throw new Error(`spell ${spell.id}: an item spell's shared category ${category} is not built`);
  const catrec = categoryCooldownOf(caster, spell, ctx);
  if (catrec <= 0) return;
  if (!categorySpells) {
    categorySpells = new Map();
    for (const id of recordIds()) {
      const c = recordOf(id)!.cast?.category;
      if (c && SHARED_CATEGORIES.has(c)) categorySpells.set(c, [...(categorySpells.get(c) ?? []), id]);
    }
  }
  for (const other of categorySpells.get(category) ?? []) {
    if (other === spell.id || recordOf(other)!.family !== spell.family) continue;
    state.cooldowns[other] = Math.max(state.cooldowns[other] ?? 0, at + catrec);
  }
}

export interface TriggerOptions {
  amounts?: Record<number, number>; triggeredBy?: number; originalCaster?: number; byAura?: TriggerAura;
  /** A channel's destination for its channel category trigger (SetDstChannel, SAE l.6256–6259). */
  channelDest?: { x: number; y: number; z?: number };
  /** Unit::CastSpell(…, triggered false) from a script (Death Strike's heal, DK l.1657): no TRIGGERED flags, cast at once. */
  notTriggered?: true;
  /** CustomSpellValues' SPELLVALUE_FORCED_CRIT_RESULT (S l.8865): the hit's crit flag, not its damage (S l.2917–2921; Blade Flurry). */
  forcedCrit?: true;
  /** The cast's m_caster is a GameObject at this place, its owner the casting unit (CastContext.object; castFromObject). */
  object?: { x: number; y: number; z?: number };
  /** The cast item (CastSpell's castItem): the weapon's equipment slot (16, 17) of an enchant's combat spell (P l.7602; procs.ts castItemCombatSpell). */
  castItem?: number;
  /**
   * SpellCastTargets::SetDst of a script's CastSpell(targets, …) (spell_dk_raise_dead's 46585 at the corpse, DK l.2179–2186): the cast's
   * destination (ctx.dest), which TARGET_DEST_DEST keeps (guardians.ts guardianDest).
   */
  dest?: { x: number; y: number; z?: number };
  /** CastCustomSpell's SPELLVALUE_MAX_TARGETS (S l.8856): the cast's MaxAffectedTargets (spell_pal_seal_of_command's 20424, PAL l.211–215). */
  maxTargets?: number;
}

/**
 * The triggering aura effect itself (Spell::prepare's triggeredByAura): its holder, its entry (null for a sheet's passive
 * aura) and the effect's index. Needed when the triggering spell has a periodic effect: a failed cast may end it.
 */
export interface TriggerAura { holder: Unit; held: Aura | null; effect: number; /** A persistent area aura's tick: its area (area.ts). */ area?: AreaAura }

const IMPROVED_FELHUNTER_MANA = SCHOOL_DMG_CASTS[54053]![0]!;
function improvedFelhunter(world: World, pet: Unit, at: number): void {
  const owner = pet.owner === undefined ? undefined : world.units[pet.owner];
  if (!owner || owner.kind !== "player") return;
  const talent = [...(owner.sheet?.auras ?? []), ...owner.auras.map((a) => a.spell)].find((id) => {
    const r = recordOf(id);
    return r?.family === 5 && r.icon === 214 && r.effects.some((x) => x.i === 0 && AURA_EFFECTS.has(x.effect) && x.aura === AURA.ADD_FLAT_MODIFIER);
  });
  if (talent === undefined) return;
  castTriggered(world, pet, pet, IMPROVED_FELHUNTER_MANA, at, { amounts: { 0: talent === 54037 ? 4 : 8 } });
}

/** FORM_SHADOW 28 (UnitDefines.h); Mind Trauma. */
const FORM_SHADOW = 28, MIND_TRAUMA = SCHOOL_DMG_CASTS[48127]![0]!;
/**
 * Mind Blast's Mind Trauma (SE l.467–481; 20 Dec 2026): in Shadowform, with Improved Mind Blast's ADD_FLAT_MODIFIER (priest family, icon 95),
 * the talent's effect 1 in percent casts 48301 at the target, triggered.
 */
function mindTrauma(world: World, caster: Unit, target: Unit, rng: Rng, at: number): void {
  if (caster.sheet?.form !== FORM_SHADOW) return;
  const talent = auraEffectAmountByIcon(caster, AURA.ADD_FLAT_MODIFIER, 6, 95, 0);
  if (talent && rollChance(rng, recordOf(talent.spell)!.effects.find((e) => e.i === 1)!.points)) castTriggered(world, caster, target, MIND_TRAUMA, at);
}

/** SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD, SPELL_ATTR2_ALLOW_DEAD_TARGET (SD l.393, l.444); SPELL_ATTR0_PASSIVE is ATTR.PASSIVE. */
const PASSIVE = ATTR.PASSIVE, ALLOW_CAST_WHILE_DEAD = { ex: 0, bit: 0x00800000 }, ALLOW_DEAD_TARGET = { ex: 2, bit: 0x00000001 };
/**
 * TARGET_FLAG_* (SpellInfo.h l.45–72): UNIT, UNIT_RAID (S7a2 Task 2), UNIT_ENEMY, the unit mask; the dead-target ones (IsAllowingDeadTarget
 * SI l.1272–1275); the unit kinds not built.
 */
const TF = { UNIT: 0x2, UNIT_RAID: 0x4, UNIT_ENEMY: 0x80, UNIT_ALLY: 0x100, UNIT_MASK: 0x2 | 0x4 | 0x8 | 0x80 | 0x100 | 0x400 | 0x10000 | 0x100000,
  DEAD: 0x200 | 0x400 | 0x8000, NOT_BUILT: 0x8 | 0x10000 | 0x100000, /** TARGET_FLAG_DEST_LOCATION (SharedDefines.h). */ DEST_LOCATION: 0x40 } as const;
/**
 * The flag SpellImplicitTargetInfo::GetExplicitTargetMask gives each implicit target of reference TARGET (SI l.151–185), by its row of
 * SpellImplicitTargetInfo::_data (SI l.211–326, target k at l.213 + k): object GOBJ → TARGET_FLAG_GAMEOBJECT, GOBJ_ITEM →
 * _GAMEOBJECT_ITEM; object UNIT, UNIT_AND_DEST or DEST by the check: ENEMY → UNIT_ENEMY, ALLY → UNIT_ALLY, PARTY → UNIT_PARTY, RAID →
 * UNIT_RAID, PASSENGER → UNIT_PASSENGER, RAID_CLASS and DEFAULT → UNIT. A destination at the target gives a unit flag too: 63
 * TARGET_DEST_TARGET_ANY (l.276, Wild Growth's, Echoes of Light's) is TARGET_FLAG_UNIT, so the unit target stays (InitExplicitTargets
 * S l.773–783) and the destination is its position (S l.1781–1789).
 */
const TARGET_REFERENCE_FLAGS: ReadonlyMap<number, number> = new Map([
  [6, TF.UNIT_ENEMY], [21, TF.UNIT_ALLY], [23, 0x800], [25, TF.UNIT], [26, 0x4000], [35, 0x8], [45, TF.UNIT_ALLY], [53, TF.UNIT_ENEMY],
  [57, 0x4], [61, TF.UNIT], [63, TF.UNIT], [64, TF.UNIT], [65, TF.UNIT], [66, TF.UNIT], [67, TF.UNIT], [68, TF.UNIT], [69, TF.UNIT],
  [70, TF.UNIT], [71, TF.UNIT], [74, TF.UNIT], [75, TF.UNIT], [90, TF.UNIT], [95, 0x100000],
]);
/**
 * SpellInfo::GetExplicitTargetMask (_InitializeExplicitTargetMask SI l.3029–3055): Spell.dbc's Targets, and each effect's TargetA and
 * TargetB of reference TARGET (TARGET_REFERENCE_FLAGS). The other references add no unit flag: the caster (1), a destination's area
 * (16, 31, 34), destinations at the caster or a destination (18, 28, 29, 47, 76, 87); the location flags those add (SOURCE_LOCATION,
 * DEST_LOCATION, SI l.130–150) are not built, as no rule here reads them. EFFECT_IMPLICIT_TARGET_EXPLICIT effects without targets
 * (l.3042–3052) are not built (effectTargets throws on target 0).
 */
export function explicitTargetMask(spell: SpellInfo): number {
  let mask = spell.cast.targets ?? 0;
  // TARGET_FLAG_CORPSE_ALLY: a player who did not release his spirit is a unit (S l.2091–2096), an ally by CheckExplicitTarget (SI l.1884–1900).
  if (isResurrection(spell)) mask |= TF.UNIT_ALLY;
  for (const e of spell.effects) for (const k of [e.target, e.targetB]) mask |= TARGET_REFERENCE_FLAGS.get(k) ?? 0;
  return mask;
}
/**
 * Whether the spell keeps a unit target: InitExplicitTargets (S l.773–783) drops a unit target from a spell whose explicit
 * target mask has no unit flag, such as a self channel; its effects then take the caster.
 */
export const takesUnitTarget = (spell: SpellInfo): boolean => (explicitTargetMask(spell) & TF.UNIT_MASK) !== 0;

/** The periodic aura types (AuraEffect::CalculatePeriodic SAE l.604–625). */
export const PERIODIC_AURAS: ReadonlySet<number> = new Set([3, 8, 20, 21, 23, 24, 48, 53, 62, 64, 89, 162, 226, 227]);

/**
 * Spell::CheckCast(true) as Spell::prepare runs it for every spell, triggered ones too (S l.3655), in the parts a
 * TRIGGERED_FULL_MASK cast does not skip and the runner builds; true when the cast may go on:
 * - the caster dead (S l.5876–5878): it fails with a triggering aura, unless the spell is passive or may be cast while dead;
 * - the unit target is the explicit one only when the spell's explicit target mask has a unit flag; otherwise
 *   InitExplicitTargets drops it (S l.773–783) and the target checks below do not run (a self spell cast "at" another);
 * - CheckExplicitTarget (S l.6097–6107, SI l.1870–1903): an enemy-target spell needs an attackable unit (the original
 *   caster's view, a player's: isAttackable), an ally-target one an assist target (friendly.ts isValidAssistTarget, SI
 *   l.1889–1893); skipped for a passive spell at itself, and for a triggered spell with a triggering aura cast at the caster;
 * - CheckTarget of the unit target (S l.6109–6113, SI l.1806–1807): a dead target fails unless the spell allows it;
 * - CheckRange (S l.6252, l.7347–7404), strict, for a unit target other than the caster: RangeEntry 1 is exempt
 *   (l.7360–7361); the destination check (l.7433–7439) has no destination yet at prepare.
 * - CheckCasterAuras (S l.6267–6271): skipped under TRIGGERED_IGNORE_CASTER_AURAS unless the spell has a PreventionType and its triggering
 *   aura's spell is positive, then prevention-only (l.7180); a Unit::CastSpell(…, false) runs it whole. Its silence is built (the silence
 *   primitive [Fable, 7 Dec 2026]): a silenced caster's spell of PreventionType SILENCE fails (l.7222–7223) unless its own immunity covers
 *   the silences (castable.ts silenceExempt). Its pacify on a triggered cast and the state part of an untriggered script cast are not built
 *   (GAPS.md);
 * - then the scripts' OnCheckCast (CallScriptCheckCastHandlers S l.6285–6288, l.8973–8990), which no trigger flag skips (charmed runners
 *   Task 11: Hand of Protection cast triggered by the charm AI, PU l.2097–2099, meets spell_pal_immunities' Forbearance check), with the
 *   kept unit target as GetExplTargetUnit.
 * Not built: line of sight (S l.6131–6150; no S1 arena has walls), the rest of CheckTarget (SI l.1677–1800: visibility,
 * EXCLUDE_CASTER, peaceful targets, ghosts, tapped), facing, min ranges. The range at a raid member is the friendly maximum
 * (inRange, GetSpellMaxRangeForTarget O l.3974–3986).
 */
function checkCast(world: World, caster: Unit, explicit: Unit | null, spell: SpellInfo, opts: TriggerOptions, ctx: CastContext): boolean {
  const auraTriggered = opts.triggeredBy !== undefined;
  if (!caster.alive && !hasAttr(spell, PASSIVE) && !hasAttr(spell, ALLOW_CAST_WHILE_DEAD) && auraTriggered) return false;
  const unit = explicitTargetMask(spell) & TF.UNIT_MASK ? explicit : null;
  if (!checkCastTarget(world, caster, unit, spell, auraTriggered, ctx)) return false;
  if (isSilenced(caster) && spell.cast.preventionType !== 0) {
    if (spell.cast.preventionType === undefined) throw new Error(`spell ${spell.id}: PreventionType not exported, read under a silence (cast.ts checkCast)`);
    // The triggering aura's spell by its record (a talent's passive has no cast fields: Divine Aegis 47515).
    const trigger = opts.triggeredBy === undefined ? undefined : recordOf(opts.triggeredBy);
    if (opts.triggeredBy !== undefined && !trigger) throw new Error(`spell ${spell.id}: its triggering spell ${opts.triggeredBy} has no record (cast.ts checkCast)`);
    const checked = opts.notTriggered === true || (trigger !== undefined && isPositiveSpell({ ...trigger, id: opts.triggeredBy! }));
    if (spell.cast.preventionType === PREVENTION.SILENCE && checked && !silenceExempt(caster, spell)) return false;
  }
  if (weaponRefusal(caster, spell)) return false;
  return scriptCheckCast(world, caster, unit, spell) === null;
}

/**
 * CheckItems' weapon presence (S l.8059–8090), never skipped for a triggered cast (l.8059's comment): for a player caster of a spell with an
 * EquippedItemClass, SPELL_ATTR3_REQUIRES_MAIN_HAND_WEAPON needs a main-hand weapon and REQUIRES_OFF_HAND_WEAPON an off-hand one, each fit to
 * the spell (Item::IsFitToSpellRequirements: the item class, subclass mask and inventory type mask); else SPELL_FAILED_EQUIPPED_ITEM_CLASS_
 * MAINHAND or _OFFHAND. Broken items are not built (none breaks). Whirlwind's off-hand 44949 at a warrior with one two-hander (the warriors,
 * 11 Dec 2026). True for a refusal.
 */
export function weaponRefusal(caster: Unit, spell: SpellInfo): boolean {
  if (caster.kind !== "player" || spell.itemClass < 0) return false;
  const fits = (w: { subclass: number; inventoryType: number } | null | undefined): boolean => !!w && spell.itemClass === 2
    && (spell.itemSubclassMask === 0 || (spell.itemSubclassMask & (1 << w.subclass)) !== 0)
    && (spell.itemInventoryMask === 0 || (spell.itemInventoryMask & (1 << w.inventoryType)) !== 0);
  if (hasAttr(spell, ATTR.REQUIRES_MAIN_HAND_WEAPON) && !fits(caster.sheet?.mainHand)) return true;
  if (hasAttr(spell, ATTR.REQUIRES_OFF_HAND_WEAPON) && !fits(caster.sheet?.offHand)) return true;
  return false;
}

/** checkCast's target part, up to the range (S l.6097–6113, l.6252). */
function checkCastTarget(world: World, caster: Unit, unit: Unit | null, spell: SpellInfo, auraTriggered: boolean, ctx: CastContext): boolean {
  const needed = explicitTargetMask(spell);
  // No unit target (S l.6097–6107 → CheckExplicitTarget SI l.1873–1878): a spell whose explicit mask needs a unit fails with
  // SPELL_FAILED_BAD_TARGETS, a passive one skips the check. 17 Dec 2026: Ruthlessness 14157 from a finishing move that killed the
  // rogue's selection (InitExplicitTargets found no valid selection, S l.786–806).
  if (!unit) return hasAttr(spell, PASSIVE) || (needed & TF.UNIT_MASK) === 0;
  checkTargetFlags(spell);
  const enemy = (needed & TF.UNIT_ENEMY) !== 0, ally = (needed & TF.UNIT_ALLY) !== 0, raid = (needed & TF.UNIT_RAID) !== 0;
  const skipExplicit = (hasAttr(spell, PASSIVE) && unit === caster) || (auraTriggered && unit === caster && enemy);
  if ((enemy || ally || raid) && !skipExplicit) {
    const by = ctx.originalCaster !== undefined ? world.units[ctx.originalCaster]! : caster;
    // A player's pet reacts as its owner (GetReactionTo through GetCharmerOrOwnerOrSelf and GetAffectingPlayer, U l.6894–7012, l.7541–7550):
    // isEnemyOf and isValidAssistTarget read a pet as a raid unit (the Felhunter's Spell Lock silence 24259).
    // A shaman's totem likewise (friendly.ts: its owner's reactions; totems.ts).
    if (by.kind !== "player" && by.kind !== "totem" && !(by.kind === "pet" && controlledByPlayer(world, by))) throw new Error(`spell ${spell.id}: IsValidAttackTarget or IsValidAssistTarget for a creature caster is not built`);
    // SI l.1884–1900: an enemy for an enemy spell, else an assist target for an ally spell, or for a raid spell one in the (original)
    // caster's raid (IsInRaidWith, l.1891; S7a2 Task 2). isEnemyOf: a charmed player is an enemy (charmed runners Task 5).
    const ok = (enemy && isEnemyOf(world, by, unit)) || ((ally || (raid && isInRaidWith(by, unit))) && isValidAssistTarget(world, by, unit));
    if (!ok) return false;
  }
  if (!unit.alive && !hasAttr(spell, ALLOW_DEAD_TARGET) && !(needed & TF.DEAD)) return false;
  // CheckTarget's TargetAuraState (SI l.1850–1851), triggered or not: Swiftmend's, Hammer of Wrath's.
  if (spell.cast.auraStates?.[1] === AURA_STATE.SWIFTMEND && !hasSwiftmendState(caster, unit, spell)) return false;
  if (spell.cast.auraStates?.[1] === AURA_STATE.HEALTHLESS_20_PERCENT && !hasHealthless20State(caster, unit, spell)) return false;
  if (spell.cast.auraStates?.[1] === AURA_STATE.FROZEN && !hasFrozenState(caster, unit, spell)) return false;
  if (spell.cast.auraStates?.[1] === AURA_STATE.BLEEDING && !hasBleedingState(caster, unit, spell)) return false;
  if (spell.cast.auraStates?.[1] === AURA_STATE.DEADLY_POISON && !hasDeadlyPoisonState(caster, unit, spell)) return false;
  if (spell.cast.auraStates?.[1] === AURA_STATE.CONFLAGRATE && !hasConflagrateState(caster, unit, spell)) return false;
  // CheckTarget's ExcludeTargetAuraSpell (SI l.1860–1861), triggered or not (S7a1 Task 3).
  const exclude = spell.cast.excludeTargetAuraSpell;
  if (exclude && (unit.auras.some((a) => a.spell === exclude) || (unit.sheet?.auras ?? []).includes(exclude))) return false;
  if (unit !== caster && spell.cast.rangeIndex !== 1 && !inRange(caster, unit, spell, true, ctx)) return false;
  return true;
}

/**
 * Spell::InitExplicitTargets without a unit target given (S l.784–807; Ruthlessness 14157 from a finishing move's FINISH proc, which has no
 * action target, the rogues 11 Dec 2026): a player's selection when CheckExplicitTarget accepts it (castable.ts targetFits), else the caster for
 * a raid, party or ally spell, else none. A creature's victim (l.799–800) is not built.
 */
function defaultUnitTarget(world: World, caster: Unit, spell: SpellInfo): Unit | null {
  const needed = explicitTargetMask(spell);
  let unit: Unit | null = null;
  if (caster.kind === "player") {
    const selected = caster.target === undefined || caster.target === null ? undefined : world.units.find((u) => u.id === caster.target);
    if (selected && targetFits(world, caster, spell, selected)) unit = selected;
  } else if (needed & (TF.UNIT_ENEMY | TF.UNIT)) throw new Error(`spell ${spell.id}: ${caster.name}'s triggered cast without a target takes a creature's victim (S l.799–800), not built`);
  if (!unit && needed & (TF.UNIT_RAID | 0x8 | TF.UNIT_ALLY)) unit = caster;
  return unit;
}

/** CheckExplicitTarget's target flags that checkCast does not build, for a spell that keeps a unit target. */
function checkTargetFlags(spell: SpellInfo): void {
  const needed = explicitTargetMask(spell);
  if (needed & TF.UNIT_MASK && needed & TF.NOT_BUILT) throw new Error(`spell ${spell.id}: CheckExplicitTarget of the target flags ${needed} is not built`);
}

/**
 * A channel that the decider casts (runner.ts startCast): one with a cast time is not built. Before a fight, the base
 * cast time stands for the one with spell mods.
 */
export function checkChannelCastTime(spell: SpellInfo, time: number): void {
  if (isChanneled(spell) && time > 0) throw new Error(`spell ${spell.id}: a channel with a cast time is not built in the runner`);
}

/**
 * A failed triggered cast (S l.3656–3666): a player's cast whose triggering aura effect is periodic, of an aura not
 * passive, ends that aura at once (SetDuration(0)): it expires at this ms, by the runner's expiry (mode expire).
 */
function failTriggered(caster: Unit, opts: TriggerOptions, at: number): void {
  if (opts.triggeredBy === undefined || caster.kind !== "player") return;
  const record = recordOf(opts.triggeredBy);
  if (!record) throw new Error(`spell ${opts.triggeredBy}: the triggering aura's record is not exported`);
  const periodic = (i: number): boolean => PERIODIC_AURAS.has(record.effects.find((e) => e.i === i)?.aura ?? 0);
  if (!opts.byAura) {
    if (record.effects.some((e) => periodic(e.i))) throw new Error(`spell ${opts.triggeredBy}: a failed trigger of a periodic aura needs its aura entry (TriggerOptions.byAura)`);
    return;
  }
  const { held, effect, area } = opts.byAura;
  if (!periodic(effect) || recordHasAttr(record, PASSIVE)) return;
  // A persistent area aura's SetDuration(0): the area ends at this ms (area.ts removeArea through the runner's expiry).
  if (area) { if (area.until > at) area.until = at; return; }
  if (!held) return;
  if (held.until > at) { held.until = at; touchAllAuras(); }
}

/** Two effects: ADD_COMBO_POINTS at an explicit target and an APPLY_AURA at the caster (TARGET_UNIT_CASTER 1), no channel, no speed. */
const isComboAndCasterAura = (spell: SpellInfo): boolean => spell.effects.length === 2 && !isChanneled(spell) && !(spell.cast.speed > 0)
  && spell.effects.some((e) => e.effect === EFFECT.ADD_COMBO_POINTS && EXPLICIT_TARGETS.has(e.target) && e.targetB === 0)
  && spell.effects.some((e) => e.effect === EFFECT.APPLY_AURA && e.target === 1 && e.targetB === 0);

/** What castTriggered does not build for a spell: an effect, a channel, a destination. A travel time flies (castTriggeredNow). */
function checkTriggered(spell: SpellInfo): void {
  checkEffects(spell);
  if (targetKind(spell) === "dest") throw new Error(`spell ${spell.id}: a triggered spell at a destination is not built`);
  // A triggered split built for ADD_COMBO_POINTS at the explicit enemy beside the caster's only APPLY_AURA (Honor Among Thieves' 51699, the
  // Subtlety Rogue 17 Dec 2026): selectTargets gives both units with their masks, the hit is effectHit's and hitTarget's as for any cast.
  if (targetKind(spell) === "split" && !isComboAndCasterAura(spell)) throw new Error(`spell ${spell.id}: a triggered spell with split targets is not built`);
  if (targetKind(spell) === "objectTriggers") throw new Error(`spell ${spell.id}: a trap object's triggers from a unit's cast are not built (castFromObject)`);
  // TRIGGERED_CAST_DIRECTLY casts a channel with a duration through the spell's update, not at once (S l.3771).
  if (isChanneled(spell)) throw new Error(`spell ${spell.id}: a triggered channel is not built`);
}

/**
 * The parts of a cast that depend on the spell alone, checked before a fight (runner.ts enableCaster) with the errors
 * the cast would raise: its effects (checkEffects), as a triggered cast (`triggered`: no travel time, no channel), its
 * targets (targetKind), its launch triggers (launchTriggerNeedsTarget), its aura's holder (auraOnCaster), its script
 * (checkScript), its periodic triggers (tick's periodicTrigger), its health ticks (OBS_MOD_HEALTH, built at any amount since the manual warlock; with the effect's
 * base value), its aura (auras.ts checkAuraBuilt), its crit roll at the launch (rolls.ts checkCritBuilt, for a spell
 * that can crit), the target flags of a triggered cast (checkCast's checkTargetFlags), a decider's channel with a cast
 * time (checkChannelCastTime, the base cast time), and its proc events' flags (procs.ts procFlagsOf: the positivity, the
 * damage class), which every cast raises. Not here: the throws that need the caster's auras (PERIODIC_HASTE, a DoT's
 * crit with ABILITY_PERIODIC_CRIT, the spell mods on a health tick's amount); those stay errors in the fight.
 */
export function checkCastable(spell: SpellInfo, triggered: boolean): void {
  // A provision cast (hooks.ts castProvisions, launch): its targets and aura effects are the provision hook's, so only its cast is checked.
  if (castProvisions.has(spell.id)) {
    if (triggered) throw new Error(`spell ${spell.id}: a triggered provision cast is not built`);
    checkChannelCastTime(spell, spell.cast.castTime);
    if (isCritCapable(spell)) checkCritBuilt(spell);
    checkScript(spell);
    procFlagsOf(spell);
    return;
  }
  if (triggered) { checkTriggered(spell); checkTargetFlags(spell); }
  else { checkEffects(spell); checkChannelCastTime(spell, spell.cast.castTime); }
  targetKind(spell);
  for (const e of spell.effects) {
    if (isTriggerEffect(e) && !isAbsentSpell(e.trigger)) launchTriggerNeedsTarget(spell, e);
    // A spec form's aura comes back on the sheet, not as a held aura (FORM_RECASTS, hitTarget): Cat Form 768's empty periodic trigger is
    // the sheet's.
    if (e.effect === EFFECT.APPLY_AURA && e.aura === AURA.PERIODIC_TRIGGER_SPELL && !isSheetStance(spell.id)) periodicTrigger(spell, e);
    if (e.effect === EFFECT.PERSISTENT_AREA_AURA) checkAreaBuilt(spell, e);
    // The smallest and the largest roll (points + 0 … dieSides − 1).
  }
  if (spell.effects.some((e) => AURA_EFFECTS.has(e.effect)) && !isSheetStance(spell.id)) checkAuraBuilt(spell);
  if (isCritCapable(spell)) checkCritBuilt(spell);
  if (spell.effects.some((e) => e.effect === EFFECT.APPLY_AURA)) auraOnCaster(spell);
  checkScript(spell);
  procFlagsOf(spell);
}

/**
 * Unit::CastSpell(target, spell, TRIGGERED_FULL_MASK) (SpellDefines.h l.142–158): no cast time, cost, cooldown or
 * GCD; cast at once (S l.3801–3803) and each target hit at once (handle_immediate S l.4239–4308). A harmful spell
 * rolls hit on each enemy (O l.3750–3835), unless ALWAYS_HIT. No CAST phase procs (S l.4112); HIT and FINISH as any
 * cast, then Spell::finish's RemoveSpellMods (S l.4713–4716).
 * With `notTriggered` (a script's Unit::CastSpell(…, false), Death Strike's heal DK l.1657): an instant without a cost,
 * cooldown or GCD (anything else is an error), cast at once, untriggered: its CAST procs (S l.4106–4145) and the swing
 * reset (S l.4179–4196) as a cast of the runner's. A channel so cast (S7a2 Task 1: spell_pri_penance's 52988 and 53003, PRI l.626–629) is
 * prepared as the runner's own channels: Spell::prepare's CheckCast (S l.3655), then CURRENT_CHANNELED_SPELL (SetCurrentCastedSpell
 * U l.3951–3958) until its first update 1 ms on (S l.3627–3628, l.3810–3812), when the runner's CAST_END launches it (runner.ts). Its caster
 * must be a runner caster with no cast under way (the triggering cast has left its container by then: an error otherwise).
 */
/**
 * Player::NearTeleportTo (P l.1555 on) for the training: the new place at once, no movement, and the stream's teleport event (Demonic Circle:
 * Teleport's script, scripts/warlock.ts; TELEPORT_UNITS, effectHit).
 */
export function nearTeleport(world: World, unit: Unit, pos: { x: number; y: number }, z: number | undefined, facing: number): void {
  unit.pos = { ...pos };
  if (z !== undefined) unit.z = z; else delete unit.z;
  unit.facing = facing;
  unit.move = { kind: "none" };
  emit(world, { e: "teleport", unit: unit.id, pos: { ...pos }, ...(z !== undefined ? { z } : {}), facing });
}

/**
 * Spell::EffectSummonObject (SE l.4787–4861) at the caster's place: the object in the effect's slot (m_ObjectSlot) goes first (a recast of
 * the same spell zeroes its spell id so that its removal keeps the spell's auras, l.4821–4824; another spell's object takes its spell's
 * auras with it, Unit::RemoveGameObject U l.6392–6396); then the new one, the caster's orientation, owned with the spell's id (AddGameObject;
 * no SPELL_ATTR0_COOLDOWN_ON_EVENT spell is built). Its own respawn timer (the spell's duration, l.4851–4852) is not kept: the summon's
 * aura removes it (spell_warl_demonic_circle_summon's HandleRemove, scripts/warlock.ts), as long as it lasts.
 */
function summonObject(world: World, caster: Unit, spell: SpellInfo, e: EffectData, at: number): void {
  const slot = e.effect - 104;
  const objects = (caster.objects ??= []);
  const old = objects.find((o) => o.slot === slot);
  if (old) {
    removeObject(world, caster, old);
    if (old.spell !== spell.id) for (const a of caster.auras.filter((x) => x.spell === old.spell)) removeAuraEntry(world, caster, a, "default", at);
  }
  // TARGET_DEST_CASTER 18 at the caster's place; a trap's TARGET_DEST_CASTER_FRONT 47 before him (traps.ts), its update state with it.
  const front = e.target === DEST_CASTER_FRONT;
  const pos = front ? casterFrontPoint(caster, spell, e) : { ...caster.pos };
  const object = { entry: e.misc, spell: spell.id, slot, pos, ...(caster.z !== undefined ? { z: caster.z } : {}), facing: caster.facing,
    ...(front ? { trap: trapStateAt(world, spell, at) } : {}) };
  objects.push(object);
  emit(world, { e: "object", unit: caster.id, entry: object.entry, spell: spell.id, on: true, pos: { ...object.pos } });
}

/** An owner's object leaves the world (Unit::RemoveGameObject with del, U l.6380–6418 and l.6424–6448): out of its list and its slot. */
export function removeObject(world: World, owner: Unit, object: NonNullable<Unit["objects"]>[number]): void {
  const objects = owner.objects ?? [];
  const at = objects.indexOf(object);
  if (at < 0) return;
  objects.splice(at, 1);
  emit(world, { e: "object", unit: owner.id, entry: object.entry, spell: object.spell, on: false, pos: { ...object.pos } });
}

/**
 * One update of an owner's trap object (traps.ts updateTrap; the runner's W_TRAP at its `next`): the trap's spell cast at the unit it found,
 * for the owner (GO l.892–897: CastSpell with SetOriginalCaster(owner); the owner is the unit caster, S l.8496–8502), and the object out
 * of the world when it is gone.
 */
export function runTrap(world: World, owner: Unit, object: NonNullable<Unit["objects"]>[number], at: number): void {
  const place = { x: object.pos.x, y: object.pos.y, ...(object.z !== undefined ? { z: object.z } : {}) };
  if (updateTrap(world, owner, object, at, (target, id) => castFromObject(world, owner, place, target, id, at)) === "gone") removeObject(world, owner, object);
}

/**
 * GameObject::CastSpell (O l.3291–3314) of a trap object at `place` with its owner as the original caster (GO l.892–897): a Spell whose m_caster
 * is the object, its unit caster for the effect handlers the owner (GetUnitCasterForEffectHandlers S l.8496–8502), its hit roll the owner's
 * (S l.2461). Each shape its own way (objectShape):
 * - "unit" (Freezing Trap Effect 14309, Immolation Trap 49054) and "area" (Explosive Trap Effect 49065): castTriggered for the owner with the
 *   object's place (TriggerOptions.object: the source, the destination and the area check at the object, no unit caster's effect values);
 * - "triggers" (Frost Trap 63487): EffectTriggerSpell (SE l.808–975): HANDLE_LAUNCH first (HandleLaunchPhase S l.8621–8628), the trigger of an
 *   effect at TARGET_DEST_CASTER 18 cast by the object at its destination, the object's place, with the trap's unit as the unit target
 *   (SE l.943–958: SetDst for a trigger with TARGET_FLAG_DEST_LOCATION; m_targets' unit); then HANDLE_LAUNCH_TARGET at the unit, if the hit
 *   roll lands (DoAllEffectOnLaunchTarget S l.8701–8708), the trigger of the effect at 6 that needs the caster (SE l.938–942);
 * - "dest" (Frost Trap Aura 13810, a trigger at the object's place): its persistent area at the destination (objectArea), no unit.
 * The cast's own SPELL_GO names the owner (the stream has no object caster). Not built (traps.ts head): the object cast's procs as a
 * GameObject's (its triggers' casts raise the owner's triggered procs, as castTriggered's), a reflect onto the owner (S l.8704–8706).
 */
export function castFromObject(world: World, owner: Unit, place: Point, target: Unit | null, id: number, at: number): void {
  const spell = spellInfo(id);
  const shape = objectShape(spell);
  if (shape === "unit" || shape === "area") {
    if (shape === "unit" && !target) throw new Error(`spell ${id}: a trap object's unit spell without its unit`);
    castTriggered(world, owner, target, id, at, { originalCaster: owner.id, object: { ...place } });
    return;
  }
  checkScriptCast(id);
  if (shape === "dest") {
    // A dest spell takes no unit (SelectImplicitDestDestTargets S l.1817–1825: TARGET_DEST_DYNOBJ_ENEMY keeps the destination).
    outsideScripts(() => {
      const ctx: CastContext = { spell: id, applied: [], triggered: true, originalCaster: owner.id, object: { ...place }, dest: { ...place } };
      objectArea(world, owner, spell, place, at, ctx);
      emit(world, { e: "spell", unit: owner.id, spell: id, target: null, at: { x: place.x, y: place.y }, ...(place.z !== undefined ? { z: place.z } : {}) });
      removeSpellMods(world, owner, ctx, at);
    });
    return;
  }
  if (!target) throw new Error(`spell ${id}: a trap object's triggers without its unit`);
  outsideScripts(() => {
    const ctx: CastContext = { spell: id, applied: [], triggered: true, originalCaster: owner.id, object: { ...place } };
    for (const e of spell.effects) if (e.target === 18) {
      const trigger = spellInfo(e.trigger);
      if (!(explicitTargetMask(trigger) & TF.DEST_LOCATION)) throw new Error(`spell ${id} effect ${e.i}: a trap object's trigger ${e.trigger} without TARGET_FLAG_DEST_LOCATION (its unit target alone, SE l.951–958) is not built`);
      if (objectShape(trigger) !== "dest") throw new Error(`spell ${id} effect ${e.i}: a trap object's trigger ${e.trigger} at its destination with unit effects is not built`);
      castFromObject(world, owner, place, target, e.trigger, at);
    }
    const result = rollHit(world, unitRng(world, owner), owner, target, spell, ctx);
    emit(world, { e: "spell", unit: owner.id, spell: id, target: target.id });
    // SPELL_MISS_NONE (a block is no miss condition, SpellHitResult O l.3750 on).
    if (result === "hit" || result === "block") for (const e of spell.effects) if (e.target === 6 && launchTriggerNeedsTarget(spell, e)) castFromObject(world, owner, place, target, e.trigger, at);
    removeSpellMods(world, owner, ctx, at);
  });
}

/**
 * A trap object's spell's shape (castFromObject): "unit", every effect at TARGET_UNIT_TARGET_ENEMY 6 alone; "area", Explosive Trap Effect's
 * (isObjectSrcArea); "triggers", Frost Trap's (isObjectTriggers); "dest", every effect a persistent area at TARGET_DEST_DYNOBJ_ENEMY 28 (Frost
 * Trap Aura 13810). Any other is not built.
 */
export function objectShape(spell: SpellInfo): "unit" | "area" | "triggers" | "dest" {
  if (spell.effects.length > 0 && spell.effects.every((e) => e.target === 6 && e.targetB === 0)) return "unit";
  if (isObjectSrcArea(spell)) return "area";
  if (isObjectTriggers(spell)) return "triggers";
  if (spell.effects.length > 0 && spell.effects.every((e) => e.target === 28 && e.targetB === 0 && e.effect === EFFECT.PERSISTENT_AREA_AURA)) return "dest";
  throw new Error(`spell ${spell.id}: a trap object's spell at implicit targets ${spell.effects.map((e) => `${e.target}/${e.targetB}`).join(", ")} is not built`);
}

/**
 * Whether a trap object's spell is built: checkCastable of a triggered cast where castTriggered casts it ("unit", "area"); "triggers": its
 * effects (its triggers are checked as object casts themselves, runner.ts checkKit); "dest": its effects and its area (area.ts checkAreaBuilt).
 */
export function checkObjectCastable(spell: SpellInfo): void {
  const shape = objectShape(spell);
  if (shape === "unit" || shape === "area") { checkCastable(spell, true); return; }
  checkEffects(spell);
  if (scriptNamesOf(spell.id).length) throw new Error(`spell ${spell.id}: a script on a trap object's ${shape} spell is not built`);
  if (shape === "dest") for (const e of spell.effects) checkAreaBuilt(spell, e);
  if (shape === "triggers") for (const e of spell.effects) if (e.target === 6 && !launchTriggerNeedsTarget(spell, e)) throw new Error(`spell ${spell.id} effect ${e.i}: a trap object's trigger at its unit that needs no unit (its LAUNCH cast) is not built`);
  procFlagsOf(spell);
}

/** A trap object's persistent area (EffectPersistentAA SE l.1937–1971): the owner's dynamic object at the destination (area.ts createArea). */
function objectArea(world: World, owner: Unit, spell: SpellInfo, dest: Point, at: number, ctx: CastContext): void {
  const state = casterState(owner);
  if (!state) throw new Error(`spell ${spell.id}: a trap's persistent area of ${owner.name}, who is not a runner caster, is not built`);
  createArea(world, owner, state, spell, dest, at, ctx);
}

/**
 * A persistent area's PERIODIC_TRIGGER_SPELL tick on one unit (HandlePeriodicTriggerSpellAuraTick SAE l.6252–6267): the trigger cast, triggered,
 * by the aura's caster when it needs one (NeedsToBeTriggeredByCaster: an explicit unit target, SI l.1083–1086), at the unit, with the aura as
 * the triggering aura (Frost Trap Aura 13810's 18350, Dummy Trigger: a DUMMY no handler takes). A trigger the unit casts is not built.
 */
function areaTriggerTick(world: World, caster: Unit, target: Unit, area: AreaAura, at: number): void {
  const e = spellInfo(area.spell).effects.find((x) => x.i === area.effect)!;
  const trigger = spellInfo(e.trigger);
  if (!(explicitTargetMask(trigger) & TF.UNIT_MASK)) throw new Error(`area ${area.spell}: a periodic trigger ${e.trigger} cast by the unit in the area (SAE l.6252) is not built`);
  castTriggered(world, caster, target, e.trigger, at, { byAura: { holder: target, held: null, effect: e.i, area } });
}
castHooks.areaTriggerTick = areaTriggerTick;
setTrapTargetCheck((world, spell, u) => checkTargetCreatureType(world, spell, u));

export function castTriggered(world: World, caster: Unit, explicit: Unit | null, id: number, at: number, opts: TriggerOptions = {}): void {
  checkScriptCast(id);
  outsideScripts(() => castTriggeredNow(world, caster, explicit, id, at, opts));
}
function castTriggeredNow(world: World, caster: Unit, explicit: Unit | null, id: number, at: number, opts: TriggerOptions): void {
  const spell = spellInfo(id);
  if (!explicit && (explicitTargetMask(spell) & TF.UNIT_MASK)) explicit = defaultUnitTarget(world, caster, spell);
  // A script's cast that is not triggered goes through Spell::prepare's checks and takes its cost, cooldown and GCD
  // (S l.3564–3826): with any of them, a cast time or a caster aura spell (CheckCast S l.6003, not skipped), it is not built.
  if (opts.notTriggered && (spell.cast.manaCost || spell.cast.runeCost?.some((c, i) => i < 3 && c > 0) || spell.cast.recovery || spell.cast.categoryRecovery || spell.cast.gcd
    || spell.cast.castTime > 0 || spell.cast.casterAuraSpell))
    throw new Error(`spell ${spell.id}: a script's cast that is not triggered, with a cost, cooldown, GCD, cast time or caster aura spell, is not built`);
  if (opts.notTriggered && isChanneled(spell)) { prepareScriptChannel(world, caster, explicit, spell, at, opts); return; }
  checkTriggered(spell);
  if (anyScript(spell, (s) => s.onCast)) throw new Error(`spell ${spell.id}: a triggered cast's OnCast hook is not built`);
  const ctx: CastContext = { spell: id, applied: [], ...(opts.notTriggered ? {} : { triggered: true as const }), ...(opts.triggeredBy !== undefined ? { triggeredBy: opts.triggeredBy } : {}),
    ...(opts.originalCaster !== undefined && opts.originalCaster !== caster.id ? { originalCaster: opts.originalCaster } : {}), ...(opts.channelDest ? { channelDest: opts.channelDest } : {}),
    ...(opts.forcedCrit ? { forcedCrit: true as const } : {}), ...(opts.object ? { object: { ...opts.object } } : {}),
    ...(opts.castItem !== undefined ? { castItem: opts.castItem } : {}), ...(opts.dest ? { dest: { ...opts.dest } } : {}),
    ...(opts.maxTargets !== undefined ? { maxAffectedTargets: opts.maxTargets } : {}) };
  if (opts.dest && targetKind(spell) !== "summon") throw new Error(`spell ${spell.id}: a script's destination for a ${targetKind(spell)} spell is not built`);
  // A scripted CastSpell(unit) supplies the unit's location to a destination-area spell (Seed); without a unit the caster's own (InitExplicitTargets
  // S l.810–822: "or use self"; Intervene's 59667, CastSpell(nullptr), 17 Dec 2026). A trap object's area is at the object (isObjectSrcArea).
  if (targetKind(spell) === "destArea") {
    if (opts.object && !isObjectSrcArea(spell)) throw new Error(`spell ${spell.id}: a destination area from a trap object other than SRC_CASTER's (Explosive Trap Effect's) is not built`);
    const from = opts.object ? null : explicit ?? caster;
    ctx.dest = from ? { ...from.pos, ...(from.z !== undefined ? { z: from.z } : {}) } : { ...opts.object! };
  }
  // Spell::prepare's CheckCast (S l.3655), before the targets are selected.
  if (!checkCast(world, caster, explicit, spell, opts, ctx)) { failTriggered(caster, opts, at); return; }
  const rng = unitRng(world, caster);
  const { units: targets, masks, finished } = selectTargets(world, caster, explicit, spell, ctx);
  // FinishCast(SPELL_FAILED_DONT_REPORT) in the target selection: finished before the launch, nothing sent (S l.4035–4042).
  if (finished) return;
  // PrepareTriggersExecutedOnHit (S l.4047): a triggered cast goes through Spell::_cast too.
  prepareHitTriggers(world, caster, spell, ctx);
  const hits = launchTargets(world, caster, explicit, spell, targets, masks, ctx, rng, at, opts.amounts);
  // SMSG_SPELL_GO after the launch phase (S l.4090–4093), with the cast's unit target: for an area at a target, the
  // explicit target (the destination's unit, which need not be the first unit hit). Its rune list first (runeList).
  runeList(world, caster, spell, ctx, at);
  emit(world, { e: "spell", unit: caster.id, spell: id, target: (isTargetArea(spell) ? explicit : targets[0])?.id ?? null });
  // The CAST phase of a cast that is not triggered (S l.4106–4145); procCast returns for a triggered context anyway.
  if (opts.notTriggered) procCast(world, caster, spell, ctx, hits.some((h) => !h.miss && h.crit), at);
  // A spell with a speed flies, triggered too (Spell::_cast S l.4148–4166: m_delayMoment for any cast; Death Coil's 47632, speed 24,
  // S2c1 Task 12), as launch's missile: its applied mods taken now, its threat, hits and FINISH at the landings (land). Several targets (an area,
  // Shadowmourne's Chaos Bane 71904, 18 Dec 2026) as launch's group: each lands after its own delay (AddUnitTarget S l.2468–2481), the threat
  // at the first landing, the FINISH at the last (Spell::handle_delayed S l.4310–4385). A missile without a target (Chaos Bane with nobody within its
  // 5 yd, 23 Dec 2026): handle_delayed's first call runs the immediate phase, with no target to process next_time stays 0, and the finish phase
  // and finish follow (S l.4326–4372); here the immediate path below, at once rather than at the spell's next update [I], its mods removed
  // after the finish phase's procs rather than at _cast (S l.4161–4163) [I].
  // A model caster's missile waits in its own list (state.ts missilesOf; S7a2 Task 2: Prayer of Mending's visual from a model holder).
  if (spell.cast.speed > 0 && !isChanneled(spell) && hits.length > 0) {
    checkMissileAfterCast(spell);
    removeSpellMods(world, caster, ctx, at);
    const lands = hits.map((hit) => at + travelTime(caster, hit.unit, spell));
    const first = lands.indexOf(Math.min(...lands)), last = lands.lastIndexOf(Math.max(...lands));
    hits.forEach((hit, k) => {
      const group = hits.length > 1 ? { explicit: (explicit ?? hit.unit).id, ...(k === first ? { threat: hits.map((h) => ({ unit: h.unit.id, miss: h.miss })) } : {}), ...(k === last ? { finish: { crit: hits.some((h) => !h.miss && h.crit) } } : {}) } : undefined;
      missilesOf(caster).push({ spell: spell.id, target: hit.unit.id, launched: at, lands: lands[k]!, miss: hit.miss, result: hit.result, damage: hit.damage, heal: hit.heal, crit: hit.crit, ctx,
        ...(hit.beforeTaken !== undefined ? { beforeTaken: hit.beforeTaken } : {}), ...(hit.mask !== undefined ? { mask: hit.mask } : {}), ...(opts.amounts ? { amounts: opts.amounts } : {}), ...(group ? { group } : {}) });
    });
    castLinks(world, caster, spell, takesUnitTarget(spell) ? explicit : null, at);
    return;
  }
  // handle_immediate's _handle_immediate_phase: a triggered cast goes through Spell::_cast as any (S l.4176), its threat first.
  handleThreat(world, caster, spell, hits, ctx);
  // Then its HANDLE_HIT effects (S l.4398–4400): a trap object's persistent area at its destination (EffectPersistentAA SE l.1937–1971 with
  // GetUnitCasterForEffectHandlers, the owner, S l.8496–8502: the dynamic object is the owner's), before the targets (Explosive Trap Effect).
  if (ctx.object && spell.effects.some((e) => e.effect === EFFECT.PERSISTENT_AREA_AURA)) objectArea(world, caster, spell, ctx.dest ?? ctx.object, at, ctx);
  // Its HANDLE_HIT creature summons once per cast, as landAll's (Spell::EffectSummonType SE l.2448–2451; the Mirror Image's 58831, 58833 and
  // 58834 from 58832, 17 Dec 2026).
  for (const e of spell.effects) if (isBuiltSummon(e)) {
    if (!summonHooks.summon) throw new Error(`spell ${spell.id}: a summon without summons.ts (its hook)`);
    summonHooks.summon(world, caster, spell, e, at, explicit, ctx.dest);
  }
  // Spell::EffectSummonPet at HANDLE_HIT (SE l.3371–3483; petSummon.ts): Master of Ghouls' 52150, cast triggered by Raise Dead's script.
  for (const e of spell.effects) if (e.effect === SUMMON_PET_EFFECT) {
    if (!summonHooks.summonPet) throw new Error(`spell ${spell.id}: a SUMMON_PET without petSummon.ts (its hook)`);
    summonHooks.summonPet(world, caster, spell, e, at);
  }
  for (const hit of hits) hitTarget(world, caster, spell, ctx, hit, at, takesUnitTarget(spell) ? explicit : null, opts.amounts);
  comboFinish(world, caster, spell, ctx, hits.some((h) => h.miss && h.unit === explicit), at);
  procFinish(world, caster, spell, ctx, hits.some((h) => !h.miss && h.crit), at);
  removeSpellMods(world, caster, ctx, at);
  // A cast that is not triggered resets the swing timers after handle_immediate as any (IsAutoActionResetSpell, S l.4094,
  // l.4179–4196); a triggered one never does.
  if (opts.notTriggered) { const state = casterState(caster); if (state) resetSwingOnCast(caster, state, spell, ctx, at); }
  runAfterCast(world, caster, spell, targets, at);
  castLinks(world, caster, spell, takesUnitTarget(spell) ? explicit : null, at);
}

/** castTriggered's channel cast not triggered (its doc): Spell::prepare's CheckCast, then the PREPARING state until the first update. */
function prepareScriptChannel(world: World, caster: Unit, explicit: Unit | null, spell: SpellInfo, at: number, opts: TriggerOptions): void {
  checkEffects(spell);
  if (!startsChannel(spell)) throw new Error(`spell ${spell.id}: a script's channel of duration ${spell.cast.duration} is not built`);
  if (targetKind(spell) === "dest") throw new Error(`spell ${spell.id}: a script's channel at a destination is not built`);
  const state = casterState(caster);
  if (!state) throw new Error(`spell ${spell.id}: a script's channel from ${caster.name}, who is not a runner caster, is not built`);
  if (state.casting) throw new Error(`spell ${spell.id}: a script's channel while ${caster.name} casts ${state.casting.spell} (SetCurrentCastedSpell's interrupts) is not built`);
  if (!explicit) throw new Error(`spell ${spell.id}: a script's channel without a target`);
  const ctx: CastContext = { spell: spell.id, applied: [], ...(opts.triggeredBy !== undefined ? { triggeredBy: opts.triggeredBy } : {}),
    ...(opts.originalCaster !== undefined && opts.originalCaster !== caster.id ? { originalCaster: opts.originalCaster } : {}) };
  if (!checkCast(world, caster, explicit, spell, opts, ctx)) return;
  state.casting = { spell: spell.id, target: explicit.id, started: at, ends: at + 1, cost: 0, ctx, channel: "preparing" };
}

/**
 * EventProcessor::CalculateQueueTime (EventProcessor.cpp l.164–167): m_time + delay − m_time % delay, the next multiple
 * of `delay` on the caster's event clock strictly after `at` (0 < wait ≤ delay), as world time. The clock is world
 * time plus the state's eventOffset.
 */
export function queueTime(state: CasterState, delay: number, at: number): number {
  const clock = at + state.eventOffset;
  return at + delay - (((clock % delay) + delay) % delay);
}

/** A cast on the caster's event queue (Unit::m_Events), run by the runner at its exact ms. */
export function queueCast(caster: Unit, item: Queued): void {
  const state = casterState(caster);
  if (!state) throw new Error(`${caster.name} queues spell ${item.spell} but is not a caster (enableCaster)`);
  checkScriptCast(item.spell);
  state.queue.push(item);
}

/**
 * Ferocious Bite's addition (SE l.491–499), a player's: the attack power (GetTotalAttackPowerValue(BASE_ATTACK), a float); multiple = ap / 410
 * + the effect's DamageMultiplier; the energy taken, −ModifyPower(POWER_ENERGY, −30) (up to 30, at most what she has); + int32(energy ×
 * multiple) + int32(CalculatePct(combo points × ap, 7)). The check of SpellVisual[0] 6587 is FB's chain here (firstRankOf 22568): the
 * export carries no visual; another spell of the flag with a SCHOOL_DAMAGE effect is an error.
 */
function ferociousBiteBonus(caster: Unit, spell: SpellInfo, e: EffectData): number {
  if (firstRankOf(spell.id) !== 22568) throw new Error(`spell ${spell.id}: a druid SCHOOL_DAMAGE of flag [0] 0x00800000 other than Ferocious Bite (SE l.491) is not built`);
  if (casterState(caster)?.powerType !== POWER.ENERGY) throw new Error(`spell ${spell.id}: Ferocious Bite's energy out of cat form is not built`);
  const ap = f(totalAttackPower(caster.sheet!));
  const multiple = f(f(ap / 410) + f(e.damageMultiplier ?? 1));
  const energy = Math.min(30, caster.power ?? 0);
  caster.power = (caster.power ?? 0) - energy;
  return Math.trunc(f(energy * multiple)) + Math.trunc(f(f(f(comboPointsOf(caster) * ap) * 7) / 100));
}

/**
 * Incinerate's Immolate bonus (SE l.388–397; Incinerate's flag [1] 0x40 and icon 2128): with AURA_STATE_CONFLAGRATE in the target's
 * UNIT_FIELD_AURASTATE (HasAuraState without a caster, U l.7463–7487: any unit's Immolate or Shadowflame sets it, ModifyAuraState l.7413–7431)
 * and any caster's PERIODIC_DAMAGE of the warlock family with flag [0] 0x4 (GetAuraEffect, an Immolate), damage += damage / 4 (int32).
 */
export function incinerateBonus(target: Unit, value: number): number {
  if (!holdsConflagrateState(target)) return value;
  const immolate = auraEffectsOf(target).some((x) => x.aura === AURA.PERIODIC_DAMAGE && x.family === 5 && ((recordOf(x.spell)?.familyFlags[0] ?? 0) & 0x4) !== 0);
  return immolate ? value + Math.trunc(value / 4) : value;
}

/** Glyph of Conflagrate 56235 (SE l.438–439): Conflagrate leaves the Immolate or Shadowflame on. */
const GLYPH_OF_CONFLAGRATE = 56235;
interface ConflagrateLaunch { direct: number; amounts: Record<number, number> }
/**
 * Conflagrate at LAUNCH_TARGET (SE l.398–441; TargetAuraState AURA_STATE_CONFLAGRATE). Among the target's PERIODIC_DAMAGE aura effects of the
 * warlock family cast by this caster (GetAuraEffectsByType, the auras' order): the first Immolate (flag [0] 0x4) at once, else the last
 * Shadowflame (flag [2] 0x2). With one:
 * - pdamage = SpellDamageBonusTaken(its GetAmount(), DOT, stacks): the tick's amount after the done bonuses (Periodic.amount, SAE l.564),
 *   then damage.ts damageTaken of the aura's spell;
 * - baseTotalTicks = uint8(CalcSpellDuration(the aura's spell) / its effect 0's amplitude): a warlock has no combo points, so its Duration;
 * - damage += int32(CalculatePct(pdamage × ticks, pct_dir)), pct_dir = CalculateSpellDamage(effect + 1) (60, with the caster's mods);
 * - pct_dot = CalculateSpellDamage(effect + 2) / 3 (uint32: the base points 40 of the effect without an Effect, data.ts valueOnly);
 *   EffectBasePoints[1] = CalcBaseValue(CalculatePct(pdamage × ticks, pct_dot)): effect 1's PERIODIC_DAMAGE takes it as its base points;
 * - apply_direct_bonus = false; unless the caster holds Glyph of Conflagrate, RemoveAurasDueToSpell(the aura's id, the caster) (default mode).
 * CalculatePct(uint32 base, uint32 pct) is T(base × float(pct) / 100.0f). Without such an aura nothing changes (the cast's target check needs one).
 */
export function conflagrateLaunch(world: World, caster: Unit, target: Unit, spell: SpellInfo, i: number, rng: Rng, ctx: CastContext, at: number): ConflagrateLaunch | null {
  let found: { aura: Aura; p: Periodic } | null = null;
  for (const aura of target.auras) {
    if (aura.source !== caster.id) continue;
    const r = recordOf(aura.spell);
    if (!r || r.family !== 5) continue;
    const p = [aura.periodic, ...(aura.periodicAlso ?? [])].find((x) => x !== undefined && x.kind === undefined && !x.scripted);
    if (!p) continue;
    if (r.familyFlags[0]! & 0x4) { found = { aura, p }; break; }
    if (r.familyFlags[2]! & 0x2) found = { aura, p };
  }
  if (!found) return null;
  const dot = spellInfo(found.aura.spell);
  const pdamage = damageTaken(caster, target, dot, Math.max(0, found.p.amount), "dot", world.profile) >>> 0;
  const amplitude = dot.effects.find((x) => x.i === 0)?.amplitude;
  if (!amplitude) throw new Error(`spell ${spell.id}: aura ${dot.id} has no amplitude at effect 0 (SE l.430)`);
  const ticks = Math.trunc(dot.cast.duration / amplitude) & 0xff;
  const record = { ...recordOf(spell.id)!, id: spell.id };
  const pctDir = calcValue(caster, record, i + 1, rng, ctx) >>> 0;
  const direct = Math.trunc(f(f(f(pdamage * ticks) * pctDir) / 100)) >>> 0;
  const pctDot = Math.trunc((calcValue(caster, record, i + 2, rng, ctx) >>> 0) / 3);
  const dotBase = Math.trunc(f(f(f(pdamage * ticks) * pctDot) / 100)) >>> 0;
  if (!holds(caster, GLYPH_OF_CONFLAGRATE))
    for (const aura of target.auras.filter((a) => a.spell === found!.aura.spell && a.source === caster.id)) removeAuraEntry(world, target, aura, "default", at);
  return { direct, amounts: { 1: dotBase } };
}

/**
 * Wrath's Improved Insect Swarm (SE l.500–506): the caster's druid DUMMY of icon 1771 at effect 0 (GetDummyAuraEffect) and the target's
 * PERIODIC_DAMAGE of the druid family with flag [0] 0x00200000 (Insect Swarm, any caster): AddPct(damage, its amount), an int32.
 */
function improvedInsectSwarm(caster: Unit, target: Unit, value: number): number {
  const talent = auraEffectsOf(caster).find((x) => x.aura === AURA.DUMMY && x.i === 0 && x.family === 7 && recordOf(x.spell)?.icon === 1771);
  if (!talent) return value;
  const swarm = auraEffectsOf(target).some((x) => x.aura === AURA.PERIODIC_DAMAGE && x.family === 7 && ((recordOf(x.spell)?.familyFlags[0] ?? 0) & 0x00200000) !== 0);
  return swarm ? addPct(value, talent.amount, true) : value;
}

/**
 * EffectEnergizePct of POWER_HAPPINESS (SE l.2087–2121; 17 Dec 2026, the Glyph of Mend Pet's 57894 at the hunter's wolf): a living target
 * (l.2098), not a player (l.2112 asks a player's active power only); GetMaxPower(POWER_HAPPINESS) is GetCreatePowers' 1050000 for a hunter pet
 * and 0 for any other unit (U l.12200–12201: nothing, l.2116); the gain uint32 CalculatePct(1050000, amount) (l.2119) through EnergizeBySpell
 * (U l.8196–8206): ModifyPower, the log (the `power` event) and the assist threat of half the gain. The pet's happiness is held at its maximum
 * (the trained pet is always happy, petSheet.ts) [I]: ModifyPower changes nothing and sends no update.
 */
function energizeHappinessPct(world: World, caster: Unit, unit: Unit, spell: SpellInfo, value: number): void {
  if (!unit.alive) return;
  if (unit.kind === "player") throw new Error(`spell ${spell.id}: a happiness energize of a player (SE l.2112) is not built`);
  if (unit.kind !== "pet" || casterState(unit)?.powerType !== POWER.FOCUS) return;
  const gain = Math.trunc(f(f(1050000 * value) / 100));
  emit(world, { e: "power", source: caster.id, unit: unit.id, spell: spell.id, amount: gain });
  forwardAssistThreat(world, caster, unit, f(gain / 2), spell);
}

/** Eviscerate's addition (SE l.558–572): int32(attack power × combo points × 0.07f) for a player, + combo × 40 with aura 37169. */
/** Deadly Poison's family flags (0x10000, 0, 0) as Envenom looks it up (SE l.525); Master Poisoner's SpellIconID (l.538). */
const DEADLY_POISON_FLAG = 0x00010000, MASTER_POISONER_ICON = 1960;
/** SPELL_AURA_MOD_AURA_DURATION_BY_DISPEL_NOT_STACK 246 (SpellAuraDefines.h). */
const MOD_AURA_DURATION_BY_DISPEL_NOT_STACK = 246;
/**
 * Envenom in Spell::EffectSchoolDMG (SE l.515–556; the Assassination Rogue, 17 Dec 2026), for a player caster with combo points
 * (GetComboPoints: the points on any target, as the 3.3.5 player holds them): the caster's own PERIODIC_DAMAGE aura of the rogue family with
 * Deadly Poison's flag [0] 0x10000 on the target (GetAuraEffect(…, 0x00010000, 0, 0, caster): the first held); none leaves the damage as it is
 * (one dose's worth, the 37169 bonus aside). With it: doses = min(its stacks, the points); Master Poisoner (the caster's
 * MOD_AURA_DURATION_BY_DISPEL_NOT_STACK of the rogue family with SpellIconID 1960, the first such effect) rolls roll_chance_i(its effect 2's
 * CalcValue) to keep the doses; otherwise each dose is taken (RemoveAuraFromStack of that spell and caster, one a time); damage × doses +
 * int32(the main hand's attack power × 0.09f × the points). The Eviscerate and Envenom set bonus 37169 adds 40 a point (l.558–560).
 */
function envenomDamage(world: World, caster: Unit, target: Unit, value: number, rng: Rng, at: number): number {
  if (caster.kind !== "player") return value;
  const combo = comboPointsOf(caster);
  if (!combo) return value;
  let damage = value;
  const poison = target.auras.find((a) => {
    if (a.source !== caster.id) return false;
    const r = recordOf(a.spell);
    return !!r && r.family === 8 && (r.familyFlags[0]! & DEADLY_POISON_FLAG) !== 0 && r.effects.some((x) => AURA_EFFECTS.has(x.effect) && x.aura === AURA.PERIODIC_DAMAGE);
  });
  if (poison) {
    const doses = Math.min(poison.stacks ?? 1, combo);
    let consume = true;
    const masterPoisoner = auraEffectsOfType(caster, MOD_AURA_DURATION_BY_DISPEL_NOT_STACK).find((x) => x.family === 8 && recordOf(x.spell)?.icon === MASTER_POISONER_ICON);
    if (masterPoisoner) {
      const chance = plainValue(masterPoisoner.spell, 2);
      if (chance > range(rng, 0, 99)) consume = false;
    }
    if (consume) for (let k = 0; k < doses; k++) {
      const held = target.auras.find((a) => a.spell === poison.spell && a.source === caster.id);
      if (held) reduceStacks(world, target, held, 1, at, "default");
    }
    damage *= doses;
    damage += Math.trunc(f(f(f(totalAttackPower(caster.sheet!)) * f(0.09)) * combo));
  }
  if (caster.auras.some((a) => a.spell === 37169)) damage += combo * 40;
  return damage;
}

function eviscerateBonus(caster: Unit): number {
  const combo = caster.kind === "player" ? comboPointsOf(caster) : 0;
  if (!combo) return 0;
  const ap = f(totalAttackPower(caster.sheet!));
  let add = Math.trunc(f(f(ap * combo) * f(0.07)));
  if (caster.auras.some((a) => a.spell === 37169)) add += combo * 40;
  return add;
}
