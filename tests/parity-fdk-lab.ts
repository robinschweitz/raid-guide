// S12b: a frostLab carrying the view's state at a packet, for the rules with several draws (procs, Threat of Thassarian, Rime, Blood of
// the North). The lab's dummy stands where the logged target stood; its auras, health and Parityfdk's runes are the logged ones.
import { frostLab } from "./frost-helpers.ts";
import { casterState, type Decider } from "../src/engine/spells/runner.ts";
import type { FdkView } from "./parity-fdk-view.ts";

/** A lab for packet i: Parityfdk's sheet (held fold), auras, and runes (the RuneTracker list before i); the target's auras and health. */
export function labAt(view: FdkView, i: number, target: string, decide: Decider, seed = 1) {
  const dk = view.dkAt(i), t = view.targetAt(target, i);
  const lab = frostLab(decide, { seed, enable: true, sheet: dk.sheet! });
  lab.dk.auras = dk.auras.map((a) => ({ ...a, source: a.source === dk.id ? lab.dk.id : a.source }));
  lab.dummy.auras = t.auras.map((a) => ({ ...a, source: a.source === dk.id ? lab.dk.id : lab.dummy.id }));
  const h = view.healthAt(target, i);
  if (h) { lab.dummy.maxHp = h.max; lab.dummy.hp = h.health; }
  const runes = view.runesAt(i);
  if (runes) casterState(lab.dk)!.runes!.runes.forEach((r, k) => { r.type = runes[k]!.type as typeof r.type; r.readyAt = runes[k]!.ready ? 0 : 10_000; });
  return lab;
}

/** The first seed in 1..max whose lab run satisfies `pick` (the logged outcome), or a failure naming what was looked for. */
export function seedFor<T>(make: (seed: number) => T, pick: (lab: T) => boolean, what: string, max = 200): T {
  for (let s = 1; s <= max; s++) { const lab = make(s); if (pick(lab)) return lab; }
  throw new Error(`no seed in 1..${max} gives ${what}`);
}
