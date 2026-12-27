// The left column, in two sides. The tactic: the fight's orders by their moment (orders.ts), with what the engine brings along.
// The raid: its members, groups, buffs (S5b) and threat hold. A click selects; the stage active at the timeline's moment is marked.

import { Icons, type Sprite } from "./Icons.ts";
import { stageColor, type Editor } from "./Editor.ts";
import { addSlot, OWN_MOVES, setOwnMove, threatChoice, type OwnMove } from "./editing.ts";
import { builtIns, habitOn, habitWords, killSteps, setHabit, stepsOf, type BuiltItem } from "./builtins.ts";
import { BUILTIN_WORDS } from "./builtinWords.ts";
import { unitsOf } from "../engine/builtin.ts";
import { newOrder, orderTitle } from "./NewOrder.ts";
import { actionText, boardOf, momentText, ruleIn, whenText } from "./orders.ts";
import type { Picker } from "./Picker.ts";
import { actionIcon, bossSpellIcon, namesOf, slotIcon, whoText } from "./vocabulary.ts";
import { LABELS } from "./labels.ts";
import { FOCUS_MAGIC } from "../engine/character/providers.ts";
import type { BuffsPart } from "./Editor.ts";
import type { OwnRule } from "../engine/playbook.ts";
import { bossOf } from "../engine/bosses/index.ts";
import { CLASS_COLOR } from "../training/Looks.ts";
import { raidMax, sizeOf } from "../engine/raid.ts";

interface BuiltRow { name: string; who: string; steps: string[]; icon: Sprite | undefined; on: boolean; selected: boolean; set?: (on: boolean) => void; pick(): void }
const isOwnMove = (habit: string): habit is OwnMove => (OWN_MOVES as readonly string[]).includes(habit);

export class Lists {
  readonly #editor: Editor;
  readonly #root: HTMLElement;
  readonly #board: HTMLElement;
  /** The column's side: the fight's orders, or the raid. */
  #side: "tactic" | "raid" = "tactic";
  #search = "";
  /** The moments opened by hand; the one of the order or stage shown is open too. */
  readonly #opened = new Set<string>();
  readonly #slots: HTMLElement;
  readonly #raid: HTMLElement;
  readonly #threat: HTMLElement;
  readonly #buffs: HTMLElement;

