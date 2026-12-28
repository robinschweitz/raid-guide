// The window in which a player sets the game up as he knows it: his bars, keys, macros, WeakAuras and the feel of the mouse. The fight stands while
// it is open. On the bars' page every place of the bars shows: spells and macros are dragged there, and a key pressed over a button is bound to it.

import type { ClientLocale } from "../locale/ClientLocale.ts";
import { BINDING_LABELS, SETUP_LABELS, type SetupLabels } from "./setupLabels.ts";
import type { Bars, Held } from "./Bars.ts";
import { bind, COMMANDS, importKeys, keyOf, keysOf, mouseKeyOf, shortKey, slotCommand, slotOf, wheelKeyOf, BARS, BAR_SIZE } from "./keys.ts";
import { macroProblems, type MacroBook } from "./macros.ts";
import { MACRO_BODY } from "./playerSetup.ts";
import { addMacros, type Macro, type PlayerSetup } from "./playerSetup.ts";

export interface SetupHost {
  locale: ClientLocale;
  strings: ReadonlyMap<string, string>;
  setup: PlayerSetup;
  book: MacroBook;
  bars: Bars;
  spell(id: number): { name: string; icon: string | undefined } | undefined;
  iconUrl(icon: string): Promise<string | undefined>;
  /** The spell a macro stands for now. */
  face(body: string): number | null;
  /** The window opened or closed: the fight stands while it is open. */
  opened(open: boolean): void;
  /** Further pages (the WeakAuras). */
  pages?: readonly { label: string; build(root: HTMLElement): void; left?(): void }[];
}

const CSS = `
.setup { position: fixed; left: 14px; top: 60px; width: 620px; max-width: calc(100vw - 28px); max-height: calc(100vh - 80px - var(--setup-bars, 0px)); display: flex; flex-direction: column; z-index: 60; box-sizing: border-box;
  font: 13px system-ui, sans-serif; color: #dde3ea; background: #10141bf5; border: 1px solid #3a4452; border-radius: 8px; box-shadow: 0 8px 30px #000a; pointer-events: auto; overflow: hidden; }
.setup[hidden], .setup [hidden] { display: none !important; }
.setup header { display: flex; align-items: center; gap: 8px; padding: 8px 12px; cursor: move; touch-action: none; }
.setup header b { flex: 1; font-size: 15px; color: #ffd200; }
.setup nav { display: flex; gap: 4px; padding: 0 12px; border-bottom: 1px solid #262e3a; }
.setup nav button { border-radius: 6px 6px 0 0; border-bottom: none; background: none; }
.setup nav button.on { background: #232c39; color: #ffd200; border-color: #ffd200; }
.setup .page { overflow: auto; padding: 10px 12px 14px; }
.setup h4 { margin: 14px 0 4px; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #8fb3d9; } .setup h4:first-child { margin-top: 0; }
.setup p { margin: 4px 0 8px; color: #a9b3c0; line-height: 1.4; } .setup .said { color: #8fe08f; } .setup .bad { color: #ff9d7a; }
.setup button { font: inherit; color: #dde3ea; background: #1c232d; border: 1px solid #333d4b; border-radius: 5px; padding: 4px 10px; cursor: pointer; }
.setup button:hover:not(:disabled) { border-color: #8fb3d9; } .setup button.on { border-color: #ffd200; }
.setup input, .setup textarea { box-sizing: border-box; font: inherit; color: #dde3ea; background: #0b0e13; border: 1px solid #333d4b; border-radius: 4px; padding: 4px 6px; }
.setup input[type="range"] { padding: 0; accent-color: #ffd200; vertical-align: middle; } .setup label { display: block; margin: 6px 0; }
.setup .palette { display: flex; flex-wrap: wrap; gap: 5px; }
.setup .spell { width: 38px; height: 38px; border-radius: 5px; border: 1px solid #000; background: #232c39 center/cover; cursor: grab; position: relative; overflow: hidden; font-size: 9px; display: flex; align-items: flex-end; justify-content: center; text-shadow: 0 0 2px #000, 0 0 2px #000; }
.setup .spell.placed { opacity: .45; } .setup .spell:hover { outline: 2px solid #8fd0ff; }
.setup .line { display: flex; align-items: center; gap: 6px; padding: 3px 0; border-bottom: 1px solid #1c232d; } .setup .line > span:first-child { flex: 1; }
.setup .chip { display: inline-flex; gap: 5px; align-items: center; background: #232c39; border: 1px solid #3a4452; border-radius: 4px; padding: 2px 7px; } .setup .chip b { cursor: pointer; color: #ff9d7a; font-weight: 700; }
.setup .row2 { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 6px 0; }
.setup .macros { display: grid; grid-template-columns: 190px minmax(0, 1fr); gap: 12px; } .setup .macros .list { display: flex; flex-direction: column; gap: 4px; max-height: 420px; overflow: auto; }
.setup .macros .entry { display: flex; align-items: center; gap: 7px; padding: 3px; border: 1px solid transparent; border-radius: 5px; cursor: pointer; } .setup .macros .entry.on { border-color: #ffd200; }
.setup .macros .entry .spell { width: 28px; height: 28px; flex: none; } .setup .macros textarea { width: 100%; height: 170px; resize: vertical; font-family: ui-monospace, monospace; font-size: 12px; }
`;

