// The left column: the stages (first match wins), the groups with their members, the rules over every
// stage, the kill order, the threat hold and the raid's buffs (S5b). A click selects; the stage active at the timeline's moment is marked.

import { Icons, type Sprite } from "./Icons.ts";
import { stageColor, type Editor } from "./Editor.ts";
import { addDivineSacrificeRule, addHeroismRule, addOwnRule, addPriestRule, addSlot, OWN_MOVES, setOwnMove, splitStages, threatChoice } from "./editing.ts";
import { LABELS } from "./labels.ts";
import { DIVINE_SACRIFICE, FOCUS_MAGIC, HEROISM, PAIN_SUPPRESSION, POWER_INFUSION } from "../engine/character/providers.ts";
import type { BuffsPart } from "./Editor.ts";
import type { Phase } from "../engine/playbook.ts";
import { bossOf } from "../engine/bosses/index.ts";
import { CLASS_COLOR } from "../training/Looks.ts";
import { raidMax, sizeOf } from "../engine/raid.ts";

export class Lists {
  readonly #editor: Editor;
  readonly #stages: HTMLElement;
  readonly #slots: HTMLElement;
  readonly #raid: HTMLElement;
  readonly #rules: HTMLElement;
  readonly #targets: HTMLElement;
  readonly #threat: HTMLElement;
  readonly #buffs: HTMLElement;
  readonly #moves: HTMLElement;

  constructor(root: HTMLElement, editor: Editor) {
    this.#editor = editor;
    const l = editor.l;
    root.innerHTML = `<h3 class="h-stages"></h3><ul class="stages"></ul><h3 class="h-raid"></h3><ul class="raid"></ul><h3 class="h-slots"></h3><ul class="slots"></ul><h3 class="h-rules"></h3><ul class="rules"></ul><h3 class="h-targets"></h3><ul class="targets"></ul><h3 class="h-threat"></h3><ul class="threat"></ul><h3 class="h-moves"></h3><ul class="moves"></ul><h3 class="h-buffs"></h3><ul class="buffs"></ul>`;
    root.querySelector(".h-stages")!.textContent = l.stages;
    root.querySelector(".h-slots")!.textContent = l.slots;
    root.querySelector(".h-raid")!.textContent = l.raid;
    root.querySelector(".h-rules")!.textContent = l.rules;
    root.querySelector(".h-targets")!.textContent = l.targets;
    root.querySelector(".h-threat")!.textContent = l.threat.heading;
    root.querySelector(".h-buffs")!.textContent = l.buffs.heading;
    root.querySelector(".h-moves")!.textContent = l.moves.heading;
    this.#stages = root.querySelector(".stages")!;
    this.#slots = root.querySelector(".slots")!;
    this.#raid = root.querySelector(".raid")!;
    this.#rules = root.querySelector(".rules")!;
    this.#targets = root.querySelector(".targets")!;
    this.#threat = root.querySelector(".threat")!;
    this.#buffs = root.querySelector(".buffs")!;
    this.#moves = root.querySelector(".moves")!;
  }

  render(): void {
    this.#renderStages();
    this.#renderRaid();
    this.#renderSlots();
    this.#renderRules();
    this.#renderTargets();
    this.#renderThreat();
    this.#renderMoves();
    this.#renderBuffs();
  }

