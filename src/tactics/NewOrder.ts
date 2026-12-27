// Making an order, a question at a time: when, who, what (and which spell, or whom to attack). The owner, 22 and 27 Dec 2026: "add rule,
// then I pick a spell or mechanic and say right there how it should go"; it should be very easy and intuitive. The same questions change
// a part of an order that is there (OrderPanel.ts).

import { fillNames } from "../engine/names.ts";
import { bossOf } from "../engine/bosses/index.ts";
import type { OwnRule, Placement, RuleAction, RuleCondition } from "../engine/playbook.ts";
import type { Editor } from "./Editor.ts";
import { addDivineSacrificeRule, addHeroismRule, addPriestRule, insertMechanic, insertOwnRule } from "./editing.ts";
import { COOLDOWNS, kindName, kindsToAdd, mechanicMoment } from "./builtins.ts";
import { BUILTIN_WORDS } from "./builtinWords.ts";
import type { MechanicDef } from "../engine/boss.ts";
import { actionText, byTime, momentOf, momentText, spellConditions, whenText } from "./orders.ts";
import type { Picker, Tile } from "./Picker.ts";
import { spellIconKey } from "./pageSpells.ts";
import { adds, bossSpellIcon, bossSpells, castable, firstTarget, isSign, namesOf, slotIcon, whoText } from "./vocabulary.ts";

type Draft = Pick<OwnRule, "when" | "slots">;
type Back = (() => void) | undefined;

/** Asks for one condition; `null`: none, the whole fight. */
export function askWhen(e: Editor, picker: Picker, title: string, done: (c: RuleCondition | null) => void, whole = true, back?: Back): void {
  const n = namesOf(e), w = e.l.board, module = bossOf(e.book.boss);
  const again = () => askWhen(e, picker, title, done, whole, back);
  const stage = (id: string): Tile => ({ text: e.stageLabel(id), pick: () => done({ if: "stage", stage: id }) });
  const now = e.frame?.stage ?? null;
  const fits = byTime(e.book.phases.filter((p) => e.fits(p)), e.met);
  // A spell can mean four things (he casts it, he has it, I have it, someone has it): the second question, the likeliest first.
  const spell = ([name, text]: [string, string]): Tile => ({
    text, icon: bossSpellIcon(e, name),
    pick: () => picker.ask({ title: w.pickAuraKind, sofar: text, back: again,
      sections: [{ tiles: spellConditions(module, name).map((c) => ({ text: w.auraKinds[c.if as keyof typeof w.auraKinds], icon: bossSpellIcon(e, name), pick: () => done(c) })) }] }),
  });
  const other: [string, RuleCondition][] = [
    [w.moments.bossHp, { if: "bossHp", below: 30 }], ...(e.frame?.units.some((u) => u.kind === "boss" && u.maxPower) ? [[w.moments.bossPower, { if: "bossPower", atLeast: 70 }] as [string, RuleCondition]] : []),
    [w.moments.fightTime, { if: "fightTime", from: 30 }],
    ...Object.keys(module.timers).map((timer): [string, RuleCondition] => [momentText(n, { key: `timer:${timer}` }), { if: "timer", timer, within: 5 }]),
    ...Object.keys(module.counters).map((counter): [string, RuleCondition] => [n.counter(counter), { if: "counter", counter, atLeast: 1 }]),
    [e.l.own.kinds.selfHp, { if: "selfHp", below: 35 }], [e.l.own.kinds.bossTargetHp, { if: "bossTargetHp", below: 30 }], [e.l.own.kinds.healerMana, { if: "healerMana", below: 50 }],
    [`${e.l.own.kinds.bossTarget}: ${e.l.own.victims.noTank}`, { if: "bossTarget", who: "noTank" }],
  ];
  picker.ask({
    title, filter: true, back,
    sections: [
      { title: w.sections.now, tiles: [...(whole ? [{ text: w.always, pick: () => done(null) }] : []), ...(now !== null && fits.some((p) => p.id === now) ? [stage(now)] : [])] },
      { title: w.sections.stages, tiles: fits.filter((p) => p.id !== now).map((p) => stage(p.id)) },
      { title: w.sections.units, tiles: adds(e).map(([unit, text]): Tile => ({ text, icon: e.icons?.spell(unit), pick: () => done({ if: "alive", unit }) })) },
      { title: w.sections.spells, tiles: bossSpells(e).filter(([name]) => isSign(e, name)).map(spell) },
      { title: w.sections.other, tiles: other.map(([text, c]): Tile => ({ text, pick: () => done(c) })) },
      { title: w.sections.effects, tiles: bossSpells(e).filter(([name]) => !isSign(e, name)).map(spell) },
    ],
  });
}

