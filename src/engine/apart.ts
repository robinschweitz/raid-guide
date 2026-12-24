/**
 * Clear ground beside a burning place that keeps the raid apart (BossModule.apart, 24 Dec 2026). Rotface's Vile Gas (69240) poisons everyone
 * within 8 yd of its target, and each of them hurts everyone within 8 yd of him: the melee, all moved off a puddle under Rotface to the same
 * point 8 yd from a healer's place, died together when the gas chose that healer (25H seeds 31, 34 and 37). What counts as beside, the grid
 * and the order of preference are ours [I].
 */
import type { Unit, World } from "./types.ts";
import type { Placement } from "./playbook.ts";
import { dist, offset, type Vec } from "./geometry.ts";
import { reach } from "./models.ts";
import { inWorld } from "./world.ts";

/** A little more than the debuff's reach: the bots stand up to their leash off their places. */
const MARGIN = 0.75;
/** How far from the burning place the bots look, and in what steps (yd). */
const RINGS = [1.5, 3, 4.5, 6, 7.5, 9, 10.5, 12, 14, 16];
const TURNS = 24;

/**
 * The places of everyone the stage gives his own (mode "each"), as they are ordered now, without the unit's; for one of those also the
 * places at the boss (24 Dec 2026: Rotface 25H, seeds 131 and 167: a healer and a druid, sent off their burning places, stood 7 yd from
 * the melee as the gas chose them, and nine and five died). Those at the boss stand together anyway.
 */
function others(world: World, unit: Unit, place: Placement): Vec[] {
  const orders = world.run!.orders;
  return inWorld(world).flatMap((u) => {
    const order = u.kind === "player" && u.alive && u.id !== unit.id ? orders[u.id] : null;
    return order?.mode === "each" || (place.mode === "each" && order?.mode === "boss") ? [order.spot] : [];
  });
}

/**
 * The clear point nearest to the burning place that keeps `apart` yards from the others' places; a melee damage dealer's also in reach of
 * the boss. Where none keeps the distance, the one with the fewest of them nearer than that, of those the one that keeps the
 * most of it; null where every point burns. The one the bot was sent to
 * before stays while it holds.
 */
export function apartSpot(world: World, apart: number, b: Unit, unit: Unit, place: Placement, spot: Vec, burns: (p: Vec) => unknown): Vec | null {
  const places = others(world, unit, place), wide = apart + MARGIN;
  const gap = (p: Vec) => places.reduce((least, q) => Math.min(least, dist(p, q)), wide);
  const allowed = (p: Vec) => !burns(p) && (place.mode !== "boss" || unit.role !== "melee" || dist(p, b.pos) <= reach(unit, b) - 1);
  const before = world.run!.orders[unit.id];
  if (before?.why.zone !== undefined && before.mode === place.mode && dist(before.spot, spot) <= RINGS.at(-1)! && allowed(before.spot) && gap(before.spot) >= wide) return before.spot;
  const near = (p: Vec) => places.filter((q) => dist(p, q) < wide).length;
  let best: Vec | null = null, bestGap = -1, fewest = Infinity;
  for (const ring of RINGS) for (let i = 0; i < TURNS; i++) {
    const p = offset(spot, (i * 2 * Math.PI) / TURNS, ring);
    if (!allowed(p)) continue;
    const g = gap(p);
    if (g >= wide) return p;
    const n = near(p);
    if (n < fewest || (n === fewest && g > bestGap)) { best = p; bestGap = g; fewest = n; }
  }
  return best;
}
