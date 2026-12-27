// The parts of the list on the left: the fight's chapters ("Phase 2"; the boss module names them and what is seen in each), the owner's own
// groups, and what belongs to no part. An order stands in every chapter in which what sets it off can happen, unless the owner put it
// elsewhere (playbook.ts `shown`). Only the list changes: no run reads any of this.

import type { BossModule, ChapterDef } from "../engine/boss.ts";
import { defOf, spellsOf, unitsOf } from "../engine/builtin.ts";
import type { Mechanic, OwnRule, Playbook, RuleCondition, TargetOrder, Words } from "../engine/playbook.ts";
import type { Frame } from "../engine/recording.ts";
import { mechanicMoment } from "./builtins.ts";
import type { Moment, MomentGroup } from "./orders.ts";

type Chaptered = Pick<BossModule, "chapters">;
/** The chapters something belongs to; null: nothing tells. */
type In = readonly string[] | null;

const having = (module: Chaptered, has: (c: ChapterDef) => boolean): In => {
  const found = (module.chapters ?? []).filter(has).map((c) => c.id);
  return found.length ? found : null;
};
const sign = (module: Chaptered, name: string): In => having(module, (c) => c.signs.includes(name));
/** In one of them. */
const union = (all: readonly In[]): In => {
  const known = all.filter((x) => x !== null);
  return known.length ? [...new Set(known.flat())] : null;
};
/** In all of them; what contradicts itself tells nothing. */
const both = (all: readonly In[]): In => {
  const known = all.filter((x) => x !== null);
  const left = known.slice(1).reduce<readonly string[]>((a, b) => a.filter((id) => b.includes(id)), known[0] ?? []);
  return left.length ? left : null;
};

function ofCondition(module: Chaptered, book: Pick<Playbook, "phases">, c: RuleCondition): In {
  switch (c.if) {
    case "stage": return stageChapters(module, book, c.stage);
    case "bossCasting": case "bossAura": case "selfAura": case "raidAura": return sign(module, c.spell);
    case "alive": return sign(module, c.unit);
    case "timer": return sign(module, c.timer);
    case "counter": return having(module, (each) => {
      const n = each.counts?.[c.counter];
      return n !== undefined ? n >= (c.atLeast ?? -Infinity) && n < (c.below ?? Infinity) : each.signs.includes(c.counter);
    });
    default: return null;
  }
}

/** The chapters a stage of the playbook belongs to. */
export function stageChapters(module: Chaptered, book: Pick<Playbook, "phases">, stage: string): In {
  const when = book.phases.find((p) => p.id === stage)?.when;
  return when === undefined ? null : having(module, (c) => c.stages.includes(when));
}

/** The chapters of conditions on top of what else is known. */
function ofWhen(module: Chaptered, book: Pick<Playbook, "phases">, held: Pick<OwnRule, "match"> & { when?: readonly RuleCondition[] }, own: In): In {
  const all = (held.when ?? []).map((c) => ofCondition(module, book, c));
  // Any of them: one that tells nothing can hold anywhere.
  const when = held.match === "any" ? (all.includes(null) ? null : union(all)) : both(all);
  return both([own, when]);
}

export function ruleChapters(module: Chaptered, book: Pick<Playbook, "phases">, rule: OwnRule): In {
  const act = rule.do, at = "cast" in act ? /^(?:unit|loose|aura):(.+)$/.exec(act.at)?.[1] : undefined;
  return ofWhen(module, book, rule, at !== undefined ? sign(module, at) : "target" in act ? union(act.target.map((u) => sign(module, u))) : null);
}
export const targetChapters = (module: Chaptered, book: Pick<Playbook, "phases">, entry: TargetOrder): In => ofWhen(module, book, entry, sign(module, entry.unit));
export function mechanicChapters(module: BossModule, book: Pick<Playbook, "phases">, rule: Mechanic): In {
  const def = defOf(module, rule);
  if (!def) return null;
  const { spell, stage } = mechanicMoment(module, { ...rule, when: [] });
  const units = union(unitsOf(def).map((u) => sign(module, u))), spells = union(spellsOf(def).map((s) => sign(module, s)));
  const own = units ?? spells ?? (spell !== undefined ? sign(module, spell) : stage !== undefined ? stageChapters(module, book, stage) : null);
  return ofWhen(module, book, rule, own);
}

/** Where the owner put it: those of the parts named that there still are; none left: null, and its moment tells. */
export function shownIn(module: Chaptered, book: Pick<Playbook, "sections">, shown: readonly string[] | undefined): In {
  const there = (shown ?? []).filter((id) => book.sections?.some((s) => s.id === id) || module.chapters?.some((c) => c.id === id));
  return there.length ? there : null;
}

export interface Section<B> { key: string; kind: "own" | "chapter" | "moment" | "rest"; label?: Words; groups: MomentGroup<B>[] }

/**
 * The board's moments (orders.ts boardOf) put into the parts of the list: before the pull and the pull, the owner's groups, the chapters, the
 * rest. Without chapters every moment is a part of its own. `where`: the parts an entry stands in; null: none in particular.
 */
