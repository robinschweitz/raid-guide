// The players' ground effects that lie there now, for the views alone (Consecration, Death and Decay, Flamestrike, Volley, Hurricane, Blizzard): the
// dynamic objects of their persistent area auras (spells/area.ts), which the client draws with the spell's persistent area kit (Wow.exe 0x704b30).

import { casterState } from "./spells/state.ts";
import type { World } from "./types.ts";
import { inWorld } from "./world.ts";

export interface Ground { id: number; caster: number; spell: number; x: number; y: number; z?: number; radius: number; phase?: number }

/** The areas lie in their casters' states; one keeps its id from its laying to its end. */
export function groundsOf(world: World): Ground[] {
  return inWorld(world).flatMap((u) => (casterState(u)?.areas ?? []).filter((a) => world.time >= a.since && world.time < a.until).map((a) => ({
    id: (u.id + 1) * 10_000_000 + (a.since % 10_000_000), caster: u.id, spell: a.spell, x: a.pos.x, y: a.pos.y, ...(a.pos.z === undefined ? {} : { z: a.pos.z }), radius: a.radius, ...(u.phase === undefined ? {} : { phase: u.phase }),
  })));
}
