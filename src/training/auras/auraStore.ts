// The player's WeakAuras: what he imported, which of them are on, where he moved them and how large they show. Kept in his browser alone.

import { below, isGroup, mergeAuras, type Aura } from "./model.ts";
import type { Store } from "../playerSetup.ts";

const KEY = "wotlk-training.auras";
interface Saved { auras: Aura[]; on: Record<string, boolean>; moved: Record<string, { x: number; y: number }>; scale: number; show: boolean }
const EMPTY = (): Saved => ({ auras: [], on: {}, moved: {}, scale: 1, show: true });

export class AuraStore {
  #saved: Saved;
  readonly #store: Store;
  readonly #listeners = new Set<() => void>();
  constructor(store: Store) { this.#store = store; this.#saved = this.#read(); }

  #read(): Saved {
    try {
      const kept = JSON.parse(this.#store.getItem(KEY) ?? "null") as Partial<Saved> | null;
      return kept && Array.isArray(kept.auras) ? { ...EMPTY(), ...kept } : EMPTY();
    } catch { return EMPTY(); }
  }
  /** Read again (another tab changed it). */
  reread(): void { this.#saved = this.#read(); for (const each of this.#listeners) each(); }
  onChange(run: () => void): void { this.#listeners.add(run); }
  /** False when the browser has no room for them: then nothing changes. */
  #change(next: Partial<Saved>): boolean {
    const saved = { ...this.#saved, ...next };
    try { this.#store.setItem(KEY, JSON.stringify(saved)); } catch { return false; }
    this.#saved = saved;
    for (const each of this.#listeners) each();
    return true;
  }

  get auras(): readonly Aura[] { return this.#saved.auras; }
  get moved(): Readonly<Record<string, { x: number; y: number }>> { return this.#saved.moved; }
  get scale(): number { return this.#saved.scale; }
  get show(): boolean { return this.#saved.show; }
  add(more: readonly Aura[]): boolean { return this.#change({ auras: mergeAuras(this.#saved.auras, more) }); }
  setScale(scale: number): void { this.#change({ scale }); }
  setShow(show: boolean): void { this.#change({ show }); }
  move(id: string, by: { x: number; y: number } | null): void {
    const moved = { ...this.#saved.moved }, was = moved[id] ?? { x: 0, y: 0 };
    if (by) moved[id] = { x: was.x + by.x, y: was.y + by.y }; else delete moved[id];
    this.#change({ moved });
  }
  /** Its own switch: what the player set, else the addon's "never load". A group is on while one below it is. */
  isOn(aura: Aura): boolean { return isGroup(aura) ? this.leaves(aura.id).some((a) => this.isOn(a)) : this.#saved.on[aura.id] ?? !aura.never; }
  /** The displays below an aura or group that can show here. */
  leaves(id: string): Aura[] { return below(this.#saved.auras, id).filter((a) => !isGroup(a) && !a.problems.length); }
  turn(id: string, on: boolean): void { this.#change({ on: { ...this.#saved.on, ...Object.fromEntries(this.leaves(id).map((a) => [a.id, on])) } }); }
  remove(id: string): void {
    const gone = new Set(below(this.#saved.auras, id).map((a) => a.id)), kept = <T>(from: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(from).filter(([key]) => !gone.has(key)));
    this.#change({ auras: this.#saved.auras.filter((a) => !gone.has(a.id)), on: kept(this.#saved.on), moved: kept(this.#saved.moved) });
  }
  /** The displays that run. */
  active(): Aura[] { return this.#saved.show ? this.#saved.auras.filter((a) => !isGroup(a) && !a.problems.length && this.isOn(a)) : []; }
}
