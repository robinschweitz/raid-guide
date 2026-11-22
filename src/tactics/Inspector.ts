// The right column: the selected group's order in the selected stage (or the selected rule), the
// owner's texts in both languages, the bots' reasons at this moment, and what the bots did in the run.

import { CLIENT_LOCALES, type ClientLocale } from "../locale/ClientLocale.ts";
import type { Placement, Words } from "../engine/playbook.ts";
import type { Editor } from "./Editor.ts";
import { halfMissing, textsMissing } from "./editing.ts";
import { whyText } from "./labels.ts";
import { bossOf } from "../engine/bosses/index.ts";
import { fillNames } from "../engine/names.ts";
import { checkValue } from "../engine/recording.ts";

const MODES: Placement["mode"][] = ["fixed", "boss", "spread", "stay", "same", "same-phase", "pull"];

type Tab = "order" | "texts" | "results";
const TAB_KEY = "wotlk-tactics.tab";

export class Inspector {
  readonly #editor: Editor;
  readonly #tabs: HTMLElement;
  readonly #body: HTMLElement;
  #tab: Tab = "order";

  constructor(root: HTMLElement, editor: Editor) {
    this.#editor = editor;
    const l = editor.l;
    root.innerHTML = `<div class="tabs"><button data-tab="order"></button><button data-tab="texts"></button><button data-tab="results"></button></div><div class="tab-body"></div>`;
    this.#tabs = root.querySelector(".tabs")!;
    this.#body = root.querySelector(".tab-body")!;
    const names: Record<Tab, string> = { order: l.tabOrder, texts: l.tabTexts, results: l.tabResults };
    for (const button of this.#tabs.querySelectorAll<HTMLButtonElement>("button")) {
      const tab = button.dataset["tab"] as Tab;
      button.textContent = names[tab];
      button.addEventListener("click", () => {
        this.#tab = tab;
        try { localStorage.setItem(TAB_KEY, tab); } catch { /* not remembered */ }
        this.render();
      });
    }
    // The tab chosen last in this browser; a blocked store opens on the order.
    try { const saved = localStorage.getItem(TAB_KEY); if (saved === "order" || saved === "texts" || saved === "results") this.#tab = saved; } catch { /* default */ }
  }

  render(): void {
    const e = this.#editor;
    for (const button of this.#tabs.querySelectorAll<HTMLButtonElement>("button")) {
      button.setAttribute("aria-pressed", String(button.dataset["tab"] === this.#tab));
      // The texts tab is marked while any text it shows lacks a language.
      if (button.dataset["tab"] === "texts") button.classList.toggle("missing-dot", textsMissing(e.book, e.stage, e.slot, e.rule));
    }
    const box = this.#body;
    box.innerHTML = "";
    if (this.#tab === "order") this.#renderOrder(box);
    else if (this.#tab === "texts") this.#renderTexts(box);
    else this.renderChecks();
  }

  /** A field: a label over an input, appended to a box. */
  #field(box: HTMLElement, label: string, input: HTMLElement): HTMLElement {
    const f = document.createElement("div"); f.className = "field";
    const lab = document.createElement("label"); lab.textContent = label;
    f.append(lab, input); box.append(f); return f;
  }

  /** Flags a half of the owner's words that is still empty while the other is written. */
  #missing(field: HTMLElement, words: Words | undefined, locale: ClientLocale): void {
    if (!halfMissing(words, locale)) return;
    const note = document.createElement("div"); note.className = "missing";
    note.textContent = this.#editor.l.missingIn.replace("{language}", this.#editor.l.languages[locale]);
    field.append(note);
  }

  #number(value: number | undefined, set: (v: number | undefined) => void, step = 0.1): HTMLInputElement {
    const i = document.createElement("input"); i.type = "number"; i.step = String(step);
    i.value = value === undefined ? "" : String(value);
    i.addEventListener("change", () => this.#editor.edit(() => set(i.value === "" ? undefined : Number(i.value))));
    return i;
  }

  #select(options: readonly (readonly [string, string])[], value: string, set: (v: string) => void): HTMLSelectElement {
    const s = document.createElement("select");
    for (const [v, label] of options) { const o = document.createElement("option"); o.value = v; o.textContent = label; s.append(o); }
    s.value = value;
    s.addEventListener("change", () => this.#editor.edit(() => set(s.value)));
    return s;
  }

  /** The owner's words of one thing in both languages, the page's first; empty in both is none. */
  #words(box: HTMLElement, label: string, get: () => Words | undefined, set: (w: Words | undefined) => void, area: boolean): void {
    const e = this.#editor;
    for (const locale of e.languages()) {
      const input = document.createElement(area ? "textarea" : "input");
      input.value = get()?.[locale] ?? "";
      input.addEventListener("change", () => e.edit(() => {
        const next = { ...(get() ?? { enGB: "", deDE: "" }), [locale]: input.value.trim() } as Words;
        set(CLIENT_LOCALES.every((other) => !next[other]) ? undefined : next);
      }));
      this.#missing(this.#field(box, `${label} (${e.l.languages[locale]})`, input), get(), locale);
    }
  }

  /** A pair of name inputs (both languages, the page's first) with the missing flags under them. */
  #names(box: HTMLElement, label: string, owner: { label?: Words }): void {
    const e = this.#editor;
    const pair = document.createElement("div"); pair.className = "pair";
    for (const locale of e.languages()) {
      const input = document.createElement("input"); input.type = "text";
      input.placeholder = e.l.languages[locale];
      input.value = owner.label?.[locale] ?? "";
      input.addEventListener("change", () => e.edit(() => { owner.label = { ...(owner.label ?? { enGB: "", deDE: "" }), [locale]: input.value.trim() } as Words; }));
      pair.append(input);
    }
    const f = this.#field(box, label, pair);
    for (const locale of CLIENT_LOCALES) this.#missing(f, owner.label, locale);
  }

  #renderOrder(box: HTMLElement): void {
    const e = this.#editor, l = e.l;
    if (e.target !== null) { this.#renderTarget(box); return; }
    if (e.rule) { this.#renderRule(box); return; }
    const phase = e.phase();
    if (!phase) return;
    const head = document.createElement("div");
    head.className = "why";
    head.innerHTML = `<b></b> · <span></span>`;
    head.querySelector("b")!.textContent = e.slotLabel(e.slot);
    head.querySelector("span")!.textContent = e.stageLabel(phase.id);
    box.append(head);
    const field = (label: string, input: HTMLElement) => this.#field(box, label, input);
    const number = (value: number | undefined, set: (v: number | undefined) => void, step = 0.1) => this.#number(value, set, step);
    const select = (options: readonly (readonly [string, string])[], value: string, set: (v: string) => void) => this.#select(options, value, set);

    // A lead (s) for the engine's pull and for every boss trigger that reads one.
    const takesLead = phase.when === "pull" || bossOf(e.book.boss).triggers.some((t) => t.id === phase.when && t.lead !== undefined);
    if (takesLead) field(l.lead, number(phase.lead, (v) => { if (v === undefined) delete phase.lead; else phase.lead = v; }, 1));

    const place = phase.places[e.slot];
    const modeOptions: [string, string][] = [["", `— ${l.noOrder}`], ...MODES.map((m): [string, string] => [m, l.modes[m]])];
    field(l.mode, select(modeOptions, place?.mode ?? "", (v) => {
      if (!v) { delete phase.places[e.slot]; return; }
      const next: Placement = { mode: v as Placement["mode"] };
      if (place?.notes) next.notes = place.notes;
      if (v === "fixed") next.at = [e.book.middle[0], e.book.middle[1]];
      if (v === "boss") { next.distance = 5; next.angle = 180; }
      if (v === "same") next.as = e.book.slots.find((s) => s.id !== e.slot)?.id ?? e.slot;
      if (v === "same-phase") next.phase = e.book.phases.find((p) => p.id !== phase.id)?.id ?? phase.id;
      if (v === "spread") { next.center = "boss"; next.distance = 0; next.angle = 0; next.radius = 8; }
      phase.places[e.slot] = next;
    }));
    if (!place) return;

    if (place.mode === "fixed") {
      const pair = document.createElement("div"); pair.className = "pair";
      pair.append(number(place.at?.[0], (v) => { place.at = [v ?? 0, place.at?.[1] ?? 0]; }), number(place.at?.[1], (v) => { place.at = [place.at?.[0] ?? 0, v ?? 0]; }));
      field("x · y", pair);
    }
    if (place.mode === "spread") {
      field(l.center, select([["boss", l.centerBoss], ["point", l.centerPoint]], place.center ?? "point", (v) => { place.center = v as "boss" | "point"; }));
      field(l.radius, number(place.radius, (v) => { place.radius = v ?? 0; }));
    }
    if (place.mode === "boss" || (place.mode === "spread" && place.center === "boss")) {
      field(l.distance, number(place.distance, (v) => { place.distance = v ?? 0; }));
      field(l.angle, number(place.angle, (v) => { place.angle = v ?? 0; }, 1));
    }
    if (place.mode === "same") field(l.as, select(e.book.slots.filter((s) => s.id !== e.slot).map((s): [string, string] => [s.id, e.slotLabel(s.id)]), place.as ?? "", (v) => { place.as = v; }));
    if (place.mode === "same-phase") field(l.phase, select(e.book.phases.filter((p) => p.id !== phase.id).map((p): [string, string] => [p.id, e.stageLabel(p.id)]), place.phase ?? "", (v) => { place.phase = v; }));
    if (place.mode !== "same" && place.mode !== "same-phase") field(l.tolerance, number(place.tolerance, (v) => { if (!v) delete place.tolerance; else place.tolerance = v; }));

    const hold = document.createElement("label");
    const check = document.createElement("input"); check.type = "checkbox"; check.checked = !!place.holdBoss;
    check.addEventListener("change", () => e.edit(() => { if (check.checked) place.holdBoss = true; else { delete place.holdBoss; delete place.holdOff; } }));
    hold.append(check, ` ${l.holdBoss}`);
    box.append(hold);
    if (place.holdBoss) field(l.holdOff, number(place.holdOff ?? 10, (v) => { place.holdOff = v ?? 10; }, 1));
    const reactions = Object.entries(bossOf(e.book.boss).reactions).map(([id, r]): [string, string] => [id, fillNames(r.label[e.locale], e.names)]);
    field(l.react, select([["", l.reactNone], ...reactions], place.react ?? "", (v) => { if (v) { place.react = v; place.reactDistance ??= 10; } else { delete place.react; delete place.reactDistance; } }));

    this.#hint(box, phase.when, place.mode);
    const why = document.createElement("div");
    why.className = "whys";
    box.append(why);
    this.renderWhy();
  }

  /** What dragging does for this order, and the entrance's numbers where an order hangs on it. */
  #hint(box: HTMLElement, when: string, mode: Placement["mode"]): void {
    const e = this.#editor, l = e.l;
    const hint = document.createElement("div");
    hint.className = "hint";
    hint.textContent = e.handle(e.frame).handle ? l.drag
      : mode === "pull" ? l.pullHint
      : mode === "stay" ? (when === "countdown" ? `${l.stayHint} ${l.gateHint}` : l.stayHint)
      : l.noHandle;
    box.append(hint);
    if (mode === "pull" || (mode === "stay" && when === "countdown")) {
      const at = e.entrance();
      const pair = document.createElement("div"); pair.className = "pair";
      pair.append(
        this.#number(at.x, (v) => { e.book.entrance = [v ?? at.x, e.entrance().y]; }),
        this.#number(at.y, (v) => { e.book.entrance = [e.entrance().x, v ?? at.y]; }),
      );
      this.#field(box, `${l.entrance} x · y`, pair);
    }
  }

  /** A mechanic rule: what it does, its slots, its difficulty, its name and the note for the player. */
  #renderRule(box: HTMLElement): void {
    const e = this.#editor, l = e.l;
    const rule = e.book.mechanics?.find((m) => m.id === e.rule);
    if (!rule) return;
    const head = document.createElement("div"); head.className = "why";
    head.innerHTML = "<b></b>"; head.querySelector("b")!.textContent = e.ruleLabel(rule.id);
    box.append(head);
    const what = document.createElement("div"); what.className = "hint";
    const def = bossOf(e.book.boss).mechanics[rule.kind];
    if (!def) throw new Error(`boss module "${e.book.boss}" has no mechanic rule "${rule.kind}"`);
    what.textContent = fillNames(def.label[e.locale], e.names);
    box.append(what);
    const slots = document.createElement("div"); slots.className = "checks-list";
    for (const slot of e.book.slots) {
      const label = document.createElement("label");
      const check = document.createElement("input"); check.type = "checkbox"; check.checked = rule.slots.includes(slot.id);
      check.addEventListener("change", () => e.edit(() => { rule.slots = e.book.slots.map((s) => s.id).filter((id) => (id === slot.id ? check.checked : rule.slots.includes(id))); }));
      label.append(check, ` ${e.slotLabel(slot.id)}`);
      slots.append(label);
    }
    this.#field(box, l.ruleSlots, slots);
    this.#field(box, l.ruleDifficulty, this.#select([["", l.bothDifficulties], ["normal", l.normalOnly], ["heroic", l.heroicOnly]], rule.difficulty ?? "",
      (v) => { if (v) rule.difficulty = v as "normal" | "heroic"; else delete rule.difficulty; }));
    if (def.rule === "taunt-at-stacks")
      this.#field(box, l.ruleStacks, this.#number(rule.stacks ?? 3, (v) => { rule.stacks = Math.max(1, Math.min(5, Math.round(v ?? 3))); }, 1));
  }

  /** An entry of the kill order: whose it is, what it means, its slots, its place in the order. */
  #renderTarget(box: HTMLElement): void {
    const e = this.#editor, l = e.l;
    const index = e.target!;
    const entry = e.targets()[index];
    if (!entry) return;
    const def = bossOf(e.book.boss).units[entry.unit];
    const head = document.createElement("div"); head.className = "why";
    head.innerHTML = "<b></b>"; head.querySelector("b")!.textContent = def ? e.names.creature(def.entry) : entry.unit;
    if (entry.isDefault) head.append(` · ${l.targetDefault}`);
    box.append(head);
    const what = document.createElement("div"); what.className = "hint"; what.textContent = l.targetHint;
    box.append(what);
    const slots = document.createElement("div"); slots.className = "checks-list";
    for (const slot of e.book.slots) {
      const label = document.createElement("label");
      const check = document.createElement("input"); check.type = "checkbox"; check.checked = entry.slots.includes(slot.id);
      check.addEventListener("change", () => e.edit(() => {
        const own = e.ownTargets()[index]!;
        own.slots = e.book.slots.map((s) => s.id).filter((id) => (id === slot.id ? check.checked : own.slots.includes(id)));
      }));
      label.append(check, ` ${e.slotLabel(slot.id)}`);
      slots.append(label);
    }
    this.#field(box, l.targetSlots, slots);
    const moves = document.createElement("div"); moves.className = "pair";
    const count = e.targets().length;
    for (const [text, to] of [[l.earlier, index - 1], [l.later, index + 1]] as const) {
      const button = document.createElement("button"); button.textContent = text;
      button.disabled = to < 0 || to >= count;
      button.addEventListener("click", () => {
        e.edit(() => { const own = e.ownTargets(); [own[index], own[to]] = [own[to]!, own[index]!]; });
        e.selectTarget(to);
      });
      moves.append(button);
    }
    box.append(moves);
  }

  /** The owner's texts: the player's note and the names, or the rule's name and note, in both languages. */
  #renderTexts(box: HTMLElement): void {
    const e = this.#editor, l = e.l;
    if (e.rule) {
      const rule = e.book.mechanics?.find((m) => m.id === e.rule);
      if (!rule) return;
      this.#words(box, l.ruleName, () => rule.label, (w) => { if (w) rule.label = w; else delete rule.label; }, false);
      this.#words(box, l.notes, () => rule.notes, (w) => { if (w) rule.notes = w; else delete rule.notes; }, true);
      return;
    }
    const phase = e.phase();
    if (!phase) return;
    const head = document.createElement("div");
    head.className = "why";
    head.innerHTML = `<b></b> · <span></span>`;
    head.querySelector("b")!.textContent = e.slotLabel(e.slot);
    head.querySelector("span")!.textContent = e.stageLabel(phase.id);
    box.append(head);
    const place = phase.places[e.slot];
    if (place) this.#words(box, l.notes, () => place.notes, (w) => { if (w) place.notes = w; else delete place.notes; }, true);
    else { const d = document.createElement("div"); d.className = "hint"; d.textContent = l.noOrder; box.append(d); }
    const slot = e.book.slots.find((s) => s.id === e.slot);
    if (slot) this.#names(box, l.slotName, slot);
    this.#names(box, l.stageName, phase);
  }

  /** What the director told the selected slot's bots at this moment, and why. */
  renderWhy(): void {
    const e = this.#editor;
    const box = this.#body.querySelector(".whys");
    if (!box) return;
    const frame = e.frame;
    box.innerHTML = "";
    if (!frame) return;
    // The selected stage does not hold now: the reasons below are another stage's.
    if (frame.stage && frame.stage !== e.stage && !e.rule) {
      const note = document.createElement("div"); note.className = "hint inactive";
      note.textContent = e.l.stageInactive.replace("{stage}", e.stageLabel(frame.stage));
      box.append(note);
    }
    for (const u of frame.units.filter((x) => x.slot === e.slot && x.kind === "player")) {
      const order = frame.orders[u.id];
      const line = document.createElement("div");
      line.className = "why";
      const off = order ? Math.hypot(order.x - u.x, order.y - u.y) : 0;
      line.textContent = `${e.l.why} · ${u.name}: ${order ? `${whyText(e.l, order.why, { rule: (id) => e.ruleLabel(id), unit: (kind) => e.names.creature(bossOf(e.book.boss).units[kind]!.entry), spell: (id) => e.names.spell(id) })} (${e.num(off, 1, true)} ${e.l.yd})` : "—"}`;
      box.append(line);
    }
  }

  renderChecks(): void {
    const e = this.#editor, l = e.l;
    if (this.#tab !== "results") return;
    const box = this.#body;
    const s = e.recording?.summary;
    box.innerHTML = "";
    const h = document.createElement("h3"); h.textContent = l.checks; box.append(h);
    if (!s) return;
    const row = (label: string, value: string, bad = false) => {
      const d = document.createElement("div"); d.className = `check${bad ? " bad" : ""}`;
      const a = document.createElement("span"); a.textContent = label;
      const b = document.createElement("span"); b.textContent = value;
      d.append(a, b); box.append(d);
    };
    const slot = (id: string | null) => (id ? e.slotLabel(id) : "?");
    const heroic = e.difficulty.endsWith("h");
    // The boss module's checks (BossModule.checks), then the engine's own.
    for (const check of bossOf(e.book.boss).checks) {
      if (check.only?.start !== undefined && check.only.start !== e.start) continue;
      if (check.only?.heroic !== undefined && check.only.heroic !== heroic) continue;
      const value = checkValue(s, check.id) ?? null;
      const text = value === null ? l.none
        : typeof value === "number" ? (check.show === "seconds" ? `${e.num(value / 1000, 1, true)} s` : String(value))
        : value.length ? value.slice(0, 4).map((c) => `${c.name} (${slot(c.slot)})`).join(" → ") : l.none;
      row(fillNames(check.label[e.locale], e.names), text, typeof value === "number" && check.bad !== undefined && value > check.bad);
    }
    if (e.start === "pull") row(l.bossOff, `${e.num(s.bossOff, 1, true)} ${l.yd}`, s.bossOff > 12);
    row(l.deaths, s.deaths.length ? s.deaths.join(", ") : l.none, s.deaths.length > 0);
    row(l.bossHp, `${e.num(s.bossHp, 0)} %`);
    const batch = document.createElement("button");
    batch.textContent = e.batch === "running" ? l.batchRunning : l.batch;
    batch.disabled = e.batch === "running";
    batch.style.marginTop = "10px";
    batch.addEventListener("click", () => e.runBatch());
    box.append(batch);
    if (e.batch && e.batch !== "running") {
      const d = document.createElement("div"); d.className = "hint"; d.textContent = e.batch; box.append(d);
    }
  }
}
