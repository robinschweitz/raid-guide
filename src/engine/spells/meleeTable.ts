// The one-roll melee outcome table (stage S2a1, docs/superpowers/specs/2026-11-23-blood-dk-s2-design.md "Melee") and
// Position::HasInArc: a leaf module (types only), which combat.ts (the boss's rollMelee) and melee.ts (the player's
// tables) both use. melee.ts re-exports it.

import type { Unit } from "../types.ts";

const f = Math.fround;

/** MeleeHitOutcome (Unit.h): the results of the one-roll table; evade is not built (no evading creature here). */
export type MeleeOutcome = "miss" | "dodge" | "parry" | "block" | "glancing" | "crushing" | "crit" | "normal";

/**
 * The inner RollMeleeOutcomeAgainst's input (U l.3012–3189), in hundredths of a percent as int32: the chances, the
 * glancing band (null: the attacker cannot glance), the crushing band (null: none) and the skill bonus,
 * 4 × (attacker's weapon skill − victim's maximum skill for the attacker's level, l.3029), which each avoidance loses.
 * The callers put 0 where AzerothCore skips a band (from behind, a casting victim, a creature's NO_DODGE …): every band
 * checks `tmp > 0` first, so a 0 is a skip.
 */
export interface MeleeTable { miss: number; dodge: number; parry: number; block: number; glancing: number | null; crushing: number | null; crit: number; skillBonus: number }

/**
 * The one roll (U l.3029–3189) of `roll` (urand(0, 10000), U l.3031) through the table: miss (l.3037–3043); dodge, parry
 * and block after the skill bonus (`(tmp -= skillBonus) > 0`, l.3072, l.3104, l.3121); glancing (l.3144–3148); crushing,
 * which has no `tmp > 0` check (l.3168–3172); crit (l.3177–3186); else normal. A creature's NO_CRIT (l.3182–3185) lands
 * in normal, which is the same as a crit band of 0: the crit band is the last.
 */
export function meleeOutcome(roll: number, t: MeleeTable): MeleeOutcome {
  let sum = 0, tmp = t.miss;
  if (tmp > 0 && roll < (sum += tmp)) return "miss";
  tmp = t.dodge;
  if (tmp > 0 && (tmp -= t.skillBonus) > 0 && roll < (sum += tmp)) return "dodge";
  tmp = t.parry;
  if (tmp > 0 && (tmp -= t.skillBonus) > 0 && roll < (sum += tmp)) return "parry";
  tmp = t.block;
  if (tmp > 0 && (tmp -= t.skillBonus) > 0 && roll < (sum += tmp)) return "block";
  if (t.glancing !== null && t.glancing > 0 && roll < (sum += t.glancing)) return "glancing";
  if (t.crushing !== null && roll < (sum += t.crushing)) return "crushing";
  if (t.crit > 0 && roll < (sum += t.crit)) return "crit";
  return "normal";
}

/** Position::NormalizeOrientation (Position.h l.238–250): into [0, 2π), in float. */
function normalize(o: number): number {
  const TWO_PI = f(2 * Math.PI);
  if (o < 0) return f(f(-(f(-o) % TWO_PI)) + TWO_PI);
  return f(o % TWO_PI);
}

/**
 * Position::HasInArc (Position.cpp l.148–181) without the target radius: `obj` within `arc` centred on `unit`'s facing.
 * The engine's facing and angleTo are AzerothCore's orientation and GetAngle (Position.h l.193–196, atan2 of dy, dx).
 * The move into −π … π subtracts the double 2.0f × M_PI (l.163), then stores the float.
 */
export function hasInArc(unit: Unit, obj: Unit, arc: number): boolean {
  if (unit === obj) return true;
  arc = normalize(arc);
  let angle = normalize(f(normalize(f(Math.atan2(obj.pos.y - unit.pos.y, obj.pos.x - unit.pos.x))) - f(unit.facing)));
  if (angle > Math.PI) angle = f(angle - 2 * Math.PI);
  return angle >= -(arc / 2) && angle <= arc / 2;
}
