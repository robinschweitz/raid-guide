// Movement: point moves (charges, a bot walking to its spot) and chasing, after AzerothCore's
// ChaseMovementGenerator (src/server/game/Movement/MovementGenerators/TargetedMovementGenerator.cpp).

import { angleTo, dist, moveTowards, type Vec } from "./geometry.ts";
import type { Unit, World } from "./types.ts";
import { CONTACT_DISTANCE, meleeRange } from "./combat.ts";
import { emit, inWorld, type System } from "./world.ts";
import type { RoomDef } from "./boss.ts";
import { AURA_EFFECTS, recordOf } from "./spells/data.ts";
import { heldAmount } from "./spells/mods.ts";

/** A new chase path when the target has moved this far from where the last one headed. */
const REPATH = 1;

/**
 * Starts a point move (MotionMaster::MovePoint / MoveCharge); `id` is reported on arrival. `z`: the
 * height a flier goes to (a walker's follows the floor).
 */
export function movePoint(world: World, unit: Unit, to: Vec, speed: number, id = 0, target?: number, z?: number): void {
  unit.move = { kind: "point", to: { ...to }, ...(z !== undefined ? { z } : {}), speed, id };
  unit.facing = angleTo(unit.pos, to);
  const height = z !== undefined ? { z } : {};
  emit(world, target === undefined ? { e: "move", unit: unit.id, to: { ...to }, ...height, speed } : { e: "move", unit: unit.id, to: { ...to }, ...height, speed, target });
}

/** Movement::gravity (MovementUtil.cpp l.24), the client's fall too. */
const GRAVITY = 19.29110527038574;
/**
 * Unit::JumpTo(speedXY, speedZ, forward) (U l.15181–15201) of a player: SMSG_MOVE_KNOCK_BACK along its facing (+ π backwards), and the client
 * flies it: on a flat floor it lands after 2 × speedZ / gravity s, speedXY × that time away (the parabola's horizontal part). The engine moves
 * the player there in a straight line at speedXY [I] (the flight's height is not kept), its facing unchanged; no speed aura changes a
 * knockback. A creature's MoveJumpTo (l.15184–15185) and a room with a floor (the landing's height) are not built.
 */
export function jumpTo(world: World, unit: Unit, speedXY: number, speedZ: number, forward: boolean, ground?: boolean): void {
  if (unit.kind !== "player") throw new Error(`${unit.name}: a ${unit.kind}'s MoveJumpTo (U l.15184–15185) is not built`);
  if (ground || unit.z !== undefined) throw new Error(`${unit.name}: a knockback's landing on a room's floor is not built`);
  const angle = unit.facing + (forward ? 0 : Math.PI);
  const distance = speedXY * (2 * speedZ / GRAVITY);
  const to = { x: unit.pos.x + Math.cos(angle) * distance, y: unit.pos.y + Math.sin(angle) * distance };
  unit.move = { kind: "point", to, speed: speedXY, id: 0, jump: true };
  emit(world, { e: "move", unit: unit.id, to: { ...to }, speed: speedXY });
}
/** A stop event at the unit's place (its height only when it has one). */
const stopEvent = (unit: Unit) => ({ e: "stop" as const, unit: unit.id, pos: { ...unit.pos }, ...(unit.z !== undefined ? { z: unit.z } : {}) });

export function stopMoving(world: World, unit: Unit): void {
  const wasMoving = unit.move.kind === "point" || (unit.move.kind === "chase" && unit.move.moving);
  unit.move = { kind: "none" };
  if (wasMoving) emit(world, stopEvent(unit));
}

/**
 * MoveChase (MotionMaster::MoveChase): chasing `target`; `angle` a ChaseAngle (its relative angle and tolerance, MotionMaster.h l.123–133;
 * PetAI::StartChase gives a pet π ± π/4 at a creature, PAI l.663–674).
 */
export function chase(unit: Unit, target: Unit, angle?: { rel: number; tol: number }): void {
  if (unit.move.kind === "chase" && unit.move.target === target.id && unit.move.angle?.rel === angle?.rel && unit.move.angle?.tol === angle?.tol) return;
  unit.move = { kind: "chase", target: target.id, moving: false, ...(angle ? { angle: { ...angle } } : {}) };
}

/** MoveFollow (MotionMaster::MoveFollow): following `target` at `dist` past the follower's combat reach, at the target's facing + `angle`. */
export function follow(unit: Unit, target: Unit, dist: number, angle: number): void {
  if (unit.move.kind === "follow" && unit.move.target === target.id && unit.move.dist === dist && unit.move.angle === angle) return;
  unit.move = { kind: "follow", target: target.id, dist, angle };
}

