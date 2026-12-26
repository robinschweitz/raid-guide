// The combo trainer's review (stage T2, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The review"): an attempt read from the
// stream only. Agreement from the `clientCast` events (the advice at his own cast's ms, runner.ts), idle GCD time from the `advice` events
// (coach.ts), procs and kept-up auras from the rotation's data and the `aura` events, output and casts from `damage`, `heal`, `death` and
// `spell` events. Keyed by the rotation's entry ids, so a lesson can later read it (spec "Hooks for the lessons"). Pure.
// The measures' time bases and holders are ours (docs/superpowers/plans/2026-12-07-combo-trainer-t2.md, open question 3) [Fable, 7 Dec 2026].

import { eventsOf, type StreamEvent } from "./stream.ts";
import type { Hold, ResolvedEntry, ResolvedRotation } from "./rotation.ts";
import type { CastRefusal } from "./spells/castable.ts";
import { EFFECT, spellInfo } from "./spells/data.ts";
import { takesUnitTarget } from "./spells/cast.ts";
import { KITS } from "./character/specs.ts";

/** The attempt's span in world ms, both ends included. */
export interface ReviewSpan { from: number; to: number }
type Interval = readonly [number, number];

/** The attempt's start: the countdown's end, or the fight's first `combat` before it (a lab pulled during the countdown) [ours]. */
export function attemptSpan(events: readonly StreamEvent[], countdownEnd: number, to: number): ReviewSpan {
  const pulled = eventsOf(events, "combat").find((e) => e.on)?.t;
  return { from: Math.min(countdownEnd, pulled ?? Infinity), to };
}

