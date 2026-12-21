// A rotation in words (stage S1d): conditions, the values decide() saw, trace items, holds and problems, in our own labels
// (labels.ts rotation, enGB and deDE) with the spells' names from Spell.dbc, which the page passes as `spell`.

import type { Check, EntryTarget, Hold, ResolvedRotation, RotationProblem, TraceItem } from "../engine/rotation.ts";
import { formatNumber, type Labels } from "./labels.ts";
import { usableSpellOf } from "./pageSpells.ts";

const fill = (template: string, values: Record<string, string>): string => template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? `{${key}}`);
/** A condition's number; an empty or invalid one (a draft being edited) as "?". */
const number = (l: Labels, v: number | boolean): string => (typeof v === "number" && Number.isFinite(v) ? formatNumber(l, v, 1) : "?");

/**
 * A condition's subject in the form (its select): the spell's name, or for an aura the client lacks (Rune Strike's window
 * 56817) its client spell with our "usable" (pageSpells.ts usableSpellOf).
 */
export function subjectText(l: Labels, id: number, spell: (id: number) => string): string {
  const usable = usableSpellOf(id);
  return usable === undefined ? spell(id) : fill(l.rotation.usable, { spell: spell(usable) });
}

export function condText(l: Labels, c: Check, spell: (id: number) => string): string {
  const w = l.rotation.conds;
  // A buff the client lacks reads as its client spell being usable, as the client shows it (pageSpells.ts usableSpellOf); any
  // other condition on it names it by its subject's words.
  const usable = c.spell ? usableSpellOf(c.spell) : undefined;
  const t = (template: string) => fill(template, { spell: c.spell ? subjectText(l, c.spell, spell) : "", n: number(l, c.arg) });
  const u = (template: string) => fill(template, { spell: spell(usable!), n: number(l, c.arg) });
  if (usable !== undefined) {
    if (c.kind === "buffUp") return u(c.arg ? w.usableUp : w.usableDown);
    if (c.kind === "buffRemainsBelow") return u(w.usableRemainsBelow);
    if (c.kind === "buffStacksAtLeast") return u(w.usableStacksAtLeast);
  }
  switch (c.kind) {
    case "buffUp": return t(c.arg ? w.buffUp : w.buffDown);
    case "buffRemainsBelow": return t(w.buffRemainsBelow);
    case "buffStacksAtLeast": return t(w.buffStacksAtLeast);
    case "buffAfter": return fill(w.buffAfter, { spell: subjectText(l, c.spell, spell), other: c.other ? subjectText(l, c.other, spell) : "?" });
    case "debuffUp": return t(c.arg ? w.debuffUp : w.debuffDown);
    case "debuffRemainsBelow": return t(w.debuffRemainsBelow);
    case "cooldownReady": return t(w.cooldownReady);
    case "manaBelow": return t(w.manaBelow);
    case "manaAtLeast": return t(w.manaAtLeast);
    case "targetHpBelow": return t(w.targetHpBelow);
    case "healthBelow": return t(w.healthBelow);
    case "healthAtLeast": return t(w.healthAtLeast);
    case "runicPowerAtLeast": return t(w.runicPowerAtLeast);
    case "moving": return t(c.arg ? w.moving : w.standing);
    case "hotUp": return t(c.arg ? w.hotUp : w.hotDown);
    case "hotRemainsBelow": return t(w.hotRemainsBelow);
    case "hotStacksBelow": return t(w.hotStacksBelow);
    case "membersBelow": return fill(c.group ? w.membersBelowGroup : w.membersBelow, { n: number(l, c.arg), count: c.count === undefined ? "?" : number(l, c.count) });
    case "lastCast": return t(c.arg ? w.lastCastIs : w.lastCastIsNot);
    case "targetInMeleeRange": return t(c.arg ? w.targetInMelee : w.targetOutOfMelee);
    case "cooldownRunning": return t(c.arg ? w.cooldownRunningIs : w.cooldownRunningIsNot);
    case "energyAtLeast": return t(w.energyAtLeast);
    case "energyBelow": return t(w.energyBelow);
    case "comboAtLeast": return t(w.comboAtLeast);
    case "comboBelow": return t(w.comboBelow);
    case "rageAtLeast": return t(w.rageAtLeast);
    case "lifetimeAtLeast": return t(w.lifetimeAtLeast);
    case "anyDebuffUp": return t(c.arg ? w.anyDebuffUp : w.anyDebuffDown);
    case "anyDebuffRemainsBelow": return t(w.anyDebuffRemainsBelow);
    case "anyDebuffStacksBelow": return t(w.anyDebuffStacksBelow);
    case "totemUp": return t(c.arg ? w.totemUp : w.totemDown);
    // 17 Dec 2026: the entry's own spell (c.other) since my last cast of the named one.
    case "castSince": if (c.other === c.spell) return fill(c.arg ? w.castOwnIs : w.castOwnIsNot, { spell: subjectText(l, c.spell, spell) });
      return fill(c.arg ? w.castSinceIs : w.castSinceIsNot, { spell: subjectText(l, c.spell, spell), other: c.other ? subjectText(l, c.other, spell) : "?" });
    case "targetIsBoss": return t(c.arg ? w.targetIsBoss : w.targetIsNotBoss);
    case "enemiesNear": return t(w.enemiesNear);
  }
}

