// Three moving rules for what hunts or binds one player (boss.ts MechanicDef "share", "outrun" and "pass"), as Professor Putricide's fight
// needs them (server/playbooks/putricide.json "sources"): everyone runs to whom the Volatile Ooze holds and shares its eruption; whom the
// Gas Cloud follows runs from it; who has the Unbound Plague hands it on in time. The distances are ours [I].

import type { Order, Unit, World } from "./types.ts";
import type { RoomDef, Zone } from "./boss.ts";
import { angleTo, dist, moveTowards, offset, type Vec } from "./geometry.ts";
import { hasAura } from "./combat.ts";
import { pace } from "./movement.ts";
import { inWorld } from "./world.ts";
import { bossOf } from "./bosses/index.ts";

const RUN = 7;
const burns = (p: Vec, zones: readonly Zone[], margin = 1): boolean => zones.some((z) => dist(z.pos, p) <= z.radius + margin);

/** How far from the held player the others stand: within the eruption's 10 yd wherever the ooze reaches him, not on one point. */
const SHARE = [3, 5, 1.5, 7, 8.5];
/** Within how many yards he shares wherever it comes from; at how many the hunter has arrived; how many seconds before that he is there [I]. */
const SHARE_NEAR = 6, ARRIVED = 6, SHARE_EARLY = 2.5;

/** How far from every hunter the raid gathers before the first choice, at most counted; how near one is among them; how close they stand [I]. */
const FAR = 30, AMONG = 20, TOGETHER = 2, CROWD = 8;
/** Among them already: within this of the middle, where an eruption at any of them reaches all (10 yd and its reach) [I]. */
const CLOSE = 5;
/** Once half of them are together, how far from an ooze that chooses again the raid draws off, so that it has a way to walk once more [I]. */
const DRAWN = 25;
/** The gathering place holds this long: from the hunters' coming to their first choice [I]. */
const GATHERED = 12000;

/** The one place they all gather at: of a 5-yd grid the one farthest from every hunter there or coming, for the shortest walk. */
function gathering(world: World, mid: Vec, from: readonly Vec[], zones: readonly Zone[], open: (p: Vec) => boolean): Vec | null {
  const run = world.run!, held = run.gather;
  if (held && world.time < held.until && !burns(held.spot, zones, 2)) return held.spot;
  const [x, y] = world.playbook!.middle;
  let best: Vec | null = null, bestScore = -Infinity;
  for (let dx = -40; dx <= 40; dx += 5) for (let dy = -60; dy <= 40; dy += 5) {
    const p = { x: x + dx, y: y + dy };
    if (!open(p) || burns(p, zones, 3)) continue;
    const score = 3 * Math.min(FAR, ...from.map((q) => dist(p, q))) - dist(p, mid);
    if (score > bestScore) { best = p; bestScore = score; }
  }
  if (best) run.gather = { spot: best, until: world.time + GATHERED };
  return best;
}

/**
 * While the hunter chooses, and before it appears, everyone who shares gathers on one point, far from it and from whatever else hunts them: it
 * has a long walk to whomever it takes there, and the others are with him already. In the logs' heroic kills the first adhesive holds 7 s and
 * more, and most oozes die on their way (24 Dec 2026).
 */