const inSpan = (span: ReviewSpan, t: number): boolean => t >= span.from && t <= span.to;
const total = (list: readonly Interval[]): number => list.reduce((sum, [a, b]) => sum + Math.max(0, b - a), 0);
function intersect(a: readonly Interval[], b: readonly Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const [a0, a1] of a) for (const [b0, b1] of b) {
    const s = Math.max(a0, b0), e = Math.min(a1, b1);
    if (e > s) out.push([s, e]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

/** The fight's combat inside the span: the world's `combat` on and off events. */
export function combatIntervals(events: readonly StreamEvent[], span: ReviewSpan): Interval[] {
  const out: Interval[] = [];
  let on: number | null = null;
  for (const e of eventsOf(events, "combat")) {
    if (e.on && on === null) on = e.t;
    else if (!e.on && on !== null) { out.push([on, e.t]); on = null; }
  }
  if (on !== null) out.push([on, Infinity]);
  return intersect(out, [[span.from, span.to]]);
}

/** When the unit was alive: from each `resurrect` event (the first interval from the start) to the next `death` event. */
export function aliveIntervals(events: readonly StreamEvent[], unit: number): Interval[] {
  const out: Interval[] = [];
  let from: number | null = -Infinity;
  for (const e of events) {
    if (e.e === "death" && e.unit === unit && from !== null) { out.push([from, e.t]); from = null; }
    else if (e.e === "resurrect" && e.unit === unit && from === null) from = e.t;
  }
  if (from !== null) out.push([from, Infinity]);
  return out;
}
/** When the unit died for good by `to`: its last death without a resurrection after it (a Soulstone, Reincarnation, Rebirth), else never. */
const deathOf = (events: readonly StreamEvent[], unit: number, to: number): number => {
  const until = aliveIntervals(events, unit).filter(([a]) => a <= to).at(-1)![1];
  return until <= to ? until : Infinity;
};

/** An advised entry (or none, and why) and the spell he cast instead, how often; `off`: every entry of that spell is off. */
export interface Confusion { advised: string | null; hold?: Hold; spell: number; off: boolean; count: number }
export interface Agreement {
  /** His casts in the span of a spell an entry names (off entries too) [T2 plan Q4; Fable, 7 Dec 2026]. */
  casts: number;
  /** Of them, the advised spell. */
  agreed: number;
  /**
   * Of them, the advised spell at the advised target; by its spell alone for a self entry and for a spell that takes no unit target
   * (castable.ts planCast drops its target: cast.ts takesUnitTarget; Holy Shield, Divine Plea, Blood Tap at the aim).
   */
  exact: number;
  /** A healer's: of them, `fit` [Fable, 7 Dec 2026, Q3]; null when no cast carries `fit` (not a healer). */
  fit: number | null;
  /** What was advised and what he cast instead, most frequent first (first seen first among equals). */
  confusion: Confusion[];
  /** His casts of spells the rotation does not name (the playbook's taunts, interrupts, defensives), most frequent first. */
  others: { spell: number; count: number }[];
}

export function agreementOf(events: readonly StreamEvent[], unit: number, rotation: ResolvedRotation, span: ReviewSpan): Agreement {
  const named = new Set(rotation.entries.map((e) => e.spell));
  const entryOf = (id: string): ResolvedEntry => {
    const entry = rotation.entries.find((e) => e.id === id);
    if (!entry) throw new Error(`the review: the advice names entry "${id}", which the rotation "${rotation.spec}" does not have`);
    return entry;
  };
  const casts = eventsOf(events, "clientCast").filter((e) => e.unit === unit && inSpan(span, e.at));
  const confusion = new Map<string, Confusion>();
  const others = new Map<number, number>();
  let mine = 0, agreed = 0, exact = 0, fit: number | null = null;
  for (const c of casts) {
    if (!named.has(c.spell)) { others.set(c.spell, (others.get(c.spell) ?? 0) + 1); continue; }
    mine++;
    if (c.fit !== undefined) fit = (fit ?? 0) + (c.fit ? 1 : 0);
    if (c.advised.entry !== null && c.advised.spell === c.spell) {
      agreed++;
      if (entryOf(c.advised.entry).target === "self" || !takesUnitTarget(spellInfo(c.spell)) || c.advised.target === c.target) exact++;
      continue;
    }
    const key = `${c.advised.entry ?? `hold:${c.advised.hold ?? ""}`}>${c.spell}`;
    const known = confusion.get(key);
    if (known) known.count++;
    else confusion.set(key, { advised: c.advised.entry, ...(c.advised.hold ? { hold: c.advised.hold } : {}), spell: c.spell, off: rotation.entries.filter((e) => e.spell === c.spell).every((e) => e.off), count: 1 });
  }
  return {
    casts: mine, agreed, exact, fit,
    confusion: [...confusion.values()].sort((a, b) => b.count - a.count),
    others: [...others].map(([spell, count]) => ({ spell, count })).sort((a, b) => b.count - a.count),
  };
}

/** The server's refusals of his casts (`castFailed`) in the span, by spell, reason and result; the client's own are not in the stream [T2 plan Q2; Fable, 7 Dec 2026: the client's figure cannot be recomputed from the stream until the human-requests stage]. */
export interface ServerRefusal { spell: number; reason: CastRefusal; result?: string; count: number }
export function serverRefusalsOf(events: readonly StreamEvent[], unit: number, span: ReviewSpan): ServerRefusal[] {
  const out = new Map<string, ServerRefusal>();
  for (const e of eventsOf(events, "castFailed")) {
    if (e.unit !== unit || !inSpan(span, e.t)) continue;
    const key = JSON.stringify([e.spell, e.reason, e.result ?? null]);
    const known = out.get(key);
    if (known) known.count++;
    else out.set(key, { spell: e.spell, reason: e.reason, ...(e.result !== undefined ? { result: e.result } : {}), count: 1 });
  }
  return [...out.values()].sort((a, b) => b.count - a.count);
}

/**
 * Idle GCD time (spec "The review" 2): in combat while alive, from an `advice` event that says free with a cast `now` until the next
 * `advice` event or his next cast's ms, whichever comes first. At step resolution (50 ms) [I]: it includes his reaction after each GCD.
 * `combatMs`: the time in combat while alive in the span.
 */
export interface Idle { ms: number; combatMs: number }
export function idleOf(events: readonly StreamEvent[], unit: number, span: ReviewSpan): Idle {
  const live = intersect(combatIntervals(events, span), aliveIntervals(events, unit));
  const advice = eventsOf(events, "advice").filter((e) => e.unit === unit);
  const casts = eventsOf(events, "clientCast").filter((e) => e.unit === unit).map((e) => e.at);
  const idle: Interval[] = [];
  advice.forEach((a, i) => {
    if (a.locked || !a.now) return;
    const end = Math.min(advice[i + 1]?.at ?? Infinity, casts.find((at) => at >= a.at) ?? Infinity);
    if (end > a.at) idle.push([a.at, end]);
  });
  return { ms: total(intersect(idle, live)), combatMs: total(live) };
}

/** When `aura` was up on `holder` (from `source`; null: any source), from its `aura` events: an `on` while up (a refresh, a stack) changes nothing. */
function upIntervals(events: readonly StreamEvent[], holder: number, aura: number, source: number | null): Interval[] {
  const out: Interval[] = [];
  let since: number | null = null;
  for (const e of eventsOf(events, "aura")) {
    if (e.unit !== holder || e.spell !== aura || (source !== null && e.source !== source)) continue;
    if (e.on && since === null) since = e.t;
    else if (!e.on && since !== null) { out.push([since, e.t]); since = null; }
  }
  if (since !== null) out.push([since, Infinity]);
  return out;
}

/**
 * A proc the rotation waits for (spec "The review" 3): the aura of a `buff … up: true` or `stacksAtLeast` condition (Clearcasting →
 * Lifebloom, Nature's Swiftness → Healing Touch, Inner Focus → Divine Hymn), or a cast spell's CasterAuraSpell (Rune Strike's window 56817,
 * a server-only aura whose `aura` events the engine still emits), and the entry that spends it. Off entries wait for nothing.
 */
export interface ProcDef { aura: number; entry: string; spell: number }
export function procList(rotation: ResolvedRotation): ProcDef[] {
  const out: ProcDef[] = [];
  const add = (p: ProcDef): void => { if (!out.some((o) => o.aura === p.aura && o.spell === p.spell)) out.push(p); };
  for (const e of rotation.entries) {
    if (e.off) continue;
    for (const c of e.when) if ((c.kind === "buffUp" && c.arg === true) || c.kind === "buffStacksAtLeast") add({ aura: c.spell, entry: e.id, spell: e.spell });
    const window = spellInfo(e.spell).cast.casterAuraSpell ?? 0;
    if (window !== 0) add({ aura: window, entry: e.id, spell: e.spell });
  }
  return out;
}

/**
 * Each proc's windows on him that opened in the span (his `aura` events for it, any source): used if a cast of the entry's spell began
 * inside it, its end included (the cast that spends it ends it at the same ms). An unused window still open at the span's end is not
 * counted. Expiry and use by another spell are not told apart [simplified, spec].
 */
export interface ProcResult extends ProcDef { windows: number; used: number }
export function procsOf(events: readonly StreamEvent[], unit: number, rotation: ResolvedRotation, span: ReviewSpan): ProcResult[] {
  const casts = eventsOf(events, "clientCast").filter((e) => e.unit === unit);
  return procList(rotation).map((p) => {
    let windows = 0, used = 0;
    for (const [a, b] of upIntervals(events, unit, p.aura, null)) {
      if (!inSpan(span, a)) continue;
      const hit = casts.some((c) => c.spell === p.spell && c.at >= a && c.at <= b);
      if (b === Infinity && !hit) continue;
      windows++;
      if (hit) used++;
    }
    return { ...p, windows, used };
  });
}

/** Whose aura it is: the aim's (the fight's boss), his own, the main tank's [T2 plan Q3; Fable, 7 Dec 2026]. */
export type Holder = "aim" | "self" | "mainTank";
export interface KeptUpDef { aura: number; holder: Holder }
/** EffectImplicitTargetA TARGET_UNIT_CASTER (SharedDefines.h Targets 1). */
const TARGET_UNIT_CASTER = 1;
const KEEPS = new Set(["debuffRemainsBelow", "buffRemainsBelow", "hotRemainsBelow", "hotStacksBelow", "anyDebuffRemainsBelow", "anyDebuffStacksBelow"]);
/** Whether the spell's own cast applies `aura`: its APPLY_AURA (the spell is the aura) or a TRIGGER_SPELL of it (Icy Touch → Frost Fever 55095). */
const applies = (spell: number, aura: number): boolean =>
  spellInfo(spell).effects.some((x) => (x.effect === EFFECT.APPLY_AURA && spell === aura) || (x.effect === EFFECT.TRIGGER_SPELL && x.trigger === aura));

/**
 * The auras the rotation keeps up (spec "The review" 4), in entry order, from entries at the aim, himself or the main tank (not off):
 * (a) a condition that wants the aura (re)applied (`up: false`, `remainsBelow`, `stacksBelow`) whose entry's own cast applies it; a buff is
 * his own, a debuff or HoT the entry target's;
 * (b) the entry's own aura when its duration (positive: −1 is "until used") covers its cooldown; an aim entry whose every APPLY_AURA lands
 * on the caster counts as a self entry (Holy Shield) [T2 plan Q1; Fable, 7 Dec 2026].
 * Prayer of Mending has no APPLY_AURA of its own and falls out by its data.
 */
export function keptUpList(rotation: ResolvedRotation): KeptUpDef[] {
  const out: KeptUpDef[] = [];
  const add = (d: KeptUpDef): void => { if (!out.some((o) => o.aura === d.aura && o.holder === d.holder)) out.push(d); };
  for (const e of rotation.entries) {
    if (e.off || (e.target !== "aim" && e.target !== "self" && e.target !== "mainTank")) continue;
    for (const c of e.when) {
      const wants = ((c.kind === "debuffUp" || c.kind === "buffUp" || c.kind === "hotUp" || c.kind === "anyDebuffUp") && c.arg === false) || KEEPS.has(c.kind);
      if (wants && applies(e.spell, c.spell)) add({ aura: c.spell, holder: c.kind.startsWith("buff") ? "self" : e.target });
    }
    const info = spellInfo(e.spell);
    const auras = info.effects.filter((x) => x.effect === EFFECT.APPLY_AURA);
    const onCaster = auras.length > 0 && auras.every((x) => x.target === TARGET_UNIT_CASTER);
    const holder: Holder | null = e.target === "mainTank" ? "mainTank" : e.target === "self" || onCaster ? "self" : null;
    const cooldown = Math.max(info.cast.recovery, info.cast.categoryRecovery);
    if (holder && auras.length > 0 && info.cast.duration > 0 && info.cast.duration >= cooldown) add({ aura: e.spell, holder });
  }
  return out;
}

/** The units that hold each kind of aura: the fight's boss (the first unit spawned with kind `boss`), him, the main tank [T2 plan Q3; Fable, 7 Dec 2026]. */
export interface Holders { aim: number | null; self: number; mainTank: number | null }
export const holdersOf = (events: readonly StreamEvent[], unit: number, mainTank: number | null): Holders =>
  ({ aim: eventsOf(events, "spawn").find((e) => e.kind === "boss")?.unit ?? null, self: unit, mainTank });

/**
 * Each kept-up aura's uptime (his own, `aura` events with his `source`, on its holder) as a share of the combat time in the span, and its
 * lapses: each time it went down in combat and was not up again at that ms [ours].
 */
export interface KeptUpResult extends KeptUpDef { uptime: number; lapses: number }
export function keptUpOf(events: readonly StreamEvent[], unit: number, defs: readonly KeptUpDef[], holders: Holders, span: ReviewSpan): KeptUpResult[] {
  const combat = combatIntervals(events, span);
  const combatMs = total(combat);
  return defs.map((d) => {
    const holder = holders[d.holder];
    if (holder === null) return { ...d, uptime: 0, lapses: 0 };
    const up = intersect(upIntervals(events, holder, d.aura, unit), combat);
    let lapses = 0;
    up.forEach(([, end], i) => {
      const inside = combat.some(([a, b]) => end > a && end < b);
      if (inside && (up[i + 1]?.[0] ?? Infinity) > end) lapses++;
    });
    return { ...d, uptime: combatMs > 0 ? total(up) / combatMs : 0, lapses };
  });
}

/** How the fight ended by the span's end: the boss (a unit spawned with kind `boss`) died, every player died, or neither. */
export function resultOf(events: readonly StreamEvent[], span: ReviewSpan): "boss" | "raid" | null {
  const spawned = eventsOf(events, "spawn");
  const dead = new Set(eventsOf(events, "death").filter((e) => e.t <= span.to).map((e) => e.unit));
  if (spawned.some((e) => e.kind === "boss" && dead.has(e.unit))) return "boss";
  const players = spawned.filter((e) => e.kind === "player");
  return players.length > 0 && players.every((e) => dead.has(e.unit)) ? "raid" : null;
}

/**
 * His output in the span (spec "The review" 5) [T2 plan Q3; Fable, 7 Dec 2026]: damage done to enemies (targets spawned as neither `player` nor `pet`),
 * effective healing (the heal events' `amount`, which is the gain: spells/heal.ts l.279) and the overheal, damage taken, his deaths, the fight's result, and his casts of his kit's
 * spells (specs.ts KITS; `spell` events), most first. Per second or minute of `combatMs` (combat inside the span) in the words.
 */
export interface Output {
  combatMs: number; damage: number; healing: number; overheal: number; taken: number; deaths: number;
  result: "boss" | "raid" | null;
  casts: { spell: number; count: number }[];
}
export function outputOf(events: readonly StreamEvent[], unit: number, spec: string, span: ReviewSpan, ended: Output["result"] = resultOf(events, span)): Output {
  const kit = KITS[spec];
  if (!kit) throw new Error(`the review: no kit for ${spec} (specs.ts KITS)`);
  const kinds = new Map(eventsOf(events, "spawn").map((e) => [e.unit, e.kind]));
  const enemy = (id: number): boolean => { const kind = kinds.get(id); return kind !== undefined && kind !== "player" && kind !== "pet"; };
  let damage = 0, taken = 0, healing = 0, overheal = 0;
  for (const e of eventsOf(events, "damage")) {
    if (!inSpan(span, e.t)) continue;
    if (e.source === unit && enemy(e.unit)) damage += e.amount;
    if (e.unit === unit) taken += e.amount;
  }
  // The heal event's amount is already the gain (spells/heal.ts l.279: `amount: gain`, `overheal: heal − gain`): the effective healing.
  for (const e of eventsOf(events, "heal")) if (e.source === unit && inSpan(span, e.t)) { healing += e.amount; overheal += e.overheal ?? 0; }
  const casts = new Map<number, number>();
  for (const e of eventsOf(events, "spell")) if (e.unit === unit && inSpan(span, e.t) && kit.includes(e.spell)) casts.set(e.spell, (casts.get(e.spell) ?? 0) + 1);
  return {
    combatMs: total(combatIntervals(events, span)), damage, healing, overheal, taken,
    deaths: eventsOf(events, "death").filter((e) => e.unit === unit && inSpan(span, e.t)).length,
    result: ended,
    casts: [...casts].map(([spell, count]) => ({ spell, count })).sort((a, b) => b.count - a.count),
  };
}

/** What the review needs beside the stream: his unit and spec, his advisor's rotation, the span, the run's main tank at its end. */
export interface ReviewInput { unit: number; spec: string; rotation: ResolvedRotation; span: ReviewSpan; mainTank: number | null;
  /** How the fight ended (world.ts fightOver): Valithria is healed, the Lich King dies only at his ending's close; without it the deaths in the span decide. */
  ended?: Output["result"] }
/**
 * The review of one attempt (spec "The review" 1–5; "not exercised here" is T3's). `name`: his unit's, from its `spawn` event. `died`: when
 * he died in the span and stayed dead, else null: the words say so plainly, with its time, beside every figure his death shortens (uptime, output, idle
 * time) [Fable, 7 Dec 2026, Q3 (a)].
 */
export interface Review {
  unit: number; name: string; spec: string; span: ReviewSpan; died: number | null;
  agreement: Agreement; refusals: ServerRefusal[]; idle: Idle; procs: ProcResult[]; keptUp: KeptUpResult[]; output: Output;
}
export function reviewOf(events: readonly StreamEvent[], input: ReviewInput): Review {
  const { unit, spec, rotation, span } = input;
  const name = eventsOf(events, "spawn").find((e) => e.unit === unit)?.name;
  if (name === undefined) throw new Error(`the review: unit ${unit} never spawned in this stream`);
  const death = deathOf(events, unit, span.to);
  return {
    unit, name, spec, span, died: inSpan(span, death) ? death : null,
    agreement: agreementOf(events, unit, rotation, span),
    refusals: serverRefusalsOf(events, unit, span),
    idle: idleOf(events, unit, span),
    procs: procsOf(events, unit, rotation, span),
    keptUp: keptUpOf(events, unit, keptUpList(rotation), holdersOf(events, unit, input.mainTank), span),
    output: outputOf(events, unit, spec, span, input.ended),
  };
}