/** Asks which spell of these groups' kits. */
export function askSpell(e: Editor, picker: Picker, slots: readonly string[], done: (spell: number) => void, sofar = "", back?: Back): void {
  const w = e.l.board;
  picker.ask({ title: w.steps.spell, sofar, filter: true, back, empty: w.noSpells,
    sections: [{ tiles: castable(e, slots).map(([id, text]): Tile => ({ text, icon: e.icons?.spell(spellIconKey(id)), pick: () => done(id) })) }] });
}

export const ACTIONS = ["move", "cast", "target", "hold", "rest"] as const;
export type ActionKind = (typeof ACTIONS)[number];
export const kindOf = (act: RuleAction): ActionKind => ("move" in act ? "move" : "target" in act ? "target" : "hold" in act ? "hold" : "rest" in act ? "rest" : "cast");

/** Asks for what an action of this kind still needs; a place starts where the group stands now, so that its ring is dragged from there. */
export function askAction(e: Editor, picker: Picker, kind: ActionKind, slots: readonly string[], done: (act: RuleAction) => void, sofar = "", back?: Back): void {
  if (kind === "move") done({ move: { mode: "fixed", at: whereNow(e, slots) } });
  else if (kind === "rest") done({ rest: true });
  else if (kind === "target") {
    picker.ask({ title: e.l.board.steps.unit, sofar, back, sections: [{ tiles: [...adds(e), ["boss", namesOf(e).unit("boss")] as [string, string]].map(([unit, text]): Tile =>
      ({ text, icon: unit === "boss" ? e.icons?.raidTarget(8) : e.icons?.spell(unit), pick: () => done({ target: [unit] }) })) }] });
  } else askSpell(e, picker, slots, (spell) => done(kind === "hold" ? { hold: spell } : { cast: spell, at: firstTarget(spell) }), sofar, back);
}

/** The middle of where the groups' living members stand at the moment shown, else the room's middle. */
export function whereNow(e: Editor, slots: readonly string[]): [number, number] {
  const there = (e.frame?.units ?? []).filter((u) => u.alive && u.slot !== null && slots.includes(u.slot));
  if (!there.length) return [...e.book.middle];
  const mean = (of: (u: { x: number; y: number }) => number) => Math.round((there.reduce((a, u) => a + of(u), 0) / there.length) * 10) / 10;
  return [mean((u) => u.x), mean((u) => u.y)];
}

export function placementOf(e: Editor, mode: Placement["mode"], slots: readonly string[]): Placement {
  if (mode === "fixed") return { mode, at: whereNow(e, slots) };
  if (mode === "boss") return { mode, distance: 5, angle: 180 };
  if (mode === "spread") return { mode, center: "boss", distance: 0, angle: 0, radius: 10 };
  return mode === "each" ? { mode, spots: e.memberSpotsNow() } : { mode };
}

