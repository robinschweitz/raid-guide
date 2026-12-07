// The roll helpers of the reference comparisons (S1b2's method, tests/engine-spell-parity.test.ts), moved out of
// tests/engine-dk-parity.test.ts unchanged for S12b's tests/engine-fdk-parity.test.ts.
import assert from "node:assert/strict";
import { meleeOutcome, type playerTable } from "../src/engine/spells/melee.ts";

/** The rolls in [lo, hi] whose value under the monotone `fn` is exactly `value`, as [first, last], or null. */
export function rollsGiving(fn: (r: number) => number, lo: number, hi: number, value: number): [number, number] | null {
  const first = (want: number): number => { let a = lo, b = hi + 1; while (a < b) { const m = (a + b) >> 1; if (fn(m) >= want) b = m; else a = m + 1; } return a; };
  const a = first(value);
  if (a > hi || fn(a) !== value) return null;
  return [a, first(value + 1) - 1];
}
/** How close to an end of n uniform rolls the nearest one may lie, as a share of the range: (1 − g)^n = 0.0005 per end. */
export const endShare = (n: number): number => 1 - 0.0005 ** (1 / n);
/** The rolls found reach both ends of [lo, hi] within endShare at n. */
export function assertEnds(what: string, lo: number, hi: number, low: number, high: number, n: number): void {
  const share = endShare(n) * (hi - lo);
  assert.ok(low - lo <= share && hi - high <= share, `${what}: rolls ${low}–${high} of ${lo}–${hi}: the ends within ${share.toFixed(1)} at n ${n}`);
}

/** A table roll inside the outcome's slot of the engine's table (meleeTable.ts meleeOutcome), or null when the table has none. */
export function rollFor(table: ReturnType<typeof playerTable>, outcome: string): number | null {
  for (let r = 0; r <= 10000; r++) if (meleeOutcome(r, table) === outcome) return r;
  return null;
}
