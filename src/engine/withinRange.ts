/**
 * A place from which a healer or a ranged damage dealer can work, where the ground is taken away bit by bit (BossModule.staysInRange, 24 Dec
 * 2026). Professor Putricide's slime puddles grow: each time the bots stepped just out of one, and no place of the playbook was free any more,
 * they ended up to 60 yd from the tank and healed nobody while he died (10H seed 3). The distances and the choice are ours [I].
 */
import type { Order, Unit, World } from "./types.ts";
import type { RoomDef, Zone } from "./boss.ts";
import { dist, offset, type Vec } from "./geometry.ts";
import { inWorld } from "./world.ts";

/** At most this far (yd) from whom he works on: heals reach 40, most ranged spells 30–36 and the boss's hitbox. */
const RANGE = { healer: 33, ranged: 28 };
/** The place he was sent to stays while it is no farther than this beyond the range (the boss and the tank move). */
const SLACK = 3;
/** How far a place keeps from burning ground, and one he already has. */
const CLEAR = 2.5, KEPT = 1;
/** How far apart they stand where there is room (the Unbound Plague jumps and the goo splashes nearer than that). */
const APART = 6;
const STEP = 2.5, RINGS = 18, TURNS = 24;

const burns = (p: Vec, zones: readonly Zone[], margin: number): boolean => zones.some((z) => dist(z.pos, p) <= z.radius + margin);

/** Whether the straight way from one to the other leads through burning ground. */
function through(from: Vec, to: Vec, zones: readonly Zone[]): boolean {
  const way = dist(from, to), steps = Math.ceil(way / 2);
  for (let i = 1; i < steps; i++) {
    const p = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
    if (zones.some((z) => dist(z.pos, p) < z.radius && dist(z.pos, from) > z.radius)) return true;
  }
  return false;
}

/** The order with its place moved to clear ground in range, if its own burns or is out of range; a moving rule's order stays as it is. */
export function withinRange(world: World, b: Unit, unit: Unit, order: Order, zones: readonly Zone[], ground: RoomDef["ground"], z: number): Order {
  if ((unit.role !== "healer" && unit.role !== "ranged") || order.mode === "mechanic") return order;
  const all = inWorld(world).filter((u) => u.kind === "player" && u.alive);
  const held = b.target === null ? undefined : world.units[b.target];
  const on = unit.role === "healer" ? (held?.alive && held.role === "tank" && held !== unit ? held : all.find((u) => u.role === "tank")) : b;
  if (!on) return order;
  const range = RANGE[unit.role];
  const fine = (p: Vec, margin: number, slack: number) => dist(p, on.pos) <= range + slack && !burns(p, zones, margin);
  if (fine(order.spot, KEPT, SLACK)) return order;
  const before = world.run!.orders[unit.id];
  if (before?.inRange && fine(before.spot, KEPT, SLACK)) return { ...order, spot: before.spot, leash: 1.5, inRange: true };
  const others = all.flatMap((u) => { const o = u === unit ? null : world.run!.orders[u.id]; return o ? [o.spot] : []; });
  let best: Vec | null = null, least = Infinity;
  for (let ring = 0; ring <= RINGS; ring++) for (let i = 0; i < (ring ? TURNS : 1); i++) {
    const p = offset(unit.pos, (i * 2 * Math.PI) / TURNS, ring * STEP);
    if (!fine(p, CLEAR, 0) || (ground !== undefined && ground(p.x, p.y, z) === undefined)) continue;
    const near = others.reduce((m, q) => Math.min(m, dist(p, q)), APART);
    const cost = ring * STEP + dist(p, order.spot) / 4 + 3 * (APART - near) + (through(unit.pos, p, zones) ? 25 : 0);
    if (cost < least) { best = p; least = cost; }
  }
  return best ? { ...order, spot: best, leash: 1.5, inRange: true } : order;
}

/** Where a walk may turn: this far outside a burning place's edge; a yard through one counts as many yards of walk as this [I]. */
const BESIDE = 1.5, BURNING_YARD = 7, CORNERS = 10;

/** How many yards of the straight way from `a` to `b` lie within the zones. */
export function burningYards(a: Vec, b: Vec, zones: readonly Zone[]): number {
  const way = dist(a, b);
  if (way < 0.01) return 0;
  const ux = (b.x - a.x) / way, uy = (b.y - a.y) / way;
  let sum = 0;
  for (const zone of zones) {
    const rx = zone.pos.x - a.x, ry = zone.pos.y - a.y, along = rx * ux + ry * uy, side = rx * -uy + ry * ux, r = zone.radius + 0.5;
    if (Math.abs(side) >= r) continue;
    const half = Math.sqrt(r * r - side * side);
    sum += Math.max(0, Math.min(way, along + half) - Math.max(0, along - half));
  }
  return sum;
}

/**
 * The next point of the walk from `from` to `to` with the least burning ground on it, by corners set round every burning place (Dijkstra):
 * among large puddles lying side by side the one step aside of bots.ts `around` found no free point and the bots walked straight through.
 */
export function wayRound(from: Vec, to: Vec, zones: readonly Zone[], open: (p: Vec) => boolean): Vec {
  if (burningYards(from, to, zones) === 0) return to;
  const nodes: Vec[] = [from, to];
  for (const zone of zones) for (let i = 0; i < CORNERS; i++) {
    const p = offset(zone.pos, (i * 2 * Math.PI) / CORNERS, (zone.radius + 0.5) / Math.cos(Math.PI / CORNERS) + BESIDE);
    // A corner he stands at is no turn: the way on from it is the way on from here.
    if (dist(from, p) > 0.5 && open(p) && !burns(p, zones, 0.5)) nodes.push(p);
  }
  const cost = nodes.map((_, i) => (i ? Infinity : 0)), before = nodes.map(() => 0), done = nodes.map(() => false);
  for (;;) {
    let at = -1;
    for (let i = 0; i < nodes.length; i++) if (!done[i] && cost[i]! < Infinity && (at < 0 || cost[i]! < cost[at]!)) at = i;
    if (at < 0 || at === 1) break;
    done[at] = true;
    for (let i = 1; i < nodes.length; i++) {
      if (done[i]) continue;
      const least = cost[at]! + dist(nodes[at]!, nodes[i]!);
      if (least >= cost[i]!) continue;
      const c = least + BURNING_YARD * burningYards(nodes[at]!, nodes[i]!, zones);
      if (c < cost[i]!) { cost[i] = c; before[i] = at; }
    }
  }
  let next = 1;
  while (before[next] !== 0) next = before[next]!;
  return nodes[next]!;
}

/** A place at the same distance round `at` that does not burn, the nearest to `spot`; `spot` itself if every one does. */
export function clearRound(at: Vec, spot: Vec, zones: readonly Zone[]): Vec {
  if (!burns(spot, zones, 0.5)) return spot;
  const angle = Math.atan2(spot.y - at.y, spot.x - at.x), away = dist(at, spot);
  for (let i = 1; i <= 12; i++) for (const side of [1, -1]) {
    const p = offset(at, angle + (side * i * Math.PI) / 12, away);
    if (!burns(p, zones, 0.5)) return p;
  }
  return spot;
}
