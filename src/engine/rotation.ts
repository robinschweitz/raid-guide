// Rotations (stage S1c, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md "Rotations"): what a bot casts, as
// data (server/rotations/*.json, loaded by rotations.ts), and decide(), the pure choice over the caster's view
// (spells/view.ts) with a trace that says why. The conditions are a closed list; their names resolve against the spec's
// kit (character/specs.ts ROTATION_SPELLS and KITS), and an unknown one is an error at load. Castability (cooldown, GCD,
// mana, range, moving, target) is never written: it is the view's (spells/castable.ts canCast). "Or" is two entries.
// Times are in seconds, mana and health in percent.
// S3c1 (the Restoration Druid): an entry names its target (`target`: the healer's pick, the run's main tank, the caster, the member
// to cure; absent: the aim, an enemy, as every rotation before S3c1) and its healing profile (`profile`: raid or tank; absent: both).
// An entry's conditions read the view of its own target; decide() takes one view per target (casters.ts builds them lazily).

import { CLIENT_LOCALES } from "../locale/ClientLocale.ts";
import type { Words } from "./playbook.ts";
import { KITS, ROTATION_SPELLS } from "./character/specs.ts";
import { JUDGEMENT_DEBUFFS } from "./character/providers.ts";
import { EFFECT, isNextMeleeSpell, spellInfo } from "./spells/data.ts";
import { checkCastable } from "./spells/cast.ts";
import type { Intent } from "./spells/castable.ts";
import type { CasterView, HeldView, ViewRefusal } from "./spells/view.ts";
import type { HealProfile } from "./healTarget.ts";
// checkCastable's checkScript reads the registered scripts (hooks.ts requireScript); they register at import, as runner.ts
// imports them. Without it Living Bomb's spell_mage_living_bomb reads as not built.
import "./spells/scripts/index.ts";

/** A condition (all of an entry's must hold). A debuff condition reads this caster's own debuffs (`mine`, implied). */
export type Cond =
  | { buff: string; up: boolean } | { buff: string; remainsBelow: number } | { buff: string; stacksAtLeast: number } | { buff: string; after: string }
  | { debuff: string; mine?: true; up: boolean } | { debuff: string; mine?: true; remainsBelow: number }
  | { cooldownReady: string } | { manaBelow: number } | { manaAtLeast: number } | { targetHpBelow: number } | { healthBelow: number } | { healthAtLeast: number } | { runicPowerAtLeast: number } | { moving: boolean }
  | { hot: string; up: boolean } | { hot: string; remainsBelow: number } | { hot: string; stacksBelow: number }
  | { membersBelow: number; count: number; group?: true }
  | { lastCast: string; is: boolean }
  | { targetInMeleeRange: boolean }
  | { cooldownRunning: string; is: boolean }
  | { lifetimeAtLeast: number }
  | { anyDebuff: string; up: boolean } | { anyDebuff: string; remainsBelow: number } | { anyDebuff: string; stacksBelow: number }
  | { energyAtLeast: number } | { energyBelow: number } | { comboAtLeast: number } | { comboBelow: number } | { rageAtLeast: number }
  | { totem: string; up: boolean }
  | { castSince: string; is: boolean }
  | { targetIsBoss: boolean }
  | { enemiesNear: number };

/**
 * Whom an entry casts at (S3c1): the aim (bots.ts's target, an enemy; absent in the file), the healer's pick (healTarget.ts healTarget),
 * the run's main tank, the caster, the member to shield (S7c1: healTarget.ts shieldTarget, mod-playerbots' "power word: shield on not
 * full" chooser in the pool, without the tanks under the entry's `noTanks`), the member to cure (healTarget.ts cureTarget, with the entry's cureType; S7c1: a rotation may cure two
 * dispel types, each entry its own), the fight's boss (17 Dec 2026: a healer's Shadowfiend, whose TARGET_DEST_TARGET_ENEMY needs an enemy
 * and whose healer aims at none; casters.ts, the living unit of kind "boss"), whom a paladin heals so that his Beacon of Light passes it on to
 * its holder (24 Dec 2026: healTarget.ts beaconedTarget).
 */
export type EntryTarget = "aim" | "heal" | "beaconed" | "mainTank" | "self" | "cure" | "shield" | "boss";
export const ENTRY_TARGETS: readonly Exclude<EntryTarget, "aim">[] = ["heal", "beaconed", "mainTank", "self", "cure", "shield", "boss"];
export const HEAL_PROFILES: readonly HealProfile[] = ["raid", "tank"];

export interface Entry {
  id: string;
  cast: string;
  /** Whom it casts at; absent: the aim. */
  target?: Exclude<EntryTarget, "aim">;
  /** The healing profile it belongs to (healTarget.ts healProfileOf); absent: both. */
  profile?: HealProfile;
  /** S7c1, only with `target: "shield"`: leave every role tank out (ours, the guide's "tanks avoided" [Fable, 6 Dec 2026, (b)]). */
  noTanks?: true;
  when?: Cond[];
  off?: true;
  /**
   * 17 Dec 2026, the time before the pull (the guides' "Army of the Dead 10 seconds before pull"): seconds before the pull from which the
   * entry may be cast, during the run's countdown only (scenario.ts: start "pull", before the boss is engaged); such an entry is never
   * cast in the fight. Its target is never the aim: a cast at the enemy would pull him before the tank (see decide).
   */
  prePull?: number;
  notes?: Words;
}
/**
 * The guide a rotation follows (the owner's process: training follows established guides): its site, title, address and the date
 * we read it; its author and its own last update where it states them. A rotation that follows two guides lists both.
 */
export interface RotationSource { site: string; title: string; url: string; read: string; author?: string; updated?: string }
export interface Rotation { spec: string; source: RotationSource | RotationSource[]; notes?: Words; entries: Entry[] }

