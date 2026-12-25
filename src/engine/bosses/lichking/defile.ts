// How the raid lives with Defile (25 Dec 2026): its circle grows by a tenth for each one it hits, so the raid stands clear of where it will
// land before the cast ends, and moves its whole formation, the Lich King with it, to clear ground while one lies there. Before, everybody
// walked back to his place of the stage, which lay in the circle, and one Defile covered the platform within four ticks. The distances are ours [I].

import type { Unit } from "../../types.ts";
import { angleTo, dist, moveTowards, offset, type Vec } from "../../geometry.ts";

export interface Circle { pos: Vec; radius: number }
/** The formation of a stage's places: moved by `by`, turned round its middle by `turn`. */
export interface Formation { by: Vec; turn: number }

/** The camp's distance from him in the playbook (the ranged and the healers north of him). */
const CAMP = 14;
/** Clear ground round him (the melee and the tanks stand there), and round the camp. */
const ROUND_HIM = 13, ROUND_CAMP = 9;
/** A place is this far from the circle's edge. */
const EDGE = 4;
const TURNS = 16;

const clearance = (p: Vec, circles: readonly Circle[]): number => circles.reduce((n, c) => Math.min(n, dist(p, c.pos) - c.radius), Infinity);
/** By how much a formation is too near to a circle, in yards; 0: it stands clear. */
function short(f: Formation, centre: Vec, circles: readonly Circle[]): number {
  const him = { x: centre.x + f.by.x, y: centre.y + f.by.y }, camp = offset(him, Math.PI / 2 + f.turn, CAMP);
  return Math.max(0, ROUND_HIM - clearance(him, circles)) + Math.max(0, ROUND_CAMP - clearance(camp, circles));
}

/** The formation for these circles: the one it has while that stands clear, else the clear one with the shortest way; null: the playbook's own. */
export function formationFor(had: Formation | null, centre: Vec, circles: readonly Circle[], room: number): Formation | null {
  if (!circles.length) return null;
  const now = had ?? { by: { x: 0, y: 0 }, turn: 0 };
  if (short(now, centre, circles) === 0) return had;
  let best = now, bestCost = Infinity;
  for (const r of [0, 7, 14, 20]) for (let i = 0; i < (r ? TURNS : 1); i++) for (let k = 0; k < TURNS; k++) {
    const by = offset({ x: 0, y: 0 }, (i * 2 * Math.PI) / TURNS, r), turn = (k * 2 * Math.PI) / TURNS, f = { by, turn };
    const him = { x: centre.x + by.x, y: centre.y + by.y };
    if (dist(offset(him, Math.PI / 2 + turn, CAMP), centre) > room - 6) continue;
    const swing = Math.abs(Math.atan2(Math.sin(turn - now.turn), Math.cos(turn - now.turn)));
    const cost = 100 * short(f, centre, circles) + 1.5 * dist(by, now.by) + CAMP * swing;
    if (cost < bestCost) { best = f; bestCost = cost; }
  }
  return best;
}

/** The ranged stand this far from him in phase three (the playbook's 27 to 35 yd). */
const SHOOTERS = 27;
/** From under the Vile Spirits he is drawn this far, and the ranged keep this far from them and still reach them [I]. */
const AWAY = 30, SHOOT_FROM = 18, SHOOT_TO = 32;
/**
 * Phase three: he is drawn to the far side of the platform once the Vile Spirits hang where he stood, so that they fly the whole way under fire
 * and burst at one player, not among the tanks and the melee (warcraft.wiki.gg, Lich King (tactics): to one edge, and after they spawn to the
 * opposite one; ithilyn.github.io/wrath/icc/king-arthas: a path from edge to edge). The raid stays there until the next ones hang; the
 * distances are ours [I] (25 Dec 2026).
 */
