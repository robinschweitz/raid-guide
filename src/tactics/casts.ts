// What an enemy casts at a moment of a recorded run, for the tactics editor's cast bars:
// - a spell with a cast time (Bone Storm, Bone Spike Graveyard: the stream's "cast" event with its
//   ms) from its start until it goes off, with how far it is (the game's cast bar);
// - an instant spell (Coldflame, Bone Spike Graveyard in a heroic storm) for a short while after it
//   went off, so a moment of the timeline shows it was just cast.
// Bone Slice is left out: it is his melee swing once enabled (boss_lord_marrowgar.cpp l.259–268), every
// swing, not a cast the raid reacts to. The go that ends a cast with a cast time is not an instant.

import { MARROWGAR } from "../engine/bosses/marrowgar/script.ts";
import type { StreamEvent } from "../engine/stream.ts";

/** How long an instant spell stays shown after it went off (ms). */
export const INSTANT_SHOWN = 1500;
/** An enemy's swings that are spells (not casts): never shown. */
const SWINGS: ReadonlySet<number> = new Set([MARROWGAR.spells.boneSlice]);

export interface ShownCast {
  unit: number;
  spell: number;
  /** When it began (the cast's start, or the instant's go). */
  from: number;
  /** Its cast time (ms); 0 for an instant. */
  ms: number;
  /** 0–1: the cast's progress, or how far the instant's showing has faded. */
  progress: number;
}

/** The casts the units `enemy` accepts show at moment `t`, one per unit (a running cast before an instant). */
export function castsAt(events: readonly StreamEvent[], t: number, enemy: (unit: number) => boolean): ShownCast[] {
  const shown = new Map<number, ShownCast>();
  /** The gos that end a cast with a cast time ("unit:spell:t"). */
  const ends = new Set<string>();
  for (const ev of events) {
    if (ev.t > t) break;
    if (ev.e === "cast" && ev.ms > 0 && enemy(ev.unit)) {
      ends.add(`${ev.unit}:${ev.spell}:${ev.t + ev.ms}`);
      if (t < ev.t + ev.ms) shown.set(ev.unit, { unit: ev.unit, spell: ev.spell, from: ev.t, ms: ev.ms, progress: (t - ev.t) / ev.ms });
    }
  }
  for (const ev of events) {
    if (ev.t > t) break;
    if (ev.e !== "spell" || t - ev.t >= INSTANT_SHOWN || !enemy(ev.unit) || SWINGS.has(ev.spell)) continue;
    if (ends.has(`${ev.unit}:${ev.spell}:${ev.t}`) || shown.get(ev.unit)?.ms) continue;
    shown.set(ev.unit, { unit: ev.unit, spell: ev.spell, from: ev.t, ms: 0, progress: (t - ev.t) / INSTANT_SHOWN });
  }
  return [...shown.values()];
}
