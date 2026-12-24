// What a caster can cast at a moment (stage S1c): the checks of Spell::prepare and Spell::CheckCast that the runner builds,
// as one pure function, so that the runner (runner.ts startCast) and the rotation's decide() (through view.ts, the caster's
// view) ask the same question. A refused intent no longer costs the decider a step: decide() never picks one.
//
// The order is AzerothCore's: first Spell::prepare's cast in progress (IsNonMeleeSpellCast, SPELL_FAILED_SPELL_IN_PROGRESS,
// S l.3636–3642, before CheckCast); then Spell::CheckCast(true) (S l.5873–6262): the caster's death (S l.5876–5878), the
// spell's cooldown (S l.5901), the GCD (S l.5924), the form (CheckShapeshift, S l.5943–5967), the caster aura spell (S l.6003–6004), the explicit target (CheckExplicitTarget and CheckTarget, S
// l.6097–6113), the range (S l.6252), the power (CheckPower, S l.6258), the dispel's target (S l.6289–6330); then Spell::prepare's moving check, after the cast
// time (S l.3688–3698). The minimum range (CheckRange S l.7413–7421, cast.ts tooClose) after the maximum (S8a1 Task 5).
// Not built, as in the runner: line of sight, facing.

import { sightHooks } from "../hooks.ts";
import type { Unit, World } from "../types.ts";
import { comboPointsOf, needsComboPoints } from "./combo.ts";
import { unitDef } from "../units.ts";
import { pace } from "../movement.ts";
import type { Point, Vec } from "../geometry.ts";
import { AURA_EFFECTS, AURA_STATE, formFlagsOf, hasAttr, isNextMeleeSpell, POWER, PREVENTION, recordOf, spellInfo, type SpellInfo } from "./data.ts";
import { scriptCheckCast } from "./scriptCalls.ts";
import { appliedEffects, applyModF, auraEffectsOfType, controlStateOf, isAffected, OP, type CastContext } from "./mods.ts";
import { castTimeOf, powerCostOf } from "./damage.ts";
import { checkItems, potionHeld } from "./items.ts";
import { casterState, type CasterState } from "./state.ts";
import { checkRuneCost, inCombatAt } from "./runes.ts";
import { keptOf } from "./power.ts";
import { checkShapeshiftWith } from "./shapeshift.ts";
import { checkChannelCastTime, checkEffects, checkTargetCreatureType, explicitTargetMask, hasBleedingState, hasDeadlyPoisonState, hasHealthless20State, hasDefenseState, hasJudgementState, hasSwiftmendState, inRange, isChanneled, isMoving, takesUnitTarget, tooClose, hasConflagrateState } from "./cast.ts";
import { isEnemyOf, isInRaidWith, isValidAssistTarget } from "./friendly.ts";
import { isResurrection, raisable } from "./resurrect.ts";
import { pointDistSq } from "./area.ts";
import { hasInArc } from "./meleeTable.ts";
import { hasFrozenState } from "./frozen.ts";
import { AURA_STATE_FAERIE_FIRE, hasFaerieFireState, hasStealthAura, heldForm } from "./stealth.ts";
import { holds } from "./scripts/common.ts";
import { nothingToDispel } from "./dispel.ts";
import { bossOf } from "../bosses/index.ts";
import { chargeCheck } from "./charge.ts";
import { isPacified, isSilenced, stunBeyond } from "../creature.ts";

/** MECHANIC_FEAR 5, SLEEP 10, STUN 12, FREEZE 13, HORROR 24, SAPPED 30 (SharedDefines.h l.1318–1343). */
const MECHANIC = { FEAR: 5, SLEEP: 10, STUN: 12, FREEZE: 13, HORROR: 24, SAPPED: 30 } as const;

const f = Math.fround;

/**
 * What the caster wants to cast next. `dest`: a ground point in the plane for a spell cast at a destination (Targets
 * TARGET_FLAG_DEST_LOCATION 0x40: Death and Decay), whose height is the room's floor there (planCast); without it, the
 * target unit's position.
 */
export interface Intent { spell: number; target: number; dest?: Vec }

/**
 * Why a cast cannot begin now, in the order canCast asks. "runes", "runicPower" and "power" are one result on the server,
 * SPELL_FAILED_NO_POWER (CheckRuneCost S l.5658–5659, CheckPower S l.7486–7488); the client words it by the spell's power
 * type (ERR_OUT_OF_RUNES, ERR_OUT_OF_RUNIC_POWER, ERR_OUT_OF_MANA, GlobalStrings.lua), and our codes follow that split.
 */
export type CastRefusal = "casting" | "dead" | "cooldown" | "gcd" | "shapeshift" | "aura" | "target" | "items" | "range" | "tooClose" | "runes" | "runicPower" | "rage" | "energy" | "combo" | "power" | "health" | "dispel" | "moving" | "facing" | "behind" | "sight";

/**
 * The runners' spells with SPELL_ATTR0_CU_REQ_CASTER_BEHIND_TARGET 0x00020000 (SpellInfo.h l.194) in spell_custom_attr (read 11 Dec 2026; the
 * table is not exported): Shred 48572. CheckCast refuses one at a target that has the caster in its front half (S l.6117–6119:
 * SPELL_FAILED_NOT_BEHIND).
 */
const REQ_CASTER_BEHIND_TARGET: ReadonlySet<number> = new Set([48572,
  // The Combat Rogue's (spell_custom_attr 0x20000, read 17 Dec 2026): Backstab 48657, Garrote 48676, Ambush 48691.
  48657, 48676, 48691]);
/** Whether nothing the boss module knows of stands between the two (BossModule.inSight). */
const inSight = (world: World, a: Unit, b: Unit): boolean => a === b || world.boss === undefined || (sightHooks[world.boss]?.(world, a, b) ?? true);
/** SPELL_AURA_ALLOW_ONLY_ABILITY (SpellAuraDefines.h l.326). */
const ALLOW_ONLY_ABILITY = 263;
/**
 * The runners' spells with SPELL_ATTR0_CU_REQ_TARGET_FACING_CASTER 0x00010000 (SpellInfo.h l.193) in spell_custom_attr (read 17 Dec 2026):
 * Gouge 1776. CheckCast refuses one at a target that does not have the caster in its front half (S l.6121–6123: SPELL_FAILED_NOT_INFRONT).
 */
const REQ_TARGET_FACING_CASTER: ReadonlySet<number> = new Set([1776]);
/** SPELL_ATTR0_ONLY_STEALTHED, SPELL_ATTR0_NOT_IN_COMBAT_ONLY_PEACEFUL, SPELL_ATTR1_ONLY_PEACEFUL_TARGETS (SharedDefines.h l.387, l.398, l.415). */
const ONLY_STEALTHED = { ex: 0, bit: 0x00020000 }, NOT_IN_COMBAT_ONLY_PEACEFUL = { ex: 0, bit: 0x10000000 }, ONLY_PEACEFUL_TARGETS = { ex: 1, bit: 0x00000100 }, EXCLUDE_CASTER = { ex: 1, bit: 0x00080000 };

