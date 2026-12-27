// The editor's words for an own rule (ownRules.ts): one sentence instead of a form, and the moment of the fight it belongs to, by which
// the left column groups the orders. Nothing here changes the playbook's format: a rule without the owner's name is named by its sentence.

import type { BossModule } from "../engine/boss.ts";
import type { OwnRule, Phase, Placement, Playbook, RuleAction, RuleCondition } from "../engine/playbook.ts";
import type { Frame, FrameOrder } from "../engine/recording.ts";
import type { RaidSize } from "../engine/raid.ts";
import type { Labels } from "./labels.ts";
import type { Outcome } from "./Editor.ts";

/** What the sentences need: the labels and the names of what a rule mentions. */
export interface OrderNames {
  l: Labels;
  /** A spell of the boss module by its name there. */
  bossSpell(name: string): string;
  spell(id: number): string;
  unit(kind: string): string;
  timer(key: string): string;
  counter(key: string): string;
  stage(id: string): string;
  slot(id: string): string;
  num(value: number): string;
}

const fill = (template: string, values: Record<string, string>): string => template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? `{${key}}`);

/** A value's bounds in words: "from 2", "below 5", "2 to 5"; neither: "any". */
function bounds(n: OrderNames, low: number | undefined, high: number | undefined): string {
  const w = n.l.board.bounds;
  if (low !== undefined && high !== undefined) return fill(w.between, { low: n.num(low), high: n.num(high) });
  if (low !== undefined) return fill(w.from, { low: n.num(low) });
  return high !== undefined ? fill(w.below, { high: n.num(high) }) : w.any;
}

/** One condition as a part of the sentence. */
export function conditionText(n: OrderNames, c: RuleCondition): string {
  const w = n.l.board.conditions;
  const many = (count: number | undefined) => (count !== undefined && count > 1 ? `${n.num(count)}× ` : "");
  switch (c.if) {
    case "bossCasting": return fill(w.bossCasting, { spell: n.bossSpell(c.spell) });
    case "bossAura": return fill(w.bossAura, { spell: n.bossSpell(c.spell) });
    case "selfAura": return `${fill(w.selfAura, { spell: n.bossSpell(c.spell) })}${c.atLeast !== undefined ? ` (${fill(w.stacks, { n: n.num(c.atLeast) })})` : ""}`;
    case "raidAura": return fill((c.atLeast ?? 1) > 1 ? w.raidAura : w.raidAuraOne, { n: n.num(c.atLeast ?? 1), spell: n.bossSpell(c.spell) });
    case "bossHp": return fill(w.bossHp, { bounds: bounds(n, c.atLeast, c.below) });
    case "bossPower": return fill(w.bossPower, { bounds: bounds(n, c.atLeast, c.below) });
    case "timer": return fill(w.timer, { timer: n.timer(c.timer), n: n.num(c.within) });
    case "alive": return `${many(c.atLeast)}${fill(c.within === undefined ? w.alive : w.aliveNear, { unit: n.unit(c.unit), n: n.num(c.within ?? 0) })}`;
    case "selfHp": return fill(w.selfHp, { n: n.num(c.below) });
    case "bossTargetHp": return fill(w.bossTargetHp, { n: n.num(c.below) });
    case "healerMana": return fill(w.healerMana, { n: n.num(c.below) });
    case "bossTarget": return fill(w.bossTarget, { who: n.l.own.victims[c.who] });
    case "fightTime": return fill(w.fightTime, { bounds: bounds(n, c.from, c.to) });
    case "stage": return n.stage(c.stage);
    case "counter": return fill(w.counter, { counter: n.counter(c.counter), bounds: bounds(n, c.atLeast, c.below) });
  }
}

/** Whom a cast rule's spell goes at. */
export function castAtText(n: OrderNames, at: string): string {
  const o = n.l.own, [kind, rest] = [at.slice(0, at.indexOf(":")), at.slice(at.indexOf(":") + 1)];
  if (!at.includes(":")) return o.castAtKinds[at as keyof typeof o.castAtKinds];
  if (kind === "slot") return n.slot(rest);
  if (kind === "aura") return o.castAtAura.replace("{spell}", n.bossSpell(rest));
  return (kind === "loose" ? o.castAtLoose : o.castAtUnit).replace("{unit}", n.unit(rest));
}

/** What the rule's groups do. */
export function actionText(n: OrderNames, act: RuleAction): string {
  const w = n.l.board.actions;
  if ("move" in act) {
    const p = act.move;
    if (p.mode === "spread") return fill(w.spread, { n: n.num(p.radius ?? 0) });
    return p.mode === "boss" ? fill(w.boss, { n: n.num(p.distance ?? 0) }) : p.mode === "each" ? w.each : p.mode === "stay" ? w.stay : w.fixed;
  }
  if ("target" in act) return act.target.length ? fill(w.target, { units: act.target.map((k) => n.unit(k)).join(", ") }) : w.targetNone;
  if ("rest" in act) return w.rest;
  const spell = "hold" in act ? act.hold : act.cast;
  if (spell === 0) return n.l.own.pickSpell;
  return "hold" in act ? fill(w.hold, { spell: n.spell(spell) }) : fill(act.at === "self" ? w.castSelf : w.cast, { spell: n.spell(spell), at: castAtText(n, act.at) });
}

