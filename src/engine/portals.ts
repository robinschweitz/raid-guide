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

export function portalOrder(world: World, run: RunState, portals: PortalDef, rule: Mechanic, unit: Unit, order: Order): Order | null {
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
  if (mine.opens - world.time > (dist(unit.pos, mine.unit.pos) / 7) * 1000 + EARLY) return null;
  return { ...order, mode: "mechanic", rule: rule.id, spot: { ...mine.unit.pos }, leash: 1, portal: mine.unit.id, urgent: true, why };
}
