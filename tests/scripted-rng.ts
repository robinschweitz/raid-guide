// Scripted random streams for the reference replays (S2b): the engine draws the rolls a logged result implies
// (src/engine/rng.ts Rng.script).
import type { Rng } from "../src/engine/rng.ts";

export const scripted = (draws: number[]): Rng => ({ s: 0, script: [...draws] });
/** The draw for which range(rng, min, max) is v: the middle of v's slot. */
export const drawFor = (min: number, max: number, v: number): number => (v - min + 0.5) / (max - min + 1);
/** A draw for rollChance(rng, chance): yes below any chance above 0, no at its top (rolls.ts: next × 100 < chance). */
export const chanceDraw = (yes: boolean): number => (yes ? 0 : 0.999999);
/**
 * The share of [0, 1) for which `fn(draw)` gives `want`, found by scanning the draw at `steps` points: the engine's own
 * chance of an outcome, read through its code (for one draw, every other draw of the call fixed by `rest`).
 */
export function shareOf<T>(fn: (rng: Rng) => T, want: T, rest: number[] = [], steps = 10001): number {
  let n = 0;
  for (let k = 0; k < steps; k++) if (fn(scripted([(k + 0.5) / steps, ...rest])) === want) n++;
  return n / steps;
}
