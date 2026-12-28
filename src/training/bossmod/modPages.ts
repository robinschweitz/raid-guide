// The setup window's pages of the boss timers and the threat meter: on or off, sounds, size, places, and which bars and warnings of this boss show.

import type { AlertSet, BarDef, CallDef, ShoutDef } from "../../engine/alerts.ts";
import type { ClientLocale } from "../../locale/ClientLocale.ts";
import { entryWords, MOD_LABELS } from "./modLabels.ts";
import type { ModLayer } from "./ModLayer.ts";
import type { ModSettings, ModStore } from "./modStore.ts";

export interface ModPageHost { locale: ClientLocale; boss: string; alerts: AlertSet | undefined; store: ModStore; layer: ModLayer }
interface Page { label: string; build(root: HTMLElement): void; left(): void }

export function modPages(host: ModPageHost): Page[] {
  const { store, layer, alerts, boss, locale } = host, l = MOD_LABELS[locale];
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = ""): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e; };
  const button = (text: string, run: () => void): HTMLButtonElement => { const b = el("button", text); b.type = "button"; b.addEventListener("click", run); return b; };
  const tick = (text: string, on: boolean, set: (on: boolean) => void): HTMLLabelElement => { const label = el("label"), box = el("input"); box.type = "checkbox"; box.checked = on; box.addEventListener("change", () => { set(box.checked); layer.update(); }); label.append(box, ` ${text}`); return label; };
  const slider = (text: string, value: number, [min, max, step]: readonly [number, number, number], say: (v: number) => string, set: (v: number) => void): HTMLLabelElement => {
    const label = el("label"), input = el("input"), told = el("span", ` ${say(value)}`);
    Object.assign(input, { type: "range", min: String(min), max: String(max), step: String(step) });
    input.value = String(value);
    input.addEventListener("input", () => { const v = Number(input.value); set(v); told.textContent = ` ${say(v)}`; layer.update(); });
    label.append(`${text} `, input, told);
    return label;
  };
  const percent = (v: number): string => `${Math.round(v * 100)} %`;
  const set = (next: Partial<ModSettings>): void => store.set(next);
  const again = (root: HTMLElement, build: (root: HTMLElement) => void): void => { const top = root.scrollTop; root.replaceChildren(); build(root); root.scrollTop = top; };

  const timers = (root: HTMLElement): void => {
    layer.editing = true;
    const p = l.timerPage, s = store.settings;
    root.append(el("p", p.hint), tick(p.show, s.timers, (timers) => set({ timers })), tick(p.sounds, s.timerSounds, (timerSounds) => set({ timerSounds })),
      slider(p.scale, s.timerScale, [0.6, 1.8, 0.05], percent, (timerScale) => set({ timerScale })), el("p", p.moveHint));
    const row = el("div", "", "row2");
    row.append(button(p.back, () => { store.back(["bars", "big", "calls", "shouts", "range"]); layer.update(); }));
    root.append(row, el("h4", p.entries));
    if (!alerts) { root.append(el("p", p.none)); return; }
    root.append(el("p", p.entriesHint));
    const part = (kind: "bars" | "calls" | "shouts", defs: Readonly<Record<string, BarDef | CallDef | ShoutDef>>): void => {
      if (!Object.keys(defs).length) return;
      root.append(el("h4", p[kind]));
      for (const [key, def] of Object.entries(defs)) {
        const words = entryWords(locale, kind, def, layer.names).replace("%s", "…").replace("%n", "s" in def && def.s !== undefined ? String(def.s) : "…"), entry = `${boss}/${kind}/${key}`, usual = layer.usual(def);
        root.append(tick(words, store.isOn(entry, usual), (on) => store.turn(entry, on, usual)));
      }
    };
    const yards = layer.yards;
    if (alerts.range && yards) { const entry = `${boss}/range/list`, usual = layer.usual(alerts.range); root.append(tick(p.range.replace("%n", String(yards)), store.isOn(entry, usual), (on) => store.turn(entry, on, usual))); }
    part("shouts", alerts.shouts); part("calls", alerts.calls); part("bars", alerts.bars);
    const reset = el("div", "", "row2");
    reset.append(button(p.usual, () => { store.usual(boss); layer.update(); again(root, timers); }));
    root.append(reset);
  };
  const threat = (root: HTMLElement): void => {
    layer.editing = true;
    const p = l.threatPage, s = store.settings;
    root.append(el("p", p.hint), tick(p.show, s.threat, (threat) => set({ threat })), tick(p.sounds, s.threatSounds, (threatSounds) => set({ threatSounds })),
      slider(p.scale, s.threatScale, [0.6, 1.8, 0.05], percent, (threatScale) => set({ threatScale })), slider(p.rows, s.threatRows, [3, 25, 1], String, (threatRows) => set({ threatRows })), el("p", p.moveHint));
    const row = el("div", "", "row2");
    row.append(button(p.back, () => { store.back(["threat"]); layer.update(); }));
    root.append(row);
  };
  const left = (): void => { layer.editing = false; };
  return [{ label: l.timerPage.title, build: timers, left }, { label: l.threatPage.title, build: threat, left }];
}
