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

/** A stop event at the unit's place (its height only when it has one). */
const stopEvent = (unit: Unit) => ({ e: "stop" as const, unit: unit.id, pos: { ...unit.pos }, ...(unit.z !== undefined ? { z: unit.z } : {}) });

export function stopMoving(world: World, unit: Unit): void {
  const wasMoving = unit.move.kind === "point" || (unit.move.kind === "chase" && unit.move.moving);
  unit.move = { kind: "none" };
  if (wasMoving) emit(world, stopEvent(unit));
}

export function chase(unit: Unit, target: Unit): void {
  if (unit.move.kind === "chase" && unit.move.target === target.id) return;
  unit.move = { kind: "chase", target: target.id, moving: false };
}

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
 * GetMaxNegativeAuraModifier, U l.11092–11095), times the model ones.
 */
const pace = (unit: Unit): number => {
  let runner = 0;
  for (const a of unit.auras) {
    if (a.since === undefined) continue;
    for (const e of recordOf(a.spell)?.effects ?? []) if (AURA_EFFECTS.has(e.effect) && e.aura === MOD_DECREASE_SPEED) runner = Math.min(runner, heldAmount(a, e));
  }
  return unit.auras.reduce((f, a) => (a.speed === undefined ? f : f * Math.max(0, 1 + a.speed / 100)), Math.max(0, 1 + runner / 100));
};
/** SPELL_AURA_MOD_DECREASE_SPEED (SAD). */
const MOD_DECREASE_SPEED = 33;

function moveAll(world: World, ground: RoomDef["ground"]): void {
  const seconds = world.step / 1000;
  for (const unit of inWorld(world)) {
    if (!unit.alive) continue;
    const move = unit.move;
    if (move.kind === "point") {
      const step = move.speed * pace(unit) * seconds;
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