/** DISPEL_ENRAGE (SharedDefines.h DispelType). */
const DISPEL_ENRAGE = 9;

/**
 * Unit::HasAuraState(AURA_STATE_ENRAGE, spell, caster) for the caster's own spell (U l.7463–7487; 17 Dec 2026): a held
 * SPELL_AURA_ABILITY_IGNORE_AURASTATE affecting the spell answers yes (l.7469–7472); AURA_STATE_ENRAGE is not per caster, so the flag:
 * set while the unit holds an aura whose spell's aura state is AURA_STATE_ENRAGE (Unit::_ApplyAura's ModifyAuraState U l.4548–4549), which
 * SpellInfo::LoadAuraState gives a spell of DISPEL_ENRAGE (SI l.2033–2035) that no earlier rule there claims (a seal, Immolate, Faerie
 * Fire, Victorious, Regrowth/Rejuvenation, Deadly Poison: none of them is of DISPEL_ENRAGE). The warriors' Bloodrage 29131, Berserker
 * Rage 18499, Death Wish 12292 and the Enrage talent's buffs are.
 */
export function hasEnrageState(caster: Unit, spell: SpellInfo): boolean {
  if (auraEffectsOfType(caster, ABILITY_IGNORE_AURASTATE).some((e) => isAffected(spell, e.family, e.classMask))) return true;
  return caster.auras.some((a) => recordOf(a.spell)?.dispel === DISPEL_ENRAGE);
}

/** The refusals that are SPELL_FAILED_NO_POWER on the server (AttackerStateUpdate swings white on it, U l.2828–2832). */
export const NO_POWER: ReadonlySet<CastRefusal> = new Set(["runes", "runicPower", "rage", "energy", "power"]);

/**
 * A cast that may begin: its spell, its target (the caster for a self spell), its context, cost, cast time, whether it
 * channels, and its destination with its height (a spell cast at a ground point).
 */
export interface CastPlan { spell: SpellInfo; target: Unit; ctx: CastContext; cost: number; time: number; channel: boolean; dest?: Point }

/** TARGET_FLAG_DEST_LOCATION (SpellInfo.h l.52). */
const DEST_LOCATION = 0x40;
/** TARGET_FLAG_UNIT_ENEMY 0x80, TARGET_FLAG_UNIT_ALLY 0x100 (SpellInfo.h l.54–55). */
const UNIT_ENEMY = 0x80, UNIT_ALLY = 0x100;
/** TARGET_FLAG_UNIT_RAID (SpellInfo.h l.48): TARGET_UNIT_TARGET_RAID 57's (S7a2 Task 2: Prayer of Mending). */
const UNIT_RAID = 0x4;
/** LEEWAY_BONUS_RANGE (ObjectDefines.h l.51). */
const LEEWAY_BONUS_RANGE = f(2.66);

/**
 * WorldObject::GetLeewayBonusRadius (O l.1791–1812): for a player that jumps or falls, or whose speed (its jump's, else its
 * walk or run speed) is above LEEWAY_MIN_MOVE_SPEED 4.97, LEEWAY_BONUS_RANGE 2.66; else 0. AzerothCore asks no movement
 * flag: a running player standing still has it (run speed 7). A slowed player's run speed is movement.ts's (its runSpeed times
 * its pace, Unit::UpdateSpeed's strongest slow; charmed runners Task 11: Cone of Cold's −50 % gives 3.5, no leeway) [I: the float
 * steps of UpdateSpeed are not followed]. A player in a knockback's flight (movement.ts jumpTo) has it: MOVEMENTFLAG_FALLING, l.1797–1798. A
 * unit that is not a player has none.
 */
export function leewayRadius(unit: Unit): number {
  if (unit.kind !== "player") return 0;
  if (unit.move.kind === "point" && unit.move.jump) return LEEWAY_BONUS_RANGE;
  return f(unit.runSpeed * pace(unit)) > LEEWAY_MIN_MOVE_SPEED ? LEEWAY_BONUS_RANGE : 0;
}
/** LEEWAY_MIN_MOVE_SPEED (ObjectDefines.h l.50). */
const LEEWAY_MIN_MOVE_SPEED = f(4.97);

/**
 * CheckRange's destination part (S l.7433–7439): IsWithinDist3d(the point, the maximum range + GetLeewayBonusRadius), which
 * adds the caster's object size, its combat reach (O l.1359–1362, l.2904–2907): the exact distance² below that sum²,
 * strictly (Position::IsInDist). The maximum is GetSpellMaxRangeForTarget without a unit target (O l.3974–3986: the friendly
 * maximum when the two differ: SpellInfo::GetMaxRange(true), the export's rangeFriendly since S8a1; Volley's range index 35 is 35 yd both,
 * S8a2 Task 13) with
 * SPELLMOD_RANGE; strict at prepare's CheckCast, not strict at the cast bar's end (S l.3990–4000): then the maximum takes 10 %, at most
 * 3 yd, unless its range is SPELL_RANGE_MELEE (S l.7377–7379; Flamestrike 42926, charmed runners Task 11).
 * In 3D (IsInDist: GetExactDistSq) when the room has a floor (area.ts pointDistSq). The destination's minimum range (S l.7436–7437) is
 * none of the built spells' (an error for one with a minimum).
 */
export function destInRange(caster: Unit, spell: SpellInfo, dest: Point, ctx: CastContext, strict = true): boolean {
  // GetSpellMaxRangeForTarget(nullptr) (O l.3974–3986): the one maximum when both are equal, else the friendly one.
  let max = applyModF(caster, spell, OP.RANGE, spell.cast.range === spell.cast.rangeFriendly ? spell.cast.range : spell.cast.rangeFriendly, ctx);
  if (!strict && !(spell.cast.rangeFlags & 1)) max = f(max + Math.min(3, f(max * f(0.1))));
  if ((spell.cast.minRange ?? 0) > 0 || (spell.cast.minRangeFriendly ?? 0) > 0) throw new Error(`spell ${spell.id}: a destination spell's minimum range (S l.7436–7437) is not built`);
  const reach = f(f(f(max) + leewayRadius(caster)) + f(caster.combatReach));
  return pointDistSq(dest, caster.pos, caster.z, `spell ${spell.id}'s destination and ${caster.name}`) < f(reach * reach);
}

/**
 * The destination's height, as a ground-targeted cast has it:
 * - at a unit (no point given): InitExplicitTargets' SetDst(*target) (S l.810–822), the unit's position with its height;
 * - at a point in the plane: the room's floor there (RoomDef.ground, searched down from its probe height, as
 *   scenario.ts places everyone: the client puts a ground target on the surface under the cursor); a flat room (no floor)
 *   gives none, as its units have none. A point off the room's floor has no surface here: an error.
 */
