// The right column for one of the owner's orders (ownRules.ts): when, who and what as things to click, places dragged on the map, and the
// rarer fields under "More settings". It edits the same rule as the form before it; no field is lost.

import { fillNames } from "../engine/names.ts";
import { bossOf } from "../engine/bosses/index.ts";
import { assignedSlots } from "../engine/director.ts";
import type { OwnRule, Placement } from "../engine/playbook.ts";
import type { Editor } from "./Editor.ts";
import { copyOwnRule, moveOwnRule, raiseOwnRule, removeOwnRule } from "./editing.ts";
import { ACTIONS, askAction, askSpell, kindOf, placementOf } from "./NewOrder.ts";
import { ruleChapters } from "./chapters.ts";
import type { Fields, OrderParts } from "./OrderParts.ts";
import { actionText, whenText } from "./orders.ts";
import { tileButton, type Picker } from "./Picker.ts";
import { actionIcon, adds, bossSpells, castable, namesOf, whoText } from "./vocabulary.ts";

const MODES = ["fixed", "boss", "spread", "each", "stay"] as const;

export class OrderPanel {
  readonly #editor: Editor;
  readonly #picker: Picker;
  readonly #f: Fields;
  readonly #parts: OrderParts;
  /** Whether "More settings" is open; kept while the panel draws itself again. */
  #more = false;

  constructor(editor: Editor, picker: Picker, fields: Fields, parts: OrderParts) { this.#editor = editor; this.#picker = picker; this.#f = fields; this.#parts = parts; }

  render(box: HTMLElement, rule: OwnRule): void {
    const e = this.#editor, w = e.l.board, n = namesOf(e);
    const say = (text: string, name = "hint", into = box) => { const d = document.createElement("div"); d.className = name; d.textContent = text; into.append(d); return d; };
    const heading = (text: string) => { const h = document.createElement("h3"); h.textContent = text; box.append(h); };
    const row = (name: string, into = box) => { const d = document.createElement("div"); d.className = name; into.append(d); return d; };
    const button = (text: string, press: () => void, into: HTMLElement) => { const b = document.createElement("button"); b.textContent = text; b.addEventListener("click", press); into.append(b); return b; };

    this.#parts.offNote(box, rule);
    // The order as a sentence.
    const sentence = row("order-sentence");
    if (rule.label?.[e.locale]) say(fillNames(rule.label[e.locale], e.names), "order-name", sentence);
    say(`${whenText(n, rule)} → ${whoText(e, rule.slots)}: ${actionText(n, rule.do)}`, "", sentence);

    this.#parts.when(box, rule.id, rule);
    this.#parts.who(box, rule.slots, (next) => { e.edit(() => { rule.slots = next; if ("target" in rule.do && next.length !== 1) delete rule.do.each; }); e.selectOwn(rule.id); });

    // What.
    heading(w.what);
    const kind = kindOf(rule.do), kinds = row("tiles whats");
    for (const each of ACTIONS) {
      if (each === "target" && !adds(e).length && kind !== "target") continue;
      kinds.append(tileButton({ text: w.whatKinds[each], on: each === kind, pick: () => {
        if (each === kind) return;
        askAction(e, this.#picker, each, rule.slots, (act) => { this.#picker.close(); e.edit(() => { rule.do = act; }); e.selectOwn(rule.id); });
      } }));
    }
    const rare: ((into: HTMLElement) => void)[] = [];
    this.#what(box, rule, rare, say);

    // The rest.
    const more = document.createElement("details"); more.className = "more"; more.open = this.#more;
    more.addEventListener("toggle", () => { this.#more = more.open; });
    const summary = document.createElement("summary"); summary.textContent = w.more; more.append(summary); box.append(more);
    for (const add of rare) add(more);
    this.#f.field(more, e.l.ruleDifficulty, this.#f.select([["", e.l.bothDifficulties], ["normal", e.l.normalOnly], ["heroic", e.l.heroicOnly]], rule.difficulty ?? "",
      (v) => { if (v) rule.difficulty = v as "normal" | "heroic"; else delete rule.difficulty; }));
    this.#f.field(more, e.l.own.size, this.#f.select([["", e.l.own.bothSizes], ["10", e.l.own.size10], ["25", e.l.own.size25]], rule.size === undefined ? "" : String(rule.size),
      (v) => { if (v) rule.size = Number(v) as 10 | 25; else delete rule.size; }));
    this.#f.words(more, w.ownName, () => rule.label, (v) => { if (v) rule.label = v; else delete rule.label; }, false);
    this.#f.words(more, e.l.notes, () => rule.notes, (v) => { if (v) rule.notes = v; else delete rule.notes; }, true);
    const order = row("pair three", more), first = e.book.rules?.[0]?.id === rule.id, last = e.book.rules?.at(-1)?.id === rule.id;
    button(w.firstOfAll, () => e.edit(() => moveOwnRule(e.book, rule.id, "first")), order).disabled = first;
    button(e.l.own.up, () => e.edit(() => raiseOwnRule(e.book, rule.id)), order).disabled = first;
    button(w.later, () => e.edit(() => moveOwnRule(e.book, rule.id, "later")), order).disabled = last;
    this.#f.field(more, w.priority, order);
    say(w.priorityHint, "hint", more);

    this.#parts.shown(box, rule, ruleChapters(bossOf(e.book.boss), e.book, rule));
    const end = row("pair three order-end");
    this.#parts.offButton(end, rule);
    button(w.duplicate, () => { let id = ""; e.edit(() => { id = copyOwnRule(e.book, rule.id); }); e.selectOwn(id); }, end);
    button(e.l.own.removeRule, () => { e.edit(() => removeOwnRule(e.book, rule.id)); e.selectSlot(e.slot); }, end).className = "danger";
  }