function gatherSpot(world: World, unit: Unit, hunters: readonly string[], zones: readonly Zone[], open: (p: Vec) => boolean): { spot: Vec; at: string } | null {
  const module = world.boss === undefined ? undefined : bossOf(world.boss);
  if (!module) return null;
  const coming = module.arriving?.(world) ?? [], live = inWorld(world).find((u) => u.alive && hunters.includes(u.kind));
  const hunter = live ?? coming.find((u) => hunters.includes(u.kind));
  if (!hunter) return null;
  const others = inWorld(world).filter((u) => u.kind === "player" && u.alive && u.role !== "tank" && u.role !== "melee");
  const raid = others.length ? others : [unit];
  // Where most of them stand: the place of the one with the most others about him. (Not their mean: whoever runs from the cloud or bears the
  // plague drew it after him, and all of them walked where they should have shot.)
  const about = (u: Unit) => raid.reduce((n, o) => n + Math.min(CROWD, dist(o.pos, u.pos)), 0);
  const mid = { ...raid.map((u) => ({ u, d: about(u) })).sort((a, b) => a.d - b.d || a.u.id - b.u.id)[0]!.u.pos };
  // Among them after an eruption: they stay together there and shoot, and the melee strike it. Before its first choice the melee stand with the
  // others (else it erupts at once beside one or two of them).
  // Once that place has served, nobody crosses the room again for the next choice.
  // After an eruption it stands among them and chooses anew: they all draw off it together, or it erupts again within four seconds (24 Dec
  // 2026, 25H: three eruptions in 14 s killed the raid). Not while a Gas Cloud lives: each runs from that by himself.
  if (live?.target === null && unit.role !== "tank" && dist(live.pos, mid) < DRAWN && raid.filter((u) => dist(u.pos, mid) <= CROWD).length * 2 >= raid.length
    && !inWorld(world).some((u) => u.alive && Object.values(module.mechanics).some((d) => d.rule === "outrun" && d.hunters.includes(u.kind)))) {
    const away = angleTo(live.pos, mid);
    for (const turn of [0, 1, -1, 2, -2, 3, -3, 4, -4]) for (const d of [DRAWN, DRAWN - 5]) {
      const p = offset(live.pos, away + (turn * Math.PI) / 8, d);
      if (open(p) && open({ x: (p.x + mid.x) / 2, y: (p.y + mid.y) / 2 }) && !burns(p, zones, 3)) return { spot: dist(unit.pos, p) <= CLOSE ? { ...unit.pos } : p, at: live.kind };
    }
  }
  if (live && (dist(live.pos, mid) < AMONG || !world.run!.gather || world.time >= world.run!.gather.until)) {
    if (unit.role === "melee" || unit.role === "tank") return null;
    return open(mid) && !burns(mid, zones, 3) ? { spot: dist(unit.pos, mid) <= CLOSE ? { ...unit.pos } : mid, at: hunter.kind } : null;
  }
  const kinds = Object.values(module.mechanics).flatMap((d) => (d.rule === "outrun" || d.rule === "share" ? d.hunters : []));
  const from = [...inWorld(world).filter((u) => u.alive && kinds.includes(u.kind)), ...coming.filter((u) => kinds.includes(u.kind))].map((u) => u.pos);
  const spot = gathering(world, mid, from, zones, open);
  return spot && { spot: dist(unit.pos, spot) <= TOGETHER ? { ...unit.pos } : spot, at: hunter.kind };
}

/** Who shares last, if the rule names a number of helpers: the melee and the tanks, who leave the boss for it; as if they stood so much farther off [I]. */
const late = (unit: Unit): boolean => unit.role === "melee" || unit.role === "tank", LATE = 60;

/** The camp behind the boss: so far from his middle (the melee reach him from there), and how far from it one may stand [I]. */
const CAMP = 9, CAMPED = 4;

/**
 * How far from the camp one still stands and casts on [I]: the ranged a little, the melee at the camp itself; a healer HEALS_FROM yards (healsFrom).
 */
const stays = (unit: Unit): number => (unit.role === "ranged" || unit.role === "hunter" ? 8 : CAMPED);

/** How far a healer stands from what he should reach, at most [I]: his heals go 40 yd, and the raid stands round it. */
const HEALS_FROM = 20;
/**
 * Where a healer stands for those at `spot`: where he is, if that is near enough and does not burn, else only as far as he must; null: no
 * healer, or no such place. In the camp itself they walked 60 % of a change of phase and healed 20 % (measured 25 Dec 2026).
 */
function healsFrom(unit: Unit, spot: Vec, fine: (p: Vec, margin: number) => boolean): Vec | null {
  if (unit.role !== "healer") return null;
  const far = dist(unit.pos, spot);
  if (far <= HEALS_FROM) return fine(unit.pos, 0.5) ? { ...unit.pos } : null;
  const p = offset(spot, angleTo(spot, unit.pos), HEALS_FROM - 3);
  return fine(p, 1.5) ? p : null;
}

