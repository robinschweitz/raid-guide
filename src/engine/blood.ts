/**
 * Three rules for what one player has to do for all (boss.ts "bite", "meet" and "trail", 24 Dec 2026), as Blood-Queen Lana'thel's fight needs
 * them (server/playbooks/lanathel.json "sources"): a thirsty vampire bites the next one in the owner's order; who is bound to others runs to
 * them; under whom the ground catches fire runs along the wall. The distances and weights are ours [I].
 */
import type { RunState, Unit, World } from "./types.ts";
import type { BiteDef, RoomDef, Zone } from "./boss.ts";
import { angleTo, dist, moveTowards, offset, type Vec } from "./geometry.ts";
import { hasAura } from "./combat.ts";
import { inWorld } from "./world.ts";

const RUN = 7;

/** In the logs a vampire bites 0.2–5 s after his thirst begins: a bot looks this long for whom (ms) [I]. */
const LOOKS = 800;
/** Whoever is busy with something else comes after everybody of his group. */
const BUSY = 500, GROUP = 1000;

/**
 * Whom this thirsty bot goes to bite: of the living who may still be bitten the first in the order of the rule's slots, there the nearest; no
 * two at the same one. He keeps his choice while it is good. Null: he has no thirst, or nobody is left.
 */
export function biteTarget(world: World, run: RunState, unit: Unit, slots: readonly string[], def: BiteDef, busy: readonly number[], looks = LOOKS): Unit | null {
  if (!def.thirsts(unit)) { delete unit.ai.bites; delete unit.ai.thirstSince; return null; }
  const since = (unit.ai.thirstSince ??= world.time) as number;
  if (world.time - since < looks) return null;
  const all = inWorld(world).filter((u) => u.kind === "player" && u.alive);
  const taken = new Set(all.filter((u) => u !== unit && def.thirsts(u)).map((u) => u.ai.bites as number | undefined));
  const held = unit.ai.bites === undefined ? undefined : world.units[unit.ai.bites as number];
  if (held && !taken.has(held.id) && def.may(world, unit, held)) return held;
  const score = (u: Unit): number => {
    const at = slots.indexOf(run.slotOf[u.id] ?? "");
    return (at < 0 ? slots.length : at) * GROUP + (busy.some((spell) => hasAura(u, spell)) ? BUSY : 0) + dist(u.pos, unit.pos);
  };
  const next = all.filter((u) => !taken.has(u.id) && def.may(world, unit, u)).sort((a, b) => score(a) - score(b) || a.id - b.id)[0];
  if (!next) { delete unit.ai.bites; return null; }
  unit.ai.bites = next.id;
  return next;
}

/** Within this long of his thirst's end a bot waits for no clear way any more: he runs through the fire (ms) [I]. */
const LATE = 5000;

/**
 * Where a thirsty bot bites `next` from: his own place when he is near enough, else 5 yd before him, on the clear side nearest to the biter
 * (24 Dec 2026: with fire before his victim a vampire waited at its edge until the thirst had him). `hurry`: straight there, through fire.
 */
export function biteSpot(world: World, unit: Unit, next: Unit, inRange: boolean, zones: readonly Zone[], ground: RoomDef["ground"], z: number): { spot: Vec; hurry: boolean } {
  if (inRange) return { spot: { ...unit.pos }, hurry: true };
  const straight = angleTo(next.pos, unit.pos);
  const hurry = world.time - ((unit.ai.thirstSince as number | undefined) ?? world.time) > 10000 - LATE;
  if (!hurry) for (let i = 0; i <= 12; i++) {
    const spot = offset(next.pos, straight + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 6), 5);
    if ((ground === undefined || ground(spot.x, spot.y, z) !== undefined) && !zones.some((q) => dist(q.pos, spot) <= q.radius + 1.5)) return { spot, hurry };
  }
  return { spot: offset(next.pos, straight, 5), hurry: true };
}

/** Where who holds `aura` meets the others who hold it: midway between them all, off burning ground. Null: he does not, or he is alone with it. */
export function meetSpot(world: World, unit: Unit, aura: number, zones: readonly Zone[], ground: RoomDef["ground"], z: number): Vec | null {
  if (!hasAura(unit, aura)) return null;
  const all = inWorld(world).filter((u) => u.kind === "player" && u.alive && hasAura(u, aura));
  if (all.length < 2) return null;
  const mid = { x: all.reduce((n, u) => n + u.pos.x, 0) / all.length, y: all.reduce((n, u) => n + u.pos.y, 0) / all.length };
  const good = (p: Vec): boolean => (ground === undefined || ground(p.x, p.y, z) !== undefined) && !zones.some((q) => dist(q.pos, p) <= q.radius + 1.5);
  // The same search for each of them, so that they all find the same place.
  for (const away of [0, 3, 6, 9, 12]) for (let i = 0; i < (away ? 12 : 1); i++) {
    const p = offset(mid, (i * Math.PI) / 6, away);
    if (good(p)) return p;
  }
  return mid;
}

/** The first patch comes this long after the shadows reach him; they burn under him for this long (s). */
const START = 2.5, LAYS = 6;
/** A yard walked, a yard of patches laid on the way to the wall, one through fire, a piece of the way along the wall without floor, on fire, or by somebody. */
const WALK = 0.5, LAID = 3, FIRE = 3, WALL = 50, BURNS = 20, SOMEONE = 4;

interface Trail { at: number; dir: 1 | -1; along: boolean }

/** Where who holds `aura` runs: to the ring of `radius` round the middle, and along it, away from what burns there already. */
export function trailSpot(world: World, unit: Unit, aura: number, radius: number, middle: Vec, zones: readonly Zone[], ground: RoomDef["ground"], z: number): Vec | null {
  if (!hasAura(unit, aura)) { delete unit.ai.trail; return null; }
  const ring = (angle: number): Vec => offset(middle, angle, radius);
  let trail = unit.ai.trail as Trail | undefined;
  if (!trail) {
    const others = inWorld(world).filter((u) => u.kind === "player" && u.alive && u !== unit).map((u) => u.pos);
    const burning = (p: Vec, margin: number): boolean => zones.some((q) => dist(q.pos, p) <= q.radius + margin);
    let least = Infinity;
    for (let i = 0; i < 36; i++) {
      const at = (i * Math.PI) / 18, start = ring(at), way = dist(unit.pos, start), early = Math.max(0, way - RUN * START);
      let walk = WALK * way + LAID * early;
      for (let d = 1; d < way; d++) if (burning(moveTowards(unit.pos, start, d), 0)) walk += FIRE;
      for (const dir of [1, -1] as const) {
        let cost = walk;
        for (let d = 0; d <= Math.max(0, RUN * LAYS - early); d += 4) {
          const p = ring(at + (dir * d) / radius);
          if (ground !== undefined && ground(p.x, p.y, z) === undefined) cost += WALL;
          if (burning(p, 3)) cost += BURNS;
          if (others.some((q) => dist(q, p) <= 5)) cost += SOMEONE;
        }
        if (cost < least) { least = cost; trail = { at, dir, along: false }; }
      }
    }
    unit.ai.trail = trail;
  }
  if (!trail!.along && dist(unit.pos, ring(trail!.at)) <= 2) trail!.along = true;
  return trail!.along ? ring(angleTo(middle, unit.pos) + (trail!.dir * 10) / radius) : ring(trail!.at);
}
