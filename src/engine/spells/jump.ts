// SPELL_EFFECT_JUMP_DEST 42 (17 Dec 2026; the Feral Spirit wolves' Spirit Wolf Leap 58867): its destination (Spell::SelectImplicitTargetDestTargets
// S l.1781–1816 and SelectImplicitDestDestTargets S l.1818–1851), Spell::EffectJumpDest at HANDLE_LAUNCH (SpellEffects.cpp "SE" l.1145–1210) and
// CalculateJumpSpeeds (SE l.1212–1239); the move is movement.ts moveJump (MotionMaster::MoveJump). Below cast.ts, which calls it from the
// cast's launch phase (launchTargets). A generic effect: any caster whose run speed the engine knows (a player, a player's pet or guardian).
// Not built (errors): a destination other than TARGET_DEST_TARGET_BACK 65 with TargetB none or TARGET_DEST_DEST_RANDOM 86, Feral Charge 49376's
// and Death Grip 57604's speed overrides (SE l.1171–1193), a caster in a vehicle or on a flight path (none here), a module creature's jump.

import type { Unit, World } from "../types.ts";
import type { Point } from "../geometry.ts";
import type { Rng } from "../rng.ts";
import { next } from "../rng.ts";
import { BASE_RUN_SPEED } from "../world.ts";
import { moveJump, pace } from "../movement.ts";
import { petDataOf, type EffectData, type SpellInfo } from "./data.ts";
import { applyModF, OP, type CastContext } from "./mods.ts";
import { creatureOf } from "./melee.ts";
import { playerBoundingRadius } from "./scale.ts";
import { summonCreatureOf } from "./summonData.ts";

/** NPC_RISEN_GHOUL (PetDefines.h l.122): the pet ghoul whose template rate templateRunRate reads. */
const PET_GHOUL_ENTRY = 26125;

const f = Math.fround;

/** SPELL_EFFECT_JUMP_DEST (SharedDefines.h). */
export const JUMP_DEST = 42;
/** TARGET_DEST_TARGET_BACK 65 and TARGET_DEST_DEST_RANDOM 86 (SharedDefines.h l.1473, l.1494). */
export const DEST_TARGET_BACK = 65, DEST_DEST_RANDOM = 86;
/** Feral Charge (Bear)'s 49376 and Death Grip's 57604: EffectJumpDest's speed overrides by id (SE l.1171–1193), not built. */
const OVERRIDDEN: ReadonlySet<number> = new Set([49376, 57604]);

/**
 * A JUMP_DEST the engine builds: at TARGET_DEST_TARGET_BACK 65 (the explicit unit's destination), with TargetB none or TARGET_DEST_DEST_RANDOM 86.
 * Its target is a destination (TARGET_OBJECT_TYPE_DEST): it takes no unit (cast.ts hasNoTarget), and EffectJumpDest works at HANDLE_LAUNCH only.
 */
export const isBuiltJumpDest = (e: EffectData): boolean =>
  e.effect === JUMP_DEST && e.target === DEST_TARGET_BACK && (e.targetB === 0 || e.targetB === DEST_DEST_RANDOM);

/** UNIT_FIELD_BOUNDINGRADIUS of a unit: a player's from his scale (scale.ts), a creature's from its model (melee.ts creatureOf). */
export const boundingRadiusOf = (world: World, unit: Unit): number => (unit.kind === "player" ? playerBoundingRadius(unit) : f(creatureOf(world, unit).boundingRadius));

/**
 * SelectImplicitTargetDestTargets of TARGET_DEST_TARGET_BACK (S l.1781–1816): from the explicit unit, the effect's radius (CalcRadius(nullptr): no
 * caster mods) + the unit's UNIT_FIELD_BOUNDINGRADIUS at CalcDirectionAngle's π (SI l.95–120), turned by the unit's orientation
 * (WorldObject::MovePositionToFirstCollision O l.2991–3004, on the unit), facing as the unit. The map's collision check (CheckCollisionAndGetValidCoords)
 * is the open room's: no wall stops it [I].
 */
export function destTargetBack(world: World, explicit: Unit, e: EffectData): Point & { facing: number } {
  const dist = f(f(e.radius) + boundingRadiusOf(world, explicit)), angle = f(Math.PI + explicit.facing);
  return { x: f(explicit.pos.x + f(dist * f(Math.cos(angle)))), y: f(explicit.pos.y + f(dist * f(Math.sin(angle)))), facing: explicit.facing };
}

/**
 * The effect's destination (m_targets' dst after SelectSpellTargets, S l.869–946: TargetA, then TargetB on it):
 * - TargetA TARGET_DEST_TARGET_BACK 65: destTargetBack;
 * - TargetB TARGET_DEST_DEST_RANDOM 86 (SelectImplicitDestDestTargets S l.1818–1851): CalcDirectionAngle's rand_norm() × 2π first, then the
 *   radius (CalcRadius(m_caster), SI l.554–571: with the caster's SPELLMOD_RADIUS, mods.ts applyModF) × rand_norm(),
 *   from the destination by the caster's MovePositionToFirstCollision (the angle turned by the caster's orientation, O l.2993). The draws are
 *   the server's rand; here the caster's stream [I].
 */