/** Position::NormalizeOrientation: an angle in [0, 2π). */
const normalize = (a: number): number => {
  const twoPi = 2 * Math.PI;
  const r = a % twoPi;
  return r < 0 ? r + twoPi : r;
};
/** ChaseAngle::IsAngleOkay (MotionMaster.cpp l.64–69) of the chaser's angle relative to the target's facing (Position::GetRelativeAngle). */
function angleOkay(target: Unit, unit: Unit, angle: { rel: number; tol: number }): boolean {
  const relative = normalize(angleTo(target.pos, unit.pos) - target.facing);
  const diff = Math.abs(relative - normalize(angle.rel));
  return Math.min(diff, 2 * Math.PI - diff) <= angle.tol;
}
/** A point `reach` from the target's centre at its facing + `rel` (WorldObject::GetNearPoint2D OBJ l.2722–2752, without collision). */
const pointAt = (target: Unit, reach: number, rel: number): Vec => {
  const a = target.facing + rel;
  return { x: target.pos.x + Math.cos(a) * reach, y: target.pos.y + Math.sin(a) * reach };
};

/**
 * The movement system on a room's floor: every unit's move advances one step, and a walker then stands
 * on the floor (`ground`, the room's; a flat room has none, and its units no height). The scenario
 * builds it from the boss's room, so movement needs no boss registry (which would loop back through
 * the boss scripts that move units).
 */
export function movementWith(ground: RoomDef["ground"]): System {
  return (world) => moveAll(world, ground);
}

/** The movement system without a floor (a flat room). */
export const movement: System = movementWith(undefined);

/**
 * A unit's pace from its speed auras (SPELL_AURA_MOD_DECREASE_SPEED): 1 without any. A model aura's `speed` multiplies; the runner's held
 * MOD_DECREASE_SPEED auras (Avenger's Shield's daze, S6a Task 7) count their strongest slow alone (Unit::UpdateSpeed's
 * GetMaxNegativeAuraModifier, U l.11092–11095), times the model ones. The held MOD_INCREASE_SPEED auras (the wolf's Dash 61684, S8a2
 * Task 7) count their strongest alone first (GetMaxPositiveAuraModifier U l.10957, AddPct l.11026–11027).
 */
const pace = (unit: Unit): number => {
  let runner = 0, fast = 0;
  for (const a of unit.auras) {
    if (a.since === undefined) continue;
    for (const e of recordOf(a.spell)?.effects ?? []) {
      if (!AURA_EFFECTS.has(e.effect)) continue;
      if (e.aura === MOD_DECREASE_SPEED) runner = Math.min(runner, heldAmount(a, e));
      else if (e.aura === MOD_INCREASE_SPEED) fast = Math.max(fast, heldAmount(a, e));
    }
  }
  return unit.auras.reduce((f, a) => (a.speed === undefined ? f : f * Math.max(0, 1 + a.speed / 100)), (1 + fast / 100) * Math.max(0, 1 + runner / 100));
};
/** SPELL_AURA_MOD_INCREASE_SPEED, SPELL_AURA_MOD_DECREASE_SPEED (SAD). */
const MOD_INCREASE_SPEED = 31, MOD_DECREASE_SPEED = 33;

function moveAll(world: World, ground: RoomDef["ground"]): void {
  const seconds = world.step / 1000;
  for (const unit of inWorld(world)) {
    if (!unit.alive) continue;
    const move = unit.move;
    if (move.kind === "point") {
      const step = move.speed * (move.jump ? 1 : pace(unit)) * seconds;
      if (unit.fly && move.z !== undefined && unit.z !== undefined) {
        // A flier: straight through the air, the step shared between the plane and the height.
        const flat = dist(unit.pos, move.to), rise = move.z - unit.z, length = Math.hypot(flat, rise);
        const share = length <= step ? 1 : step / length;
        unit.pos = share === 1 ? { ...move.to } : moveTowards(unit.pos, move.to, flat * share);
        unit.z = share === 1 ? move.z : unit.z + rise * share;
      } else unit.pos = moveTowards(unit.pos, move.to, step);
      if (unit.pos.x === move.to.x && unit.pos.y === move.to.y && (!unit.fly || move.z === undefined || unit.z === move.z)) {
        unit.move = { kind: "none" };
        unit.ai.arrived = move.id;
        emit(world, stopEvent(unit));
      }
    } else if (move.kind === "follow") {
      const target = world.units[move.target];
      if (!target?.alive) { stopMoving(world, unit); continue; }
      followStep(world, unit, target, move, seconds);
    } else if (move.kind === "chase" && move.angle && angledChase(world, unit, move.target, move.angle)) {
      chaseAtAngle(world, unit, world.units[move.target]!, move, move.angle, seconds);
    } else if (move.kind === "chase") {
      const target = world.units[move.target];
      if (!target?.alive) { stopMoving(world, unit); continue; }
      // Chase range is the sum of the hitboxes (GetChaseRange); he sets off only beyond melee range
      // (:253-256, maxRange = meleeRange without a range of its own) and his path is cut at
      // CONTACT_DISTANCE + chase range from the target (:189 ShortenPathUntilDist, maxTarget).
      const chaseRange = unit.combatReach + target.combatReach;
      const cut = CONTACT_DISTANCE + chaseRange;
      const d = dist(unit.pos, target.pos);
      if (!move.moving) {
        unit.facing = angleTo(unit.pos, target.pos);
        if (d <= meleeRange(unit, target)) continue;
        move.moving = true;
      }
      if (!move.to || dist(move.to, target.pos) > REPATH) {
        move.to = { ...target.pos };
        emit(world, { e: "move", unit: unit.id, to: { ...target.pos }, speed: unit.runSpeed });
      }
      const left = dist(unit.pos, move.to) - cut;
      if (left <= 0) {
        move.moving = false;
        delete move.to;
        emit(world, stopEvent(unit));
        continue;
      }
      unit.pos = moveTowards(unit.pos, move.to, Math.min(unit.runSpeed * pace(unit) * seconds, left));
      unit.facing = angleTo(unit.pos, target.pos);
    }
    // A walker stands on the floor wherever it is (a flier keeps its height).
    if (ground && unit.z !== undefined && !unit.fly) unit.z = ground(unit.pos.x, unit.pos.y, unit.z) ?? unit.z;
  }
}

