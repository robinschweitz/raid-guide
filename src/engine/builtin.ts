// What the owner may change about the behaviour the engine and the boss modules bring along (the owner, 27 Dec 2026: "for really everything one
// should see how the logic is, also things like killing an add, or doing this at that spell; exactly visible and in theory changeable too").
// A ready-made rule (playbook.ts Mechanic) may name other spells or adds than its kind (boss.ts MechanicDef), its own numbers, further
// conditions as an own rule has them, or be switched off; and the raid's general habits (HABITS) may be switched off one by one
// (Playbook.without). A playbook that names none of it plays as before.

import type { BossModule, MechanicDef } from "./boss.ts";
import type { Mechanic, Playbook } from "./playbook.ts";
import type { Unit, World } from "./types.ts";
import { bossOf } from "./bosses/index.ts";
import { checkConditions, ruleHolds } from "./ownRules.ts";

/** A number of a rule kind: its default (undefined: the kind's own, from its definition), its bounds, and what it counts. */
export interface ValueDef { key: string; default?: number; min: number; max: number; unit: "s" | "yd" | "deg" }

/** The numbers of each rule kind that a rule may set (Mechanic.values); those it has fields for (stacks, lead, distance, …) are not here. */
export const RULE_VALUES: Readonly<Partial<Record<MechanicDef["rule"], readonly ValueDef[]>>> = {
  reach: [{ key: "inside", default: 3, min: 0, max: 20, unit: "yd" }],
  interrupt: [{ key: "delay", default: 0.5, min: 0, max: 10, unit: "s" }],
  "crowd-control": [{ key: "delay", default: 0.5, min: 0, max: 10, unit: "s" }],
  kite: [{ key: "near", default: 14, min: 5, max: 40, unit: "yd" }, { key: "far", default: 24, min: 5, max: 60, unit: "yd" }],
  lead: [{ key: "near", default: 12, min: 0, max: 40, unit: "yd" }],
  outrun: [{ key: "rest", default: 20, min: 5, max: 60, unit: "yd" }],
  share: [{ key: "early", default: 2.5, min: 0, max: 10, unit: "s" }],
  bite: [{ key: "looks", default: 0.8, min: 0, max: 9, unit: "s" }],
  portal: [{ key: "early", default: 1, min: 0, max: 10, unit: "s" }],
  wheel: [{ key: "lead", min: 0, max: 30, unit: "s" }, { key: "distance", min: 5, max: 40, unit: "yd" }, { key: "flank", min: 5, max: 45, unit: "yd" }],
  outward: [{ key: "distance", min: 5, max: 60, unit: "yd" }, { key: "aside", default: 0, min: 0, max: 180, unit: "deg" }],
  trail: [{ key: "radius", min: 5, max: 60, unit: "yd" }],
};

const ofKind = (def: MechanicDef, key: string): number | undefined => (def as unknown as Record<string, unknown>)[key] as number | undefined;

/** A number of the rule: its own, else its kind's, else the engine's default. */
export function valueOf(rule: Pick<Mechanic, "values">, def: MechanicDef, key: string): number {
  const value = rule.values?.[key] ?? ofKind(def, key) ?? RULE_VALUES[def.rule]?.find((v) => v.key === key)?.default;
  if (value === undefined) throw new Error(`a rule of kind "${def.rule}" has no value "${key}"`);
  return value;
}

/** The kinds whose spell or spells (the boss module's names), and those whose adds, a rule may name itself. */
const SPELLS = new Set<MechanicDef["rule"]>(["interrupt", "taunt-at-stacks", "gather", "stand", "meet", "outward"]);
const UNITS = new Set<MechanicDef["rule"]>(["reach", "kite", "taunt-near"]);
export const namesSpells = (def: MechanicDef): boolean => SPELLS.has(def.rule);
export const namesUnits = (def: MechanicDef): boolean => UNITS.has(def.rule);
/** Whether the rule names its spells itself. */
export const hasOwnSpells = (rule: Mechanic): boolean => (rule.spells?.length ?? 0) > 0;
/** Whether a kind takes several spells, or one. */
export const manySpells = (def: MechanicDef): boolean => "spells" in def || "auras" in def;

/** The boss's spells a definition is about, by the module's names. */
export const spellsOf = (def: MechanicDef): readonly string[] => ("spells" in def ? def.spells : "auras" in def ? def.auras : "aura" in def ? [def.aura] : "stacks" in def ? [def.stacks] : []);
/** The creatures it is about. */
export const unitsOf = (def: MechanicDef): readonly string[] => ("units" in def ? def.units : "hunters" in def ? def.hunters : def.rule === "collect" ? [def.unit] : []);

