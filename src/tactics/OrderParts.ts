// The parts every order's panel shares: the "when" with its conditions as chips, the "who" as chips, the switch. The owner's own rules
// (OrderPanel.ts) and what the engine brings along (BuiltinPanel.ts) are edited with the same ones.

import { bossOf } from "../engine/bosses/index.ts";
import { RULE_VICTIMS } from "../engine/ownRules.ts";
import type { RuleCondition, Words } from "../engine/playbook.ts";
import { BUILTIN_WORDS } from "./builtinWords.ts";
import type { Editor } from "./Editor.ts";
import { Icons, type Sprite } from "./Icons.ts";
import { fillNames } from "../engine/names.ts";
import { addSection, setShown, shownIn } from "./chapters.ts";
import { LABELS } from "./labels.ts";
import { askWhen } from "./NewOrder.ts";
import { conditionText, spellConditions } from "./orders.ts";
import type { Picker } from "./Picker.ts";
import { bossSpells, conditionIcon, namesOf, slotIcon } from "./vocabulary.ts";

/** The inspector's own fields, which each write through Editor.edit. */
export interface Fields {
  field(box: HTMLElement, label: string, input: HTMLElement): HTMLElement;
  number(value: number | undefined, set: (v: number | undefined) => void, step?: number): HTMLInputElement;
  select(options: readonly (readonly [string, string])[], value: string, set: (v: string) => void): HTMLSelectElement;
  words(box: HTMLElement, label: string, get: () => Words | undefined, set: (w: Words | undefined) => void, area: boolean): void;
}

/** What holds conditions: an own rule, a ready-made one, an entry of the kill order. */
export interface Held { when?: RuleCondition[]; match?: "all" | "any" }

export class OrderParts {
  readonly #editor: Editor;
  readonly #picker: Picker;
  readonly #f: Fields;
  /** The condition whose numbers are open, by its order's key; kept while the panel draws itself again. */
  #open: { key: string; condition: number } | null = null;

