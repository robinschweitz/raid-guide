// Movement: point moves (charges, a bot walking to its spot) and chasing, after AzerothCore's
// ChaseMovementGenerator (src/server/game/Movement/MovementGenerators/TargetedMovementGenerator.cpp).

import { angleTo, dist, moveTowards, offset, type Vec } from "./geometry.ts";
import type { Aura, Unit, World } from "./types.ts";
import { CONTACT_DISTANCE, meleeRange } from "./combat.ts";
import { emit, inWorld, type System } from "./world.ts";
import type { RoomDef } from "./boss.ts";
import { AURA_EFFECTS, recordOf } from "./spells/data.ts";
import { heldAmount } from "./spells/mods.ts";
import { next, range, unitRng, type Rng } from "./rng.ts";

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

/** A charge's end (spells/charge.ts, PointMovementGenerator::DoFinalize); a slot, since movement.ts sits below the spells. */
export const chargeHooks: { arrived: ((world: World, unit: Unit, target: number | null) => void) | null } = { arrived: null };

/** Movement::gravity (MovementUtil.cpp l.24), the client's fall too. */
const GRAVITY = 19.29110527038574;
/**
 * Unit::JumpTo(speedXY, speedZ, forward) (U l.15181–15201) of a player: SMSG_MOVE_KNOCK_BACK along its facing (+ π backwards), and the client
 * flies it: on a flat floor it lands after 2 × speedZ / gravity s, speedXY × that time away (the parabola's horizontal part). The engine moves
 * the player there in a straight line at speedXY [I] (the flight's height is not kept), its facing unchanged; no speed aura changes a
 * knockback. On a room with a floor he keeps to the floor on his way (moveAll's ground step), as moveJump below, and lands where the floor
 * ends (a wall or the platform's edge: moveAll) [I: the client's collision]. A creature's MoveJumpTo (l.15184–15185) is not built.
 */
export function jumpTo(world: World, unit: Unit, speedXY: number, speedZ: number, forward: boolean): void {
  if (unit.kind !== "player") throw new Error(`${unit.name}: a ${unit.kind}'s MoveJumpTo (U l.15184–15185) is not built`);
  const angle = unit.facing + (forward ? 0 : Math.PI);
  const distance = speedXY * (2 * speedZ / GRAVITY);
  const to = { x: unit.pos.x + Math.cos(angle) * distance, y: unit.pos.y + Math.sin(angle) * distance };
  unit.move = { kind: "point", to, speed: speedXY, id: 0, jump: true };
  emit(world, { e: "move", unit: unit.id, to: { ...to }, speed: speedXY });
}
/**
 * Spell::EffectKnockBack at a player (KNOCK_BACK 98; Unit::KnockbackFrom U l.15072–15090 → the client flies it): away from `from`, the flight as
 * jumpTo's: 2 × speedZ / gravity × speedXY yards at speedXY, his facing kept (Putricide's Ooze Eruption and gas bombs).
 */
export function throwFrom(world: World, unit: Unit, from: Vec, speedXY: number, speedZ: number): void {
  const angle = dist(from, unit.pos) > 1e-6 ? angleTo(from, unit.pos) : unit.facing + Math.PI;
  const to = offset(unit.pos, angle, speedXY * (2 * speedZ / GRAVITY));
  unit.move = { kind: "point", to, speed: speedXY, id: 0, jump: true };
  emit(world, { e: "move", unit: unit.id, to: { ...to }, speed: speedXY });
}
/**
 * MotionMaster::MoveJump(x, y, z, speedXY, speedZ) (MotionMaster.cpp l.676–695; Spell::EffectJumpDest, spells/jump.ts): no jump at speedXY ≤ 0.1
 * (l.681–682); else a parabolic spline at speedXY in an EffectMovementGenerator of MOTION_SLOT_CONTROLLED. The spline's duration is its path's
 * length / speedXY (the parabola changes only the height, MoveSpline.cpp l.68–78, l.180–190): the engine moves the unit there in a straight line
 * at speedXY, no speed aura, the flight's height not kept [I], facing its way (no SetFacing without a target, l.690–691). A creature's active
 * generator (its chase or follow) stays under it (`resume`) and goes on at its end (MotionMaster's slots); a MoveChase or MoveFollow meanwhile
 * replaces that one, not the jump (chase, follow: MOTION_SLOT_ACTIVE). A player's movement after it is his controller's. On a room with a floor
 * the unit lands on the floor (below).
 */