/**
 * While the hunter comes, chooses or stands among them, the raid camps on one place behind the boss (a share rule with `helpers`, 25 Dec 2026): the
 * melee go on striking him from there, the ooze has a long walk, and whomever it takes the others stand with already. Before, a melee player
 * held at the ooze's feet had four others beside him, and they died of it together. The place holds while it is clear and he is near.
 */
function campSpot(world: World, unit: Unit, hunters: readonly string[], zones: readonly Zone[], open: (p: Vec) => boolean): { spot: Vec; at: string } | null {
  const module = bossOf(world.boss!), run = world.run!, boss = inWorld(world).find((u) => u.kind === "boss");
  const hunter = inWorld(world).find((u) => u.alive && hunters.includes(u.kind)) ?? (module.arriving?.(world) ?? []).find((u) => hunters.includes(u.kind));
  if (!hunter || !boss || boss.target === unit.id) return null;
  const fine = (p: Vec, margin: number) => open(p) && !burns(p, zones, margin), held = run.gather;
  const tank = boss.target === null ? undefined : world.units[boss.target], back = tank ? angleTo(tank.pos, boss.pos) : boss.facing + Math.PI;
  let spot = held && fine(held.spot, 1.5) && dist(held.spot, boss.pos) <= boss.combatReach + 2.5 ? held.spot : null;
  if (!spot) {
    for (const margin of [CAMPED + 1, 2]) for (let i = 0; i < 24 && !spot; i++) {
      const p = offset(boss.pos, back + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 12, CAMP);
      if (fine(p, margin) && (!tank || dist(p, tank.pos) > 6)) spot = p;
    }
    if (!spot) return null;
    run.gather = { spot, until: world.time + GATHERED };
  }
  const heals = healsFrom(unit, spot, fine);
  if (heals) return { spot: heals, at: hunter.kind };
  const here = dist(unit.pos, spot) <= stays(unit) && fine(unit.pos, 0.5) && (unit.role !== "melee" || dist(unit.pos, boss.pos) <= boss.combatReach + 2.5);
  return { spot: here ? { ...unit.pos } : spot, at: hunter.kind };
}

/** Where `unit` stands to share what comes down on whoever holds `aura`; null: nobody holds it, or he does himself. */
export function shareSpot(world: World, unit: Unit, aura: number, hunters: readonly string[], zones: readonly Zone[], ground: RoomDef["ground"], z: number, helpers?: number, early = SHARE_EARLY): { spot: Vec; at: string } | null {
  const open = (p: Vec): boolean => ground === undefined || ground(p.x, p.y, z) !== undefined;
  const holder = inWorld(world).find((u) => u.kind === "player" && u.alive && hasAura(u, aura));
  if (!holder) {
    return helpers === undefined ? gatherSpot(world, unit, hunters, zones, open) : campSpot(world, unit, hunters, zones, open);
  }
  if (holder === unit) return null;
  if (helpers !== undefined) {
    const cost = (u: Unit) => dist(u.pos, holder.pos) + (late(u) ? LATE : 0);
    const nearer = inWorld(world).filter((u) => u.kind === "player" && u.alive && u !== holder && u !== unit && (cost(u) < cost(unit) || cost(u) === cost(unit) && u.id < unit.id)).length;
    // A healer who is not needed heals on from there; without this he walked to his place and back for each one it held.
    if (nearer >= helpers) {
      const heals = healsFrom(unit, holder.pos, (p, margin) => open(p) && !burns(p, zones, margin));
      return heals && { spot: heals, at: holder.kind };
    }
  }
  // Near enough already: he stays and fights.
  if (dist(unit.pos, holder.pos) <= CLOSE && !burns(unit.pos, zones, 0.5)) return { spot: { ...unit.pos }, at: holder.kind };
  // Not before he has to: the way there, and a moment more, against the hunter's own.
  const hunter = inWorld(world).find((u) => u.alive && u.kind !== "player" && u.target === holder.id && holder.auras.some((a) => a.spell === aura && a.source === u.id));
  if (hunter && dist(unit.pos, holder.pos) > SHARE_NEAR) {
    const comes = Math.max(0, dist(hunter.pos, holder.pos) - ARRIVED) / (hunter.runSpeed * Math.max(0.1, pace(hunter)));
    if ((dist(unit.pos, holder.pos) - SHARE_NEAR) / (RUN * Math.max(0.1, pace(unit))) + early < comes) return null;
  }
  // Behind him, seen from the hunter: so all are thrown the same way and are together again.
  const own = hunter ? angleTo(hunter.pos, holder.pos) : angleTo(holder.pos, unit.pos);
  // Where the hunter will stand as it erupts; a puddle round the held player grows, so first a place well clear of it [I].
  const comes = hunter ? offset(holder.pos, angleTo(holder.pos, hunter.pos), Math.min(3, dist(holder.pos, hunter.pos))) : holder.pos;
  for (const margin of [2, 0.5]) for (const away of SHARE) for (let i = 0; i < 12; i++) {
    const p = offset(holder.pos, own + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 6, away);
    if (open(p) && !burns(p, zones, margin) && dist(p, comes) <= 9.5) return { spot: p, at: holder.kind };
  }
  return null;
}

