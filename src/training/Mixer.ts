// The mixer: a window with a slider for each kind of sound, for whose sounds they are, and for every single sound heard so far, each with a
// button to try it out. Both pages show it over the same levels (world/Volumes.ts), kept in the browser's store and followed between tabs.

import type { ClientLocale } from "../locale/ClientLocale.ts";
import type { Sounds } from "../world/Sounds.ts";
import { KINDS, LOUDEST, SIDES, Volumes, type Kind, type Side } from "../world/Volumes.ts";

const KEY = "wotlk.volumes";
let shared: Volumes | undefined;
/** The viewer's levels, one set for the page. */
export function sharedVolumes(): Volumes {
  if (shared) return shared;
  const volumes = (shared = new Volumes());
  const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  volumes.read(stored());
  let following = false;
  volumes.onChange(() => { if (!following) try { localStorage.setItem(KEY, volumes.write()); } catch { /* a blocked store forgets them */ } });
  window.addEventListener("storage", (event) => { if (event.key !== KEY && event.key !== null) return; following = true; volumes.read(stored()); following = false; });
  return volumes;
}

interface MixerLabels {
  open: string; title: string; master: string; kinds: Record<Kind, string>; sides: Record<Side, string>; kindsHead: string; sidesHead: string; sidesHint: string;
  soundsHead: string; soundsHint: string; search: string; all: string; changed: string; none: string; test: string; untested: string; back: string; reset: string; sure: string; close: string; loud: string;
}
/** Our own labels (enGB and deDE, listed in docs/BROWSER-TEXT.md). */
export const MIXER_LABELS: Record<ClientLocale, MixerLabels> = {
  enGB: {
    open: "Volumes", title: "Volumes", master: "Everything", kindsHead: "By kind", sidesHead: "By whose it is", sidesHint: "Holds for spells, blows and cries.",
    kinds: { music: "Music", ambience: "Room", speech: "Voices of the bosses", scenes: "Events of the fight", alarms: "Boss timers and threat (DBM, Omen)", casting: "Spells being cast", spells: "Spells and impacts", lasting: "Lasting effects",
      swings: "Weapon swings", hits: "Blows landing", cries: "Cries in the fight", steps: "Footsteps and falling bodies", deaths: "Start of the fight and death" },
    sides: { own: "Yourself (training)", raid: "Your raid", foe: "Bosses, enemies, surroundings" },
    soundsHead: "Single sounds", soundsHint: "What was heard last is on top; what sounds now lights up.", search: "Search", all: "All heard", changed: "Changed",
    none: "Nothing here yet. Let the fight run for a moment.", test: "Try it out", untested: "Not heard yet", back: "Back to 100 %", reset: "Reset all", sure: "Really reset all?", close: "Close", loud: "Above 100 % loud moments may distort.",
  },
  deDE: {
    open: "Lautstärken", title: "Lautstärken", master: "Alles zusammen", kindsHead: "Nach Art", sidesHead: "Nach Verursacher", sidesHint: "Gilt für Zauber, Schläge und Schreie.",
    kinds: { music: "Musik", ambience: "Raumklang", speech: "Stimmen der Bosse", scenes: "Ereignisse im Kampf", alarms: "Boss-Timer und Bedrohung (DBM, Omen)", casting: "Zauber beim Wirken", spells: "Zauber und Einschläge", lasting: "Anhaltende Effekte",
      swings: "Waffenschwünge", hits: "Treffer der Waffen", cries: "Schreie im Kampf", steps: "Schritte und fallende Körper", deaths: "Kampfbeginn und Tod" },
    sides: { own: "Du selbst (Training)", raid: "Dein Raid", foe: "Bosse, Gegner, Umgebung" },
    soundsHead: "Einzelne Geräusche", soundsHint: "Oben steht, was zuletzt zu hören war; was gerade klingt, leuchtet auf.", search: "Suchen", all: "Alle gehörten", changed: "Geänderte",
    none: "Hier ist noch nichts. Lass den Kampf kurz laufen.", test: "Probehören", untested: "Noch nicht gehört", back: "Zurück auf 100 %", reset: "Alles zurücksetzen", sure: "Wirklich alles zurücksetzen?", close: "Schließen", loud: "Über 100 % können laute Momente verzerren.",
  },
};