export function moveJump(world: World, unit: Unit, to: Vec, speedXY: number): void {
  if (speedXY <= 0.1) return;
  // A room with a floor (17 Dec 2026, the Spirit Wolves' Leap 58867 on Saurfang's platform): the walker keeps to the floor on its way (moveAll's
  // ground step; the flight's height is not kept [I], as above) and so lands on the floor at the destination, which the server puts on the
  // ground too (GetRandomPoint's UpdateGroundPositionZ, Object.cpp l.1585, for DEST_DEST_RANDOM 86; DEST_TARGET_BACK 65 at the target's own
  // height, the same floor [I]).
  const under = unit.move.kind === "point" && unit.move.resume !== undefined ? unit.move.resume : unit.move;
  unit.move = { kind: "point", to: { ...to }, speed: speedXY, id: 0, jump: true, ...(unit.kind !== "player" ? { resume: under } : {}) };
  unit.facing = angleTo(unit.pos, to);
  emit(world, { e: "move", unit: unit.id, to: { ...to }, speed: speedXY });
}
/**
 * Unit::KnockbackFrom of a creature (U l.15072–15090) → MotionMaster::MoveKnockbackFrom (MM l.620–660): away from `from`, 2 × speedZ / gravity ×
 * speedXY yards at speedXY, its facing kept (SetOrientationFixed), its chase going on when it lands (MOTION_SLOT_CONTROLLED, `resume`). The
 * flight's height is not kept [I], as moveJump's; MovePositionToFirstCollision is the end of the room's floor (moveAll, `knock`).
 */
export function knockbackFrom(world: World, unit: Unit, from: Vec, speedXY: number, speedZ: number): void {
  if (unit.kind === "player") throw new Error(`${unit.name}: a player's knockback from a point (SMSG_MOVE_KNOCK_BACK, U l.15091–15108) is not built`);
  if (speedXY <= 0.1) return;
  const angle = angleTo(from, unit.pos), distance = speedXY * (2 * speedZ / GRAVITY);
  const to = { x: unit.pos.x + Math.cos(angle) * distance, y: unit.pos.y + Math.sin(angle) * distance };
  const under = unit.move.kind === "point" && unit.move.resume !== undefined ? unit.move.resume : unit.move;
  unit.move = { kind: "point", to, speed: speedXY, id: 0, jump: true, knock: true, resume: under };
  emit(world, { e: "move", unit: unit.id, to: { ...to }, speed: speedXY });
}
/**
 * The controlled move a creature's MoveChase or MoveFollow goes under (MOTION_SLOT_CONTROLLED over MOTION_SLOT_ACTIVE), or null: its jump
 * (moveJump), or a pet's or guardian's fear (startFleeing).
 */
const controlledJump = (unit: Unit): Extract<Unit["move"], { kind: "point" | "flee" }> | null =>
  (unit.move.kind === "point" && unit.move.resume !== undefined) || (unit.move.kind === "flee" && unit.kind === "pet") ? unit.move : null;

/** A stop event at the unit's place (its height only when it has one). */
const stopEvent = (unit: Unit) => ({ e: "stop" as const, unit: unit.id, pos: { ...unit.pos }, ...(unit.z !== undefined ? { z: unit.z } : {}) });

export function stopMoving(world: World, unit: Unit): void {
  const wasMoving = unit.move.kind === "point" || (unit.move.kind === "chase" && unit.move.moving) || ((unit.move.kind === "flee" || unit.move.kind === "confused") && unit.move.to !== undefined);
  unit.move = { kind: "none" };
  if (wasMoving) emit(world, stopEvent(unit));
}