  /** What the action still says: the place, the spell and its target, the adds. */
  #what(box: HTMLElement, rule: OwnRule, rare: ((into: HTMLElement) => void)[], say: (text: string, name?: string) => void): void {
    const e = this.#editor, l = e.l, o = l.own, w = l.board, f = this.#f, act = rule.do;
    const field = (label: string, input: HTMLElement, into = box) => f.field(into, label, input);
    if ("move" in act) {
      const place = act.move, modes = document.createElement("div"); modes.className = "chips";
      for (const mode of MODES) this.#parts.chip(modes, w.placeModes[mode], undefined, () => { if (mode !== place.mode) { e.edit(() => { act.move = placementOf(e, mode, rule.slots); }); e.selectOwn(rule.id); } })
        .setAttribute("aria-pressed", String(mode === place.mode));
      field(w.place, modes);
      if (place.mode !== "stay") say(place.mode === "each" ? w.dragEach : w.drag, "hint drag-hint");
      if (place.mode === "spread") field(l.radius, f.number(place.radius, (v) => { place.radius = Math.max(0, v ?? 0); }, 1));
      rare.push((into) => this.#numbers(into, place));
    } else if ("target" in act) this.#targets(box, rule, act, say);
    else if ("rest" in act) say(o.restHint);
    else {
      const spell = "hold" in act ? act.hold : act.cast, known = castable(e, rule.slots).some(([id]) => id === spell);
      const chips = document.createElement("div"); chips.className = "chips";
      this.#parts.chip(chips, spell === 0 ? o.pickSpell : e.names.spells.get(spell) ?? String(spell), actionIcon(e, act), () =>
        askSpell(e, this.#picker, rule.slots, (id) => { this.#picker.close(); e.edit(() => { if ("hold" in act) act.hold = id; else act.cast = id; }); }));
      field(o.castSpell, chips);
      if (spell !== 0 && !known) say(o.noCaster, "hint inactive");
      if ("hold" in act) { say(o.holdHint); return; }
      const at: [string, string][] = [...(["self", "boss", "bossTarget", "mainTank", "nextTank", "healerMana", "fallen"] as const).map((k): [string, string] => [k, o.castAtKinds[k]]),
        ...e.book.slots.map((s): [string, string] => [`slot:${s.id}`, o.castAtSlot.replace("{slot}", e.slotLabel(s.id))]),
        ...adds(e).flatMap(([kind, name]): [string, string][] => [[`unit:${kind}`, o.castAtUnit.replace("{unit}", name)], [`loose:${kind}`, o.castAtLoose.replace("{unit}", name)]]),
        ...bossSpells(e).map(([name, label]): [string, string] => [`aura:${name}`, o.castAtAura.replace("{spell}", label)])];
      if (!at.some(([v]) => v === act.at)) at.push([act.at, conditionAt(e, act.at)]);
      field(o.castAt, f.select(at, act.at, (v) => { act.at = v as typeof act.at; }));
      rare.push((into) => field(o.casters, f.select([["each", o.castersEach], ["first", o.castersFirst]], act.casters ?? "each", (v) => { if (v === "first") act.casters = "first"; else delete act.casters; }), into));
      // At a unit of a kind the rule comes again by itself (ownCastRules).
      if (!act.at.startsWith("unit:") && !act.at.startsWith("loose:")) {
        const label = document.createElement("label"), check = document.createElement("input"); check.type = "checkbox"; check.checked = act.again === true;
        check.addEventListener("change", () => e.edit(() => { if (check.checked) act.again = true; else delete act.again; }));
        label.append(check, ` ${o.castAgain}`);
        box.append(label);
      }
      if (!act.again) say(o.castHint);
    }
  }

  /** A place's numbers, which the map's ring sets. */
  #numbers(into: HTMLElement, place: Placement): void {
    const e = this.#editor, l = e.l, f = this.#f, [mx, my] = e.book.middle;
    if (place.mode === "spread") f.field(into, l.center, f.select([["boss", l.centerBoss], ["point", l.centerPoint]], place.center ?? "point", (v) => {
      place.center = v as "boss" | "point";
      if (v === "point") place.at ??= [mx, my];
    }));
    if (place.mode === "fixed" || (place.mode === "spread" && place.center !== "boss")) {
      const pair = document.createElement("div"); pair.className = "pair";
      pair.append(f.number(place.at?.[0] ?? mx, (v) => { place.at = [v ?? mx, place.at?.[1] ?? my]; }), f.number(place.at?.[1] ?? my, (v) => { place.at = [place.at?.[0] ?? mx, v ?? my]; }));
      f.field(into, "x · y", pair);
    }
    if (place.mode === "boss" || (place.mode === "spread" && place.center === "boss")) {
      f.field(into, l.distance, f.number(place.distance, (v) => { place.distance = v ?? 0; }));
      f.field(into, l.angle, f.number(place.angle, (v) => { place.angle = v ?? 0; }, 1));
    }
    if (place.mode !== "stay") f.field(into, l.tolerance, f.number(place.tolerance, (v) => { if (!v) delete place.tolerance; else place.tolerance = v; }));
  }