export type CondKind = "buffUp" | "buffRemainsBelow" | "buffStacksAtLeast" | "buffAfter" | "debuffUp" | "debuffRemainsBelow" | "cooldownReady" | "manaBelow" | "manaAtLeast" | "targetHpBelow" | "healthBelow" | "healthAtLeast" | "runicPowerAtLeast" | "moving"
  | "hotUp" | "hotRemainsBelow" | "hotStacksBelow" | "membersBelow" | "lastCast" | "targetInMeleeRange" | "cooldownRunning"
  | "energyAtLeast" | "energyBelow" | "comboAtLeast" | "comboBelow" | "rageAtLeast" | "lifetimeAtLeast"
  | "anyDebuffUp" | "anyDebuffRemainsBelow" | "anyDebuffStacksBelow" | "totemUp" | "castSince" | "targetIsBoss" | "enemiesNear";
/**
 * A condition resolved: its kind, its spell (0 for none), its argument (true for cooldownReady) and, for membersBelow, its count and (S7c1)
 * `group`: the count reads the entry target's subgroup (view.groupHp), not the pool.
 */
export interface Check { kind: CondKind; spell: number; arg: number | boolean; count?: number; group?: true; other?: number }
/**
 * `judgement` (S6c1): the entry casts the playbook's judgement (PLAYBOOK_JUDGEMENT); absent otherwise. `cures` (S7c1): a `cure` entry's
 * dispel types, its spell's SPELL_EFFECT_DISPEL MiscValues (Cleanse has three, 23 Dec 2026); absent on any other entry.
 */
export interface ResolvedEntry { id: string; spell: number; off: boolean; when: Check[]; target: EntryTarget; profile: HealProfile | null; judgement?: true; cures?: readonly number[]; noTanks?: true;
  /** Entry.prePull in ms; absent for an entry of the fight. */
  prePull?: number }

/**
 * The rotation name that stands for the playbook's judgement (S6c1, the spec's "the judgement entry resolves through the playbook's
 * judgement choice"): it loads as its ROTATION_SPELLS id (Judgement of Wisdom 53408, the playbook's default, providers.ts
 * defaultJudgement), and casters.ts enableCasters swaps it for the unit's choice (withJudgement).
 */
export const PLAYBOOK_JUDGEMENT = "judgement";

/** The rotation with its playbook-judgement entries casting `spell` (a copy; the input is unchanged). */
export function withJudgement(rotation: ResolvedRotation, spell: number): ResolvedRotation {
  const from = rotation.entries.find((e) => e.judgement)?.spell;
  if (from === undefined || from === spell) return rotation;
  const swap = (list: readonly number[]): number[] => [...new Set(list.map((s) => (s === from ? spell : s)))];
  // A condition on the judgement's debuff follows it.
  const debuffs = Object.values(JUDGEMENT_DEBUFFS), own = debuffs.find((j) => j.judgement === spell)?.debuff ?? 0;
  const entries = rotation.entries.map((e) => (e.judgement ? { ...e, spell, when: e.when.map((c) => (debuffs.some((j) => j.debuff === c.spell) ? { ...c, spell: own } : c)) } : e));
  if (entries.some((e) => !e.judgement && e.spell === from)) throw new Error(`rotation "${rotation.spec}": spell ${from} is cast by the playbook's judgement and by another entry; the swap is not built`);
  const spellsByTarget = Object.fromEntries(Object.entries(rotation.spellsByTarget).map(([k, v]) => [k, swap(v)])) as Record<EntryTarget, number[]>;
  return { ...rotation, entries, spells: swap(rotation.spells), spellsByTarget };
}
/**
 * A rotation as decide() reads it: plain data (it rides in unit.ai), with its cast spells in entry order; each entry target's cast
 * spells in entry order (casters.ts asks each target's view only its own); whether an entry names a profile; and the `cure` entries'
 * dispel types, distinct, in entry order (S7c1: the priest's Dispel Magic and Abolish Disease; none without a cure entry).
 */
export interface ResolvedRotation {
  spec: string;
  entries: ResolvedEntry[];
  spells: number[];
  spellsByTarget: Record<EntryTarget, number[]>;
  profiled: boolean;
  cureTypes: number[];
  /** Whether an entry is cast before the pull (Entry.prePull); absent without one. */
  prePull?: true;
}

/** The spell tables a rotation resolves against (tests pass their own). */
export interface RotationTables { kits: Readonly<Record<string, readonly number[]>>; names: Readonly<Record<string, Readonly<Record<string, number>>>> }

