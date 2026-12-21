// The Rotation tab's editor model (stage S1d; the owner's choice: a flat form, Fable's advice): one condition as a flat
// form (kind, subject, comparison, number) that maps one to one onto rotation.ts's closed list of conditions, and the edit
// operations on a rotation as pure functions (each returns a new rotation, never changes its input). checkRotation is
// loadRotation on the draft as it would be saved; an invalid draft is its problem, as data, never a rotation.

import { loadRotation, RotationError, type Check, type Cond, type EntryTarget, type ResolvedRotation, type Rotation, type RotationProblem } from "../engine/rotation.ts";
import type { HealProfile } from "../engine/healTarget.ts";
import { KITS, ROTATION_SPELLS } from "../engine/character/specs.ts";

export type FormKind = "buff" | "debuff" | "hot" | "cooldown" | "mana" | "targetHp" | "health" | "runicPower" | "members" | "moving" | "lastCast" | "targetInMelee" | "cooldownRunning"
  | "energy" | "combo" | "rage" | "lifetime" | "anyDebuff" | "totem" | "castSince" | "targetBoss" | "enemies";
export type Compare = "up" | "down" | "remainsBelow" | "stacksAtLeast" | "stacksBelow" | "ready" | "below" | "atLeast" | "yes" | "no" | "pointsAtLeast" | "pointsBelow" | "after" | "secondsAtLeast";
/**
 * One condition in the form: its kind, its spell name (buff, debuff, hot, cooldown), its comparison and its number (null when empty);
 * the members kind (S3c1) also its count and (S7c1) its `group` flag (the target's group instead of my pool), the other kinds leave both out.
 */
export interface CondForm { kind: FormKind; subject: string | null; compare: Compare; value: number | null; count?: number | null; group?: boolean; other?: string | null }

/** Per kind: the names its subject is one of (any name a rotation reads, or the kit's casts, or none) and its comparisons, the first the default. */
export const FORM: Readonly<Record<FormKind, { subject: "aura" | "kit" | null; compares: readonly Compare[] }>> = {
  buff: { subject: "aura", compares: ["up", "down", "remainsBelow", "stacksAtLeast", "after"] },
  debuff: { subject: "aura", compares: ["up", "down", "remainsBelow"] },
  hot: { subject: "aura", compares: ["up", "down", "remainsBelow", "stacksBelow"] },
  cooldown: { subject: "kit", compares: ["ready"] },
  // S7c1b: "at least" too (rotation.ts manaAtLeast, the Discipline Priest's save-mana gate).
  mana: { subject: null, compares: ["below", "atLeast"] },
  targetHp: { subject: null, compares: ["below"] },
  // 17 Dec 2026: "at least" too (rotation.ts healthAtLeast, the warlock's Life Tap).
  health: { subject: null, compares: ["below", "atLeast"] },
  runicPower: { subject: null, compares: ["atLeast"] },
  members: { subject: null, compares: ["below"] },
  moving: { subject: null, compares: ["yes", "no"] },
  // S6c1: my last spell on the global cooldown (rotation.ts lastCast, the 969's): "no" first, as the 6s use it.
  lastCast: { subject: "kit", compares: ["no", "yes"] },
  // S6c1: my target is within melee range (rotation.ts targetInMeleeRange, mod-playerbots' melee gate): "yes" first, as Consecration uses it.
  targetInMelee: { subject: null, compares: ["yes", "no"] },
  // S7c1 (decision (a), accepted by Fable): a cooldown running on a spell (rotation.ts cooldownRunning): any name a rotation reads (a
  // talent's own, Rapture 47537), "yes" first, as the shield at the tank uses it.
  cooldownRunning: { subject: "aura", compares: ["yes", "no"] },
  // The bot rotations of 13 Dec 2026: energy, combo points and rage in the game's points (rotation.ts energyAtLeast and the others).
  energy: { subject: null, compares: ["pointsAtLeast", "pointsBelow"] },
  combo: { subject: null, compares: ["pointsAtLeast", "pointsBelow"] },
  rage: { subject: null, compares: ["pointsAtLeast"] },
  // 13 Dec 2026: my target lives at least n s by mod-playerbots' group dps estimate (rotation.ts lifetimeAtLeast).
  lifetime: { subject: null, compares: ["secondsAtLeast"] },
  // 17 Dec 2026: anyone's debuff on the target (rotation.ts anyDebuff: the Fury Warrior's Sunder Armor), as the HoT kind's comparisons.
  anyDebuff: { subject: "aura", compares: ["up", "down", "remainsBelow", "stacksBelow"] },
  // 17 Dec 2026: the kit totem's slot held (rotation.ts totemUp): "down" first, as the totem entries use it.
  totem: { subject: "kit", compares: ["down", "up"] },
  // 17 Dec 2026: the entry's spell since my last cast of the subject (rotation.ts castSince, the hunter's Misdirection after Readiness): "no"
  // first, as the Misdirection entry uses it.
  castSince: { subject: "kit", compares: ["no", "yes"] },
  // 17 Dec 2026: my target is the boss (rotation.ts targetIsBoss, the hunter's Hunter's Mark): "yes" first.
  targetBoss: { subject: null, compares: ["yes", "no"] },
  // 23 Dec 2026: at least n enemies within 8 yd of my target (rotation.ts enemiesNear, mod-playerbots' AoeTrigger).
  enemies: { subject: null, compares: ["pointsAtLeast"] },
};