export function sectionsOf<B>(module: Chaptered, book: Pick<Playbook, "phases" | "sections">, groups: readonly MomentGroup<B>[], where: (entry: { rule: OwnRule } | { built: B }) => In, all = true): Section<B>[] {
  const own: Section<B>[] = (book.sections ?? []).map((s) => ({ key: s.id, kind: "own", label: s.label, groups: [] }));
  const chapters: Section<B>[] = (module.chapters ?? []).map((c) => ({ key: c.id, kind: "chapter", label: c.label, groups: [] }));
  const before: Section<B>[] = [], moments: Section<B>[] = [], rest: Section<B>[] = [], named = [...own, ...chapters];
  const into = (section: Section<B>, moment: Moment): MomentGroup<B> => {
    let group = section.groups.find((g) => g.moment.key === moment.key);
    if (!group) section.groups.push(group = { moment, rules: [], built: [] });
    return group;
  };
  for (const { moment, rules, built } of groups) {
    const stage = moment.stage, stageIn = stage === undefined ? null : stageChapters(module, book, stage);
    // The part of what no chapter claims: the stages before the fight and, without chapters, every moment by itself; else the whole fight.
    let home: Section<B> | undefined;
    const alone = (): Section<B> => {
      if (home) return home;
      const last = moment.key === "habits" || moment.key === "fixed", single = last || stage !== undefined || !chapters.length;
      const list = last ? rest : stage !== undefined && !stageIn && chapters.length ? before : moments;
      home = single ? undefined : list.find((s) => s.key === "always");
      if (!home) list.push(home = { key: single ? moment.key : "always", kind: last ? "rest" : "moment", groups: [] });
      return home;
    };
    // A stage is there without orders too: where everyone stands in it.
    if (stage !== undefined && all) { if (stageIn) for (const id of stageIn) into(named.find((s) => s.key === id)!, moment); else into(alone(), moment); }
    // Conditions that contradict the chapters' own (a counter still at the last phase) leave an order where its stage is.
    const homes = (told: In): Section<B>[] => { const ids = told ?? stageIn, found = named.filter((s) => ids?.includes(s.key)); return found.length && !ids!.includes(moment.key) ? found : [...found, alone()]; };
    for (const rule of rules) for (const s of homes(where({ rule }))) into(s, moment).rules.push(rule);
    for (const item of built) for (const s of homes(where({ built: item }))) into(s, moment).built.push(item);
  }
  // In a part: the stages first, what has no sign of its own last.
  const rank = (m: Moment) => (m.stage !== undefined ? 0 : m.key === "always" ? 2 : 1);
  for (const s of named) s.groups.sort((a, b) => rank(a.moment) - rank(b.moment));
  const whole = (s: Section<B>) => Number(s.key === "always");
  return [...before, ...own.filter((s) => all || s.groups.length), ...chapters.filter((s) => s.groups.length), ...moments.sort((a, b) => whole(a) - whole(b)), ...rest];
}

/** The chapter at each frame: a stage that several chapters have goes on with the one before; null: before the first, and after the fight. */
export function chapterAt(module: Chaptered, book: Pick<Playbook, "phases">, frames: readonly Pick<Frame, "stage">[]): (string | null)[] {
  const of = new Map(book.phases.map((p) => [p.id, stageChapters(module, book, p.id)]));
  let last: string | null = null;
  return frames.map((f) => {
    const here = f.stage === null ? null : of.get(f.stage) ?? null;
    if (!here) return null;
    return (last = last !== null && here.includes(last) ? last : here[0]!);
  });
}

// ---- the owner's groups ----
export function addSection(book: Playbook, label: Words): string {
  const all = (book.sections ??= []);
  let n = all.length + 1;
  while (all.some((s) => s.id === `own-${n}`)) n++;
  all.push({ id: `own-${n}`, label: { ...label } });
  return `own-${n}`;
}

const holders = (book: Playbook): { shown?: string[] }[] => [...(book.rules ?? []), ...(book.mechanics ?? []), ...(book.targets ?? [])];

/** Its orders go back to where their moment belongs. */
export function removeSection(book: Playbook, id: string): void {
  book.sections = (book.sections ?? []).filter((s) => s.id !== id);
  if (!book.sections.length) delete book.sections;
  for (const held of holders(book)) if (held.shown) setShown(held, held.shown.filter((x) => x !== id));
}

/** One place up, the first one to the end. */
export function raiseSection(book: Playbook, id: string): void {
  const all = book.sections ?? [], i = all.findIndex((s) => s.id === id);
  if (i < 0) throw new Error(`no group "${id}"`);
  all.splice(i === 0 ? all.length : i - 1, 0, ...all.splice(i, 1));
}

export function setShown(held: { shown?: string[] }, ids: readonly string[]): void { if (ids.length) held.shown = [...ids]; else delete held.shown; }

/** The plan as a fight reads it: without the owner's groups and what they hold, so that ordering the list plays nothing anew. */
export function planOf(book: Playbook): Playbook {
  return JSON.parse(JSON.stringify({ ...book, sections: undefined }, (key, value: unknown) => (key === "shown" ? undefined : value))) as Playbook;
}