type Said = { text: string; bad?: boolean } | null;

export class SetupWindow {
  readonly #host: SetupHost;
  readonly #l: SetupLabels;
  readonly #root = document.createElement("div");
  readonly #page = document.createElement("div");
  readonly #tabs: { button: HTMLButtonElement; draw(): void; left?: (() => void) | undefined }[] = [];
  #tab = 0;
  /** The command waiting for a key, on the keys' page. */
  #waiting: string | null = null;
  #said: Said = null;
  #macro: number | null = null;
  #scroll = 0;

  constructor(host: SetupHost) {
    this.#host = host;
    const l = (this.#l = SETUP_LABELS[host.locale]), root = this.#root;
    root.className = "setup";
    root.hidden = true;
    const style = document.createElement("style");
    style.textContent = CSS;
    const head = document.createElement("header"), title = document.createElement("b"), nav = document.createElement("nav");
    title.textContent = l.title;
    head.append(title, this.#button(l.close, () => this.close()));
    const page = (label: string, draw: () => void, left?: () => void) => {
      const index = this.#tabs.length, button = this.#button(label, () => this.#show(index));
      this.#tabs.push({ button, draw, left });
      nav.append(button);
    };
    page(l.bars, () => this.#drawBars());
    page(l.keys, () => this.#drawKeys());
    page(l.macros, () => this.#drawMacros());
    for (const each of host.pages ?? []) page(each.label, () => each.build(this.#page), each.left && (() => each.left!()));
    page(l.feel, () => this.#drawFeel());
    this.#page.className = "page";
    root.append(style, head, nav, this.#page);
    document.body.append(root);
    this.#drag(head);
    host.setup.onChange(() => { if (this.open) this.#draw(); });
    window.addEventListener("keydown", (event) => this.#keyDown(event), { capture: true });
    window.addEventListener("mousedown", (event) => this.#mouseDown(event), { capture: true });
    window.addEventListener("wheel", (event) => { if (this.#wants() !== null) { event.preventDefault(); event.stopImmediatePropagation(); this.#bind(wheelKeyOf(event)); } }, { capture: true, passive: false });
  }

  get open(): boolean { return !this.#root.hidden; }
  toggle(): void { if (this.open) this.close(); else { this.#root.hidden = false; this.#host.opened(true); this.#show(this.#tab); } }
  close(): void {
    if (!this.open) return;
    this.#tabs[this.#tab]?.left?.();
    this.#root.hidden = true;
    this.#waiting = null;
    this.#host.bars.editing = false;
    this.#host.opened(false);
  }

  #show(index: number): void {
    if (index !== this.#tab) this.#tabs[this.#tab]?.left?.();
    this.#tab = index;
    this.#waiting = null;
    this.#said = null;
    this.#scroll = 0;
    this.#tabs.forEach((tab, i) => tab.button.classList.toggle("on", i === index));
    this.#host.bars.editing = index === 0;
    this.#draw();
  }
  #draw(): void {
    this.#scroll = this.#page.scrollTop;
    this.#page.replaceChildren();
    this.#tabs[this.#tab]!.draw();
    this.#page.scrollTop = this.#scroll;
  }

  // Keys: over a button of the bars, or for the command that waits for one.
  #wants(): string | null {
    if (!this.open) return null;
    if (this.#waiting !== null) return this.#waiting;
    const { bars } = this.#host;
    return this.#tab === 0 && bars.hovered !== null ? slotCommand(bars.hovered) : null;
  }
  #keyDown(event: KeyboardEvent): void {
    if (!this.open) return;
    const wanted = this.#wants();
    if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); if (this.#host.bars.hand.full) this.#host.bars.hand.empty(); else if (this.#waiting !== null) { this.#waiting = null; this.#draw(); } else this.close(); return; }
    if (wanted === null) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    const key = keyOf(event);
    if (key !== undefined) this.#bind(key);
  }
  #mouseDown(event: MouseEvent): void {
    const key = mouseKeyOf(event);
    if (key === undefined || this.#wants() === null) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    this.#bind(key);
  }
  #bind(key: string): void {
    const command = this.#wants(), { setup } = this.#host;
    if (command === null) return;
    this.#waiting = null;
    const before = setup.keys.get(key);
    this.#said = { text: `${this.#l.bound.replace("%k", key).replace("%c", this.#nameOf(command))}${before && before !== command ? ` ${this.#l.wasBound.replace("%c", this.#nameOf(before))}` : ""}${this.#browserKey(key) ? ` ${this.#l.browserKey}` : ""}` };
    setup.setKeys(bind(setup.keys, key, command));
  }
  /** Keys the browser keeps for itself outside the full screen. */
  #browserKey(key: string): boolean { return /^CTRL-(SHIFT-)?(W|T|N)$/.test(key) || key === "F11"; }

  #nameOf(command: string): string {
    const slot = slotOf(command);
    if (slot !== undefined) return this.#l.button.replace("%b", String(Math.floor(slot / BAR_SIZE) + 1)).replace("%n", String((slot % BAR_SIZE) + 1));
    return BINDING_LABELS[this.#host.locale][command] ?? this.#host.strings.get(`BINDING_NAME_${command}`) ?? command;
  }

  // The pages.
  #drawBars(): void {
    const { setup, spell } = this.#host, l = this.#l;
    this.#text(l.barsHint);
    this.#notes();
    const placed = new Set(setup.slots.flatMap((s) => (s && "spell" in s ? [s.spell] : []))), macros = new Set(setup.slots.flatMap((s) => (s && "macro" in s ? [s.macro] : [])));
    this.#head(l.spells);
    const palette = this.#box("palette");
    for (const id of setup.bar.spells) {
      const tile = this.#tile(id, spell(id)?.name ?? "");
      tile.classList.toggle("placed", placed.has(id));
      this.#carried(tile, { content: { spell: id } });
      palette.append(tile);
    }
    this.#head(l.macros);
    if (setup.macros.length) {
      const own = this.#box("palette");
      for (const macro of setup.macros) own.append(this.#macroTile(macro, macros.has(macro.id)));
    } else this.#text(l.noMacros);
    const row = this.#box("row2");
    row.append(this.#sure(l.resetBars, () => { setup.resetSlots(); }), this.#button(l.emptyBars, () => setup.setSlots(setup.slots.map(() => null))));
  }

  #drawKeys(): void {
    const { setup, strings } = this.#host, l = this.#l;
    this.#text(l.keysHint);
    const row = this.#box("row2");
    row.append(this.#file(l.importKeys, (text) => {
      const { keys, taken, left } = importKeys(text);
      if (!taken) { this.#say({ text: l.importNone, bad: true }); return; }
      this.#said = { text: l.importedKeys.replace("%n", String(taken)).replace("%l", String(left.length)) };
      setup.setKeys(keys);
    }), this.#sure(l.resetKeys, () => setup.resetKeys()));
    this.#text(l.importKeysWhere);
    this.#notes();
    const line = (command: string) => {
      const row = this.#box("line"), name = document.createElement("span");
      name.textContent = this.#nameOf(command);
      row.append(name);
      for (const key of keysOf(setup.keys, command)) {
        const chip = document.createElement("span"), off = document.createElement("b");
        chip.className = "chip";
        chip.textContent = key;
        chip.title = shortKey(key);
        off.textContent = "×";
        off.title = l.unbind;
        off.addEventListener("click", () => setup.setKeys(bind(setup.keys, key, null)));
        chip.append(off);
        row.append(chip);
      }
      const add = this.#button(this.#waiting === command ? l.press : "+", () => { this.#waiting = this.#waiting === command ? null : command; this.#said = null; this.#draw(); });
      add.classList.toggle("on", this.#waiting === command);
      row.append(add);
    };
    for (const { header, commands } of COMMANDS) {
      this.#head(header === "TRAINING" ? l.training : strings.get(`BINDING_HEADER_${header}`) ?? header);
      commands.forEach(line);
    }
    for (let bar = 0; bar < BARS; bar++) {
      this.#head(l.bar.replace("%b", String(bar + 1)));
      for (let i = 0; i < BAR_SIZE; i++) line(slotCommand(bar * BAR_SIZE + i));
    }
  }

  #drawMacros(): void {
    const { setup, book } = this.#host, l = this.#l;
    this.#text(l.macrosHint);
    const row = this.#box("row2");
    row.append(this.#button(l.newMacro, () => { this.#macro = Math.max(0, ...setup.macros.map((m) => m.id)) + 1; setup.newMacro(l.newName, "#showtooltip\n"); }), this.#file(l.importMacros, (text) => {
      const { macros, added } = addMacros(setup.macros, text);
      this.#said = added ? { text: l.importedMacros.replace("%n", String(added)) } : { text: l.importNone, bad: true };
      if (added) setup.setMacros(macros); else this.#draw();
    }));
    this.#text(l.importMacrosWhere);
    this.#notes();
    if (!setup.macros.length) return;
    const chosen = setup.macros.find((m) => m.id === this.#macro) ?? setup.macros[0]!;
    this.#macro = chosen.id;
    const box = this.#box("macros"), list = document.createElement("div"), edit = document.createElement("div");
    list.className = "list";
    for (const macro of setup.macros) {
      const entry = document.createElement("div"), name = document.createElement("span");
      entry.className = `entry${macro.id === chosen.id ? " on" : ""}`;
      name.textContent = macro.name.trim() || "–";
      entry.append(this.#macroTile(macro, false, ""), name);
      entry.addEventListener("click", () => { this.#macro = macro.id; this.#draw(); });
      list.append(entry);
    }
    const name = document.createElement("input"), body = document.createElement("textarea"), about = document.createElement("div"), problems = document.createElement("div");
    name.value = chosen.name;
    name.maxLength = 16;
    body.value = chosen.body;
    body.spellcheck = false;
    const check = () => {
      about.textContent = l.letters.replace("%n", String(new TextEncoder().encode(body.value).length)).replace("%m", String(MACRO_BODY));
      problems.replaceChildren(...macroProblems(body.value, book).map((p) => { const e = document.createElement("div"); e.className = "bad"; e.textContent = l.problems[p.kind].replace("%l", String(p.line)).replace("%w", p.what); return e; }));
    };
    check();
    body.addEventListener("input", check);
    // Written when the field is left, so the page is not drawn anew under the typing.
    body.addEventListener("change", () => setup.editMacro(chosen.id, { body: body.value }));
    name.addEventListener("change", () => setup.editMacro(chosen.id, { name: name.value }));
    const actions = document.createElement("div");
    actions.className = "row2";
    actions.append(name, this.#sure(l.remove, () => setup.setMacros(setup.macros.filter((m) => m.id !== chosen.id))));
    edit.append(actions, body, about, problems);
    box.append(list, edit);
  }

  #drawFeel(): void {
    const { setup } = this.#host, l = this.#l;
    const speed = document.createElement("input"), shown = document.createElement("span"), label = document.createElement("label");
    speed.type = "range"; speed.min = "0.2"; speed.max = "3"; speed.step = "0.1"; speed.value = String(setup.feel.mouseSpeed);
    const write = () => { shown.textContent = ` ${Number(speed.value).toFixed(1)}`; };
    write();
    speed.addEventListener("input", write);
    speed.addEventListener("change", () => setup.setFeel({ mouseSpeed: Number(speed.value) }));
    label.append(`${l.mouseSpeed} `, speed, shown);
    const follow = document.createElement("input"), followLabel = document.createElement("label");
    follow.type = "checkbox"; follow.checked = setup.feel.follow;
    follow.addEventListener("change", () => setup.setFeel({ follow: follow.checked }));
    followLabel.append(follow, ` ${l.follow}`);
    this.#page.append(label, followLabel);
    this.#text(l.fullHint);
    this.#box("row2").append(this.#button(document.fullscreenElement ? l.leaveFull : l.full, () => { void this.#fullScreen(); }));
  }
  /** In the full screen the browser leaves its own keys (Ctrl+W, Escape) to the page: Keyboard Lock, where it has it. */
  async #fullScreen(): Promise<void> {
    if (document.fullscreenElement) await document.exitFullscreen();
    else {
      await document.documentElement.requestFullscreen();
      const { keyboard } = navigator as { keyboard?: { lock?(): Promise<void> } };
      await keyboard?.lock?.().catch(() => undefined);
    }
    this.#draw();
  }

  // The parts.
  #say(said: Said): void { this.#said = said; this.#draw(); }
  #notes(): void { if (this.#said) this.#text(this.#said.text, this.#said.bad ? "bad" : "said"); }
  #text(text: string, cls = ""): void { const p = document.createElement("p"); p.className = cls; p.textContent = text; this.#page.append(p); }
  #head(text: string): void { const h = document.createElement("h4"); h.textContent = text; this.#page.append(h); }
  #box(cls: string): HTMLElement { const box = document.createElement("div"); box.className = cls; this.#page.append(box); return box; }
  #button(text: string, run: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.addEventListener("click", () => { button.blur(); run(); });
    return button;
  }
  /** A button that asks once more. */
  #sure(text: string, run: () => void): HTMLButtonElement {
    const button = this.#button(text, () => {
      if (button.classList.contains("on")) { run(); return; }
      button.classList.add("on");
      button.textContent = this.#l.sure;
      setTimeout(() => { button.classList.remove("on"); button.textContent = text; }, 3000);
    });
    return button;
  }
  /** A button that reads a text file of the player's. */
  #file(text: string, read: (text: string) => void): HTMLElement {
    const input = document.createElement("input");
    input.type = "file";
    input.hidden = true;
    input.addEventListener("change", () => { const file = input.files?.[0]; if (file) void file.text().then(read); input.value = ""; });
    const button = this.#button(text, () => input.click()), box = document.createElement("span");
    box.append(button, input);
    return box;
  }
  #carried(tile: HTMLElement, held: Held): void { tile.addEventListener("pointerdown", (event) => { if (event.button === 0) this.#host.bars.hand.take(held, tile, event); }); }
  #tile(spell: number | null, title: string): HTMLElement {
    const tile = document.createElement("div"), icon = spell === null ? undefined : this.#host.spell(spell)?.icon;
    tile.className = "spell";
    tile.title = title;
    if (icon) void this.#host.iconUrl(icon).then((url) => { if (url) tile.style.backgroundImage = `url(${url})`; });
    return tile;
  }
  #macroTile(macro: Macro, placed: boolean, text = macro.name): HTMLElement {
    const tile = this.#tile(this.#host.face(macro.body), macro.name);
    tile.textContent = text;
    tile.classList.toggle("placed", placed);
    if (text) this.#carried(tile, { content: { macro: macro.id } });
    return tile;
  }
  #drag(head: HTMLElement): void {
    head.addEventListener("pointerdown", (event) => {
      if (event.target instanceof HTMLButtonElement) return;
      const box = this.#root.getBoundingClientRect(), dx = event.clientX - box.left, dy = event.clientY - box.top;
      const move = (e: PointerEvent) => {
        this.#root.style.left = `${Math.max(0, Math.min(window.innerWidth - 80, e.clientX - dx))}px`;
        this.#root.style.top = `${Math.max(0, Math.min(window.innerHeight - 40, e.clientY - dy))}px`;
      };
      const end = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", end); };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", end);
    });
  }
}