/** The rule's kind with the rule's own spells, adds and numbers in it; undefined: the module has no such kind. */
export function defOf(module: Pick<BossModule, "mechanics">, rule: Mechanic): MechanicDef | undefined {
  const def = module.mechanics[rule.kind];
  if (!def || (!rule.spells?.length && !rule.units?.length && !rule.values)) return def;
  const own: Record<string, unknown> = { ...def };
  if (rule.spells?.length && namesSpells(def)) {
    if ("spells" in def) own["spells"] = rule.spells; else if ("auras" in def) own["auras"] = rule.spells;
    else {
      own["aura"] = rule.spells[0]!;
      // The timer belongs to the kind's own aura.
      if ("timer" in def && "aura" in def && def.aura !== rule.spells[0]) delete own["timer"];
    }
  }
  if (rule.units?.length && namesUnits(def)) own["units"] = rule.units;
  for (const { key } of RULE_VALUES[def.rule] ?? []) if (rule.values?.[key] !== undefined) own[key] = rule.values[key];
  return own as unknown as MechanicDef;
}

/** Whether the rule's further conditions hold for this bot; none: always. Its difficulty is its readers' own check. */
export const mechanicHolds = (world: World, rule: Mechanic, unit: Unit, boss: Unit | undefined): boolean => !rule.when?.length || (boss !== undefined && ruleHolds(world, rule, unit, boss));

/**
 * What the bots do in every fight without an order of the playbook, and in some fights for the boss module (its hook): each may be switched
 * off (Playbook.without). `for`: only at the bosses that have it. The moves "avoid aoe" and "set behind" have their own list (Playbook.allow).
 */
export const HABITS = {
  "loose-taunt": {},
  "taunt-back": {},
  "loose-first": {},
  "keep-taunt": { for: (m, book) => (book.mechanics ?? []).some((r) => { const def = defOf(m, r); return def?.rule === "taunt-at-stacks" && def.timer !== undefined; }) },
  "threat-drop": {},
  "raid-heroism": { for: (_, book) => !book.mechanics?.some((r) => r.kind === "heroism") },
  "come-back": {},
  "working-range": { for: (m) => m.staysInRange === true },
  "lead-clear": { for: (m) => m.leadsClear === true },
  "heal-first": { for: (m) => m.healFirst !== undefined },
  "cure-waits": { for: (m) => m.cureWaits !== undefined },
  "out-of-fronts": { for: (m) => m.frontsHitAll === true },
  apart: { for: (m) => m.apart !== undefined },
  "keep-off": { for: (m) => m.keepOff !== undefined },
} as const satisfies Record<string, { for?: (module: BossModule, book: Playbook) => boolean }>;
export type Habit = keyof typeof HABITS;

/** The habits of this boss's fight, in the list's order. */
export function habitsOf(module: BossModule, book: Playbook): Habit[] {
  return (Object.keys(HABITS) as Habit[]).filter((h) => { const def: { for?: (m: BossModule, b: Playbook) => boolean } = HABITS[h]; return def.for?.(module, book) ?? true; });
}
/** Whether the raid has this habit in this run. */
export const hasHabit = (world: World, habit: Habit): boolean => !world.playbook?.without?.includes(habit);

/** Throws on a ready-made rule or a kill order entry that cannot work as written, and on an unknown habit. */
export function checkBuiltins(book: Playbook): void {
  const module = bossOf(book.boss);
  for (const rule of book.mechanics ?? []) {
    const where = `the playbook "${book.boss}": mechanic ${rule.id}`, def = module.mechanics[rule.kind];
    if (!def) throw new Error(`${where}: boss module "${module.id}" has no mechanic rule "${rule.kind}"`);
    if (rule.spells && !namesSpells(def)) throw new Error(`${where}: a rule of kind "${def.rule}" names no spells of its own`);
    if (rule.units && !namesUnits(def)) throw new Error(`${where}: a rule of kind "${def.rule}" names no units of its own`);
    for (const name of rule.spells ?? []) if (module.spells[name] === undefined) throw new Error(`${where}: boss module "${module.id}" has no spell "${name}"`);
    for (const kind of rule.units ?? []) if (!module.units[kind]) throw new Error(`${where}: boss module "${module.id}" has no unit "${kind}"`);
    for (const [key, value] of Object.entries(rule.values ?? {})) {
      const v = RULE_VALUES[def.rule]?.find((each) => each.key === key);
      if (!v) throw new Error(`${where}: a rule of kind "${def.rule}" has no value "${key}"`);
      if (!(value >= v.min && value <= v.max)) throw new Error(`${where}: ${key} must be ${v.min}–${v.max}, not ${value}`);
    }
    checkConditions(book, module, rule, where);
  }
  for (const [i, t] of (book.targets ?? []).entries()) checkConditions(book, module, t, `the playbook "${book.boss}": kill order ${i + 1} (${t.unit})`);
  for (const habit of book.without ?? []) if (!(habit in HABITS)) throw new Error(`the playbook "${book.boss}": no habit "${habit}"`);
}