export const takesNumber = (compare: Compare): boolean =>
  compare === "remainsBelow" || compare === "stacksAtLeast" || compare === "stacksBelow" || compare === "below" || compare === "atLeast"
  || compare === "pointsAtLeast" || compare === "pointsBelow" || compare === "secondsAtLeast";
/**
 * A comparison's starting number: 3 s, 1 stack, fewer than 3 stacks (Lifebloom's three, the guide's), 35 % mana (the starting
 * rotation's Evocation), 50 % of my health (the Blood tank's Rune Tap), 85 % of the pool's members (the raid profile's Wild Growth,
 * ours), 20 % of the target's, 100 % runic power (the Blood tank's Death Coil, at full), at least 61 % mana (S7c1b: the Discipline Priest's
 * save-mana gate, mod-playerbots' "above 60" on a whole percent).
 */
function defaultValue(kind: FormKind, compare: Compare): number | null {
  if (compare === "remainsBelow") return 3;
  if (compare === "stacksAtLeast") return 1;
  if (compare === "stacksBelow") return 3;
  if (compare === "below") return kind === "mana" ? 35 : kind === "health" ? 50 : kind === "members" ? 85 : 20;
  if (compare === "atLeast") return kind === "mana" ? 61 : kind === "health" ? 46 : 100;
  // 5 combo points (the finishers' "at 5"), 30 energy (Tiger's Fury's "below 30"), 60 rage (Heroic Strike's), 40 energy otherwise.
  if (compare === "pointsAtLeast") return kind === "combo" ? 5 : kind === "rage" ? 60 : 40;
  if (compare === "pointsBelow") return kind === "combo" ? 5 : 30;
  // mod-playerbots' default needLifeTime (GenericTriggers.h l.388–390).
  if (compare === "secondsAtLeast") return 8;
  return null;
}
/** The members kind's starting count: at least 3 (the raid profile's Wild Growth, ours; mod-playerbots counts 2). */
const DEFAULT_COUNT = 3;

/** A spec's names (character/specs.ts): the kit's casts in table order, and every name, those outside the kit (auras) first. */
export interface SpecSpells { kit: string[]; aura: string[] }
export function specSpells(spec: string): SpecSpells {
  const names = ROTATION_SPELLS[spec], kit = KITS[spec];
  if (!names || !kit) throw new Error(`no rotation spells for ${spec} (src/engine/character/specs.ts)`);
  const all = Object.keys(names);
  const casts = all.filter((n) => kit.includes(names[n]!));
  return { kit: casts, aura: [...all.filter((n) => !casts.includes(n)), ...casts] };
}

