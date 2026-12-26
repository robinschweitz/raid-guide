// The stream's white swings (Auto Attack 6603) for the 3D view, as SMSG_ATTACKERSTATEUPDATE carries them.

import { AUTO_ATTACK } from "../engine/spells/melee.ts";
import type { StreamEvent } from "../engine/stream.ts";
import type { Swing } from "../world3d/MeleeAnimation.ts";

/** Gives the view the swings of the events from index `from` to before `to`. */
export function playSwings(events: readonly StreamEvent[], from: number, to: number, guid: (id: number) => bigint, swing: (attacker: bigint, swing: Swing) => void): void {
  for (let i = from; i < to; i++) {
    const e = events[i]!;
    // A creature's swing at a creature carries no spell (combat.ts strikeHit: Muradin's, the Mutated Abomination's).
    if ((e.e !== "damage" && e.e !== "miss") || (e.spell !== AUTO_ATTACK && e.spell !== 0) || e.source === e.unit) continue;
    const base = { victim: guid(e.unit), ...(e.offhand ? { offhand: true } : {}) };
    if (e.e === "damage") swing(guid(e.source), { ...base, ...(e.crit ? { crit: true } : {}), ...(e.blocked ? { blocked: true } : {}) });
    else swing(guid(e.source), { ...base, avoided: e.outcome === "dodge" || e.outcome === "parry" || e.outcome === "immune" ? e.outcome : "miss" });
  }
}