const CSS = `
.mixer { position: fixed; right: 14px; top: 100px; width: 490px; max-width: calc(100vw - 28px); max-height: calc(100vh - 160px); display: flex; flex-direction: column; z-index: 60; box-sizing: border-box;
  font: 13px system-ui, sans-serif; color: #dde3ea; background: #10141bf5; border: 1px solid #3a4452; border-radius: 8px; box-shadow: 0 8px 30px #000a; pointer-events: auto; overflow: hidden; resize: both; min-width: 380px; min-height: 160px; user-select: none; }
.mixer[hidden] { display: none; }
.mixer header { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid #262e3a; cursor: move; touch-action: none; }
.mixer header b { flex: 1; font-size: 15px; color: #ffd200; }
.mixer .content { overflow: auto; padding: 4px 12px 12px; }
.mixer h4 { margin: 14px 0 4px; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #8fb3d9; }
.mixer .hint { color: #8b95a3; font-size: 11px; margin: 2px 0 6px; }
.mixer .level { display: grid; grid-template-columns: 26px minmax(0, 1fr) 130px 52px 26px; align-items: center; gap: 6px; padding: 2px 4px; border-radius: 4px; }
.mixer .level.now { background: #2b3a1f; }
.mixer .level .what { min-width: 0; line-height: 1.2; }
.mixer .level .what span, .mixer .level .what small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mixer .level .what small { color: #8b95a3; font-size: 10px; }
.mixer button { font: inherit; color: #dde3ea; background: #1c232d; border: 1px solid #333d4b; border-radius: 5px; padding: 3px 9px; cursor: pointer; }
.mixer .level button { padding: 0; height: 22px; width: 26px; font-size: 11px; line-height: 20px; }
.mixer button:hover:not(:disabled) { border-color: #8fb3d9; }
.mixer button:disabled { opacity: .3; cursor: default; }
.mixer button.on { border-color: #ffd200; }
.mixer input, .mixer select { box-sizing: border-box; font: inherit; color: #dde3ea; background: #0b0e13; border: 1px solid #333d4b; border-radius: 4px; padding: 3px 5px; min-width: 0; }
.mixer input[type="range"] { width: 100%; padding: 0; margin: 0; accent-color: #ffd200; }
.mixer input[type="number"] { width: 52px; text-align: right; }
.mixer .find { display: flex; gap: 6px; margin-bottom: 6px; } .mixer .find > * { flex: 1; }
`;

export interface MixerOptions {
  locale: ClientLocale;
  sounds(): Sounds | undefined;
  /** The names of these spells, from the locale's data. */
  spellNames(ids: number[]): Promise<Iterable<readonly [number, string]>>;
  /** What a voice says, by its sound. */
  line(sound: number): string | undefined;
}

interface Row { el: HTMLElement; set(level: number): void; play: HTMLButtonElement }
interface SoundRow extends Row { id: number; kind: Kind; side: Side | undefined; spells: ReadonlySet<number>; name: HTMLElement; about: HTMLElement; at: number }

export class Mixer {
  readonly #options: MixerOptions;
  readonly #l: MixerLabels;
  readonly #volumes = sharedVolumes();
  readonly #root = document.createElement("div");
  readonly #list = document.createElement("div");
  readonly #search = document.createElement("input");
  readonly #show = document.createElement("select");
  readonly #empty = document.createElement("div");
  readonly #levels: { row: Row; level: () => number; kind?: Kind }[] = [];
  readonly #sounds = new Map<number, SoundRow>();
  readonly #names = new Map<number, string>();
  readonly #asked = new Set<number>();
  readonly #forget: () => void;
  #timer: ReturnType<typeof setInterval> | undefined;

