// Two places a mechanic rule gives by a middle: beside what turns round it (rule "wheel": the Twilight Cutters between Halion's orbs), and out
// from it (rule "outward": Fiery Combustion and Soul Consumption, which leave burning ground by their stacks). mod-playerbots' Halion does both
// (src/Ai/Raid/RS: the tank leads the group round behind the beam; a marked player runs to the edge).

import type { Vec } from "./geometry.ts";
import type { Unit } from "./types.ts";
import type { Zone } from "./boss.ts";
import { angleTo, dist, offset } from "./geometry.ts";

/** Spokes that turn round a middle: clockwise, `speed` rad a second; they hurt from `from` (its angles are the arms' then, or now while they hurt) to `until`. */
export interface Wheel { middle: Vec; arms: readonly number[]; speed: number; from: number; until: number }

const TURN = 2 * Math.PI;
const ahead = (from: number, to: number): number => (((to - from) % TURN) + TURN) % TURN;

/**
 * The place nearest to `spot` at its distance from the middle that no arm passes within `clear` yards until they stop hurting; where there is
 * none, just behind the arm that has passed, which then has to be followed. While they hurt, only between the two arms he stands between: nobody
 * walks through them [I]. So the group walks a few seconds before the arms shoot and mostly stands otherwise, as raids do. `flank`: the one who
 * holds the boss takes a bearing at which the group, a quarter turn on and that far from the middle, stands clear as well.
 */
export function wheelSpot(unit: Unit, wheel: Wheel | null, middle: Vec, spot: Vec, now: number, flank?: number, clear = 4.2): Vec {
  if (!wheel || wheel.from === Infinity) return spot;
  const distance = Math.max(1, dist(spot, middle)), at = angleTo(middle, spot), stands = angleTo(middle, unit.pos), hurting = now >= wheel.from;
  const sweep = (wheel.speed * (wheel.until - Math.max(now, wheel.from))) / 1000;
  const width = (yards: number): number => Math.asin(Math.min(1, clear / yards));
  const gaps = wheel.arms.map((arm) => ({ arm, wide: Math.min(TURN, ...wheel.arms.filter((a) => a !== arm).map((a) => ahead(arm, a))) }));
  const free = (b: number, margin: number): boolean => gaps.some((g) => { const own = ahead(g.arm, b); return own >= margin && own <= g.wide - sweep - margin; });
  const own = gaps.filter((g) => !hurting || ahead(g.arm, stands) < g.wide), margin = width(distance);
  const inOwn = (b: number): boolean => own.some((g) => ahead(g.arm, b) < g.wide);
  for (const also of flank === undefined ? [undefined] : [flank, undefined]) for (let i = 0; i <= 120; i++) {
    const b = at + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 60;
    if (inOwn(b) && free(b, margin) && (also === undefined || free(b + Math.PI / 2, width(also)))) return i === 0 ? spot : offset(middle, b, distance);
  }
  const behind = own.map((g) => g.arm + margin * 1.1).sort((a, b) => apart(a, at) - apart(b, at))[0]!;
  return offset(middle, behind, distance);
}
const apart = (a: number, b: number): number => Math.min(ahead(a, b), ahead(b, a));

/**
 * From the middle out on the side his own place lies, `distance` from it, `aside` rad off his place's bearing (0: straight out); the nearest
 * such way without burning ground, while there is a floor.
 */
export function outwardSpot(own: Vec, middle: Vec, distance: number, aside: number, zones: readonly Zone[], open: (p: Vec) => boolean): Vec {
  const way = dist(own, middle) < 1 ? 0 : angleTo(middle, own);
  for (let i = 0; i < 14; i++) {
    const p = offset(middle, way + (i % 2 ? -1 : 1) * (aside + (Math.floor(i / 2) * Math.PI) / 12), distance);
    if (open(p) && !zones.some((z) => dist(z.pos, p) <= z.radius + 1)) return p;
  }
  return offset(middle, way + aside, distance);
}
