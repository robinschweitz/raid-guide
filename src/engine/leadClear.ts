/**
 * The tank leads the boss off burning ground (BossModule.leadsClear). Professor Putricide throws his Choking Gas Bombs at his own feet and
 * puddles grow round him: his tank stood on the last clear yard of his reach and the melee waited behind the bombs, out of reach of him for a
 * fifth of phase two (25 Dec 2026, 25H). As players do it, the tank now walks until the ground about the boss is clear again. The distances
 * and the choice are ours [I].
 */
import type { Unit } from "./types.ts";
import type { RoomDef, Zone } from "./boss.ts";
import { angleTo, dist, moveTowards, offset, type Vec } from "./geometry.ts";

/** The melee's ring round him: this far from his middle; so many of its points have to be clear, else he is led away. */
const RING = 6, POINTS = 12, ENOUGH = 8;
/** How far the tank looks for a place, in what steps; how clear of burning ground the way's end is (puddles grow). */
const FAR = 36, STEP = 4, CLEAR = 3;

const burns = (p: Vec, zones: readonly Zone[], margin: number): boolean => zones.some((z) => dist(z.pos, p) <= z.radius + margin);
/** How many points of the melee's ring round a boss at `at` are clear. */
const clearAbout = (at: Vec, zones: readonly Zone[], margin: number): number => {
  let n = 0;
  for (let i = 0; i < POINTS; i++) if (!burns(offset(at, (i * 2 * Math.PI) / POINTS, RING), zones, margin)) n++;
  return n;
};

/** Where the tank walks to lead him off; null: the ground about him is good enough. */
export function leadClear(b: Unit, unit: Unit, middle: Vec, zones: readonly Zone[], ground: RoomDef["ground"], z: number): Vec | null {
  const reach = b.combatReach + unit.combatReach, open = (p: Vec): boolean => ground === undefined || ground(p.x, p.y, z) !== undefined;
  /** Where he stops, following the tank to `to`: the sum of the hitboxes short of it. */
  const stops = (to: Vec): Vec => (dist(to, b.pos) <= reach ? b.pos : moveTowards(to, b.pos, reach));
  const held = unit.ai.leadTo as Vec | undefined;
  if (held && open(held) && !burns(held, zones, 0.5) && clearAbout(stops(held), zones, 1) >= ENOUGH && (dist(unit.pos, held) > 1.5 || b.move.kind === "chase" && b.move.moving)) return held;
  delete unit.ai.leadTo;
  if (clearAbout(b.pos, zones, 0.5) >= ENOUGH) return null;
  let best: Vec | null = null, least = Infinity;
  for (let ring = STEP; ring <= FAR; ring += STEP) for (let i = 0; i < 24; i++) {
    const to = offset(b.pos, angleTo(b.pos, unit.pos) + (i * Math.PI) / 12, ring);
    if (!open(to) || burns(to, zones, CLEAR)) continue;
    const at = stops(to), clear = clearAbout(at, zones, CLEAR);
    if (clear < ENOUGH || !open(at)) continue;
    // Little walking for the boss, little for the tank, not away from the middle, and as clear as it gets.
    const cost = dist(b.pos, at) + dist(unit.pos, to) / 2 + dist(at, middle) / 2 + 2 * (POINTS - clear);
    if (cost < least) { best = to; least = cost; }
  }
  if (best) unit.ai.leadTo = { x: best.x, y: best.y };
  return best;
}