/** He stands and fights while his hunter is farther than this; how far he runs at once; how far he looks beyond that; how far from a healer. */
const OUTRUN_REST = 20, OUTRUN_LEGS = [14, 22, 30], OUTRUN_ON = 24, ROOMY = 6, AHEAD_LEGS = 4, AHEAD_LEG = 14, AHEAD_WAYS = 24, HEALED = 30, UNHEALED = 1.5;
/**
 * Where a player whom one of `hunters` follows runs: of 24 directions and three lengths the leg that keeps the hunter farthest from him while
 * he walks it (the hunter's own pace against his), over open floor, off burning ground, near a healer and with a way on from there. He keeps his leg until it is
 * done or no longer good. Null: nobody follows him.
 */
export function outrunSpot(world: World, unit: Unit, hunters: readonly string[], zones: readonly Zone[], ground: RoomDef["ground"], z: number, rest = OUTRUN_REST): { spot: Vec; from: Unit } | null {
  const hunter = inWorld(world).find((u) => u.alive && hunters.includes(u.kind) && u.target === unit.id);
  if (!hunter) { delete unit.ai.outrun; return clearOf(world, unit, hunters, zones, ground, z); }
  const touch = unit.combatReach + hunter.combatReach + 4 / 3;
  const open = (p: Vec): boolean => ground === undefined || ground(p.x, p.y, z) !== undefined;
  const free = (to: Vec, from: Vec = unit.pos): boolean => {
    const steps = Math.ceil(dist(from, to) / 2);
    for (let i = 1; i <= steps; i++) if (!open(moveTowards(from, to, i * 2))) return false;
    return true;
  };
  const speed = RUN * Math.max(0.1, pace(unit)), chase = hunter.runSpeed * pace(hunter);
  /** The least gap on the way from `me` to `to` with the hunter at `it`, by half seconds; the gap at its end, and where the hunter is then. */
  const gaps = (to: Vec, me: Vec = unit.pos, it: Vec = hunter.pos): { least: number; last: number; it: Vec } => {
    let least = Infinity, last = 0;
    for (let i = 0; i < 24; i++) {
      me = moveTowards(me, to, speed / 2);
      it = moveTowards(it, me, chase / 2);
      last = dist(me, it) - touch;
      least = Math.min(least, last);
      if (dist(me, to) < 0.1) break;
    }
    return { least, last, it };
  };
  const held = unit.ai.outrun as Vec | undefined;
  if (held && dist(unit.pos, held) > 1.5 && !burns(held, zones) && free(held) && gaps(held).least > 2) return { spot: held, from: hunter };
  const healers = inWorld(world).filter((u) => u.kind === "player" && u.alive && u.role === "healer" && u !== unit);
  /** Yards beyond the reach of the nearest healer (40 yd, less the walk while he heals). */
  const unhealed = (p: Vec) => (healers.length ? Math.max(0, Math.min(...healers.map((u) => dist(u.pos, p))) - HEALED) : 0);
  // Slower than he is, he lets it come; as fast as he is or faster, he uses every second of his start.
  // Not at a wall or in a corner though: what slows it may end at any moment (the abomination's ooze, as his phase does).
  const roomy = (): boolean => Array.from({ length: 12 }, (_, i) => offset(unit.pos, (i * Math.PI) / 6, OUTRUN_ON)).filter((p) => free(p)).length >= ROOMY;
  if (chase < speed && dist(unit.pos, hunter.pos) - touch > rest && !burns(unit.pos, zones) && unhealed(unit.pos) === 0 && roomy()) { delete unit.ai.outrun; return { spot: { ...unit.pos }, from: hunter }; }
  // A hunter as fast as he is gains on every bend, so he looks four legs ahead (a beam of the best ways) and takes the first of the best way.
  if (chase >= speed) {
    interface Way { me: Vec; it: Vec; first: Vec | null; heading: number; score: number; cost: number }
    let ways: Way[] = [{ me: unit.pos, it: hunter.pos, first: null, heading: angleTo(hunter.pos, unit.pos), score: 0, cost: 0 }], last = ways[0]!;
    for (let leg = 0; leg < AHEAD_LEGS; leg++) {
      const next: Way[] = [];
      for (const way of ways) for (let i = 0; i < 16; i++) {
        const p = offset(way.me, way.heading + (i * Math.PI) / 8, AHEAD_LEG);
        if (!free(p, way.me)) continue;
        const gap = gaps(p, way.me, way.it);
        if (gap.least <= 0.5) continue;
        let burning = 0;
        for (let d = 2; d <= AHEAD_LEG; d += 2) if (burns(moveTowards(way.me, p, d), zones, 0)) burning += 2;
        const cost = way.cost + 0.3 * burning + 0.2 * Math.max(0, unhealed(p));
        next.push({ me: p, it: gap.it, first: way.first ?? p, heading: angleTo(way.me, p), score: gap.last - cost, cost });
      }
      if (!next.length) break;
      ways = next.sort((x, y) => y.score - x.score).slice(0, AHEAD_WAYS);
      last = ways[0]!;
    }
    if (last.first) { unit.ai.outrun = last.first; return { spot: last.first, from: hunter }; }
  }
  let best: Vec | null = null, bestScore = -Infinity, firstBest = -Infinity;
  const away = angleTo(hunter.pos, unit.pos);
  for (const leg of OUTRUN_LEGS) for (let i = 0; i < 24; i++) {
    const p = offset(unit.pos, away + (i * Math.PI) / 12, leg);
    if (!free(p)) continue;
    let burning = 0;
    for (let d = 1; d <= leg; d++) if (burns(moveTowards(unit.pos, p, d), zones, 0)) burning++;
    const first = gaps(p);
    if (first.least + 5 < firstBest) continue;
    firstBest = Math.max(firstBest, first.least);
    // And from there on: the best way out of it, so that he does not run into a corner.
    let on = -Infinity;
    for (let k = 0; k < 12; k++) {
      const q = offset(p, away + (k * Math.PI) / 6, OUTRUN_ON);
      if (!free(q, p)) continue;
      const next = gaps(q, p, first.it);
      on = Math.max(on, 3 * Math.min(next.least, 8) + next.last);
    }
    // As fast as he is, it kills the raid as it reaches him: rather a few seconds in a puddle.
    const heat = chase < speed ? 1 : 0.4;
    const score = 3 * Math.min(first.least, 8) + first.last / 2 + (on === -Infinity ? -30 : on) - heat * (1.5 * burning + (burns(p, zones) ? 15 : 0)) - UNHEALED * unhealed(p);
    if (score > bestScore) { best = p; bestScore = score; }
  }
  if (!best) return { spot: { ...unit.pos }, from: hunter };
  unit.ai.outrun = { x: best.x, y: best.y };
  return { spot: best, from: hunter };
}