export function destOf(world: World, spell: SpellInfo, point: Vec, unit: Unit | undefined): Point {
  if (unit) return { x: unit.pos.x, y: unit.pos.y, ...(unit.z !== undefined ? { z: unit.z } : {}) };
  const room = world.boss === undefined ? undefined : bossOf(world.boss).room;
  if (!room?.ground) return { x: point.x, y: point.y };
  const z = room.ground(point.x, point.y, room.probe);
  if (z === undefined) throw new Error(`spell ${spell.id}: the destination (${point.x}, ${point.y}) is off the room's floor; a ground point without a surface is not built`);
  return { x: point.x, y: point.y, z };
}

/** SPELL_INTERRUPT_FLAG_MOVEMENT (SpellDefines.h l.34), SPELL_ATTR5_ALLOW_ACTION_DURING_CHANNEL (SD l.555). */
const INTERRUPT_MOVEMENT = 0x1, ALLOW_ACTION_DURING_CHANNEL = { ex: 5, bit: 0x00000001 };

/** SPELL_AURA_MOD_IGNORE_SHAPESHIFT 275 (SpellAuraDefines.h l.338). */
const MOD_IGNORE_SHAPESHIFT = 275;
/** SPELL_AURA_ABILITY_IGNORE_AURASTATE 262 (SpellAuraDefines.h). */
const ABILITY_IGNORE_AURASTATE = 262;

/**
 * SpellInfo::CheckShapeshift (SI l.1468–1520) for the caster's form (Sheet.form, 0 for none): null, or "shapeshift" for both
 * SPELL_FAILED_NOT_SHAPESHIFT and SPELL_FAILED_ONLY_SHAPESHIFT (one refusal; the HUD's line words it as NOT_SHAPESHIFT, actionBar.ts):
 * StancesNot holding the form fails (l.1477–1478), Stances holding it passes (l.1480–1481); a form without SHAPESHIFT_FLAG_STANCE acts
 * as shifted (l.1489–1494): SPELL_ATTR0_NOT_SHAPESHIFTED or other Stances fail (l.1496–1502); a stance or no form fails on Stances without
 * SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED (l.1503–1508); a form with CAN_ONLY_CAST_SHAPESHIFT_SPELLS fails a spell whose Stances leave
 * it out (l.1514–1518). The talent-learned exception (l.1471–1473) is a talent with LEARN_SPELL, which nobody casts. Tree of Life's
 * flags1 2257 hold SHAPESHIFT_FLAG_STANCE: no kit spell is refused in it.
 */
export function checkShapeshift(spell: SpellInfo, form: number): "shapeshift" | null {
  // The body is spells/shapeshift.ts's (one check with tools/character-data.ts's provider table, stage S5a1). formFlagsOf throws for a
  // form no spec takes, so it is read only for a form the Stances masks leave undecided, as before.
  const mask = form ? 1 << (form - 1) : 0;
  if (mask & spell.stancesNot) return "shapeshift";
  if (mask & spell.stances) return null;
  return checkShapeshiftWith({ stances: spell.stances, stancesNot: spell.stancesNot, attributes: spell.attributes, attributesEx: spell.cast.attributesEx }, form, form ? formFlagsOf(form) : 0);
}

/**
 * The SpellCastResult behind a refusal word that stands for several (S7c2 Task 2), written by planCast at the check that refused:
 * CheckCast's ExcludeCasterAuraSpell (S l.6005–6006: SPELL_FAILED_CASTER_AURASTATE), CheckTarget's ExcludeTargetAuraSpell (SI
 * l.1860–1861: SPELL_FAILED_TARGET_AURASTATE), and a script's CheckCast: its ScriptRefusal's result (hooks.ts), or for a plain word the
 * result the script declares for it (SpellScript.checkCastResults: Power Word: Shield's AURA_BOUNCED, PRI l.757; Divine Protection's and
 * Lay on Hands' TARGET_AURASTATE). Only the client's request path asks for it (spellQueue.ts, castFailed's `result`); the word, which the
 * bots' decisions and golden read, does not change, and the HUD maps every other word (actionBar.ts SERVER_ERROR, [Fable, 30 Nov 2026,
 * decision 3]). Plain serialisable data [Fable, 6 Dec 2026, Q1].
 */
export interface RefusalDetail { result?: string }

/** A refusal with its named result (RefusalDetail). */
function said(detail: RefusalDetail | undefined, refusal: CastRefusal, result: string): CastRefusal {
  if (detail) detail.result = result;
  return refusal;
}

/**
 * Options of a castability ask (combo trainer T1, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The advisor"):
 * `ignoreOwnCast` takes the caster's cast under way as finished, so the advisor can ask what may begin once he is free (its cost
 * is not yet paid then [I]). Off by default: every caller of before is unchanged.
 */
export interface CastOptions { ignoreOwnCast?: true }

/**
 * InitExplicitTargets' choice for a player's cast sent without a unit (-1) whose explicit mask takes one (S l.785–806): the selection when
 * CheckExplicitTarget accepts it (targetFits), else the caster for a raid, party or ally spell, else none. The client sends none where its
 * press mask is 0 (clientInput.ts clientCastTarget): Summon Gargoyle 49206, whose EffectImplicitTargetA[0] is 44 and effect 1 is at 6.
 * For a client's request only (spellQueue.ts prepare): a bot's -1 asks planCast for no target at all (view.ts).
 */
const UNIT_PARTY = 0x8; // TARGET_FLAG_UNIT_PARTY (SpellInfo.h l.49)
export function serverTarget(world: World, caster: Unit, intent: Intent): Intent {
  const spell = spellInfo(intent.spell);
  if (intent.target !== -1 || !takesUnitTarget(spell)) return intent;
  const selected = caster.target === null || caster.target === undefined ? undefined : world.units[caster.target];
  if (selected && targetFits(world, caster, spell, selected)) return { ...intent, target: selected.id };
  return explicitTargetMask(spell) & (UNIT_RAID | UNIT_PARTY | UNIT_ALLY) ? { ...intent, target: caster.id } : intent;
}

/**
 * The cast as Spell::prepare would begin it at `at` (S l.3564–3826), or why it cannot. The context is the cast's own: the
 * range, the cost (S l.3650) and the cast time (S l.3684) take their spell modifiers in it, in that order, as the runner
 * did. Nothing in the world changes. A spell with an effect the runner does not build, a channel with a cast time and a
 * target without a unit definition are errors, never refusals. `detail`, when given, receives the SpellCastResult of a refusal whose word
 * stands for several (RefusalDetail, S7c2).
 */
