// Movement: point moves (charges, a bot walking to its spot) and chasing, after AzerothCore's
// ChaseMovementGenerator (src/server/game/Movement/MovementGenerators/TargetedMovementGenerator.cpp).

import { angleTo, dist, moveTowards, type Vec } from "./geometry.ts";
import type { Unit, World } from "./types.ts";
import { CONTACT_DISTANCE, meleeRange } from "./combat.ts";
import { emit, inWorld } from "./world.ts";

/** A new chase path when the target has moved this far from where the last one headed. */
const REPATH = 1;

/** Starts a point move (MotionMaster::MovePoint / MoveCharge); `id` is reported on arrival. */
export function movePoint(world: World, unit: Unit, to: Vec, speed: number, id = 0, target?: number): void {
  unit.move = { kind: "point", to: { ...to }, speed, id };
  unit.facing = angleTo(unit.pos, to);
  emit(world, target === undefined ? { e: "move", unit: unit.id, to: { ...to }, speed } : { e: "move", unit: unit.id, to: { ...to }, speed, target });
}

export function stopMoving(world: World, unit: Unit): void {
  const wasMoving = unit.move.kind === "point" || (unit.move.kind === "chase" && unit.move.moving);
  unit.move = { kind: "none" };
  if (wasMoving) emit(world, { e: "stop", unit: unit.id, pos: { ...unit.pos } });
}

export function chase(unit: Unit, target: Unit): void {
  if (unit.move.kind === "chase" && unit.move.target === target.id) return;
  unit.move = { kind: "chase", target: target.id, moving: false };
}

/** The movement system: every unit's move advances one step. */
export function movement(world: World): void {
  const seconds = world.step / 1000;
  for (const unit of inWorld(world)) {
    if (!unit.alive) continue;
    const move = unit.move;
    if (move.kind === "point") {
      unit.pos = moveTowards(unit.pos, move.to, move.speed * seconds);
      if (unit.pos.x === move.to.x && unit.pos.y === move.to.y) {
        unit.move = { kind: "none" };
        unit.ai.arrived = move.id;
        emit(world, { e: "stop", unit: unit.id, pos: { ...unit.pos } });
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
        emit(world, { e: "stop", unit: unit.id, pos: { ...unit.pos } });
        continue;
      }
      unit.pos = moveTowards(unit.pos, move.to, Math.min(unit.runSpeed * seconds, left));
      unit.facing = angleTo(unit.pos, target.pos);
    }
  }
}
