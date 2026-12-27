// A model's ribbon (missiles' trails, totems' wisps, a wisp's tail): edges its bone leaves behind, with a texture drawn along them from the newest to the oldest.
//
// From Wow.exe: the emitter's frame 0x97f940 (where the bone is, its y axis and its z axis), the step 0x980090, an edge's place 0x97fef0 with
// 0x97f700, the draw 0x980b70. benilla-wotlk (benilla-world ribbons.rs) named the addresses; it leaves out the curve between two frames, which 0x97fef0 has.
//
// Edges are born `rate` a second along a curve from the frame before to this one: between where the bone was, led on along its z axis, and where it is,
// led back along its z axis, each by the way it went. An edge reaches `above` and `below` along the bone's y axis, keeps the colour of its birth, sinks or
// rises by gravity and lives `lifetime`. The band's head is where the bone is now.

import { scalarAt, type M2Effects, type RibbonDef } from "./M2Effects.ts";
import { sampleTrack } from "./M2Animation.ts";
import type { Mat4 } from "./Matrix.ts";
import { ParticleEmitter, type ParticleDraw, type Vertices } from "./Particles.ts";

/** What of a model sends something out: its particle emitters, then its ribbons. */
export type Source = ParticleEmitter | RibbonEmitter;
export const sourcesOf = (effects: M2Effects): Source[] => [...effects.emitters.map((def) => new ParticleEmitter(def)), ...effects.ribbons.map((def) => new RibbonEmitter(def))];
export const sendsOut = (effects: M2Effects): boolean => effects.emitters.length + effects.ribbons.length > 0;

interface Edge { age: number; low: number[]; high: number[]; color: readonly number[] }
interface Stand { at: number[]; across: number[]; along: number[] }

export class RibbonEmitter {
  readonly def: RibbonDef;
  /** The oldest first. */
  readonly #edges: Edge[] = [];
  #head: Edge | undefined;
  #was: Stand | undefined;
  /** What is left of an edge to come (0x1c). */
  #due = 0;
  #begun = false;
  #u = 0;
  #v = 0;

  constructor(def: RibbonDef) { this.def = def; }

  /** Whether anything of it is still to be seen. */
  get alive(): boolean { return this.#edges.length > 0; }

  update(dt: number, frame: Mat4, sequence: number, time: number, globals: number[], draining: boolean): void {
    const def = this.def, at = (track: RibbonDef["alpha"], fallback: number) => scalarAt(track, sequence, time, globals, fallback);
    const step = Math.min(this.#begun || def.rate <= 0 ? Math.max(0, dt) : 1 / def.rate + 1e-4, def.lifetime);
    this.#begun = true;
    const edges = this.#edges;
    while (edges.length > 0 && edges[0]!.age + step > def.lifetime) edges.shift();
    const cell = Math.round(at(def.cell, 0));
    this.#u = (cell % def.columns) / def.columns;
    this.#v = Math.floor(cell / def.columns) / def.rows;
    if (draining || at(def.visible, 1) === 0) { this.#was = undefined; this.#head = undefined; }
    else {
      const [x, y, z] = def.position, m = frame;
      const is: Stand = {
        at: [0, 1, 2].map((i) => m[i]! * x + m[4 + i]! * y + m[8 + i]! * z + m[12 + i]!), across: [m[4]!, m[5]!, m[6]!], along: [m[8]!, m[9]!, m[10]!],
      };
      if (!this.#was) this.#due = 0;
      const was = this.#was ?? is, above = at(def.above, 10), below = at(def.below, 10);
      const rgb = [1, 1, 1];
      sampleTrack(def.color, sequence, time, globals, 3, rgb);
      const color = [rgb[0]!, rgb[1]!, rgb[2]!, at(def.alpha, 1)];
      const far = Math.hypot(is.at[0]! - was.at[0]!, is.at[1]! - was.at[1]!, is.at[2]! - was.at[2]!);
      const edge = (t: number, age: number): Edge => {
        const side = (reach: number) => [0, 1, 2].map((i) =>
          (was.at[i]! + was.across[i]! * reach + was.along[i]! * far * t) * (1 - t) + (is.at[i]! + is.across[i]! * reach - is.along[i]! * far * (1 - t)) * t);
        return { age, low: side(-below), high: side(above), color };
      };
      const due = this.#due + step * def.rate, begun = this.#due;
      for (let n = 1; n <= due; n++) { const t = (n - begun) / (due - begun); edges.push(edge(t, -t * step)); }
      this.#due = due - Math.floor(due);
      this.#head = edge(1, 0);
      this.#was = is;
    }
    for (const e of edges) {
      const fall = (2 * e.age + step) * def.gravity * step;
      e.low[2]! += fall; e.high[2]! += fall;
      e.age += step;
    }
  }

  /** The band's quads, once a layer. */
  draw(alpha: number, out: Vertices, draws: ParticleDraw[]): void {
    const edges = this.#edges, { rows, columns, lifetime, layers } = this.def;
    if (edges.length === 0) return;
    const first = out.quads, v0 = this.#v, v1 = v0 + 1 / rows;
    const corner = (e: Edge, high: boolean) => {
      const p = high ? e.high : e.low, c = e.color;
      out.push(p[0]!, p[1]!, p[2]!, this.#u + e.age / lifetime / columns, high ? v1 : v0, c[0]!, c[1]!, c[2]!, c[3]! * alpha);
    };
    for (let i = 0; i < edges.length; i++) {
      const a = edges[i]!, b = edges[i + 1] ?? this.#head;
      if (!b) break;
      corner(a, false); corner(b, false); corner(b, true); corner(a, true);
    }
    const count = out.quads - first;
    if (count > 0) for (const { texture, blend } of layers) draws.push({ texture, blend, first, count, ribbon: true });
  }
}
