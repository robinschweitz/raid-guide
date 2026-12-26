// The right column: the selected group's order in the selected stage (or the selected rule), the
// owner's texts in both languages, the bots' reasons at this moment, and what the bots did in the run.

import { CLIENT_LOCALES, type ClientLocale } from "../locale/ClientLocale.ts";
import type { Placement, Slot, Words } from "../engine/playbook.ts";
import type { Editor } from "./Editor.ts";
import { raiseOwnRule, raiseSlot, removeOwnRule, removeSlot, slotUsers } from "./editing.ts";
import { blessingView, halfMissing, healPoolChoice, removeRule, renameInBuffs, setFocusMagic, setGreater, setHealPoolMember, setJudgement, setSmall, setThreatChoice, setThreatValue,
  shareOfPercent, textsMissing, threatChoice, tidyBuffs } from "./editing.ts";
import { BLESSING_SPELLS, defaultJudgement, FOCUS_MAGIC, JUDGEMENT_DEBUFFS } from "../engine/character/providers.ts";
import { BLESSING_BY_NAME, BLESSING_NAMES, focusMagicTargetOf, JUDGEMENT_NAMES } from "../engine/raidChoices.ts";
import type { BlessingName, JudgementName } from "../engine/playbook.ts";
import { ABSENT_THREAT_PRESET, THREAT_PRESETS, type ThreatPreset } from "../engine/threatHold.ts";
import { HEAL_POOL_MEMBERS } from "../engine/healTarget.ts";
import { formatNumber, whyText } from "./labels.ts";
import { bossOf } from "../engine/bosses/index.ts";
import { fillNames } from "../engine/names.ts";
import { checkValue } from "../engine/recording.ts";
import { CLASS_ROLES } from "../engine/raid.ts";
import { CROWD_CONTROL } from "../engine/bots.ts";
import type { Role } from "../engine/types.ts";
import { meterParts, meterRows, meterSpellRows, type MeterMode } from "./meter.ts";
import { CLASS_COLOR } from "../training/Looks.ts";
import { sheetOf } from "../engine/character/sheet.ts";
import { gearTierOf } from "../training/Gear.ts";
import { lookFor } from "../training/Looks.ts";
import type { RaidMember } from "../engine/raid.ts";
import { RotationTab } from "./RotationTab.ts";
import { RULE_CONDITIONS, RULE_VICTIMS, type RuleConditionKind } from "../engine/ownRules.ts";
import type { RuleCondition } from "../engine/playbook.ts";
import { assignedSlots } from "../engine/director.ts";
import { KITS, specKey } from "../engine/character/specs.ts";
import { AUTO_ATTACK } from "../engine/spells/melee.ts";

const MODES: Placement["mode"][] = ["fixed", "boss", "spread", "each", "stay", "same", "same-phase", "pull"];

type Tab = "order" | "texts" | "results" | "meter" | "rotation";
const TAB_KEY = "wotlk-tactics.tab";

export class Inspector {
  readonly #editor: Editor;
  readonly #tabs: HTMLElement;
  readonly #body: HTMLElement;
  readonly #rotation: RotationTab;
  #tab: Tab = "order";