export function kiteFormation(had: Formation | null, centre: Vec, circles: readonly Circle[], spirits: Vec | null, room: number): Formation | null {
  const now = had ?? { by: { x: 0, y: 0 }, turn: 0 };
  const him = (f: Formation): Vec => ({ x: centre.x + f.by.x, y: centre.y + f.by.y }), shooters = (f: Formation): Vec => offset(him(f), Math.PI / 2 + f.turn, SHOOTERS);
  const near = (f: Formation): number => {
    if (!spirits) return 0;
    const d = dist(shooters(f), spirits);
    return Math.max(0, AWAY - dist(him(f), spirits)) + Math.max(0, SHOOT_FROM - d, d - SHOOT_TO);
  };
  if (short(now, centre, circles) === 0 && near(now) === 0) return had;
  let best = now, bestCost = Infinity;
  for (const r of [0, 7, 14, 20, 26]) for (let i = 0; i < (r ? TURNS : 1); i++) for (let k = 0; k < TURNS; k++) {
    const f = { by: offset({ x: 0, y: 0 }, (i * 2 * Math.PI) / TURNS, r), turn: (k * 2 * Math.PI) / TURNS };
    if (dist(shooters(f), centre) > room - 6) continue;
    const cost = 100 * short(f, centre, circles) + 10 * near(f) + dist(f.by, now.by) + 1.5 * dist(shooters(f), shooters(now));
    if (cost < bestCost) { best = f; bestCost = cost; }
  }
  return best;
}

/** Where the raid stands in his winter: this far out, over this arc to each side of north (the playbook's places). */
const OUT = 50, ARC = 0.75;
/** How far to the side of the raid the second tank stands in his winter: to the west of a raid in the north. The main tank stands behind it. */
export const TANK_SIDE = 0.75;
/** The ring's floor has a gap in the west, before the throne (ground.ts, 155 to 205 degrees): nobody has his place in the winter this near to it [I]. */
const GAP = 0.6;
/** Someone who has to go there: the turn from the raid's middle to his place (a tank's), and how much his way counts. */
export interface Goer { pos: Vec; side: number; weight: number }
/**
 * In his winter the places only turn round him: to the side everybody reaches soonest, the tanks above all (25 Dec 2026: they came out on the
 * far side and walked half the ring, while the first Raging Spirit killed the healers), with the Defiles clear of all of it. It stays so for the
 * whole winter.
 */
export function winterFormation(had: Formation | null, centre: Vec, circles: readonly Circle[], goers: readonly Goer[]): Formation | null {
  const near = (turn: number) => [-ARC, -ARC / 2, 0, ARC / 2, ARC].reduce((n, a) => n + Math.max(0, EDGE + 2 - clearance(offset(centre, Math.PI / 2 + turn + a, OUT), circles)), 0)
    + [-ARC, 0, ARC].reduce((n, a) => n + 20 * Math.max(0, GAP - Math.abs(Math.atan2(Math.sin(turn + a - Math.PI / 2), Math.cos(turn + a - Math.PI / 2)))), 0);
  if (had && dist(had.by, { x: 0, y: 0 }) < 0.1 && near(had.turn) === 0) return had;
  if (!circles.length) return null;
  const all = goers.reduce((n, g) => n + g.weight, 0) || 1;
  let best = 0, bestCost = Infinity;
  for (let k = 0; k < 2 * TURNS; k++) {
    const turn = (k * Math.PI) / TURNS, cost = 100 * near(turn) + goers.reduce((n, g) => n + g.weight * dist(g.pos, offset(centre, Math.PI / 2 + turn + g.side, OUT)), 0) / all;
    if (cost < bestCost) { best = turn; bestCost = cost; }
  }
  return { by: { x: 0, y: 0 }, turn: best };
}

/** A place of the stage in this formation, on clear ground: itself, or the nearest that is clear and `open`. */
export function placeIn(f: Formation | null, p: Vec, centre: Vec, circles: readonly Circle[], open: (p: Vec) => boolean): Vec {
  let at = p;
  if (f) {
    at = offset({ x: centre.x + f.by.x, y: centre.y + f.by.y }, angleTo(centre, p) + f.turn, dist(centre, p));
    if (f.by.x || f.by.y) for (let d = dist(at, centre); d > 5 && !open(at); d -= 2) at = offset(centre, angleTo(centre, at), d);
  }
  if (clearance(at, circles) >= EDGE) return at;
  for (const ring of [3, 6, 9, 12, 16, 20, 25, 30]) {
    const near = Array.from({ length: 24 }, (_, i) => offset(at, (i * Math.PI) / 12, ring)).filter((q) => open(q) && clearance(q, circles) >= EDGE).sort((a, b) => dist(a, centre) - dist(b, centre));
    if (near[0]) return near[0];
  }
  return at;
}

/**
 * Where on the ring's inner edge (`rim` from the middle) he comes out as the winter begins: as near to his place's `angle` as the time `left`
 * until it hurts lets him, and not through a Defile; else straight outwards. Near the middle every way out is as long: there a way not longer than
 * the shortest by LATE counts too (25 Dec 2026: both tanks came out in the west, the raid was in the east, and a healer died to the first Raging Spirit).
 * `had`: the way he took a moment ago; he keeps it while it is free and hardly longer than the shortest (25 Dec 2026: chosen anew five times a
 * second it jumped from side to side, and near the rim it led along the inside of the winter instead of out of it).
 */
