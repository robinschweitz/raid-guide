// The right column for what the engine and the boss's module bring along: a ready-made rule, an entry of the kill order, a habit of the raid.
// In the same form as the owner's own orders (OrderPanel.ts): when, who, what, with the logic as steps and its numbers in them (builtins.ts).

import { hasOwnSpells, manySpells, namesSpells, namesUnits, spellsOf, unitsOf, defOf } from "../engine/builtin.ts";
import type { MechanicDef } from "../engine/boss.ts";
import { bossOf } from "../engine/bosses/index.ts";
import { CROWD_CONTROL } from "../engine/bots.ts";
import { fillNames } from "../engine/names.ts";
import type { Mechanic, TargetOrder } from "../engine/playbook.ts";
import { COOLDOWNS, habitOn, habitWords, kindName, killSteps, mechanicMoment, numberOf, ORDERED, setHabit, setNumber, stepsOf, type HabitKey } from "./builtins.ts";
import { BUILTIN_WORDS } from "./builtinWords.ts";
import { mechanicChapters, targetChapters } from "./chapters.ts";
import type { Editor } from "./Editor.ts";
import { copyMechanic, moveEntry, OWN_MOVES, removeRule, setOwnMove, type OwnMove } from "./editing.ts";
import { whereNow } from "./NewOrder.ts";
import { conditionText, momentText } from "./orders.ts";
import type { Fields, OrderParts } from "./OrderParts.ts";
import type { Picker } from "./Picker.ts";
import { adds, bossSpellIcon, bossSpells, namesOf, whoText } from "./vocabulary.ts";

export class BuiltinPanel {
  readonly #editor: Editor;
  readonly #picker: Picker;
  readonly #f: Fields;
  readonly #parts: OrderParts;
  #more = false;

  constructor(editor: Editor, picker: Picker, fields: Fields, parts: OrderParts) { this.#editor = editor; this.#picker = picker; this.#f = fields; this.#parts = parts; }

  /** A ready-made rule of the boss's module (playbook.ts Mechanic). */
  mechanic(box: HTMLElement, rule: Mechanic): void {
    const e = this.#editor, l = e.l, w = l.board, t = BUILTIN_WORDS[e.locale], p = this.#parts, f = this.#f, n = namesOf(e), module = bossOf(e.book.boss);
    const kind = module.mechanics[rule.kind], def = defOf(module, rule);
    if (!kind || !def) throw new Error(`boss module "${module.id}" has no mechanic rule "${rule.kind}"`);
    p.offNote(box, rule);
    this.#sentence(box, rule.label?.[e.locale] ? fillNames(rule.label[e.locale], e.names) : "", `${whoText(e, rule.slots)}: ${kindName(e, def)}`);

    const cooldown = COOLDOWNS.includes(def.rule), moment = mechanicMoment(module, { ...rule, when: [] });
    const icon = moment.spell !== undefined ? bossSpellIcon(e, moment.spell) : moment.unit !== undefined ? e.icons?.spell(moment.unit) : undefined;
    p.when(box, `rule:${rule.id}`, rule, moment.key === "always" ? [] : [{ text: momentText(n, moment), icon }]);
    if (cooldown) {
      const b = l.buffs;
      f.field(box, b.ruleStage, f.select([["", b.atPull], ...e.book.phases.map((x): [string, string] => [x.id, e.stageLabel(x.id)])], rule.stage ?? "", (v) => { if (v) rule.stage = v; else delete rule.stage; }));
    }
    if (cooldown || def.rule === "defensive-at-power")
      f.field(box, l.buffs.ruleHealth, f.number(rule.health, (v) => { if (v === undefined) delete rule.health; else rule.health = Math.max(1, Math.min(99, Math.round(v))); }, 1));

    p.who(box, rule.slots, (next) => { e.edit(() => { rule.slots = next; }); e.selectRule(rule.id); }, ORDERED.includes(def.rule));
    this.#casters(box, def.rule);

    p.heading(box, t.logic);
    this.#steps(box, stepsOf(e, rule), (key) => {
      const v = numberOf(rule, kind, key);
      const input = f.number(v.value, (to) => setNumber(rule, kind, key, to), v.whole ? 1 : 0.5);
      input.min = String(v.min); input.max = String(v.max); input.title = `${e.num(v.min)}–${e.num(v.max)}`;
      return input;
    });
    if (def.rule === "power-infusion" || def.rule === "pain-suppression")
      f.field(box, l.buffs.ruleTarget, f.select([["mainTank", l.healPool.members.mainTank], ...e.book.slots.map((s): [string, string] => [s.id, e.slotLabel(s.id)])], rule.target ?? "mainTank", (v) => { rule.target = v; }));
    if (def.rule === "power-infusion") p.say(box, l.buffs.modelHaste);
    if (namesUnits(def)) this.#units(box, rule, def, unitsOf(kind));
    if (namesSpells(def)) this.#spells(box, rule, def, spellsOf(kind));
    if (def.rule === "gather" || def.rule === "stand") this.#places(box, rule, def.rule);
    if (def.rule === "share") f.field(box, t.helpers, f.number(rule.helpers, (v) => { if (v === undefined || v < 1) delete rule.helpers; else rule.helpers = Math.round(v); }, 1)).append(hint(t.helpersAll));
    if (def.rule === "crowd-control") {
      const classes = [...new Set(e.raid().map((m) => m.cls))].filter((cls) => CROWD_CONTROL[cls] !== undefined);
      f.field(box, l.ruleFirstClass, f.select([["", l.anyClass], ...classes.map((cls): [string, string] => [cls, e.names.className(cls)])], rule.firstClass ?? "", (v) => { if (v) rule.firstClass = v; else delete rule.firstClass; }));
    }

