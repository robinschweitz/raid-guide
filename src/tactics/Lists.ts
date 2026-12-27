// The left column, in two sides. The tactic: the fight's orders by their moment (orders.ts), with what the engine brings along.
// The raid: its members, groups, buffs (S5b) and threat hold. A click selects; the stage active at the timeline's moment is marked.

import { Icons, type Sprite } from "./Icons.ts";
import { stageColor, type Editor } from "./Editor.ts";
import { addSlot, OWN_MOVES, setOwnMove, threatChoice, type OwnMove } from "./editing.ts";
import { builtIns, habitOn, habitWords, killSteps, setHabit, stepsOf, type BuiltItem } from "./builtins.ts";
import { BUILTIN_WORDS } from "./builtinWords.ts";
import { unitsOf } from "../engine/builtin.ts";
import { newOrder, orderTitle } from "./NewOrder.ts";
import { actionText, boardOf, momentText, ruleIn, whenText, type Moment, type MomentGroup } from "./orders.ts";
import { addSection, chapterAt, mechanicChapters, raiseSection, removeSection, ruleChapters, sectionsOf, setShown, shownIn, targetChapters, type Section } from "./chapters.ts";
import { fillNames } from "../engine/names.ts";
import type { Picker } from "./Picker.ts";
import { actionIcon, bossSpellIcon, namesOf, slotIcon, whoText } from "./vocabulary.ts";
import { LABELS } from "./labels.ts";
import { FOCUS_MAGIC } from "../engine/character/providers.ts";
import type { BuffsPart } from "./Editor.ts";
import type { OwnRule } from "../engine/playbook.ts";
import { bossOf } from "../engine/bosses/index.ts";
import { CLASS_COLOR } from "../training/Looks.ts";
import { raidMax, sizeOf } from "../engine/raid.ts";

/** `parts`: the parts of the list it stands in; `show`: puts it into others; `fixed`: a line of what is built in. */
interface BuiltRow { name: string; who: string; steps: string[]; icon: Sprite | undefined; on: boolean; selected: boolean; parts: readonly string[] | null; fixed?: true; set?: (on: boolean) => void; show?: (ids: string[]) => void; pick(): void }
const FOLDED_KEY = "wotlk-tactics.folded";
function foldedBefore(): string[] {
  try { const all: unknown = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "[]"); return Array.isArray(all) ? all.filter((x) => typeof x === "string") : []; } catch { return []; }
}
const clock = (ms: number): string => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const isOwnMove = (habit: string): habit is OwnMove => (OWN_MOVES as readonly string[]).includes(habit);

export class Lists {
  readonly #editor: Editor;
  readonly #root: HTMLElement;
  readonly #board: HTMLElement;
  /** The column's side: the fight's orders, or the raid. */
  #side: "tactic" | "raid" = "tactic";
  #search = "";
  /** The parts opened by hand; the one of the order or stage shown is open too. */
  readonly #opened = new Set<string>();
  /** The moments folded inside the parts (#foldKey), and what was picked when the list was last drawn. */
  readonly #folded = new Set<string>(foldedBefore());
  #pick = "";
  /** The own group whose name is being written. */
  #naming: string | null = null;
  /** The order being dragged: puts it into parts of the list. */
  #dragged: ((ids: string[]) => void) | null = null;
  /** The chapter at each frame of the run. */
  #chapters: (string | null)[] = [];
  /** Each chapter's first moment in the run (ms). */
  readonly #times = new Map<string, number>();
  readonly #picker: Picker;
  readonly #slots: HTMLElement;
  readonly #raid: HTMLElement;
  readonly #threat: HTMLElement;
  readonly #buffs: HTMLElement;

