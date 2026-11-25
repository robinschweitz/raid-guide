// The engine's only source of randomness: mulberry32, its state a plain object kept in the world, so a
// snapshot carries it and the same seed replays the same run (docs/TRAINING-DESIGN.md §8, decision 8:
// a seeded random source from day one). Nothing in src/engine may call Math.random.

/**
 * The run's random state. `script`, for the reference replays only (tests/parity-dk-view.ts, tests/scripted-rng.ts): draws
 * handed out in order in place of the generator's, so that a test runs the engine's own damage and outcome code on the rolls
 * a logged result implies. A spent script, or a draw outside [0, 1), is an error, never a fallback. No engine code sets it.
 */
export interface Rng { s: number; script?: number[] }

export function createRng(seed: number): Rng {
  return { s: seed >>> 0 };
}

/** A float in [0, 1). */
export function next(rng: Rng): number {
  if (rng.script) {
    const draw = rng.script.shift();
    if (draw === undefined) throw new Error("the scripted random stream is spent: the engine drew more rolls than the test gave");
    if (!(draw >= 0 && draw < 1)) throw new Error(`the scripted draw ${draw} is outside [0, 1)`);
    return draw;
  }
  rng.s = (rng.s + 0x6d2b79f5) >>> 0;
  let t = rng.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** An integer in [min, max], as AzerothCore's urand and EventMap's ranges (both ends included). */
export function range(rng: Rng, min: number, max: number): number {
  return min + Math.floor(next(rng) * (max - min + 1));
}

export function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.floor(next(rng) * items.length)]!;
}

/** Fisher–Yates on a copy. */
export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next(rng) * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * A unit's own random stream, for its own combat rolls (its crits, misses, procs): started from the run's
 * seed and the unit's id, so that a change to one player's rotation or sheet does not shift any other
 * unit's rolls or the boss's (Fable's second opinion, 22 Nov 2026: comparing two rotations then needs
 * fewer seeds). The boss and his creatures keep the world's stream.
 */
export function unitRng(world: { seed: number }, unit: { id: number; rng?: Rng }): Rng {
  if (!unit.rng) {
    // Mix the seed and the id (one splitmix-like step) so neighbouring ids start far apart.
    let h = (world.seed ^ Math.imul(unit.id + 1, 0x9e3779b1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    unit.rng = createRng((h ^ (h >>> 16)) >>> 0);
  }
  return unit.rng;
}
