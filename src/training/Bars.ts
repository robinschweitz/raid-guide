// The player's bars as they are drawn: up to six rows of twelve buttons with what he laid on them (playerSetup.ts), their keys, and each button's
// look now (actionBar.ts buttonStates). A macro's button shows the spell it would cast at this moment. While they are set up (BarSettings.ts) every
// place shows, and a spell is dragged from one to another.

import type { Unit } from "../engine/types.ts";
import type { ButtonState } from "./actionBar.ts";
import { BARS, BAR_SIZE, keysOf, shortKey, slotCommand } from "./keys.ts";
import { macroFace, type MacroBook, type MacroMoment } from "./macros.ts";
import type { PlayerSetup, Slot } from "./playerSetup.ts";

export interface BarsHost {
  setup: PlayerSetup;
  book: MacroBook;
  moment(): MacroMoment;
  name(spell: number): string;
  /** Puts a spell's icon on an element. */
  icon(el: HTMLElement, spell: number): void;
  /** The tooltip of a spell beside its button, or none. */
  tip(anchor: HTMLElement, spell: number | null): void;
}

/** What the hand holds: a spell or a macro, and the slot it was taken from. */
export interface Held { content: NonNullable<Slot>; from?: number }

/**
 * The hand while the bars are set up, as the client's cursor carries a spell: pressed and drawn it goes where the button is let go; only clicked it
 * stays in the hand until the next click. On a slot it is laid there (what lay there goes to the slot it came from); beside the bars, what came off
 * them is gone.
 */
export class Hand {
  #held: Held | null = null;
  #start = { x: 0, y: 0 };
  readonly #ghost = document.createElement("div");
  readonly #place: (slot: number, content: Slot, from?: number) => void;

