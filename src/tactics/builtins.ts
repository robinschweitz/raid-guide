// What the engine and the boss's module bring along, as orders of the board (the owner, 27 Dec 2026: the logic of everything visible and
// changeable): each one's moment, its numbers and its steps (builtinWords.ts). Drawn by Lists.ts and BuiltinPanel.ts.

import { defOf, habitsOf, RULE_VALUES, spellsOf, unitsOf, valueOf, type Habit } from "../engine/builtin.ts";
import { bossOf } from "../engine/bosses/index.ts";
import type { BossModule, MechanicDef } from "../engine/boss.ts";
import { fillNames } from "../engine/names.ts";
import { raidHeroismWaits } from "../engine/raidHeroism.ts";
import type { Mechanic, Playbook, TargetOrder } from "../engine/playbook.ts";
import { BUILTIN_WORDS } from "./builtinWords.ts";
import type { Editor } from "./Editor.ts";
import { momentOf, type Moment } from "./orders.ts";
import { OWN_MOVES, type OwnMove } from "./editing.ts";
import { namesOf } from "./vocabulary.ts";

/** One of the raid's general habits, a move of the playbook's `allow`, or the list of what is fixed. */
export type HabitKey = Habit | OwnMove | "fixed";
export type BuiltItem = { kind: "rule"; rule: Mechanic } | { kind: "target"; index: number; entry: TargetOrder } | { kind: "habit"; habit: HabitKey };

export interface NumberDef { key: string; default: number; min: number; max: number; whole: boolean }
/** The numbers that are fields of the rule itself (playbook.ts Mechanic), with the engine's defaults where they are read. */
const FIELDS: Readonly<Partial<Record<MechanicDef["rule"], readonly (NumberDef & { key: "stacks" | "lead" | "distance" | "power" })[]>>> = {
  "taunt-at-stacks": [{ key: "stacks", default: 3, min: 1, max: 20, whole: true }],
  shelter: [{ key: "stacks", default: 2, min: 1, max: 20, whole: true }],
  collect: [{ key: "stacks", default: 6, min: 1, max: 20, whole: true }],
  trap: [{ key: "lead", default: 5, min: 0, max: 60, whole: false }],
  pass: [{ key: "lead", default: 10, min: 1, max: 60, whole: true }],
  "taunt-near": [{ key: "distance", default: 8, min: 0, max: 40, whole: false }],
  "defensive-at-power": [{ key: "power", default: 70, min: 0, max: 100, whole: true }],
};
/** The cooldowns with a moment of their own (stage, health) instead of a sign of the fight. */
export const COOLDOWNS: readonly MechanicDef["rule"][] = ["heroism", "divine-sacrifice", "power-infusion", "pain-suppression"];
/** The kinds whose groups' order counts. */
export const ORDERED: readonly MechanicDef["rule"][] = ["bite", "man"];

/** The number a step names, its bounds and what it is now. */
export function numberOf(rule: Mechanic, def: MechanicDef, key: string): NumberDef & { value: number } {
  const field = FIELDS[def.rule]?.find((f) => f.key === key);
  if (field) return { ...field, value: rule[field.key] ?? field.default };
  const v = RULE_VALUES[def.rule]?.find((each) => each.key === key);
  if (!v) throw new Error(`a rule of kind "${def.rule}" has no number "${key}"`);
  return { key, default: valueOf({}, def, key), min: v.min, max: v.max, whole: false, value: valueOf(rule, def, key) };
}
/** Sets it within its bounds; empty, or the default of a kind's value: the kind's own again. `def`: the kind's own definition. */
export function setNumber(rule: Mechanic, def: MechanicDef, key: string, to: number | undefined): void {
  const n = numberOf({ ...rule, values: {} }, def, key), field = FIELDS[def.rule]?.find((f) => f.key === key);
  const value = Math.max(n.min, Math.min(n.max, n.whole ? Math.round(to ?? n.default) : to ?? n.default));
  if (field) { rule[field.key] = value; return; }
  const values = { ...rule.values };
  if (value === n.default) delete values[key]; else values[key] = value;
  if (Object.keys(values).length) rule.values = values; else delete rule.values;
}

/** The module's name of the spell a kind's icon shows. */
const iconSpell = (module: BossModule, icon: string): string | undefined => { const id = module.show.icons[icon]; return id === undefined ? undefined : Object.keys(module.spells).find((k) => module.spells[k] === id); };

/** Where the board shows a ready-made rule: a stage the owner named, else what sets it off. */
export function mechanicMoment(module: BossModule, rule: Mechanic): Moment {
  const stage = rule.match === "any" ? undefined : rule.when?.find((c) => c.if === "stage");
  if (stage) return momentOf({ when: [stage] });
  const def = defOf(module, rule);
  if (!def) return { key: "always" };
  if (COOLDOWNS.includes(def.rule)) return rule.stage !== undefined ? { key: `stage:${rule.stage}`, stage: rule.stage } : rule.health !== undefined ? { key: "bossHp" } : { key: "always" };
  if (def.rule === "trap") return { key: `timer:${def.timer}` };
  if (def.rule === "defensive-at-power") return { key: "bossPower" };
  // A creature is what the raid sees first; a debuff where nothing hunts.
  const unit = def.rule === "lead" ? undefined : unitsOf(def)[0];
  if (unit !== undefined) return { key: `unit:${unit}`, unit };
  const spell = spellsOf(def)[0] ?? ("icon" in def ? iconSpell(module, def.icon) : undefined);
  return spell === undefined ? { key: "always" } : { key: `spell:${spell}`, spell };
}