    const more = this.#folded(box);
    p.say(more, fillNames(def.label[e.locale], e.names));
    this.#modes(more, rule);
    f.words(more, w.ownName, () => rule.label, (v) => { if (v) rule.label = v; else delete rule.label; }, false);
    f.words(more, l.notes, () => rule.notes, (v) => { if (v) rule.notes = v; else delete rule.notes; }, true);

    p.shown(box, rule, mechanicChapters(module, e.book, rule));
    const end = this.#row(box, "pair three order-end");
    p.offButton(end, rule);
    if (!["heroism", "divine-sacrifice"].includes(def.rule)) this.#button(end, w.duplicate, () => { let id = ""; e.edit(() => { id = copyMechanic(e.book, rule.id); }); e.selectRule(id); });
    this.#button(end, l.own.removeRule, () => { e.edit(() => removeRule(e.book, rule.id)); e.selectSlot(e.slot); }).className = "danger";
  }

  /** An entry of the kill order: attacked before the boss. The boss's default becomes the playbook's own with the first change. */
  target(box: HTMLElement, index: number): void {
    const e = this.#editor, l = e.l, t = BUILTIN_WORDS[e.locale], p = this.#parts, f = this.#f, n = namesOf(e);
    const all = e.targets(), entry = all[index];
    if (!entry) return;
    const own = (): TargetOrder => e.ownTargets()[index]!, name = n.unit(entry.unit);
    p.offNote(box, entry);
    this.#sentence(box, "", `${whoText(e, entry.slots)}: ${t.killWhat.replace("{unit}", name)}`);
    if (entry.isDefault) p.say(box, t.killDefault);
    p.when(box, `target:${index}`, entry, [{ text: conditionText(n, { if: "alive", unit: entry.unit }), icon: e.icons?.spell(entry.unit) }], own);
    p.who(box, entry.slots, (next) => { e.edit(() => { own().slots = next; }); e.selectTarget(index); });

    p.heading(box, t.logic);
    this.#steps(box, killSteps(e, entry));
    f.field(box, l.targetPick, f.select([["nearest", l.pickNearest], ["farthest", l.pickFarthest]], entry.pick ?? "nearest", (v) => { if (v === "farthest") own().pick = "farthest"; else delete own().pick; }));
    f.field(box, t.share, f.select((["module", "each", "together"] as const).map((k): [string, string] => [k, t.shares[k]]), entry.share ?? "module", (v) => { if (v === "module") delete own().share; else own().share = v as "each" | "together"; }));
    const taunt = document.createElement("label"), check = document.createElement("input"); check.type = "checkbox"; check.checked = !entry.untaunted;
    check.addEventListener("change", () => e.edit(() => { if (check.checked) delete own().untaunted; else own().untaunted = true; }));
    taunt.append(check, ` ${t.tauntIt}`); box.append(taunt);

    // Its place: the whole order as a list, this one marked.
    p.heading(box, t.place);
    const list = document.createElement("ol"); list.className = "kill-order"; box.append(list);
    all.forEach((other, i) => {
      const li = document.createElement("li"); li.textContent = `${n.unit(other.unit)} · ${whoText(e, other.slots)}`;
      li.classList.toggle("selected", i === index); li.classList.toggle("off", other.off === true);
      li.addEventListener("click", () => e.selectTarget(i));
      list.append(li);
    });
    const order = this.#row(box, "pair");
    for (const [text, by] of [[l.earlier, -1], [l.later, 1]] as const) this.#button(order, text, () => { let to = index; e.edit(() => { to = moveEntry(e.ownTargets(), index, by); }); e.selectTarget(to); })
      .disabled = index + by < 0 || index + by >= all.length;
    this.#button(box, t.killAdd, () => this.#picker.ask({ title: t.killAdd, sections: [{ tiles: adds(e).map(([unit, text]) => ({ text, icon: e.icons?.spell(unit), pick: () => {
      this.#picker.close();
      let at = 0;
      e.edit(() => { const to = e.ownTargets(); to.push({ unit, slots: [...entry.slots] }); at = to.length - 1; });
      e.selectTarget(at);
    } })) }] })).className = "add wide";

    this.#modes(this.#folded(box), entry, own);
    p.shown(box, entry, targetChapters(bossOf(e.book.boss), e.book, entry), own);
    const end = this.#row(box, "pair order-end");
    p.offButton(end, entry, own);
    this.#button(end, t.killRemove, () => { e.edit(() => { e.ownTargets().splice(index, 1); }); e.selectSlot(e.slot); }).className = "danger";
  }

  /** A habit of the raid, or the list of what is fixed at this boss. */
  habit(box: HTMLElement, habit: HabitKey): void {
    const e = this.#editor, t = BUILTIN_WORDS[e.locale], p = this.#parts, words = habitWords(e, habit), on = habitOn(e.book, habit);
    if (!on) p.say(box, t.isOff, "hint inactive");
    this.#sentence(box, "", words.name);
    if (habit !== "fixed") p.heading(box, t.logic);
    this.#steps(box, words.steps);
    if (habit === "fixed") { for (const text of [t.fixedHint, t.rotationHint, t.reactionHint]) p.say(box, text); return; }
    p.say(box, t.habitHint);
    this.#button(this.#row(box, "pair order-end"), on ? t.off : t.on, () => e.edit(() => {
      if ((OWN_MOVES as readonly string[]).includes(habit)) setOwnMove(e.book, habit as OwnMove, !on); else setHabit(e.book, habit as Exclude<HabitKey, OwnMove | "fixed">, !on);
    }));
  }

  #row(box: HTMLElement, name: string): HTMLElement { const d = document.createElement("div"); d.className = name; box.append(d); return d; }
  #button(into: HTMLElement, text: string, press: () => void): HTMLButtonElement { const b = document.createElement("button"); b.textContent = text; b.addEventListener("click", press); into.append(b); return b; }
  #sentence(box: HTMLElement, name: string, text: string): void {
    const d = this.#row(box, "order-sentence");
    if (name) this.#parts.say(d, name, "order-name");
    this.#parts.say(d, text, "");
  }
  #folded(box: HTMLElement): HTMLElement {
    const more = document.createElement("details"), summary = document.createElement("summary"); more.className = "more"; more.open = this.#more;
    more.addEventListener("toggle", () => { this.#more = more.open; });
    summary.textContent = BUILTIN_WORDS[this.#editor.locale].more; more.append(summary); box.append(more);
    return more;
  }

  /** The logic, step by step; {v:key} becomes a field for its number. */
  #steps(box: HTMLElement, steps: readonly string[], input?: (key: string) => HTMLElement): void {
    const ol = document.createElement("ol"); ol.className = "steps"; box.append(ol);
    for (const step of steps) {
      const li = document.createElement("li");
      for (const part of step.split(/(\{v:\w+\})/)) { const key = /^\{v:(\w+)\}$/.exec(part)?.[1]; li.append(key !== undefined && input ? input(key) : part); }
      ol.append(li);
    }
  }

  /** In which modes it holds. */
  #modes(box: HTMLElement, held: { difficulty?: "normal" | "heroic"; size?: 10 | 25 }, own: () => { difficulty?: "normal" | "heroic"; size?: 10 | 25 } = () => held): void {
    const l = this.#editor.l, f = this.#f;
    f.field(box, l.ruleDifficulty, f.select([["", l.bothDifficulties], ["normal", l.normalOnly], ["heroic", l.heroicOnly]], held.difficulty ?? "", (v) => { if (v) own().difficulty = v as "normal" | "heroic"; else delete own().difficulty; }));
    f.field(box, l.own.size, f.select([["", l.own.bothSizes], ["10", l.own.size10], ["25", l.own.size25]], held.size === undefined ? "" : String(held.size), (v) => { if (v) own().size = Number(v) as 10 | 25; else delete own().size; }));
  }

  /** Says so when the raid has nobody who could cast it. */
  #casters(box: HTMLElement, kind: MechanicDef["rule"]): void {
    const e = this.#editor, b = e.l.buffs, has = (cls: string, role?: string) => e.raid().some((m) => m.cls === cls && (!role || m.role === role));
    const missing = kind === "heroism" ? !has("shaman") && b.noShaman : kind === "divine-sacrifice" ? !has("paladin", "tank") && b.noPaladinTank
      : (kind === "power-infusion" || kind === "pain-suppression") && !has("priest", "healer") && b.noPriestHealer;
    if (missing) this.#parts.say(box, missing, "hint inactive");
  }

  /** The adds it is about, in their order. The kind's own again: the rule names none. */
  #units(box: HTMLElement, rule: Mechanic, def: MechanicDef, kindsOwn: readonly string[]): void {
    const e = this.#editor, t = BUILTIN_WORDS[e.locale], now = [...unitsOf(def)], chips = document.createElement("div"); chips.className = "chips";
    const offered = [...new Set([...now, ...adds(e).map(([unit]) => unit)])];
    for (const unit of offered) {
      const at = now.indexOf(unit);
      this.#parts.chip(chips, `${at >= 0 ? `${at + 1}. ` : ""}${namesOf(e).unit(unit)}`, e.icons?.spell(unit), () => {
        const next = at >= 0 ? now.filter((u) => u !== unit) : [...now, unit];
        // The last one stays: a rule about nothing is switched off instead.
        if (next.length) e.edit(() => { if (JSON.stringify(next) === JSON.stringify(kindsOwn)) delete rule.units; else rule.units = next; });
      }).setAttribute("aria-pressed", String(at >= 0));
    }
    this.#f.field(box, t.units, chips).append(hint(t.unitsHint));
  }

  #spells(box: HTMLElement, rule: Mechanic, def: MechanicDef, kindsOwn: readonly string[]): void {
    const e = this.#editor, t = BUILTIN_WORDS[e.locale], now = [...spellsOf(def)], many = manySpells(def), chips = document.createElement("div"); chips.className = "chips";
    const set = (next: string[]) => e.edit(() => { if (JSON.stringify(next) === JSON.stringify(kindsOwn)) delete rule.spells; else rule.spells = next; });
    const ask = (done: (spell: string) => void) => this.#picker.ask({ title: t.spells, filter: true, sections: [{ tiles: bossSpells(e).map(([spell, text]) => ({ text, icon: bossSpellIcon(e, spell), pick: () => { this.#picker.close(); done(spell); } })) }] });
    for (const spell of now) this.#parts.chip(chips, namesOf(e).bossSpell(spell), bossSpellIcon(e, spell), () => { if (!many) ask((s) => set([s])); else if (now.length > 1) set(now.filter((s) => s !== spell)); })
      .setAttribute("aria-pressed", "true");
    if (many) { const add = this.#button(chips, "+", () => ask((s) => { if (!now.includes(s)) set([...now, s]); })); add.className = "chip-add"; add.ariaLabel = t.spells; }
    this.#f.field(box, t.spells, chips);
    if (hasOwnSpells(rule)) this.#button(box, e.l.targetDefault, () => e.edit(() => { delete rule.spells; }));
  }

  /** The places of a gather or stand rule (gather.ts, shelter.ts), numbered as the map's rings; at a gather rule each with who gathers there. */
  #places(box: HTMLElement, rule: Mechanic, kind: "gather" | "stand"): void {
    const e = this.#editor, l = e.l, f = this.#f, groups = rule.groups ?? [];
    this.#parts.heading(box, l.board.spots.replace("{n}", String(groups.length)));
    this.#parts.say(box, l.board.dragSpots);
    groups.forEach((group, i) => {
      const at = this.#row(box, "spot"), number = document.createElement("b"); number.textContent = String(i + 1);
      at.append(number, f.number(group.at[0], (v) => { if (v !== undefined) group.at[0] = v; }), f.number(group.at[1], (v) => { if (v !== undefined) group.at[1] = v; }));
      const drop = this.#button(at, "×", () => e.edit(() => { groups.splice(i, 1); })); drop.title = drop.ariaLabel = l.gather.remove; drop.disabled = groups.length < 2;
      if (group.label?.[e.locale]) this.#parts.say(box, group.label[e.locale]);
      if (kind === "gather") {
        const chips = document.createElement("div"); chips.className = "chips";
        for (const slot of e.book.slots.filter((s) => rule.slots.includes(s.id))) {
          const on = group.slots.includes(slot.id);
          this.#parts.chip(chips, e.slotLabel(slot.id), undefined, () => e.edit(() => { group.slots = e.book.slots.map((s) => s.id).filter((id) => (id === slot.id ? !on : group.slots.includes(id))); })).setAttribute("aria-pressed", String(on));
        }
        f.field(box, l.gather.members, chips);
      }
    });
    // A new place lies where the selected group stands now.
    this.#button(box, kind === "gather" ? l.gather.add : l.board.spotAdd, () => e.edit(() => { (rule.groups ??= []).push({ at: whereNow(e, [e.slot]), slots: [] }); })).className = "add wide";
    // Everyone to the nearest: the steps say so.
    const def = bossOf(e.book.boss).mechanics[rule.kind];
    if (kind === "gather") this.#parts.say(box, l.gather.hint); else if (def?.rule === "stand" && !def.nearest) this.#parts.say(box, l.standHint);
  }
}

function hint(text: string): HTMLElement { const d = document.createElement("div"); d.className = "hint"; d.textContent = text; return d; }