export function planCast(world: World, caster: Unit, intent: Intent, at: number, detail?: RefusalDetail, opts: CastOptions = {}): CastPlan | CastRefusal {
  const state = casterState(caster);
  if (!state) throw new Error(`${caster.name} asks to cast spell ${intent.spell} but is not a caster (enableCaster)`);
  const spell = spellInfo(intent.spell);
  checkEffects(spell);
  // InitExplicitTargets (S l.773–783): a spell without a unit in its explicit target mask (a self channel) drops the
  // unit target; its effects take the caster, and the target checks below do not run.
  const unitTarget = takesUnitTarget(spell);
  const target = unitTarget ? world.units[intent.target] : caster;
  // TARGET_FLAG_UNIT_ALLY (SpellInfo.h l.53): a friendly spell's target is a raid player (friendly.ts); a hostile one's needs a unit
  // definition (isAttackable). A spell that takes both an enemy and an ally is none of the kits'.
  const mask = explicitTargetMask(spell);
  const ally = unitTarget && (mask & UNIT_ALLY) !== 0;
  if (ally && mask & UNIT_ENEMY) throw new Error(`spell ${spell.id}: an explicit target of both TARGET_FLAG_UNIT_ENEMY and _ALLY (CheckExplicitTarget SI l.1884–1900) is not built`);
  // Without a unit definition isAttackable cannot answer, and the caster would retry for ever.
  // A spell of TARGET_FLAG_UNIT alone at a player (Wild Growth) is targetFits's: a player has no unit definition, and none is needed.
  // A raid spell (TARGET_FLAG_UNIT_RAID) takes a raid member, a player or a pet (S8a2 Task 11: Misdirection at the hunter's pet): no unit
  // definition is needed either.
  const raid = unitTarget && (mask & UNIT_RAID) !== 0 && (mask & UNIT_ENEMY) === 0;
  // A player target needs no unit definition: isEnemyOf answers for him (charmed runners Task 5); nor does a player's pet (13 Dec 2026:
  // a healer bot's Penance at the felhunter; mod-playerbots heals the members' pets, PB Ai/Base/Value/PartyMemberToHeal.cpp l.108–118),
  // of the raid's side for isEnemyOf (friendly.ts raidSide).
  // A raid shaman's totem (20 Dec 2026: a pet or a human's hostile spell at it) needs none either: it has its owner's faction (Minion::InitStats,
  // TemporarySummon.cpp l.371–376), so targetFits refuses a hostile spell at it (isEnemyOf: not an enemy).
  if (unitTarget && !ally && !raid && target?.alive && !isInRaidWith(target, target) && target.kind !== "totem" && !unitDef(world, target)) throw new Error(`${caster.name} casts ${spell.id} at ${target.name} (kind "${target.kind}"), which has no unit definition: the world has no boss module (world.boss ${world.boss ?? "unset"}) or the target is a player`);
  if (state.casting && !opts.ignoreOwnCast) return "casting";
  if (!caster.alive) return "dead";
  // CheckCast's PLAYER_ALLOW_ONLY_ABILITY (S l.5896–5899): SPELL_FAILED_SPELL_IN_PROGRESS for a player's untriggered cast other than a next-swing
  // spell, after the death check and before the cooldown. A held SPELL_AURA_ALLOW_ONLY_ABILITY 263 sets the flag (HandleAuraAllowOnlyAbility
  // SAE l.3234–3253): Killing Spree 51690's effect 2 (the Combat Rogue, 17 Dec 2026), for its 2 s.
  if (caster.kind === "player" && auraEffectsOfType(caster, ALLOW_ONLY_ABILITY).length > 0 && !isNextMeleeSpell(spell)) return "casting";
  if ((state.cooldowns[spell.id] ?? 0) > at || potionHeld(caster, spell.id)) return "cooldown";
  if ((state.gcd[spell.cast.gcdCategory] ?? 0) > at) return "gcd";
  // CheckCast's form check (S l.5943–5967: strict, untriggered, after the cooldown and the GCD, before the caster aura spell), for a
  // player's form (its sheet's). A held SPELL_AURA_MOD_IGNORE_SHAPESHIFT affecting the spell skips it (l.5948–5955; 17 Dec 2026: Warbringer
  // 57499's effect 1 for the protection warrior's Charge, Intercept and Intervene in any stance).
  if (caster.sheet) {
    const ignore = auraEffectsOfType(caster, MOD_IGNORE_SHAPESHIFT).some((e) => isAffected(spell, e.family, e.classMask));
    // The form is the held MOD_SHAPESHIFT aura's (Stealth's FORM_STEALTH, stealth.ts heldForm), else the sheet's.
    if (!ignore && checkShapeshift(spell, heldForm(caster))) return "shapeshift";
    // SPELL_ATTR0_ONLY_STEALTHED without a stealth aura (S l.5965–5966: SPELL_FAILED_ONLY_STEALTHED; Cheap Shot, Ambush, Garrote, Sap), inside
    // checkForm as the form's check: the ignore aura skips it too (Shadow Dance 51713, 17 Dec 2026).
    if (!ignore && hasAttr(spell, ONLY_STEALTHED) && !hasStealthAura(caster)) return said(detail, "shapeshift", "SPELL_FAILED_ONLY_STEALTHED");
  }
  // CheckCast's caster aura state (S l.5994–5998: SPELL_FAILED_CASTER_AURASTATE), then its caster aura spell (S l.6003–6006), after the
  // cooldown and GCD checks of l.5901 and l.5924; the runner's casts here are not triggered (TRIGGERED_IGNORE_CASTER_AURASTATE, l.5993).
  // The judgements need a seal (AURA_STATE_JUDGEMENT, S6a Task 4).
  if (spell.cast.auraStates?.[0] === AURA_STATE.JUDGEMENT && !hasJudgementState(caster, spell)) return "aura";
  // Revenge needs a dodge, parry or block in the last 5 s (AURA_STATE_DEFENSE, cast.ts hasDefenseState; the warriors, 11 Dec 2026).
  if (spell.cast.auraStates?.[0] === AURA_STATE.DEFENSE && !hasDefenseState(caster, spell, at)) return "aura";
  // Enraged Regeneration needs an enrage (AURA_STATE_ENRAGE, hasEnrageState; 17 Dec 2026).
  if (spell.cast.auraStates?.[0] === AURA_STATE.ENRAGE && !hasEnrageState(caster, spell)) return said(detail, "aura", "SPELL_FAILED_CASTER_AURASTATE");
  // Stealth's CasterAuraStateNot AURA_STATE_FAERIE_FIRE (S l.5999–6000; stealth.ts hasFaerieFireState).
  if (spell.cast.auraStates?.[2] === AURA_STATE_FAERIE_FIRE && hasFaerieFireState(caster)) return said(detail, "aura", "SPELL_FAILED_CASTER_AURASTATE");
  if (spell.cast.casterAuraSpell && !holds(caster, spell.cast.casterAuraSpell)) return "aura";
  // Its ExcludeCasterAuraSpell (S l.6005–6006: SPELL_FAILED_CASTER_AURASTATE; S7a1 Task 3): Divine Protection 498 under 61988. Both read
  // GetSpellIdForDifficulty's id, the id itself for these player spells (no spelldifficulty_dbc row, read 6 Dec 2026).
  if (spell.cast.excludeCasterAuraSpell && holds(caster, spell.cast.excludeCasterAuraSpell)) return said(detail, "aura", "SPELL_FAILED_CASTER_AURASTATE");
  // !CanBeUsedInCombat while in combat (S l.6008–6009: SPELL_FAILED_AFFECTING_COMBAT; SI l.1277–1280: SPELL_ATTR0_NOT_IN_COMBAT_ONLY_PEACEFUL,
  // Stealth 1784, Charge 11578). A unit's combat is the world's fight (runes.ts inCombatAt). A held SPELL_AURA_ABILITY_IGNORE_AURASTATE of misc 1
  // affecting the spell lifts it (reqCombat false, l.5978–5989): Warbringer 57499's effect 0 for the protection warrior's Charge (17 Dec 2026).
  if (hasAttr(spell, NOT_IN_COMBAT_ONLY_PEACEFUL) && inCombatAt(world, at)
    && !auraEffectsOfType(caster, ABILITY_IGNORE_AURASTATE).some((e) => e.misc === 1 && isAffected(spell, e.family, e.classMask))) return said(detail, "aura", "SPELL_FAILED_AFFECTING_COMBAT");
  // CheckExplicitTarget (SI l.1884–1900): an enemy for an enemy spell, an assist target for an ally spell; CheckTarget's death (SI l.1806).
  // A resurrection takes a dead player only (resurrect.ts; at a living one the client refuses the press, SPELL_FAILED_TARGET_NOT_DEAD).
  if (!target || (isResurrection(spell) ? !raisable(target) : !target.alive)) return "target";
  // SPELL_ATTR1_EXCLUDE_CASTER at herself (SI l.1679–1680: SPELL_FAILED_BAD_TARGETS): Vigilance, Hand of Sacrifice, Misdirection, Focus Magic.
  if (unitTarget && target === caster && hasAttr(spell, EXCLUDE_CASTER)) return said(detail, "target", "SPELL_FAILED_BAD_TARGETS");
  if (unitTarget && !targetFits(world, caster, spell, target)) return "target";
  // CheckTarget's creature type (SI l.1819–1825: SPELL_FAILED_TARGET_IS_PLAYER at a player), in CheckCast's target checks (S l.6109–6113):
  // the charm table's Shackle Undead 10955 and Turn Evil 10326 at a raid player are refused [Fable, 7 Dec 2026, Checkpoint A Q2].
  // CheckTarget's SPELL_ATTR1_ONLY_PEACEFUL_TARGETS (SI l.1694–1695: SPELL_FAILED_TARGET_AFFECTING_COMBAT; Sap 51724): a target in combat, the
  // world's fight for every unit (runes.ts inCombatAt).
  if (unitTarget && target !== caster && hasAttr(spell, ONLY_PEACEFUL_TARGETS) && inCombatAt(world, at)) return said(detail, "target", "SPELL_FAILED_TARGET_AFFECTING_COMBAT");
  if (unitTarget && !checkTargetCreatureType(world, spell, target)) return said(detail, "target", target.kind === "player" ? "SPELL_FAILED_TARGET_IS_PLAYER" : "SPELL_FAILED_BAD_TARGETS");
  // Must be behind the target (S l.6117–6119), another unit's: SPELL_FAILED_NOT_BEHIND.
  if (unitTarget && target !== caster && REQ_CASTER_BEHIND_TARGET.has(spell.id) && hasInArc(target, caster, Math.PI)) return "behind";
  // The target must face the caster (S l.6121–6123): SPELL_FAILED_NOT_INFRONT.
  if (unitTarget && target !== caster && REQ_TARGET_FACING_CASTER.has(spell.id) && !hasInArc(target, caster, Math.PI)) return said(detail, "facing", "SPELL_FAILED_NOT_INFRONT");
  // CheckTarget's TargetAuraState (SI l.1850–1851: SPELL_FAILED_TARGET_AURASTATE), inside the target checks (S l.6109–6113) and
  // before the range (l.6252): Swiftmend needs a Rejuvenation or Regrowth on the target.
  if (unitTarget && spell.cast.auraStates?.[1] === AURA_STATE.SWIFTMEND && !hasSwiftmendState(caster, target, spell)) return "aura";
  // Hammer of Wrath needs the target at or below 20 % health (AURA_STATE_HEALTHLESS_20_PERCENT, S6a Task 7).
  if (unitTarget && spell.cast.auraStates?.[1] === AURA_STATE.HEALTHLESS_20_PERCENT && !hasHealthless20State(caster, target, spell)) return "aura";
  // Deep Freeze needs a frozen target, or Fingers of Frost's ABILITY_IGNORE_AURASTATE (AURA_STATE_FROZEN, frozen.ts; the Frost Mage, 17 Dec 2026).
  if (unitTarget && spell.cast.auraStates?.[1] === AURA_STATE.FROZEN && !hasFrozenState(caster, target, spell)) return said(detail, "aura", "SPELL_FAILED_TARGET_AURASTATE");
  // Hunger for Blood needs a bleed on the target (AURA_STATE_BLEEDING, cast.ts hasBleedingState; the Assassination Rogue, 17 Dec 2026).
  if (unitTarget && spell.cast.auraStates?.[1] === AURA_STATE.BLEEDING && !hasBleedingState(caster, target, spell)) return said(detail, "aura", "SPELL_FAILED_TARGET_AURASTATE");
  if (unitTarget && spell.cast.auraStates?.[1] === AURA_STATE.DEADLY_POISON && !hasDeadlyPoisonState(caster, target, spell)) return said(detail, "aura", "SPELL_FAILED_TARGET_AURASTATE");
  // Conflagrate needs this caster's Immolate or Shadowflame on the target (AURA_STATE_CONFLAGRATE, per caster; 17 Dec 2026).
  if (unitTarget && spell.cast.auraStates?.[1] === AURA_STATE.CONFLAGRATE && !hasConflagrateState(caster, target, spell)) return said(detail, "aura", "SPELL_FAILED_TARGET_AURASTATE");
  // CheckTarget's ExcludeTargetAuraSpell (SI l.1860–1861: SPELL_FAILED_TARGET_AURASTATE; S7a1 Task 3): Power Word: Shield at a holder of
  // Weakened Soul 6788, from any caster.
  if (unitTarget && spell.cast.excludeTargetAuraSpell && holds(target, spell.cast.excludeTargetAuraSpell)) return said(detail, "aura", "SPELL_FAILED_TARGET_AURASTATE");
  // CheckCast's pet presence (S l.6184–6198: SPELL_FAILED_NO_PET; 20 Dec 2026): a spell with an effect at TARGET_UNIT_PET 5 needs a pet
  // (GetGuardianPet, a dead one too) before its script's own check; a charmed unit in its place (GetCharm) is not built (no kit charms one).
  if (caster.pet === undefined && spell.effects.some((e) => e.target === 5)) return said(detail, "target", "SPELL_FAILED_NO_PET");
  // CheckItems after the target checks, before the range (S l.6245, l.6252): the cast item, the reagents, a created item's room (items.ts).
  const items = checkItems(caster, spell, unitTarget ? target : null);
  if (items) return said(detail, "items", items);
  const ctx: CastContext = { spell: spell.id, applied: [] };
  if (unitTarget && !inRange(caster, target, spell, true, ctx)) return "range";
  // SPELL_FAILED_LINE_OF_SIGHT (S l.5999–6003), where a boss module has something that blocks it.
  if (unitTarget && !inSight(world, caster, target)) return "sight";
  // CheckRange's minimum after the maximum (S l.7413–7421: SPELL_FAILED_TOO_CLOSE; S8a1 Task 5).
  if (unitTarget && tooClose(caster, target, spell)) return "tooClose";
  // A finishing move needs combo points, on its unit target when it takes one (S l.7073–7090: SPELL_FAILED_NO_COMBO_POINTS; combo.ts), unless a
  // held ABILITY_IGNORE_AURASTATE affects it (m_needComboPoints false, S l.5978–5990: Taste for Blood 60503 for Overpower; the Arms Warrior,
  // 17 Dec 2026), which also keeps them at its finish (combo.ts comboFinish).
  if (needsComboPoints(spell) && auraEffectsOfType(caster, ABILITY_IGNORE_AURASTATE).some((e) => isAffected(spell, e.family, e.classMask))) ctx.noComboPoints = true;
  if (needsComboPoints(spell) && !ctx.noComboPoints && !comboPointsOf(caster, unitTarget ? target : undefined)) return "combo";
  // A spell cast at a destination (TARGET_FLAG_DEST_LOCATION): its point, or the target unit's position; none is
  // "target"; CheckRange's destination part (destInRange) after the unit's (S l.7433–7439).
  let dest: Point | undefined;
  if (spell.cast.targets & DEST_LOCATION) {
    // A cast bar keeps the point taken here (InitExplicitTargets at prepare, S l.810–822) to its end: runner.ts CAST_END checks the range to
    // it again, not strictly (Flamestrike 42926, charmed runners Task 11). A destination spell that also takes a unit is not built there.
    if (spell.cast.castTime > 0 && unitTarget) throw new Error(`spell ${spell.id}: a destination spell with a cast time and a unit target is not built`);
    const at = intent.dest ? undefined : world.units[intent.target];
    if (!intent.dest && !at) return "target";
    dest = destOf(world, spell, intent.dest ?? at!.pos, at);
    if (!destInRange(caster, spell, dest, ctx)) return "range";
  } else if (intent.dest) throw new Error(`spell ${spell.id}: a destination given for a spell without TARGET_FLAG_DEST_LOCATION`);
  const cost = powerCostOf(caster, spell, ctx);
  // CheckPower of a health cost (S l.7463–7468): health at or below it fails (SPELL_FAILED_CASTER_AURASTATE; our label says why).
  if (spell.cast.powerType === POWER.HEALTH) { if (caster.hp <= cost) return "health"; }
  else { const short = powerRefusal(caster, state, spell, cost, at, ctx); if (short) return short; }
  // CheckCasterAuras after the power (S l.6269–6273), its prevention part (S l.7220–7225): a pacified caster's spell of PreventionType PACIFY
  // fails (SPELL_FAILED_PACIFIED; S8a2 Task 14: Deterrence's MOD_PACIFY holds the hunter's shots); a silenced caster's spell of PreventionType
  // SILENCE fails (SPELL_FAILED_SILENCED; the silence primitive [Fable, 7 Dec 2026]: Shield of the Templar's 63529 from a charmed paladin),
  // read from the record only, never the school or the class (a physical strike of PreventionType 0 or PACIFY goes on), unless the spell's
  // own immunity covers every silence held (silenceExempt). Under a silence a record without an exported PreventionType is an error.
  // Its state part before (S l.7182–7217; charmed runners Task 11): a stunned caster fails (SPELL_FAILED_STUNNED), a confused or fleeing one
  // unless the spell has SPELL_ATTR5_ALLOW_WHILE_CONFUSED / _FLEEING; SPELL_ATTR6_NOT_AN_ATTACK spells skip it all (l.7144–7145). A spell with
  // A spell with SPELL_ATTR5_ALLOW_WHILE_STUNNED (not Pain Suppression 33206 without its glyph's aura 63248, l.7170–7175) goes under stuns
  // whose mechanics are stun, freeze or horror (creature.ts stunBeyond; l.7184–7206), Barkskin 22812 also under sap and sleep, Hand of
  // Freedom 1044 under sap and fear.
  if (!hasAttr(spell, { ex: 6, bit: 0x4 })) {
    const control = controlStateOf(caster);
    if (control === "stun") {
      const usable = hasAttr(spell, { ex: 5, bit: 0x8 }) && !(spell.id === 33206 && !caster.auras.some((a) => a.spell === 63248));
      let mask = (1 << MECHANIC.STUN) | (1 << MECHANIC.FREEZE) | (1 << MECHANIC.HORROR);
      if (spell.id === 22812) mask |= (1 << MECHANIC.SAPPED) | (1 << MECHANIC.HORROR) | (1 << MECHANIC.SLEEP);
      if (spell.id === 1044) mask |= (1 << MECHANIC.SAPPED) | (1 << MECHANIC.FEAR);
      if (!usable || stunBeyond(caster, mask)) return said(detail, "aura", "SPELL_FAILED_STUNNED");
    }
    if (control === "confuse" && !hasAttr(spell, { ex: 5, bit: 0x40000 })) return said(detail, "aura", "SPELL_FAILED_CONFUSED");
    if (control === "flee" && !hasAttr(spell, { ex: 5, bit: 0x20000 })) return said(detail, "aura", "SPELL_FAILED_FLEEING");
  }
  if (isSilenced(caster)) {
    const prevention = spell.cast.preventionType;
    if (prevention === undefined) throw new Error(`spell ${spell.id}: PreventionType not exported, read under a silence (castable.ts planCast)`);
    if (prevention === PREVENTION.SILENCE && !silenceExempt(caster, spell)) return said(detail, "aura", "SPELL_FAILED_SILENCED");
  }
  if (spell.cast.preventionType === PREVENTION.PACIFY && isPacified(caster)) return said(detail, "aura", "SPELL_FAILED_PACIFIED");
  // CheckCast's script hook (CallScriptCheckCastHandlers S l.6286, before the dispel part): every script's, the first failure kept
  // (scriptCalls.ts scriptCheckCast; Righteous Defense's, S6a Task 8; Hand of Protection's two, charmed runners Task 11).
  const scripted = scriptCheckCast(world, caster, unitTarget ? target : null, spell);
  if (scripted) return scripted.result !== undefined ? said(detail, scripted.refusal, scripted.result) : scripted.refusal;
  // CheckCast's dispel part after the range and the power (S l.6289–6330: SPELL_FAILED_NOTHING_TO_DISPEL), for the untriggered cast at a unit.
  if (unitTarget && nothingToDispel(caster, target, spell)) return "dispel";
  // Its effect part's SPELL_EFFECT_CHARGE (S l.6429–6535; charge.ts, 17 Dec 2026).
  const charge = chargeCheck(world, caster, spell, at);
  if (charge) return said(detail, "aura", charge);
  const time = castTimeOf(caster, spell, ctx);
  ctx.castTime = time;
  const channel = isChanneled(spell);
  checkChannelCastTime(spell, time);
  // A channel or a cast with a cast time does not begin while the player moves when the spell has
  // SPELL_INTERRUPT_FLAG_MOVEMENT (S l.3690; the runner casts no triggered spell here); a channel without a cast time
  // still may when it allows actions during the channel (S l.3692–3693, IsActionAllowedChannel). A player only (S l.3690: IsPlayer):
  // a creature caster (the Mirror Image's Frostbolt, 17 Dec 2026) is not refused.
  if ((channel || time > 0) && caster.kind === "player" && isMoving(caster) && spell.cast.interruptFlags & INTERRUPT_MOVEMENT && (time > 0 || !hasAttr(spell, ALLOW_ACTION_DURING_CHANNEL))) return "moving";
  return { spell, target, ctx, cost, time, channel, ...(dest ? { dest } : {}) };
}

