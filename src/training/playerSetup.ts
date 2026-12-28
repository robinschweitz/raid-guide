// What a player sets up for himself: his keys, what lies on his bars (by spec), his macros and how the mouse feels. Kept in his browser and
// followed between its tabs; nothing of it goes to the server.

import { clipBody, parseMacros } from "../world/Macros.ts";
import type { ActionBar } from "./actionBar.ts";
import { BARS, BAR_SIZE, DEFAULT_KEYS, readKeys, writeKeys } from "./keys.ts";

export interface Macro { id: number; name: string; body: string }
/** What lies on a button. */
export type Slot = { spell: number } | { macro: number } | null;
export interface FeelOptions {
  /** The client's mouseSpeed (0.5 to 1.5 in its options; wider here). */
  mouseSpeed: number;
  /** The camera comes back behind the character as he moves (cameraSmoothStyle). */
  follow: boolean;
}
export const SLOT_COUNT = BARS * BAR_SIZE;
/** The longest macro (0x564db0: 255 bytes). */
export const MACRO_BODY = 255;
const FEEL: FeelOptions = { mouseSpeed: 1, follow: true };

/** The bars a spec starts with: its spells in the order actionBar.ts gives them, bar after bar. */
export const defaultSlots = (bar: ActionBar): Slot[] => Array.from({ length: SLOT_COUNT }, (_, i) => (bar.spells[i] === undefined ? null : { spell: bar.spells[i]! }));

/** Kept slots as they can still be: a spell the spec no longer has, or a macro that is gone, leaves its place empty. */
export function readSlots(text: string | null, bar: ActionBar, macros: readonly Macro[]): Slot[] | null {
  if (!text) return null;
  let list: unknown;
  try { list = JSON.parse(text); } catch { return null; }
  if (!Array.isArray(list)) return null;
  return Array.from({ length: SLOT_COUNT }, (_, i) => {
    const slot = list[i] as { spell?: unknown; macro?: unknown } | null | undefined;
    if (slot && typeof slot.spell === "number" && bar.spells.includes(slot.spell)) return { spell: slot.spell };
    if (slot && typeof slot.macro === "number" && macros.some((m) => m.id === slot.macro)) return { macro: slot.macro };
    return null;
  });
}

export function readMacros(text: string | null): Macro[] {
  if (!text) return [];
  try {
    const list = JSON.parse(text) as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter((m): m is Macro => typeof m?.id === "number" && typeof m.name === "string" && typeof m.body === "string").map(({ id, name, body }) => ({ id, name, body }));
  } catch { return []; }
}

/** A client's macros-cache.txt added to `macros`: one of the same name and text is not taken twice. */
export function addMacros(macros: readonly Macro[], text: string): { macros: Macro[]; added: number } {
  const next = [...macros];
  let id = Math.max(0, ...next.map((m) => m.id)), added = 0;
  for (const read of parseMacros(text, 0)) {
    const body = read.body.trimEnd();
    if (next.some((m) => m.name === read.name && m.body.trimEnd() === body)) continue;
    next.push({ id: ++id, name: read.name, body });
    added++;
  }
  return { macros: next, added };
}

export interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void }
const KEYS_KEY = "wotlk-training.keys", MACROS_KEY = "wotlk-training.macros", FEEL_KEY = "wotlk-training.feel", SLOTS_KEY = "wotlk-training.bars.";

export class PlayerSetup {
  readonly bar: ActionBar;
  keys: ReadonlyMap<string, string>;
  slots: readonly Slot[];
  macros: readonly Macro[];
  feel: FeelOptions;
  readonly #store: Store;
  readonly #spec: string;
  readonly #listeners = new Set<() => void>();

  constructor(spec: string, bar: ActionBar, store: Store) {
    this.bar = bar;
    this.#spec = spec;
    this.#store = store;
    this.keys = this.macros = undefined as never;
    this.slots = [];
    this.feel = FEEL;
    this.#read();
  }

  #get(key: string): string | null { try { return this.#store.getItem(key); } catch { return null; } }
  #set(key: string, value: string): void { try { this.#store.setItem(key, value); } catch { /* a blocked store forgets it */ } }

  #read(): void {
    this.keys = readKeys(this.#get(KEYS_KEY)) ?? DEFAULT_KEYS;
    this.macros = readMacros(this.#get(MACROS_KEY));
    this.slots = readSlots(this.#get(SLOTS_KEY + this.#spec), this.bar, this.macros) ?? defaultSlots(this.bar);
    let feel: Partial<FeelOptions> = {};
    try { feel = JSON.parse(this.#get(FEEL_KEY) ?? "{}") as Partial<FeelOptions>; } catch { /* the defaults */ }
    this.feel = { mouseSpeed: typeof feel.mouseSpeed === "number" ? Math.max(0.2, Math.min(3, feel.mouseSpeed)) : FEEL.mouseSpeed, follow: typeof feel.follow === "boolean" ? feel.follow : FEEL.follow };
  }

  /** Another tab wrote something. */
  reread(): void { this.#read(); this.#changed(); }
  onChange(listener: () => void): () => void { this.#listeners.add(listener); return () => { this.#listeners.delete(listener); }; }
  #changed(): void { for (const listener of this.#listeners) listener(); }

  setKeys(keys: ReadonlyMap<string, string>): void { this.keys = keys; this.#set(KEYS_KEY, writeKeys(keys)); this.#changed(); }
  setSlots(slots: readonly Slot[]): void { this.slots = slots; this.#set(SLOTS_KEY + this.#spec, JSON.stringify(slots)); this.#changed(); }
  setFeel(feel: Partial<FeelOptions>): void { this.feel = { ...this.feel, ...feel }; this.#set(FEEL_KEY, JSON.stringify(this.feel)); this.#changed(); }

  setMacros(macros: readonly Macro[]): void {
    this.macros = macros;
    this.#set(MACROS_KEY, JSON.stringify(macros));
    if (this.slots.some((s) => s && "macro" in s && !macros.some((m) => m.id === s.macro))) this.setSlots(this.slots.map((s) => (s && "macro" in s && !macros.some((m) => m.id === s.macro) ? null : s)));
    else this.#changed();
  }
  newMacro(name: string, body: string): Macro {
    const macro = { id: Math.max(0, ...this.macros.map((m) => m.id)) + 1, name, body: clipBody(body) };
    this.setMacros([...this.macros, macro]);
    return macro;
  }
  editMacro(id: number, change: { name?: string; body?: string }): void {
    this.setMacros(this.macros.map((m) => (m.id === id ? { ...m, ...change, ...(change.body === undefined ? {} : { body: clipBody(change.body) }) } : m)));
  }
  macro(id: number): Macro | undefined { return this.macros.find((m) => m.id === id); }

  /** Lays `content` on a slot; `from` the slot it was taken off, which gets what lay there before. */
  place(slot: number, content: Slot, from?: number): void {
    const next = [...this.slots], before = next[slot] ?? null;
    if (from !== undefined && from !== slot) next[from] = before;
    next[slot] = content;
    this.setSlots(next);
  }

  resetSlots(): void { this.setSlots(defaultSlots(this.bar)); }
  resetKeys(): void { this.setKeys(DEFAULT_KEYS); }
}