export function wayOut(unit: Unit, centre: Vec, angle: number, rim: number, left: number, circles: readonly Circle[], had?: Vec): Vec {
  const own = angleTo(centre, unit.pos), turn = Math.atan2(Math.sin(angle - own), Math.cos(angle - own)), far = Math.max((unit.runSpeed * left) / 1000, rim - dist(unit.pos, centre)) + (left > 0 ? LATE : 0);
  const free = (p: Vec) => !Array.from({ length: Math.ceil(dist(unit.pos, p) / 3) + 1 }, (_, i) => moveTowards(unit.pos, p, i * 3)).some((q) => clearance(q, circles) < 1);
  // The shortest way that no Defile bars (25 Dec 2026: with one on each side of the straight way the raid went back over the middle, eleven seconds in his winter).
  const open = Array.from({ length: 48 }, (_, i) => offset(centre, own + (i * Math.PI) / 24, rim)).filter((p) => clearance(p, circles) >= 1 && free(p))
    .sort((a, b) => dist(a, unit.pos) - dist(b, unit.pos))[0];
  // The way to his own place comes first, when it is free and in time: the tanks have to come out with the raid.
  const place = offset(centre, angle, rim);
  if (left > 0 && dist(unit.pos, place) <= far && free(place)) return place;
  if (had && free(had) && (!open || dist(had, unit.pos) <= Math.max((unit.runSpeed * left) / 1000, dist(open, unit.pos)) + LATE)) return had;
  for (const part of [1, 0.8, 0.6, 0.4, 0.2]) {
    const p = offset(centre, own + turn * part, rim);
    if (dist(unit.pos, p) <= far && free(p)) return p;
  }
  if (open) return open;
  // Straight outwards, or beside the Defile that lies there: the walker goes round it.
  for (let i = 0; i < 24; i++) {
    const p = offset(centre, own + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.1 * (turn < 0 ? 1 : -1), rim);
    if (clearance(p, circles) >= EDGE) return p;
  }
  return offset(centre, own, rim);
}
/** He may still be this many yards inside as it begins to hurt: a tick or two [I]. */
const LATE = 8;

/** Yards everybody keeps from where it will land: its first tick comes a second later. */
const KEEP = 15;
/**
 * Where a player steps while it is cast at `marked`, who runs to `to`; null: he stands far enough off. Not into a Defile that still lies there,
 * nor through one: nobody walks into it, so the whole raid stood where the new one landed (25 Dec 2026).
 */
export function stepAside(unit: Unit, marked: Unit, to: Vec, left: number, open: (p: Vec) => boolean, burns: readonly Circle[] = []): Vec | null {
  const lands = moveTowards(marked.pos, to, (marked.runSpeed * left) / 1000);
  if (dist(unit.pos, lands) >= KEEP) return null;
  const away = dist(unit.pos, lands) > 0.1 ? angleTo(lands, unit.pos) : angleTo(to, marked.pos);
  const free = (p: Vec) => [0.5, 1].every((part) => clearance({ x: unit.pos.x + (p.x - unit.pos.x) * part, y: unit.pos.y + (p.y - unit.pos.y) * part }, burns) >= 0.5);
  for (const turn of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6, 2.2, -2.2, Math.PI]) {
    const p = offset(lands, away + turn, KEEP + 1);
    if (open(p) && free(p)) return p;
  }
  return null;
}

/** The shortest way out of the circle he stands in, to MARGIN past its edge, with a floor there and no other circle; null: he stands in none. */
const MARGIN = 5;
export function straightOut(from: Vec, circles: readonly Circle[], open: (p: Vec) => boolean): Vec | null {
  const c = circles.find((x) => dist(from, x.pos) < x.radius + 1);
  if (!c) return null;
  const away = dist(from, c.pos) > 0.1 ? angleTo(c.pos, from) : 0;
  // The nearest one on the rim, so that at the platform's edge he goes on the way he began and does not turn back and forth.
  const rim = Array.from({ length: 48 }, (_, i) => offset(c.pos, away + (i * Math.PI) / 24, c.radius + MARGIN)).filter(open).sort((p, q) => dist(p, from) - dist(q, from));
  return rim.find((p) => clearance(p, circles) > 1) ?? rim[0] ?? null;
}
