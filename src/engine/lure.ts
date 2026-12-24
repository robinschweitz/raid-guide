/**
 * Whom a hunter follows that shrinks with everyone it burns on its way (boss.ts "lure", 24 Dec 2026): the Blood Prince Council's Ball of
 * Inferno Flame, which loses one of its 20 stacks with every flare (71756) and bursts at him on all near him. So he does not simply run from
 * it: he runs where it passes the raid for as long as it can, and is away from the others when it reaches him. How he weighs that is ours [I].
 */
import type { Unit, World } from "./types.ts";
import type { MechanicDef, RoomDef, Zone } from "./boss.ts";
import { angleTo, dist, moveTowards, offset, type Vec } from "./geometry.ts";
import { stacksOf } from "./combat.ts";
import { pace } from "./movement.ts";
import { inWorld } from "./world.ts";

const RUN = 7;
/** The legs he thinks of, in 24 directions, and standing still; the step of the look ahead (ms), and how far it looks. */
const LEGS = [8, 14, 22, 30], STEP = 200, AHEAD = 60;
/** A stack still on it as it bursts, for himself and for each other player it would hit; a yard he walks. He changes his way only for this much better. */
const STACK = 1, OTHER = 0.5, YARD = 0.05, BETTER = 2;
/** A flare he bears himself (one of those near takes each): twenty of them alone nearly kill him. */
const FLARE = 0.8;

export function lureSpot(world: World, unit: Unit, def: Extract<MechanicDef, { rule: "lure" }>, aura: number, zones: readonly Zone[], ground: RoomDef["ground"], z: number): { spot: Vec; from: Unit } | null {
  const hunter = inWorld(world).find((u) => u.alive && def.hunters.includes(u.kind) && u.target === unit.id);
  if (!hunter) { delete unit.ai.lure; return null; }
  const others = inWorld(world).filter((u) => u.kind === "player" && u.alive && u !== unit).map((u) => u.pos);
  const burning = (p: Vec): boolean => zones.some((q) => dist(q.pos, p) <= q.radius + 1);
  /** The way there yard by yard, up and down the steps of the room, and off burning ground. */
  const free = (to: Vec): boolean => {
    let floor: number | undefined = unit.z ?? z;
    for (let d = 1, all = dist(unit.pos, to); d < all + 1; d++) {
      const p = moveTowards(unit.pos, to, d);
      if (ground !== undefined && (floor = ground(p.x, p.y, floor)) === undefined || burning(p)) return false;
    }
    return true;
  };
  const touch = unit.combatReach + hunter.combatReach + 0.5, speed = (RUN * Math.max(0.1, pace(unit)) * STEP) / 1000, chase = (hunter.runSpeed * pace(hunter) * STEP) / 1000;
  const cost = (to: Vec): number => {
    let me: Vec = unit.pos, it: Vec = hunter.pos, stacks = stacksOf(hunter, aura), borne = 0;
    for (let i = 0; i < AHEAD && dist(me, it) > touch; i++) {
      me = moveTowards(me, to, speed);
      it = moveTowards(it, me, chase);
      if (stacks <= 0) continue;
      const sharing = others.filter((p) => dist(p, it) <= def.burns).length, mine = dist(me, it) <= def.burns ? 1 : 0;
      if (sharing + mine > 0) { stacks--; borne += mine / (sharing + mine); }
    }
    return FLARE * borne + stacks * (STACK + OTHER * others.filter((p) => dist(p, me) <= def.bursts + 2).length) + YARD * dist(unit.pos, to);
  };
  const held = unit.ai.lure as Vec | undefined;
  let best: Vec = held && free(held) ? held : { ...unit.pos }, least = cost(best) - BETTER;
  const away = angleTo(hunter.pos, unit.pos);
  for (const leg of LEGS) for (let i = 0; i < 24; i++) {
    const p = offset(unit.pos, away + (i * Math.PI) / 12, leg);
    if (!free(p)) continue;
    const c = cost(p);
    if (c < least) { least = c; best = p; }
  }
  unit.ai.lure = best;
  return { spot: best, from: hunter };
}
