// SPELL_EFFECT_CHARGE 96 (the warriors' Charge 11578, Intercept 20252 and Intervene 3411; 17 Dec 2026): Spell::EffectCharge's MoveCharge
// (SpellEffects.cpp l.5164–5203), CheckCast's charge part (Spell.cpp l.6429–6535) and PointMovementGenerator::DoFinalize's attack on arrival
// (PointMovementGenerator.cpp l.258–271). Below cast.ts and castable.ts, which call it.

import type { Unit, World } from "../types.ts";
import { moveTowards } from "../geometry.ts";
import { movePoint, chargeHooks, immobilized } from "../movement.ts";
import { hasAttr, type SpellInfo } from "./data.ts";
import { auraEffectsOfType, isAffected } from "./mods.ts";
import { isPositiveSpell } from "./procs.ts";
import { startAttack } from "./swing.ts";
import { removeMovementImpairingAuras } from "./scripts/common.ts";

/** SPELL_EFFECT_CHARGE (SharedDefines.h). */
export const CHARGE_EFFECT = 96;
/** SPEED_CHARGE (MotionMaster.h l.136): MoveCharge's speed for a spell without a Speed. */
const SPEED_CHARGE = 42;
/** SPELLFAMILY_WARRIOR (SharedDefines.h). */
const FAMILY_WARRIOR = 4;
/** SPELL_AURA_OVERRIDE_CLASS_SCRIPTS 112; Warbringer's script 6953 (57499 effect 2; Spell.cpp l.6436–6441). */
const OVERRIDE_CLASS_SCRIPTS = 112, WARBRINGER_SCRIPT = 6953;
/** SPELL_ATTR0_CANCELS_AUTO_ATTACK_COMBAT 0x00100000 (SharedDefines.h l.390). */
const CANCELS_AUTO_ATTACK_COMBAT = 0x00100000;

/** Whether the unit is charging (UNIT_STATE_CHARGING: MoveCharge's point move until DoFinalize). */
export const isCharging = (unit: Unit): boolean => unit.move.kind === "point" && unit.move.charge !== undefined;

/**
 * CheckCast's SPELL_EFFECT_CHARGE part (Spell.cpp l.6429–6452), strict (the runner's casts):
 * - a charging caster: SPELL_FAILED_DONT_REPORT (l.6431–6434);
 * - a warrior's charge under Warbringer (IsScriptOverriden 6953, U l.5909–5919): RemoveMovementImpairingAuras(true) first (l.6436–6441, U
 *   l.5302–5319);
 * - a rooted caster: SPELL_FAILED_ROOTED (l.6442–6449; Master's Call 54216 is no kit's); the engine's root is movement.ts immobilized (stun or
 *   root, both UNIT_STATE_ROOT for a player, U l.14102–14120, l.14179–14181);
 * - a player's dead unit target: SPELL_FAILED_BAD_TARGETS (l.6450–6453), as planCast's target check already refuses.
 * The path check (l.6454–6535: line of sight, a path at most 1.5 × the range + the target's reach) is the open room's: always a path.
 * Returns the server's result, or null.
 */
export function chargeCheck(world: World, caster: Unit, spell: SpellInfo, at: number): string | null {
  if (!spell.effects.some((e) => e.effect === CHARGE_EFFECT)) return null;
  if (isCharging(caster)) return "SPELL_FAILED_DONT_REPORT";
  if (spell.family === FAMILY_WARRIOR && auraEffectsOfType(caster, OVERRIDE_CLASS_SCRIPTS).some((e) => e.misc === WARBRINGER_SCRIPT && isAffected(spell, e.family, e.classMask)))
    removeMovementImpairingAuras(world, caster, true, at);
  if (immobilized(caster)) return "SPELL_FAILED_ROOTED";
  return null;
}

/**
 * Spell::EffectCharge at LAUNCH_TARGET (SE l.5170–5199): MoveCharge to the target's first collision position at its combat reach, on the side
 * of the caster (GetFirstCollisionPosition(GetCombatReach(), GetRelativeAngle(caster)); the pregenerated path of Spell.cpp l.6466–6535 is cut
 * to the same reach, ShortenPathUntilDist(target, objSize)); in the open room no collision shortens it. The speed is the spell's Speed or
 * SPEED_CHARGE (l.5188), a spline no speed aura changes. A player's charge remembers the target to attack on arrival when the spell is not
 * positive, has no SPELL_ATTR0_CANCELS_AUTO_ATTACK_COMBAT and the target is his selection (l.5181–5184). On a room with a floor the charger
 * keeps to the floor on the straight line [I: the path generator's walk], as every walker here (movement.ts moveAll).
 *
 * A creature's (the Felguard's Intercept 47996): no target to attack on arrival (l.5172–5185: a Player caster's only); MoveCharge takes
 * MOTION_SLOT_CONTROLLED (MotionMaster.cpp l.825–843): nothing while another controlled motion holds it (l.830–831), else its active generator
 * (the chase or follow) stays under the charge and goes on at its end (`resume`, as movement.ts moveJump).
 */
export function chargeTo(world: World, caster: Unit, target: Unit, spell: SpellInfo): void {
  const creature = caster.kind !== "player", under = caster.move;
  if (creature && (under.kind === "flee" || under.kind === "confused" || (under.kind === "point" && (under.jump === true || under.charge !== undefined)))) return;
  const attack = !creature && !hasAttr(spell, { ex: 0, bit: CANCELS_AUTO_ATTACK_COMBAT }) && !isPositiveSpell(spell) && caster.target === target.id;
  const to = moveTowards(target.pos, caster.pos, target.combatReach);
  const speed = spell.cast.speed > 0 ? spell.cast.speed : SPEED_CHARGE;
  movePoint(world, caster, to, speed, 0, target.id);
  if (caster.move.kind === "point") { caster.move.charge = attack ? target.id : null; if (creature) caster.move.resume = under; }
}

/**
 * PointMovementGenerator::DoFinalize of a charge (PMG l.258–271): UNIT_STATE_CHARGING cleared; when the charge target is still the unit's
 * selection, Attack(target, true).
 */
chargeHooks.arrived = (world: World, unit: Unit, target: number | null): void => {
  if (target === null || unit.target !== target) return;
  const victim = world.units[target];
  if (victim?.alive) startAttack(unit, target, world.time);
};
