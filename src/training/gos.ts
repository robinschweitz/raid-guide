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
const FLIGHT = 6000;

/** `at`: a go to a place (its targets then are those it met there). */
export interface Go { unit: number; spell: number; targets: number[]; at?: { x: number; y: number } | undefined }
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
    if (i > from && latest?.t === e.t && !e.at && !latest.go.at) {
      if (e.target !== null && !latest.go.targets.includes(e.target)) latest.go.targets.push(e.target);
      continue;
    }
    const go: Go = { unit: e.unit, spell: e.spell, targets: e.target === null ? [] : [e.target], at: e.target === null ? e.at : undefined };
    if (same) same.push({ t: e.t, go }); else known.set(`${e.unit}:${e.spell}`, [{ t: e.t, go }]);
    if (i >= from) gos.push(go);
  }
  for (let i = from; i < to; i++) {
    const e = events[i]!;
    if ((e.e !== "damage" && e.e !== "miss") || !e.spell || (e.e === "damage" && e.tick)) continue;
    const before = of(e.source, e.spell)?.filter((x) => x.t <= e.t) ?? [];
    const now = before.find((x) => x.t === e.t);
    if (now) { if (e.e === "damage" && !now.go.targets.includes(e.unit)) now.go.targets.push(e.unit); }
    else if (e.e === "damage" && !before.some((x) => x.go.targets.includes(e.unit))) hits.push({ unit: e.unit, spell: e.spell });
  }
  return { gos, hits };
}

/** Gives a visual system the gos and hits of the events from index `from` to before `to`. */
export function playGos(events: readonly StreamEvent[], from: number, to: number, bus: PacketBus, system: SpellVisuals, guid: (id: number) => bigint, ground: (x: number, y: number) => number): Go[] {
  const { gos, hits } = gosIn(events, from, to);
  for (const go of gos) {
    // At a place the missile flies there; who stood in it is hit at once.
    bus.go(guid(go.unit), go.spell, go.at ? [] : go.targets.map(guid), go.at && { x: go.at.x, y: go.at.y, z: ground(go.at.x, go.at.y) });
    if (go.at) for (const target of go.targets) system.impact(guid(target), go.spell);
  }
  for (const hit of hits) system.impact(guid(hit.unit), hit.spell);
  return gos;
}