/** Everything built in for this playbook, each with its moment. `targets`: the kill order, the playbook's or the boss's. */
export function builtIns(book: Playbook, targets: readonly TargetOrder[]): { moment: Moment; item: BuiltItem }[] {
  const module = bossOf(book.boss);
  return [
    ...(book.mechanics ?? []).map((rule) => ({ moment: mechanicMoment(module, rule), item: { kind: "rule", rule } as BuiltItem })),
    ...targets.map((entry, index) => ({ moment: { key: `unit:${entry.unit}`, unit: entry.unit }, item: { kind: "target", index, entry } as BuiltItem })),
    ...[...OWN_MOVES, ...habitsOf(module, book), "fixed" as const].map((habit) => ({ moment: { key: habit === "fixed" ? "fixed" : "habits" }, item: { kind: "habit", habit } as BuiltItem })),
  ];
}

export const habitOn = (book: Playbook, habit: HabitKey): boolean =>
  habit === "fixed" || ((OWN_MOVES as readonly string[]).includes(habit) ? (book.allow ?? ["avoid aoe"]).includes(habit) : !book.without?.includes(habit));

/** Switches a habit; the moves have their own list (editing.ts setOwnMove). */
export function setHabit(book: Playbook, habit: Habit, on: boolean): void {
  const off = (book.without ?? []).filter((h) => h !== habit);
  if (!on) off.push(habit);
  if (off.length) book.without = off; else delete book.without;
}

const list = (texts: readonly string[]): string => texts.join(", ");
const put = (text: string, values: Readonly<Record<string, string | undefined>>): string => text.replace(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all);

/** The kind's short name. */
export const kindName = (e: Editor, def: MechanicDef): string => fillNames(BUILTIN_WORDS[e.locale].rules[def.rule].name, e.names);

/** A ready-made rule's steps in the game's names; the numbers stay as {v:key}. */
export function stepsOf(e: Editor, rule: Mechanic): string[] {
  const module = bossOf(e.book.boss), def = defOf(module, rule), w = BUILTIN_WORDS[e.locale], n = namesOf(e);
  if (!def) throw new Error(`boss module "${module.id}" has no mechanic rule "${rule.kind}"`);
  const spells = (names: readonly string[] | undefined) => names && list([...new Set(names.map((s) => n.bossSpell(s)))]), units = (kinds: readonly string[] | undefined) => kinds && list([...new Set(kinds.map((k) => n.unit(k)))]);
  const icon = "icon" in def ? module.show.icons[def.icon] : undefined;
  const moment = [rule.stage !== undefined ? w.moment.stage.replace("{stage}", e.stageLabel(rule.stage)) : rule.health === undefined ? w.atPull : "", rule.health !== undefined ? w.moment.health.replace("{n}", e.num(rule.health)) : ""].filter(Boolean).join(" ");
  const values: Record<string, string | undefined> = {
    spells: spells(spellsOf(def)), units: units(unitsOf(def)), moment, icon: icon === undefined ? undefined : n.spell(icon),
    hunters: "hunters" in def ? units(def.hunters) : undefined, to: "to" in def ? units(def.to) : undefined, of: "of" in def ? n.unit(def.of) : undefined, after: "after" in def ? units(def.after) : undefined,
    busy: "busy" in def ? spells(def.busy) : undefined, timer: "timer" in def && def.timer ? n.timer(def.timer) : undefined,
    target: rule.target === undefined || rule.target === "mainTank" ? e.l.healPool.members.mainTank : e.slotLabel(rule.target),
  };
  const told = w.rules[def.rule] as { steps(def: MechanicDef, rule: Mechanic): string[] };
  return told.steps(def, rule).map((text) => fillNames(put(text, values), e.names));
}

/** An entry of the kill order as steps; what the boss's module adds for this creature comes last. */
export function killSteps(e: Editor, entry: TargetOrder): string[] {
  const w = BUILTIN_WORDS[e.locale], own = bossOf(e.book.boss).targets.filter((t) => t.unit === entry.unit);
  const tanks = entry.slots.some((id) => e.book.slots.find((s) => s.id === id)?.who.role === "tank");
  return [...w.killSteps[entry.pick ?? "nearest"].map((t) => put(t, { unit: namesOf(e).unit(entry.unit) })),
    ...(tanks ? [entry.untaunted || !habitOn(e.book, "loose-taunt") ? w.killUntaunted : w.killTaunt] : []),
    ...(own.some((t) => t.tanksOnly) ? [w.killTanksOnly] : []), ...(own.some((t) => t.offMain) ? [w.killOffMain] : [])];
}

/** A habit's name and steps, or what is fixed at this boss. */
export function habitWords(e: Editor, habit: HabitKey): { name: string; steps: string[] } {
  const w = BUILTIN_WORDS[e.locale], n = namesOf(e), module = bossOf(e.book.boss);
  const told = habit === "fixed" ? { name: w.fixed.name, steps: [...(module.fixed ?? []).map((words) => words[e.locale]), ...w.always] } : w.habits[habit];
  const heroismAt = raidHeroismWaits(module.id) ? w.heroismAt.later : w.heroismAt.pull;
  const fill = (text: string) => fillNames(put(text.replace(/\{([su]):(\w+)\}/g, (_, kind: string, key: string) => (kind === "s" ? n.bossSpell(key) : n.unit(key))), { heroismAt }), e.names);
  return { name: fill(told.name), steps: told.steps.map(fill) };
}

/** The kinds the "What?" of a new order offers: those of the boss's module, without a second Heroism or Divine Sacrifice. */
export function kindsToAdd(book: Playbook): [string, MechanicDef][] {
  return Object.entries(bossOf(book.boss).mechanics).filter(([kind]) => (kind !== "heroism" && kind !== "divine-sacrifice") || !book.mechanics?.some((m) => m.kind === kind));
}
