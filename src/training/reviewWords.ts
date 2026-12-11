// The combo trainer's review in words (stage T2, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The review"): the panel's
// blocks as text cells in the reader's language. Our labels (enGB and deDE, docs/BROWSER-TEXT.md); spell names from the page (Spell.dbc);
// the conditions, holds and entry targets in the tactics editor's words (tactics/labels.ts); the refusals in the client's own
// (GlobalStrings: actionBar.ts serverError for the server's, the client's keys as inputs.ts gives them). Pure: Review.ts draws it.

import type { ClientLocale } from "../locale/ClientLocale.ts";
import { LABELS as TACTICS_LABELS } from "../tactics/labels.ts";
import { condText, holdText, targetText } from "../tactics/rotationWords.ts";
import type { ResolvedRotation } from "../engine/rotation.ts";
import type { Confusion, Output, Review } from "../engine/review.ts";
import type { BotBaseline } from "../engine/baseline.ts";
import { serverError } from "./actionBar.ts";

export interface ReviewWords {
  title: string; endAttempt: string; again: string; newSeed: string;
  decisions: string; agreement: string; fit: string; exact: string; ofCasts: string; noCasts: string; nothingAdvised: string; offEntry: string; others: string; refused: string;
  idle: string; idleValue: string;
  procs: string; procValue: string; noProcs: string;
  keptUp: string; you: string; botColumn: string; lapses: string; noKeptUp: string;
  output: string; damage: string; healing: string; overheal: string; taken: string; deaths: string; result: string; resultBoss: string; resultRaid: string; resultNone: string;
  casts: string; divergence: string; computing: string; failed: string;
  /** His death beside each figure it shortens [Fable, 7 Dec 2026, Q3 (a)]. */
  died: string;
}
export const REVIEW_WORDS: Readonly<Record<ClientLocale, ReviewWords>> = {
  enGB: {
    title: "Review of the attempt", endAttempt: "End attempt", again: "Again, same seed", newSeed: "New seed",
    decisions: "Decisions", agreement: "Advised button pressed", fit: "Fits the advice (spell and target)", exact: "Exactly the advised target",
    ofCasts: "{pct} % ({n} of {total} casts)", noCasts: "no casts of the rotation", nothingAdvised: "nothing advised", offEntry: "off in the rotation",
    others: "Other casts (not in the rotation)", refused: "Presses refused: {n}, mostly {reason}",
    idle: "Idle global cooldown", idleValue: "{seconds} s ({pct} % of the fight)",
    procs: "Procs", procValue: "{used} of {windows} used", noProcs: "this rotation waits for no proc",
    keptUp: "Kept up", you: "You", botColumn: "{name} as a bot", lapses: "lapses: {n}", noKeptUp: "this rotation keeps no aura up",
    output: "Per second of the fight", damage: "Damage", healing: "Effective healing", overheal: "Overheal", taken: "Damage taken", deaths: "Deaths",
    result: "Result", resultBoss: "boss defeated", resultRaid: "raid defeated", resultNone: "not decided",
    casts: "Casts per minute",
    divergence: "Your fight parts from the bot's at your first different action: totals per attempt are compared, never moment by moment.",
    computing: "the bot's run is being computed …", failed: "the bot's run failed: {error}",
    died: "You died {seconds} s into the attempt: this figure ends there.",
  },
  deDE: {
    title: "Auswertung des Versuchs", endAttempt: "Versuch beenden", again: "Nochmal, gleicher Seed", newSeed: "Neuer Seed",
    decisions: "Entscheidungen", agreement: "Empfohlene Taste gedrückt", fit: "Passt zur Empfehlung (Zauber und Ziel)", exact: "Genau das empfohlene Ziel",
    ofCasts: "{pct} % ({n} von {total} Zaubern)", noCasts: "keine Zauber der Rotation", nothingAdvised: "nichts empfohlen", offEntry: "in der Rotation aus",
    others: "Andere Zauber (nicht in der Rotation)", refused: "Abgelehnte Tastendrücke: {n}, meist {reason}",
    idle: "Ungenutzte globale Abklingzeit", idleValue: "{seconds} s ({pct} % des Kampfes)",
    procs: "Procs", procValue: "{used} von {windows} genutzt", noProcs: "diese Rotation wartet auf keinen Proc",
    keptUp: "Aufrechterhalten", you: "Du", botColumn: "{name} als Bot", lapses: "Lücken: {n}", noKeptUp: "diese Rotation hält keine Aura aufrecht",
    output: "Pro Sekunde des Kampfes", damage: "Schaden", healing: "Effektive Heilung", overheal: "Überheilung", taken: "Erlittener Schaden", deaths: "Tode",
    result: "Ergebnis", resultBoss: "Boss besiegt", resultRaid: "Schlachtzug besiegt", resultNone: "nicht entschieden",
    casts: "Zauber pro Minute",
    divergence: "Dein Kampf trennt sich von dem des Bots bei deiner ersten anderen Aktion: verglichen werden die Summen des Versuchs, nie Moment für Moment.",
    computing: "der Lauf des Bots wird berechnet …", failed: "der Lauf des Bots ist fehlgeschlagen: {error}",
    died: "Du bist nach {seconds} s des Versuchs gestorben: diese Zahl endet dort.",
  },
};

