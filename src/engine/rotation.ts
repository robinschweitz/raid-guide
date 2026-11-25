// Rotations (stage S1c, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md "Rotations"): what a bot casts, as
// data (server/rotations/*.json, loaded by rotations.ts), and decide(), the pure choice over the caster's view
// (spells/view.ts) with a trace that says why. The conditions are a closed list; their names resolve against the spec's
// kit (character/specs.ts ROTATION_SPELLS and KITS), and an unknown one is an error at load. Castability (cooldown, GCD,
// mana, range, moving, target) is never written: it is the view's (spells/castable.ts canCast). "Or" is two entries.
// Times are in seconds, mana and health in percent.

import { CLIENT_LOCALES } from "../locale/ClientLocale.ts";
import type { Words } from "./playbook.ts";
import { KITS, ROTATION_SPELLS } from "./character/specs.ts";
import { spellInfo } from "./spells/data.ts";
import { checkCastable } from "./spells/cast.ts";
import type { CastRefusal, Intent } from "./spells/castable.ts";
import type { CasterView, HeldView } from "./spells/view.ts";
// checkCastable's checkScript reads the registered scripts (hooks.ts requireScript); they register at import, as runner.ts
// imports them. Without it Living Bomb's spell_mage_living_bomb reads as not built.
import "./spells/scripts/index.ts";

/** A condition (all of an entry's must hold). A debuff condition reads this caster's own debuffs (`mine`, implied). */
export type Cond =
  | { buff: string; up: boolean } | { buff: string; remainsBelow: number } | { buff: string; stacksAtLeast: number }
  | { debuff: string; mine?: true; up: boolean } | { debuff: string; mine?: true; remainsBelow: number }
  | { cooldownReady: string } | { manaBelow: number } | { targetHpBelow: number } | { healthBelow: number } | { runicPowerAtLeast: number } | { moving: boolean };
export interface Entry { id: string; cast: string; when?: Cond[]; off?: true; notes?: Words }
/**
 * The guide a rotation follows (the owner's process: training follows established guides): its site, title, address and the date
 * we read it; its author and its own last update where it states them. A rotation that follows two guides lists both.
 */
export interface RotationSource { site: string; title: string; url: string; read: string; author?: string; updated?: string }
export interface Rotation { spec: string; source: RotationSource | RotationSource[]; notes?: Words; entries: Entry[] }

export type CondKind = "buffUp" | "buffRemainsBelow" | "buffStacksAtLeast" | "debuffUp" | "debuffRemainsBelow" | "cooldownReady" | "manaBelow" | "targetHpBelow" | "healthBelow" | "runicPowerAtLeast" | "moving";
/** A condition resolved: its kind, its spell (0 for none) and its argument (true for cooldownReady). */
export interface Check { kind: CondKind; spell: number; arg: number | boolean }
export interface ResolvedEntry { id: string; spell: number; off: boolean; when: Check[] }
/** A rotation as decide() reads it: plain data (it rides in unit.ai), with its cast spells in entry order. */
export interface ResolvedRotation { spec: string; entries: ResolvedEntry[]; spells: number[] }

/** The spell tables a rotation resolves against (tests pass their own). */
export interface RotationTables { kits: Readonly<Record<string, readonly number[]>>; names: Readonly<Record<string, Readonly<Record<string, number>>>> }

interface Shape { name?: "buff" | "debuff" | "cooldownReady"; arg?: string; type: "boolean" | "seconds" | "stacks" | "percent" | "none" }
/** Each condition's keys (`name`: the key naming a spell; `arg`: its argument's) and its argument's type. */
const SHAPES: readonly (readonly [CondKind, Shape])[] = [
  ["buffUp", { name: "buff", arg: "up", type: "boolean" }],
  ["buffRemainsBelow", { name: "buff", arg: "remainsBelow", type: "seconds" }],
  ["buffStacksAtLeast", { name: "buff", arg: "stacksAtLeast", type: "stacks" }],
  ["debuffUp", { name: "debuff", arg: "up", type: "boolean" }],
  ["debuffRemainsBelow", { name: "debuff", arg: "remainsBelow", type: "seconds" }],
  ["cooldownReady", { name: "cooldownReady", type: "none" }],
  ["manaBelow", { arg: "manaBelow", type: "percent" }],
  ["targetHpBelow", { arg: "targetHpBelow", type: "percent" }],
  ["healthBelow", { arg: "healthBelow", type: "percent" }],
  ["runicPowerAtLeast", { arg: "runicPowerAtLeast", type: "percent" }],
  ["moving", { arg: "moving", type: "boolean" }],
];
const ROTATION_KEYS = ["spec", "source", "notes", "entries"], ENTRY_KEYS = ["id", "cast", "when", "off", "notes"];