interface Shape {
  name?: "buff" | "debuff" | "hot" | "cooldownReady" | "lastCast" | "cooldownRunning" | "anyDebuff" | "totem" | "castSince";
  arg?: string;
  type: "boolean" | "seconds" | "stacks" | "percent" | "points" | "combo" | "spell" | "none";
  /** A `count` beside the argument: a whole number, 1 or more. */
  count?: true;
}
/** Each condition's keys (`name`: the key naming a spell; `arg`: its argument's) and its argument's type. */
const SHAPES: readonly (readonly [CondKind, Shape])[] = [
  ["buffUp", { name: "buff", arg: "up", type: "boolean" }],
  ["buffRemainsBelow", { name: "buff", arg: "remainsBelow", type: "seconds" }],
  ["buffStacksAtLeast", { name: "buff", arg: "stacksAtLeast", type: "stacks" }],
  // 13 Dec 2026, the Balance Druid's Eclipse (Wowhead: Starfire after a Lunar Eclipse until the Solar one): the buff came after the other.
  ["buffAfter", { name: "buff", arg: "after", type: "spell" }],
  ["debuffUp", { name: "debuff", arg: "up", type: "boolean" }],
  ["debuffRemainsBelow", { name: "debuff", arg: "remainsBelow", type: "seconds" }],
  ["cooldownReady", { name: "cooldownReady", type: "none" }],
  ["manaBelow", { arg: "manaBelow", type: "percent" }],
  ["manaAtLeast", { arg: "manaAtLeast", type: "percent" }],
  ["targetHpBelow", { arg: "targetHpBelow", type: "percent" }],
  ["healthBelow", { arg: "healthBelow", type: "percent" }],
  // 17 Dec 2026, the warlock's Life Tap: mod-playerbots' "health > LowHealth" (see evaluate).
  ["healthAtLeast", { arg: "healthAtLeast", type: "percent" }],
  ["runicPowerAtLeast", { arg: "runicPowerAtLeast", type: "percent" }],
  ["moving", { arg: "moving", type: "boolean" }],
  ["hotUp", { name: "hot", arg: "up", type: "boolean" }],
  ["hotRemainsBelow", { name: "hot", arg: "remainsBelow", type: "seconds" }],
  ["hotStacksBelow", { name: "hot", arg: "stacksBelow", type: "stacks" }],
  ["membersBelow", { arg: "membersBelow", type: "percent", count: true }],
  ["lastCast", { name: "lastCast", arg: "is", type: "boolean" }],
  ["targetInMeleeRange", { arg: "targetInMeleeRange", type: "boolean" }],
  ["cooldownRunning", { name: "cooldownRunning", arg: "is", type: "boolean" }],
  ["energyAtLeast", { arg: "energyAtLeast", type: "points" }],
  ["energyBelow", { arg: "energyBelow", type: "points" }],
  ["comboAtLeast", { arg: "comboAtLeast", type: "combo" }],
  // 17 Dec 2026, the Combat Rogue's builder (Wowhead: Sinister Strike builds the points; at five it waits for the finisher).
  ["comboBelow", { arg: "comboBelow", type: "combo" }],
  ["rageAtLeast", { arg: "rageAtLeast", type: "points" }],
  // 13 Dec 2026: mod-playerbots' DebuffTrigger lifetime test (lifetime.ts): the target's health over the estimated group dps, in seconds.
  ["lifetimeAtLeast", { arg: "lifetimeAtLeast", type: "seconds" }],
  // 17 Dec 2026, the Fury Warrior's Sunder Armor: anyone's aura on the target (CastSunderArmorAction::isUseful reads GetAura with
  // checkIsOwner false, PB Ai/Class/Warrior/WarriorActions.cpp l.71–72), its stacks and time left.
  ["anyDebuffUp", { name: "anyDebuff", arg: "up", type: "boolean" }],
  ["anyDebuffRemainsBelow", { name: "anyDebuff", arg: "remainsBelow", type: "seconds" }],
  ["anyDebuffStacksBelow", { name: "anyDebuff", arg: "stacksBelow", type: "stacks" }],
  // 17 Dec 2026, the shamans' totems: the kit totem's slot held as mod-playerbots' No<Element>TotemTrigger reads it (summonData.ts
  // totemSlotHeld): the guides' "maintain" each totem.
  ["totemUp", { name: "totem", arg: "up", type: "boolean" }],
  // 17 Dec 2026, the Marksmanship Hunter's Misdirection (Warcraft Tavern's Marksmanship guide: at the start and after Readiness): whether I
  // cast the entry's own spell since my last cast of the named one (since the run's start when I never cast it). The named spell is a kit
  // spell; the entry's spell is the other (Check.other).
  ["castSince", { name: "castSince", arg: "is", type: "boolean" }],
  // 17 Dec 2026, the Marksmanship Hunter's Hunter's Mark on the boss only: whether the target is the fight's boss (view.targetBoss).
  ["targetIsBoss", { arg: "targetIsBoss", type: "boolean" }],
  // 23 Dec 2026, the area spells: mod-playerbots' AoeTrigger (PB Ai/Base/Trigger/GenericTriggers.cpp l.194–201, its light, medium and high
  // aoe 2, 3 and 4 within 8 yd, GenericTriggers.h l.295–307): at least n enemies within 8 yd of my target (view.enemiesNear).
  ["enemiesNear", { arg: "enemiesNear", type: "points" }],
];
const ROTATION_KEYS = ["spec", "source", "notes", "entries"], ENTRY_KEYS = ["id", "cast", "target", "profile", "noTanks", "when", "off", "prePull", "notes"];

/** What is wrong with a rotation, as data for the pages (tactics/rotationWords.ts): a code and where (0-based). */
export type RotationProblemCode = "shape" | "spec" | "source" | "words" | "spell" | "kit" | "id" | "boolean" | "seconds" | "stacks" | "count" | "percent" | "points" | "combo" | "entries" | "castable" | "target" | "profile" | "prePull";
export interface RotationProblem { code: RotationProblemCode; entry?: number; cond?: number }
/** loadRotation's error: its message names the rotation and the entry (the tools'); `problem` says the same as data. */
export class RotationError extends Error {
  readonly problem: RotationProblem;
  constructor(problem: RotationProblem, message: string) {
    super(message);
    this.name = "RotationError";
    this.problem = problem;
  }
}

/**
 * A rotation from its file, checked and resolved: every name against the spec's table, every cast and cooldownReady a
 * kit spell, every condition one of the list with its argument's type, the ids unique, the notes in both locales, the
 * source present, and cast.ts checkCastable on each cast spell (the part of runner.ts checkKit that needs no unit;
 * enableCaster checks the whole kit, which holds every cast). Anything else is an error naming the rotation and the entry.
 */
