// The tactics editor's pure helpers (no page, no DOM): rounding what a drag sets, the owner's words in
// both languages, the stages split by the chosen difficulty, the timeline's marks and bands, the threat hold's choice, a healer
// slot's heal pool, and the raid's buffs (the playbook's `buffs`, S5b) and the Heroism rule.

import { CLIENT_LOCALES, type ClientLocale } from "../locale/ClientLocale.ts";
import type { BlessingName, HealPoolMember, JudgementName, Mechanic, OwnRule, Phase, Playbook, Slot, TargetOrder, Words } from "../engine/playbook.ts";
import type { BossModule } from "../engine/boss.ts";
import type { Frame } from "../engine/recording.ts";
import { presetOf, THREAT_PRESETS, type ThreatPreset } from "../engine/threatHold.ts";
import { HEAL_POOL_MEMBERS, healPoolOf, healProfileOf, type HealProfile } from "../engine/healTarget.ts";
import { planBlessings, planInputOf } from "../engine/blessingPlan.ts";
import { BLESSING_BY_NAME, focusMagicTargetOf } from "../engine/raidChoices.ts";
import { BLESSING_SPELLS, defaultJudgement, type BlessingCategory } from "../engine/character/providers.ts";
import { firstRankOf } from "../engine/spells/data.ts";
import { DEFAULT_RAID } from "../engine/raid.ts";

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
    ...(rule.untaunted ? { untaunted: true as const } : {}),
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

// ---- The raid's buffs (the playbook's `buffs`, src/engine/raidChoices.ts; S5b Task 30) ----

const NAME_OF: Readonly<Record<number, BlessingName>> = Object.fromEntries(Object.entries(BLESSING_BY_NAME).map(([n, c]) => [c, n])) as Record<number, BlessingName>;
/** A blessing spell's category (providers.ts BLESSING_SPELLS by its first rank). */
const categoryOf = (spell: number): BlessingCategory => {
  const first = firstRankOf(spell);
  const found = Object.entries(BLESSING_SPELLS).find(([, s]) => s.greater === first || s.small === first);
  if (!found) throw new Error(`spell ${spell} is no blessing (providers.ts BLESSING_SPELLS)`);
  return Number(found[0]) as BlessingCategory;
};

/** One paladin's blessing for a class (its Greater one) or a member (its small one): the planner's and the owner's. */
export interface BlessingChoice { paladin: string; planner: BlessingName | "none"; own: BlessingName | "none" | undefined }
/**
 * The blessings as the editor shows them [Fable, 3 Dec 2026]: each class of the raid with its members under it, per paladin the planner's
 * choice (mod-playerbots' planner without the playbook, blessingPlan.ts) and the owner's (the playbook's field).
 */
export function blessingView(book: Playbook): { paladins: string[]; classes: { cls: string; greater: BlessingChoice[]; members: { name: string; small: BlessingChoice[] }[] }[] } {
  const raid = book.raid ?? DEFAULT_RAID;
  const { members, paladins, renewedHope } = planInputOf(raid);
  const own = book.buffs?.blessings;
  // A Greater's planner choice is mod-playerbots' own; a small one's follows the owner's Greater Blessings, as the engine's planner's
  // exceptions do (planBlessings with the playbook's greater), without the owner's small ones.
  const plan = planBlessings(members, paladins, renewedHope);
  const exceptions = own?.greater ? planBlessings(members, paladins, renewedHope, { greater: own.greater }) : plan;
  const classes = [...new Set(raid.map((m) => m.cls))].map((cls) => ({
    cls,
    greater: paladins.map((p): BlessingChoice => {
      const a = plan.find((x) => x.greater && x.paladin === p.id && members[x.member]!.cls === cls);
      return { paladin: p.name, planner: a ? NAME_OF[categoryOf(a.spell)]! : "none", own: own?.greater?.[p.name]?.[cls] };
    }),
    members: members.filter((m) => m.cls === cls).map((m) => ({ name: m.name, small: paladins.map((p): BlessingChoice => {
      const a = exceptions.find((x) => !x.greater && x.paladin === p.id && x.member === m.id);
      return { paladin: p.name, planner: a ? NAME_OF[categoryOf(a.spell)]! : "none", own: own?.small?.[m.name]?.[p.name] };
    }) })),
  }));
  return { paladins: paladins.map((p) => p.name), classes };
}

/** Removes empty objects up to `book.buffs` itself (an absent field is the default). */
function prune(book: Playbook): void {
  const b = book.buffs;
  if (!b) return;
  for (const part of ["greater", "small"] as const) {
    const map = b.blessings?.[part] as Record<string, Record<string, unknown>> | undefined;
    if (!map) continue;
    for (const k of Object.keys(map)) if (!Object.keys(map[k]!).length) delete map[k];
    if (!Object.keys(map).length) delete b.blessings![part];
  }
  if (b.blessings && !Object.keys(b.blessings).length) delete b.blessings;
  for (const k of ["judgements", "focusMagic"] as const) if (b[k] && !Object.keys(b[k]!).length) delete b[k];
  if (!Object.keys(b).length) delete book.buffs;
}

