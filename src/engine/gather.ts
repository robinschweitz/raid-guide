// The gather rule (boss.ts MechanicDef "gather"): while a living player holds the rule's aura, the rule's groups stand together, each at
// its place, and every group should have a holder. Festergut's Gas Spores (69279) burst after 12 s and leave everyone within 8 yd one
// Inoculated, and nobody survives his Pungent Blight without three of them. The guides (server/playbooks/festergut.json "sources"): one
// spore with the melee and one with the ranged (10 players), two separate ranged groups with 25; a group without one gets it from a group
// with two. The way the holders are shared out is ours [I].

import type { RunState, Unit, World } from "./types.ts";
import type { Mechanic } from "./playbook.ts";
import { dist, offset, type Vec } from "./geometry.ts";
import { hasAura } from "./combat.ts";
import { inWorld } from "./world.ts";

/** How far from the group's place a member may stay: two at opposite sides are within 8 yd of each other. */
export const GATHER_LEASH = 3.5;

/** Each member's own group: a slot in several groups is shared out among them in its members' order, the first of them to the first group. */
export function gatherHomes(run: RunState, rule: Mechanic): Map<number, number> {
  const home = new Map<number, number>();
  for (const slot of rule.slots) {
    const groups = (rule.groups ?? []).flatMap((g, i) => (g.slots.includes(slot) ? [i] : []));
    const members = run.members[slot] ?? [];
    if (groups.length) for (const [i, id] of members.entries()) home.set(id, groups[Math.floor((i * groups.length) / members.length)]!);
  }
  return home;
}

/** Each living holder's group: his own, or a group without one when his own has another (never a tank: he holds the boss or waits to). */
export function gatherHolders(world: World, run: RunState, rule: Mechanic, aura: number): Map<number, number> {
  const home = gatherHomes(run, rule), at = new Map<number, number>();
  for (const unit of inWorld(world)) if (unit.kind === "player" && unit.alive && home.has(unit.id) && hasAura(unit, aura)) at.set(unit.id, home.get(unit.id)!);
  const count = (group: number) => [...at.values()].filter((g) => g === group).length;
  for (const [group] of (rule.groups ?? []).entries()) {
    if (count(group) > 0) continue;
    const spare = [...at].find(([id, from]) => count(from) > 1 && world.units[id]!.role !== "tank");
    if (spare) at.set(spare[0], group);
  }
  return at;
}

/**
 * A group's place now: its own, or, while burning ground (`zones`) reaches into its circle, the nearest clear one beside it, the same for every
 * member, so the group steps out together and nobody is alone when the holder's aura runs out (Festergut's Malleable Goo: "melee change sides",
 * the guides). Of equally near places the one farther from `middle` [I]. None clear: its own.
 */
export function gatherSpot(at: Vec, zones: readonly { pos: Vec; radius: number }[], middle: Vec): Vec {
  const clear = (p: Vec) => zones.every((z) => dist(z.pos, p) >= z.radius + GATHER_LEASH + 0.5);
  if (clear(at)) return at;
  const around = zones.flatMap((z) => Array.from({ length: 24 }, (_, i) => offset(z.pos, (i * Math.PI) / 12, z.radius + GATHER_LEASH + 0.6)));
  const near = around.filter(clear).map((p) => ({ p, way: Math.round(dist(p, at) * 2) / 2, out: dist(p, middle) }));
  near.sort((a, b) => a.way - b.way || b.out - a.out);
  return near[0]?.p ?? at;
}

/** Where this unit gathers now, or null: nobody holds the aura, or the rule has no group for it. */
export function gatherPlace(world: World, run: RunState, rule: Mechanic, aura: number, unit: Unit): Vec | null {
  const holders = gatherHolders(world, run, rule, aura);
  if (!holders.size) return null;
  const group = rule.groups?.[holders.get(unit.id) ?? gatherHomes(run, rule).get(unit.id) ?? -1];
  return group ? { x: group.at[0], y: group.at[1] } : null;
}