/** A condition from the file into the form; one outside the closed list is an error (the drafts come checked). */
export function formOf(c: Cond): CondForm {
  const o = c as Record<string, unknown>;
  const compare = (): Pick<CondForm, "compare" | "value"> =>
    "up" in o ? { compare: o.up ? "up" : "down", value: null }
    : "remainsBelow" in o ? { compare: "remainsBelow", value: o.remainsBelow as number | null }
    : "stacksBelow" in o ? { compare: "stacksBelow", value: o.stacksBelow as number | null }
    : { compare: "stacksAtLeast", value: o.stacksAtLeast as number | null };
  if ("buff" in o && "after" in o) return { kind: "buff", subject: o.buff as string, compare: "after", value: null, other: o.after as string };
  if ("buff" in o) return { kind: "buff", subject: o.buff as string, ...compare() };
  if ("debuff" in o) return { kind: "debuff", subject: o.debuff as string, ...compare() };
  if ("hot" in o) return { kind: "hot", subject: o.hot as string, ...compare() };
  if ("anyDebuff" in o) return { kind: "anyDebuff", subject: o.anyDebuff as string, ...compare() };
  if ("cooldownReady" in o) return { kind: "cooldown", subject: o.cooldownReady as string, compare: "ready", value: null };
  if ("manaBelow" in o) return { kind: "mana", subject: null, compare: "below", value: o.manaBelow as number | null };
  if ("manaAtLeast" in o) return { kind: "mana", subject: null, compare: "atLeast", value: o.manaAtLeast as number | null };
  if ("targetHpBelow" in o) return { kind: "targetHp", subject: null, compare: "below", value: o.targetHpBelow as number | null };
  if ("healthBelow" in o) return { kind: "health", subject: null, compare: "below", value: o.healthBelow as number | null };
  if ("healthAtLeast" in o) return { kind: "health", subject: null, compare: "atLeast", value: o.healthAtLeast as number | null };
  if ("runicPowerAtLeast" in o) return { kind: "runicPower", subject: null, compare: "atLeast", value: o.runicPowerAtLeast as number | null };
  if ("membersBelow" in o) return { kind: "members", subject: null, compare: "below", value: o.membersBelow as number | null, count: o.count as number | null, ...(o.group === true ? { group: true } : {}) };
  if ("moving" in o) return { kind: "moving", subject: null, compare: o.moving ? "yes" : "no", value: null };
  if ("lastCast" in o) return { kind: "lastCast", subject: o.lastCast as string, compare: o.is ? "yes" : "no", value: null };
  if ("targetInMeleeRange" in o) return { kind: "targetInMelee", subject: null, compare: o.targetInMeleeRange ? "yes" : "no", value: null };
  if ("cooldownRunning" in o) return { kind: "cooldownRunning", subject: o.cooldownRunning as string, compare: o.is ? "yes" : "no", value: null };
  if ("energyAtLeast" in o) return { kind: "energy", subject: null, compare: "pointsAtLeast", value: o.energyAtLeast as number | null };
  if ("energyBelow" in o) return { kind: "energy", subject: null, compare: "pointsBelow", value: o.energyBelow as number | null };
  if ("comboAtLeast" in o) return { kind: "combo", subject: null, compare: "pointsAtLeast", value: o.comboAtLeast as number | null };
  if ("comboBelow" in o) return { kind: "combo", subject: null, compare: "pointsBelow", value: o.comboBelow as number | null };
  if ("rageAtLeast" in o) return { kind: "rage", subject: null, compare: "pointsAtLeast", value: o.rageAtLeast as number | null };
  if ("totem" in o) return { kind: "totem", subject: o.totem as string, compare: o.up ? "up" : "down", value: null };
  if ("lifetimeAtLeast" in o) return { kind: "lifetime", subject: null, compare: "secondsAtLeast", value: o.lifetimeAtLeast as number | null };
  if ("castSince" in o) return { kind: "castSince", subject: o.castSince as string, compare: o.is ? "yes" : "no", value: null };
  if ("targetIsBoss" in o) return { kind: "targetBoss", subject: null, compare: o.targetIsBoss ? "yes" : "no", value: null };
  if ("enemiesNear" in o) return { kind: "enemies", subject: null, compare: "pointsAtLeast", value: o.enemiesNear as number | null };
  throw new Error(`not a condition of the closed list: ${JSON.stringify(c)}`);
}