  constructor(options: MixerOptions) {
    this.#options = options;
    const l = (this.#l = MIXER_LABELS[options.locale]), root = this.#root, volumes = this.#volumes;
    root.className = "mixer";
    root.hidden = true;
    const style = document.createElement("style");
    style.textContent = CSS;
    const head = document.createElement("header"), title = document.createElement("b"), content = document.createElement("div");
    title.textContent = l.title;
    const reset = this.#button(l.reset, "", () => {
      if (!reset.classList.contains("on")) { reset.classList.add("on"); reset.textContent = l.sure; setTimeout(calm, 3000); return; }
      calm();
      volumes.reset();
    });
    const calm = () => { reset.classList.remove("on"); reset.textContent = l.reset; };
    head.append(title, reset, this.#button("✕", l.close, () => this.close()));
    this.#movable(head);
    content.className = "content";
    const part = (text: string, hint?: string) => {
      const h = document.createElement("h4");
      h.textContent = text;
      content.append(h);
      if (hint) { const p = document.createElement("div"); p.className = "hint"; p.textContent = hint; content.append(p); }
    };
    const level = (name: string, get: () => number, set: (to: number) => void, kind?: Kind) => {
      const row = this.#row(name, set, () => { const one = kind && options.sounds()?.example(kind); if (one) this.#try(one.id, kind, one.side); });
      if (!kind) row.play.style.visibility = "hidden";
      this.#levels.push({ row, level: get, ...(kind ? { kind } : {}) });
      content.append(row.el);
    };
    level(l.master, () => volumes.master, (to) => volumes.setMaster(to));
    const loud = document.createElement("div");
    loud.className = "hint";
    loud.textContent = l.loud;
    content.append(loud);
    part(l.kindsHead);
    for (const kind of KINDS) level(l.kinds[kind], () => volumes.kind(kind), (to) => volumes.setKind(kind, to), kind);
    part(l.sidesHead, l.sidesHint);
    for (const side of SIDES) level(l.sides[side], () => volumes.side(side), (to) => volumes.setSide(side, to));
    part(l.soundsHead, l.soundsHint);
    const find = document.createElement("div");
    find.className = "find";
    this.#search.type = "search";
    this.#search.placeholder = l.search;
    this.#show.append(new Option(l.all, "all"), new Option(l.changed, "changed"), ...KINDS.map((kind) => new Option(l.kinds[kind], kind)));
    find.append(this.#search, this.#show);
    this.#empty.className = "hint";
    this.#empty.textContent = l.none;
    this.#search.addEventListener("input", () => this.#refresh(true));
    this.#show.addEventListener("change", () => { this.#show.blur(); this.#refresh(true); });
    content.append(find, this.#empty, this.#list);
    root.append(style, head, content);
    // What is typed here is not the game's; every other key is, so a slider let go gives the keys back.
    root.addEventListener("keydown", (event) => { if (event.target instanceof HTMLInputElement && event.target.type !== "range") event.stopPropagation(); });
    root.addEventListener("pointerup", (event) => { const el = event.target; if (el instanceof HTMLButtonElement || (el instanceof HTMLInputElement && el.type === "range")) el.blur(); });
    document.body.append(root);
    this.#forget = volumes.onChange(() => { options.sounds()?.remix(); if (!root.hidden) this.#refresh(false); });
  }

  /** The text of the button that opens it. */
  get label(): string { return this.#l.open; }
  toggle(): void { if (this.#root.hidden) this.open(); else this.close(); }
  open(): void {
    this.#root.hidden = false;
    // From the left from now on, so that its corner can be pulled.
    this.#root.style.left ||= `${this.#root.getBoundingClientRect().left}px`;
    this.#root.style.right = "auto";
    this.#refresh(true);
    this.#timer ??= setInterval(() => this.#refresh(false), 300);
  }
  close(): void {
    this.#root.hidden = true;
    clearInterval(this.#timer);
    this.#timer = undefined;
    this.#options.sounds()?.endPreview();
  }
  /** Takes the window from the page. */
  dispose(): void { this.close(); this.#forget(); this.#root.remove(); }

  #button(text: string, title: string, run: () => void): HTMLButtonElement {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.title = title;
    b.addEventListener("click", run);
    return b;
  }

  #movable(head: HTMLElement): void {
    let grip: { x: number; y: number } | undefined;
    head.addEventListener("pointerdown", (event) => {
      if (event.target instanceof HTMLButtonElement) return;
      const box = this.#root.getBoundingClientRect();
      grip = { x: event.clientX - box.left, y: event.clientY - box.top };
      head.setPointerCapture(event.pointerId);
    });
    head.addEventListener("pointermove", (event) => {
      if (!grip) return;
      Object.assign(this.#root.style, { left: `${Math.max(0, Math.min(innerWidth - 80, event.clientX - grip.x))}px`, top: `${Math.max(0, Math.min(innerHeight - 40, event.clientY - grip.y))}px` });
    });
    head.addEventListener("pointerup", () => { grip = undefined; });
    head.addEventListener("pointercancel", () => { grip = undefined; });
  }

  #row(name: string, set: (level: number) => void, play: () => void): Row {
    const el = document.createElement("div"), what = document.createElement("div"), text = document.createElement("span"), range = document.createElement("input"), number = document.createElement("input");
    el.className = "level";
    what.className = "what";
    text.textContent = text.title = name;
    what.append(text);
    for (const input of [range, number]) { input.min = "0"; input.max = String(LOUDEST); input.step = "1"; }
    range.type = "range";
    number.type = "number";
    range.setAttribute("aria-label", name);
    number.setAttribute("aria-label", `${name} (%)`);
    const back = this.#button("↺", this.#l.back, () => set(100)), test = this.#button("▶", this.#l.test, play);
    range.addEventListener("input", () => set(Number(range.value)));
    number.addEventListener("input", () => { if (number.value !== "") set(Number(number.value)); });
    number.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === "Escape") number.blur(); });
    number.addEventListener("blur", () => { number.value = range.value; });
    el.append(test, what, range, number, back);
    return {
      el, play: test,
      set: (level) => {
        range.value = String(level);
        if (document.activeElement !== number) number.value = String(level);
        back.style.visibility = level === 100 ? "hidden" : "visible";
      },
    };
  }

  #try(id: number, kind: Kind, side: Side | undefined): void {
    const sounds = this.#options.sounds();
    if (!sounds) return;
    if (sounds.previewing === id) sounds.endPreview(); else sounds.preview(id, kind, side);
    this.#refresh(false);
  }

  /** Brings the window to the levels and to what was heard; `sorted`: the single sounds' order too (else only while nobody points at them). */
  #refresh(sorted: boolean): void {
    const sounds = this.#options.sounds(), l = this.#l, now = performance.now();
    for (const { row, level, kind } of this.#levels) {
      row.set(level());
      if (!kind) continue;
      row.play.disabled = !sounds?.example(kind);
      row.play.title = row.play.disabled ? l.untested : l.test;
    }
    // Every sound heard here, and those changed before that were not heard yet.
    const all = new Map<number, { kind: Kind; side: Side | undefined; spells: ReadonlySet<number>; count: number; at: number }>();
    for (const [id, one] of this.#volumes.sounds) all.set(id, { kind: one.kind, side: undefined, spells: new Set(one.spells), count: 0, at: 0 });
    for (const [id, one] of sounds?.heard ?? []) all.set(id, one);
    for (const [id, one] of this.#sounds) if (!all.has(id)) { one.el.remove(); this.#sounds.delete(id); sorted = true; }
    const unnamed: number[] = [];
    for (const [id, one] of all) {
      let row = this.#sounds.get(id);
      if (!row) {
        const base = this.#row("", (to) => this.#volumes.setSound(id, to, row!.kind, [...row!.spells]), () => this.#try(id, row!.kind, row!.side));
        const about = document.createElement("small"), name = base.el.querySelector<HTMLElement>(".what span")!;
        name.after(about);
        row = { ...base, id, name, about, kind: one.kind, side: one.side, spells: one.spells, at: 0 };
        this.#sounds.set(id, row);
      }
      Object.assign(row, { kind: one.kind, side: one.side, spells: one.spells, at: one.at });
      const own = sounds?.tables.name(id) ?? "", spells = [...new Set([...one.spells].flatMap((s) => this.#names.get(s) ?? []))];
      for (const spell of one.spells) if (!this.#asked.has(spell)) { this.#asked.add(spell); unnamed.push(spell); }
      const line = one.kind === "speech" ? this.#options.line(id) : undefined;
      const name = line ?? (spells.length ? spells.slice(0, 3).join(", ") : own || String(id));
      const about = [l.kinds[one.kind], one.side ? l.sides[one.side] : "", one.count ? `${one.count}×` : "", name === own ? "" : own].filter(Boolean).join(" · ");
      if (row.name.textContent !== name) row.name.textContent = name;
      row.name.title = line ?? (spells.join(", ") || name);
      if (row.about.textContent !== about) row.about.textContent = row.about.title = about;
      row.set(this.#volumes.sound(id));
      row.el.classList.toggle("now", (one.count > 0 && now - one.at < 500) || sounds?.previewing === id);
    }
    if (unnamed.length) void this.#options.spellNames(unnamed).then((names) => { for (const [id, name] of names) this.#names.set(id, name); }, (error: unknown) => { console.warn("the mixer's spell names", error); for (const id of unnamed) this.#asked.delete(id); });
    const show = this.#show.value, search = this.#search.value.trim().toLocaleLowerCase(this.#options.locale === "deDE" ? "de" : "en");
    let shown = 0;
    for (const row of this.#sounds.values()) {
      const fits = (show === "all" || (show === "changed" ? this.#volumes.sounds.has(row.id) : row.kind === show))
        && (!search || `${row.name.title} ${row.about.textContent}`.toLocaleLowerCase(this.#options.locale === "deDE" ? "de" : "en").includes(search));
      // A sound put back to 100 % under "changed" stays until one looks elsewhere.
      row.el.hidden = !fits && (sorted || row.el.hidden || !this.#held);
      row.el.style.display = row.el.hidden ? "none" : "";
      if (!row.el.hidden) shown++;
    }
    this.#empty.hidden = shown > 0;
    if (sorted || !this.#held) {
      const order = [...this.#sounds.values()].sort((a, b) => b.at - a.at);
      order.forEach((row, i) => { if (this.#list.children[i] !== row.el) this.#list.insertBefore(row.el, this.#list.children[i] ?? null); });
    } else for (const row of this.#sounds.values()) if (!row.el.isConnected) this.#list.append(row.el);
  }
  /** Someone is at the list: nothing moves under the pointer. */
  get #held(): boolean { return this.#list.matches(":hover") || this.#list.contains(document.activeElement); }
}
