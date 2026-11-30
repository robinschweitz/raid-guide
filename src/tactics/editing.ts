// The tactics editor's pure helpers (no page, no DOM): rounding what a drag sets, the owner's words in
// both languages, the stages split by the chosen difficulty, the timeline's marks and bands, the threat hold's choice and a healer
// slot's heal pool.

import { CLIENT_LOCALES, type ClientLocale } from "../locale/ClientLocale.ts";
import type { HealPoolMember, Phase, Playbook, Slot, TargetOrder, Words } from "../engine/playbook.ts";
import type { BossModule } from "../engine/boss.ts";
import type { Frame } from "../engine/recording.ts";
import { presetOf, THREAT_PRESETS, type ThreatPreset } from "../engine/threatHold.ts";
import { HEAL_POOL_MEMBERS, healPoolOf, healProfileOf, type HealProfile } from "../engine/healTarget.ts";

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

/** The fight's seconds the timeline labels: every `every` s whose moment lies within the run (zero: the pull, ms). */
export function secondMarks(zero: number, total: number, every = 10): number[] {
  const marks: number[] = [];
  for (let s = Math.ceil(-zero / (every * 1000)) * every || 0; s * 1000 + zero <= total; s += every) marks.push(s);
  return marks;
}

/** The step between the timeline's second labels: the smallest of 10, 30, 60, 120 s that leaves `minGap` px between them. */
export function markStep(total: number, width: number, minGap: number): number {
  const perSecond = (width * 1000) / Math.max(1, total);
  return [10, 30, 60, 120].find((step) => step * perSecond >= minGap) ?? 120;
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

/** The moment (ms) nearest to `t` at which a stage holds: the first one after `t`, else the last one before; null if never. */
export function stageMoment(frames: readonly Frame[], stage: string, t: number): number | null {
  let before: number | null = null;
  for (const frame of frames) {
    if (frame.stage !== stage) continue;
    if (frame.t >= t) return frame.t;
    before = frame.t;
  }
  return before;
}

/**
 * Where the timeline goes to show a stage: `t` itself when the stage holds then; else the nearest
 * moment it holds (stageMoment), and when that is where one of its stretches begins, up to 3 s into
 * it so its bots have walked to their spots; null when the stage never holds in the run.
 */
export function stageEntry(frames: readonly Frame[], total: number, stage: string, t: number): number | null {
  const at = stageMoment(frames, stage, t);
  if (at === null) return null;
  const band = stageBands(frames, total).find((b) => b.stage === stage && b.from <= at && at < b.to);
  if (band && band.from <= t && t < band.to) return t;
  return band && at === band.from ? Math.min(band.from + 3000, band.to - 250) : at;
}

/**
 * The boss module's default kill order (BossModule.targets, by role) as a playbook's (by slot): each
 * entry's slots are those whose `who.role` is one of its roles, in the playbook's slot order.
 */
export function defaultTargets(book: Playbook, module: BossModule): TargetOrder[] {
  return module.targets.map((rule) => ({
    unit: rule.unit,
    slots: book.slots.filter((s) => s.who.role !== undefined && (rule.roles as readonly string[]).includes(s.who.role)).map((s) => s.id),
  }));
}

/** The threat hold's choice in the editor: absent (the classic rule), a preset's numbers, or the owner's own. */
export type ThreatChoice = "absent" | ThreatPreset | "custom";

/** Which choice the playbook's threatHold is. */
export function threatChoice(book: Playbook): ThreatChoice {
  return book.threatHold === undefined ? "absent" : presetOf(book.threatHold) ?? "custom";
}

/** Sets a preset's numbers as the playbook's threatHold (its own copy), or removes the field ("absent"). */
export function setThreatChoice(book: Playbook, choice: "absent" | ThreatPreset): void {
  if (choice === "absent") delete book.threatHold;
  else book.threatHold = structuredClone(THREAT_PRESETS[choice]);
}

/** A share typed in percent as the field's fraction: whole percents from 1 to 100. */
export const shareOfPercent = (percent: number): number => Math.max(1, Math.min(100, Math.round(percent))) / 100;

/**
 * Changes one of the hold's values; a hold that is absent or off starts from the classic numbers (what an absent field
 * means), so the change is made to the rule the bots followed.
 */
export function setThreatValue(book: Playbook, change: { share?: number; aoeShare?: number; against?: "victim" | "topTank" }): void {
  const now = book.threatHold === undefined || "off" in book.threatHold ? THREAT_PRESETS.classic : book.threatHold;
  if ("off" in now) throw new Error("the classic threat preset is off");
  book.threatHold = { share: change.share ?? now.share, aoeShare: change.aoeShare ?? now.aoeShare, against: change.against ?? now.against };
}

/** The heal pool as the editor shows it: its members (absent: the whole raid), whether the field is absent, and the profile it implies. */
export function healPoolChoice(slot: Slot): { members: HealPoolMember[]; absent: boolean; profile: HealProfile } {
  const members = [...healPoolOf(slot)];
  return { members, absent: slot.healPool === undefined, profile: healProfileOf(members) };
}

/**
 * Checks or unchecks one member; false when it would leave the pool empty (nothing changes). The pool keeps HEAL_POOL_MEMBERS' order;
 * exactly the whole raid is written as the absent field (the same rule, healTarget.ts ABSENT_HEAL_POOL).
 */
export function setHealPoolMember(slot: Slot, member: HealPoolMember, on: boolean): boolean {
  const now = healPoolOf(slot);
  const next = HEAL_POOL_MEMBERS.filter((m) => (m === member ? on : now.includes(m)));
  if (next.length === 0) return false;
  if (next.length === 1 && next[0] === "raid") delete slot.healPool;
  else slot.healPool = next;
  return true;
}
