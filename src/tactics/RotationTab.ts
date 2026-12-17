// The Rotation tab (stage S1d, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md "The lab and the editor"):
// for a raid member whose class and role have a rotation (rotations.ts), its entries in order and, at the timeline's
// moment, its bot's latest decision with the trace (the stream's decision event, casters.ts), and the flat editor (the
// owner's choice, Fable's advice): per entry on or off, its spell, its target and (a healer's) its profile (S3c1), earlier, later,
// remove and a new condition, per condition its kind, subject, comparison and number (and the members kind's count). Every change goes through the page's editRotation with an
// operation of rotationEdit.ts; the page checks it and replays the preview when it is valid. Spell names come from Spell.dbc, the words are ours
// (rotationWords.ts).

import type { Editor } from "./Editor.ts";
import { Icons } from "./Icons.ts";
import { spellIconKey } from "./pageSpells.ts";
import {
  FORM, addCond, addEntry, checkOf, condOf, formOf, moveEntry, newCond, removeCond, removeEntry, setCast, setCond, setNoTanks, setProfile, setTarget, specSpells,
  takesNumber, toggleEntry, withForm, type Compare, type CondForm, type FormKind,
} from "./rotationEdit.ts";
import { condText, entryTargetText, holdText, problemText, subjectText, targetText, traceText } from "./rotationWords.ts";
import { formatNumber } from "./labels.ts";
import { ROTATION_SPELLS, specKeyOf } from "../engine/character/specs.ts";
import { fillNames } from "../engine/names.ts";
import { eventsOf, type StreamEvent } from "../engine/stream.ts";
import { ENTRY_TARGETS, HEAL_PROFILES, type Entry, type EntryTarget, type Rotation } from "../engine/rotation.ts";
import type { HealProfile } from "../engine/healTarget.ts";

type DecisionEvent = Extract<StreamEvent, { e: "decision" }>;

export class RotationTab {
  readonly #editor: Editor;
  /** The member's decisions in the shown run, kept while the run and the member stay. */
  #cache: { recording: unknown; unit: number | null; list: DecisionEvent[] } = { recording: null, unit: null, list: [] };
  #traceKey = "";