/**
 * Spell::CheckPower (S l.7444–7490) after the cost: a rune spell's runes (CheckRuneCost, runes.ts; a caster without runes
 * is not a Death Knight, which AzerothCore lets through, S l.5626–5627), then the power of the spell's type (for a rune
 * spell its cost is 0), which a caster of another power type has none of. Short: "runes" for the runes, "runicPower" for a
 * POWER_RUNIC_POWER cost, "rage" for a POWER_RAGE one, else "power" (all SPELL_FAILED_NO_POWER, S l.5659 and l.7488; the split is the client's message by
 * type); null when the cost is met.
 */
export function powerRefusal(caster: Unit, state: CasterState, spell: SpellInfo, cost: number, at: number, ctx?: CastContext): "runes" | "runicPower" | "rage" | "energy" | "power" | null {
  if (spell.cast.powerType === POWER.HEALTH) throw new Error(`spell ${spell.id}: a health cost is planCast's check (CheckPower S l.7463–7468), not powerRefusal's`);
  if (spell.cast.powerType === POWER.RUNE) return state.runes !== null && !checkRuneCost(caster, state.runes, spell, at, ctx) ? "runes" : null;
  // GetPower(PowerType) (S l.7486): the field of the spell's power, a druid's kept one beside her active power too (spells/power.ts).
  if ((spell.cast.powerType === state.powerType ? caster.power ?? 0 : keptOf(state, spell.cast.powerType)?.value ?? 0) >= cost) return null;
  return spell.cast.powerType === POWER.RUNIC_POWER ? "runicPower" : spell.cast.powerType === POWER.RAGE ? "rage" : spell.cast.powerType === POWER.ENERGY ? "energy" : "power";
}

