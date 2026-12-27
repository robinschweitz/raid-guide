// The rule "portal" (BossModule.portals; Valithria's Dream Portals): every player of its slots takes a portal of his own, is there as it opens and
// steps through; on the other side he flies to the goals (the dream clouds), always the nearest, until he is back.

import type { PortalDef, Zone } from "./boss.ts";
import type { Order, RunState, Unit, World } from "./types.ts";
import type { Mechanic } from "./playbook.ts";
import { dist } from "./geometry.ts";
import { inWorld } from "./world.ts";
import { samePhase } from "./phase.ts";

/**
 * The rule "cross" (boss.ts): to the nearest portal that leads this way on his side, and through it. In goes a tank of the slots first, so that
 * the boss on the other side finds him; the others follow once he is there. `stays`: his slot has an "out" rule too.
 */
export function crossOrder(world: World, run: RunState, portals: PortalDef, rule: Mechanic, way: "in" | "out", after: readonly string[], stays: boolean, unit: Unit, order: Order, zones: readonly Zone[] = []): Order | null {
  const all = portals.now(world), leads = (g: (typeof all)[number]) => portals.leads?.(g.unit);
  const mine = all.filter((g) => leads(g) === way && samePhase(g.unit, unit) && portals.safe?.(world, g.unit, (dist(g.unit.pos, unit.pos) / unit.runSpeed) * 1000) !== false)
    // One that stands in burning ground only when all do.
    .map((g) => ({ g, burns: zones.some((z) => dist(z.pos, g.unit.pos) < z.radius) ? 1 : 0 }))
    .sort((a, b) => a.burns - b.burns || dist(a.g.unit.pos, unit.pos) - dist(b.g.unit.pos, unit.pos) || a.g.unit.id - b.g.unit.id)[0]?.g;
  if (!mine || (way === "in" && stays && all.some((g) => leads(g) === "out"))) return null;
  if (way === "in") {
    const others = inWorld(world).filter((u) => u.alive);
    if (others.some((u) => after.includes(u.kind) && samePhase(u, unit))) return null;
    const tanks = others.filter((u) => u.kind === "player" && u.role === "tank" && rule.slots.includes(run.slotOf[u.id] ?? ""));
    if (unit.role !== "tank" && tanks.length && tanks.every((u) => samePhase(u, unit))) return null;
  }
  return { ...order, mode: "mechanic", rule: rule.id, spot: { ...mine.unit.pos }, leash: 1, portal: mine.unit.id, urgent: true, why: { kind: "rule", rule: rule.id, unit: "boss" } };
}

/** How much earlier than its opening he wants to stand at the portal (ms). */
const EARLY = 1000;

export function portalOrder(world: World, run: RunState, portals: PortalDef, rule: Mechanic, unit: Unit, order: Order, early = EARLY): Order | null {
  const why = { kind: "rule", rule: rule.id, unit: "boss" } as const;
  if (portals.travels(unit)) {
    const goals = portals.goals(world), at = unit.z ?? 0;
    const far = (g: (typeof goals)[number]) => Math.hypot(dist(g.pos, unit.pos), g.z - at);
    const kept = goals.find((g) => g.id === unit.ai.goal);
    const goal = kept ?? [...goals].sort((a, b) => far(a) - far(b) || a.id - b.id)[0];
    if (!goal) return { ...order, mode: "mechanic", rule: rule.id, spot: { ...unit.pos }, z: at, leash: 1, why };
    unit.ai.goal = goal.id;
    return { ...order, mode: "mechanic", rule: rule.id, spot: { ...goal.pos }, z: goal.z, leash: 0.5, why };
  }
  delete unit.ai.goal;
  const all = portals.now(world);
  if (!all.length) { delete unit.ai.gate; return null; }
  const goers = inWorld(world).filter((u) => u.kind === "player" && u.alive && !portals.travels(u) && rule.slots.includes(run.slotOf[u.id] ?? ""));
  // His own portal for as long as it stands; the others are shared out among those without one, in raid order.
  const holds = (u: Unit) => all.find((g) => g.unit.id === u.ai.gate);
  if (!holds(unit)) {
    const free = all.filter((g) => !goers.some((u) => u.ai.gate === g.unit.id));
    const gate = free[goers.filter((u) => !holds(u)).indexOf(unit)];
    if (!gate) return null;
    unit.ai.gate = gate.unit.id;
  }
  const mine = holds(unit)!;
  if (mine.opens - world.time > (dist(unit.pos, mine.unit.pos) / 7) * 1000 + early) return null;
  return { ...order, mode: "mechanic", rule: rule.id, spot: { ...mine.unit.pos }, leash: 1, portal: mine.unit.id, urgent: true, why };
}

/**
 * A place on another part of the room (PortalDef.side: the other gunship): to the nearest portal of his own part and through it. The tank goes first:
 * the others follow once one of those tanks whose place is there has arrived; on the way back he goes last.
 */
export function acrossOrder(world: World, run: RunState, portals: PortalDef, unit: Unit, order: Order): Order {
  const side = portals.side, tank = unit.role === "tank";
  if (!side || order.portal !== undefined) return order;
  const here = side(unit.pos), there = side(order.spot);
  if (here === there) return order;
  const home = side(portals.now(world)[0]!.unit.pos);
  const mates = inWorld(world).filter((u) => u.kind === "player" && u.alive && u !== unit), bound = (u: Unit) => { const o = run.orders[u.id]; return o ? side(o.spot) : side(u.pos); };
  const waits = there === home ? tank && mates.some((u) => u.role !== "tank" && side(u.pos) === here)
    : !tank && mates.some((u) => u.role === "tank" && side(u.pos) === here && (run.orders[u.id]?.across ?? bound(u)) === there);
  const gate = portals.now(world).filter((g) => side(g.unit.pos) === here).sort((a, b) => dist(a.unit.pos, unit.pos) - dist(b.unit.pos, unit.pos))[0];
  if (!gate) return { ...order, spot: { ...unit.pos } };
  const { react: _, reactDistance: __, ...rest } = order;
  return { ...rest, mode: "mechanic", across: there, spot: { ...gate.unit.pos }, leash: waits ? 5 : 1, ...(waits ? {} : { portal: gate.unit.id, urgent: true as const }) };
}

/** The rule "man": the living players of its slots in the rule's order, one to a seat; who sits keeps his. */
export function manOrder(world: World, run: RunState, portals: PortalDef, rule: Mechanic, unit: Unit, order: Order): Order | null {
  const seats = portals.seats?.(world) ?? [];
  if (!seats.length) return null;
  const why = { kind: "rule", rule: rule.id, unit: "boss" } as const;
  const crew = rule.slots.flatMap((slot) => run.members[slot] ?? []).filter((id) => world.units[id]!.alive).slice(0, seats.length);
  const own = seats.find((s) => s.driver === unit.id);
  if (own) return { ...order, mode: "mechanic", rule: rule.id, spot: { ...own.unit.pos }, leash: 3, why };
  if (!crew.includes(unit.id)) return null;
  const free = seats.filter((s) => s.driver === null || !crew.includes(s.driver)), standing = crew.filter((id) => !seats.some((s) => s.driver === id));
  const seat = free[standing.indexOf(unit.id)];
  if (!seat) return null;
  // From another part of the room he comes through its portal first (acrossOrder), not straight over the gap.
  const near = !portals.side || portals.side(unit.pos) === portals.side(seat.unit.pos);
  return { ...order, mode: "mechanic", rule: rule.id, spot: { ...seat.unit.pos }, leash: 2, ...(near ? { portal: seat.unit.id } : {}), urgent: true, why };
}