export function loadRotation(raw: unknown, tables: RotationTables = { kits: KITS, names: ROTATION_SPELLS }): ResolvedRotation {
  const r = (raw ?? {}) as Record<string, unknown>;
  type At = { entry?: number; cond?: number };
  const err = (code: RotationProblemCode, what: string, at: At = {}): RotationError =>
    new RotationError({ code, ...at }, `rotation "${typeof r.spec === "string" ? r.spec : "?"}": ${what}`);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw err("shape", "a rotation is an object");
  for (const key of Object.keys(r)) if (!ROTATION_KEYS.includes(key)) throw err("shape", `unknown field "${key}"`);
  const spec = r.spec;
  if (typeof spec !== "string" || !tables.kits[spec]) throw err("spec", `spec ${JSON.stringify(spec)} has no kit (src/engine/character/specs.ts KITS)`);
  const kit = tables.kits[spec]!;
  const names = tables.names[spec];
  if (!names) throw err("spec", `no spell names for ${spec} (src/engine/character/specs.ts ROTATION_SPELLS)`);
  // One source, or a list of them (a rotation that follows two guides); each with its site, title, url and reading date.
  const sources = (Array.isArray(r.source) ? r.source : [r.source]) as unknown[];
  const isSource = (s: unknown): boolean => !!s && typeof s === "object" && !Array.isArray(s)
    && ["site", "title", "url", "read"].every((k) => typeof (s as Record<string, unknown>)[k] === "string" && ((s as Record<string, string>)[k]!).length > 0)
    && ["author", "updated"].every((k) => (s as Record<string, unknown>)[k] === undefined || typeof (s as Record<string, unknown>)[k] === "string");
  if (!sources.length || !sources.every(isSource))
    throw err("source", "its source (site, title, url, read: the guide it follows) is missing");
  const words = (w: unknown, path: string, at: At = {}): void => {
    if (w === undefined) return;
    if (typeof w !== "object" || w === null || CLIENT_LOCALES.some((l) => typeof (w as Record<string, unknown>)[l] !== "string")) throw err("words", `${path} needs both enGB and deDE`, at);
  };
  words(r.notes, "its notes");
  const spellOf = (name: unknown, path: string, at: At): number => {
    if (typeof name !== "string") throw err("spell", `${path}: a spell name is a string`, at);
    const id = names[name];
    if (id === undefined) throw err("spell", `${path}: unknown spell name "${name}" (src/engine/character/specs.ts ROTATION_SPELLS["${spec}"])`, at);
    return id;
  };
  const kitSpell = (name: unknown, path: string, at: At): number => {
    const id = spellOf(name, path, at);
    if (!kit.includes(id)) throw err("kit", `${path}: ${String(name)} (${id}) is not a spell of the kit (src/engine/character/specs.ts KITS["${spec}"])`, at);
    return id;
  };
  // `cast`: the entry's own spell (castSince reads it).
  const check = (rawCond: unknown, path: string, at: At, cast: number): Check => {
    if (typeof rawCond !== "object" || rawCond === null || Array.isArray(rawCond)) throw err("shape", `${path}: a condition is an object`, at);
    const c = rawCond as Record<string, unknown>;
    const keys = Object.keys(c).filter((k) => k !== "mine" && k !== "group").sort().join(",");
    const found = SHAPES.find(([, shape]) => [shape.name, shape.arg, shape.count ? "count" : undefined].filter((k) => k !== undefined).sort().join(",") === keys);
    if (!found) throw err("shape", `${path}: ${JSON.stringify(rawCond)} is not one of the conditions (buff up / remainsBelow / stacksAtLeast / after, debuff up / remainsBelow, hot up / remainsBelow / stacksBelow, cooldownReady, manaBelow, manaAtLeast, targetHpBelow, healthBelow, healthAtLeast, runicPowerAtLeast, moving, membersBelow with count, lastCast with is, targetInMeleeRange, cooldownRunning with is, energyAtLeast, energyBelow, comboAtLeast, comboBelow, rageAtLeast, lifetimeAtLeast, anyDebuff up / remainsBelow / stacksBelow, totem up, castSince with is, targetIsBoss, enemiesNear)`, at);
    const [kind, shape] = found;
    if ("mine" in c && (shape.name !== "debuff" || c.mine !== true)) throw err("shape", `${path}: "mine" can only be true, on a debuff (a debuff condition reads this caster's own debuffs)`, at);
    // S7c1 [Fable, 6 Dec 2026, Q12]: "group" counts the entry target's subgroup (Prayer of Healing's party), only on membersBelow.
    if ("group" in c && (kind !== "membersBelow" || c.group !== true)) throw err("shape", `${path}: "group" can only be true, on membersBelow (the target's group instead of my pool)`, at);
    const spell = shape.name === "cooldownReady" || shape.name === "lastCast" || shape.name === "totem" || shape.name === "castSince" ? kitSpell(c[shape.name], path, at) : shape.name ? spellOf(c[shape.name], path, at) : 0;
    const value = shape.arg === undefined ? true : c[shape.arg];
    switch (shape.type) {
      case "boolean": if (typeof value !== "boolean") throw err("boolean", `${path}: "${shape.arg}" needs a boolean`, at); break;
      case "seconds": if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw err("seconds", `${path}: "${shape.arg}" needs seconds, 0 or more`, at); break;
      case "stacks": if (typeof value !== "number" || !Number.isInteger(value) || value < 1) throw err("stacks", `${path}: "${shape.arg}" needs a whole number of stacks, 1 or more`, at); break;
      case "percent": if (typeof value !== "number" || !(value > 0 && value <= 100)) throw err("percent", `${path}: "${shape.arg}" needs a percentage between 0 and 100`, at); break;
      case "points": if (typeof value !== "number" || !Number.isInteger(value) || value < 1) throw err("points", `${path}: "${shape.arg}" needs a whole number, 1 or more`, at); break;
      case "combo": if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 5) throw err("combo", `${path}: "${shape.arg}" needs a whole number of combo points, 1 to 5`, at); break;
      case "spell": if (typeof value !== "string") throw err("spell", `${path}: "${shape.arg}" needs a spell name`, at); break;
      case "none": break;
    }
    if (shape.type === "spell") return { kind, spell, arg: true, other: spellOf(value, path, at) };
    // castSince naming the entry's own spell (17 Dec 2026, the Survival Hunter's Misdirection at the pull only [Fable]): whether I cast it in
    // this attempt at all (view.castOrder holds it), so `is: false` lets the entry fire once.
    if (kind === "castSince") return { kind, spell, arg: value as boolean, other: cast };
    if (shape.count) {
      if (typeof c.count !== "number" || !Number.isInteger(c.count) || c.count < 1) throw err("count", `${path}: "count" needs a whole number of members, 1 or more`, at);
      return { kind, spell, arg: value as number, count: c.count, ...(c.group === true ? { group: true as const } : {}) };
    }
    return { kind, spell, arg: value as number | boolean };
  };
  if (!Array.isArray(r.entries) || r.entries.length === 0) throw err("entries", "no entries");
  const ids = new Set<string>();
  const entries = (r.entries as unknown[]).map((rawEntry, n): ResolvedEntry => {
    const at = { entry: n };
    if (typeof rawEntry !== "object" || rawEntry === null || Array.isArray(rawEntry)) throw err("shape", `entry ${n}: an entry is an object`, at);
    const e = rawEntry as Record<string, unknown>;
    for (const key of Object.keys(e)) if (!ENTRY_KEYS.includes(key)) throw err("shape", `entry ${n}: unknown field "${key}"`, at);
    if (typeof e.id !== "string" || !/^[a-z0-9-]+$/.test(e.id)) throw err("id", `entry ${n}: entry id ${JSON.stringify(e.id)} must be lower-case letters, digits and dashes`, at);
    if (ids.has(e.id)) throw err("id", `entry "${e.id}" twice`, at);
    ids.add(e.id);
    const where = `entry "${e.id}"`;
    if (e.off !== undefined && e.off !== true) throw err("shape", `${where}: "off" is true or absent`, at);
    if (e.when !== undefined && !Array.isArray(e.when)) throw err("shape", `${where}: "when" is a list of conditions`, at);
    words(e.notes, `${where}'s notes`, at);
    const cast = kitSpell(e.cast, `${where} cast`, at);
    const when = ((e.when ?? []) as unknown[]).map((c, i) => check(c, `${where} condition ${i}`, { entry: n, cond: i }, cast));
    if (e.target !== undefined && !ENTRY_TARGETS.includes(e.target as never)) throw err("target", `${where}: "target" is heal, mainTank, self, cure, shield or boss (absent: the aim)`, at);
    if (e.noTanks !== undefined && e.noTanks !== true) throw err("shape", `${where}: "noTanks" is true or absent`, at);
    if (e.noTanks === true && e.target !== "shield") throw err("target", `${where}: noTanks is only for the member to shield`, at);
    if (e.profile !== undefined && !HEAL_PROFILES.includes(e.profile as never)) throw err("profile", `${where}: "profile" is raid or tank (absent: both)`, at);
    if (e.prePull !== undefined && (typeof e.prePull !== "number" || !Number.isFinite(e.prePull) || e.prePull <= 0)) throw err("prePull", `${where}: "prePull" needs the seconds before the pull, above 0`, at);
    // A cast at the aim before the pull would hit the boss before the tank's pull (a pre-cast Fireball): not built.
    if (e.prePull !== undefined && e.target === undefined) throw err("prePull", `${where}: an entry before the pull casts at a friend (target self, mainTank, heal or shield), never at the enemy`, at);
    return {
      id: e.id, spell: cast, off: e.off === true, when,
      target: (e.target as EntryTarget | undefined) ?? "aim", profile: (e.profile as HealProfile | undefined) ?? null,
      ...(e.noTanks === true ? { noTanks: true as const } : {}),
      ...(e.cast === PLAYBOOK_JUDGEMENT ? { judgement: true as const } : {}),
      ...(e.prePull !== undefined ? { prePull: Math.round((e.prePull as number) * 1000) } : {}),
    };
  });
  // Each `cure` entry's dispel types: its spell's SPELL_EFFECT_DISPELs' MiscValues (Remove Curse 2782: DISPEL_CURSE 2; Dispel Magic 988:
  // DISPEL_MAGIC 1; Abolish Disease 552: DISPEL_DISEASE 3; Cleanse 4987: DISPEL_POISON 4, DISPEL_DISEASE 3, DISPEL_MAGIC 1; the same MiscValue
  // dispel.ts effectDispel reads). S7c1: the types may differ; casters.ts builds one view per set of types.
  entries.forEach((e, n) => {
    if (e.target !== "cure") return;
    const dispels = spellInfo(e.spell).effects.filter((x) => x.effect === EFFECT.DISPEL);
    if (!dispels.length) throw err("target", `entry "${e.id}": a cure entry's spell needs a dispel effect`, { entry: n });
    e.cures = dispels.map((x) => x.misc);
  });
  const cureTypes = [...new Set(entries.flatMap((e) => e.cures ?? []))];
  const spells = [...new Set(entries.map((e) => e.spell))];
  for (const id of spells) {
    try { checkCastable(spellInfo(id), false); } catch (error) {
      const name = Object.keys(names).find((k) => names[k] === id) ?? String(id);
      throw err("castable", `${name} (${id}): ${(error as Error).message}`, { entry: entries.findIndex((e) => e.spell === id) });
    }
  }
  const spellsByTarget: Record<EntryTarget, number[]> = { aim: [], heal: [], beaconed: [], mainTank: [], self: [], cure: [], shield: [], boss: [] };
  for (const e of entries) if (!spellsByTarget[e.target].includes(e.spell)) spellsByTarget[e.target].push(e.spell);
  return { spec, entries, spells, spellsByTarget, profiled: entries.some((e) => e.profile !== null), cureTypes, ...(entries.some((e) => e.prePull !== undefined) ? { prePull: true as const } : {}) };
}

