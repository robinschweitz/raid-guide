// How loud the viewer wants what: in all, each kind of sound, whose it is, and each single sound. Everything multiplies; 100 % is the
// client's own loudness (Sounds.ts). Our own setting: the client has only its channels' (Sound_MasterVolume, SFX, music, ambience).

/** The kinds of sounds; those from `casting` on are also set by whose they are. */
export const KINDS = ["music", "ambience", "speech", "scenes", "alarms", "casting", "spells", "lasting", "swings", "hits", "cries", "steps", "deaths"] as const;
export type Kind = (typeof KINDS)[number];
/** The viewer's own character, the rest of the raid with its pets, and the boss with all that is not the raid's. */
export const SIDES = ["own", "raid", "foe"] as const;
export type Side = (typeof SIDES)[number];
const UNSIDED: ReadonlySet<Kind> = new Set(["music", "ambience", "speech", "scenes", "alarms"]);

/** The loudest a slider goes (%). */
export const LOUDEST = 200;

/** A single sound set by the viewer (SoundEntries id): its level, and what it was heard as, to name it later. */
export interface SoundLevel { level: number; kind: Kind; spells: number[] }

const levelOf = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(LOUDEST, Math.round(value))) : undefined);

export class Volumes {
  #master = 100;
  readonly #kinds = new Map<Kind, number>();
  readonly #sides = new Map<Side, number>();
  readonly #sounds = new Map<number, SoundLevel>();
  readonly #changed = new Set<() => void>();

  get master(): number { return this.#master; }
  kind(kind: Kind): number { return this.#kinds.get(kind) ?? 100; }
  side(side: Side): number { return this.#sides.get(side) ?? 100; }
  sound(id: number): number { return this.#sounds.get(id)?.level ?? 100; }
  /** The single sounds that are not at 100 %. */
  get sounds(): ReadonlyMap<number, SoundLevel> { return this.#sounds; }

  setMaster(level: number): void { this.#master = levelOf(level) ?? this.#master; this.#tell(); }
  setKind(kind: Kind, level: number): void { this.#kinds.set(kind, levelOf(level) ?? this.kind(kind)); this.#tell(); }
  setSide(side: Side, level: number): void { this.#sides.set(side, levelOf(level) ?? this.side(side)); this.#tell(); }
  setSound(id: number, level: number, kind: Kind, spells: readonly number[]): void {
    const to = levelOf(level) ?? this.sound(id);
    if (to === 100) this.#sounds.delete(id); else this.#sounds.set(id, { level: to, kind, spells: [...spells] });
    this.#tell();
  }
  reset(): void { this.read(null); }

  /** What a sound's loudness is multiplied with. */
  factor(kind: Kind, side: Side | undefined, id: number): number {
    return (this.#master / 100) * (this.kind(kind) / 100) * (side && !UNSIDED.has(kind) ? this.side(side) / 100 : 1) * (this.sound(id) / 100);
  }

  onChange(run: () => void): () => void { this.#changed.add(run); return () => { this.#changed.delete(run); }; }
  #tell(): void { for (const run of this.#changed) run(); }

  /** As text for the browser's store, and back; what cannot be read stays at 100 %. */
  write(): string {
    return JSON.stringify({ master: this.#master, kinds: Object.fromEntries(this.#kinds), sides: Object.fromEntries(this.#sides), sounds: Object.fromEntries(this.#sounds) });
  }
  read(text: string | null): void {
    let kept: { master?: unknown; kinds?: Record<string, unknown>; sides?: Record<string, unknown>; sounds?: Record<string, Partial<SoundLevel> | null> } = {};
    try { kept = (JSON.parse(text ?? "{}") as typeof kept | null) ?? {}; } catch { /* not ours: all at 100 % */ }
    this.#master = levelOf(kept.master) ?? 100;
    this.#kinds.clear(); this.#sides.clear(); this.#sounds.clear();
    for (const kind of KINDS) { const level = levelOf(kept.kinds?.[kind]); if (level !== undefined) this.#kinds.set(kind, level); }
    for (const side of SIDES) { const level = levelOf(kept.sides?.[side]); if (level !== undefined) this.#sides.set(side, level); }
    for (const [id, one] of Object.entries(kept.sounds ?? {})) {
      const level = levelOf(one?.level);
      if (Number(id) > 0 && level !== undefined && level !== 100 && one?.kind && KINDS.includes(one.kind)) {
        this.#sounds.set(Number(id), { level, kind: one.kind, spells: Array.isArray(one.spells) ? one.spells.filter((s) => typeof s === "number") : [] });
      }
    }
    this.#tell();
  }
}
