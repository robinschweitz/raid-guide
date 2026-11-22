// The owner's playbook as the engine reads it: today's version 2 (server/playbooks/<boss>.json, made with
// the tactics editor). Version 3 (stages, mechanic rules, steps; docs/TRAINING-DESIGN.md §3) replaces
// it after the spike.

import { CLIENT_LOCALES, type ClientLocale } from "../locale/ClientLocale.ts";

/**
 * The owner's own words (names and notes) in both of the product's languages. Both are required: a
 * page shows the reader's language and never falls back to the other (docs/SPEC-M1.md §2).
 */
export type Words = Record<ClientLocale, string>;

export interface Who { role?: string; index?: number; class?: string; name?: string }
export interface Slot { id: string; label?: Words; /** The editor's colour for the slot. */ color?: string; who: Who }

export interface Placement {
  mode: "fixed" | "boss" | "spread" | "stay" | "same" | "same-phase" | "pull";
  at?: [number, number];
  distance?: number;
  angle?: number;
  radius?: number;
  center?: "point" | "boss";
  as?: string;
  phase?: string;
  react?: string;
  reactDistance?: number;
  holdBoss?: boolean;
  holdOff?: number;
  tolerance?: number;
  notes?: Words;
}

export interface Phase {
  id: string;
  label?: Words;
  /** What the stage is about, for the owner (not shown to players). */
  notes?: Words;
  when: string;
  difficulty?: "normal" | "heroic";
  /** storm-soon: seconds before the cast; pull: its length in seconds. */
  lead?: number;
  places: Record<string, Placement>;
}

/**
 * A mechanic rule (docs/TRAINING-DESIGN.md §3.1): it applies on top of any stage while its condition
 * holds, and wins over the stage's order (§2.4). `kind` names one of the boss module's rules
 * (BossModule.mechanics); Marrowgar's is the owner's (21 Nov 2026: "spikes not in the stack: the
 * ranged always go on them"):
 * - `far-spike`: a Bone Spike its slots cannot hit from their stage spot; they walk into reach of it,
 *   kill it, and go back to the stage's spot when it dies. Version 3 writes it as a `place` anchored on
 *   the spike plus a `target` order.
 */
export interface Mechanic {
  id: string;
  kind: string;
  /** The slots it moves (a bot's own slot, not one it copies with "same as"). */
  slots: string[];
  difficulty?: "normal" | "heroic";
  /** taunt-at-stacks: at this many stacks the other tank taunts. */
  stacks?: number;
  label?: Words;
  /** Shown to a player whom the rule moves. */
  notes?: Words;
}

/**
 * The owner's kill order (decision 5, 21 Nov 2026): the slots that hit units of this kind before the
 * boss, the first entry with a living unit in reach first. Absent: the boss module's default order
 * (BossModule.targets, by role).
 */
export interface TargetOrder { unit: string; slots: string[] }

export interface Playbook {
  version?: number;
  boss: string;
  middle: [number, number];
  /** Where the raid waits before the pull; the pull spot lies on the line from his spot to it. */
  entrance?: [number, number];
  allow?: string[];
  hazards?: number[];
  slots: Slot[];
  phases: Phase[];
  mechanics?: Mechanic[];
  /** The kill order before the boss; absent: the boss module's. */
  targets?: TargetOrder[];
}

/** The playbook's entrance, or the room's main door when it names none. */
export function entranceOf(book: Playbook, room: { entrance: { x: number; y: number } }): { x: number; y: number } {
  return book.entrance ? { x: book.entrance[0], y: book.entrance[1] } : { ...room.entrance };
}

/**
 * The playbook's own words that lack a language (or are still a plain string), as paths such as
 * "slots.mt.label" or "phases.storm.places.ot.notes": empty when every name and note has both.
 */
export function missingWords(book: Playbook): string[] {
  const missing: string[] = [];
  const check = (words: unknown, path: string) => {
    if (words === undefined) return;
    const w = words as Partial<Words> | string;
    if (typeof w === "string" || CLIENT_LOCALES.some((locale) => typeof w[locale] !== "string")) missing.push(path);
  };
  for (const slot of book.slots) check(slot.label, `slots.${slot.id}.label`);
  for (const phase of book.phases) {
    check(phase.label, `phases.${phase.id}.label`);
    check(phase.notes, `phases.${phase.id}.notes`);
    for (const [slot, place] of Object.entries(phase.places)) check(place.notes, `phases.${phase.id}.places.${slot}.notes`);
  }
  for (const rule of book.mechanics ?? []) {
    check(rule.label, `mechanics.${rule.id}.label`);
    check(rule.notes, `mechanics.${rule.id}.notes`);
  }
  return missing;
}

/** Throws when a name or note lacks a language: a playbook is shown in either, never half. */
export function requireWords(book: Playbook): Playbook {
  const missing = missingWords(book);
  if (missing.length) throw new Error(`the playbook's names and notes need both enGB and deDE: ${missing.join(", ")}`);
  return book;
}
