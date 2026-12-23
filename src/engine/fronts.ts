// The fronts of enemies whose cone hits whoever stands there (boss.ts Front), and the places out of them.
import type { Unit } from "./types.ts";
import type { Front, Zone } from "./boss.ts";
import { meleeRange } from "./combat.ts";
import { angleTo, dist, offset, type Vec } from "./geometry.ts";
import { normalize as normalizeAngle } from "./movement.ts";
import { withinMeleeRange } from "./spells/reach.ts";

/** A bot this close to a zone's middle stands in it: half a yard beyond where it hurts. */
export const inside = (zone: Zone): number => zone.radius + 0.5;

/** Whether `p` lies in a front other than one that faces `bot` (it takes that hit wherever it stands), `margin` yd and 5° beyond its edge counted in. */
export const inFront = (bot: Unit, p: Vec, fronts: readonly Front[], margin: number): boolean => fronts.some((f) => {
  if (f.victim === bot.id || dist(p, f.pos) > f.range + margin) return false;
  let off = normalizeAngle(angleTo(f.pos, p) - f.facing);
  if (off > Math.PI) off -= 2 * Math.PI;
  return Math.abs(off) <= f.half + (margin > 0 ? Math.PI / 36 : 0);
});
/**
 * Where a melee damage dealer in some enemy's front goes, or null where it stays (22 Dec 2026): the nearest place in its target's melee
 * range that lies in no front and in no burning zone. behindPoint looks at the target alone; among Lady Deathwhisper's gathered fanatics the
 * place behind one lay before the next, and one Shadow Cleave killed four to six at once. The candidates (24 around the target, at two
 * distances) and the margins are ours [I]; mod-playerbots has no such move. None is clear: it stays with its target.
 * A target on the move counts too (23 Dec 2026: half of the melee's Shadow Cleave hits fell while the tanks drew the wave together).
 */
export function frontPoint(bot: Unit, target: Unit, fronts: readonly Front[], zones: readonly Zone[]): Vec | null {
  if (!inFront(bot, bot.pos, fronts, 0) || !withinMeleeRange(bot, target)) return null;
  return clearPlace(bot, target, fronts, zones);
}
/** The place nearest to `bot` in its melee range of `target` that lies in no front and no burning zone; null without one. */
export function clearPlace(bot: Unit, target: Unit, fronts: readonly Front[], zones: readonly Zone[]): Vec | null {
  const far = meleeRange(bot, target) - 0.5;
  let best: Vec | null = null, bestD = Infinity;
  for (const away of [far, far / 2]) {
    for (let i = 0; i < 24; i++) {
      const p = offset(target.pos, (i * Math.PI) / 12, away), d = dist(p, bot.pos);
      if (d < bestD && !inFront(bot, p, fronts, 0.5) && !zones.some((z) => dist(z.pos, p) <= inside(z))) { best = p; bestD = d; }
    }
  }
  return best;
}
/** Whether the straight way from `from` to `to` enters a front (looked at every yard). */
function crosses(bot: Unit, from: Vec, to: Vec, fronts: readonly Front[]): boolean {
  const length = dist(from, to), angle = angleTo(from, to);
  for (let d = 1; d < length; d++) if (inFront(bot, offset(from, angle, d), fronts, 0)) return true;
  return inFront(bot, to, fronts, 0);
}
/**
 * The next point on the way to `to` for a melee damage dealer who keeps out of the fronts: `to` itself, or the first corner of the shortest
 * way round those between (23 Dec 2026: Lady Deathwhisper's melee, sent from the adds back to her, ran past the tank through both fanatics'
 * cones). The corners: beside each front's edges and along its reach, every 30°. Straight on when it stands in a front already or no way
 * round is clear [I].
 */
export function clearWay(bot: Unit, to: Vec, fronts: readonly Front[]): Vec {
  if (!fronts.length || inFront(bot, bot.pos, fronts, 0) || !crosses(bot, bot.pos, to, fronts)) return to;
  const corners: Vec[] = [];
  for (const f of fronts) {
    const edge = f.half + Math.PI / 18, steps = Math.ceil((2 * edge) / (Math.PI / 6)), turn = (2 * edge) / steps;
    // A chord between two corners stays beyond the reach.
    for (let i = 0; i <= steps; i++) corners.push(offset(f.pos, f.facing - edge + i * turn, f.range / Math.cos(turn / 2) + 0.5));
    for (const side of [-1, 1]) corners.push(offset(f.pos, f.facing + side * (f.half + Math.PI / 4), 2));
  }
  const nodes = corners.filter((p) => !inFront(bot, p, fronts, 0) && dist(bot.pos, p) > 0.6);
  // Dijkstra from the place back to the bot, so each corner knows its way on.
  const way = nodes.map(() => Infinity), done = new Set<number>();
  nodes.forEach((p, i) => { if (!crosses(bot, p, to, fronts)) way[i] = dist(p, to); });
  for (;;) {
    let at = -1;
    for (let i = 0; i < nodes.length; i++) if (!done.has(i) && way[i]! < Infinity && (at < 0 || way[i]! < way[at]!)) at = i;
    if (at < 0) return to;
    if (!crosses(bot, bot.pos, nodes[at]!, fronts)) {
      // Another corner may be the shorter first one: the best of all settled so far and this one.
      let best = at;
      for (let i = 0; i < nodes.length; i++) if (way[i]! < Infinity && way[i]! + dist(bot.pos, nodes[i]!) < way[best]! + dist(bot.pos, nodes[best]!) && !crosses(bot, bot.pos, nodes[i]!, fronts)) best = i;
      return nodes[best]!;
    }
    done.add(at);
    for (let i = 0; i < nodes.length; i++) {
      const length = way[at]! + dist(nodes[i]!, nodes[at]!);
      if (!done.has(i) && length < way[i]! && !crosses(bot, nodes[i]!, nodes[at]!, fronts)) way[i] = length;
    }
  }
}