/** The Greater Blessing `paladin` gives `cls`; undefined takes the owner's back (the planner's). */
export function setGreater(book: Playbook, paladin: string, cls: string, name: BlessingName | undefined): void {
  const g = (((book.buffs ??= {}).blessings ??= {}).greater ??= {});
  if (name === undefined) delete g[paladin]?.[cls]; else (g[paladin] ??= {})[cls] = name;
  prune(book);
}
/** The small blessing `member` gets from `paladin` (or none); undefined takes the owner's back. */
export function setSmall(book: Playbook, member: string, paladin: string, name: BlessingName | "none" | undefined): void {
  const s = (((book.buffs ??= {}).blessings ??= {}).small ??= {});
  if (name === undefined) delete s[member]?.[paladin]; else (s[member] ??= {})[paladin] = name;
  prune(book);
}
/** A paladin's judgement; the default of his role (providers.ts defaultJudgement) is written as absent. */
export function setJudgement(book: Playbook, paladin: string, name: JudgementName, role: string): void {
  const j = ((book.buffs ??= {}).judgements ??= {});
  if (name === defaultJudgement(role)) delete j[paladin]; else j[paladin] = name;
  prune(book);
}
/** A mage's Focus Magic target; mod-playerbots' own (raidChoices.ts focusMagicTargetOf) is written as absent. */
export function setFocusMagic(book: Playbook, mage: string, target: string): void {
  const f = ((book.buffs ??= {}).focusMagic ??= {});
  if (target === focusMagicTargetOf(book.raid ?? DEFAULT_RAID, mage)) delete f[mage]; else f[mage] = target;
  prune(book);
}
const renameKey = <T>(map: Record<string, T> | undefined, from: string, to: string): void => {
  if (!map || !(from in map)) return;
  map[to] = map[from]!;
  delete map[from];
};
/** A member renamed (the raid view): its name in every entry of `buffs`, as a key at each level and as Focus Magic's target. */
export function renameInBuffs(book: Playbook, from: string, to: string): void {
  const b = book.buffs;
  if (!b) return;
  renameKey(b.blessings?.greater, from, to);
  renameKey(b.blessings?.small, from, to);
  for (const byPaladin of Object.values(b.blessings?.small ?? {})) renameKey(byPaladin, from, to);
  renameKey(b.judgements, from, to);
  renameKey(b.focusMagic, from, to);
  for (const [mage, target] of Object.entries(b.focusMagic ?? {})) if (target === from) b.focusMagic![mage] = to;
}
/** After a raid change: drops the entries raidChoices.ts raidBuffsProblem would refuse for this raid, then the empty objects. */
export function tidyBuffs(book: Playbook): void {
  const b = book.buffs;
  if (!b) return;
  const raid = book.raid ?? DEFAULT_RAID;
  const cls = (name: string) => raid.find((m) => m.name === name)?.cls;
  const classes = new Set(raid.map((m) => m.cls));
  for (const [p, byClass] of Object.entries(b.blessings?.greater ?? {})) {
    if (cls(p) !== "paladin") { delete b.blessings!.greater![p]; continue; }
    for (const c of Object.keys(byClass)) if (!classes.has(c)) delete byClass[c];
  }
  for (const [m, byPaladin] of Object.entries(b.blessings?.small ?? {})) {
    if (cls(m) === undefined) { delete b.blessings!.small![m]; continue; }
    for (const p of Object.keys(byPaladin)) if (cls(p) !== "paladin") delete byPaladin[p];
  }
  for (const p of Object.keys(b.judgements ?? {})) if (cls(p) !== "paladin") delete b.judgements![p];
  for (const [mage, target] of Object.entries(b.focusMagic ?? {})) if (cls(mage) !== "mage" || cls(target) === undefined || target === mage) delete b.focusMagic![mage];
  prune(book);
}
/** Adds the Heroism rule (heroism.ts) with every slot [Fable, 5 Dec 2026]; one per playbook in the editor. Returns its id. */
export function addHeroismRule(book: Playbook): string {
  if (book.mechanics?.some((m) => m.kind === "heroism")) throw new Error("the playbook already has a heroism rule");
  let id = "heroism", n = 2;
  while (book.mechanics?.some((m) => m.id === id)) id = `heroism-${n++}`;
  (book.mechanics ??= []).push({ id, kind: "heroism", slots: book.slots.map((s) => s.id) });
  return id;
}
/**
 * Adds the Divine Sacrifice rule (divineSacrifice.ts, S6c1 [Fable, 5 Dec 2026, answer 5]) with every slot, as Heroism's; one per playbook in
 * the editor. Returns its id.
 */