/** The rule's conditions in one line; none: the whole fight. */
export function whenText(n: OrderNames, rule: Pick<OwnRule, "when" | "match">): string {
  const w = n.l.board;
  return rule.when.length ? rule.when.map((c) => conditionText(n, c)).join(rule.match === "any" ? ` ${w.or} ` : ` ${w.and} `) : w.always;
}

/** Where the board shows a rule: the first of its conditions that names a moment, a stage before anything else. */
export interface Moment { key: string; stage?: string; spell?: string; unit?: string }

const LOW: readonly RuleCondition["if"][] = ["selfHp", "bossTargetHp", "healerMana"];

export function momentOf(rule: Pick<OwnRule, "when" | "match">): Moment {
  const stage = rule.match === "any" ? undefined : rule.when.find((c) => c.if === "stage");
  const c = stage ?? rule.when.find((each) => !LOW.includes(each.if)) ?? rule.when[0];
  if (!c) return { key: "always" };
  switch (c.if) {
    case "stage": return { key: `stage:${c.stage}`, stage: c.stage };
    case "bossCasting": case "bossAura": case "selfAura": case "raidAura": return { key: `spell:${c.spell}`, spell: c.spell };
    case "alive": return { key: `unit:${c.unit}`, unit: c.unit };
    case "timer": return { key: `timer:${c.timer}` };
    case "counter": return { key: `counter:${c.counter}` };
    case "selfHp": case "bossTargetHp": case "healerMana": return { key: "low" };
    default: return { key: c.if };
  }
}

export function momentText(n: OrderNames, m: Moment): string {
  const w = n.l.board, rest = m.key.slice(m.key.indexOf(":") + 1);
  if (m.stage !== undefined) return n.stage(m.stage);
  if (m.spell !== undefined) return n.bossSpell(m.spell);
  if (m.unit !== undefined) return n.unit(m.unit);
  if (m.key.startsWith("timer:")) return fill(w.timerSoon, { timer: n.timer(rest) });
  if (m.key.startsWith("counter:")) return n.counter(rest);
  return w.moments[m.key as keyof typeof w.moments];
}

export const ruleIn = (rule: Pick<OwnRule, "difficulty" | "size">, heroic: boolean, size: RaidSize): boolean =>
  (!rule.difficulty || (rule.difficulty === "heroic") === heroic) && (rule.size === undefined || rule.size === size);

export interface MomentGroup<B = never> { moment: Moment; rules: OwnRule[]; built: B[] }

/**
 * The stages by time: before the pull, the pull, then in the order a run came to them (`met`), then those it never met, from the back:
 * the playbook lists them by precedence, the fight's last phase before its first.
 */
export function byTime<T extends Pick<Phase, "id" | "when">>(phases: readonly T[], met: readonly string[]): T[] {
  const at = (p: T) => { const i = met.indexOf(p.id); return p.when === "countdown" ? -2 : p.when === "pull" ? -1 : i < 0 ? met.length : i; };
  return [...phases].reverse().sort((a, b) => at(a) - at(b));
}

/**
 * The board: every stage of this mode (with or without orders of its own) as the fight comes to them (`met`), then the other moments as the
 * rules first name them, the whole fight first. In a group the rules keep the playbook's order (the first moving rule wins); after them comes what
 * the engine brings along (`built`, builtins.ts), chosen by the caller.
 */
export function boardOf<B = never>(book: Playbook, heroic: boolean, size: RaidSize, search = "", text: (rule: OwnRule) => string = () => "", met: readonly string[] = [], built: readonly { moment: Moment; item: B }[] = []): MomentGroup<B>[] {
  const groups = new Map<string, MomentGroup<B>>([["always", { moment: { key: "always" }, rules: [], built: [] }]]);
  for (const p of byTime(book.phases, met)) if (!p.difficulty || (p.difficulty === "heroic") === heroic) groups.set(`stage:${p.id}`, { moment: { key: `stage:${p.id}`, stage: p.id }, rules: [], built: [] });
  const wanted = search.trim().toLowerCase();
  for (const rule of book.rules ?? []) {
    if (!ruleIn(rule, heroic, size) || (wanted && !text(rule).toLowerCase().includes(wanted))) continue;
    const moment = momentOf(rule);
    const group = groups.get(moment.key) ?? { moment, rules: [], built: [] };
    group.rules.push(rule);
    groups.set(moment.key, group);
  }
  for (const { moment, item } of built) {
    const group = groups.get(moment.key) ?? { moment, rules: [], built: [] };
    group.built.push(item);
    groups.set(moment.key, group);
  }
  return [...groups.values()].filter((g) => g.rules.length > 0 || g.built.length > 0 || (!wanted && g.moment.stage !== undefined));
}