/** The form as the file writes it (a debuff is always the caster's own, `mine`); an empty number stays empty (NaN, null in JSON). */
export function condOf(f: CondForm): Cond {
  const s = f.subject ?? "", n = f.value ?? Number.NaN;
  switch (f.kind) {
    case "buff": return f.compare === "after" ? { buff: s, after: f.other ?? "" } : f.compare === "remainsBelow" ? { buff: s, remainsBelow: n } : f.compare === "stacksAtLeast" ? { buff: s, stacksAtLeast: n } : { buff: s, up: f.compare === "up" };
    case "debuff": return f.compare === "remainsBelow" ? { debuff: s, mine: true, remainsBelow: n } : { debuff: s, mine: true, up: f.compare === "up" };
    case "hot": return f.compare === "remainsBelow" ? { hot: s, remainsBelow: n } : f.compare === "stacksBelow" ? { hot: s, stacksBelow: n } : { hot: s, up: f.compare === "up" };
    case "cooldown": return { cooldownReady: s };
    case "mana": return f.compare === "atLeast" ? { manaAtLeast: n } : { manaBelow: n };
    case "targetHp": return { targetHpBelow: n };
    case "health": return f.compare === "atLeast" ? { healthAtLeast: n } : { healthBelow: n };
    case "runicPower": return { runicPowerAtLeast: n };
    case "members": return { membersBelow: n, count: f.count ?? Number.NaN, ...(f.group ? { group: true as const } : {}) };
    case "moving": return { moving: f.compare === "yes" };
    case "lastCast": return { lastCast: s, is: f.compare === "yes" };
    case "targetInMelee": return { targetInMeleeRange: f.compare === "yes" };
    case "cooldownRunning": return { cooldownRunning: s, is: f.compare === "yes" };
    case "energy": return f.compare === "pointsBelow" ? { energyBelow: n } : { energyAtLeast: n };
    case "combo": return f.compare === "pointsBelow" ? { comboBelow: n } : { comboAtLeast: n };
    case "rage": return { rageAtLeast: n };
    case "lifetime": return { lifetimeAtLeast: n };
    case "totem": return { totem: s, up: f.compare === "up" };
    case "anyDebuff": return f.compare === "remainsBelow" ? { anyDebuff: s, remainsBelow: n } : f.compare === "stacksBelow" ? { anyDebuff: s, stacksBelow: n } : { anyDebuff: s, up: f.compare === "up" };
    case "castSince": return { castSince: s, is: f.compare === "yes" };
    case "targetBoss": return { targetIsBoss: f.compare === "yes" };
    case "enemies": return { enemiesNear: n };
  }
}

/**
 * A change to a form: a new kind keeps a subject it can take (else its first) and a comparison it has (else its first);
 * a new kind or comparison takes its starting number, unless the change names one. The members kind keeps its count (or a patched
 * one) and starts at DEFAULT_COUNT, and keeps its group flag (S7c1; or a patched one), off by default; the other kinds have neither.
 */