/** What is wrong with a rotation, as data for the pages (tactics/rotationWords.ts): a code and where (0-based). */
export type RotationProblemCode = "shape" | "spec" | "source" | "words" | "spell" | "kit" | "id" | "boolean" | "seconds" | "stacks" | "percent" | "entries" | "castable";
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
  const check = (rawCond: unknown, path: string, at: At): Check => {
    if (typeof rawCond !== "object" || rawCond === null || Array.isArray(rawCond)) throw err("shape", `${path}: a condition is an object`, at);
    const c = rawCond as Record<string, unknown>;
    const keys = Object.keys(c).filter((k) => k !== "mine").sort().join(",");
    const found = SHAPES.find(([, shape]) => [shape.name, shape.arg].filter((k) => k !== undefined).sort().join(",") === keys);
    if (!found) throw err("shape", `${path}: ${JSON.stringify(rawCond)} is not one of the conditions (buff up / remainsBelow / stacksAtLeast, debuff up / remainsBelow, cooldownReady, manaBelow, targetHpBelow, healthBelow, runicPowerAtLeast, moving)`, at);
    const [kind, shape] = found;
    if ("mine" in c && (shape.name !== "debuff" || c.mine !== true)) throw err("shape", `${path}: "mine" can only be true, on a debuff (a debuff condition reads this caster's own debuffs)`, at);
    const spell = shape.name === "cooldownReady" ? kitSpell(c.cooldownReady, path, at) : shape.name ? spellOf(c[shape.name], path, at) : 0;
    const value = shape.arg === undefined ? true : c[shape.arg];
    switch (shape.type) {
      case "boolean": if (typeof value !== "boolean") throw err("boolean", `${path}: "${shape.arg}" needs a boolean`, at); break;
      case "seconds": if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw err("seconds", `${path}: "${shape.arg}" needs seconds, 0 or more`, at); break;
      case "stacks": if (typeof value !== "number" || !Number.isInteger(value) || value < 1) throw err("stacks", `${path}: "${shape.arg}" needs a whole number of stacks, 1 or more`, at); break;
      case "percent": if (typeof value !== "number" || !(value > 0 && value <= 100)) throw err("percent", `${path}: "${shape.arg}" needs a percentage between 0 and 100`, at); break;
      case "none": break;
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
    const when = ((e.when ?? []) as unknown[]).map((c, i) => check(c, `${where} condition ${i}`, { entry: n, cond: i }));
    return { id: e.id, spell: kitSpell(e.cast, `${where} cast`, at), off: e.off === true, when };
  });
  const spells = [...new Set(entries.map((e) => e.spell))];
  for (const id of spells) {
    try { checkCastable(spellInfo(id), false); } catch (error) {
      const name = Object.keys(names).find((k) => names[k] === id) ?? String(id);
      throw err("castable", `${name} (${id}): ${(error as Error).message}`, { entry: entries.findIndex((e) => e.spell === id) });
    }
  }
  return { spec, entries, spells };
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
  | { entry: string; refused: CastRefusal };
/** decide()'s answer: the chosen entry and its cast (or none), and the trace of the entries above it. */
export interface Decision { entry: string | null; intent: Intent | null; above: TraceItem[] }
/**
 * Why a caster bot does not decide (casters.ts): before the fight; busy with something else (bots.ts: a crowd control, a
 * flight, a trap); charmed; incapacitated; no living target; its threat too close to the tank's.
 */