/**
 * One entry above the chosen one and its first reason: off, a failing condition (its index and value), its next-swing spell
 * already queued (`queued`), an area spell the threat hold refuses (`held`, view.threatHeld), or not castable.
 */
export type TraceItem =
  | { entry: string; off: true }
  | { entry: string; cond: number; value: number | boolean | null }
  | { entry: string; queued: true }
  | { entry: string; held: "threat" }
  | { entry: string; refused: ViewRefusal };
/** decide()'s answer: the chosen entry and its cast (or none), and the trace of the entries above it. */
export interface Decision { entry: string | null; intent: Intent | null; above: TraceItem[] }
/**
 * Why a caster bot does not decide (casters.ts): before the fight; busy with something else (bots.ts: a crowd control, a
 * flight, a trap); charmed; incapacitated; no living target; its threat too close to the tank's. `pull` (combo trainer T1,
 * advice.ts humanAim [Fable, 7 Dec 2026]): the human who does not pull waits for the pull; no bot holds with it.
 */
export type Hold = "fight" | "busy" | "charmed" | "incapacitated" | "target" | "threat" | "pull";

/**
 * The view of an entry's target (casters.ts builds each one lazily). S7c1: decide() passes the entry too, so that a target that depends on
 * the entry (a cure entry's dispel type, the shield's option) gets its own view; a one-argument ViewOf (the tests') still works.
 */