export function jumpDestOf(world: World, caster: Unit, spell: SpellInfo, e: EffectData, explicit: Unit | null, rng: Rng, ctx: CastContext): Point {
  if (!isBuiltJumpDest(e)) throw new Error(`spell ${spell.id} effect ${e.i}: a JUMP_DEST at ${e.target}/${e.targetB} is not built`);
  if (!explicit) throw new Error(`spell ${spell.id} effect ${e.i}: TARGET_DEST_TARGET_BACK without an explicit unit`);
  const back = destTargetBack(world, explicit, e);
  if (e.targetB !== DEST_DEST_RANDOM) return { x: back.x, y: back.y };
  const angle = f(f(f(next(rng)) * f(2 * Math.PI)) + caster.facing);
  const dist = f(applyModF(caster, spell, OP.RADIUS, f(e.radius), ctx) * f(next(rng)));
  return { x: f(back.x + f(dist * f(Math.cos(angle)))), y: f(back.y + f(dist * f(Math.sin(angle)))) };
}

/**
 * The caster's template speed_run (CalculateJumpSpeeds SE l.1215–1217: `runSpeed *= creature->GetCreatureTemplate()->speed_run` for a creature):
 * a player has none (1); a player's pet or guardian its kind's (PetData.speedRate: the template's speed_run for a guardian, guardians.ts; a
 * hunter's or warlock's pet's template rate, its InitStatsForLevel 1.15 being m_speed_rate, not the template's [I: their templates' speed_run
 * is not exported], an error). A module creature's jump is not built.
 */
function templateRunRate(caster: Unit): number {
  if (caster.kind === "player") return 1;
  if (caster.kind === "pet" && caster.ai.guardian !== undefined) return f(petDataOf(String(caster.ai.petKind)).speedRate);
  // The Unholy Death Knight's pet ghoul (Master of Ghouls, 17 Dec 2026): its entry's template speed_run, exported for the guardian of the same
  // entry (characters.json summonCreatures 26125: creature_template speed_run 1.14286), not its InitStatsForLevel rate 1.15.
  const entry = caster.kind === "pet" ? petDataOf(String(caster.ai.petKind)).entry : undefined;
  if (entry === PET_GHOUL_ENTRY) return f(summonCreatureOf(entry).speedRun);
  throw new Error(`${caster.name}: a ${caster.kind}'s jump (its creature template's speed_run, SE l.1216–1217) is not built`);
}

/**
 * CalculateJumpSpeeds (SE l.1212–1239), its horizontal part: runSpeed = playerBaseMoveSpeed or baseMoveSpeed of MOVE_RUN (7 both at the rate 1,
 * Unit.cpp l.81–103) × the creature's template speed_run; multiplier = the effect's ValueMultiplier, 1 when ≤ 0; speedXY = min(runSpeed × 3 ×
 * multiplier, max(28, GetSpeed(MOVE_RUN) × 4)) (GetSpeed U l.11108–11111: m_speed_rate × the base speed; the unit's run speed with its speed
 * auras, movement.ts pace). speedZ only shapes the flight's height (moveJump keeps none).
 */
export function jumpSpeedXY(caster: Unit, spell: SpellInfo, e: EffectData): number {
  if (e.valueMultiplier === undefined) throw new Error(`spell ${spell.id} effect ${e.i}: its EffectValueMultiplier is not exported (tools/character-data.ts)`);
  const runSpeed = f(BASE_RUN_SPEED * templateRunRate(caster));
  const multiplier = e.valueMultiplier <= 0 ? 1 : f(e.valueMultiplier);
  const current = f(caster.runSpeed * f(pace(caster)));
  return Math.min(f(f(runSpeed * 3) * multiplier), Math.max(28, f(current * 4)));
}

/**
 * Spell::EffectJumpDest at HANDLE_LAUNCH (SE l.1145–1210): the caster jumps to the destination at CalculateJumpSpeeds' speedXY (from the exact 2D
 * distance, SE l.1168–1169), at least 1 (SE l.1195–1197), by MoveJump (movement.ts moveJump). A player's SetCanTeleport and the anticheat call
 * (l.1199–1209) touch nothing of the engine's.
 */
export function effectJumpDest(world: World, caster: Unit, spell: SpellInfo, e: EffectData, explicit: Unit | null, rng: Rng, ctx: CastContext): void {
  if (OVERRIDDEN.has(spell.id)) throw new Error(`spell ${spell.id}: EffectJumpDest's speed override (SE l.1171–1193) is not built`);
  const dest = jumpDestOf(world, caster, spell, e, explicit, rng, ctx);
  const speedXY = Math.max(1, jumpSpeedXY(caster, spell, e));
  moveJump(world, caster, dest, speedXY);
}
