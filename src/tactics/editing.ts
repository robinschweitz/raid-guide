// The tactics editor's pure helpers (no page, no DOM): rounding what a drag sets, the owner's words in
// both languages, the stages split by the chosen difficulty, and the timeline's marks and bands.

import { CLIENT_LOCALES, type ClientLocale } from "../locale/ClientLocale.ts";
import type { Phase, Playbook, Words } from "../engine/playbook.ts";
import type { Frame } from "../engine/recording.ts";

/** A dragged coordinate or distance: one decimal (a tenth of a yard). */
export const round1 = (n: number): number => Math.round(n * 10) / 10;

/** An angle in whole degrees in (-180, 180]. */
export function degrees(radians: number): number {
  let d = Math.round((radians * 180) / Math.PI) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/** A half of the owner's words that is still empty while the other half is written. */
export function halfMissing(words: Words | undefined, locale: ClientLocale): boolean {
  return !!words && !words[locale] && CLIENT_LOCALES.some((other) => !!words[other]);
}

const anyHalfMissing = (words: Words | undefined) => CLIENT_LOCALES.some((locale) => halfMissing(words, locale));

/**
 * Whether a text the Texts tab shows lacks a language: for a rule its name and note; otherwise the
 * slot's note in the stage, the slot's name and the stage's name.
 */
export function textsMissing(book: Playbook, stage: string, slot: string, rule: string | null): boolean {
  if (rule) {
    const m = book.mechanics?.find((each) => each.id === rule);
    return anyHalfMissing(m?.label) || anyHalfMissing(m?.notes);
  }
  const phase = book.phases.find((p) => p.id === stage);
  return anyHalfMissing(phase?.places[slot]?.notes)
    || anyHalfMissing(book.slots.find((s) => s.id === slot)?.label)
    || anyHalfMissing(phase?.label);
}

export interface IndexedStage { phase: Phase; index: number }

/** The stages that apply to the chosen difficulty and those that do not, each in the plan's order. */
export function splitStages(phases: readonly Phase[], heroic: boolean): { fits: IndexedStage[]; other: IndexedStage[] } {
  const fits: IndexedStage[] = [], other: IndexedStage[] = [];
  phases.forEach((phase, index) => {
    const applies = !phase.difficulty || (phase.difficulty === "heroic") === heroic;
    (applies ? fits : other).push({ phase, index });
  });
  return { fits, other };
}

/** The fight's seconds the timeline labels: every 10 s whose moment lies within the run (zero: the pull, ms). */
export function secondMarks(zero: number, total: number): number[] {
  const marks: number[] = [];
  for (let s = Math.ceil(-zero / 10000) * 10 || 0; s * 1000 + zero <= total; s += 10) marks.push(s);
  return marks;
}

export interface StageBand { stage: string | null; from: number; to: number }

/** The run's stages as bands: each from where it began to where the next began (the last to `total`). */
export function stageBands(frames: readonly Frame[], total: number): StageBand[] {
  const bands: StageBand[] = [];
  for (const frame of frames) {
    const last = bands.at(-1);
    if (last && last.stage === frame.stage) continue;
    if (last) last.to = frame.t;
    bands.push({ stage: frame.stage, from: frame.t, to: total });
  }
  return bands;
}