/** The whole dialogue. `slots`: the group it began from (its order needs no "who"). */
/** `section`: the owner's group of the list it is made in (chapters.ts). */
export function newOrder(e: Editor, picker: Picker, slots: readonly string[] = [], section?: string): void {
  const w = e.l.board, draft: Draft = { when: [], slots: [...slots] };
  const sofar = () => {
    const n = namesOf(e);
    return [whenText(n, draft), draft.slots.length ? whoText(e, draft.slots) : ""].filter(Boolean).join(" → ");
  };
  const when = () => askWhen(e, picker, w.steps.when, (c) => { draft.when = c ? [c] : []; if (slots.length) what(); else who(); });
  const who = () => {
    const all = e.book.slots.map((s) => s.id), every = all.every((id) => draft.slots.includes(id));
    picker.ask({ title: w.steps.who, sofar: sofar(), back: when, next: draft.slots.length ? what : null, sections: [{ tiles: [
      { text: w.everyone, on: every, pick: () => { draft.slots = every ? [] : all; who(); } },
      ...e.book.slots.map((s): Tile => ({ text: e.slotLabel(s.id), icon: slotIcon(e, s.who), on: draft.slots.includes(s.id),
        pick: () => { draft.slots = all.filter((id) => (id === s.id ? !draft.slots.includes(id) : draft.slots.includes(id))); who(); } })),
    ] }] });
  };
  // What is ready-made for this boss, that of the moment chosen first.
  const ready = (): Tile[] => {
    const module = bossOf(e.book.boss), at = momentOf(draft).key, here = (kind: string) => mechanicMoment(module, { id: "", kind, slots: [] }).key === at;
    return kindsToAdd(e.book).sort((a, b) => Number(here(b[0])) - Number(here(a[0]))).map(([kind, def]): Tile => {
      const text = fillNames(def.label[e.locale], e.names);
      return { text: kindName(e, def), hint: text, icon: e.icons?.spell(def.rule === "reach" ? def.units[0]! : def.icon), pick: () => add(kind, def) };
    });
  };
  const add = (kind: string, def: MechanicDef) => {
    picker.close();
    let id = "";
    e.edit(() => {
      id = kind === "heroism" ? addHeroismRule(e.book) : kind === "divine-sacrifice" ? addDivineSacrificeRule(e.book)
        : kind === "power-infusion" || kind === "pain-suppression" ? addPriestRule(e.book, kind) : insertMechanic(e.book, kind, draft.slots);
      const rule = e.book.mechanics!.find((m) => m.id === id)!;
      rule.slots = [...draft.slots];
      if (section !== undefined) rule.shown = [section];
      if (def.rule === "gather" || def.rule === "stand") rule.groups = [{ at: whereNow(e, draft.slots), slots: [...draft.slots] }];
      // The moment it was begun with: its own field where it has one, nothing where it is what sets the rule off anyway, else a further condition.
      for (const c of draft.when) {
        if (COOLDOWNS.includes(def.rule) && c.if === "stage") rule.stage = c.stage;
        else if (COOLDOWNS.includes(def.rule) && c.if === "bossHp" && c.below !== undefined) rule.health = Math.max(1, Math.min(99, Math.round(c.below)));
        else if (momentOf({ when: [c] }).key !== mechanicMoment(bossOf(e.book.boss), { ...rule, when: [] }).key) (rule.when ??= []).push(c);
      }
    });
    e.selectRule(id);
  };
  const what = () => picker.ask({ title: w.steps.what, sofar: sofar(), back: slots.length ? when : who, sections: [{ tiles: ACTIONS.filter((k) => k !== "target" || adds(e).length > 0).map((kind): Tile =>
    ({ text: w.whatKinds[kind], hint: w.whatHints[kind], pick: () => {
      // The place starts where the group stands when the order holds.
      if (kind === "move") e.showWhen(draft);
      askAction(e, picker, kind, draft.slots, finish, sofar(), what);
    } })) }, { title: BUILTIN_WORDS[e.locale].ready, tiles: ready() }] });
  const finish = (act: RuleAction) => {
    picker.close();
    let id = "";
    e.edit(() => { id = insertOwnRule(e.book, { when: draft.when, slots: draft.slots, do: act, ...(section === undefined ? {} : { shown: [section] }) }); });
    e.selectOwn(id);
  };
  when();
}

/** An order's own name, else its sentence. */
export function orderTitle(e: Editor, rule: OwnRule): string { return fillNames(rule.label?.[e.locale] ?? "", e.names) || actionText(namesOf(e), rule.do); }