/** MIN_QUIET_DISTANCE, MAX_QUIET_DISTANCE, MIN_PATH_LENGTH (FMG l.26–28). */
const MIN_QUIET = 28, MAX_QUIET = 43, MIN_PATH_LENGTH = 2;
/** frand(min, max) (Random.cpp): a float in [min, max) from the unit's stream. */
const frand = (rng: Rng, min: number, max: number): number => Math.fround(next(rng) * (max - min) + min);

/**
 * FleeingMovementGenerator::GetPoint (FMG l.174–216): the point a fleeing unit at `pos` runs to, from the flee target at `casterPos` (null:
 * none, or after five invalid paths, l.178–179). casterDistance is GetDistance (O l.1304–1308: the centre distance less both object sizes,
 * at least 0); within 28 yd: 0.4–1.3 × (28 − casterDistance) away from it, ±π/8; beyond 43: 0.4–1.0 × 15 at −casterAngle ±π/4 (as the
 * server has it); between: 0.6–1.2 × 15 anywhere. The random draws in the server's order (a random caster angle only at 0.2 yd or less, or
 * without a target). MovePositionToFirstCollision adds back the orientation GetPoint subtracted (l.211–215): the angle is the world's.
 * The point before any collision (fleeStep clips it to the floor).
 */
export function fleePointFor(pos: Vec, _facing: number, casterPos: Vec | null, casterReach: number, ownReach: number, rng: Rng): Vec {
  let casterDistance = 0, casterAngle = 0;
  if (casterPos) {
    casterDistance = Math.max(0, dist(casterPos, pos) - casterReach - ownReach);
    casterAngle = casterDistance > 0.2 ? normalize(angleTo(casterPos, pos)) : frand(rng, 0, 2 * Math.PI);
  } else casterAngle = frand(rng, 0, 2 * Math.PI);
  let distance: number, angle: number;
  if (casterDistance < MIN_QUIET) {
    distance = frand(rng, 0.4, 1.3) * (MIN_QUIET - casterDistance);
    angle = casterAngle + frand(rng, -Math.PI / 8, Math.PI / 8);
  } else if (casterDistance > MAX_QUIET) {
    distance = frand(rng, 0.4, 1.0) * (MAX_QUIET - MIN_QUIET);
    angle = -casterAngle + frand(rng, -Math.PI / 4, Math.PI / 4);
  } else {
    distance = frand(rng, 0.6, 1.2) * (MAX_QUIET - MIN_QUIET);
    angle = frand(rng, 0, 2 * Math.PI);
  }
  return { x: pos.x + Math.cos(angle) * distance, y: pos.y + Math.sin(angle) * distance };
}

/**
 * MotionMaster::MoveFleeing of a player (MM l.901–914; SetFeared U l.14227–14256, from HandleModFear SAE through SetControlled): the
 * fleeing move in the controlled slot, its first point at once (DoInitialize FMG l.31–43: StopMoving, then SetTargetLocation): the next
 * movement step picks it. A creature's the same (MM l.915–922: a fear's SetFeared passes time 0, FleeingMovementGenerator<Creature>, whose
 * DoInitialize, DoUpdate and SetTargetLocation are the player's template, FMG l.30–223; spells/creatureControl.ts).
 */
export function startFleeing(world: World, unit: Unit, from: Unit, at: number): void {
  // A pet's or guardian's active generator (its chase or follow) stays under the fear, as under a jump (moveJump), and goes on at its end
  // (cast.ts fearHeld); a MoveChase or MoveFollow meanwhile replaces that one (chase, follow).
  const under = unit.kind !== "pet" ? undefined : unit.move.kind === "point" && unit.move.resume !== undefined ? unit.move.resume : unit.move;
  stopMoving(world, unit);
  unit.move = { kind: "flee", from: from.id, next: at, ...(under && under.kind !== "none" && under.kind !== "flee" ? { resume: under } : {}) };
}

/** MAX_CONF_WAYPOINTS (CMG.h l.24), the wander distance (CMG l.28) and the walk speed (DefaultMoveSpeed[MOVE_WALK], U l.83). */
const CONF_WAYPOINTS = 24, WANDER = 4, WALK_SPEED = 2.5;