/** The conditions a spell of the boss offers, the likeliest first: a cast of his, a debuff on the players (his HUD's), else his own aura. */
export function spellConditions(module: Pick<BossModule, "spells" | "show">, name: string): RuleCondition[] {
  const id = module.spells[name]!;
  const kinds = module.show.casts.includes(id) ? ["bossCasting", "bossAura", "selfAura", "raidAura"] : module.show.hud.includes(id) ? ["selfAura", "raidAura", "bossAura", "bossCasting"]
    : ["bossAura", "selfAura", "raidAura", "bossCasting"];
  return kinds.map((kind) => ({ if: kind, spell: name }) as RuleCondition);
}

/**
 * Whether a recorded order is this place's: the frames keep why a bot stands somewhere (types.ts Why), not which rule sent it, so two
 * orders with the very same place are not told apart.
 */
export function follows(order: Pick<FrameOrder, "why">, move: Placement): boolean {
  const why = order.why, near = (a: number, b: number | undefined) => Math.abs(a - (b ?? 0)) < 0.05;
  if (why.kind === "stay") return move.mode === "stay";
  if (why.kind === "boss") return move.mode === "boss" && near(why.distance, move.distance) && near(why.angle, move.angle);
  if (why.kind === "spread") return move.mode === "spread" && near(why.radius, move.radius);
  if (why.kind !== "fixed") return false;
  const spots = move.mode === "each" ? move.spots ?? [] : move.mode === "fixed" && move.at ? [move.at] : [];
  return spots.some((p) => near(why.x, p[0]) && near(why.y, p[1]));
}

/** 1: `a` is the better end; a win before no end before a wipe, then fewer dead, then the faster win or the lower boss; 0: the same. */
export function compareOutcomes(a: Outcome, b: Outcome): number {
  const rank = (o: Outcome) => (o.over === "boss" ? 2 : o.over === null ? 1 : 0);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (a.over === "boss") return b.deaths - a.deaths || (Math.abs(a.time - b.time) < 1000 ? 0 : b.time - a.time);
  return Math.abs(a.hp - b.hp) >= 1 ? b.hp - a.hp : b.deaths - a.deaths;
}

/** Whether a condition holds in a recorded moment, for a member of these groups; undefined: the frames do not tell (a timer, a count, a cast). */
export function holdsIn(module: Pick<BossModule, "spells">, frame: Frame, c: RuleCondition, slots: readonly string[], engaged: number | null): boolean | undefined {
  const between = (v: number, low?: number, high?: number) => (low === undefined || v >= low) && (high === undefined || v < high);
  const boss = frame.units.find((u) => u.id === frame.focus), players = frame.units.filter((u) => u.kind === "player" && u.alive);
  const mine = players.filter((u) => u.slot !== null && slots.includes(u.slot));
  switch (c.if) {
    case "stage": return frame.stage === c.stage;
    case "alive": return frame.units.filter((u) => u.kind === c.unit && u.alive).length >= (c.atLeast ?? 1);
    case "bossAura": return boss?.auras.includes(module.spells[c.spell]!) ?? false;
    case "selfAura": return mine.some((u) => u.auras.includes(module.spells[c.spell]!));
    case "raidAura": return players.filter((u) => u.auras.includes(module.spells[c.spell]!)).length >= (c.atLeast ?? 1);
    case "bossHp": return !!boss && between((100 * boss.hp) / boss.maxHp, c.atLeast, c.below);
    case "bossPower": return !!boss?.maxPower && between((100 * (boss.power ?? 0)) / boss.maxPower, c.atLeast, c.below);
    case "selfHp": return mine.some((u) => (100 * u.hp) / u.maxHp < c.below);
    case "fightTime": return engaged === null ? undefined : between((frame.t - engaged) / 1000, c.from, c.to);
    default: return undefined;
  }
}

/** The recorded moment nearest `t` at which the conditions hold, as far as the frames tell; null: at none, or none of them can be told. */
export function momentFor(module: Pick<BossModule, "spells">, frames: readonly Frame[], rule: Pick<OwnRule, "when" | "match" | "slots">, t: number, engaged: number | null, also: (frame: Frame) => boolean = () => true): number | null {
  let best: number | null = null;
  for (const frame of frames) {
    if (best !== null && Math.abs(frame.t - t) >= Math.abs(best - t)) continue;
    const known = rule.when.map((c) => holdsIn(module, frame, c, rule.slots, engaged)).filter((v) => v !== undefined);
    if (rule.when.length && !known.length) continue;
    if ((rule.match === "any" ? known.some(Boolean) || !rule.when.length : known.every(Boolean)) && also(frame)) best = frame.t;
  }
  return best;
}