/**
 * Whether an angled chase keeps its angle (ChaseMovementGenerator::DoUpdate TMG l.249–268): a live target; not a mutual chase, the target's
 * victim being the chaser while its chase range is below its melee range (l.255–268: a pet's angle is dropped then).
 */
function angledChase(world: World, unit: Unit, targetId: number, _angle: { rel: number; tol: number }): boolean {
  const target = world.units[targetId];
  if (!target?.alive) return false;
  const mutual = target.target === unit.id && unit.combatReach + target.combatReach < meleeRange(unit, target);
  return !mutual;
}

/**
 * The angled chase (ChaseMovementGenerator::DoUpdate TMG l.320–405 with a ChaseAngle): its place is okay within maxTarget, CONTACT_DISTANCE
 * + the chase range, at an okay angle (PositionOkay l.47–62; no line of sight here). Else a path to the target's near point at its facing +
 * the relative angle (l.384: GetNearPoint with searcher size maxTarget − chase range, CONTACT_DISTANCE, while out of melee range, else
 * minTarget − chase range, 0: from the target's centre its combat reach plus that, OBJ l.2759–2761), made again when the target moved
 * past REPATH [I] (AzerothCore at every move of it, l.324). On arrival it stops facing the target (l.301–311). No path prediction for a moving
 * target (l.355–370) [I].
 */
function chaseAtAngle(world: World, unit: Unit, target: Unit, move: Extract<Unit["move"], { kind: "chase" }>, angle: { rel: number; tol: number }, seconds: number): void {
  const chaseRange = unit.combatReach + target.combatReach;
  const maxTarget = CONTACT_DISTANCE + chaseRange;
  const d = dist(unit.pos, target.pos);
  const okay = d <= maxTarget && angleOkay(target, unit, angle);
  if (!move.moving) {
    if (okay) { unit.facing = angleTo(unit.pos, target.pos); return; }
    move.moving = true;
  }
  if (!move.to || !move.from || dist(move.from, target.pos) > REPATH) {
    const toward = d > meleeRange(unit, target);
    move.to = pointAt(target, target.combatReach + (toward ? CONTACT_DISTANCE : 0), angle.rel);
    move.from = { ...target.pos };
    emit(world, { e: "move", unit: unit.id, to: { ...move.to }, speed: unit.runSpeed });
  }
  unit.pos = moveTowards(unit.pos, move.to, unit.runSpeed * pace(unit) * seconds);
  if (unit.pos.x === move.to.x && unit.pos.y === move.to.y) {
    move.moving = false;
    delete move.to;
    delete move.from;
    unit.facing = angleTo(unit.pos, target.pos);
    emit(world, stopEvent(unit));
  } else unit.facing = angleTo(unit.pos, move.to);
}

/**
 * FollowMovementGenerator::DoUpdate (TMG l.611–750): a new path when the target moved more than 0.5 yd (sqrt of the 0.25 tolerance,
 * PositionOkay l.566–609) from where the last one was made, to the spot `dist` + the follower's combat reach from the target at its
 * facing + `angle` (MovePositionToFirstCollision, no collision here); at the follower's run speed [I] (MoveSplineInit's velocity of the
 * owner's, l.740–743, not modelled); on arrival it faces as the target does (l.660). No position prediction for a moving player [I].
 */
function followStep(world: World, unit: Unit, target: Unit, move: Extract<Unit["move"], { kind: "follow" }>, seconds: number): void {
  if (!move.from || dist(move.from, target.pos) > 0.5) {
    const spot = pointAt(target, unit.combatReach + move.dist, move.angle);
    move.from = { ...target.pos };
    if (dist(unit.pos, spot) > 0) {
      move.to = spot;
      emit(world, { e: "move", unit: unit.id, to: { ...spot }, speed: unit.runSpeed });
    }
  }
  if (!move.to) return;
  unit.pos = moveTowards(unit.pos, move.to, unit.runSpeed * pace(unit) * seconds);
  if (unit.pos.x === move.to.x && unit.pos.y === move.to.y) {
    delete move.to;
    unit.facing = target.facing;
    emit(world, stopEvent(unit));
  } else unit.facing = angleTo(unit.pos, move.to);
}
