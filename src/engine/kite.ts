// Two moving rules for creatures that are walked and not fought (boss.ts MechanicDef "kite" and "lead"), as Rotface's oozes need them
// (server/playbooks/rotface.json "sources"): one tank draws the Big Ooze round the outer room ahead of the flood and never stops in its
// reach; a player with Mutated Infection, or with a Little Ooze after him, brings it to the big one, or to the next little one while there is
// none. The distances are ours [I].

import type { Unit, World } from "./types.ts";
import type { Zone } from "./boss.ts";
import { angleTo, dist, offset, type Vec } from "./geometry.ts";
import { hasAura } from "./combat.ts";
import { inWorld } from "./world.ts";

/** The kiter goes on once the creature is this near to where he stands: outside the Big Ooze's 10 yd of damage. */
export const KITE_NEAR = 14;
/** A new place is at least this far from it. */
const KITE_FAR = 24;
/** How near he comes to one that is not on a tank yet, or to the one he waits at: in reach of his taunt (30 yd), outside its damage (10 yd). */
const KITE_TAUNT = 18;
/** The way there keeps this far from it: outside its melee reach. */
const KITE_PASS = 9;
/** The rings he walks on, from the middle of the room: more than the Big Ooze's 10 yd outside the raid's own places (20 yd). */
const KITE_RINGS = [31, 35, 38];

/** Neither he nor the creature behind him comes nearer to the middle than this where there is another way: the raid stands there. */
const INNER = 25;

const burns = (p: Vec, zones: readonly Zone[], margin = 1): boolean => zones.some((z) => dist(z.pos, p) <= z.radius + margin);

/** The least distance from `p` to the straight way from `a` to `b`. */
export function wayDistance(p: Vec, a: Vec, b: Vec): number {
  const length = dist(a, b);
  if (length < 1e-6) return dist(p, a);
  const along = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (length * length)));
  return dist(p, { x: a.x + (b.x - a.x) * along, y: a.y + (b.y - a.y) * along });
}

/** How many yards of the straight way from `a` to `b` lie on burning ground, by steps of one yard. */
export function burningWay(a: Vec, b: Vec, zones: readonly Zone[]): number {
  if (!zones.length) return 0;
  const steps = Math.ceil(dist(a, b));
  let burning = 0;
  for (let i = 1; i <= steps; i++) if (burns({ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps }, zones, 0)) burning++;
  return burning;
}
/** What a yard through burning ground costs beside a yard's walk: Rotface's flood slows him by 10 % a second in heroic, down to a stand (24 Dec 2026). */
const BURNING_WAY = 5;

/**
 * Where the kiter stands now: his last place while it is good (the creature not near it, no burning ground there or on the way, the way open),
 * else the ring place that costs least: its way, burning ground there and on the way (`zones`) and ground that burns next (`soon`), a way close
 * by the creature, a place near it, and a way for him or for it through the raid's places in the middle.
 */
export function kiteSpot(bot: Unit, kited: Unit, middle: Vec, zones: readonly Zone[], soon: readonly Zone[], near = KITE_NEAR, far = KITE_FAR): Vec {
  // Not on him: up to it, or waiting beside it, on the side he comes from.
  if (kited.target !== bot.id) {
    delete bot.ai.kite;
    const own = angleTo(kited.pos, bot.pos), turns = Array.from({ length: 24 }, (_, i) => ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 12);
    const places = turns.map((turn) => offset(kited.pos, own + turn, KITE_TAUNT)).filter((p) => dist(p, middle) <= KITE_RINGS[2]!);
    return places.find((p) => !burns(p, zones)) ?? places[0] ?? bot.pos;
  }
  const held = bot.ai.kite as Vec | undefined;
  const pass = Math.min(KITE_PASS, Math.max(0, dist(bot.pos, kited.pos) - 0.5));
  if (held && dist(held, kited.pos) > near && !burns(held, zones) && burningWay(bot.pos, held, zones) === 0 && wayDistance(kited.pos, bot.pos, held) >= pass) return held;
  let best: Vec = bot.pos, bestScore = Infinity;
  for (const ring of KITE_RINGS) for (let i = 0; i < 36; i++) {
    const p = offset(middle, (i * Math.PI) / 18, ring);
    const score = dist(p, bot.pos) + (burns(p, zones) ? 80 : burns(p, soon) ? 30 : 0) + BURNING_WAY * burningWay(bot.pos, p, zones)
      + 12 * Math.max(0, pass - wayDistance(kited.pos, bot.pos, p)) + 8 * Math.max(0, far - dist(p, kited.pos))
      + 6 * Math.max(0, INNER - wayDistance(middle, bot.pos, p)) + 3 * Math.max(0, INNER - wayDistance(middle, kited.pos, p));
    if (score < bestScore) { best = p; bestScore = score; }
  }
  bot.ai.kite = { x: best.x, y: best.y };
  return best;
}