export type ViewOf = (target: EntryTarget, entry?: ResolvedEntry) => CasterView;

/**
 * The rotation's choice (pure: no world, no random numbers): the first entry of the bot's profile (an entry of the other profile
 * is not in this bot's list: passed over without a trace), not off, whose conditions all hold over the view of its own target
 * and whose spell that view says may be cast now. The conditions come before the castability, so the trace answers "was it
 * wanted" before "could it be cast". A self spell's intent names the view's target (or the caster); castable.ts ignores it
 * (InitExplicitTargets S l.773–783). `view`: one view for every entry, or a view per entry target. `profile`: the bot's healing
 * profile (healTarget.ts healProfileOf); a rotation with profiles needs one.
 * `prePullLeft` (17 Dec 2026): the ms left before the pull, given only before it (casters.ts rotationDecision): then only the entries before
 * the pull whose time has come (Entry.prePull at least the time left) are asked; without it those entries are passed over, as an entry of
 * the other profile, without a trace.
 */
export function decide(view: CasterView | ViewOf, rotation: ResolvedRotation, profile?: HealProfile, prePullLeft?: number): Decision {
  if (rotation.profiled && profile === undefined) throw new Error(`decide: the rotation "${rotation.spec}" has healing profiles and no profile was given`);
  const viewOf: ViewOf = typeof view === "function" ? view : () => view;
  const above: TraceItem[] = [];
  // Whether an entry above asked for the next-swing spell that waits (v.nextMelee).
  let nextSwingQueued = false;
  for (const entry of rotation.entries) {
    if (entry.profile !== null && entry.profile !== profile) continue;
    if (prePullLeft === undefined ? entry.prePull !== undefined : entry.prePull === undefined || entry.prePull < prePullLeft) continue;
    if (entry.off) { above.push({ entry: entry.id, off: true }); continue; }
    const v = viewOf(entry.target, entry);
    const failed = firstFailing(v, entry.when);
    if (failed) { above.push({ entry: entry.id, cond: failed.index, value: failed.value }); continue; }
    // A next-swing spell (Rune Strike) already waiting in CURRENT_MELEE_SPELL is passed over, as mod-playerbots does ("spell
    // cast useful": the same next-swing spell queued while melee attacking, PB Ai/Base/Value/SpellCastUsefulValue.cpp l.21–28).
    // AzerothCore itself lets a second one replace the first (Unit::SetCurrentCastedSpell); chosen again at the same ms, the
    // decider would replace it until runner.ts's decision guard throws. A lower entry's next-swing spell does not replace it either
    // (22 Dec 2026: Cleave above Heroic Strike took turns at one ms without end; mod-playerbots takes one action an update).
    // Nor is it chosen again while the caster attacks nothing (24 Dec 2026): mod-playerbots would, once an update; here a Cleave without a GCD
    // came again at the same ms without end. The same spell in the slot changes nothing.
    if (v.nextMelee && (v.nextMelee.spell === entry.spell || (nextSwingQueued && isNextMeleeSpell(spellInfo(entry.spell))))) {
      above.push({ entry: entry.id, queued: true });
      nextSwingQueued = true;
      continue;
    }
    // An auto-repeat spell already held at the entry's target is passed over (13 Dec 2026, the bot hunter): mod-playerbots' Auto Shot is
    // useful only while CURRENT_AUTOREPEAT_SPELL is not aimed at the current target (CastAutoShotAction::isUseful, PB
    // Ai/Class/Hunter/HunterActions.cpp l.62–75). Cast again, Spell::prepare would restart it (startAutoRepeat).
    if (v.autoRepeat && v.autoRepeat.spell === entry.spell && v.autoRepeat.target === v.target) { above.push({ entry: entry.id, queued: true }); continue; }
    // The threat hold's area share weighs an AoE action 0 before its castability is asked (PB Ai/Base/Strategy/ThreatStrategy.cpp
    // l.25–30, a multiplier on the action's relevance; isPossible comes when it is executed).
    if (v.threatHeld?.includes(entry.spell)) { above.push({ entry: entry.id, held: "threat" }); continue; }
    let refused = v.castable[entry.spell];
    // A lazy view (view.ts casterView `lazy`) answers on the first read, and keeps the answer.
    if (refused === undefined && v.ask) { refused = v.ask(entry.spell); if (refused !== undefined) v.castable[entry.spell] = refused; }
    if (refused === undefined) throw new Error(`decide: the view has no castability for spell ${entry.spell} (entry "${entry.id}"); view.ts casterView takes the rotation's spells`);
    if (refused !== null) { above.push({ entry: entry.id, refused }); continue; }
    return { entry: entry.id, intent: { spell: entry.spell, target: v.target ?? v.unit }, above };
  }
  return { entry: null, intent: null, above };
}

function firstFailing(view: CasterView, checks: readonly Check[]): { index: number; value: number | boolean | null } | null {
  for (let index = 0; index < checks.length; index++) {
    const { holds, value } = evaluate(view, checks[index]!);
    if (!holds) return { index, value };
  }
  return null;
}

/** A spell in held lists: whether it is there, its longest remaining ms (0 when absent, null for no end), its most stacks. */
function heldOf(lists: readonly (readonly HeldView[])[], spell: number): { up: boolean; remains: number | null; stacks: number } {
  let up = false, remains: number | null = 0, stacks = 0;
  for (const list of lists) for (const h of list) {
    if (h.spell !== spell) continue;
    up = true;
    stacks = Math.max(stacks, h.stacks);
    remains = remains === null || h.remains === null ? null : Math.max(remains, h.remains);
  }
  return { up, remains, stacks };
}
const seconds = (ms: number | null): number | null => (ms === null ? null : ms / 1000);

