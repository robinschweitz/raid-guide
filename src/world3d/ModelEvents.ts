// What happens in a model's animations beside its bones: named moments of a sequence, each at a point on a bone (M2 header 0x100, records of 0x24 bytes: name,
// data, bone, position, then the times of each sequence at 0x18). The client hands a unit's to 0x732650, an effect's to 0x6f7b00. The swings' are MeleeAnimation.ts'.

import type { Skeleton } from "./M2Animation.ts";

export interface ModelEvent { tag: string; data: number; bone: number; position: [number, number, number]; /** The moments (ms) by sequence; undefined: none, or in an .anim file not read yet. */ times: (readonly number[] | undefined)[]; at: number }

/** What a unit's model tells that is heard: a foot set down, its body hitting the floor, a sound of its own by its id, birth, a spell let go, diving and lying under, fidgets one to five. */
export const HEARD: ReadonlySet<string> = new Set(["$FSD", "$DTH", "$CSD", "$SND", "$BRT", "$SCD", "$SMG", "$SMD", "$FD1", "$FD2", "$FD3", "$FD4", "$FD5"]);

const tagAt = (bytes: Uint8Array, at: number): string => String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);

/** A sequence's moments: the list at `entry` of the model, its values in `data` (the model, or the sequence's .anim file). */
function timesAt(model: DataView, data: Uint8Array, entry: number): number[] | undefined {
  if (entry + 8 > model.byteLength) return undefined;
  const count = model.getUint32(entry, true), at = model.getUint32(entry + 4, true);
  if (count === 0 || count > 64 || at + count * 4 > data.byteLength) return undefined;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return Array.from({ length: count }, (_, k) => view.getUint32(at + k * 4, true));
}

/** The model's events of the tags wanted; those whose moments are in .anim files come with `loadEventTimes`. */
export function parseModelEvents(bytes: Uint8Array, skeleton: Skeleton, wanted: ReadonlySet<string> = HEARD): ModelEvent[] {
  if (bytes.byteLength < 0x108) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), found: ModelEvent[] = [];
  const count = view.getUint32(0x100, true), first = view.getUint32(0x104, true);
  for (let i = 0; i < count && first + (i + 1) * 0x24 <= bytes.byteLength; i++) {
    const at = first + i * 0x24, tag = tagAt(bytes, at);
    if (!wanted.has(tag)) continue;
    const lists = Math.min(view.getUint32(at + 0x1c, true), skeleton.sequences.length), entries = view.getUint32(at + 0x20, true);
    found.push({
      tag, data: view.getUint32(at + 4, true), bone: view.getUint32(at + 8, true), position: [view.getFloat32(at + 12, true), view.getFloat32(at + 16, true), view.getFloat32(at + 20, true)], at,
      times: Array.from({ length: lists }, (_, s) => (skeleton.sequences[s]!.flags & 0x20 ? timesAt(view, bytes, entries + s * 8) : undefined)),
    });
  }
  return found;
}

/** Reads a sequence's moments from its .anim file. */
export function loadEventTimes(events: readonly ModelEvent[], model: Uint8Array, sequence: number, anim: Uint8Array): void {
  const view = new DataView(model.buffer, model.byteOffset, model.byteLength);
  for (const event of events) if (sequence < event.times.length) event.times[sequence] = timesAt(view, anim, view.getUint32(event.at + 0x20, true) + sequence * 8);
}

/** Where a watched animation was last. */
export interface Watched { sequence: number; time: number }

/** One further back than this is no longer told, ms (a jump along a timeline). */
const PAST = 500;

/** The events passed since the last look: from where it was, round the end of one that began again, or from the start of another sequence. None at the first look. */
export function passed(events: readonly ModelEvent[], watched: Watched | undefined, sequence: number, time: number): ModelEvent[] {
  if (!watched) return [];
  const same = watched.sequence === sequence, round = same && time < watched.time, from = Math.max(same && !round ? watched.time : -1, time - PAST);
  return events.filter((event) => event.times[sequence]?.some((t) => (t > from && t <= time) || (round && t > watched.time)));
}