/** Whether the cost is not met (powerRefusal). */
export function lacksPower(caster: Unit, state: CasterState, spell: SpellInfo, cost: number, at: number, ctx?: CastContext): boolean {
  return powerRefusal(caster, state, spell, cost, at, ctx) !== null;
}

/**
 * Spell::CheckCast(false) of the slot's spell when the swing comes (U l.2819): the caster alive (S l.5877), its cooldown
 * (S l.5901), its caster aura spell and exclude caster aura spell (S l.6003–6006: Rune Strike's 56817; a failure that is not SPELL_FAILED_NO_POWER, so
 * the swing is lost, U l.2821–2836), the target alive and attackable, the power against the cost taken at its prepare (CheckPower S l.7444–7490).
 * The GCD is checked only when strict (S l.5924), the range not for an instant when not strict (CheckRange S l.7350–7352).
 */
export function checkNextMelee(world: World, caster: Unit, next: { spell: number; target: number; cost: number; ctx: CastContext }, at: number): CastRefusal | null {
  const state = casterState(caster)!;
  const spell = spellInfo(next.spell);
  const target = world.units[next.target];
  if (!caster.alive) return "dead";
  if ((state.cooldowns[spell.id] ?? 0) > at) return "cooldown";
  if (spell.cast.casterAuraSpell && !holds(caster, spell.cast.casterAuraSpell)) return "aura";
  if (spell.cast.excludeCasterAuraSpell && holds(caster, spell.cast.excludeCasterAuraSpell)) return "aura";
  // isEnemyOf: a charmed player is an enemy (charmed runners Task 5)
  if (!target?.alive || !isEnemyOf(world, caster, target)) return "target";
  return powerRefusal(caster, state, spell, next.cost, at, next.ctx);
}