/**
 * One condition over the view: whether it holds, and the value it saw. remainsBelow: seconds left, 0 when absent (absent
 * counts as ending, so "missing or ending" is one condition), null for no end (which never holds); stacksAtLeast: the
 * stacks, 0 when absent; cooldownReady: seconds left; manaBelow, healthBelow (the caster's own) and targetHpBelow: percent
 * (targetHpBelow null without a target); runicPowerAtLeast: the caster's runic power in percent of its maximum (Death Coil's
 * "at full runic power", S2c1 Task 12), 0 for a caster without it; up and
 * moving: the boolean seen. A debuff condition counts `pending` as held. The HoT conditions (S3c1) read the caster's own aura on
 * the entry's target as the debuff ones do, `pending` counted (a Regrowth being cast); stacksBelow: the stacks, 0 when absent.
 * membersBelow: how many of the pool's members (view.poolHp, none when absent) are at or below the percent; with `group` (S7c1) of the entry
 * target's subgroup (view.groupHp, which casters.ts builds: absent is an error).
 * lastCast (S6c1): whether the caster's last GCD cast was the spell (none once lapsed), the boolean seen. targetInMeleeRange (S6c1):
 * whether the target is within melee range (view.targetInMelee), null without a target (which never holds). cooldownRunning (S7c1): whether
 * the caster holds a running cooldown on the spell (view.cooldowns), the boolean seen. manaAtLeast (S7c1b): the caster's mana in percent, as
 * manaBelow, holding at or above n.
 */