  /** The adds in the order they are attacked, and which of a wave each member of a single group takes (RuleAction.each). */
  #targets(box: HTMLElement, rule: OwnRule, act: { target: string[]; each?: number[] }, say: (text: string, name?: string) => void): void {
    const e = this.#editor, o = e.l.own, module = bossOf(e.book.boss), list = document.createElement("div"); list.className = "chips";
    for (const [kind, name] of [...adds(e), ["boss", namesOf(e).unit("boss")] as [string, string]]) {
      const at = act.target.indexOf(kind);
      this.#parts.chip(list, `${at >= 0 ? `${at + 1}. ` : ""}${name}`, kind === "boss" ? e.icons?.raidTarget(8) : e.icons?.spell(kind), () =>
        e.edit(() => { act.target = at < 0 ? [...act.target, kind] : act.target.filter((k) => k !== kind); delete act.each; })).setAttribute("aria-pressed", String(at >= 0));
    }
    this.#f.field(box, o.targetUnits, list);
    const places = act.target.map((kind) => module.units[kind]?.places).find((p) => p !== undefined);
    if (!places || rule.slots.length !== 1) return;
    const slotOf = assignedSlots(e.raid(), e.book), title = document.createElement("h3"); title.textContent = o.ownOfWave; box.append(title);
    say(o.ownOfWaveHint);
    e.raid().filter((m) => slotOf.get(m) === rule.slots[0]).forEach((m, i, all) => this.#f.field(box, m.name,
      this.#f.select([["0", o.anyOfWave], ...places.map((words, n): [string, string] => [String(n + 1), words[e.locale]])], String(act.each?.[i] ?? 0), (v) => {
        const each = all.map((_, j) => (j === i ? Number(v) : act.each?.[j] ?? 0));
        if (each.some((n) => n > 0)) act.each = each; else delete act.each;
      })));
  }
}

/** A cast target the select does not list by itself (a second module name of one spell). */
const conditionAt = (e: Editor, at: string): string => e.l.own.castAtAura.replace("{spell}", namesOf(e).bossSpell(at.slice(at.indexOf(":") + 1)));
