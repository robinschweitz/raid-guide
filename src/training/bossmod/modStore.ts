// What the player set of the boss timers and the threat meter: shown or not, how large, where, with which sounds, and which bars and warnings of a
// boss he wants. Kept in his browser alone.

import type { Store } from "../playerSetup.ts";

export const MOD_KEY = "wotlk-training.bossmod";
/** What stands on the screen by itself and can be moved. */
export const PIECES = ["bars", "big", "calls", "shouts", "range", "threat"] as const;
export type Piece = (typeof PIECES)[number];
interface Saved {
  timers: boolean; timerSounds: boolean; timerScale: number;
  threat: boolean; threatSounds: boolean; threatScale: number; threatRows: number;
  moved: Partial<Record<Piece, { x: number; y: number }>>;
  /** The switches of single bars and warnings the player moved, by "boss/kind/key". */
  on: Record<string, boolean>;
}
export type ModSettings = Omit<Saved, "moved" | "on">;
const FRESH = (): Saved => ({ timers: true, timerSounds: true, timerScale: 1, threat: true, threatSounds: true, threatScale: 1, threatRows: 8, moved: {}, on: {} });

export class ModStore {
  readonly #store: Store;
  #saved: Saved;
  readonly #listeners = new Set<() => void>();
  constructor(store: Store) { this.#store = store; this.#saved = this.#read(); }

  #read(): Saved {
    const fresh = FRESH();
    try {
      const kept = JSON.parse(this.#store.getItem(MOD_KEY) ?? "null") as Record<string, unknown> | null;
      if (!kept || typeof kept !== "object") return fresh;
      // Only what has the right form: an older or a broken store never stops the page.
      return Object.fromEntries(Object.entries(fresh).map(([key, value]) => [key, typeof kept[key] === typeof value && kept[key] !== null ? kept[key] : value])) as unknown as Saved;
    } catch { return fresh; }
  }
  /** Read again (another tab changed it). */
  reread(): void { this.#saved = this.#read(); this.#tell(); }
  onChange(run: () => void): void { this.#listeners.add(run); }
  #tell(): void { for (const each of this.#listeners) each(); }
  #change(next: Partial<Saved>): void {
    this.#saved = { ...this.#saved, ...next };
    try { this.#store.setItem(MOD_KEY, JSON.stringify(this.#saved)); } catch { /* a blocked store: it holds for this visit */ }
    this.#tell();
  }

  get settings(): Readonly<ModSettings> { return this.#saved; }
  set(next: Partial<ModSettings>): void { this.#change(next); }
  moved(piece: Piece): { x: number; y: number } { return this.#saved.moved[piece] ?? { x: 0, y: 0 }; }
  move(piece: Piece, by: { x: number; y: number }): void { const was = this.moved(piece); this.#change({ moved: { ...this.#saved.moved, [piece]: { x: was.x + by.x, y: was.y + by.y } } }); }
  back(pieces: readonly Piece[]): void { this.#change({ moved: Object.fromEntries(Object.entries(this.#saved.moved).filter(([key]) => !pieces.includes(key as Piece))) }); }
  /** One entry's switch; `usual`: how it stands without the player. */
  isOn(entry: string, usual: boolean): boolean { return this.#saved.on[entry] ?? usual; }
  turn(entry: string, on: boolean, usual: boolean): void { const next = { ...this.#saved.on }; if (on === usual) delete next[entry]; else next[entry] = on; this.#change({ on: next }); }
  /** A boss's entries as the addon has them. */
  usual(boss: string): void { this.#change({ on: Object.fromEntries(Object.entries(this.#saved.on).filter(([key]) => !key.startsWith(`${boss}/`))) }); }
}
