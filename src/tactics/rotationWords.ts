// A rotation in words (stage S1d): conditions, the values decide() saw, trace items, holds and problems, in our own labels
// (labels.ts rotation, enGB and deDE) with the spells' names from Spell.dbc, which the page passes as `spell`.

import type { Check, Hold, ResolvedRotation, RotationProblem, TraceItem } from "../engine/rotation.ts";
import { formatNumber, type Labels } from "./labels.ts";

const fill = (template: string, values: Record<string, string>): string => template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? `{${key}}`);
/** A condition's number; an empty or invalid one (a draft being edited) as "?". */
const number = (l: Labels, v: number | boolean): string => (typeof v === "number" && Number.isFinite(v) ? formatNumber(l, v, 1) : "?");

export function condText(l: Labels, c: Check, spell: (id: number) => string): string {
  const w = l.rotation.conds;
  const t = (template: string) => fill(template, { spell: c.spell ? spell(c.spell) : "", n: number(l, c.arg) });
  switch (c.kind) {
    case "buffUp": return t(c.arg ? w.buffUp : w.buffDown);
    case "buffRemainsBelow": return t(w.buffRemainsBelow);
    case "buffStacksAtLeast": return t(w.buffStacksAtLeast);
    case "debuffUp": return t(c.arg ? w.debuffUp : w.debuffDown);
    case "debuffRemainsBelow": return t(w.debuffRemainsBelow);
    case "cooldownReady": return t(w.cooldownReady);
    case "manaBelow": return t(w.manaBelow);
    case "targetHpBelow": return t(w.targetHpBelow);
    case "healthBelow": return t(w.healthBelow);
    case "runicPowerAtLeast": return t(w.runicPowerAtLeast);
    case "moving": return t(c.arg ? w.moving : w.standing);
  }
}

/** What decide() saw for a condition (rotation.ts evaluate): yes or no, seconds, stacks or percent; null as no end or no target. */
export function valueText(l: Labels, c: Check, value: number | boolean | null): string {
  const w = l.rotation;
  if (typeof value === "boolean") return value ? w.yes : w.no;
  if (value === null) return c.kind === "targetHpBelow" ? w.noTarget : w.noEnd;
  if (c.kind === "buffStacksAtLeast") return formatNumber(l, value, 0);
  if (c.kind === "manaBelow" || c.kind === "targetHpBelow" || c.kind === "healthBelow" || c.kind === "runicPowerAtLeast") return `${formatNumber(l, value, 1, true)} %`;
  return `${formatNumber(l, value, 1, true)} s`;
}

/** Why an entry above the chosen one was passed over, by the rotation the run used. */
export function traceText(l: Labels, item: TraceItem, rotation: ResolvedRotation | undefined, spell: (id: number) => string): string {
  const w = l.rotation;
  if ("off" in item) return w.traceOff;
  if ("refused" in item) return fill(w.traceRefused, { reason: w.refusals[item.refused] });
  if ("queued" in item) return w.traceQueued;
  const check = rotation?.entries.find((e) => e.id === item.entry)?.when[item.cond];
  if (!check) throw new Error(`the trace names condition ${item.cond} of entry "${item.entry}", which the run's rotation does not have`);
  return fill(w.traceFailed, { condition: condText(l, check, spell), value: valueText(l, check, item.value) });
}

export const holdText = (l: Labels, hold: Hold): string => l.rotation.holds[hold];

/** A problem with its place, counted from 1 for the reader. */
export function problemText(l: Labels, p: RotationProblem): string {
  const w = l.rotation;
  const at = p.entry === undefined ? "" : p.cond === undefined ? fill(w.problemEntry, { entry: String(p.entry + 1) })
    : fill(w.problemCond, { entry: String(p.entry + 1), cond: String(p.cond + 1) });
  return at ? `${at}: ${w.problems[p.code]}` : w.problems[p.code];
}
