/**
 * Hiding behind something that stands in the way (25 Dec 2026): the engine has no walls, so a boss module names what blocks the sight for now
 * (Sindragosa's Ice Tombs) and what a player hides from (BossModule.shelter); and the places the holders of an aura take, each his own (rule
 * "stand"). The distances are ours [I].
 */
import type { Unit, World } from "./types.ts";
import type { Mechanic } from "./playbook.ts";
import type { RoomDef, Zone } from "./boss.ts";
import { burningYards } from "./withinRange.ts";
import { angleTo, dist, offset, type Vec } from "./geometry.ts";
import { hasAura } from "./combat.ts";
import { inWorld } from "./world.ts";

export interface Cover { id: number; pos: Vec; radius: number }
export interface Shelter { from: Vec; covers: readonly Cover[] }

/** Whether one of these stands between `from` and `to`: the line between them passes within its radius. */
export function hidden(from: Vec, to: Vec, covers: readonly Cover[]): boolean {
  const dx = to.x - from.x, dy = to.y - from.y, length = dx * dx + dy * dy;
  if (length === 0) return false;
  return covers.some((c) => {
    const along = ((c.pos.x - from.x) * dx + (c.pos.y - from.y) * dy) / length;
    return along > 0 && along < 1 && Math.hypot(from.x + along * dx - c.pos.x, from.y + along * dy - c.pos.y) < c.radius;
  });
}

/** So far behind the cover's edge a bot stands, and so much further in than its edge it wants to be before it stays where it is (yd). */
const BEHIND = 1.5, INSIDE = 1;

/** Where the unit hides: where it stands if that is well hidden already, else behind the nearest cover. */
export function shelterSpot(unit: Unit, shelter: Shelter, ground: RoomDef["ground"], z: number): Vec | null {
  if (hidden(shelter.from, unit.pos, shelter.covers.map((c) => ({ ...c, radius: c.radius - INSIDE })))) return { ...unit.pos };
  const spots = shelter.covers.map((c) => offset(c.pos, angleTo(shelter.from, c.pos), c.radius + BEHIND)).filter((p) => ground === undefined || ground(p.x, p.y, z) !== undefined);
  return spots.sort((a, b) => dist(a, unit.pos) - dist(b, unit.pos))[0] ?? null;
}

/** So near to a cover nobody takes a new place when he is the only one who needs one (yd): the next tomb would freeze whoever hides there. */
const CLEAR = 12;

/**
 * Where who holds `aura` goes: each holder to a place of the rule's, one after the other in raid order, from the first again when there are more;
 * a single one to the first where nothing stands. He keeps it until the aura ends. `nearest`: each to the nearest one, not to one that burns
 * nor through burning ground when another is hardly farther (25 Dec 2026: at the Lich King a Defile was laid into the raid, as his nearest
 * place lay in the last one and nobody walks into a zone).
 */
export function standPlace(world: World, unit: Unit, rule: Mechanic, aura: number, covers: readonly Cover[], nearest = false, zones: readonly Zone[] = []): Vec | null {
  const places = rule.groups ?? [], own = unit.ai.stands as Record<string, number> | undefined;
  if (!hasAura(unit, aura) || !places.length) { if (own?.[rule.id] !== undefined) delete own[rule.id]; return null; }
  const held = ((unit.ai.stands ??= {}) as Record<string, number>);
  if (held[rule.id] === undefined && nearest) {
    const far = (i: number) => {
      const p = { x: places[i]!.at[0], y: places[i]!.at[1] };
      return dist(unit.pos, p) + 3 * burningYards(unit.pos, p, zones) + (zones.some((z) => dist(z.pos, p) <= z.radius + 0.5) ? 1000 : 0);
    };
    held[rule.id] = places.reduce((best, _, i) => (far(i) < far(best) ? i : best), 0);
  }
  if (held[rule.id] === undefined) {
    const holders = inWorld(world).filter((u) => u.kind === "player" && u.alive && hasAura(u, aura));
    const clear = places.findIndex((p) => !covers.some((c) => dist(c.pos, { x: p.at[0], y: p.at[1] }) < CLEAR));
    held[rule.id] = holders.length === 1 ? Math.max(0, clear) : holders.indexOf(unit) % places.length;
  }
  const at = places[held[rule.id]!]!.at;
  return { x: at[0], y: at[1] };
}