  constructor(editor: Editor, picker: Picker, fields: Fields) { this.#editor = editor; this.#picker = picker; this.#f = fields; }

  heading(box: HTMLElement, text: string): void { const h = document.createElement("h3"); h.textContent = text; box.append(h); }
  say(box: HTMLElement, text: string, name = "hint"): HTMLElement { const d = document.createElement("div"); d.className = name; d.textContent = text; box.append(d); return d; }

  /**
   * The conditions as chips, one open for its numbers. `held`: whose they are; `own`: gives the object to write to (the kill order's own copy,
   * made inside the edit). `fixed`: what sets off a ready-made one, which stays.
   */
  when(box: HTMLElement, key: string, held: Held, fixed: readonly { text: string; icon: Sprite | undefined }[] = [], own: () => Held = () => held): void {
    const e = this.#editor, w = e.l.board, n = namesOf(e), list = held.when ?? [];
    this.heading(box, w.when);
    const conditions = document.createElement("div"); conditions.className = "chips"; box.append(conditions);
    for (const f of fixed) {
      const chip = this.chip(conditions, f.text, f.icon, () => {});
      chip.disabled = true; chip.classList.add("fixed"); chip.title = BUILTIN_WORDS[e.locale].trigger;
    }
    list.forEach((c, i) => {
      const chip = this.chip(conditions, conditionText(n, c), conditionIcon(e, c), () => {
        this.#open = this.#open?.key === key && this.#open.condition === i ? null : { key, condition: i };
        e.refresh();
      });
      chip.setAttribute("aria-expanded", String(this.#open?.key === key && this.#open.condition === i));
      const drop = document.createElement("button"); drop.className = "chip-drop"; drop.textContent = "×"; drop.title = drop.ariaLabel = `${e.l.own.remove}: ${conditionText(n, c)}`;
      drop.addEventListener("click", () => { this.#open = null; e.edit(() => {
        const to = own(); to.when!.splice(i, 1);
        if (to.when!.length < 2) delete to.match;
        if (fixed.length && !to.when!.length) delete to.when;
      }); });
      const both = document.createElement("span"); both.className = "chip-pair"; chip.replaceWith(both); both.append(chip, drop);
    });
    const add = document.createElement("button"); add.className = "chip-add"; add.textContent = w.addWhen; conditions.append(add);
    add.addEventListener("click", () => askWhen(e, this.#picker, w.when, (c) => {
      this.#picker.close();
      if (!c) return;
      e.edit(() => { (own().when ??= []).push(c); });
      this.#open = { key, condition: list.length };
      e.refresh();
    }, false));
    if (!list.length && !fixed.length) this.say(box, w.wholeFight);
    const at = this.#open?.key === key ? this.#open.condition : -1;
    if (list[at]) {
      const open = document.createElement("div"); open.className = "chip-open"; box.append(open);
      this.#condition(open, held, list[at]!, at);
    }
    if (list.length > 1) this.#f.field(box, e.l.own.match, this.#f.select([["all", e.l.own.matchAll], ["any", e.l.own.matchAny]], held.match ?? "all",
      (v) => { const to = own(); if (v === "any") to.match = "any"; else delete to.match; }));
  }

  /** The groups as chips. `order`: their order counts (whoever is clicked on comes last), and each shows its number. */
  who(box: HTMLElement, slots: readonly string[], set: (slots: string[]) => void, order = false): void {
    const e = this.#editor, w = e.l.board;
    this.heading(box, w.who);
    const who = document.createElement("div"); who.className = "chips"; box.append(who);
    for (const slot of e.book.slots) {
      const at = slots.indexOf(slot.id), on = at >= 0;
      this.chip(who, `${order && on ? `${at + 1}. ` : ""}${e.slotLabel(slot.id)}`, slotIcon(e, slot.who), () =>
        set(on ? slots.filter((id) => id !== slot.id) : order ? [...slots, slot.id] : e.book.slots.map((s) => s.id).filter((id) => id === slot.id || slots.includes(id))))
        .setAttribute("aria-pressed", String(on));
    }
    if (!slots.length) this.say(box, w.whoFirst, "hint inactive");
    else if (order) this.say(box, BUILTIN_WORDS[e.locale].orderHint);
  }

  /** Under which parts of the list it stands (chapters.ts); by itself: where its moment belongs. */
  shown(box: HTMLElement, held: { shown?: string[] }, auto: readonly string[] | null, own: () => { shown?: string[] } = () => held): void {
    const e = this.#editor, w = e.l.board, module = bossOf(e.book.boss), now = shownIn(module, e.book, held.shown);
    const parts = [...(module.chapters ?? []), ...(e.book.sections ?? [])];
    this.heading(box, w.inList);
    const chips = document.createElement("div"); chips.className = "chips"; box.append(chips);
    this.chip(chips, w.inListAuto, undefined, () => { if (now) e.edit(() => setShown(own(), [])); }).setAttribute("aria-pressed", String(!now));
    for (const part of parts) {
      const on = (now ?? auto ?? []).includes(part.id);
      this.chip(chips, fillNames(part.label[e.locale], e.names), undefined, () => e.edit(() => setShown(own(), on ? (now ?? auto ?? []).filter((id) => id !== part.id) : [...(now ?? []), part.id])))
        .setAttribute("aria-pressed", String(on));
    }
    const add = document.createElement("button"); add.className = "chip-add"; add.textContent = w.groupAdd; chips.append(add);
    add.addEventListener("click", () => e.edit(() => setShown(own(), [...(now ?? []), addSection(e.book, { enGB: LABELS.enGB.board.groupNew, deDE: LABELS.deDE.board.groupNew })])));
    this.say(box, w.inListHint);
  }

  offNote(box: HTMLElement, held: { off?: true }): void { if (held.off) this.say(box, BUILTIN_WORDS[this.#editor.locale].isOff, "hint inactive"); }
  /** Switches an order off and on again; it stays in the playbook. */
  offButton(into: HTMLElement, held: { off?: true }, own: () => { off?: true } = () => held): void {
    const e = this.#editor, w = BUILTIN_WORDS[e.locale], b = document.createElement("button");
    b.textContent = held.off ? w.on : w.off;
    b.addEventListener("click", () => e.edit(() => { const to = own(); if (to.off) delete to.off; else to.off = true; }));
    into.append(b);
  }

  chip(into: HTMLElement, text: string, icon: Sprite | undefined, press: () => void): HTMLButtonElement {
    const b = document.createElement("button"); b.className = "order-chip"; b.type = "button";
    if (icon) b.append(Icons.element(icon, 18));
    const words = document.createElement("span"); words.textContent = text; b.append(words);
    b.addEventListener("click", press);
    into.append(b);
    return b;
  }

  /** A condition's own fields, under its chip. */
  #condition(box: HTMLElement, rule: Held, c: RuleCondition, index: number): void {
    const e = this.#editor, l = e.l, o = l.own, w = l.board, f = this.#f, n = namesOf(e), module = bossOf(e.book.boss);
    const bound = (label: string, value: number | undefined, set: (v: number | undefined) => void) => f.field(box, label, f.number(value, set, 1));
    const count = (label: string, held: { atLeast?: number }) => bound(label, held.atLeast ?? 1, (v) => { if (v === undefined || v <= 1) delete held.atLeast; else held.atLeast = Math.round(v); });
    const limits = (held: { atLeast?: number; below?: number }) => {
      bound(o.atLeast, held.atLeast, (v) => { if (v === undefined) delete held.atLeast; else held.atLeast = v; });
      bound(o.below, held.below, (v) => { if (v === undefined) delete held.below; else held.below = v; });
    };
    switch (c.if) {
      case "bossCasting": case "bossAura": case "selfAura": case "raidAura": {
        const spells = bossSpells(e);
        if (!spells.some(([name]) => name === c.spell)) spells.push([c.spell, n.bossSpell(c.spell)]);
        f.field(box, o.castSpell, f.select(spells, c.spell, (v) => { c.spell = v; }));
        f.field(box, w.pickAuraKind, f.select(spellConditions(module, c.spell).map((k): [string, string] => [k.if, w.auraKinds[k.if as keyof typeof w.auraKinds]]), c.if,
          (v) => { rule.when![index] = { if: v, spell: c.spell } as RuleCondition; }));
        if (c.if === "selfAura") count(o.stacksAtLeast, c);
        if (c.if === "raidAura") count(o.countAtLeast, c);
        break;
      }
      case "bossHp": case "bossPower": case "counter": limits(c); break;
      case "timer": bound(o.seconds, c.within, (v) => { c.within = Math.max(0, v ?? 5); }); break;
      case "alive":
        count(o.countAtLeast, c);
        bound(o.within, c.within, (v) => { if (v === undefined || v <= 0) delete c.within; else c.within = v; });
        break;
      case "selfHp": case "bossTargetHp": case "healerMana": bound(o.kinds[c.if], c.below, (v) => { c.below = Math.max(1, Math.min(100, v ?? 35)); }); break;
      case "bossTarget": f.field(box, o.kinds.bossTarget, f.select(RULE_VICTIMS.map((v): [string, string] => [v, o.victims[v]]), c.who, (v) => { c.who = v as typeof c.who; })); break;
      case "fightTime":
        bound(o.from, c.from, (v) => { if (v === undefined) delete c.from; else c.from = Math.max(0, v); });
        bound(o.to, c.to, (v) => { if (v === undefined) delete c.to; else c.to = Math.max(0, v); });
        break;
      case "stage": f.field(box, o.kinds.stage, f.select(e.book.phases.map((p): [string, string] => [p.id, e.stageLabel(p.id)]), c.stage, (v) => { c.stage = v; })); break;
    }
  }
}