/** A healer stays this near whom a hunter follows: the 40 yd of his heals, less the way both walk while he casts [I]. */
const HEALS = 33;

/** A healer's order, while a hunter follows somebody else: his place moved towards the hunted one until his heals reach him. */
export function nearHunted(world: World, unit: Unit, hunters: readonly string[], order: Order, zones: readonly Zone[], ground: RoomDef["ground"], z: number): Order {
  if (unit.role !== "healer") return order;
  const hunter = inWorld(world).find((u) => u.alive && hunters.includes(u.kind) && u.target !== null);
  const hunted = hunter && world.units[hunter.target!];
  if (!hunted?.alive || hunted === unit || dist(order.spot, hunted.pos) <= HEALS) return order;
  const at = angleTo(hunted.pos, order.spot);
  for (const turn of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
    const p = offset(hunted.pos, at + (turn * Math.PI) / 8, HEALS - 2);
    if (!burns(p, zones) && dist(p, hunter!.pos) > CHOOSING && (ground === undefined || ground(p.x, p.y, z) !== undefined)) return { ...order, spot: p, leash: 2 };
  }
  return order;
}

/** While the hunter chooses, everybody keeps this far from it: whoever it then follows has a start [I]. */
const CHOOSING = 20;

/** Out of the way of a hunter that follows nobody just now: straight away from it, on open floor. */
function clearOf(world: World, unit: Unit, hunters: readonly string[], zones: readonly Zone[], ground: RoomDef["ground"], z: number): { spot: Vec; from: Unit } | null {
  const hunter = inWorld(world).find((u) => u.alive && hunters.includes(u.kind) && u.target === null && dist(u.pos, unit.pos) < CHOOSING + 1);
  if (!hunter) return null;
  if (dist(hunter.pos, unit.pos) >= CHOOSING) return { spot: { ...unit.pos }, from: hunter };
  const away = angleTo(hunter.pos, unit.pos);
  for (const turn of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
    const p = offset(hunter.pos, away + (turn * Math.PI) / 8, CHOOSING + 0.5);
    if (!burns(p, zones) && (ground === undefined || ground(p.x, p.y, z) !== undefined)) return { spot: p, from: hunter };
  }
  return null;
}

