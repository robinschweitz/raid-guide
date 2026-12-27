// The streak a blade leaves in the air while some abilities strike (SpellVisualKit's CharProc 8: Wow.exe 0x7265c0 keeps colour, opacity and duration, 0x73b440
// begins one on each hand's weapon as the kit starts, 0x7e4f50 steps it as the weapon is drawn). Only weapons whose model names the ends of its blade ($WTB, $WTT).
//
// Each frame while it lasts the blade's two ends are kept, 64 pairs at most. A frame takes a step of its opacity off, a 300th of it per ms but at least 1 of 255
// (0x7e4ce0): as many pairs as fit steps into the opacity are shown, the oldest the most opaque, each younger one a step less (0x7e4b70). From half its
// duration on the opacity falls by that step a frame, and it is over once fewer than two pairs fit.

import type { ParticleDraw, Vertices } from "./Particles.ts";

export interface TrailDef { colour: readonly [number, number, number]; /** 0–255. */ opacity: number; ms: number }
type Point = readonly [number, number, number];
const MOST = 64;

export class WeaponTrail {
  readonly #def: TrailDef;
  readonly #start: number;
  #last: number;
  #opacity: number;
  #pairs: { base: Point; tip: Point }[] = [];
  #step = 1;

  constructor(def: TrailDef, now: number) { this.#def = def; this.#start = this.#last = now; this.#opacity = def.opacity & 0xff; }

  /** This frame's blade; false once it is over. */
  update(now: number, base: Point, tip: Point): boolean {
    const gone = now - this.#start;
    if (gone < this.#def.ms) this.#pairs.push({ base, tip });
    this.#step = Math.max(1, Math.trunc((now - this.#last) / 300 * this.#opacity));
    this.#last = now;
    const fit = Math.floor(this.#opacity / this.#step);
    if (fit < 2) return false;
    this.#pairs = this.#pairs.slice(-Math.min(MOST, fit));
    return true;
  }

  draw(now: number, alpha: number, out: Vertices, draws: ParticleDraw[]): void {
    const pairs = this.#pairs, first = out.quads, [r, g, b] = this.#def.colour;
    const corner = (p: Point, i: number) => out.push(p[0], p[1], p[2], 0, 0, r, g, b, Math.max(0, this.#opacity - (i + 1) * this.#step) / 255 * alpha);
    for (let i = 0; i + 1 < pairs.length; i++) { corner(pairs[i]!.base, i); corner(pairs[i]!.tip, i); corner(pairs[i + 1]!.tip, i + 1); corner(pairs[i + 1]!.base, i + 1); }
    if (out.quads > first) draws.push({ texture: undefined, blend: 2, first, count: out.quads - first, ribbon: true });
    if (now - this.#start > this.#def.ms / 2) this.#opacity -= this.#step;
  }
}