/**
 * MotionMaster::MoveConfused of a player (SetConfused U l.14262–14268, from HandleModConfuse SAE through SetControlled U l.14001–14009): the
 * confused move in the controlled slot; a creature's the same (MM l.306–310, ConfusedMovementGenerator<Creature>: the template's DoInitialize
 * and DoUpdate, CMG l.24–145; spells/creatureControl.ts). DoInitialize (CMG l.24–94: StopMoving, the waypoints, DoUpdate(1)) runs at the next movement step,
 * where the room's floor is known [I: the same ms in the server].
 */
export function startConfused(world: World, unit: Unit): void {
  stopMoving(world, unit);
  unit.move = { kind: "confused", nextMove: 0, wait: 0 };
}

/**
 * ConfusedMovementGenerator::DoInitialize's waypoints (CMG l.37–83): each x, y + (4 × rand_norm − 2) in float, its height the floor's
 * (GetMapHeight); no floor there, or more than 3 yd off the unit's height, keeps the previous point (the unit's own for the first). A flat
 * room has no floor: every point stands. [I] No line of sight or water on the engine's floors: never a skip for them (l.54–75).
 */
function confusedPoints(unit: Unit, rng: Rng, ground: RoomDef["ground"]): Vec[] {
  const points: Vec[] = [];
  const f = Math.fround, x = unit.pos.x, y = unit.pos.y, z = unit.z;
  for (let idx = 0; idx < CONF_WAYPOINTS + 1; idx++) {
    const wx = f(x + f(f(WANDER * f(next(rng))) - WANDER / 2)), wy = f(y + f(f(WANDER * f(next(rng))) - WANDER / 2));
    const h = ground && z !== undefined ? ground(wx, wy, z) : z;
    if (ground && z !== undefined && (h === undefined || Math.abs(z - h) > 3)) { points.push(idx > 0 ? points[idx - 1]! : { x, y }); continue; }
    points.push({ x: wx, y: wy });
  }
  return points;
}

/**
 * The walk's pace (Unit::UpdateSpeed for MOVE_WALK, U l.10940–10947 and l.11089–11103): only the slows, the strongest MOD_DECREASE_SPEED and a
 * model aura's `speed` as pace's, and the MOD_MINIMUM_SPEED floor; no MOD_INCREASE_SPEED.
 */
const walkPace = (unit: Unit): number => {
  let slow = 0, floor = minimumSpeedOf(unit.sheet);
  for (const a of unit.auras) {
    if (a.since === undefined) continue;
    for (const e of recordOf(a.spell)?.effects ?? []) {
      if (!speedHeld(a, e)) continue;
      if (e.aura === MOD_DECREASE_SPEED) slow = Math.min(slow, heldAmount(a, e));
      else if (e.aura === MOD_MINIMUM_SPEED) floor = Math.max(floor, heldAmount(a, e));
    }
  }
  const speed = unit.auras.reduce((m, a) => (a.speed === undefined || a.speed > 0 ? m : m * Math.max(0, 1 + a.speed / 100)), Math.max(0, 1 + slow / 100));
  return floor > 0 ? Math.max(speed, floor / 100) : speed;
};

/**
 * ConfusedMovementGenerator::DoUpdate (CMG l.104–145) for one step of `diff` ms: stunned or rooted, StopMoving; the timer passed: the walk goes
 * on, and once it has ended (movespline Finalized) the next waypoint urand(1, 24) and the timer urand(600, 1200); else the timer counts down,
 * and when it passes the walk starts to the waypoint (SetWalk(true): walk speed). The first update makes the waypoints and runs
 * DoInitialize's draws (l.86–88: i_nextMove, then DoUpdate(1)).
 */