  constructor(root: HTMLElement, editor: Editor, picker: Picker) {
    this.#editor = editor;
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

  /** Only the active stage's marker (each moment of a playing run). */
  markActive(): void {
    const active = this.#editor.frame?.stage ?? null;
    for (const li of this.#board.querySelectorAll<HTMLElement>("[data-stage]")) li.classList.toggle("active", li.dataset["stage"] === active);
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
   * The fight's orders by their moment (orders.ts boardOf): a heading for each stage and each sign, under it where everyone stands in that
   * stage, the owner's orders, each named by what it does, and what the engine brings along for that moment (builtins.ts): the boss's
   * ready-made rules, the kill order, the raid's habits. Each has a switch. Orders of the other modes are only counted.
   */
  #renderBoard(): void {
    const e = this.#editor, w = e.l.board, n = namesOf(e), root = this.#board, top = this.#root.scrollTop;
    root.innerHTML = "";
    const heroic = e.difficulty.endsWith("h"), size = sizeOf(e.difficulty);
    const words = (rule: OwnRule) => `${orderTitle(e, rule)} ${whenText(n, rule)} ${actionText(n, rule.do)} ${rule.slots.map((s) => e.slotLabel(s)).join(" ")}`;
    const wanted = this.#search.trim().toLowerCase(), all = builtIns(e.book, e.targets()).map((x) => ({ ...x, row: this.#built(x.item) }));
    const fits = ({ item }: (typeof all)[number]) => item.kind === "habit" || ruleIn(item.kind === "rule" ? item.rule : item.entry, heroic, size);
    const built = all.filter((x) => fits(x) && (!wanted || `${x.row.name} ${x.row.who} ${x.row.steps.join(" ")} ${momentText(n, x.moment)}`.toLowerCase().includes(wanted))).map(({ moment, row }) => ({ moment, item: row }));
    const groups = boardOf(e.book, heroic, size, this.#search, words, e.met, built);
    for (const { moment, rules, built: rows } of groups) {
      const phase = moment.stage === undefined ? undefined : e.phase(moment.stage);
      const shown = rules.some((r) => r.id === e.own) || rows.some((r) => r.selected) || (phase !== undefined && phase.id === e.stage && this.#placesShown());
      const details = document.createElement("details"); details.className = "moment";
      details.open = this.#search !== "" || shown || this.#opened.has(moment.key);
      const head = document.createElement("summary");
      if (phase) { head.dataset["stage"] = phase.id; head.title = e.triggerLabel(phase.when); }
      const chip = document.createElement("span"); chip.className = "chip"; chip.style.background = phase ? stageColor(e.book.phases.indexOf(phase)) : "#6b7685";
      const icon = moment.spell !== undefined ? bossSpellIcon(e, moment.spell) : moment.unit !== undefined ? e.icons?.spell(moment.unit) : undefined;
      const name = document.createElement("span"); name.className = "moment-name"; name.textContent = momentText(n, moment);
      head.append(chip, ...(icon ? [Icons.element(icon, 18)] : []), name);
      if (rules.length + rows.length) { const count = document.createElement("span"); count.className = "badge"; count.textContent = String(rules.length + rows.length); head.append(count); }
      head.addEventListener("click", () => { if (details.open) this.#opened.delete(moment.key); else this.#opened.add(moment.key); });
      const ul = document.createElement("ul");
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
        ul.append(li);
      }
      for (const row of rows) {
        const li = this.#row("transparent", row.icon ? Icons.element(row.icon, 20) : undefined, row.name, undefined);
        const who = document.createElement("small"); who.textContent = row.who;
        li.children[2]!.append(who);
        li.title = row.steps.join("\n").replace(/\{v:\w+\}/g, "…");
        li.classList.toggle("selected", row.selected);
        li.classList.toggle("off", !row.on);
        if (row.set) li.append(this.#switch(row.on, row.name, row.set));
        li.addEventListener("click", row.pick);
        ul.append(li);
      }
      details.append(head, ul);
      root.append(details);
    }
    const note = (text: string) => { const d = document.createElement("div"); d.className = "hint"; d.textContent = text; root.append(d); };
    if (!groups.length) note(w.nothing);
    const others = (e.book.rules ?? []).filter((r) => !ruleIn(r, heroic, size)).length + all.filter((x) => !fits(x)).length;
    if (others) note(w.others.replace("{n}", String(others)));
    this.markActive();
    this.#root.scrollTop = top;
  }

  /** What the engine brings along, as a row of the board. */
  #built(item: BuiltItem): BuiltRow {
    const e = this.#editor, w = BUILTIN_WORDS[e.locale];
    if (item.kind === "rule") {
      const { rule } = item, def = bossOf(e.book.boss).mechanics[rule.kind]!, name = e.ruleLabel(rule.id);
      return { name, who: whoText(e, rule.slots), steps: stepsOf(e, rule), icon: e.icons?.spell(def.rule === "reach" ? unitsOf(def)[0]! : def.icon), on: !rule.off, selected: rule.id === e.rule,
        set: (on) => { if (on) delete rule.off; else rule.off = true; }, pick: () => e.selectRule(rule.id) };
    }
    if (item.kind === "target") {
      const { entry, index } = item;
      return { name: w.killName, who: `${w.killNth.replace("{n}", String(index + 1))} · ${whoText(e, entry.slots)}`, steps: killSteps(e, entry), icon: e.icons?.raidTarget(8), on: !entry.off, selected: index === e.target,
        set: (on) => { const own = e.ownTargets()[index]!; if (on) delete own.off; else own.off = true; }, pick: () => e.selectTarget(index) };
    }
    const { habit } = item, words = habitWords(e, habit);
    return { ...words, who: "", icon: undefined, on: habitOn(e.book, habit), selected: habit === e.habit, pick: () => e.selectHabit(habit),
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