  constructor(place: (slot: number, content: Slot, from?: number) => void) {
    this.#place = place;
    Object.assign(this.#ghost.style, { position: "fixed", width: "36px", height: "36px", zIndex: "80", pointerEvents: "none", borderRadius: "5px", border: "1px solid #ffd200", background: "#232c39 center/cover" });
    window.addEventListener("pointermove", (event) => { if (this.#held) this.#follow(event); });
    window.addEventListener("pointerup", (event) => {
      if (!this.#held || event.button !== 0 || Math.hypot(event.clientX - this.#start.x, event.clientY - this.#start.y) < 5) return;
      this.#drop(event);
    });
    // The click that lays down what is in the hand does nothing else.
    window.addEventListener("pointerdown", (event) => {
      if (!this.#held) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.button === 0) this.#drop(event); else this.empty();
    }, { capture: true });
  }

  get full(): boolean { return this.#held !== null; }
  take(held: Held, picture: HTMLElement, event: PointerEvent): void {
    event.preventDefault();
    this.#held = held;
    this.#start = { x: event.clientX, y: event.clientY };
    this.#ghost.style.backgroundImage = picture.style.backgroundImage;
    document.body.append(this.#ghost);
    this.#follow(event);
  }
  empty(): void { this.#held = null; this.#ghost.remove(); }

  #follow(event: PointerEvent): void { this.#ghost.style.left = `${event.clientX - 18}px`; this.#ghost.style.top = `${event.clientY - 18}px`; }
  #drop(event: PointerEvent): void {
    const held = this.#held!, at = document.elementFromPoint(event.clientX, event.clientY), under = at?.closest<HTMLElement>("[data-slot]");
    this.empty();
    if (under) this.#place(Number(under.dataset.slot), held.content, held.from);
    else if (held.from !== undefined && !at?.closest(".bars")) this.#place(held.from, null);
  }
}

export class Bars {
  readonly #host: BarsHost;
  readonly #rows: HTMLElement;
  readonly #buttons: HTMLElement[] = [];
  readonly #flash = new Map<number, number>();
  /** The spell each button stands for now (a macro's by its conditions). */
  readonly #faces: (number | null)[] = [];
  readonly hand: Hand;
  #editing = false;
  /** A button pressed with the mouse, by its slot and the client's number of the button. */
  onPress: ((slot: number, button: number) => void) | undefined;
  /** While set up: the slot under the pointer. */
  hovered: number | null = null;

  constructor(root: HTMLElement, host: BarsHost) {
    this.#host = host;
    this.#rows = root;
    this.hand = new Hand((slot, content, from) => host.setup.place(slot, content, from));
    host.setup.onChange(() => this.draw());
    this.draw();
  }

  get editing(): boolean { return this.#editing; }
  set editing(on: boolean) { if (on === this.#editing) return; this.#editing = on; this.hovered = null; this.hand.empty(); this.draw(); }

  /** The buttons anew: the main bar at the bottom, each further one above it; an empty bar shows only while they are set up. */
  draw(): void {
    const { setup } = this.#host;
    this.#rows.replaceChildren();
    this.#buttons.length = this.#faces.length = 0;
    this.#rows.classList.toggle("editing", this.#editing);
    for (let bar = 0; bar < BARS; bar++) {
      const slots = setup.slots.slice(bar * BAR_SIZE, (bar + 1) * BAR_SIZE), shown = this.#editing || bar === 0 || slots.some(Boolean);
      const row = document.createElement("div");
      row.className = "row";
      // The places after a bar's last spell are not drawn in play.
      const last = this.#editing || bar === 0 ? BAR_SIZE : slots.findLastIndex(Boolean) + 1;
      for (let i = 0; i < BAR_SIZE; i++) {
        const slot = bar * BAR_SIZE + i, button = this.#button(slot);
        this.#buttons.push(button);
        this.#faces.push(null);
        if (shown && i < last) row.append(button);
      }
      if (shown) this.#rows.prepend(row);
    }
  }

  #button(slot: number): HTMLElement {
    const { setup } = this.#host, content = setup.slots[slot] ?? null, button = document.createElement("div");
    const bound = keysOf(setup.keys, slotCommand(slot))[0];
    button.className = `action${content ? "" : " empty"}`;
    button.dataset.slot = String(slot);
    for (const cls of ["cd", "key", "count", "left", "macro"]) { const part = document.createElement("div"); part.className = cls; button.append(part); }
    button.querySelector(".key")!.textContent = bound ? shortKey(bound) : "";
    if (content && "macro" in content) button.querySelector(".macro")!.textContent = setup.macro(content.macro)?.name ?? "";
    if (content && "spell" in content) this.#host.icon(button, content.spell);
    button.addEventListener("contextmenu", (event) => event.preventDefault());
    button.addEventListener("mouseenter", () => { this.hovered = slot; if (!this.#editing) this.#host.tip(button, this.#faces[slot] ?? null); });
    button.addEventListener("mouseleave", () => { if (this.hovered === slot) this.hovered = null; this.#host.tip(button, null); });
    button.addEventListener("mousedown", (event) => {
      event.stopPropagation();
      if (this.#editing) {
        if (event.button === 2) { event.preventDefault(); setup.place(slot, null); }
        return;
      }
      event.preventDefault();
      if (content) this.onPress?.(slot, { 0: 1, 1: 3, 2: 2, 3: 4, 4: 5 }[event.button] ?? 1);
    });
    button.addEventListener("pointerdown", (event) => { if (this.#editing && content && event.button === 0) this.hand.take({ content, from: slot }, button, event); });
    return button;
  }

  /** The slot's button lights for a moment. */
  pressed(slot: number, now: number): void { this.#flash.set(slot, now + 150); }

  /** The buttons' looks at this moment; `states` by actionBar.ts, in the order of the bar's spells. */
  update(me: Unit | undefined, states: readonly ButtonState[] | null, targeting: number | null, now: number): void {
    const { setup, book } = this.#host, { spells } = setup.bar, moment = me && setup.slots.some((s) => s && "macro" in s) ? this.#host.moment() : null;
    setup.slots.forEach((content, slot) => {
      const button = this.#buttons[slot]!;
      if (!content || !button.isConnected) return;
      let spell: number | null;
      if ("spell" in content) spell = content.spell;
      else {
        const body = setup.macro(content.macro)?.body;
        spell = (moment && body !== undefined ? macroFace(body, moment, book)?.spell : undefined) ?? null;
        if (spell !== this.#faces[slot] || button.dataset.face === undefined) {
          button.dataset.face = String(spell);
          if (spell === null) button.style.backgroundImage = ""; else this.#host.icon(button, spell);
        }
      }
      this.#faces[slot] = spell;
      const state = (spell === null ? undefined : states?.[spells.indexOf(spell)]) ?? { left: 0, total: 0, unusable: spell !== null, far: false, lit: false };
      (button.querySelector(".cd") as HTMLElement).style.setProperty("--cd", `${state.left > 0 ? (state.left / state.total) * 360 : 0}deg`);
      button.querySelector(".left")!.textContent = state.left > 1500 ? `${Math.ceil(state.left / 1000)}` : "";
      button.querySelector(".count")!.textContent = state.count === undefined ? "" : String(state.count);
      button.classList.toggle("unusable", state.unusable && !this.#editing);
      button.classList.toggle("far", state.far && !this.#editing);
      // The spell waiting for a unit (targeting mode) is lit [Owner, 30 Nov 2026].
      button.classList.toggle("lit", state.lit || (targeting !== null && targeting === spell));
      button.classList.toggle("flash", (this.#flash.get(slot) ?? 0) > now);
    });
  }

  /** The combo trainer's glow: the advised spell's buttons, and the one free of the global cooldown. */
  advise(spell: number | undefined, free: number | undefined): void {
    this.#buttons.forEach((button, slot) => {
      const face = this.#faces[slot] ?? null;
      button.classList.toggle("advised", face !== null && face === spell);
      button.classList.toggle("advised-now", face !== null && face === free);
    });
  }
}