/**
 * CheckExplicitTarget's unit part (SI l.1884–1900) for a spell that keeps a unit target: an assist target for an ally spell
 * (TARGET_FLAG_UNIT_ALLY, friendly.ts), or for a raid spell one in the caster's raid (TARGET_FLAG_UNIT_RAID: IsInRaidWith, SI l.1889–1891;
 * S7a2 Task 2), else a unit the raid fights (isAttackable). planCast at the start, the runner at the cast's end
 * (CheckCast S l.3990–4000).
 */
export function targetFits(world: World, caster: Unit, spell: SpellInfo, target: Unit): boolean {
  const mask = explicitTargetMask(spell);
  if (mask & UNIT_ALLY) return isValidAssistTarget(world, caster, target);
  if (mask & UNIT_RAID) return isInRaidWith(caster, target) && isValidAssistTarget(world, caster, target);
  if (mask & UNIT_ENEMY) return isEnemyOf(world, caster, target); // isEnemyOf: a charmed player is an enemy (charmed runners Task 5)
  // TARGET_FLAG_UNIT alone (TARGET_UNIT_TARGET_ANY 25, TARGET_DEST_TARGET_ANY 63): CheckExplicitTarget takes any unit (SI l.1884–1902):
  // a raid player or a creature the raid fights. The kits' such spells: Wild Growth (an ally area at it), Penance 53007 (S7a2 Task 1; its
  // script's CheckCast judges an enemy, PRI l.634–652), Dispel Magic 988 (S7a2 Task 8: a friend's harmful magic, an enemy's beneficial).
  // Death Coil's script refuses a friend that is not undead (spell_dk_death_coil's CheckCast, DK l.1422–1423, not built: no raid player is
  // undead): a creature the raid fights only.
  // isEnemyOf: a charmed player is an enemy (charmed runners Task 5)
  return isEnemyOf(world, caster, target) || (spell.id !== DEATH_COIL && (target.kind === "player" || target.raidUnit === true) && isValidAssistTarget(world, caster, target));
}