export function addDivineSacrificeRule(book: Playbook): string {
  if (book.mechanics?.some((m) => m.kind === "divine-sacrifice")) throw new Error("the playbook already has a divine-sacrifice rule");
  let id = "divine-sacrifice", n = 2;
  while (book.mechanics?.some((m) => m.id === id)) id = `divine-sacrifice-${n++}`;
  (book.mechanics ??= []).push({ id, kind: "divine-sacrifice", slots: book.slots.map((s) => s.id) });
  return id;
}
/**
 * Adds a Power Infusion or Pain Suppression rule (priestRules.ts, S7c1) with every slot. Unlike Heroism's, a second rule of a kind may be
 * added: a second moment is a second rule [Fable, 6 Dec 2026, answer 1]. Its default target (ours): Power Infusion the playbook's first slot
 * whose `who.role` is ranged, else the main tank; Pain Suppression the main tank. Returns its id.
 */
export function addPriestRule(book: Playbook, kind: "power-infusion" | "pain-suppression"): string {
  let id: string = kind, n = 2;
  while (book.mechanics?.some((m) => m.id === id)) id = `${kind}-${n++}`;
  const target = kind === "power-infusion" ? book.slots.find((s) => s.who.role === "ranged")?.id ?? "mainTank" : "mainTank";
  (book.mechanics ??= []).push({ id, kind, slots: book.slots.map((s) => s.id), target });
  return id;
}
/**
 * Adds an own rule as the editor's dialogue made it, first in the list: of two rules that place a group the first wins, so a new order does
 * what it says. It has no name of its own (orders.ts names it by its sentence).
 */
export function insertOwnRule(book: Playbook, rule: Omit<OwnRule, "id">): string {
  let n = (book.rules?.length ?? 0) + 1;
  while (book.rules?.some((r) => r.id === `rule-${n}`)) n++;
  (book.rules ??= []).unshift({ id: `rule-${n}`, ...rule });
  return `rule-${n}`;
}
/** A new ready-made rule (a kind of the boss's module) for these groups; its id is its kind's, numbered. */
export function insertMechanic(book: Playbook, kind: string, slots: readonly string[], more: Partial<Mechanic> = {}): string {
  let id = kind, n = 2;
  while (book.mechanics?.some((m) => m.id === id)) id = `${kind}-${n++}`;
  (book.mechanics ??= []).push({ id, kind, slots: [...slots], ...more });
  return id;
}
/** A copy of a ready-made rule, right after it. */
export function copyMechanic(book: Playbook, id: string): string {
  const all = book.mechanics ?? [], i = all.findIndex((m) => m.id === id);
  if (i < 0) throw new Error(`no mechanic rule "${id}"`);
  let n = 2;
  while (all.some((m) => m.id === `${all[i]!.kind}-${n}`)) n++;
  all.splice(i + 1, 0, { ...structuredClone(all[i]!), id: `${all[i]!.kind}-${n}` });
  return `${all[i]!.kind}-${n}`;
}
/** Moves an entry of a list one place. */
export function moveEntry<T>(entries: T[], from: number, by: 1 | -1): number {
  const to = Math.max(0, Math.min(entries.length - 1, from + by));
  const [entry] = entries.splice(from, 1);
  entries.splice(to, 0, entry!);
  return to;
}
/** A copy of an own rule, right after it. */
export function copyOwnRule(book: Playbook, id: string): string {
  const rules = book.rules ?? [], i = rules.findIndex((r) => r.id === id);
  if (i < 0) throw new Error(`no own rule "${id}"`);
  let n = rules.length + 1;
  while (rules.some((r) => r.id === `rule-${n}`)) n++;
  rules.splice(i + 1, 0, { ...structuredClone(rules[i]!), id: `rule-${n}` });
  return `rule-${n}`;
}
/** Moves an own rule to the top, or one place down. */
export function moveOwnRule(book: Playbook, id: string, to: "first" | "later"): void {
  const rules = book.rules ?? [], i = rules.findIndex((r) => r.id === id);
  if (i < 0) return;
  const [rule] = rules.splice(i, 1);
  rules.splice(to === "first" ? 0 : i + 1, 0, rule!);
}
/** Removes an own rule by id; the empty list goes. */
export function removeOwnRule(book: Playbook, id: string): void {
  book.rules = (book.rules ?? []).filter((r) => r.id !== id);
  if (!book.rules.length) delete book.rules;
}
/** Moves an own rule one place earlier (the first moving rule that holds wins). */
export function raiseOwnRule(book: Playbook, id: string): void {
  const rules = book.rules ?? [], i = rules.findIndex((r) => r.id === id);
  if (i > 0) [rules[i - 1], rules[i]] = [rules[i]!, rules[i - 1]!];
}
/** The colours a new group takes in turn (the editor's own). */
const SLOT_COLORS = ["#f58cba", "#ffd100", "#00c0ff", "#b0ff60", "#ff6060", "#c080ff"];
/**
 * Adds a group (a slot) cut from another: the same members (its `who`), placed first, so it takes them from that one (assignedSlots: the
 * first matching slot wins); in every stage it stands where that one stands ("same as", or that one's own "same stage"), and it is in every
 * mechanic rule, kill order and own rule that one is in, so it plays as that one until the owner changes it. Named "Group n".
 * Returns its id.
 */
