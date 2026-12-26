// What holds between units at a moment, for the views alone: a channel with whom it is aimed at, or an aura whose effect is a beam from its
// caster to its bearer. The stream tells when a channel begins (after its go) but not how it ends, so the views take it as a state.

import { bossOf } from "./bosses/index.ts";
import type { Link } from "./boss.ts";
import { casterState } from "./spells/state.ts";
import type { World } from "./types.ts";
import { inWorld } from "./world.ts";

/** The players' channels, and the boss module's own (BossModule.links). */
export function linksOf(world: World): Link[] {
  const links: Link[] = [];
  for (const u of inWorld(world)) {
    const casting = u.alive ? casterState(u)?.casting : undefined;
    if (casting?.channel === "casting") links.push({ from: u.id, to: casting.target === u.id ? [] : [casting.target], spell: casting.spell, kit: "channel" });
  }
  return [...links, ...(bossOf(world.boss!).links?.(world) ?? [])];
}