function confusedStep(world: World, unit: Unit, move: Extract<Unit["move"], { kind: "confused" }>, ground: RoomDef["ground"], seconds: number): void {
  const rng = unitRng(world, unit);
  let diff = world.step;
  if (!move.points) {
    move.points = confusedPoints(unit, rng, ground);
    move.nextMove = range(rng, 1, CONF_WAYPOINTS);
    diff = 1;
  }
  if (immobilized(unit)) { if (move.to) { delete move.to; emit(world, stopEvent(unit)); } return; }
  if (move.wait <= 0) {
    if (move.to === undefined) {
      move.nextMove = range(rng, 1, CONF_WAYPOINTS);
      move.wait = range(rng, 600, 1200);
    }
  } else {
    move.wait -= diff;
    if (move.wait <= 0) {
      const to = move.points[move.nextMove]!;
      move.to = { ...to };
      unit.facing = angleTo(unit.pos, to);
      emit(world, { e: "move", unit: unit.id, to: { ...to }, speed: WALK_SPEED * walkPace(unit) });
    }
  }
  if (move.to !== undefined) {
    unit.pos = moveTowards(unit.pos, move.to, WALK_SPEED * walkPace(unit) * seconds);
    if (unit.pos.x === move.to.x && unit.pos.y === move.to.y) { delete move.to; emit(world, stopEvent(unit)); }
  }
}

/** [I] How much higher than the leap the floor of the landing may lie. */
const LANDING_ABOVE = 3;
/** The ground step MovePositionToFirstCollision walks the line with here (yd) [I]. */
const COLLISION_STEP = 0.5;
/** PathGenerator::SetPathLengthLimit(30) (FMG l.141) as a cap on the straight path's length [I: no path generator]. */
const FLEE_PATH_LIMIT = 30;

/**
 * FleeingMovementGenerator::SetTargetLocation (FMG l.104–172) with the engine's floor: GetPoint (fleePointFor), MovePositionToFirstCollision
 * as the straight line cut where it leaves the room's floor (`ground` undefined), [I] no line of sight or path generator; a path shorter
 * than MIN_PATH_LENGTH 2 waits 100 ms (l.155–160, counting an invalid path); else the run at run speed (SetWalk(false), l.166) and the
 * timer at its travel time + urand(800, 1500) (l.168–169).
 */
function fleeTarget(world: World, unit: Unit, move: Extract<Unit["move"], { kind: "flee" }>, ground: RoomDef["ground"]): void {
  const rng = unitRng(world, unit);
  const from = (move.invalid ?? 0) < 5 ? world.units[move.from] : undefined;
  const point = fleePointFor(unit.pos, unit.facing, from ? from.pos : null, from?.combatReach ?? 0, unit.combatReach, rng);
  let to = point;
  const full = Math.min(dist(unit.pos, point), FLEE_PATH_LIMIT);
  if (ground && unit.z !== undefined) {
    let z = unit.z, done = 0;
    to = { ...unit.pos };
    while (done < full) {
      const d = Math.min(done + COLLISION_STEP, full);
      const at = moveTowards(unit.pos, point, d);
      const h = ground(at.x, at.y, z);
      if (h === undefined) break;
      z = h; done = d; to = at;
    }
  } else if (full < dist(unit.pos, point)) to = moveTowards(unit.pos, point, full);
  const length = dist(unit.pos, to);
  if (length < MIN_PATH_LENGTH) {
    if (from) move.invalid = (move.invalid ?? 0) + 1;
    move.next = world.time + 100;
    return;
  }
  move.invalid = 0;
  move.to = to;
  unit.facing = angleTo(unit.pos, to);
  const speed = unit.runSpeed * pace(unit);
  emit(world, { e: "move", unit: unit.id, to: { ...to }, speed });
  move.next = world.time + Math.trunc(length / speed * 1000) + range(rng, 800, 1500);
}

/**
 * MoveChase (MotionMaster::MoveChase): chasing `target`; `angle` a ChaseAngle (its relative angle and tolerance, MotionMaster.h l.123–133;
 * PetAI::StartChase gives a pet π ± π/4 at a creature, PAI l.663–674); `range` a ChaseRange(float) (MotionMaster.cpp l.46; charmed runners
 * Task 9). A different target, angle or range is a new chase (MoveChase replaces the generator); the same keeps it.
 */