  /** Only the active stage's marker (each moment of a playing run). */
  markActive(): void {
    const active = this.#editor.frame?.stage ?? null;
    for (const li of this.#stages.querySelectorAll<HTMLElement>("li[data-stage]")) li.classList.toggle("active", li.dataset["stage"] === active);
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

  #renderStages(): void {
    const e = this.#editor, l = e.l;
    const ul = this.#stages;
    ul.innerHTML = "";
    const heroic = e.difficulty.endsWith("h");
    const { fits, other } = splitStages(e.book.phases, heroic);
    const item = ({ phase, index }: { phase: Phase; index: number }) => {
      const li = this.#row(stageColor(index), undefined, e.stageLabel(phase.id), phase.difficulty ? (phase.difficulty === "heroic" ? l.heroicOnly : l.normalOnly) : undefined);
      li.dataset["stage"] = phase.id;
      li.classList.toggle("selected", phase.id === e.stage && !e.rule);
      const trigger = e.triggerLabel(phase.when);
      li.title = e.fits(phase) ? trigger : `${trigger} · ${l.notThisDifficulty}`;
      li.addEventListener("click", () => e.selectStage(phase.id));
      return li;
    };
    for (const stage of fits) ul.append(item(stage));
    if (other.length) {
      // The stages of the other difficulty, collapsed; open while one of them is selected.
      const details = document.createElement("details"); details.className = "other-stages";
      details.open = other.some((s) => s.phase.id === e.stage);
      const summary = document.createElement("summary");
      summary.textContent = `${heroic ? l.onlyNormal : l.onlyHeroic} (${other.length})`;
      const inner = document.createElement("ul");
      for (const stage of other) inner.append(item(stage));
      details.append(summary, inner);
      const li = document.createElement("li"); li.style.display = "block"; li.style.cursor = "default"; li.append(details);
      ul.append(li);
    }
    this.markActive();
  }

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
      const icon = this.#slotIcon(slot.who);
      const members = frame?.units.filter((u) => u.slot === slot.id).map((u) => u.name) ?? [];
      // A group that holds no one (the raid setup has none of its role) is marked.
      const li = this.#row(slot.color ?? "#888", icon ? Icons.element(icon, 20) : undefined, `${e.slotLabel(slot.id)}${members.length ? ` (${members.join(", ")})` : ""}`, frame && !members.length ? e.l.slotEmpty : undefined);
      li.classList.toggle("selected", slot.id === e.slot && !e.rule && !e.own);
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

  #renderRules(): void {
    const e = this.#editor, l = e.l;
    const ul = this.#rules;
    ul.innerHTML = "";
    // The owner's own rules (ownRules.ts) first, as the director reads them first; then a button for a new one.
    const size = sizeOf(e.difficulty), heroic = e.difficulty.endsWith("h");
    const spellRule = (act: { cast: number } | { hold: number } | { rest: true }): string => {
      if ("rest" in act) return l.own.actions.rest;
      const text = "hold" in act ? l.own.actions.hold : l.own.actions.cast, spell = "hold" in act ? act.hold : act.cast;
      return spell === 0 ? text : `${text}: ${e.names.spells.get(spell) ?? spell}`;
    };
    for (const rule of e.book.rules ?? []) {
      const what = "move" in rule.do ? l.own.actions.move : "target" in rule.do ? l.own.actions.target : spellRule(rule.do);
      const badge = [rule.difficulty ? (rule.difficulty === "heroic" ? l.heroicOnly : l.normalOnly) : "", rule.size ? (rule.size === 25 ? l.own.size25 : l.own.size10) : ""].filter(Boolean).join(" · ");
      const li = this.#row("#e0c070", undefined, `${e.ownLabel(rule.id)} · ${what} (${rule.slots.length ? rule.slots.map((s) => e.slotLabel(s)).join(", ") : l.own.noSlots})`, badge || undefined);
      li.classList.toggle("selected", rule.id === e.own);
      li.classList.toggle("off", (!!rule.difficulty && (rule.difficulty === "heroic") !== heroic) || (rule.size !== undefined && rule.size !== size));
      li.addEventListener("click", () => e.selectOwn(rule.id));
      ul.append(li);
    }
    {
      const add = document.createElement("button");
      add.className = "add"; add.textContent = l.own.add;
      add.addEventListener("click", () => {
        let id = "";
        e.edit(() => { id = addOwnRule(e.book, { enGB: LABELS.enGB.own.newName, deDE: LABELS.deDE.own.newName }); });
        e.selectOwn(id);
      });
      const li = document.createElement("li"); li.style.display = "block"; li.style.cursor = "default"; li.append(add);
      ul.append(li);
    }
    for (const rule of e.book.mechanics ?? []) {
      // The rule's unit kind's icon (BossModule.show.icons).
      const def = bossOf(e.book.boss).mechanics[rule.kind];
      const sprite = e.icons?.spell(def ? (def.rule === "reach" ? def.units[0]! : def.icon) : "");
      const li = this.#row("#d8d0b8", sprite ? Icons.element(sprite, 20) : undefined, `${e.ruleLabel(rule.id)} (${rule.slots.map((s) => e.slotLabel(s)).join(", ")})`,
        [rule.difficulty ? (rule.difficulty === "heroic" ? l.heroicOnly : l.normalOnly) : "", rule.size ? (rule.size === 25 ? l.own.size25 : l.own.size10) : ""].filter(Boolean).join(", ") || undefined);
      li.classList.toggle("selected", rule.id === e.rule);
      li.classList.toggle("off", (!!rule.difficulty && (rule.difficulty === "heroic") !== e.difficulty.endsWith("h")) || (rule.size !== undefined && rule.size !== sizeOf(e.difficulty)));
      li.addEventListener("click", () => e.selectRule(rule.id));
      ul.append(li);
    }
    // The Heroism rule (heroism.ts, S5b): added while the raid holds a shaman and the playbook has none, with every slot.
    if (e.raid().some((m) => m.cls === "shaman") && !(e.book.mechanics ?? []).some((m) => m.kind === "heroism")) {
      const add = document.createElement("button");
      add.className = "add"; add.textContent = l.buffs.addHeroism.replace("{spell}", e.names.spells.get(HEROISM) ?? "");
      add.addEventListener("click", () => {
        let id = "";
        e.edit(() => { id = addHeroismRule(e.book); });
        e.selectRule(id);
      });
      const li = document.createElement("li"); li.style.display = "block"; li.style.cursor = "default"; li.append(add);
      ul.append(li);
    }
    // The Divine Sacrifice rule (divineSacrifice.ts, S6c1): added while the raid holds a paladin tank and the playbook has none, with every slot.
    if (e.raid().some((m) => m.cls === "paladin" && m.role === "tank") && !(e.book.mechanics ?? []).some((m) => m.kind === "divine-sacrifice")) {
      const add = document.createElement("button");
      add.className = "add"; add.textContent = l.buffs.addHeroism.replace("{spell}", e.names.spells.get(DIVINE_SACRIFICE) ?? "");
      add.addEventListener("click", () => {
        let id = "";
        e.edit(() => { id = addDivineSacrificeRule(e.book); });
        e.selectRule(id);
      });
      const li = document.createElement("li"); li.style.display = "block"; li.style.cursor = "default"; li.append(add);
      ul.append(li);
    }
    // The Power Infusion and Pain Suppression rules (priestRules.ts, S7c1): added while the raid holds a priest healer; a second rule of a
    // kind may be added (a second moment is a second rule [Fable, 6 Dec 2026, answer 1]).
    if (e.raid().some((m) => m.cls === "priest" && m.role === "healer")) {
      for (const [kind, spell] of [["power-infusion", POWER_INFUSION], ["pain-suppression", PAIN_SUPPRESSION]] as const) {
        const add = document.createElement("button");
        add.className = "add"; add.textContent = l.buffs.addHeroism.replace("{spell}", e.names.spells.get(spell) ?? "");
        add.addEventListener("click", () => {
          let id = "";
          e.edit(() => { id = addPriestRule(e.book, kind); });
          e.selectRule(id);
        });
        const li = document.createElement("li"); li.style.display = "block"; li.style.cursor = "default"; li.append(add);
        ul.append(li);
      }
    }
  }

  /** The kill order before the boss: the playbook's entries, or the boss's default (badged). */
  #renderTargets(): void {
    const e = this.#editor, l = e.l;
    const ul = this.#targets;
    ul.innerHTML = "";
    const units = bossOf(e.book.boss).units;
    e.targets().forEach((entry, index) => {
      const sprite = e.icons?.spell(entry.unit);
      const def = units[entry.unit];
      const name = def ? e.names.creature(def.entry) : entry.unit;
      const li = this.#row("#b0a0d0", sprite ? Icons.element(sprite, 20) : undefined, `${name} (${entry.slots.map((s) => e.slotLabel(s)).join(", ")})${entry.pick === "farthest" ? ` · ${l.pickFarthest}` : ""}`, entry.isDefault ? l.targetDefault : undefined);
      li.classList.toggle("selected", index === e.target);
      li.addEventListener("click", () => e.selectTarget(index));
      ul.append(li);
    });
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

  /** The bots' own moves the playbook allows (its `allow`): one row with a box each, ticked in place. */
  #renderMoves(): void {
    const e = this.#editor, l = e.l.moves;
    const ul = this.#moves;
    ul.innerHTML = "";
    const allowed = e.book.allow ?? ["avoid aoe"];
    for (const move of OWN_MOVES) {
      // The box stands in the icon's cell of the row's grid.
      const box = document.createElement("input"); box.type = "checkbox"; box.checked = allowed.includes(move);
      box.setAttribute("aria-label", l.names[move]);
      const li = this.#row("#a0c080", box, l.names[move], undefined);
      li.title = l.hint.replace("{name}", move);
      li.addEventListener("click", (ev) => {
        if (ev.target !== box) box.checked = !box.checked;
        e.edit(() => setOwnMove(e.book, move, box.checked));
      });
      ul.append(li);
    }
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

  /** A group's icon: its class's when it names one or takes hunters, else its role's (LFG role icons). */
  #slotIcon(who: { role?: string; class?: string }): Sprite | undefined {
    const icons = this.#editor.icons;
    if (!icons) return undefined;
    if (who.class) return icons.classIcon(who.class);
    if (who.role === "hunter") return icons.classIcon("hunter");
    return icons.role(who.role === "tank" ? "TANK" : who.role === "healer" ? "HEALER" : "DAMAGER");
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
