// The combo trainer's hint line (stage T1, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The hint in the HUD"): the advised
// spell, whom it goes at, and why, in the reader's language. The conditions, holds and refusals in the tactics editor's words
// (tactics/rotationWords.ts, labels.ts: enGB and deDE); spell names from Spell.dbc and unit names, both the page's; our two own phrases
// below. Pure: the HUD draws it, the tests read it.

import type { ClientLocale } from "../locale/ClientLocale.ts";
import type { Labels } from "../tactics/labels.ts";
import { condText, holdText } from "../tactics/rotationWords.ts";
import { usableSpellOf } from "../tactics/pageSpells.ts";
import type { Advice } from "../engine/advice.ts";
import type { Decision, ResolvedRotation } from "../engine/rotation.ts";
import type { Words } from "../engine/playbook.ts";
import { ROTATION_FILES, ROTATION_SOURCES, ROTATIONS } from "../engine/rotations.ts";

/** Our own phrases of the line (docs/BROWSER-TEXT.md). */
export interface HintWords { firstReady: string; wait: string }
export const HINT_WORDS: Readonly<Record<ClientLocale, HintWords>> = {
  enGB: { firstReady: "highest ready spell of the priority", wait: "wait: {reason}" },
  deDE: { firstReady: "höchster bereiter Zauber der Priorität", wait: "warten: {reason}" },
};

export interface HintNames { spell(id: number): string; unit(id: number): string }
/** The line: the spell and target to light (null: none), the text. */
export interface HintLine { spell: number | null; target: number | null; entry: string | null; text: string }

/** The decision the hint shows: next's while a cast or the GCD holds him, else now's. */
export const shownDecision = (advice: Advice): Decision | null => (advice.locked ? advice.next : advice.now);

export function hintLine(l: Labels, w: HintWords, advice: Advice, rotation: ResolvedRotation, names: HintNames): HintLine {
  if (advice.hold) return { spell: null, target: null, entry: null, text: holdText(l, advice.hold) };
  const d = shownDecision(advice);
  if (!d?.intent || !d.entry) {
    const refused = d?.above.find((a) => "refused" in a);
    const reason = refused && "refused" in refused ? l.rotation.refusals[refused.refused] : l.rotation.nothing;
    return { spell: null, target: null, entry: null, text: w.wait.replace("{reason}", reason) };
  }
  const entry = rotation.entries.find((e) => e.id === d.entry);
  if (!entry) throw new Error(`the advice names entry "${d.entry}", which the rotation "${rotation.spec}" does not have`);
  const why = entry.when.length ? entry.when.map((c) => condText(l, c, names.spell)).join(` ${l.rotation.and} `) : w.firstReady;
  return { spell: d.intent.spell, target: d.intent.target, entry: d.entry, text: `${names.spell(d.intent.spell)} → ${names.unit(d.intent.target)}: ${why}` };
}

/** A spec's rotation entries' notes by entry id, as written (server/rotations/<file>.json): the line's tooltip. */
export function rotationNotes(spec: string): Map<string, Words> {
  const file = ROTATION_FILES[spec];
  if (!file) throw new Error(`no rotation for ${spec}`);
  const raw = ROTATION_SOURCES[file] as { entries: { id: string; notes?: Words }[] };
  return new Map(raw.entries.flatMap((e) => (e.notes ? [[e.id, e.notes] as const] : [])));
}

/** The spells the line and its tooltip can name for a spec: its conditions' (a server-only aura by its client spell) and its notes'. */
export function hintSpells(spec: string): number[] {
  const rotation = ROTATIONS[spec];
  if (!rotation) return [];
  const ids = new Set<number>();
  for (const e of rotation.entries) for (const c of e.when) if (c.spell) ids.add(usableSpellOf(c.spell) ?? c.spell);
  for (const notes of rotationNotes(spec).values()) for (const text of Object.values(notes)) for (const m of text.matchAll(/\{spell:(\d+)\}/g)) ids.add(Number(m[1]));
  return [...ids];
}