/** What decide() saw for a condition (rotation.ts evaluate): yes or no, seconds, stacks or percent; null as no end or no target. */
export function valueText(l: Labels, c: Check, value: number | boolean | null): string {
  const w = l.rotation;
  if (typeof value === "boolean") return value ? w.yes : w.no;
  if (value === null) return c.kind === "targetHpBelow" || c.kind === "targetInMeleeRange" || c.kind === "lifetimeAtLeast" || c.kind === "targetIsBoss" || c.kind === "enemiesNear" ? w.noTarget : w.noEnd;
  if (c.kind === "buffStacksAtLeast" || c.kind === "hotStacksBelow" || c.kind === "anyDebuffStacksBelow" || c.kind === "membersBelow" || c.kind === "energyAtLeast" || c.kind === "energyBelow"
    || c.kind === "comboAtLeast" || c.kind === "comboBelow" || c.kind === "rageAtLeast" || c.kind === "enemiesNear") return formatNumber(l, value, 0);
  if (c.kind === "manaBelow" || c.kind === "manaAtLeast" || c.kind === "targetHpBelow" || c.kind === "healthBelow" || c.kind === "healthAtLeast" || c.kind === "runicPowerAtLeast") return `${formatNumber(l, value, 1, true)} %`;
  return `${formatNumber(l, value, 1, true)} s`;
}

/** Why an entry above the chosen one was passed over, by the rotation the run used. */
export function traceText(l: Labels, item: TraceItem, rotation: ResolvedRotation | undefined, spell: (id: number) => string): string {
  const w = l.rotation;
  if ("off" in item) return w.traceOff;
  if ("refused" in item) return fill(w.traceRefused, { reason: w.refusals[item.refused] });
  if ("queued" in item) return w.traceQueued;
  if ("held" in item) return w.traceThreat;
  const check = rotation?.entries.find((e) => e.id === item.entry)?.when[item.cond];
  if (!check) throw new Error(`the trace names condition ${item.cond} of entry "${item.entry}", which the run's rotation does not have`);
  return fill(w.traceFailed, { condition: condText(l, check, spell), value: valueText(l, check, item.value) });
}

export const holdText = (l: Labels, hold: Hold): string => l.rotation.holds[hold];

/** Whom an entry casts at (rotation.ts EntryTarget, S3c1), in words. */
export const targetText = (l: Labels, target: EntryTarget): string => l.rotation.targets[target];

/** An entry's target in its summary (`at {target}`), with S7c1's "leave the tanks out" on a shield entry. */
export const entryTargetText = (l: Labels, entry: { target?: EntryTarget; noTanks?: true; prePull?: number }): string =>
  l.rotation.at.replace("{target}", targetText(l, entry.target ?? "aim")) + (entry.noTanks ? l.rotation.noTanksSuffix : "")
    + (entry.prePull !== undefined ? l.rotation.prePullSuffix.replace("{n}", String(entry.prePull)) : "");

/** A problem with its place, counted from 1 for the reader. */
export function problemText(l: Labels, p: RotationProblem): string {
  const w = l.rotation;
  const at = p.entry === undefined ? "" : p.cond === undefined ? fill(w.problemEntry, { entry: String(p.entry + 1) })
    : fill(w.problemCond, { entry: String(p.entry + 1), cond: String(p.cond + 1) });
  return at ? `${at}: ${w.problems[p.code]}` : w.problems[p.code];
}
