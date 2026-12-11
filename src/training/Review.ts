// The combo trainer's review panel (stage T2, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The review"): over the paused
// world after an attempt it draws reviewWords.ts's model, spell icons from Spell.dbc before their names; its buttons "Again, same seed",
// "New seed" (ours) and the client's Close (GlobalStrings CLOSE). The "End attempt" button sits above the assist switch (visual, never
// chat-only). Our labels: reviewWords.ts REVIEW_WORDS (enGB and deDE).

import type { ClientLocale } from "../locale/ClientLocale.ts";
import type { SpellInfo } from "./Hud.ts";
import { errorText } from "./actionBar.ts";
import { REVIEW_WORDS, type Cell, type ReviewModel } from "./reviewWords.ts";

export interface ReviewPanelOptions {
  locale: ClientLocale;
  strings: ReadonlyMap<string, string>;
  spells: ReadonlyMap<number, SpellInfo>;
  iconUrl(icon: string): Promise<string | undefined>;
  onEnd(): void;
  onAgain(): void;
  onNewSeed(): void;
}

const CSS = `
#hud .attempt-end { position: absolute; right: 14px; bottom: 78px; font: 12px system-ui, sans-serif; padding: 4px 10px; background: rgba(40,12,12,.8); color: #f2d0d0; border: 1px solid #a33; border-radius: 5px; cursor: pointer; pointer-events: auto; }
#hud .attempt-end:disabled { opacity: .4; cursor: default; }
#hud .review { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(780px, 92vw); max-height: 86vh; overflow: auto; background: rgba(10,12,16,.95); border: 1px solid #3a3f4a; border-radius: 8px; padding: 14px 18px; pointer-events: auto; font-size: 13px; }
#hud .review h2 { margin: 0 0 8px; font-size: 17px; }
#hud .review h3 { margin: 12px 0 4px; font-size: 14px; color: #3cf06e; }
#hud .review table { border-collapse: collapse; width: 100%; margin-top: 4px; }
#hud .review td, #hud .review th { padding: 2px 6px; text-align: left; vertical-align: middle; font-weight: normal; }
#hud .review th { color: #aaa; }
#hud .review .icon { display: inline-block; width: 18px; height: 18px; margin-right: 5px; vertical-align: middle; border-radius: 3px; background: #222 center/cover; }
#hud .review .buttons { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; }
#hud .review button { font: 13px system-ui, sans-serif; padding: 5px 12px; background: #1b1e24; color: #ddd; border: 1px solid #3a3f4a; border-radius: 5px; cursor: pointer; }
`;

export class ReviewPanel {
  readonly #options: ReviewPanelOptions;
  readonly #end: HTMLButtonElement;
  readonly #panel: HTMLElement;

  constructor(root: HTMLElement, options: ReviewPanelOptions) {
    this.#options = options;
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    this.#end = this.#button(REVIEW_WORDS[options.locale].endAttempt, () => options.onEnd());
    this.#end.className = "attempt-end";
    this.#end.disabled = true;
    root.append(this.#end);
    this.#panel = document.createElement("div");
    this.#panel.className = "review";
    this.#panel.hidden = true;
    root.append(this.#panel);
  }

  /** The end button usable: after the countdown, before the attempt has ended. */
  endable(on: boolean): void { if (this.#end.disabled === on) this.#end.disabled = !on; }

  show(model: ReviewModel): void {
    const w = REVIEW_WORDS[this.#options.locale];
    const p = this.#panel;
    p.replaceChildren();
    const title = document.createElement("h2");
    title.textContent = model.title;
    p.append(title);
    for (const block of model.blocks) {
      const h = document.createElement("h3");
      h.textContent = block.title;
      p.append(h);
      for (const line of block.lines) { const d = document.createElement("div"); d.textContent = line; p.append(d); }
      if (block.rows.length) {
        const table = document.createElement("table");
        if (block.head) table.append(this.#row(block.head, "th"));
        for (const row of block.rows) table.append(this.#row(row, "td"));
        p.append(table);
      }
    }
    const buttons = document.createElement("div");
    buttons.className = "buttons";
    buttons.append(
      this.#button(w.again, () => this.#options.onAgain()),
      this.#button(w.newSeed, () => this.#options.onNewSeed()),
      this.#button(errorText(this.#options.strings, "CLOSE"), () => { p.hidden = true; }),
    );
    p.append(buttons);
    p.hidden = false;
  }

  #row(cells: readonly Cell[], tag: "td" | "th"): HTMLTableRowElement {
    const tr = document.createElement("tr");
    for (const cell of cells) {
      const td = document.createElement(tag);
      if (cell.spell !== undefined) {
        const icon = document.createElement("span");
        icon.className = "icon";
        const name = this.#options.spells.get(cell.spell)?.icon;
        if (name) void this.#options.iconUrl(name).then((url) => { if (url) icon.style.backgroundImage = `url(${url})`; });
        td.append(icon);
      }
      td.append(cell.text);
      tr.append(td);
    }
    return tr;
  }

  #button(text: string, click: () => void): HTMLButtonElement {
    const b = document.createElement("button");
    b.textContent = text;
    // The game's canvas does not see the click (the assist switch does the same, Hud.ts).
    b.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); });
    b.addEventListener("click", click);
    return b;
  }
}