/** The creature the kiter draws: the nearest of the first of these kinds that is there; none that already casts its end (`busy`). */
export function kitedBy(world: World, bot: Unit, kinds: readonly string[], busy: number | undefined): Unit | null {
  for (const kind of kinds) {
    const unit = inWorld(world).filter((u) => u.kind === kind && u.alive && (busy === undefined || u.cast?.spell !== busy))
      .sort((a, b) => dist(a.pos, bot.pos) - dist(b.pos, bot.pos) || a.id - b.id)[0];
    if (unit) return unit;
  }
  return null;
}

/** How near a bearer without his creature yet waits (outside 10 yd of damage), and how far past the goal he runs with it behind him. */
const LEAD_WAIT = 12, LEAD_JOIN = 3;
/** How far from the middle the first one waits for the second. */
const LEAD_RING = 25;

/**
 * Where a player who bears `aura`, or whom one of `hunters` follows, brings it: to the nearest of `to` (first kind first; not his own), else
 * to a place at the edge as far from burning ground as there is. With two such creatures and nothing else to bring them to, the older one's
 * player waits at the edge and the other comes. Null: he bears nothing.
 */
export function leadSpot(world: World, unit: Unit, aura: number, hunters: readonly string[], to: readonly string[], busy: number | undefined,
  middle: Vec, zones: readonly Zone[], soon: readonly Zone[], near = LEAD_WAIT): { spot: Vec; at: Unit | null } | null {
  const all = inWorld(world), hunter = all.find((u) => u.alive && hunters.includes(u.kind) && u.target === unit.id);
  if (!hunter && !hasAura(unit, aura)) { delete unit.ai.lead; return null; }
  const goal = to.map((kind) => all.filter((u) => u.kind === kind && u.alive && u !== hunter && u.target !== unit.id && (busy === undefined || u.cast?.spell !== busy))
    .sort((a, b) => dist(a.pos, unit.pos) - dist(b.pos, unit.pos) || a.id - b.id)[0]).find((u) => u !== undefined);
  if (goal && !(hunter && hunter.kind === goal.kind && hunter.id < goal.id)) {
    // Without his creature on the clear side of the goal nearest to him; with it just past the goal, so that it runs through.
    const away = hunter ? LEAD_JOIN : near, own = hunter ? angleTo(hunter.pos, goal.pos) : angleTo(goal.pos, unit.pos);
    const turns = Array.from({ length: 24 }, (_, i) => ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 12);
    const places = turns.map((turn) => offset(goal.pos, own + turn, away));
    return { spot: places.find((p) => !burns(p, zones)) ?? places[0]!, at: goal };
  }
  // Held once chosen while it stays clear, so that the other one finds him there.
  const held = unit.ai.lead as Vec | undefined;
  if (held && !burns(held, zones)) return { spot: held, at: null };
  let best: Vec | null = null, bestScore = -Infinity;
  for (let i = 0; i < 24; i++) {
    const p = offset(middle, (i * Math.PI) / 12, LEAD_RING);
    if (burns(p, zones)) continue;
    const clear = Math.min(60, ...zones.map((z) => dist(z.pos, p) - z.radius)), later = Math.min(20, ...soon.map((z) => dist(z.pos, p) - z.radius));
    const score = clear + later - dist(p, unit.pos) / 4;
    if (score > bestScore) { best = p; bestScore = score; }
  }
  if (best) unit.ai.lead = { x: best.x, y: best.y };
  return { spot: best ?? unit.pos, at: null };
}