export function withForm(form: CondForm, patch: Partial<CondForm>, spells: SpecSpells): CondForm {
  const kind = patch.kind ?? form.kind;
  const shape = FORM[kind];
  const list = shape.subject ? spells[shape.subject] : [];
  const subject = shape.subject === null ? null : patch.subject ?? (form.subject !== null && list.includes(form.subject) ? form.subject : list[0] ?? null);
  const compare = patch.compare ?? (shape.compares.includes(form.compare) ? form.compare : shape.compares[0]!);
  const value = "value" in patch ? patch.value ?? null : kind !== form.kind || compare !== form.compare ? defaultValue(kind, compare) : form.value;
  // "after" (13 Dec 2026): the second buff keeps a name it can take, else the first aura other than the subject.
  if (compare === "after") {
    const other = patch.other ?? (form.other && list.includes(form.other) ? form.other : list.find((n) => n !== subject) ?? null);
    return { kind, subject, compare, value: null, other };
  }
  if (kind !== "members") return { kind, subject, compare, value };
  const count = "count" in patch ? patch.count ?? null : kind !== form.kind ? DEFAULT_COUNT : form.count ?? null;
  const group = "group" in patch ? patch.group === true : kind === form.kind && form.group === true;
  return { kind, subject, compare, value, count, ...(group ? { group: true } : {}) };
}

/** A new condition: the first aura is up. */
export const newCond = (spells: SpecSpells): Cond => condOf(withForm({ kind: "buff", subject: null, compare: "up", value: null }, {}, spells));

/**
 * A condition as decide() reads it (rotation.ts Check), for its words; the draft's own spell names. `cast`: the entry's spell, which castSince
 * reads (its `other`; 0 without it).
 */
export function checkOf(c: Cond, names: Readonly<Record<string, number>>, cast?: string): Check {
  const f = formOf(c);
  const spell = f.subject === null ? 0 : names[f.subject] ?? 0;
  const n = f.value ?? Number.NaN;
  switch (f.kind) {
    case "buff": return f.compare === "after" ? { kind: "buffAfter", spell, arg: true, other: names[f.other ?? ""] ?? 0 } : f.compare === "remainsBelow" ? { kind: "buffRemainsBelow", spell, arg: n } : f.compare === "stacksAtLeast" ? { kind: "buffStacksAtLeast", spell, arg: n } : { kind: "buffUp", spell, arg: f.compare === "up" };
    case "debuff": return f.compare === "remainsBelow" ? { kind: "debuffRemainsBelow", spell, arg: n } : { kind: "debuffUp", spell, arg: f.compare === "up" };
    case "hot": return f.compare === "remainsBelow" ? { kind: "hotRemainsBelow", spell, arg: n } : f.compare === "stacksBelow" ? { kind: "hotStacksBelow", spell, arg: n } : { kind: "hotUp", spell, arg: f.compare === "up" };
    case "cooldown": return { kind: "cooldownReady", spell, arg: true };
    case "mana": return { kind: f.compare === "atLeast" ? "manaAtLeast" : "manaBelow", spell: 0, arg: n };
    case "targetHp": return { kind: "targetHpBelow", spell: 0, arg: n };
    case "health": return { kind: f.compare === "atLeast" ? "healthAtLeast" : "healthBelow", spell: 0, arg: n };
    case "runicPower": return { kind: "runicPowerAtLeast", spell: 0, arg: n };
    case "members": return { kind: "membersBelow", spell: 0, arg: n, count: f.count ?? Number.NaN, ...(f.group ? { group: true as const } : {}) };
    case "moving": return { kind: "moving", spell: 0, arg: f.compare === "yes" };
    case "lastCast": return { kind: "lastCast", spell, arg: f.compare === "yes" };
    case "targetInMelee": return { kind: "targetInMeleeRange", spell: 0, arg: f.compare === "yes" };
    case "cooldownRunning": return { kind: "cooldownRunning", spell, arg: f.compare === "yes" };
    case "energy": return { kind: f.compare === "pointsBelow" ? "energyBelow" : "energyAtLeast", spell: 0, arg: n };
    case "combo": return { kind: f.compare === "pointsBelow" ? "comboBelow" : "comboAtLeast", spell: 0, arg: n };
    case "rage": return { kind: "rageAtLeast", spell: 0, arg: n };
    case "lifetime": return { kind: "lifetimeAtLeast", spell: 0, arg: n };
    case "totem": return { kind: "totemUp", spell, arg: f.compare === "up" };
    case "anyDebuff": return f.compare === "remainsBelow" ? { kind: "anyDebuffRemainsBelow", spell, arg: n } : f.compare === "stacksBelow" ? { kind: "anyDebuffStacksBelow", spell, arg: n } : { kind: "anyDebuffUp", spell, arg: f.compare === "up" };
    case "castSince": return { kind: "castSince", spell, arg: f.compare === "yes", other: cast === undefined ? 0 : names[cast] ?? 0 };
    case "targetBoss": return { kind: "targetIsBoss", spell: 0, arg: f.compare === "yes" };
    case "enemies": return { kind: "enemiesNear", spell: 0, arg: n };
  }
}