export type Hold = "fight" | "busy" | "charmed" | "incapacitated" | "target" | "threat";

/**
 * The rotation's choice over the view (pure: no world, no random numbers): the first entry not off whose conditions all
 * hold and whose spell the view says may be cast now. The conditions come before the castability, so the trace answers
 * "was it wanted" before "could it be cast". A self spell's intent names the view's target (or the caster); castable.ts
 * ignores it (InitExplicitTargets S l.773–783).
 */
export function decide(view: CasterView, rotation: ResolvedRotation): Decision {
  const above: TraceItem[] = [];
  for (const entry of rotation.entries) {
    if (entry.off) { above.push({ entry: entry.id, off: true }); continue; }
    const failed = firstFailing(view, entry.when);
    if (failed) { above.push({ entry: entry.id, cond: failed.index, value: failed.value }); continue; }
    // A next-swing spell (Rune Strike) already waiting in CURRENT_MELEE_SPELL is passed over, as mod-playerbots does ("spell
    // cast useful": the same next-swing spell queued while melee attacking, PB Ai/Base/Value/SpellCastUsefulValue.cpp l.21–28).
    // AzerothCore itself lets a second one replace the first (Unit::SetCurrentCastedSpell); chosen again at the same ms, the
    // decider would replace it until runner.ts's decision guard throws.
    if (view.nextMelee?.spell === entry.spell && view.attacking !== null) { above.push({ entry: entry.id, queued: true }); continue; }
    // The threat hold's area share weighs an AoE action 0 before its castability is asked (PB Ai/Base/Strategy/ThreatStrategy.cpp
    // l.25–30, a multiplier on the action's relevance; isPossible comes when it is executed).
    if (view.threatHeld?.includes(entry.spell)) { above.push({ entry: entry.id, held: "threat" }); continue; }
    const refused = view.castable[entry.spell];
    if (refused === undefined) throw new Error(`decide: the view has no castability for spell ${entry.spell} (entry "${entry.id}"); view.ts casterView takes the rotation's spells`);
    if (refused !== null) { above.push({ entry: entry.id, refused }); continue; }
    return { entry: entry.id, intent: { spell: entry.spell, target: view.target ?? view.unit }, above };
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
 * moving: the boolean seen. A debuff condition counts `pending` as held.
 */
export function evaluate(view: CasterView, c: Check): { holds: boolean; value: number | boolean | null } {
  const n = c.arg as number;
  switch (c.kind) {
    case "buffUp": { const h = heldOf([view.buffs], c.spell); return { holds: h.up === c.arg, value: h.up }; }
    case "buffRemainsBelow": { const h = heldOf([view.buffs], c.spell); return { holds: h.remains !== null && h.remains < n * 1000, value: seconds(h.remains) }; }
    case "buffStacksAtLeast": { const h = heldOf([view.buffs], c.spell); return { holds: h.stacks >= n, value: h.stacks }; }
    // A debuff on its way counts as applied (the spec: Living Bomb and Scorch are not cast twice).
    case "debuffUp": { const h = heldOf([view.debuffs, view.pending], c.spell); return { holds: h.up === c.arg, value: h.up }; }
    case "debuffRemainsBelow": { const h = heldOf([view.debuffs, view.pending], c.spell); return { holds: h.remains !== null && h.remains < n * 1000, value: seconds(h.remains) }; }
    case "cooldownReady": { const left = view.cooldowns[c.spell] ?? 0; return { holds: left <= 0, value: left / 1000 }; }
    case "manaBelow": { const pct = view.maxMana > 0 ? (view.mana / view.maxMana) * 100 : 0; return { holds: pct < n, value: pct }; }
    case "targetHpBelow": return { holds: view.targetHp !== null && view.targetHp < n, value: view.targetHp };
    case "healthBelow": return { holds: view.hp < n, value: view.hp };
    case "runicPowerAtLeast": { const pct = view.maxRunicPower > 0 ? (view.runicPower / view.maxRunicPower) * 100 : 0; return { holds: pct >= n, value: pct }; }
    case "moving": return { holds: view.moving === c.arg, value: view.moving };
  }
}