/** A bearer stands this far from everybody until he hands it on. */
const APART = 7;
/** And at most this far from the nearest who can take it [I]. */
const NEAR_TAKER = 12;
/** Below this share of his health a bearer hands it on at once [I]. */
const WEAK = 0.45;

/**
 * Who bears a debuff that passes to whoever comes near (`aura`): he stands off from the others near his own place, never far from who can
 * take it; `left` seconds before he has to be rid of it, less the way both walk, he goes to the nearest player who may take it, and that one
 * comes to him. Null: this unit has no part in it. (Behind the boss at his table, 30 yd from everyone, two bearers died of it: 24 Dec 2026.)
 */
export function passSpot(world: World, unit: Unit, own: Vec, aura: number, left: number, may: (unit: Unit) => boolean, zones: readonly Zone[]): { spot: Vec; to: Unit } | null {
  const all = inWorld(world).filter((u) => u.kind === "player" && u.alive), bearer = all.find((u) => hasAura(u, aura));
  if (!bearer) return null;
  const taker = all.filter((u) => u !== bearer && u.role !== "tank" && may(u)).sort((a, b) => dist(a.pos, bearer.pos) - dist(b.pos, bearer.pos) || a.id - b.id)[0];
  // At once if he would not live that long: low already, or one who may not have it (he had it before and it hurts him 3.5 times as much).
  if (taker && (bearer.hp < WEAK * bearer.maxHp || !may(bearer))) left = 0;
  if (left > (taker ? Math.max(0, dist(taker.pos, bearer.pos) - 3) / (2 * RUN) : 0)) {
    if (bearer !== unit) return null;
    if (taker && dist(own, taker.pos) > NEAR_TAKER) own = offset(taker.pos, angleTo(taker.pos, own), NEAR_TAKER);
    const others = all.filter((u) => u !== unit), apart = (p: Vec) => others.every((u) => dist(u.pos, p) >= APART) && !burns(p, zones);
    if (apart(own)) return { spot: own, to: unit };
    for (const ring of [4, 8, 12, 16, 20]) for (let i = 0; i < 16; i++) {
      const p = offset(own, (i * Math.PI) / 8, ring);
      if (apart(p)) return { spot: p, to: unit };
    }
    return null;
  }
  if (!taker || (unit !== bearer && unit !== taker)) return null;
  const other = unit === bearer ? taker : bearer;
  return { spot: offset(other.pos, angleTo(other.pos, unit.pos), 1), to: other };
}
