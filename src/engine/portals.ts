// The rule "portal" (BossModule.portals; Valithria's Dream Portals): every player of its slots takes a portal of his own, is there as it opens and
// steps through; on the other side he flies to the goals (the dream clouds), always the nearest, until he is back.

import type { PortalDef } from "./boss.ts";
import type { Order, RunState, Unit, World } from "./types.ts";
import type { Mechanic } from "./playbook.ts";
import { dist } from "./geometry.ts";
import { inWorld } from "./world.ts";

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
