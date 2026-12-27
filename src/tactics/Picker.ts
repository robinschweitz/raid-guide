// The editor's chooser: a window of tiles over the map, one question at a time, instead of select boxes. Used to make an order (NewOrder.ts)
// and to change a part of one (OrderPanel.ts).

import { Icons, type Sprite } from "./Icons.ts";
import type { Labels } from "./labels.ts";

export interface Tile {
  text: string;
  hint?: string;
  icon?: Sprite | undefined;
  /** A tile of a multiple choice is on or off; a plain one ends the question. */
  on?: boolean;
  pick(): void;
}
export interface Question {
  title: string;
  /** What is chosen so far, as a sentence. */
  sofar?: string;
  sections: { title?: string; tiles: Tile[] }[];
  /** Shows a search box (many tiles). */
  filter?: boolean;
  empty?: string;
  back?: (() => void) | undefined;
  /** A multiple choice's button; null: it cannot go on yet. */
  next?: (() => void) | null;
}

export class Picker {
  readonly #root: HTMLElement;
  readonly #l: Labels;

  constructor(parent: HTMLElement, l: Labels) {
    this.#l = l;
    this.#root = document.createElement("div");
    this.#root.className = "picker"; this.#root.hidden = true;
    this.#root.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.stopPropagation(); this.close(); } });
    // A click beside the window closes it.
    this.#root.addEventListener("pointerdown", (event) => { if (event.target === this.#root) this.close(); });
    parent.append(this.#root);
  }

  close(): void { this.#root.hidden = true; this.#root.innerHTML = ""; }

  ask(q: Question): void {
    const w = this.#l.board, root = this.#root;
    // A multiple choice draws itself again after each click: it stays where it was scrolled to.
    const kept = root.hidden ? 0 : root.querySelector(".picker-body")?.scrollTop ?? 0, same = root.querySelector("h2")?.textContent === q.title;
    root.innerHTML = `<div class="picker-window" role="dialog" aria-modal="true"><div class="picker-head"><h2></h2><button class="close"></button></div><div class="sofar"></div>
      <input class="filter" type="search" hidden><div class="picker-body"></div><div class="picker-foot"><button class="back"></button><span class="spacer"></span><button class="next primary"></button></div></div>`;
    root.hidden = false;
    const part = <T extends HTMLElement>(name: string) => root.querySelector<T>(name)!;
    part(".picker-window").setAttribute("aria-label", q.title);
    part("h2").textContent = q.title;
    const close = part<HTMLButtonElement>(".close"); close.textContent = w.cancel; close.addEventListener("click", () => this.close());
    part(".sofar").textContent = q.sofar ?? ""; part(".sofar").hidden = !q.sofar;
    const back = part<HTMLButtonElement>(".back"); back.textContent = w.back; back.hidden = !q.back; back.addEventListener("click", () => q.back?.());
    const next = part<HTMLButtonElement>(".next"); next.textContent = w.next; next.hidden = q.next === undefined; next.disabled = q.next === null;
    next.addEventListener("click", () => q.next?.());
    const body = part(".picker-body"), filter = part<HTMLInputElement>(".filter");
    const draw = () => {
      body.innerHTML = "";
      const wanted = filter.value.trim().toLowerCase();
      for (const section of q.sections) {
        const tiles = section.tiles.filter((t) => !wanted || t.text.toLowerCase().includes(wanted));
        if (!tiles.length) continue;
        if (section.title) { const h = document.createElement("h3"); h.textContent = section.title; body.append(h); }
        const grid = document.createElement("div"); grid.className = "tiles";
        for (const tile of tiles) grid.append(tileButton(tile));
        body.append(grid);
      }
      if (!body.childElementCount) { const none = document.createElement("div"); none.className = "hint"; none.textContent = q.empty ?? w.nothing; body.append(none); }
    };
    draw();
    filter.hidden = !q.filter; filter.placeholder = w.filter; filter.addEventListener("input", draw);
    if (same) body.scrollTop = kept;
    (q.filter ? filter : body.querySelector<HTMLElement>("button") ?? close).focus({ preventScroll: true });
  }
}

/** A tile as a button: its icon, its words, a second line. */
export function tileButton(tile: Tile): HTMLButtonElement {
  const button = document.createElement("button"); button.className = "tile"; button.type = "button";
  if (tile.on !== undefined) button.setAttribute("aria-pressed", String(tile.on));
  if (tile.icon) button.append(Icons.element(tile.icon, 24));
  const words = document.createElement("span"); words.className = "tile-words"; words.textContent = tile.text;
  if (tile.hint) { const small = document.createElement("small"); small.textContent = tile.hint; words.append(small); if (tile.hint.length > 80) button.title = tile.hint; }
  button.append(words);
  button.addEventListener("click", () => tile.pick());
  return button;
}