/** Death Coil (rank 6), whose script refuses a friend that is not undead (targetFits). */
const DEATH_COIL = 49895;

/**
 * The held auto-repeat spell's CheckCast(true) at its shot (U l.3857; autoRepeat.ts, S8a1 Task 5): the caster alive (S l.5877), the target there,
 * alive and fitting (CheckExplicitTarget, CheckTarget), the strict range and the minimum range (CheckRange(true), S l.7347–7421). Auto Shot has no
 * cost, cooldown or GCD; moving does not stop it (U l.3838).
 */
export function checkAutoRepeat(world: World, caster: Unit, spellId: number, targetId: number, _at: number): CastRefusal | null {
  const spell = spellInfo(spellId);
  const target = world.units[targetId];
  if (!caster.alive) return "dead";
  if (!target?.alive || !targetFits(world, caster, spell, target)) return "target";
  if (!inRange(caster, target, spell, true)) return "range";
  if (!inSight(world, caster, target)) return "sight";
  if (tooClose(caster, target, spell)) return "tooClose";
  // CheckCasterAuras (S l.6269–6273, l.7220–7225): Auto Shot's PreventionType PACIFY fails while pacified (Deterrence; S8a2 Task 14); the held
  // spell stays and checks again (U l.3858–3866).
  if (spell.cast.preventionType === PREVENTION.PACIFY && isPacified(caster)) return "aura";
  // Its silence (l.7222–7223): Auto Shot 75 is PreventionType PACIFY, so it never meets one; another auto-repeat spell would.
  if (spell.cast.preventionType === PREVENTION.SILENCE && isSilenced(caster) && !silenceExempt(caster, spell)) return "aura";
  return null;
}

/** Whether the caster may begin the intent at `at`: null, or the first reason it may not (planCast). */
/** SPELL_ATTR1_IMMUNITY_PURGES_EFFECT, SPELL_ATTR1_IMMUNITY_TO_HOSTILE_AND_FRIENDLY_EFFECTS (SharedDefines.h l.422–423). */
const IMMUNITY_PURGES_EFFECT = { ex: 1, bit: 0x8000 } as const, IMMUNITY_TO_HOSTILE_AND_FRIENDLY = { ex: 1, bit: 0x10000 } as const;
/** SPELL_AURA_SCHOOL_IMMUNITY 39, _DISPEL_IMMUNITY 41, _MECHANIC_IMMUNITY 77, MOD_SILENCE 27, MOD_PACIFY 25, MOD_PACIFY_SILENCE 60 (SAD). */
const SCHOOL_IMMUNITY = 39, DISPEL_IMMUNITY = 41, MECHANIC_IMMUNITY = 77, PREVENTING_AURAS: ReadonlySet<number> = new Set([27, 25, 60]);
/** The PvP trinkets and the like whose mechanic immunity CheckCasterAuras widens by id (S l.7165–7166): none in a kit, not built. */
const WIDENED_IMMUNITY: ReadonlySet<number> = new Set([42292, 59752, 65547, 53490, 19574, 34471, 46227]);
/** SpellInfo::GetDispelMask (SI l.1980–1987): DISPEL_ALL 7 is DISPEL_ALL_MASK (magic, curse, disease, poison: SharedDefines.h l.1390), another type its own bit. */
const dispelMaskOf = (type: number): number => (type === 7 ? 0b1_1110 : 1 << type);

/**
 * CheckCasterAuras' immunity exemption for a silenced caster (S l.7150–7166, l.7228–7275): a spell with SPELL_ATTR1_IMMUNITY_PURGES_EFFECT
 * gathers the schools, mechanics and dispel types its SCHOOL_IMMUNITY, MECHANIC_IMMUNITY and DISPEL_IMMUNITY effects give (misc values);
 * then each held aura not covered by them (its effects' mechanics, its school mask unless SPELL_ATTR1_IMMUNITY_TO_HOSTILE_AND_FRIENDLY_EFFECTS,
 * its dispel type) that holds MOD_SILENCE, MOD_PACIFY or MOD_PACIFY_SILENCE refuses the spell of PreventionType SILENCE
 * (SPELL_FAILED_SILENCED, l.7265–7271). True when every such aura is covered: the cast goes on (Hand of Protection 10278's physical school
 * immunity under Shield of the Templar's physical 63529; Ice Block 45438's every school). The stun, confuse and fear auras the same loop
 * reads (l.7244–7264) are not met here: castable.ts returned before for a stunned, confused or fleeing caster (their exemption is not
 * built: GAPS.md). An aura without a record (a model's) holds no silence (isSilenced reads records only).
 */
export function silenceExempt(caster: Unit, spell: SpellInfo): boolean {
  if (!hasAttr(spell, IMMUNITY_PURGES_EFFECT)) return false;
  if (WIDENED_IMMUNITY.has(spell.id)) throw new Error(`spell ${spell.id}: CheckCasterAuras' widened mechanic immunity (S l.7165–7166) is not built`);
  let school = 0, dispel = 0;
  const mechanics = new Set<number>();
  for (const e of spell.effects) {
    if (!AURA_EFFECTS.has(e.effect)) continue;
    if (e.aura === SCHOOL_IMMUNITY) school |= e.misc;
    else if (e.aura === MECHANIC_IMMUNITY) mechanics.add(e.misc);
    else if (e.aura === DISPEL_IMMUNITY) dispel |= dispelMaskOf(e.misc);
  }
  if (!school && !dispel && mechanics.size === 0) return false;
  for (const aura of caster.auras) {
    const record = recordOf(aura.spell);
    if (!record) continue;
    const auraMechanics = [record.mechanic ?? 0, ...record.effects.map((e) => e.mechanic ?? 0)].filter((m) => m > 0);
    if (auraMechanics.some((m) => mechanics.has(m))) continue;
    if ((record.school & school) !== 0 && !hasAttr(spellInfo(aura.spell), IMMUNITY_TO_HOSTILE_AND_FRIENDLY)) continue;
    if (record.dispel && (dispelMaskOf(record.dispel) & dispel) !== 0) continue;
    if (appliedEffects(caster, aura, record).some((e) => PREVENTING_AURAS.has(e.aura))) return false;
  }
  return true;
}

export function canCast(world: World, caster: Unit, intent: Intent, at: number, opts: CastOptions = {}): CastRefusal | null {
  const plan = planCast(world, caster, intent, at, undefined, opts);
  return typeof plan === "string" ? plan : null;
}