/** A table cell: its text and, for a spell, the spell whose Spell.dbc icon goes before it. */
export interface Cell { text: string; spell?: number }
export interface Block { title: string; lines: string[]; head?: Cell[]; rows: Cell[][] }
export interface ReviewModel { title: string; blocks: Block[] }
export type BaselineState = { state: "computing" } | { state: "failed"; error: string } | { state: "done"; baseline: BotBaseline };
/** The page's names: a spell's from Spell.dbc, a GlobalStrings key's text (actionBar.ts errorText). */
export interface ReviewNames { spell(id: number): string; error(key: string): string }

function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = values[key];
    if (value === undefined) throw new Error(`review words: no value for {${key}} in "${text}"`);
    return value;
  });
}

/**
 * The review as six blocks (decisions, idle, procs, kept up, output, casts per minute), the bot's column from `bot` ("…" while computed).
 * `clientRefusals`: the client's own refusals by GlobalStrings key, counted beside the stream [T2 plan Q2; Fable, 7 Dec 2026]: that figure
 * cannot be recomputed from the stream until the human-requests stage. His death is said plainly, with its time into the attempt, beside
 * every figure it shortens: idle time, the kept-up auras' uptime, the output [Fable, 7 Dec 2026, Q3 (a)].
 */
export function reviewModel(locale: ClientLocale, review: Review, rotation: ResolvedRotation, bot: BaselineState, clientRefusals: ReadonlyMap<string, number>, names: ReviewNames): ReviewModel {
  const l = TACTICS_LABELS[locale], w = REVIEW_WORDS[locale];
  const format = new Intl.NumberFormat(locale === "deDE" ? "de-DE" : "en-GB", { maximumFractionDigits: 0 });
  const format1 = new Intl.NumberFormat(locale === "deDE" ? "de-DE" : "en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const done = bot.state === "done" ? bot.baseline : null;
  const role = review.spec.split(":")[1];
  const head: Cell[] = [{ text: "" }, { text: w.you }, { text: fill(w.botColumn, { name: review.name }) }];
  const pending: Cell = { text: "…" };
  const died = review.died === null ? [] : [fill(w.died, { seconds: format1.format((review.died - review.span.from) / 1000) })];

  // Decisions (spec "The review" 1).
  const a = review.agreement;
  const share = (k: number) => fill(w.ofCasts, { pct: format.format(a.casts > 0 ? (100 * k) / a.casts : 0), n: String(k), total: String(a.casts) });
  const lines = a.casts === 0 ? [w.noCasts] : a.fit !== null ? [`${w.fit}: ${share(a.fit)}`, `${w.exact}: ${share(a.exact)}`] : [`${w.agreement}: ${share(a.agreed)}`];
  if (a.others.length) lines.push(`${w.others}: ${a.others.map((o) => `${names.spell(o.spell)} ${o.count}×`).join(", ")}`);
  const refused = new Map(clientRefusals);
  for (const r of review.refusals) { const key = serverError(r.reason, r.spell, r.result); refused.set(key, (refused.get(key) ?? 0) + r.count); }
  const refusedTotal = [...refused.values()].reduce((sum, n) => sum + n, 0);
  if (refusedTotal > 0) lines.push(fill(w.refused, { n: String(refusedTotal), reason: names.error([...refused].sort((x, y) => y[1] - x[1])[0]![0]) }));
  const advisedCell = (c: Confusion): Cell => {
    if (c.advised === null) return { text: c.hold ? holdText(l, c.hold) : w.nothingAdvised };
    const entry = rotation.entries.find((e) => e.id === c.advised);
    if (!entry) throw new Error(`review words: the rotation "${rotation.spec}" has no entry "${c.advised}"`);
    const why = entry.when.map((cond) => condText(l, cond, names.spell)).join(` ${l.rotation.and} `);
    return { text: why ? `${names.spell(entry.spell)} — ${why}` : names.spell(entry.spell), spell: entry.spell };
  };
  const decisions: Block = {
    title: w.decisions, lines,
    rows: a.confusion.slice(0, 5).map((c) => [advisedCell(c), { text: `→ ${names.spell(c.spell)}${c.off ? ` (${w.offEntry})` : ""}`, spell: c.spell }, { text: `${c.count}×` }]),
  };

  // Idle (2).
  const idle: Block = { title: w.idle, rows: [], lines: [fill(w.idleValue, { seconds: format1.format(review.idle.ms / 1000), pct: format.format(review.idle.combatMs > 0 ? (100 * review.idle.ms) / review.idle.combatMs : 0) }), ...died] };

  // Procs (3): the aura's condition in the tactics editor's words (a server-only window reads as its client spell being usable).
  const procs: Block = {
    title: w.procs, lines: review.procs.length ? [] : [w.noProcs],
    rows: review.procs.map((p) => [
      { text: `${condText(l, { kind: "buffUp", spell: p.aura, arg: true }, names.spell)} → ${names.spell(p.spell)}`, spell: p.spell },
      { text: fill(w.procValue, { used: String(p.used), windows: String(p.windows) }) },
    ]),
  };

  // Kept up (4).
  const percent = (x: number) => `${format.format(x * 100)} %`;
  const kept: Block = {
    title: w.keptUp, lines: review.keptUp.length ? died : [w.noKeptUp], head,
    rows: review.keptUp.map((k) => {
      const theirs = done?.keptUp.find((b) => b.aura === k.aura && b.holder === k.holder);
      return [{ text: `${names.spell(k.aura)} — ${targetText(l, k.holder)}`, spell: k.aura }, { text: `${percent(k.uptime)} (${fill(w.lapses, { n: String(k.lapses) })})` }, theirs ? { text: percent(theirs.uptime) } : pending];
    }),
  };

  // Output (5), by role: damage for all but healers, healing and overheal for healers, damage taken for tanks.
  const perSecond = (o: Output, v: number) => format.format(o.combatMs > 0 ? v / (o.combatMs / 1000) : 0);
  const measures: [string, (o: Output) => string][] = [
    ...(role !== "healer" ? [[w.damage, (o: Output) => perSecond(o, o.damage)] as [string, (o: Output) => string]] : []),
    ...(role === "healer" ? [
      [w.healing, (o: Output) => perSecond(o, o.healing)] as [string, (o: Output) => string],
      [w.overheal, (o: Output) => percent(o.healing + o.overheal > 0 ? o.overheal / (o.healing + o.overheal) : 0)] as [string, (o: Output) => string],
    ] : []),
    ...(role === "tank" ? [[w.taken, (o: Output) => perSecond(o, o.taken)] as [string, (o: Output) => string]] : []),
    [w.deaths, (o) => String(o.deaths)],
    [w.result, (o) => (o.result === "boss" ? w.resultBoss : o.result === "raid" ? w.resultRaid : w.resultNone)],
  ];
  const out: Block = {
    title: w.output, head,
    lines: [w.divergence, ...(bot.state === "computing" ? [w.computing] : bot.state === "failed" ? [fill(w.failed, { error: bot.error })] : []), ...died],
    rows: measures.map(([label, of]) => [{ text: label }, { text: of(review.output) }, done ? { text: of(done.output) } : pending]),
  };

  // Casts per minute (5), his and the bot's spells, his most cast first.
  const perMinute = (o: Output, spell: number) => format1.format(o.combatMs > 0 ? (o.casts.find((c) => c.spell === spell)?.count ?? 0) / (o.combatMs / 60000) : 0);
  const spells = [...new Set([...review.output.casts.map((c) => c.spell), ...(done?.output.casts.map((c) => c.spell) ?? [])])];
  const casts: Block = {
    title: w.casts, lines: [], head,
    rows: spells.map((spell) => [{ text: names.spell(spell), spell }, { text: perMinute(review.output, spell) }, done ? { text: perMinute(done.output, spell) } : pending]),
  };
  return { title: w.title, blocks: [decisions, idle, procs, kept, out, casts] };
}