export function addSlot(book: Playbook, names: Record<ClientLocale, string>, like: string): string {
  const from = book.slots.findIndex((s) => s.id === like);
  if (from < 0) throw new Error(`addSlot: no slot "${like}"`);
  let n = 1, id = `group-${n}`;
  while (book.slots.some((s) => s.id === id)) id = `group-${++n}`;
  const label = Object.fromEntries(CLIENT_LOCALES.map((locale) => [locale, names[locale].replace("{n}", String(n))])) as Words;
  const slot: Slot = { id, label, color: SLOT_COLORS[(n - 1) % SLOT_COLORS.length]!, who: { ...book.slots[from]!.who } };
  book.slots.splice(from, 0, slot);
  for (const phase of book.phases) {
    const place = phase.places[like];
    phase.places[id] = place?.mode === "same-phase" ? { ...place } : { mode: "same", as: like };
  }
  for (const list of [...(book.mechanics ?? []), ...(book.targets ?? []), ...(book.rules ?? [])]) {
    const at = list.slots.indexOf(like);
    if (at >= 0) list.slots.splice(at, 0, id);
  }
  return id;
}
/** What in the playbook names a slot besides its own lists: a place "same as" it, a mechanic's target, an own rule's cast at it. */
export function slotUsers(book: Playbook, id: string): string[] {
  const out: string[] = [];
  for (const phase of book.phases) for (const [slot, place] of Object.entries(phase.places)) if (slot !== id && place.as === id) out.push(`${phase.id}:${slot}`);
  for (const m of book.mechanics ?? []) if (m.target === id) out.push(m.id);
  for (const r of book.rules ?? []) if ("cast" in r.do && r.do.at === `slot:${id}`) out.push(r.id);
  return out;
}
/** Removes a slot no one else names (slotUsers): from the slots, every stage's places and every rule's and kill order's slot list. */
export function removeSlot(book: Playbook, id: string): void {
  if (slotUsers(book, id).length) throw new Error(`removeSlot: "${id}" is named by ${slotUsers(book, id).join(", ")}`);
  if (book.slots.length <= 1) throw new Error("removeSlot: the last slot");
  book.slots = book.slots.filter((s) => s.id !== id);
  for (const phase of book.phases) delete phase.places[id];
  for (const m of book.mechanics ?? []) m.slots = m.slots.filter((s) => s !== id);
  for (const t of book.targets ?? []) t.slots = t.slots.filter((s) => s !== id);
  for (const r of book.rules ?? []) r.slots = r.slots.filter((s) => s !== id);
}
/**
 * The moves the bots make by themselves that the playbook can allow (Playbook.allow; the training patch's IsMovingAllowed refuses every
 * other mod-playerbots movement action during a run): out of burning ground (bots.ts exit) and a melee damage dealer's step behind its
 * target (bots.ts behindPoint).
 */
export const OWN_MOVES = ["avoid aoe", "set behind"] as const;
export type OwnMove = (typeof OWN_MOVES)[number];
/** Allows or refuses one of the bots' own moves; the list keeps OWN_MOVES' order and any other name it holds. Absent is ["avoid aoe"]. */
export function setOwnMove(book: Playbook, move: OwnMove, on: boolean): void {
  const now = new Set(book.allow ?? ["avoid aoe"]);
  if (on) now.add(move); else now.delete(move);
  book.allow = [...OWN_MOVES.filter((m) => now.has(m)), ...[...now].filter((m) => !(OWN_MOVES as readonly string[]).includes(m))];
}

/** Moves a slot one place earlier: the first slot a bot matches is its own. */
export function raiseSlot(book: Playbook, id: string): void {
  const i = book.slots.findIndex((s) => s.id === id);
  if (i > 0) [book.slots[i - 1], book.slots[i]] = [book.slots[i]!, book.slots[i - 1]!];
}
/** Removes a mechanic rule by id. */
export function removeRule(book: Playbook, id: string): void { book.mechanics = (book.mechanics ?? []).filter((m) => m.id !== id); }
