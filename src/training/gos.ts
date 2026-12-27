// The stream's casts and hits as the client learns of them. The engine emits a cast's go (`spell`, with
// the target it was aimed at) and a damage or a miss for each unit it met; the server's SMSG_SPELL_GO
// carries all of a spell's targets in one list (Spell::WriteSpellGoTargets), from which the client plays
// the impact kit on each and draws a chain's beam from one to the next. So the hits of a go's own moment
// join its list. A hit without such a go (an explosion the script deals) comes from a triggered cast in
// the client: its impact kit plays on whom it met. Only one that follows a go aimed at the same unit
// is left out: that is its missile's arrival, and the missile brings the impact.

import type { StreamEvent } from "../engine/stream.ts";
import type { SpellVisuals } from "../world/SpellVisuals.ts";
import type { PacketBus } from "./castPackets.ts";

/** How far back a hit's go is looked for (ms): longer than any missile flies here. */
export const FLIGHT = 6000;

/**
 * Spells of the fights whose damage a periodic aura's trigger deals (SPELL_AURA_PERIODIC_TRIGGER_SPELL): each tick is a cast of its own in
 * the client, with its impact on whom it meets. The engine marks their damage as ticks for the numbers' sake.
 */
const CAST_TICKS: ReadonlySet<number> = new Set([
  69146, // Coldflame (69147)
  69159, 69161, 69163, // Gaseous Blight (69157, 69162, 69164)
  70985, // Shroud of Sorrow (70986)
  72454, // Mutated Plague (72451)
]);

/** `at`: a go to a place (its targets then are those it met there); `from`: a helper creature cast it there, not the unit. */
export interface Go { unit: number; spell: number; targets: number[]; at?: { x: number; y: number; z?: number } | undefined; from?: { x: number; y: number; z?: number } | undefined }
export interface Hit { unit: number; spell: number }

/** The first event whose time is over `t` (events are in the order of time). */
export function firstAfter(events: readonly StreamEvent[], t: number): number {
  let lo = 0, hi = events.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (events[mid]!.t <= t) lo = mid + 1; else hi = mid; }
  return lo;
}

/** The gos, and the hits without one, among the events from index `from` to before `to`. */
export function gosIn(events: readonly StreamEvent[], from: number, to: number): { gos: Go[]; hits: Hit[] } {
  const gos: Go[] = [], hits: Hit[] = [];
  if (from >= to) return { gos, hits };
  const known = new Map<string, { t: number; go: Go }[]>();
  const of = (unit: number, spell: number) => known.get(`${unit}:${spell}`);
  for (let i = firstAfter(events, events[from]!.t - FLIGHT); i < to; i++) {
    const e = events[i]!;
    if (e.e !== "spell") continue;
    const same = of(e.unit, e.spell), latest = same?.at(-1);
    // The same spell again in one moment is one go with several targets, unless it goes to a place.
    if (i > from && latest?.t === e.t && !e.at && !latest.go.at && !e.from && !latest.go.from) {
      if (e.target !== null && !latest.go.targets.includes(e.target)) latest.go.targets.push(e.target);
      continue;
    }
    const go: Go = { unit: e.unit, spell: e.spell, targets: e.target === null ? [] : [e.target], at: e.at && (e.z === undefined ? e.at : { ...e.at, z: e.z }), ...(e.from ? { from: e.from } : {}) };
    if (same) same.push({ t: e.t, go }); else known.set(`${e.unit}:${e.spell}`, [{ t: e.t, go }]);
    if (i >= from) gos.push(go);
  }
  for (let i = from; i < to; i++) {
    const e = events[i]!;
    if ((e.e !== "damage" && e.e !== "miss" && e.e !== "heal") || !e.spell || (e.e !== "miss" && e.tick && !CAST_TICKS.has(e.spell))) continue;
    const before = of(e.source, e.spell)?.filter((x) => x.t <= e.t) ?? [];
    const now = before.find((x) => x.t === e.t);
    if (now) { if (e.e !== "miss" && !now.go.targets.includes(e.unit)) now.go.targets.push(e.unit); }
    else if (e.e !== "miss" && !before.some((x) => x.go.targets.includes(e.unit))) hits.push({ unit: e.unit, spell: e.spell });
  }
  return { gos, hits };
}

/** Gives a visual system the gos and hits of the events from index `from` to before `to`; of a moment that is `past` the gos alone. */
export function playGos(events: readonly StreamEvent[], from: number, to: number, bus: PacketBus, system: SpellVisuals, guid: (id: number) => bigint, ground: (x: number, y: number) => number, past = false): Go[] {
  const { gos, hits } = gosIn(events, from, to);
  for (const go of gos) {
    const point = (p: Go["at"]) => p && { x: p.x, y: p.y, z: p.z ?? ground(p.x, p.y) };
    bus.go(go.from ? 0n : guid(go.unit), go.spell, go.targets.map(guid), point(go.at), point(go.from));
  }
  if (!past) for (const hit of hits) system.impact(guid(hit.unit), hit.spell);
  return gos;
}