  constructor(root: HTMLElement, editor: Editor, picker: Picker) {
    this.#editor = editor;
    this.#picker = picker;
    const l = editor.l;
    root.innerHTML = `<div class="tabs side"><button data-side="tactic"></button><button data-side="raid"></button></div>
      <div class="side-tactic"><button class="new-order primary"></button><input class="order-search" type="search"><div class="board"></div></div>
      <div class="side-raid"><h3 class="h-raid"></h3><ul class="raid"></ul><h3 class="h-slots"></h3><ul class="slots"></ul><h3 class="h-buffs"></h3><ul class="buffs"></ul>
        <h3 class="h-threat"></h3><ul class="threat"></ul></div>`;
    this.#root = root;
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-side]")) {
      const side = button.dataset["side"] as "tactic" | "raid";
      button.textContent = l.board[side];
      button.addEventListener("click", () => { this.#side = side; this.#showSide(); });
    }
    const add = root.querySelector<HTMLButtonElement>(".new-order")!;
    add.textContent = l.board.add;
    add.addEventListener("click", () => newOrder(editor, picker));
    const search = root.querySelector<HTMLInputElement>(".order-search")!;
    search.placeholder = search.ariaLabel = l.board.search;
    search.addEventListener("input", () => { this.#search = search.value; this.#renderBoard(); });
    root.querySelector(".h-slots")!.textContent = l.slots;
    root.querySelector(".h-raid")!.textContent = l.raid;
    root.querySelector(".h-threat")!.textContent = l.threat.heading;
    root.querySelector(".h-buffs")!.textContent = l.buffs.heading;
    this.#board = root.querySelector(".board")!;
    this.#slots = root.querySelector(".slots")!;
    this.#raid = root.querySelector(".raid")!;
    this.#threat = root.querySelector(".threat")!;
    this.#buffs = root.querySelector(".buffs")!;
    this.#showSide();
  }

  #showSide(): void {
    for (const button of this.#root.querySelectorAll<HTMLButtonElement>("[data-side]")) button.setAttribute("aria-pressed", String(button.dataset["side"] === this.#side));
    this.#root.querySelector<HTMLElement>(".side-tactic")!.hidden = this.#side !== "tactic";
    this.#root.querySelector<HTMLElement>(".side-raid")!.hidden = this.#side !== "raid";
  }

  render(): void {
    this.#renderBoard();
    this.#renderRaid();
    this.#renderSlots();
    this.#renderThreat();
    this.#renderBuffs();
  }

  /** Only the marker of the chapter and the stage there are now (each moment of a playing run). */
  markActive(): void {
    const e = this.#editor, active = e.frame?.stage ?? null, chapter = e.frame ? this.#chapters[e.recording!.frames.indexOf(e.frame)] ?? null : null;
    for (const li of this.#board.querySelectorAll<HTMLElement>("[data-stage]")) li.classList.toggle("active", li.dataset["stage"] === active);
    for (const head of this.#board.querySelectorAll<HTMLElement>("[data-chapter]")) head.classList.toggle("active", head.dataset["chapter"] === chapter);
  }

  /** A list row on the shared grid: colour bar, icon (or an empty cell), name, an optional badge. */
  #row(color: string, icon: HTMLElement | undefined, name: string, badge: string | undefined): HTMLLIElement {
    const li = document.createElement("li");
    const chip = document.createElement("span"); chip.className = "chip"; chip.style.background = color;
    const label = document.createElement("span"); label.textContent = name;
    const empty = document.createElement("span"); empty.className = "noicon";
    li.append(chip, icon ?? empty, label);
    if (badge) { const b = document.createElement("span"); b.className = "badge"; b.textContent = badge; li.append(b); }
    return li;
  }

  /**
   * The fight's orders in the parts of the fight and the owner's own groups (chapters.ts), in each by their moment (orders.ts boardOf): where
   * everyone stands in a stage, the owner's orders, each named by what it does, and what the engine brings along (builtins.ts): the boss's
   * ready-made rules, the kill order; the raid's habits and what is built in are parts of their own, at the end. Each order has a switch, and can
   * be dragged into another part. Orders of the other modes are only counted.
   */
  #renderBoard(): void {
    const e = this.#editor, w = e.l.board, n = namesOf(e), root = this.#board, top = this.#root.scrollTop, module = bossOf(e.book.boss);
    root.innerHTML = "";
    const heroic = e.difficulty.endsWith("h"), size = sizeOf(e.difficulty);
    const words = (rule: OwnRule) => `${orderTitle(e, rule)} ${whenText(n, rule)} ${actionText(n, rule.do)} ${rule.slots.map((s) => e.slotLabel(s)).join(" ")}`;
    const wanted = this.#search.trim().toLowerCase();
    const all = builtIns(e.book, e.targets()).flatMap(({ moment, item }) => (item.kind === "habit" && item.habit === "fixed" ? this.#fixed() : [this.#built(item)]).map((row) => ({ moment, item, row })));
    const fits = ({ item }: (typeof all)[number]) => item.kind === "habit" || ruleIn(item.kind === "rule" ? item.rule : item.entry, heroic, size);
    const built = all.filter((x) => fits(x) && (!wanted || `${x.row.name} ${x.row.who} ${x.row.steps.join(" ")} ${momentText(n, x.moment)}`.toLowerCase().includes(wanted))).map(({ moment, row }) => ({ moment, item: row }));
    const groups = boardOf(e.book, heroic, size, this.#search, words, e.met, built);
    const sections = sectionsOf(module, e.book, groups, (x) => "rule" in x ? shownIn(module, e.book, x.rule.shown) ?? ruleChapters(module, e.book, x.rule) : x.built.parts, !wanted);
    this.#showPicked(sections);
    for (const section of sections) {
      const single = section.kind === "moment" && section.key !== "always" || section.kind === "rest", first = section.groups[0];
      const phase = single && first?.moment.stage !== undefined ? e.phase(first.moment.stage) : undefined;
      const count = section.groups.reduce((sum, g) => sum + g.rules.length + g.built.length, 0);
      const details = document.createElement("details"); details.className = `moment ${section.kind}`;
      details.open = wanted !== "" || this.#opened.has(section.key);
      details.dataset["section"] = section.key;
      const head = document.createElement("summary");
      if (phase) { head.dataset["stage"] = phase.id; head.title = e.triggerLabel(phase.when); }
      if (section.kind === "chapter") head.dataset["chapter"] = section.key;
      const chip = document.createElement("span"); chip.className = "chip";
      const stages = section.groups.flatMap((g) => (g.moment.stage === undefined ? [] : [e.book.phases.findIndex((p) => p.id === g.moment.stage)]));
      chip.style.background = section.kind === "own" ? "#ffd200" : stages.length ? stageColor(stages[0]!) : "#6b7685";
      const icon = single && first ? this.#momentIcon(first.moment) : undefined;
      const name = document.createElement("span"); name.className = "moment-name";
      name.textContent = section.label ? fillNames(section.label[e.locale], e.names) : momentText(n, first?.moment ?? { key: "always" });
      head.append(chip, ...(icon ? [icon] : []), name);
      if (section.kind === "own") this.#ownHead(head, name, section.key);
      if (section.kind === "chapter") {
        const go = this.#small("", w.toPhase, () => { const at = this.#times.get(section.key); if (at !== undefined) e.seek(at); });
        go.classList.add("chapter-time"); head.append(go);
      }
      if (count) { const badge = document.createElement("span"); badge.className = "badge"; badge.textContent = String(count); head.append(badge); }
      head.addEventListener("click", () => { if (details.open) this.#opened.delete(section.key); else this.#opened.add(section.key); });
      details.append(head);
      if (section.kind === "own" || section.kind === "chapter") this.#dropOn(details, section.key);
      if (section.kind === "own" && !count) { const hint = document.createElement("div"); hint.className = "hint"; hint.textContent = w.groupHint; details.append(hint); }
      const folds = section.groups.map((group) => { const parts = this.#group(group, single, this.#foldKey(section.key, group.moment)); details.append(parts); return parts; }).filter((x) => x instanceof HTMLDetailsElement);
      if (folds.length > 1 && !wanted) {
        const all = this.#small("", w.foldAll, () => {
          const open = !folds.some((f) => f.open);
          for (const f of folds) { f.open = open; this.#fold(f.dataset["fold"]!, !open); }
          // With the part itself closed there would be nothing to see of it.
          if (!details.open) { details.open = true; this.#opened.add(section.key); }
        });
        all.classList.add("fold-all");
        head.insertBefore(all, name.nextSibling);
      }
      root.append(details);
    }
    if (!wanted) {
      const add = document.createElement("button"); add.className = "add"; add.textContent = w.groupAdd; add.title = w.groupHint;
      add.addEventListener("click", () => {
        let id = "";
        e.edit(() => { id = addSection(e.book, { enGB: LABELS.enGB.board.groupNew, deDE: LABELS.deDE.board.groupNew }); });
        this.#opened.add(id); this.#naming = id;
        this.#renderBoard();
      });
      root.append(add);
    }
    const note = (text: string) => { const d = document.createElement("div"); d.className = "hint"; d.textContent = text; root.append(d); };
    if (!groups.length) note(w.nothing);
    const others = (e.book.rules ?? []).filter((r) => !ruleIn(r, heroic, size)).length + all.filter((x) => !fits(x)).length;
    if (others) note(w.others.replace("{n}", String(others)));
    this.renderTimes();
    this.#root.scrollTop = top;
    const naming = root.querySelector<HTMLInputElement>("input.group-name");
    if (naming) { naming.scrollIntoView({ block: "nearest" }); naming.focus(); naming.select(); }
  }

  #momentIcon(moment: Moment): HTMLElement | undefined {
    const e = this.#editor, icon = moment.spell !== undefined ? bossSpellIcon(e, moment.spell) : moment.unit !== undefined ? e.icons?.spell(moment.unit) : undefined;
    return icon && Icons.element(icon, 18);
  }

  /** One moment's orders; `single`: its part of the list is named by it already. */
  #group({ moment, rules, built }: MomentGroup<BuiltRow>, single: boolean, fold: string): HTMLElement {
    const e = this.#editor, w = e.l.board, n = namesOf(e), ul = document.createElement("ul"), phase = moment.stage === undefined ? undefined : e.phase(moment.stage);
    if (phase && !this.#search) {
      const li = this.#row("transparent", undefined, w.places, undefined);
      li.classList.toggle("selected", phase.id === e.stage && this.#placesShown());
      li.addEventListener("click", () => e.selectStage(phase.id));
      ul.append(li);
    }
    for (const rule of rules) {
      const sprite = actionIcon(e, rule.do), li = this.#row("transparent", sprite ? Icons.element(sprite, 20) : undefined, orderTitle(e, rule), undefined);
      const who = document.createElement("small"); who.textContent = whoText(e, rule.slots);
      li.children[2]!.append(who);
      li.title = `${whenText(n, rule)} → ${actionText(n, rule.do)}`;
      li.classList.toggle("selected", rule.id === e.own);
      li.classList.toggle("off", rule.off === true);
      li.append(this.#switch(!rule.off, orderTitle(e, rule), (on) => { if (on) delete rule.off; else rule.off = true; }));
      li.addEventListener("click", () => e.selectOwn(rule.id));
      this.#draggable(li, (ids) => setShown(rule, ids));
      ul.append(li);
    }
    for (const row of built) {
      const li = this.#row("transparent", row.icon ? Icons.element(row.icon, 20) : undefined, row.name, undefined);
      if (row.who) { const who = document.createElement("small"); who.textContent = row.who; li.children[2]!.append(who); }
      li.title = row.fixed ? w.locked : row.steps.join("\n").replace(/\{v:\w+\}/g, "…");
      li.classList.toggle("selected", row.selected && !row.fixed);
      li.classList.toggle("off", !row.on);
      li.classList.toggle("fixed", row.fixed === true);
      if (row.fixed) { const lock = document.createElement("span"); lock.className = "lock"; lock.textContent = "🔒"; li.append(lock); }
      if (row.set) li.append(this.#switch(row.on, row.name, row.set));
      li.addEventListener("click", row.pick);
      if (row.show) this.#draggable(li, row.show);
      ul.append(li);
    }
    if (single || !ul.childElementCount) return ul;
    const details = document.createElement("details"); details.className = "fold"; details.dataset["fold"] = fold;
    details.open = this.#search !== "" || !this.#folded.has(fold);
    const head = document.createElement("summary"), icon = this.#momentIcon(moment), text = document.createElement("span");
    text.textContent = moment.key === "always" ? w.further : momentText(n, moment);
    if (phase) { head.dataset["stage"] = phase.id; head.title = e.triggerLabel(phase.when); }
    const count = document.createElement("span"); count.className = "badge"; count.textContent = String(ul.childElementCount);
    head.append(...(icon ? [icon] : []), text, count);
    head.addEventListener("click", () => this.#fold(fold, details.open));
    details.append(head, ul);
    return details;
  }

  #foldKey(section: string, moment: Moment): string { return `${this.#editor.book.boss} ${section} ${moment.key}`; }
  /** Folds one moment of a part, or unfolds it; the browser keeps it. */
  #fold(key: string, folded: boolean): void {
    if (this.#search) return;
    if (folded) this.#folded.add(key); else this.#folded.delete(key);
    try { localStorage.setItem(FOLDED_KEY, JSON.stringify([...this.#folded])); } catch { /* not remembered */ }
  }

  /** What has just been picked can be seen: if it stands in no open part, the first one it is in opens. What is closed after that stays closed. */
  #showPicked(sections: readonly Section<BuiltRow>[]): void {
    const e = this.#editor, stage = this.#placesShown() ? e.stage : null, pick = [e.book.boss, e.own, e.rule, e.target, e.habit, stage].join(" ");
    if (pick === this.#pick) return;
    this.#pick = pick;
    const places = sections.flatMap((s) => s.groups.filter((g) => g.rules.some((r) => r.id === e.own) || g.built.some((r) => r.selected && !r.fixed) || (stage !== null && g.moment.stage === stage))
      .map((g) => ({ section: s.key, fold: this.#foldKey(s.key, g.moment) })));
    if (!places.length || places.some((p) => this.#opened.has(p.section) && !this.#folded.has(p.fold))) return;
    const to = places.find((p) => this.#opened.has(p.section)) ?? places[0]!;
    this.#opened.add(to.section);
    if (this.#folded.has(to.fold)) this.#fold(to.fold, false);
  }

  /** A small button in a part's head; it does not open or close it. */
  #small(text: string, title: string, press: () => void): HTMLButtonElement {
    const b = document.createElement("button"); b.className = "small"; b.textContent = text; b.title = title; b.ariaLabel = title;
    b.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); press(); });
    return b;
  }

  /** An own group's head: its name (a field while it is being named), a new order in it, up, delete. */
  #ownHead(head: HTMLElement, name: HTMLElement, id: string): void {
    const e = this.#editor, w = e.l.board, section = e.book.sections!.find((s) => s.id === id)!;
    if (this.#naming === id) {
      const input = document.createElement("input"); input.className = "group-name"; input.value = section.label[e.locale]; input.ariaLabel = w.groupRename;
      input.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); });
      const done = (keep: boolean) => {
        if (this.#naming !== id) return;
        this.#naming = null;
        const text = input.value.trim();
        // Both languages while the other still has the name it was made with or the same one; else only the page's.
        if (keep && text && text !== section.label[e.locale]) e.edit(() => {
          for (const other of e.languages()) if (other === e.locale || section.label[other] === section.label[e.locale] || section.label[other] === LABELS[other].board.groupNew) section.label[other] = text;
        });
        else this.#renderBoard();
      };
      input.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Enter") done(true); if (ev.key === "Escape") done(false); });
      // The space bar in a summary would open and close it.
      input.addEventListener("keyup", (ev) => { if (ev.key === " ") ev.preventDefault(); });
      input.addEventListener("blur", () => done(true));
      name.replaceWith(input);
    }
    head.append(this.#small("✎", w.groupRename, () => { this.#naming = id; this.#renderBoard(); }),
      this.#small("+", w.addHere, () => { this.#opened.add(id); newOrder(e, this.#picker, [], id); }),
      ...(e.book.sections!.length > 1 ? [this.#small("↑", w.groupUp, () => e.edit(() => raiseSection(e.book, id)))] : []),
      this.#small("×", w.groupRemove, () => e.edit(() => removeSection(e.book, id))));
  }

  /** An order's row can be dragged into another part of the list. */
  #draggable(li: HTMLElement, show: (ids: string[]) => void): void {
    li.draggable = true;
    li.addEventListener("dragstart", (ev) => { this.#dragged = show; ev.dataTransfer?.setData("text/plain", ""); });
    li.addEventListener("dragend", () => { this.#dragged = null; });
  }
  #dropOn(part: HTMLElement, id: string): void {
    part.addEventListener("dragover", (ev) => { if (this.#dragged) { ev.preventDefault(); part.classList.add("drop"); } });
    part.addEventListener("dragleave", (ev) => { if (!part.contains(ev.relatedTarget as Node | null)) part.classList.remove("drop"); });
    part.addEventListener("drop", (ev) => {
      ev.preventDefault();
      const show = this.#dragged;
      this.#dragged = null;
      part.classList.remove("drop");
      if (show) { this.#opened.add(id); this.#editor.edit(() => show([id])); }
    });
  }

  /** When each chapter begins in the run, on its head's button, and the marker of the one there is now. */
  renderTimes(): void {
    const e = this.#editor, frames = e.recording?.frames ?? [], zero = e.recording?.summary.engaged ?? 0;
    this.#chapters = chapterAt(bossOf(e.book.boss), e.book, frames);
    this.#times.clear();
    this.#chapters.forEach((id, i) => { if (id !== null && !this.#times.has(id)) this.#times.set(id, frames[i]!.t); });
    for (const head of this.#board.querySelectorAll<HTMLElement>("[data-chapter]")) {
      const at = this.#times.get(head.dataset["chapter"]!), button = head.querySelector<HTMLElement>(".chapter-time")!;
      button.hidden = at === undefined;
      button.textContent = at === undefined ? "" : clock(at - zero);
    }
    this.markActive();
  }

  /** What is built in at this boss, a row a line; those of a chapter stand there too. */
  #fixed(): BuiltRow[] {
    const e = this.#editor, lines = bossOf(e.book.boss).fixed ?? [];
    return habitWords(e, "fixed").steps.map((text, i) => ({ name: text, who: "", steps: [], icon: undefined, on: true, selected: e.habit === "fixed", fixed: true, parts: lines[i]?.in ? [...lines[i].in, "fixed"] : null, pick: () => e.selectHabit("fixed") }));
  }

  /** What the engine brings along, as a row of the board. */
  #built(item: BuiltItem): BuiltRow {
    const e = this.#editor, w = BUILTIN_WORDS[e.locale], module = bossOf(e.book.boss);
    if (item.kind === "rule") {
      const { rule } = item, def = bossOf(e.book.boss).mechanics[rule.kind]!, name = e.ruleLabel(rule.id);
      return { name, who: whoText(e, rule.slots), steps: stepsOf(e, rule), icon: e.icons?.spell(def.rule === "reach" ? unitsOf(def)[0]! : def.icon), on: !rule.off, selected: rule.id === e.rule,
        parts: shownIn(module, e.book, rule.shown) ?? mechanicChapters(module, e.book, rule), show: (ids) => setShown(rule, ids),
        set: (on) => { if (on) delete rule.off; else rule.off = true; }, pick: () => e.selectRule(rule.id) };
    }
    if (item.kind === "target") {
      const { entry, index } = item;
      return { name: w.killName, who: `${w.killNth.replace("{n}", String(index + 1))} · ${whoText(e, entry.slots)}`, steps: killSteps(e, entry), icon: e.icons?.raidTarget(8), on: !entry.off, selected: index === e.target,
        parts: shownIn(module, e.book, entry.shown) ?? targetChapters(module, e.book, entry), show: (ids) => setShown(e.ownTargets()[index]!, ids),
        set: (on) => { const own = e.ownTargets()[index]!; if (on) delete own.off; else own.off = true; }, pick: () => e.selectTarget(index) };
    }
    const { habit } = item, words = habitWords(e, habit);
    return { ...words, who: "", icon: undefined, on: habitOn(e.book, habit), selected: habit === e.habit, parts: null, pick: () => e.selectHabit(habit),
      ...(habit === "fixed" ? {} : { set: (on: boolean) => { if (isOwnMove(habit)) setOwnMove(e.book, habit, on); else setHabit(e.book, habit, on); } }) };
  }

  /** An order's switch at the end of its row. */
  #switch(on: boolean, name: string, set: (on: boolean) => void): HTMLInputElement {
    const e = this.#editor, w = BUILTIN_WORDS[e.locale], box = document.createElement("input");
    box.type = "checkbox"; box.className = "switch"; box.checked = on; box.title = on ? w.off : w.on; box.ariaLabel = `${name}: ${on ? w.off : w.on}`;
    box.addEventListener("click", (ev) => ev.stopPropagation());
    box.addEventListener("change", () => e.edit(() => set(box.checked)));
    return box;
  }

  /** Whether the right column shows a group's place in the stage. */
  #placesShown(): boolean { const e = this.#editor; return !e.own && !e.rule && e.target === null && e.habit === null && e.member === null && !e.threat && !e.buffs; }

  /** The raid's setup (raid.ts): a row a player, its class icon and role; a button adds one. */
  #renderRaid(): void {
    const e = this.#editor, l = e.l;
    const ul = this.#raid;
    ul.innerHTML = "";
    const raid = e.raid();
    raid.forEach((m, index) => {
      const icon = e.icons?.classIcon(m.cls);
      const li = this.#row(CLASS_COLOR[m.cls] ?? "#888", icon ? Icons.element(icon, 20) : undefined, `${m.name} · ${l.roles[m.role] ?? m.role}`, undefined);
      li.classList.toggle("selected", index === e.member);
      li.addEventListener("click", () => e.selectMember(index));
      ul.append(li);
    });
    const add = document.createElement("button");
    add.className = "add"; add.textContent = l.raidAdd;
    const max = raidMax(sizeOf(e.difficulty));
    add.disabled = raid.length >= max;
    if (add.disabled) add.title = l.raidFull.replace("{count}", String(max));
    add.addEventListener("click", () => {
      const base = l.roles["ranged"]!;
      let n = raid.length + 1;
      while (raid.some((m) => m.name === `${base} ${n}`)) n++;
      e.edit(() => { e.ownRaid().push({ name: `${base} ${n}`, cls: "mage", role: "ranged" }); });
      e.selectMember(e.raid().length - 1);
    });
    const li = document.createElement("li"); li.style.display = "block"; li.style.cursor = "default"; li.append(add);
    ul.append(li);
  }

  #renderSlots(): void {
    const e = this.#editor;
    const ul = this.#slots;
    ul.innerHTML = "";
    const frame = e.frame;
    for (const slot of e.book.slots) {
      const icon = slotIcon(e, slot.who);
      const members = frame?.units.filter((u) => u.slot === slot.id).map((u) => u.name) ?? [];
      // A group that holds no one (the raid setup has none of its role) is marked.
      const li = this.#row(slot.color ?? "#888", icon ? Icons.element(icon, 20) : undefined, `${e.slotLabel(slot.id)}${members.length ? ` (${members.join(", ")})` : ""}`, frame && !members.length ? e.l.slotEmpty : undefined);
      li.classList.toggle("selected", slot.id === e.slot && !e.rule && !e.own && e.target === null && e.habit === null);
      li.addEventListener("click", () => e.selectSlot(slot.id));
      ul.append(li);
    }
    {
      // A new group cut from the selected one (editing.ts addSlot).
      const add = document.createElement("button");
      add.className = "add"; add.textContent = e.l.group.add;
      add.addEventListener("click", () => {
        let id = "";
        const like = e.book.slots.some((s) => s.id === e.slot) ? e.slot : e.book.slots.at(-1)!.id;
        e.edit(() => { id = addSlot(e.book, { enGB: LABELS.enGB.group.newName, deDE: LABELS.deDE.group.newName }, like); });
        e.selectSlot(id);
      });
      const li = document.createElement("li"); li.style.display = "block"; li.style.cursor = "default"; li.append(add);
      ul.append(li);
    }
  }

  /** The damage dealers' threat hold for this boss (the playbook's threatHold): one row, its choice and numbers. */
  #renderThreat(): void {
    const e = this.#editor;
    const ul = this.#threat;
    ul.innerHTML = "";
    const li = this.#row("#c8a060", undefined, threatLine(e), undefined);
    li.classList.toggle("selected", e.threat);
    li.addEventListener("click", () => e.selectThreat());
    ul.append(li);
  }

  /**
   * The raid's buffs the playbook chooses (its `buffs`, src/engine/raidChoices.ts; S5b): the blessings, the judgements and Focus Magic,
   * each with whose choice it is (mod-playerbots', the default, the owner's) or that the raid has nobody to give it.
   */
  #renderBuffs(): void {
    const e = this.#editor, l = e.l.buffs;
    const ul = this.#buffs;
    ul.innerHTML = "";
    const raid = e.raid(), b = e.book.buffs;
    const paladins = raid.some((m) => m.cls === "paladin"), mages = raid.some((m) => m.cls === "mage");
    const rows: [BuffsPart, string, string][] = [
      ["blessings", l.blessings, !paladins ? l.none : b?.blessings ? l.own : l.planner],
      ["judgements", l.judgements, !paladins ? l.none : b?.judgements ? l.own : l.default],
      ["focusMagic", e.names.spells.get(FOCUS_MAGIC) ?? "", !mages ? l.none : b?.focusMagic ? l.own : l.planner],
    ];
    for (const [part, name, summary] of rows) {
      const li = this.#row("#90b8c8", undefined, `${name} · ${summary}`, undefined);
      li.classList.toggle("selected", e.buffs === part);
      li.addEventListener("click", () => e.selectBuffs(part));
      ul.append(li);
    }
  }
}

/** The threat hold's line: "classic (absent)", or the preset's name (or "own values") with its numbers. */
export function threatLine(e: Pick<Editor, "book" | "l" | "num">): string {
  const t = e.l.threat, choice = threatChoice(e.book);
  if (choice === "absent") return t.absent;
  const hold = e.book.threatHold!;
  const name = choice === "custom" ? t.custom : t.presets[choice];
  if ("off" in hold) return `${name} · ${t.off}`;
  const numbers = t.summary.replace("{share}", e.num(hold.share * 100, 0)).replace("{aoe}", e.num(hold.aoeShare * 100, 0))
    .replace("{against}", hold.against === "topTank" ? t.againstTopTank : t.againstVictim);
  return `${name} · ${numbers}`;
}