export function evaluate(view: CasterView, c: Check): { holds: boolean; value: number | boolean | null } {
  const n = c.arg as number;
  switch (c.kind) {
    case "buffUp": { const h = heldOf([view.buffs], c.spell); return { holds: h.up === c.arg, value: h.up }; }
    case "buffRemainsBelow": { const h = heldOf([view.buffs], c.spell); return { holds: h.remains !== null && h.remains < n * 1000, value: seconds(h.remains) }; }
    case "buffStacksAtLeast": { const h = heldOf([view.buffs], c.spell); return { holds: h.stacks >= n, value: h.stacks }; }
    // The buff's last application came after the other's (view.gained, auras.ts applyAura); the other never applied counts as before.
    case "buffAfter": {
      const a = view.gained?.[c.spell], b = c.other === undefined ? undefined : view.gained?.[c.other];
      const after = a !== undefined && (b === undefined || a > b);
      return { holds: after, value: after };
    }
    // A debuff on its way counts as applied (the spec: Living Bomb and Scorch are not cast twice).
    case "debuffUp": { const h = heldOf([view.debuffs, view.pending], c.spell); return { holds: h.up === c.arg, value: h.up }; }
    case "debuffRemainsBelow": { const h = heldOf([view.debuffs, view.pending], c.spell); return { holds: h.remains !== null && h.remains < n * 1000, value: seconds(h.remains) }; }
    case "cooldownReady": { const left = view.cooldowns[c.spell] ?? 0; return { holds: left <= 0, value: left / 1000 }; }
    case "manaBelow": { const pct = view.maxMana > 0 ? (view.mana / view.maxMana) * 100 : 0; return { holds: pct < n, value: pct }; }
    // S7c1b [Fable, 7 Dec 2026], mod-playerbots' save-mana gate: HealerAutoSaveManaMultiplier lets every heal through while
    // `uint8 mana = GetPowerPct(POWER_MANA)` is above Playerbots.SaveManaThreshold (PB Ai/Base/Strategy/ConserveManaStrategy.cpp l.92–96;
    // 60, conf/playerbots.conf.dist l.504). The uint8 truncates, so "above 60" is a percent of at least 61: manaAtLeast 61 says exactly that.
    case "manaAtLeast": { const pct = view.maxMana > 0 ? (view.mana / view.maxMana) * 100 : 0; return { holds: pct >= n, value: pct }; }
    case "targetHpBelow": return { holds: view.targetHp !== null && view.targetHp < n, value: view.targetHp };
    // DebuffTrigger::IsActive (PB Ai/Base/Trigger/GenericTriggers.cpp l.223–231): target health / "estimated group dps" ≥ needLifeTime
    // (lifetime.ts); null without a target, which never holds.
    case "lifetimeAtLeast": {
      if (!view.lifetime) throw new Error("decide: lifetimeAtLeast needs view.lifetime (casterView builds it)");
      const s = view.lifetime();
      return { holds: s !== null && s >= n, value: s };
    }
    case "healthBelow": return { holds: view.hp < n, value: view.hp };
    // 17 Dec 2026, the warlock's Life Tap: CastLifeTapAction::isUseful and LifeTapTrigger::IsActive want
    // `AI_VALUE2(uint8, "health", "self target") > sPlayerbotAIConfig.LowHealth` (PB Ai/Class/Warlock/WarlockActions.cpp l.28,
    // WarlockTriggers.cpp l.94–105; Playerbots.LowHealth 45, conf/playerbots.conf.dist l.446). The uint8 truncates, so "above 45" is a
    // percent of at least 46: healthAtLeast 46 says exactly that (as manaAtLeast 61 above).
    case "healthAtLeast": return { holds: view.hp >= n, value: view.hp };
    // Anyone's aura on the target (17 Dec 2026): the target's auras with this caster's own on their way; remainsBelow and stacksBelow as
    // the debuff and HoT ones (absent: ending, 0 stacks).
    case "anyDebuffUp": case "anyDebuffRemainsBelow": case "anyDebuffStacksBelow": {
      if (!view.targetAuras) throw new Error("decide: the anyDebuff conditions need view.targetAuras (casterView builds it)");
      const h = heldOf([view.targetAuras(), view.pending], c.spell);
      if (c.kind === "anyDebuffUp") return { holds: h.up === c.arg, value: h.up };
      if (c.kind === "anyDebuffRemainsBelow") return { holds: h.remains !== null && h.remains < n * 1000, value: seconds(h.remains) };
      return { holds: h.stacks < n, value: h.stacks };
    }
    case "runicPowerAtLeast": { const pct = view.maxRunicPower > 0 ? (view.runicPower / view.maxRunicPower) * 100 : 0; return { holds: pct >= n, value: pct }; }
    case "moving": return { holds: view.moving === c.arg, value: view.moving };
    // The caster's own HoT on the entry's target (S3c1): CastAuraSpellAction::isUseful is false while the bot's own aura is on the
    // target (PB Ai/Base/Actions/GenericSpellActions.cpp l.276–283); Lifebloom's own isUseful reads its stacks and duration
    // (PB Ai/Class/Druid/Action/DruidActions.cpp l.45–53).
    case "hotUp": { const h = heldOf([view.debuffs, view.pending], c.spell); return { holds: h.up === c.arg, value: h.up }; }
    case "hotRemainsBelow": { const h = heldOf([view.debuffs, view.pending], c.spell); return { holds: h.remains !== null && h.remains < n * 1000, value: seconds(h.remains) }; }
    case "hotStacksBelow": { const h = heldOf([view.debuffs, view.pending], c.spell); return { holds: h.stacks < n, value: h.stacks }; }
    // At least `count` pool members at or below n % (PB AoeHealValue, Ai/Base/Value/AoeHealValues.cpp l.38–40; AoeHealTrigger,
    // Ai/Base/Trigger/HealthTriggers.cpp l.23).
    case "membersBelow": {
      const list = c.group ? view.groupHp : (view.poolHp ?? []);
      if (list === undefined) throw new Error("decide: a group membersBelow needs view.groupHp (casters.ts builds it for the entry's target)");
      const hurt = list.filter((h) => h <= n).length;
      return { holds: hurt >= c.count!, value: hurt };
    }
    // S6c1, the guide's 969 (never two 6 s spells in a row): whether the caster's last GCD cast was this spell (view.lastGcd, none once an
    // empty GCD followed it, Fable's answer 1).
    case "lastCast": { const was = view.lastGcd?.spell === c.spell; return { holds: was === c.arg, value: was }; }
    // S6c1, mod-playerbots' melee gate [Fable, 6 Dec 2026]: a MELEE_ACTION (PB Ai/Base/AiObject.h l.252–257) is a CastMeleeSpellAction,
    // useful only with bot->IsWithinMeleeRange(target) (PB Ai/Base/Actions/GenericSpellActions.cpp l.251–258). Without a target: neither.
    case "targetInMeleeRange": return { holds: view.targetInMelee !== null && view.targetInMelee === c.arg, value: view.targetInMelee };
    // S7c1, a cooldown held as the server holds it (state.ts cooldowns): a kit spell's, or a talent's own (Rapture's 12 s on its rank,
    // SA l.1779–1790, specificMods.ts rapture) [Fable, 6 Dec 2026, Q2]. Its name is any rotation name (spellOf), not only a kit spell.
    case "cooldownRunning": { const running = (view.cooldowns[c.spell] ?? 0) > 0; return { holds: running === c.arg, value: running }; }
    // The bot rotations of 13 Dec 2026 (the guides' "at 5 combo points", "Tiger's Fury below 30 energy", "Heroic Strike above 60 rage"):
    // the caster's energy (UNIT_FIELD_POWER4) and rage in the game's points (the view holds rage × 10, UNIT_FIELD_POWER2), and its combo
    // points on its target (SMSG_UPDATE_COMBO_POINTS). A caster without the power sees null, and the condition never holds.
    case "energyAtLeast": return view.energy === undefined ? { holds: false, value: null } : { holds: view.energy >= n, value: view.energy };
    case "energyBelow": return view.energy === undefined ? { holds: false, value: null } : { holds: view.energy < n, value: view.energy };
    case "comboAtLeast": return view.combo === undefined ? { holds: false, value: null } : { holds: view.combo >= n, value: view.combo };
    case "comboBelow": return view.combo === undefined ? { holds: false, value: null } : { holds: view.combo < n, value: view.combo };
    case "rageAtLeast": return view.rage === undefined ? { holds: false, value: null } : { holds: view.rage >= n * 10, value: view.rage / 10 };
    // 17 Dec 2026: the kit totem's slot held (summonData.ts totemSlotHeld, mod-playerbots' No<Element>TotemTrigger negated).
    case "totemUp": {
      if (!view.totemUp) throw new Error("decide: totem up needs view.totemUp (casterView builds it)");
      const up = view.totemUp(c.spell);
      return { holds: up === c.arg, value: up };
    }
    // 17 Dec 2026 (Warcraft Tavern's Misdirection at the start and after Readiness): whether my last cast of the entry's spell (c.other) came
    // after my last cast of the named one (c.spell), by the order of my casts (state.ts castOrder); never cast: not since; the named one never
    // cast: since the run's start, whenever the entry's spell was cast.
    case "castSince": {
      if (!view.castOrder) throw new Error("decide: castSince needs view.castOrder (casterView builds it)");
      const mine = view.castOrder[c.other!], since = view.castOrder[c.spell];
      const was = c.other === c.spell ? mine !== undefined : mine !== undefined && (since === undefined || mine > since);
      return { holds: was === c.arg, value: was };
    }
    // 23 Dec 2026: at least n enemies within 8 yd of the target (view.enemiesNear); without a target never.
    case "enemiesNear": {
      if (view.enemiesNear === undefined) throw new Error("decide: enemiesNear needs view.enemiesNear (casterView builds it)");
      const near = view.enemiesNear();
      return { holds: near !== null && near >= n, value: near };
    }
    // 17 Dec 2026: the target is the fight's boss (view.targetBoss); without a target neither.
    case "targetIsBoss": {
      if (view.targetBoss === undefined) throw new Error("decide: targetIsBoss needs view.targetBoss (casterView builds it)");
      return { holds: view.targetBoss !== null && view.targetBoss === c.arg, value: view.targetBoss };
    }
  }
}