export function chase(unit: Unit, target: Unit, angle?: { rel: number; tol: number }, range?: number): void {
  if (angle && range !== undefined) throw new Error(`${unit.name}: a chase with both an angle and a range is not built (no caller asks for one)`);
  const jump = controlledJump(unit), current = jump ? jump.resume ?? { kind: "none" } : unit.move;
  if (current.kind === "chase" && current.target === target.id && current.angle?.rel === angle?.rel && current.angle?.tol === angle?.tol
    && current.range === range) return;
  const move: Unit["move"] = { kind: "chase", target: target.id, moving: false, ...(angle ? { angle: { ...angle } } : {}), ...(range !== undefined ? { range } : {}) };
  if (jump) jump.resume = move; else unit.move = move;
}

/** MoveFollow (MotionMaster::MoveFollow): following `target` at `dist` past the follower's combat reach, at the target's facing + `angle`. */
export function follow(unit: Unit, target: Unit, dist: number, angle: number): void {
  const jump = controlledJump(unit), current = jump ? jump.resume ?? { kind: "none" } : unit.move;
  if (current.kind === "follow" && current.target === target.id && current.dist === dist && current.angle === angle) return;
  const move: Unit["move"] = { kind: "follow", target: target.id, dist, angle };
  if (jump) jump.resume = move; else unit.move = move;
}