  constructor(root: HTMLElement, editor: Editor) {
    this.#editor = editor;
    this.#rotation = new RotationTab(editor);
    const l = editor.l;
    root.innerHTML = `<div class="tabs"><button data-tab="order"></button><button data-tab="texts"></button><button data-tab="results"></button><button data-tab="meter"></button><button data-tab="rotation"></button></div><div class="tab-body"></div>`;
    this.#tabs = root.querySelector(".tabs")!;
    this.#body = root.querySelector(".tab-body")!;
    const names: Record<Tab, string> = { order: l.tabOrder, texts: l.tabTexts, results: l.tabResults, meter: l.tabMeter, rotation: l.tabRotation };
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
    try { const saved = localStorage.getItem(TAB_KEY); if (saved === "order" || saved === "texts" || saved === "results" || saved === "meter" || saved === "rotation") this.#tab = saved; } catch { /* default */ }
  }

  render(): void {
    const e = this.#editor;
    // The Rotation tab shows only for a member whose class and role have a rotation; otherwise the order shows. The
    // remembered tab stays, so the next such member opens on it.
    const rotationShown = this.#rotation.spec() !== null;
    const tab: Tab = this.#tab === "rotation" && !rotationShown ? "order" : this.#tab;
    for (const button of this.#tabs.querySelectorAll<HTMLButtonElement>("button")) {
      button.setAttribute("aria-pressed", String(button.dataset["tab"] === tab));
      if (button.dataset["tab"] === "rotation") button.hidden = !rotationShown;
      // The texts tab is marked while any text it shows lacks a language.
      if (button.dataset["tab"] === "texts") button.classList.toggle("missing-dot", textsMissing(e.book, e.stage, e.slot, e.rule));
    }
    const box = this.#body;
    box.innerHTML = "";
    if (tab === "order") this.#renderOrder(box);
    else if (tab === "texts") this.#renderTexts(box);
    else if (tab === "meter") this.renderMeter();
    else if (tab === "rotation") this.#rotation.render(box);
    else this.renderChecks();
  }

  /** The Rotation tab's trace at the timeline's moment (each moment shown). */
  renderRotation(): void {
    if (this.#tab === "rotation" && this.#rotation.spec() !== null) this.#rotation.renderTrace(this.#body);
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

  /**
   * A group's members (the playbook's slot `who`, director.ts assignedSlots: the first slot a bot matches is its own): its name, role,
   * class, the n-th of them or one player; the members it holds now; earlier, and delete when nothing else names it (editing.ts).
   */
  #renderWho(box: HTMLElement, slot: Slot): void {
    const e = this.#editor, g = e.l.group;
    const details = document.createElement("details"); details.className = "who"; details.open = true;
    const summary = document.createElement("summary"); summary.textContent = g.heading;
    details.append(summary);
    box.append(details);
    const inner = document.createElement("div"); details.append(inner);
    const hint = document.createElement("div"); hint.className = "hint"; hint.textContent = g.hint; inner.append(hint);
    this.#words(inner, g.name, () => slot.label, (w) => { if (w) slot.label = w; else delete slot.label; }, false);
    const roles = Object.keys(e.l.roles);
    this.#field(inner, g.role, this.#select(roles.map((r) => [r, e.l.roles[r] ?? r] as const), slot.who.role ?? "", (r) => {
      slot.who.role = r;
      if (slot.who.class && !CLASS_ROLES[slot.who.class]?.includes(r as never)) delete slot.who.class;
      delete slot.who.name;
      if (r !== "healer") delete slot.healPool;
    }));
    const classes = Object.keys(CLASS_ROLES).filter((cls) => !slot.who.role || CLASS_ROLES[cls]!.includes(slot.who.role as never));
    this.#field(inner, g.cls, this.#select([["", g.anyClass], ...classes.map((cls): [string, string] => [cls, e.names.className(cls)])], slot.who.class ?? "",
      (cls) => { if (cls) slot.who.class = cls; else delete slot.who.class; delete slot.who.name; }));
    this.#field(inner, g.index, this.#number(slot.who.index, (v) => { if (v !== undefined && v >= 1) slot.who.index = Math.floor(v); else delete slot.who.index; }, 1));
    const fits = e.raid().filter((m) => (!slot.who.role || m.role === slot.who.role) && (!slot.who.class || m.cls === slot.who.class));
    this.#field(inner, g.member, this.#select([["", g.anyMember], ...fits.map((m): [string, string] => [m.name, m.name])], slot.who.name ?? "",
      (name) => { if (name) slot.who.name = name; else delete slot.who.name; }));
    const members = e.frame?.units.filter((u) => u.slot === slot.id).map((u) => u.name) ?? [];
    const now = document.createElement("div"); now.className = "hint";
    now.textContent = members.length ? g.members.replace("{names}", members.join(", ")) : g.nobody;
    inner.append(now);
    const buttons = document.createElement("div"); buttons.className = "pair";
    const up = document.createElement("button"); up.textContent = g.earlier;
    up.disabled = e.book.slots[0]?.id === slot.id;
    up.addEventListener("click", () => e.edit(() => raiseSlot(e.book, slot.id)));
    const remove = document.createElement("button"); remove.textContent = g.remove;
    const used = slotUsers(e.book, slot.id).length > 0;
    remove.disabled = used || e.book.slots.length <= 1;
    if (used) remove.title = g.inUse;
    remove.addEventListener("click", () => {
      const next = e.book.slots.find((s) => s.id !== slot.id)!.id;
      e.edit(() => removeSlot(e.book, slot.id));
      e.selectSlot(next);
    });
    buttons.append(up, remove);
    inner.append(buttons);
    if (used) { const why = document.createElement("div"); why.className = "hint"; why.textContent = g.inUse; inner.append(why); }
  }

  #renderOrder(box: HTMLElement): void {
    const e = this.#editor, l = e.l;
    if (e.buffs) { this.#renderBuffs(box); return; }
    if (e.threat) { this.#renderThreat(box); return; }
    if (e.member !== null) { this.#renderMember(box); return; }
    if (e.target !== null) { this.#renderTarget(box); return; }
    if (e.own) { this.#renderOwn(box); return; }
    if (e.rule) { this.#renderRule(box); return; }
    const phase = e.phase();
    if (!phase) return;
    const head = document.createElement("div");
    head.className = "why";
    head.innerHTML = `<b></b> · <span></span>`;
    head.querySelector("b")!.textContent = e.slotLabel(e.slot);
    head.querySelector("span")!.textContent = e.stageLabel(phase.id);
    box.append(head);
    // A healer slot's pool holds in every stage (the playbook's healPool, S3c1).
    const slot = e.book.slots.find((s) => s.id === e.slot);
    if (slot) this.#renderWho(box, slot);
    if (slot?.who.role === "healer") this.#renderHealPool(box, slot);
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
      if (v === "each") next.spots = e.memberSpotsNow();
      phase.places[e.slot] = next;
    }));
    if (!place) return;

    if (place.mode === "fixed") {
      const pair = document.createElement("div"); pair.className = "pair";
      pair.append(number(place.at?.[0], (v) => { place.at = [v ?? 0, place.at?.[1] ?? 0]; }), number(place.at?.[1], (v) => { place.at = [place.at?.[0] ?? 0, v ?? 0]; }));
      field("x · y", pair);
    }
    if (place.mode === "each") {
      // Every member's spot as numbers too, by name, in the order of the map's numbered rings.
      const names = (e.frame?.units ?? []).filter((u) => u.slot === e.slot).sort((a, b) => a.id - b.id).map((u) => u.name);
      (place.spots ?? []).forEach((p, i) => {
        const pair = document.createElement("div"); pair.className = "pair";
        pair.append(number(p[0], (v) => { place.spots![i] = [v ?? p[0], place.spots![i]![1]]; }), number(p[1], (v) => { place.spots![i] = [place.spots![i]![0], v ?? p[1]]; }));
        field(`${i + 1}. ${names[i] ?? ""} · x · y`, pair);
      });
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

  /**
   * A healer slot's pool (the playbook's healPool, healTarget.ts): a checkbox per member set, the profile it implies, the hint. A
   * refused change (the last member unchecked) is tried on a copy first, so it records no undo step and runs nothing (Editor.edit
   * always remembers and runs again).
   */
  #renderHealPool(box: HTMLElement, slot: Slot): void {
    const e = this.#editor, w = e.l.healPool;
    const choice = healPoolChoice(slot);
    const list = document.createElement("div"); list.className = "checks-list";
    const refused = document.createElement("div"); refused.className = "missing"; refused.hidden = true; refused.textContent = w.lastStays;
    for (const member of HEAL_POOL_MEMBERS) {
      const label = document.createElement("label");
      const check = document.createElement("input"); check.type = "checkbox"; check.checked = choice.members.includes(member);
      check.addEventListener("change", () => {
        if (!setHealPoolMember(structuredClone(slot), member, check.checked)) { check.checked = true; refused.hidden = false; return; }
        e.edit(() => { setHealPoolMember(slot, member, check.checked); });
      });
      const words = member.startsWith("group:") ? w.members.group.replace("{n}", member.slice(6)) : w.members[member as "boss" | "mainTank" | "tanks" | "raid"];
      label.append(check, ` ${words}`);
      list.append(label);
    }
    const field = this.#field(box, choice.absent ? `${w.field} ${w.notSet}` : w.field, list);
    field.append(refused);
    const profile = document.createElement("div"); profile.className = "hint";
    profile.textContent = w.profile.replace("{profile}", e.l.rotation.profiles[choice.profile]);
    box.append(profile);
    const hint = document.createElement("div"); hint.className = "hint"; hint.textContent = w.hint;
    box.append(hint);
  }

  /** What dragging does for this order, and the entrance's numbers where an order hangs on it. */
  #hint(box: HTMLElement, when: string, mode: Placement["mode"]): void {
    const e = this.#editor, l = e.l;
    const hint = document.createElement("div");
    hint.className = "hint";
    const what = mode === "pull" ? l.pullHint
      : mode === "stay" ? (when === "countdown" ? `${l.stayHint} ${l.gateHint}` : l.stayHint)
      : "";
    hint.textContent = !e.handle(e.frame).handle ? l.noHandle : e.dragFixes() ? `${what} ${l.dragFixes}`.trim() : mode === "each" ? l.eachHint : l.drag;
    // A spot relative to the boss turns with him (he faces his current target): say so, so a spot that
    // jumps when the tanks swap on opposite sides is not a mystery.
    const place = e.place();
    if (mode === "boss" || (mode === "spread" && place?.center === "boss")) hint.textContent += ` ${l.bossRelativeHint}`;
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

  /**
   * An own rule (ownRules.ts): its name, its groups, difficulty and size, its conditions (the boss module's spells, timers, units and
   * counters by their game names), what it does (stand, attack first, cast), the note for the player, and to move or delete it.
   */
  #renderOwn(box: HTMLElement): void {
    const e = this.#editor, l = e.l, o = l.own;
    const rule = e.book.rules?.find((r) => r.id === e.own);
    if (!rule) return;
    const module = bossOf(e.book.boss);
    const head = document.createElement("div"); head.className = "why";
    head.innerHTML = "<b></b> · <span></span>";
    head.querySelector("b")!.textContent = e.ownLabel(rule.id);
    head.querySelector("span")!.textContent = o.heading;
    box.append(head);
    const hint = (text: string) => { const h = document.createElement("div"); h.className = "hint"; h.textContent = text; box.append(h); };
    hint(o.hint);
    this.#names(box, l.ruleName, rule);
    const select = (options: readonly (readonly [string, string])[], value: string, set: (v: string) => void) => this.#select(options, value, set);
    const number = (value: number | undefined, set: (v: number | undefined) => void, step = 1) => this.#number(value, set, step);
    const spellName = (name: string) => e.names.spells.get(module.spells[name]!) ?? name;
    const spells = Object.keys(module.spells).map((n): [string, string] => [n, spellName(n)]).sort((a, b) => a[1].localeCompare(b[1]));
    const units = Object.entries(module.units).filter(([k, def]) => k !== "boss" && (def.attackable || def.helped)).map(([k, def]): [string, string] => [k, e.names.creature(def.entry)]);
    const labelOf = (what: "timers" | "counters", key: string): string => {
      const words = module.conditionLabels[what][key];
      if (words === undefined) throw new Error(`boss module "${module.id}": no ${what} label for "${key}" (its conditionLabels)`);
      return fillNames(words[e.locale], e.names);
    };

    // Who, when.
    const slots = document.createElement("div"); slots.className = "checks-list";
    for (const slot of e.book.slots) {
      const label = document.createElement("label");
      const check = document.createElement("input"); check.type = "checkbox"; check.checked = rule.slots.includes(slot.id);
      check.addEventListener("change", () => e.edit(() => { rule.slots = e.book.slots.map((s) => s.id).filter((id) => (id === slot.id ? check.checked : rule.slots.includes(id))); if ("target" in rule.do) delete rule.do.each; }));
      label.append(check, ` ${e.slotLabel(slot.id)}`);
      slots.append(label);
    }
    this.#field(box, l.ruleSlots, slots);
    this.#field(box, l.ruleDifficulty, select([["", l.bothDifficulties], ["normal", l.normalOnly], ["heroic", l.heroicOnly]], rule.difficulty ?? "",
      (v) => { if (v) rule.difficulty = v as "normal" | "heroic"; else delete rule.difficulty; }));
    this.#field(box, o.size, select([["", o.bothSizes], ["10", o.size10], ["25", o.size25]], rule.size === undefined ? "" : String(rule.size),
      (v) => { if (v) rule.size = Number(v) as 10 | 25; else delete rule.size; }));

    // The conditions, one row each.
    const title = document.createElement("h3"); title.textContent = o.conditions; box.append(title);
    if (rule.when.length > 1) this.#field(box, o.match, select([["all", o.matchAll], ["any", o.matchAny]], rule.match ?? "all", (v) => { if (v === "any") rule.match = "any"; else delete rule.match; }));
    if (!rule.when.length) hint(o.noConditions);
    const fresh = (kind: RuleConditionKind): RuleCondition => {
      switch (kind) {
        case "bossCasting": case "bossAura": case "selfAura": case "raidAura": return { if: kind, spell: spells[0]?.[0] ?? "" };
        case "bossHp": case "bossPower": return { if: kind, below: 50 };
        case "timer": return { if: "timer", timer: Object.keys(module.timers)[0] ?? "", within: 5 };
        case "alive": return { if: "alive", unit: units[0]?.[0] ?? "" };
        case "selfHp": return { if: "selfHp", below: 35 };
        case "bossTargetHp": return { if: "bossTargetHp", below: 30 };
        case "healerMana": return { if: "healerMana", below: 50 };
        case "bossTarget": return { if: "bossTarget", who: "noTank" };
        case "fightTime": return { if: "fightTime", from: 0 };
        case "stage": return { if: "stage", stage: e.book.phases[0]?.id ?? "" };
        case "counter": return { if: "counter", counter: Object.keys(module.counters)[0] ?? "", atLeast: 1 };
      }
    };
    // The kinds this boss can name (a timer, unit or counter kind only where the module declares one).
    const kinds = RULE_CONDITIONS.filter((k) => (k !== "timer" || Object.keys(module.timers).length) && (k !== "alive" || units.length) && (k !== "counter" || Object.keys(module.counters).length)
      && (!["bossCasting", "bossAura", "selfAura", "raidAura"].includes(k) || spells.length));
    rule.when.forEach((c, i) => {
      const row = document.createElement("div"); row.className = "pair rule-condition";
      row.append(select(kinds.map((k): [string, string] => [k, o.kinds[k]]), c.if, (v) => { rule.when[i] = fresh(v as RuleConditionKind); }));
      const bound = (get: () => number | undefined, set: (v: number | undefined) => void, word: string) => {
        const span = document.createElement("span"); span.textContent = ` ${word} `; row.append(span, number(get(), set));
      };
      switch (c.if) {
        case "bossCasting": case "bossAura":
          row.append(select(spells, c.spell, (v) => { c.spell = v; })); break;
        case "selfAura":
          row.append(select(spells, c.spell, (v) => { c.spell = v; }));
          bound(() => c.atLeast ?? 1, (v) => { if (v === undefined || v <= 1) delete c.atLeast; else c.atLeast = Math.round(v); }, o.stacksAtLeast);
          break;
        case "raidAura":
          row.append(select(spells, c.spell, (v) => { c.spell = v; }));
          bound(() => c.atLeast ?? 1, (v) => { if (v === undefined || v <= 1) delete c.atLeast; else c.atLeast = Math.round(v); }, o.countAtLeast);
          break;
        case "bossHp": case "bossPower": case "counter":
          if (c.if === "counter") row.append(select(Object.keys(module.counters).map((k): [string, string] => [k, labelOf("counters", k)]), c.counter, (v) => { c.counter = v; }));
          bound(() => c.atLeast, (v) => { if (v === undefined) delete c.atLeast; else c.atLeast = v; }, o.atLeast);
          bound(() => c.below, (v) => { if (v === undefined) delete c.below; else c.below = v; }, o.below);
          break;
        case "timer":
          row.append(select(Object.keys(module.timers).map((k): [string, string] => [k, labelOf("timers", k)]), c.timer, (v) => { c.timer = v; }));
          bound(() => c.within, (v) => { c.within = Math.max(0, v ?? 5); }, o.seconds);
          break;
        case "alive":
          row.append(select(units, c.unit, (v) => { c.unit = v; }));
          bound(() => c.atLeast ?? 1, (v) => { if (v === undefined || v <= 1) delete c.atLeast; else c.atLeast = Math.round(v); }, o.countAtLeast);
          bound(() => c.within, (v) => { if (v === undefined || v <= 0) delete c.within; else c.within = v; }, o.within);
          break;
        case "selfHp": case "bossTargetHp": case "healerMana": row.append(number(c.below, (v) => { c.below = Math.max(1, Math.min(100, v ?? 35)); })); break;
        case "bossTarget": row.append(select(RULE_VICTIMS.map((v): [string, string] => [v, o.victims[v]]), c.who, (v) => { c.who = v as typeof c.who; })); break;
        case "fightTime":
          bound(() => c.from, (v) => { if (v === undefined) delete c.from; else c.from = Math.max(0, v); }, o.from);
          bound(() => c.to, (v) => { if (v === undefined) delete c.to; else c.to = Math.max(0, v); }, o.to);
          break;
        case "stage": row.append(select(e.book.phases.map((p): [string, string] => [p.id, e.stageLabel(p.id)]), c.stage, (v) => { c.stage = v; })); break;
      }
      const remove = document.createElement("button"); remove.textContent = o.remove;
      remove.addEventListener("click", () => e.edit(() => { rule.when.splice(i, 1); if (rule.when.length < 2) delete rule.match; }));
      row.append(remove);
      this.#field(box, `${i + 1}.`, row);
    });
    const addCondition = document.createElement("button"); addCondition.className = "add"; addCondition.textContent = o.addCondition;
    addCondition.addEventListener("click", () => e.edit(() => { rule.when.push(fresh(kinds[0]!)); }));
    box.append(addCondition);

    // What it does.
    const then = document.createElement("h3"); then.textContent = o.action; box.append(then);
    const act = rule.do;
    const actionKind = "move" in act ? "move" : "target" in act ? "target" : "hold" in act ? "hold" : "rest" in act ? "rest" : "cast";
    this.#field(box, o.action, select((["move", "target", "cast", "hold", "rest"] as const).map((k): [string, string] => [k, o.actions[k]]), actionKind, (v) => {
      if (v === "move") rule.do = { move: { mode: "spread", center: "boss", distance: 0, angle: 0, radius: 10 } };
      else if (v === "target") rule.do = { target: units[0] ? [units[0][0]] : [] };
      else if (v === "rest") rule.do = { rest: true };
      else if (v === "hold") rule.do = { hold: this.#ownCastSpells(rule.slots)[0]?.[0] ?? 0 };
      else rule.do = { cast: this.#ownCastSpells(rule.slots)[0]?.[0] ?? 0, at: "self" };
    }));
    if ("move" in act) {
      const place = act.move;
      const modes = (["fixed", "boss", "spread", "each", "stay"] as const).map((m): [string, string] => [m, l.modes[m]]);
      this.#field(box, l.mode, select(modes, place.mode, (v) => {
        const next: Placement = { mode: v as Placement["mode"] };
        if (v === "fixed") next.at = [e.book.middle[0], e.book.middle[1]];
        if (v === "boss") { next.distance = 5; next.angle = 180; }
        if (v === "spread") { next.center = "boss"; next.distance = 0; next.angle = 0; next.radius = 10; }
        if (v === "each") next.spots = e.memberSpotsNow();
        act.move = next;
      }, ));
      if (place.mode === "fixed") {
        const pair = document.createElement("div"); pair.className = "pair";
        pair.append(number(place.at?.[0], (v) => { place.at = [v ?? 0, place.at?.[1] ?? 0]; }, 0.1), number(place.at?.[1], (v) => { place.at = [place.at?.[0] ?? 0, v ?? 0]; }, 0.1));
        this.#field(box, "x · y", pair);
      }
      if (place.mode === "spread") {
        this.#field(box, l.center, select([["boss", l.centerBoss], ["point", l.centerPoint]], place.center ?? "point", (v) => {
          place.center = v as "boss" | "point";
          if (v === "point") place.at ??= [e.book.middle[0], e.book.middle[1]];
        }));
        if (place.center === "point") {
          const pair = document.createElement("div"); pair.className = "pair";
          pair.append(number(place.at?.[0] ?? e.book.middle[0], (v) => { place.at = [v ?? e.book.middle[0], place.at?.[1] ?? e.book.middle[1]]; }, 0.1),
            number(place.at?.[1] ?? e.book.middle[1], (v) => { place.at = [place.at?.[0] ?? e.book.middle[0], v ?? e.book.middle[1]]; }, 0.1));
          this.#field(box, "x · y", pair);
        }
        this.#field(box, l.radius, number(place.radius, (v) => { place.radius = Math.max(0, v ?? 0); }));
      }
      if (place.mode === "boss" || (place.mode === "spread" && place.center === "boss")) {
        this.#field(box, l.distance, number(place.distance, (v) => { place.distance = v ?? 0; }, 0.1));
        this.#field(box, l.angle, number(place.angle, (v) => { place.angle = v ?? 0; }));
      }
      if (place.mode !== "stay") this.#field(box, l.tolerance, number(place.tolerance, (v) => { if (!v) delete place.tolerance; else place.tolerance = v; }, 0.1));
      hint(o.moveHint);
    } else if ("target" in act) {
      const list = document.createElement("div"); list.className = "checks-list";
      const bossUnit = module.units["boss"];
      for (const [kind, name] of [...(bossUnit ? [["boss", e.names.creature(bossUnit.entry)] as [string, string]] : []), ...units]) {
        const label = document.createElement("label");
        const check = document.createElement("input"); check.type = "checkbox"; check.checked = act.target.includes(kind);
        check.addEventListener("change", () => e.edit(() => { act.target = check.checked ? [...act.target.filter((k) => k !== kind), kind] : act.target.filter((k) => k !== kind); delete act.each; }));
        const place = act.target.indexOf(kind);
        label.append(check, ` ${place >= 0 ? `${place + 1}. ` : ""}${name}`);
        list.append(label);
      }
      this.#field(box, o.targetUnits, list);
      // Units that come in waves at fixed places: which of them each member of the rule's one slot takes (RuleAction.each).
      const places = act.target.map((kind) => module.units[kind]?.places).find((p) => p !== undefined);
      if (places && rule.slots.length === 1) {
        const slotOf = assignedSlots(e.raid(), e.book);
        const title = document.createElement("h3"); title.textContent = o.ownOfWave; box.append(title);
        hint(o.ownOfWaveHint);
        e.raid().filter((m) => slotOf.get(m) === rule.slots[0]).forEach((m, i, all) => this.#field(box, m.name,
          select([["0", o.anyOfWave], ...places.map((words, n): [string, string] => [String(n + 1), words[e.locale]])], String(act.each?.[i] ?? 0), (v) => {
            const each = all.map((_, j) => (j === i ? Number(v) : act.each?.[j] ?? 0));
            if (each.some((n) => n > 0)) act.each = each; else delete act.each;
          })));
      }
    } else if (!("rest" in act)) {
      const castable = this.#ownCastSpells(rule.slots);
      const spell = "hold" in act ? act.hold : act.cast;
      // No spell yet (a new rule, or its groups' kits hold none): a placeholder that says what to do first.
      const none: [number, string] = [0, castable.length ? o.pickSpell : o.pickGroupFirst];
      const options = castable.some(([id]) => id === spell) ? castable
        : [spell === 0 ? none : [spell, e.names.spells.get(spell) ?? String(spell)] as [number, string], ...castable];
      this.#field(box, o.castSpell, select(options.map(([id, name]): [string, string] => [String(id), name]), String(spell), (v) => { if ("hold" in act) act.hold = Number(v); else act.cast = Number(v); }));
      if (spell !== 0 && !castable.some(([id]) => id === spell)) hint(o.noCaster);
    }
    if ("hold" in act) hint(o.holdHint);
    if ("rest" in act) hint(o.restHint);
    if ("cast" in act) {
      const at: [string, string][] = [...(["self", "boss", "bossTarget", "mainTank", "nextTank", "healerMana", "fallen"] as const).map((k): [string, string] => [k, o.castAtKinds[k]]),
        ...spells.map(([name, label]): [string, string] => [`aura:${name}`, o.castAtAura.replace("{spell}", label)]),
        ...e.book.slots.map((s): [string, string] => [`slot:${s.id}`, o.castAtSlot.replace("{slot}", e.slotLabel(s.id))]),
        ...units.flatMap(([kind, name]): [string, string][] => [[`unit:${kind}`, o.castAtUnit.replace("{unit}", name)], [`loose:${kind}`, o.castAtLoose.replace("{unit}", name)]])];
      this.#field(box, o.castAt, select(at, act.at, (v) => { act.at = v as typeof act.at; }));
      this.#field(box, o.casters, select([["each", o.castersEach], ["first", o.castersFirst]], act.casters ?? "each", (v) => { if (v === "first") act.casters = "first"; else delete act.casters; }));
      // At a unit of a kind the rule comes again by itself (ownCastRules).
      if (!act.at.startsWith("unit:") && !act.at.startsWith("loose:")) {
        const label = document.createElement("label");
        const check = document.createElement("input"); check.type = "checkbox"; check.checked = act.again === true;
        check.addEventListener("change", () => e.edit(() => { if (check.checked) act.again = true; else delete act.again; }));
        label.append(check, ` ${o.castAgain}`);
        box.append(label);
      }
      if (!act.again) hint(o.castHint);
    }

    this.#words(box, l.notes, () => rule.notes, (w) => { if (w) rule.notes = w; else delete rule.notes; }, true);
    const buttons = document.createElement("div"); buttons.className = "pair";
    const up = document.createElement("button"); up.textContent = o.up;
    up.disabled = e.book.rules?.[0]?.id === rule.id;
    up.addEventListener("click", () => e.edit(() => raiseOwnRule(e.book, rule.id)));
    const remove = document.createElement("button"); remove.textContent = o.removeRule;
    remove.addEventListener("click", () => { e.edit(() => removeOwnRule(e.book, rule.id)); e.selectSlot(e.slot); });
    buttons.append(up, remove);
    box.append(buttons);
    const why = document.createElement("div"); why.className = "whys"; box.append(why);
    this.renderWhy();
  }

  /** The spells the raid members of these groups have in their kits (character/specs.ts KITS), by name. */
  #ownCastSpells(slots: readonly string[]): [number, string][] {
    const e = this.#editor;
    const assigned = assignedSlots(e.raid(), e.book);
    const ids = new Set<number>();
    for (const [member, slot] of assigned) if (slots.includes(slot)) for (const id of KITS[specKey(member.cls, member.role, member.spec)] ?? []) ids.add(id);
    return [...ids].filter((id) => e.names.spells.has(id)).map((id): [number, string] => [id, e.names.spells.get(id)!]).sort((a, b) => a[1].localeCompare(b[1]) || a[0] - b[0]);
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
    this.#field(box, l.own.size, this.#select([["", l.own.bothSizes], ["10", l.own.size10], ["25", l.own.size25]], rule.size === undefined ? "" : String(rule.size),
      (v) => { if (v) rule.size = Number(v) as 10 | 25; else delete rule.size; }));
    if (def.rule === "taunt-at-stacks")
      this.#field(box, l.ruleStacks, this.#number(rule.stacks ?? 3, (v) => { rule.stacks = Math.max(1, Math.min(20, Math.round(v ?? 3))); }, 1));
    if (def.rule === "shelter") this.#field(box, l.ruleStacks, this.#number(rule.stacks ?? 2, (v) => { rule.stacks = Math.max(1, Math.min(20, Math.round(v ?? 2))); }, 1));
    // crowd-control: the class that controls first (bots.ts crowdControl); the classes with a control (bots.ts CROWD_CONTROL) in the raid.
    if (def.rule === "crowd-control") {
      const classes = [...new Set(e.raid().map((m) => m.cls))].filter((cls) => CROWD_CONTROL[cls] !== undefined);
      this.#field(box, l.ruleFirstClass, this.#select([["", l.anyClass], ...classes.map((cls): [string, string] => [cls, e.names.className(cls)])], rule.firstClass ?? "",
        (v) => { if (v) rule.firstClass = v; else delete rule.firstClass; }));
    }
    // gather: each group's place and its slots (gather.ts).
    if (def.rule === "gather" || def.rule === "stand") {
      const groups = rule.groups ??= [];
      groups.forEach((group, i) => {
        const head = document.createElement("div"); head.className = "why";
        const title = document.createElement("b"); title.textContent = group.label?.[e.locale] || `${l.gather.group} ${i + 1}`; head.append(title);
        box.append(head);
        this.#field(box, "x", this.#number(group.at[0], (v) => { if (v !== undefined) group.at[0] = v; }));
        this.#field(box, "y", this.#number(group.at[1], (v) => { if (v !== undefined) group.at[1] = v; }));
        const members = document.createElement("div"); members.className = "checks-list";
        for (const slot of e.book.slots.filter((s) => rule.slots.includes(s.id))) {
          const label = document.createElement("label");
          const check = document.createElement("input"); check.type = "checkbox"; check.checked = group.slots.includes(slot.id);
          check.addEventListener("change", () => e.edit(() => { group.slots = e.book.slots.map((s) => s.id).filter((id) => (id === slot.id ? check.checked : group.slots.includes(id))); }));
          label.append(check, ` ${e.slotLabel(slot.id)}`);
          members.append(label);
        }
        if (def.rule === "gather") this.#field(box, l.gather.members, members);
        if (groups.length > 1) {
          const drop = document.createElement("button"); drop.textContent = l.gather.remove;
          drop.addEventListener("click", () => e.edit(() => { groups.splice(i, 1); }));
          box.append(drop);
        }
      });
      const add = document.createElement("button"); add.textContent = l.gather.add;
      add.addEventListener("click", () => e.edit(() => { groups.push({ at: [...e.book.middle], slots: [] }); }));
      box.append(add);
      const shared = document.createElement("div"); shared.className = "hint"; shared.textContent = def.rule === "gather" ? l.gather.hint : l.standHint;
      box.append(shared);
    }
    if (def.rule === "trap") this.#field(box, l.ruleLead, this.#number(rule.lead ?? 5, (v) => { rule.lead = Math.max(0, v ?? 5); }, 1));
    if (def.rule === "pass") this.#field(box, l.rulePassAfter, this.#number(rule.lead ?? 10, (v) => { rule.lead = Math.max(1, Math.round(v ?? 10)); }, 1));
    if (def.rule === "taunt-near") this.#field(box, l.ruleDistance, this.#number(rule.distance ?? 8, (v) => { rule.distance = Math.max(0, v ?? 8); }, 1));
    if (def.rule === "defensive-at-power") {
      this.#field(box, l.rulePower, this.#number(rule.power ?? 70, (v) => { rule.power = Math.max(0, Math.min(100, Math.round(v ?? 70))); }, 1));
      this.#field(box, l.buffs.ruleHealth, this.#number(rule.health, (v) => { if (v === undefined) delete rule.health; else rule.health = Math.max(1, Math.min(99, Math.round(v))); }, 1));
    }
    const priestRule = def.rule === "power-infusion" || def.rule === "pain-suppression";
    if (def.rule === "heroism" || def.rule === "divine-sacrifice" || priestRule) {
      // Its moment (heroism.ts, divineSacrifice.ts, priestRules.ts): at the pull, or at a stage's first moment; from a boss health on (1–99 %,
      // empty: none).
      const b = l.buffs;
      this.#field(box, b.ruleStage, this.#select([["", b.atPull], ...e.book.phases.map((p): [string, string] => [p.id, e.stageLabel(p.id)])], rule.stage ?? "",
        (v) => { if (v) rule.stage = v; else delete rule.stage; }));
      this.#field(box, b.ruleHealth, this.#number(rule.health, (v) => { if (v === undefined) delete rule.health; else rule.health = Math.max(1, Math.min(99, Math.round(v))); }, 1));
      // S7c1: the priest rules' target, the main tank or a slot (its first living member in raid order).
      if (priestRule)
        this.#field(box, b.ruleTarget, this.#select([["mainTank", l.healPool.members.mainTank], ...e.book.slots.map((s): [string, string] => [s.id, e.slotLabel(s.id)])],
          rule.target ?? "mainTank", (v) => { rule.target = v; }));
      const caster = def.rule === "heroism" ? e.raid().some((m) => m.cls === "shaman")
        : priestRule ? e.raid().some((m) => m.cls === "priest" && m.role === "healer") : e.raid().some((m) => m.cls === "paladin" && m.role === "tank");
      const hint = (text: string) => { const note = document.createElement("div"); note.className = "hint"; note.textContent = text; box.append(note); };
      if (!caster) hint(def.rule === "heroism" ? b.noShaman : priestRule ? b.noPriestHealer : b.noPaladinTank);
      if (def.rule === "power-infusion") hint(b.modelHaste);
      const remove = document.createElement("button"); remove.textContent = b.removeRule;
      remove.addEventListener("click", () => { e.edit(() => removeRule(e.book, rule.id)); e.selectSlot(e.slot); });
      box.append(remove);
    }
  }

  /**
   * The raid's buffs the playbook chooses (its `buffs`, src/engine/raidChoices.ts; S5b): the blessings by class with its members under it
   * [Fable, 3 Dec 2026], each paladin's judgement, each mage's Focus Magic target. A select's first entry is mod-playerbots' choice (or the
   * default), which writes the field as absent. Spell and class names are Spell.dbc's and ChrClasses.dbc's.
   */
  #renderBuffs(box: HTMLElement): void {
    const e = this.#editor, l = e.l.buffs;
    const spell = (id: number) => e.names.spells.get(id) ?? String(id);
    const head = document.createElement("div"); head.className = "why";
    head.innerHTML = "<b></b>";
    head.querySelector("b")!.textContent = e.buffs === "blessings" ? l.blessings : e.buffs === "judgements" ? l.judgements : spell(FOCUS_MAGIC);
    box.append(head);
    const hint = (text: string) => { const h = document.createElement("div"); h.className = "hint"; h.textContent = text; box.append(h); };
    const raid = e.raid();
    if (e.buffs === "blessings") {
      hint(l.blessingsHint);
      const view = blessingView(e.book);
      if (!view.paladins.length) { hint(l.noPaladin); return; }
      const nameOf = (n: BlessingName, greater: boolean) => spell(BLESSING_SPELLS[BLESSING_BY_NAME[n]][greater ? "greater" : "small"]);
      const plannerWord = (n: BlessingName | "none", greater: boolean) => `${n === "none" ? l.noSmall : nameOf(n, greater)} (${l.planner})`;
      for (const c of view.classes) {
        const title = document.createElement("h3"); title.textContent = e.names.className(c.cls);
        box.append(title);
        for (const g of c.greater) {
          const options: [string, string][] = [["", plannerWord(g.planner, true)], ...BLESSING_NAMES.map((n): [string, string] => [n, nameOf(n, true)])];
          this.#field(box, l.greaterFrom.replace("{paladin}", g.paladin), this.#select(options, g.own ?? "",
            (v) => setGreater(e.book, g.paladin, c.cls, v ? v as BlessingName : undefined)));
        }
        for (const m of c.members) {
          const who = document.createElement("div"); who.className = "hint"; who.textContent = m.name;
          box.append(who);
          for (const s of m.small) {
            const options: [string, string][] = [["", plannerWord(s.planner, false)], ["none", l.noSmall], ...BLESSING_NAMES.map((n): [string, string] => [n, nameOf(n, false)])];
            this.#field(box, l.smallFrom.replace("{paladin}", s.paladin), this.#select(options, s.own ?? "",
              (v) => setSmall(e.book, m.name, s.paladin, v ? v as BlessingName | "none" : undefined)));
          }
        }
      }
      return;
    }
    if (e.buffs === "judgements") {
      hint(l.judgementsHint);
      const paladins = raid.filter((m) => m.cls === "paladin");
      if (!paladins.length) { hint(l.noPaladin); return; }
      for (const p of paladins) {
        const options = JUDGEMENT_NAMES.map((n): [string, string] => [n, `${spell(JUDGEMENT_DEBUFFS[n].debuff)}${n === defaultJudgement(p.role) ? ` (${l.default})` : ""}`]);
        this.#field(box, p.name, this.#select(options, e.book.buffs?.judgements?.[p.name] ?? defaultJudgement(p.role), (v) => setJudgement(e.book, p.name, v as JudgementName, p.role)));
      }
      return;
    }
    hint(l.focusMagicHint.replace("{spell}", spell(FOCUS_MAGIC)));
    const mages = raid.filter((m) => m.cls === "mage");
    if (!mages.length) { hint(l.noMage); return; }
    for (const mage of mages) {
      const planner = focusMagicTargetOf(raid, mage.name);
      const options = raid.filter((m) => m.name !== mage.name).map((m): [string, string] => [m.name, m.name === planner ? `${m.name} (${l.planner})` : m.name]);
      this.#field(box, mage.name, this.#select(options, e.book.buffs?.focusMagic?.[mage.name] ?? planner ?? "", (v) => setFocusMagic(e.book, mage.name, v)));
    }
  }

  /**
   * The damage dealers' threat hold (the playbook's threatHold, threatHold.ts): the preset, or the owner's own numbers (the
   * shares in percent, what they are compared with). An absent field is the classic rule; a change writes the field.
   */
  #renderThreat(box: HTMLElement): void {
    const e = this.#editor, l = e.l, t = l.threat;
    const head = document.createElement("div"); head.className = "why";
    head.innerHTML = "<b></b>"; head.querySelector("b")!.textContent = t.heading;
    box.append(head);
    const what = document.createElement("div"); what.className = "hint"; what.textContent = t.hint;
    box.append(what);
    const choice = threatChoice(e.book);
    const presets = Object.keys(THREAT_PRESETS) as ThreatPreset[];
    const options: [string, string][] = [["absent", t.absent], ...presets.map((p): [string, string] => [p, t.presets[p]]), ...(choice === "custom" ? [["custom", t.custom] as [string, string]] : [])];
    this.#field(box, t.preset, this.#select(options, choice, (v) => { if (v !== "custom") setThreatChoice(e.book, v as "absent" | ThreatPreset); }));
    const hold = e.book.threatHold ?? THREAT_PRESETS[ABSENT_THREAT_PRESET];
    if ("off" in hold) { const off = document.createElement("div"); off.className = "hint"; off.textContent = t.off; box.append(off); return; }
    const percent = (value: number, set: (share: number) => void) => this.#number(Math.round(value * 100), (v) => { if (v !== undefined) set(shareOfPercent(v)); }, 1);
    this.#field(box, t.share, percent(hold.share, (share) => setThreatValue(e.book, { share })));
    this.#field(box, t.aoeShare, percent(hold.aoeShare, (aoeShare) => setThreatValue(e.book, { aoeShare })));
    this.#field(box, t.against, this.#select([["victim", t.againstVictim], ["topTank", t.againstTopTank]], hold.against,
      (v) => setThreatValue(e.book, { against: v as "victim" | "topTank" })));
  }

  /** An entry of the kill order: whose it is, what it means, its slots, its place in the order. */
  /** A raid member: name, class (ChrClasses.dbc), the roles its class can play, and remove. */
  #renderMember(box: HTMLElement): void {
    const e = this.#editor, l = e.l;
    const index = e.member!;
    const raid = e.raid();
    const m = raid[index];
    if (!m) return;
    const head = document.createElement("div"); head.className = "why";
    head.innerHTML = "<b></b>"; head.querySelector("b")!.textContent = `${l.raid} · ${m.name}`;
    box.append(head);
    const what = document.createElement("div"); what.className = "hint"; what.textContent = l.raidHint;
    box.append(what);
    const name = document.createElement("input"); name.type = "text"; name.value = m.name;
    const nameField = this.#field(box, l.raidName, name);
    const problem = document.createElement("div"); problem.className = "missing"; problem.hidden = true;
    nameField.append(problem);
    name.addEventListener("change", () => {
      const value = name.value.trim();
      const why = !value ? l.raidNameEmpty : raid.some((other, i) => i !== index && other.name === value) ? l.raidNameTaken : null;
      problem.hidden = why === null; problem.textContent = why ?? "";
      // The playbook's raid buffs follow the name (S5b).
      if (why === null && value !== m.name) e.edit(() => { renameInBuffs(e.book, m.name, value); e.ownRaid()[index]!.name = value; });
    });
    const tanks = raid.filter((other) => other.role === "tank").length;
    // A lab's raid may lose its last tank (raid.ts raidProblem: a lab needs none).
    const lastTank = bossOf(e.book.boss).lab !== true && m.role === "tank" && tanks === 1;
    // A class keeps the member's role when it can play it, else takes its first; the raid keeps a tank.
    const classes = Object.keys(CLASS_ROLES).filter((cls) => !lastTank || CLASS_ROLES[cls]!.includes("tank"));
    this.#field(box, l.raidClass, this.#select(classes.map((cls) => [cls, e.names.className(cls)] as const), m.cls, (cls) => {
      const own = e.ownRaid()[index]!;
      own.cls = cls;
      const roles = CLASS_ROLES[cls]!;
      if (!roles.includes(own.role)) own.role = roles[0]!;
      tidyBuffs(e.book);
    }));
    const roles = CLASS_ROLES[m.cls]!.filter((role) => !lastTank || role === "tank");
    this.#field(box, l.raidRole, this.#select(roles.map((role) => [role, l.roles[role] ?? role] as const), m.role, (role) => { e.ownRaid()[index]!.role = role as Role; }));
    const remove = document.createElement("button"); remove.textContent = l.raidRemove;
    remove.disabled = lastTank || raid.length <= 1;
    if (lastTank) remove.title = l.raidLastTank;
    remove.addEventListener("click", () => {
      e.edit(() => { e.ownRaid().splice(index, 1); tidyBuffs(e.book); });
      e.selectSlot(e.slot);
    });
    box.append(remove);
    if (lastTank) { const note = document.createElement("div"); note.className = "hint"; note.textContent = l.raidLastTank; box.append(note); }
    this.#renderSheet(box, m);
  }

  /** A raid member's character sheet (engine character/sheet.ts): the values the fight uses. */
  #renderSheet(box: HTMLElement, m: RaidMember): void {
    const e = this.#editor, l = e.l, g = (key: string) => e.names.gameString(key);
    const look = lookFor(m.name, m.cls), gear = gearTierOf(e.difficulty);
    const s = sheetOf({ cls: m.cls, role: m.role, ...(m.spec !== undefined ? { spec: m.spec } : {}), race: look.race, icc: bossOf(e.book.boss).room.map === 631, ...(gear ? { gear } : {}) });
    const head = document.createElement("h3"); head.textContent = `${l.sheet} · ${e.names.raceName(look.race, look.female)} ${e.names.className(m.cls)}`;
    box.append(head);
    const n = (v: number, digits = 0) => formatNumber(l, v, digits, digits > 0);
    const pct = (v: number) => `${n(v, 2)} %`;
    const rows: [string, string][] = [
      [g("HEALTH"), n(s.maxHealth)],
      ...(s.maxMana > 0 ? [[g("MANA"), n(s.maxMana)] as [string, string]] : []),
      [g("ARMOR"), n(s.armor)],
      ...s.stats.map((v, i) => [g(`SPELL_STAT${i + 1}_NAME`), n(v)] as [string, string]),
      [l.sheetAttackPower, m.cls === "hunter" ? `${n(s.attackPower)} / ${n(s.rangedAttackPower)}` : n(s.attackPower)],
      [l.sheetSpellPower, s.healingPower !== s.spellPower ? `${n(s.spellPower)} / ${n(s.healingPower)}` : n(s.spellPower)],
      [l.sheetCrit, `${pct(s.meleeCrit)} / ${pct(s.spellCrit)}`],
      [l.sheetHit, `${pct(s.meleeHit)} / ${pct(s.spellHit)}`],
      [l.sheetHaste, `${pct(s.meleeHaste)} / ${pct(s.spellHaste)}`],
      [g("STAT_EXPERTISE"), n(s.expertise)],
      [g("DEFENSE"), n(s.defense)],
      [g("DODGE"), pct(s.realDodge)],
      [g("PARRY"), pct(s.realParry)],
      ...(s.block > 0 ? [[g("BLOCK"), `${pct(s.block)} (${n(s.blockValue)})`] as [string, string]] : []),
      ...(s.maxMana > 0 ? [[`${g("MANA_REGEN")} ${l.sheetMp5}`, `${n(s.mp5Casting)} / ${n(s.mp5Resting)}`] as [string, string]] : []),
    ];
    const table = document.createElement("div"); table.className = "sheet";
    for (const [label, value] of rows) {
      const row = document.createElement("div"); row.className = "check";
      const a = document.createElement("span"); a.textContent = label;
      const b = document.createElement("span"); b.textContent = value;
      row.append(a, b); table.append(row);
    }
    box.append(table);
    const note = document.createElement("div"); note.className = "hint"; note.textContent = l.sheetNote;
    box.append(note);
  }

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
    this.#field(box, l.targetPick, this.#select([["nearest", l.pickNearest], ["farthest", l.pickFarthest]], entry.pick ?? "nearest",
      (v) => { const own = e.ownTargets()[index]!; if (v === "farthest") own.pick = "farthest"; else delete own.pick; }));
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

  #meterMode: MeterMode = "done";
  #meterWhole = false;
  #meterPlayer: number | null = null;
  /** What the meter shows now, so an unchanged moment rebuilds nothing. */
  #meterKey = "";
  #meterRecording: unknown = null;

  /**
   * The meter (meter.ts): damage, healing or damage taken by player up to the timeline's moment (or
   * the whole fight), with a player's breakdown below. Spell names from Spell.dbc; a creature's by its
   * entry; 0 is a creature's melee or a bot's output model.
   */
  renderMeter(): void {
    const e = this.#editor, l = e.l;
    if (this.#tab !== "meter") return;
    const r = e.recording;
    const upTo = !r ? 0 : this.#meterWhole ? r.seconds * 1000 : e.t;
    const key = `${this.#meterMode}|${this.#meterWhole}|${this.#meterPlayer}|${this.#meterWhole ? "" : Math.floor(upTo / 250)}`;
    if (key === this.#meterKey && r === this.#meterRecording && this.#body.querySelector(".meter")) return;
    this.#meterKey = key;
    this.#meterRecording = r;
    const box = this.#body;
    box.innerHTML = "";
    const root = document.createElement("div"); root.className = "meter";
    box.append(root);
    const modes = document.createElement("div"); modes.className = "pair";
    for (const [mode, label] of [["done", l.meterDone], ["healing", l.meterHealing], ["taken", l.meterTaken]] as const) {
      const b = document.createElement("button"); b.textContent = label;
      b.setAttribute("aria-pressed", String(mode === this.#meterMode));
      b.addEventListener("click", () => { this.#meterMode = mode; this.renderMeter(); });
      modes.append(b);
    }
    root.append(modes);
    const whole = document.createElement("label"); whole.className = "check-line";
    const box2 = document.createElement("input"); box2.type = "checkbox"; box2.checked = this.#meterWhole;
    box2.addEventListener("change", () => { this.#meterWhole = box2.checked; this.renderMeter(); });
    whole.append(box2, ` ${l.meterWhole}`);
    root.append(whole);
    if (!r) return;
    const engaged = r.summary.engaged;
    const head = document.createElement("div"); head.className = "hint";
    const fightTime = engaged === null ? 0 : Math.max(0, upTo - engaged) / 1000;
    head.textContent = this.#meterWhole ? `${l.meterWhole} · ${formatNumber(l, fightTime, 0)} s` : l.meterUpTo.replace("{time}", formatNumber(l, fightTime, 1, true));
    root.append(head);
    const rows = meterRows(r, this.#meterMode, upTo);
    const top = rows[0]?.total ?? 0;
    if (top <= 0) { const none = document.createElement("div"); none.className = "hint"; none.textContent = l.meterNone; root.append(none); return; }
    const whole2 = (n: number) => new Intl.NumberFormat(l.numbers, { maximumFractionDigits: 0 }).format(Math.round(n));
    const list = document.createElement("div"); list.className = "meter-rows";
    for (const row of rows) {
      const line = document.createElement("div");
      line.className = `meter-row${row.id === this.#meterPlayer ? " selected" : ""}`;
      line.innerHTML = `<i></i><span class="n"></span><span class="v"></span>`;
      const bar = line.querySelector("i")!;
      bar.style.width = `${((row.total / top) * 100).toFixed(1)}%`;
      bar.style.background = CLASS_COLOR[row.cls ?? ""] ?? "#888";
      line.querySelector(".n")!.textContent = row.name;
      line.querySelector(".v")!.textContent = `${whole2(row.total)} (${whole2(row.perSecond)} ${l.meterPerSecond}, ${formatNumber(l, row.share * 100, 1, true)} %)`;
      line.addEventListener("click", () => { this.#meterPlayer = this.#meterPlayer === row.id ? null : row.id; this.renderMeter(); });
      list.append(line);
    }
    root.append(list);
    const picked = rows.find((row) => row.id === this.#meterPlayer);
    if (!picked) { const pick = document.createElement("div"); pick.className = "hint"; pick.textContent = l.meterPick; root.append(pick); return; }
    const sub = document.createElement("h3"); sub.textContent = picked.name; root.append(sub);
    // Damage by spell (meter.ts meterSpellRows): direct and periodic lines apart, with casts, hits, crits and misses.
    if (this.#meterMode === "done") {
      const spells = meterSpellRows(r, upTo, picked.id);
      const stop = spells[0]?.total ?? 0;
      const by = document.createElement("h3"); by.textContent = l.meterBySpell; root.append(by);
      for (const s of spells) {
        const line = document.createElement("div"); line.className = "meter-row part";
        line.innerHTML = `<i></i><span class="n"></span><span class="v"></span>`;
        const bar = line.querySelector("i")!;
        bar.style.width = `${stop > 0 ? ((s.total / stop) * 100).toFixed(1) : 0}%`;
        bar.style.background = "#b8702a";
        line.querySelector(".n")!.textContent = s.spell === 0 ? l.meterModel : `${e.names.spell(s.spell)}${s.periodic ? ` ${l.meterPeriodic}` : ""}`;
        line.querySelector(".v")!.textContent = `${whole2(s.total)} (${formatNumber(l, s.share * 100, 1, true)} %)`;
        if (s.resisted > 0) line.title = l.meterResisted.replace("{n}", whole2(s.resisted));
        const landed = s.hits + s.crits;
        const counts = document.createElement("div"); counts.className = "meter-counts";
        counts.textContent = l.meterCounts.replace("{casts}", String(s.casts)).replace("{hits}", String(s.hits)).replace("{crits}", String(s.crits))
          .replace("{rate}", formatNumber(l, landed > 0 ? (s.crits / landed) * 100 : 0, 1, true)).replace("{misses}", String(s.misses));
        root.append(line, counts);
      }
      const byTarget = document.createElement("h3"); byTarget.textContent = l.meterByTarget; root.append(byTarget);
    }
    const module = bossOf(e.book.boss);
    const kindName = (kind: string | undefined) => {
      if (kind === "player") return l.meterPlayers;
      const def = kind === undefined ? undefined : module.units[kind];
      return def ? e.names.creature(def.entry) : kind ?? "?";
    };
    const units = new Map<number, string>();
    for (const u of r.frames[0]?.units ?? []) units.set(u.id, u.name);
    const parts = meterParts(r, this.#meterMode, upTo, picked.id);
    const ptop = parts[0]?.total ?? 0;
    for (const p of parts) {
      const label = p.unit !== undefined ? (units.get(p.unit) ?? kindName(undefined))
        : p.spell === undefined ? kindName(p.kind)
        // A creature's white swing is Auto Attack 6603 since S2c1 Task 6 (melee.ts creatureSwing), as a player's: its melee line.
        : `${kindName(p.kind)}: ${p.spell === 0 ? (p.kind === "player" ? l.meterModel : l.meterMelee) : p.spell === AUTO_ATTACK && p.kind !== "player" ? l.meterMelee : (e.names.spells.get(p.spell) ?? String(p.spell))}`;
      const line = document.createElement("div"); line.className = "meter-row part";
      line.innerHTML = `<i></i><span class="n"></span><span class="v"></span>`;
      const bar = line.querySelector("i")!;
      bar.style.width = `${ptop > 0 ? ((p.total / ptop) * 100).toFixed(1) : 0}%`;
      bar.style.background = "#6a7486";
      line.querySelector(".n")!.textContent = label;
      line.querySelector(".v")!.textContent = `${whole2(p.total)} (${formatNumber(l, p.share * 100, 1, true)} %)`;
      root.append(line);
    }
  }

  /** The results while the run plays: not under a press of the button in them. */
  runChecks(): void { if (this.#tab === "results" && !this.#body.querySelector("button:active")) this.renderChecks(); }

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
