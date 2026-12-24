// The Emerald Dream at Valithria Dreamwalker: who steps through a Dream Portal flies for 20 s in a phase of his own (Dream State 70766:
// SPELL_AURA_PHASE 16, SPELL_AURA_FLY, MOD_INCREASE_FLIGHT_SPEED +100 %, 20 s; Spell.dbc). Nobody outside sees, heals or hits him, nor he them.

import type { Unit, World } from "./types.ts";
import { addAura, hasAura } from "./combat.ts";
import { movePoint, stopMoving } from "./movement.ts";
import { emit } from "./world.ts";
import type { Vec } from "./geometry.ts";

export const DREAM_STATE = 70766;
const DREAM_PHASE = 16, DREAM_MS = 20000;
/** baseMoveSpeed[MOVE_FLIGHT] 7 yd/s, +100 %. */
export const DREAM_SPEED = 14;

export const dreaming = (unit: Unit): boolean => unit.phase === DREAM_PHASE;

export function enterDream(world: World, who: Unit, gate: Unit): void {
  stopMoving(world, who);
  who.phase = DREAM_PHASE;
  who.fly = true;
  addAura(world, who, DREAM_STATE, DREAM_MS, gate);
  emit(world, { e: "spell", unit: who.id, spell: DREAM_STATE, target: who.id });
}

/** Its end, by time or by death: back in the world, on the floor below. [I] The fall from the air costs nothing. */
export function dreamEnds(world: World, who: Unit, floor: (at: Vec) => number): void {
  if (!dreaming(who) || (who.alive && hasAura(who, DREAM_STATE))) return;
  delete who.phase;
  delete who.fly;
  stopMoving(world, who);
  who.z = floor(who.pos);
  emit(world, { e: "teleport", unit: who.id, pos: { ...who.pos }, z: who.z, facing: who.facing });
}

/** A dreamer's flight to a point in the air; a flight already heading there goes on. */
export function flyTo(world: World, who: Unit, to: Vec, z: number): void {
  if (who.move.kind === "point" && who.move.to.x === to.x && who.move.to.y === to.y && who.move.z === z) return;
  movePoint(world, who, to, DREAM_SPEED, 1, undefined, z);
}