  constructor(editor: Editor) { this.#editor = editor; }

  /** The selected member's spec (KITS key) when it has a rotation, else null. */
  spec(): string | null {
    const e = this.#editor;
    const m = e.member === null ? undefined : e.raid()[e.member];
    const spec = m ? specKeyOf(m) : null;
    return spec && e.rotation(spec) ? spec : null;
  }

  render(box: HTMLElement): void {
    const e = this.#editor, l = e.l, w = l.rotation;
    const spec = this.spec();
    if (!spec) return;
    const m = e.raid()[e.member!]!;
    const draft = e.rotation(spec)!;
    const head = document.createElement("div"); head.className = "why";
    head.innerHTML = "<b></b>";
    head.querySelector("b")!.textContent = `${l.tabRotation} · ${e.names.className(m.cls)} (${l.roles[m.role] ?? m.role})`;
    box.append(head);
    const hint = document.createElement("div"); hint.className = "hint";
    hint.textContent = `${w.hint} ${w.file.replace("{file}", `server/rotations/${e.rotationFile(spec)}.json`)}`;
    box.append(hint);
    const problem = e.rotationProblem(spec);
    if (problem) {
      const note = document.createElement("div"); note.className = "missing";
      note.textContent = `${problemText(l, problem)} · ${w.lastValid}`;
      box.append(note);
    }
    const list = document.createElement("ol"); list.className = "rotation";
    draft.entries.forEach((entry, i) => list.append(this.#entry(spec, draft, entry, i)));
    box.append(list);
    const add = document.createElement("button"); add.textContent = w.addEntry;
    add.addEventListener("click", () => e.editRotation(spec, (d) => addEntry(d, specSpells(spec).kit[0]!)));
    box.append(add);
    const trace = document.createElement("div"); trace.className = "rotation-trace";
    box.append(trace);
    this.#traceKey = "";
    this.renderTrace(box);
  }

  /** One entry: on or off, the spell's icon and name, its profile, whom it casts at and its conditions in words (its notes on hover). */
  #entry(spec: string, draft: Rotation, entry: Entry, i: number): HTMLLIElement {
    const e = this.#editor, l = e.l, w = l.rotation;
    const names = ROTATION_SPELLS[spec]!;
    const problem = e.rotationProblem(spec);
    const li = document.createElement("li");
    li.className = `rotation-entry${entry.off ? " off" : ""}${problem?.entry === i && problem.cond === undefined ? " bad" : ""}`;
    const head = document.createElement("div"); head.className = "rotation-head";
    const id = names[entry.cast]!;
    const sprite = e.icons?.spell(spellIconKey(id));
    if (sprite) head.append(Icons.element(sprite, 20));
    const name = document.createElement("span"); name.className = "rotation-name"; name.textContent = e.names.spell(id);
    head.append(name);
    if (entry.off) { const badge = document.createElement("span"); badge.className = "badge"; badge.textContent = w.off; head.append(badge); }
    if (entry.profile) { const badge = document.createElement("span"); badge.className = "badge"; badge.textContent = w.profiles[entry.profile]; head.append(badge); }
    li.append(head);
    const words = document.createElement("div"); words.className = "hint rotation-words";
    const conds = entry.when ?? [];
    const at = entryTargetText(l, entry);
    words.textContent = `${at} · ${conds.length ? conds.map((c) => condText(l, checkOf(c, names, entry.cast), (s) => e.names.spell(s))).join(` ${w.and} `) : w.always}`;
    li.append(words);
    if (entry.notes) li.title = fillNames(entry.notes[e.locale], e.names);
    this.#controls(spec, draft, entry, i, li);
    return li;
  }

  /** A select of value and label pairs that runs `set` on a change. */
  #select(options: readonly (readonly [string, string])[], value: string, set: (v: string) => void): HTMLSelectElement {
    const s = document.createElement("select");
    for (const [v, label] of options) { const o = document.createElement("option"); o.value = v; o.textContent = label; s.append(o); }
    s.value = value;
    s.addEventListener("change", () => set(s.value));
    return s;
  }

  /**
   * The entry's controls: on, its spell, its target, a healer's profile (both, raid, tank), earlier, later, remove, a new condition;
   * then each condition's row.
   */
  #controls(spec: string, draft: Rotation, entry: Entry, i: number, li: HTMLLIElement): void {
    const e = this.#editor, l = e.l, w = l.rotation;
    const names = ROTATION_SPELLS[spec]!, spells = specSpells(spec);
    const change = (op: (d: Rotation) => Rotation) => e.editRotation(spec, op);
    const spellLabel = (name: string) => e.names.spell(names[name]!);
    const head = li.querySelector(".rotation-head")!;
    const on = document.createElement("input"); on.type = "checkbox"; on.checked = !entry.off; on.title = w.on;
    on.addEventListener("change", () => change((d) => toggleEntry(d, i)));
    head.prepend(on);
    const spellSelect = this.#select(spells.kit.map((k) => [k, spellLabel(k)] as const), entry.cast, (v) => change((d) => setCast(d, i, v)));
    head.querySelector(".rotation-name")!.replaceWith(spellSelect);
    // Whom it casts at (S3c1); the aim is the absent field.
    const targets: EntryTarget[] = ["aim", ...ENTRY_TARGETS];
    const target = this.#select(targets.map((t) => [t, targetText(l, t)] as const), entry.target ?? "aim", (v) => change((d) => setTarget(d, i, v as EntryTarget)));
    spellSelect.after(target);
    // S7c1: a shield entry's "leave the tanks out" (rotation.ts Entry.noTanks), after the target.
    if (entry.target === "shield") {
      const box = document.createElement("input"); box.type = "checkbox"; box.checked = entry.noTanks === true;
      box.addEventListener("change", () => change((d) => setNoTanks(d, i, box.checked)));
      const label = document.createElement("label"); label.append(box, ` ${w.noTanks}`);
      target.after(label);
    }
    // A healer's entry may belong to one healing profile (the slot's pool chooses it, healTarget.ts healProfileOf); both is the absent field.
    if (spec.endsWith(":healer")) {
      const profiles = ["both", ...HEAL_PROFILES] as const;
      target.after(this.#select(profiles.map((p) => [p, w.profiles[p]] as const), entry.profile ?? "both",
        (v) => change((d) => setProfile(d, i, v === "both" ? null : v as HealProfile))));
    }
    const buttons = document.createElement("div"); buttons.className = "rotation-buttons";
    const button = (text: string, disabled: boolean, op: (d: Rotation) => Rotation) => {
      const b = document.createElement("button"); b.textContent = text; b.disabled = disabled;
      b.addEventListener("click", () => change(op));
      buttons.append(b);
    };
    button(l.earlier, i === 0, (d) => moveEntry(d, i, i - 1));
    button(l.later, i === draft.entries.length - 1, (d) => moveEntry(d, i, i + 1));
    button(w.removeEntry, draft.entries.length === 1, (d) => removeEntry(d, i));
    button(w.addCond, false, (d) => addCond(d, i, newCond(spells)));
    li.append(buttons);
    const problem = e.rotationProblem(spec);
    (entry.when ?? []).forEach((c, j) => {
      const form = formOf(c);
      const set = (patch: Partial<CondForm>) => change((d) => setCond(d, i, j, condOf(withForm(form, patch, spells))));
      const row = document.createElement("div");
      row.className = `rotation-cond${problem?.entry === i && problem.cond === j ? " bad" : ""}`;
      row.append(this.#select((Object.keys(FORM) as FormKind[]).map((k) => [k, w.kinds[k]] as const), form.kind, (v) => set({ kind: v as FormKind })));
      const subject = FORM[form.kind].subject;
      // An aura the client lacks (Rune Strike's window) reads as its client spell, usable (rotationWords.ts subjectText).
      if (subject) row.append(this.#select(spells[subject].map((k) => [k, subjectText(l, names[k]!, (id) => e.names.spell(id))] as const), form.subject ?? "", (v) => set({ subject: v })));
      if (FORM[form.kind].compares.length > 1) row.append(this.#select(FORM[form.kind].compares.map((k) => [k, w.compares[k]] as const), form.compare, (v) => set({ compare: v as Compare })));
      // "after" (13 Dec 2026): the second buff.
      if (form.compare === "after" && subject) row.append(this.#select(spells[subject].map((k) => [k, subjectText(l, names[k]!, (id) => e.names.spell(id))] as const), form.other ?? "", (v) => set({ other: v })));
      if (takesNumber(form.compare)) {
        const input = document.createElement("input"); input.type = "number"; input.step = form.compare === "stacksAtLeast" || form.compare === "stacksBelow" ? "1" : "0.5";
        input.value = form.value === null || Number.isNaN(form.value) ? "" : String(form.value);
        input.addEventListener("change", () => set({ value: input.value === "" ? null : Number(input.value) }));
        row.append(input);
      }
      // The members kind's count (S3c1): how many pool members, at least, after the percent.
      if (form.kind === "members") {
        const count = document.createElement("input"); count.type = "number"; count.step = "1"; count.min = "1"; count.title = w.countField;
        count.value = form.count === null || form.count === undefined || Number.isNaN(form.count) ? "" : String(form.count);
        count.addEventListener("change", () => set({ count: count.value === "" ? null : Number(count.value) }));
        const label = document.createElement("label"); label.append(`${w.countField} `, count);
        row.append(label);
        // S7c1: the target's group instead of my pool (Prayer of Healing).
        const group = document.createElement("input"); group.type = "checkbox"; group.checked = form.group === true;
        group.addEventListener("change", () => set({ group: group.checked }));
        const groupLabel = document.createElement("label"); groupLabel.append(group, ` ${w.groupField}`);
        row.append(groupLabel);
      }
      const remove = document.createElement("button"); remove.textContent = "×"; remove.title = w.removeCond;
      remove.addEventListener("click", () => change((d) => removeCond(d, i, j)));
      row.append(remove);
      li.append(row);
    });
  }

  /** The member's bot's latest decision at or before the timeline's moment, with the trace. */
  renderTrace(box: HTMLElement): void {
    const e = this.#editor, l = e.l, w = l.rotation;
    const out = box.querySelector<HTMLElement>(".rotation-trace");
    const spec = this.spec();
    const r = e.recording;
    if (!out || !spec || !r || e.member === null) return;
    const unit = e.memberUnit(e.member);
    if (this.#cache.recording !== r || this.#cache.unit !== unit) {
      this.#cache = { recording: r, unit, list: unit === null ? [] : eventsOf(r.events, "decision").filter((d) => d.unit === unit) };
      this.#traceKey = "";
    }
    const list = this.#cache.list;
    // The list is in time order: the count of decisions at or before the moment.
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid]!.at <= e.t) lo = mid + 1; else hi = mid; }
    const key = `${spec}|${unit}|${lo}`;
    if (key === this.#traceKey) return;
    this.#traceKey = key;
    out.innerHTML = "";
    const d = list[lo - 1];
    const h = document.createElement("h3");
    out.append(h);
    if (!d) { h.textContent = w.traceNone; return; }
    h.textContent = w.traceAt.replace("{time}", formatNumber(l, (d.at - (r.summary.engaged ?? 0)) / 1000, 1, true));
    const used = e.usedRotation(spec);
    const spell = (id: number) => e.names.spell(id);
    const line = (text: string, cls: string) => { const div = document.createElement("div"); div.className = cls; div.textContent = text; out.append(div); };
    if (d.hold) line(holdText(l, d.hold), "why chosen");
    else line(d.spell !== undefined ? w.chose.replace("{spell}", spell(d.spell)) : w.nothing, "why chosen");
    for (const item of d.above) {
      const entry = used?.entries.find((x) => x.id === item.entry);
      if (!entry) throw new Error(`the trace names entry "${item.entry}", which the run's rotation does not have`);
      line(`${spell(entry.spell)}: ${traceText(l, item, used, spell)}`, "why");
    }
  }
}
