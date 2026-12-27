// The gestures of the stream and of the creatures' lines, and how a scene has somebody look (engine/scene.ts), for the 3D view of both pages.
// A gesture plays its Emotes.dbc animation once (SMSG_EMOTE, Wow.exe 0x73ab90), unless the unit is dead or on its way; a line brings its own
// (creature_text.Emote, CreatureTextMgr::SendChat).

import type { StreamEvent } from "../engine/stream.ts";
import type { Unit } from "../engine/types.ts";
import type { WorldObject } from "../world/WorldState.ts";
import { UNIT_FIELDS as F } from "../generated/protocol.ts";

export interface SpokenText { creature: number; group: number; emote?: number }

export class Gestures {
  readonly #now = new Map<bigint, { id: number; since: number; loop: boolean }>();
  /** Emotes.dbc field 2, the animation of an emote. */
  readonly #animation: (emote: number) => number | undefined;
  constructor(animation: (emote: number) => number | undefined) { this.#animation = animation; }

  /** What the unit plays by a gesture; the view plays it once from `since` (WorldView's kitAnimation). */
  of(guid: bigint): { id: number; since: number; loop: boolean } | undefined { return this.#now.get(guid); }

  play(guid: bigint, emote: number, now: number): void {
    const id = this.#animation(emote);
    if (id === undefined || id <= 0 || id >= 0x1fa) return;
    this.#now.set(guid, { id, since: now, loop: false });
  }

  /** The gestures among the events from index `from` to before `to`; `entryOf`: a creature's entry. */
  take(events: readonly StreamEvent[], from: number, to: number, guid: (id: number) => bigint, texts: readonly SpokenText[], entryOf: (unit: number) => number | undefined, now: number): void {
    for (let i = from; i < to; i++) {
      const e = events[i]!;
      if (e.e === "emote") this.play(guid(e.unit), e.emote, now);
      else if (e.e === "say") {
        const entry = entryOf(e.unit), emote = entry === undefined ? undefined : texts.find((t) => t.creature === entry && t.group === e.text)?.emote;
        if (emote) this.play(guid(e.unit), emote, now);
      } else if (e.e === "move" || e.e === "death" || e.e === "despawn") this.#now.delete(guid(e.unit));
    }
  }
}

/** The main hand each object had before a scene put something else there. */
const own = new WeakMap<WorldObject, number>();

/** How a scene has the unit look: what it holds, its stand and emote state, lying as dead (the health field is what the view goes by). */
export function dress(object: WorldObject, shows: Unit["shows"]): void {
  const fields = object.fields, hand = F.UNIT_VIRTUAL_ITEM_SLOT_ID;
  if (!own.has(object)) { if (!shows) return; own.set(object, fields.get(hand) ?? 0); }
  fields.set(hand, shows?.holds ?? own.get(object)!);
  fields.set(F.UNIT_NPC_EMOTESTATE, shows?.emote ?? 0);
  fields.set(F.UNIT_FIELD_BYTES_1, ((fields.get(F.UNIT_FIELD_BYTES_1) ?? 0) & ~0xff) | (shows?.stand ?? 0));
  if (shows?.lies !== undefined) fields.set(F.UNIT_FIELD_HEALTH, shows.lies ? 0 : 1);
}