/** Position::NormalizeOrientation: an angle in [0, 2π). */
export const normalize = (a: number): number => {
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
/**
 * Then the floor of SPELL_AURA_MOD_MINIMUM_SPEED (U l.11097–11103: the largest positive amount, GetMaxPositiveAuraModifier; the speed at least
 * the base speed × amount / 100, the base 1.0 for a player and the template's speed_run for a creature, so the same factor of each unit's own
 * base here), after every slow (a model aura's `speed` stands for one): Ghost Wolf's form boost 67116 (100, a sheet passive in FORM_GHOSTWOLF,
 * specs.ts FORM_PASSIVES; 17 Dec 2026) and any held one.
 */
export const pace = (unit: Unit): number => {
  let runner = 0, fast = 0, floor = minimumSpeedOf(unit.sheet);
  for (const a of unit.auras) {
    if (a.since === undefined) continue;
    for (const e of recordOf(a.spell)?.effects ?? []) {
      if (!speedHeld(a, e)) continue;
      if (e.aura === MOD_DECREASE_SPEED) runner = Math.min(runner, heldAmount(a, e));
      else if (e.aura === MOD_INCREASE_SPEED) fast = Math.max(fast, heldAmount(a, e));
      else if (e.aura === MOD_MINIMUM_SPEED) floor = Math.max(floor, heldAmount(a, e));
    }
  }
  const speed = unit.auras.reduce((f, a) => (a.speed === undefined ? f : f * Math.max(0, 1 + a.speed / 100)), (1 + fast / 100) * Math.max(0, 1 + runner / 100));
  return floor > 0 ? Math.max(speed, floor / 100) : speed;
};
/**
 * A persistent area aura's effect a unit holds through its dynamic object's application (Aura.dynamic, spells/area.ts; Frost Trap Aura 13810's
 * MOD_DECREASE_SPEED): the PERSISTENT_AREA_AURA 27 effects of the entry's mask (mods.ts appliedEffects), which Unit::UpdateSpeed reads as any
 * aura effect of its type (GetMaxNegativeAuraModifier U l.11092–11095).
 */
const dynamicHeld = (a: Aura, e: { i: number; effect: number }): boolean => a.dynamic === true && e.effect === 27 && a.effects !== undefined && ((a.effects >> e.i) & 1) === 1;
/**
 * Whether a unit holds this effect of an aura on it: an effect its holder is immune to is not in the application's mask (Aura.effects;
 * Unit::GetMaxNegativeAuraModifier goes over the applied ones only). Mind Flay's slow (MECHANIC_SNARE) stays off every boss whose
 * creature_immunities hold the snare, while its damage lands.
 */
const speedHeld = (a: Aura, e: { i: number; effect: number }): boolean =>
  (AURA_EFFECTS.has(e.effect) && (a.effects === undefined || ((a.effects >> e.i) & 1) === 1)) || dynamicHeld(a, e);
/** SPELL_AURA_MOD_INCREASE_SPEED, SPELL_AURA_MOD_DECREASE_SPEED (SAD), SPELL_AURA_MOD_MINIMUM_SPEED (SAD l.368). */
const MOD_INCREASE_SPEED = 31, MOD_DECREASE_SPEED = 33, MOD_MINIMUM_SPEED = 305;
/** The sheet's largest positive MOD_MINIMUM_SPEED amount (0 without one), by sheet (a sheet never changes; a new one replaces it). */
const minimumSpeeds = new WeakMap<object, number>();
function minimumSpeedOf(sheet: Unit["sheet"]): number {
  if (!sheet) return 0;
  let v = minimumSpeeds.get(sheet);
  if (v === undefined) {
    v = sheet.auraEffects.reduce((m, e) => (e.aura === MOD_MINIMUM_SPEED && e.amount > m ? e.amount : m), 0);
    minimumSpeeds.set(sheet, v);
  }
  return v;
}

/** A held runner aura with MOD_STUN 12 or MOD_ROOT 26 (UNIT_STATE_STUNNED or _ROOT, IsImmobilizedState). */
const immobilizing = new Map<number, boolean>();
export const immobilized = (unit: Unit): boolean => unit.auras.some((a) => {
  if (a.since === undefined) return false;
  let hit = immobilizing.get(a.spell);
  if (hit === undefined) {
    hit = (recordOf(a.spell)?.effects ?? []).some((e) => AURA_EFFECTS.has(e.effect) && (e.aura === 12 || e.aura === 26));
    immobilizing.set(a.spell, hit);
  }
  return hit;
});

function moveAll(world: World, ground: RoomDef["ground"]): void {
  const seconds = world.step / 1000;
  for (const unit of inWorld(world)) {
    if (!unit.alive) continue;
    const move = unit.move;
    // A stunned or rooted player (cast.ts stunOrRootHeld; SetRooted, U l.14148–14156: SendMoveRoot) does not move; a move asked meanwhile
    // waits for the root's end [I] (charmed runners Task 11). A stunned or rooted creature the same (UNIT_STATE_NOT_MOVE: the chase, the
    // fleeing move FMG l.84–90; the confused move stops in its own step, CMG l.115–119): Saurfang's Blood Beasts (17 Dec 2026), Deathwhisper's
    // cultists (spells/creatureControl.ts); another creature's stun or root throws in auras.ts applyAura before it lands.
    if (move.kind !== "none" && move.kind !== "confused" && immobilized(unit)) continue;
    // A creature's fleeing or confused move while it casts (IsMovementPreventedByCasting U l.4118–4140, read by FMG l.84–90 and CMG l.115–119):
    // StopMoving, its timers held. A cultist's Dark Transformation under a fear or confuse (SPELL_ATTR5_ALLOW_WHILE_FLEEING and _CONFUSED,
    // creature.ts moduleCastRefusal). A player's cast under a control (castable.ts: only with those attributes, none on the kits) is not met.
    if ((move.kind === "flee" || move.kind === "confused") && unit.kind !== "player" && unit.cast) {
      if (move.to !== undefined) { delete move.to; emit(world, stopEvent(unit)); }
      continue;
    }
    // A jump over a gap goes through the air: what lies below on the way (a ship's hull) is no floor to follow; he lands on the far side's.
    const airborne = move.kind === "point" && move.jump === true && move.over === true;
    if (move.kind === "point") {
      const step = move.speed * (move.jump || move.charge !== undefined ? 1 : pace(unit)) * seconds;
      if (unit.fly && move.z !== undefined && unit.z !== undefined) {
        // A flier: straight through the air, the step shared between the plane and the height.
        const flat = dist(unit.pos, move.to), rise = move.z - unit.z, length = Math.hypot(flat, rise);
        const share = length <= step ? 1 : step / length;
        unit.pos = share === 1 ? { ...move.to } : moveTowards(unit.pos, move.to, flat * share);
        unit.z = share === 1 ? move.z : unit.z + rise * share;
      } else {
        const to = moveTowards(unit.pos, move.to, step);
        // A player's knockback flight (jumpTo) and a creature's (knockbackFrom) end where the room's floor does.
        if (move.jump && !move.over && (unit.kind === "player" || move.knock) && ground && unit.z !== undefined && ground(to.x, to.y, unit.z) === undefined) move.to = { ...unit.pos };
        else unit.pos = to;
      }
      if (unit.pos.x === move.to.x && unit.pos.y === move.to.y && (!unit.fly || move.z === undefined || unit.z === move.z)) {
        // A creature's jump ends into the generator under it (moveJump).
        unit.move = move.resume ?? { kind: "none" };
        unit.ai.arrived = move.id;
        emit(world, stopEvent(unit));
        if (move.charge !== undefined) chargeHooks.arrived!(world, unit, move.charge);
      }
    } else if (move.kind === "confused") {
      confusedStep(world, unit, move, ground, seconds);
    } else if (move.kind === "flee") {
      // FleeingMovementGenerator::DoUpdate (FMG l.79–102): a new point once the timer passed and the run ended.
      if (move.to === undefined && world.time >= move.next) fleeTarget(world, unit, move, ground);
      if (move.to !== undefined) {
        unit.pos = moveTowards(unit.pos, move.to, unit.runSpeed * pace(unit) * seconds);
        if (unit.pos.x === move.to.x && unit.pos.y === move.to.y) { delete move.to; emit(world, stopEvent(unit)); }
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
      // With a range (ChaseRange(float), MotionMaster.cpp l.46: MaxRange = range + CONTACT_DISTANCE, MaxTolerance = range):
      // maxRange = range + CONTACT_DISTANCE + chase range, maxTarget = range + chase range (TMG l.255–256).
      const chaseRange = unit.combatReach + target.combatReach;
      const cut = move.range === undefined ? CONTACT_DISTANCE + chaseRange : move.range + chaseRange;
      const d = dist(unit.pos, target.pos);
      if (!move.moving) {
        unit.facing = angleTo(unit.pos, target.pos);
        if (d <= (move.range === undefined ? meleeRange(unit, target) : move.range + CONTACT_DISTANCE + chaseRange)) continue;
        move.moving = true;
      }
      if (!move.to || dist(move.to, target.pos) > REPATH) {
        move.to = { ...target.pos };
        // A flier's way ends at its prey's own height.
        emit(world, { e: "move", unit: unit.id, to: { ...target.pos }, ...(unit.fly && unit.z !== undefined && target.z !== undefined ? { z: target.z } : {}), speed: unit.runSpeed });
      }
      const left = dist(unit.pos, move.to) - cut;
      // Arrived, but for the rounding of the last step: without it a chaser could stay a hair short, and moving, for good.
      if (left <= 1e-6) {
        move.moving = false;
        delete move.to;
        emit(world, stopEvent(unit));
        continue;
      }
      let step = unit.runSpeed * pace(unit) * seconds;
      if (unit.fly && unit.z !== undefined && target.z !== undefined) {
        // Straight through the air: down (or up) by as much of the height as of the way.
        const way = dist(unit.pos, move.to), drop = target.z - unit.z;
        step = Math.min(step * way / Math.hypot(way, drop), left);
        unit.z += drop * step / way;
      }
      unit.pos = moveTowards(unit.pos, move.to, Math.min(step, left));
      unit.facing = angleTo(unit.pos, target.pos);
    }
    // A walker stands on the floor wherever it is (a flier keeps its height).
    if (!ground || unit.z === undefined || unit.fly) continue;
    if (!airborne) unit.z = ground(unit.pos.x, unit.pos.y, unit.z) ?? unit.z;
    else if (unit.move !== move) unit.z = ground(unit.pos.x, unit.pos.y, unit.z + LANDING_ABOVE) ?? unit.z;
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