const clone = (r: Rotation): Rotation => structuredClone(r);

/** A new entry's id from its spell's name ("fireBlast" → "fire-blast"), numbered when taken. */
export function newId(r: Rotation, cast: string): string {
  const stem = cast.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  let id = stem, n = 2;
  while (r.entries.some((e) => e.id === id)) id = `${stem}-${n++}`;
  return id;
}
export function addEntry(r: Rotation, cast: string): Rotation { const next = clone(r); next.entries.push({ id: newId(r, cast), cast }); return next; }
export function removeEntry(r: Rotation, i: number): Rotation { const next = clone(r); next.entries.splice(i, 1); return next; }
/** The entry at `i` moved to `to`; out of bounds, the rotation as it is. */
export function moveEntry(r: Rotation, i: number, to: number): Rotation {
  if (to < 0 || to >= r.entries.length || i === to) return r;
  const next = clone(r);
  const [entry] = next.entries.splice(i, 1);
  next.entries.splice(to, 0, entry!);
  return next;
}
export function toggleEntry(r: Rotation, i: number): Rotation {
  const next = clone(r), entry = next.entries[i]!;
  if (entry.off) delete entry.off; else entry.off = true;
  return next;
}
export function setCast(r: Rotation, i: number, cast: string): Rotation { const next = clone(r); next.entries[i]!.cast = cast; return next; }
/** The entry's target (rotation.ts EntryTarget); the aim is the absent field. Away from `shield` the entry's noTanks goes (S7c1). */
export function setTarget(r: Rotation, i: number, target: EntryTarget): Rotation {
  const next = clone(r), entry = next.entries[i]!;
  if (target === "aim") delete entry.target; else entry.target = target;
  if (target !== "shield") delete entry.noTanks;
  return next;
}
/** S7c1: a `shield` entry's "leave the tanks out" option; off is the absent field. */
export function setNoTanks(r: Rotation, i: number, on: boolean): Rotation {
  const next = clone(r), entry = next.entries[i]!;
  if (on) entry.noTanks = true; else delete entry.noTanks;
  return next;
}
/** The entry's healing profile; null (both) is the absent field. */
export function setProfile(r: Rotation, i: number, profile: HealProfile | null): Rotation {
  const next = clone(r), entry = next.entries[i]!;
  if (profile === null) delete entry.profile; else entry.profile = profile;
  return next;
}
export function addCond(r: Rotation, i: number, cond: Cond): Rotation { const next = clone(r); (next.entries[i]!.when ??= []).push(cond); return next; }
export function setCond(r: Rotation, i: number, j: number, cond: Cond): Rotation { const next = clone(r); next.entries[i]!.when![j] = cond; return next; }
export function removeCond(r: Rotation, i: number, j: number): Rotation {
  const next = clone(r), entry = next.entries[i]!;
  entry.when!.splice(j, 1);
  if (!entry.when!.length) delete entry.when;
  return next;
}

/** The draft as it would be saved (JSON: an empty number is null), through loadRotation: the rotation, or its problem. */
export function checkRotation(r: Rotation): { ok: true; rotation: ResolvedRotation } | { ok: false; problem: RotationProblem } {
  try { return { ok: true, rotation: loadRotation(JSON.parse(JSON.stringify(r))) }; } catch (error) {
    if (error instanceof RotationError) return { ok: false, problem: error.problem };
    throw error;
  }
}
