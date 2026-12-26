// One beam between two points as the client draws it (Wow.exe 0x9a8ec0–0x9ab3b0, its table SpellChainEffects.dbc: data/ChainEffects.ts):
// a band of joints that stray, drift and jump about the line, bend in a wave and an arc, flicker, and carry a running pulse of light. The
// functions' order after Onixaz/benilla-wotlk (entities/chain_beam/lightning.rs), read against the binary: the step 0x9ab3b0, the axes
// 0x9a9260 and the wave 0x9a9b30 here, the joints 0x9ab2e0 and 0x9a90c0, the points 0x9a9ca0 and 0x9a9dc0, the pulse 0x9a9490, the band
// 0x9aa210. Random numbers are Math.random: how they fall shows, not which.

import { CHAIN, type ChainEffect } from "../data/ChainEffects.ts";
import type { Vertices } from "./Particles.ts";

type Vec3 = [number, number, number];

const MAX_JOINTS = 1000;
/** The longest a beam counts for its joints and their radius (yd). */
const MAX_LENGTH = 10_000;
const EPSILON = 2 ** -22;

interface Joint { x: number; z: number; vx: number; vz: number; /** The last smoothed place. */ sx: number; sz: number; fresh: boolean; jump: number }

const random = Math.random;
/** Between −1 and 1. */
const signed = (): number => random() * 2 - 1;
const between = ([min, max]: readonly [number, number]): number => min + (max - min) * random();
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);

/** The axes across a beam running along `y`: a level one, and the one square to both (0x9a9260). */
export function acrossAxes(y: Vec3): { x: Vec3; z: Vec3 } {
  let ax = y[1], ay: number;
  if (Math.abs(ax) >= EPSILON) {
    const k = 1 / Math.hypot(y[1], y[0]);
    ax *= k;
    ay = -y[0] * k;
  } else ay = y[0] <= 0 ? 1 : -1;
  const x: Vec3 = [ax, ay, 0], n = length(y) + 1e-8, c = cross(x, y);
  return { x, z: [c[0] / n, c[1] / n, c[2] / n] };
}

/** 0 at both ends, 1 in the middle (0x9a9b30). */
const belly = (t: number): number => 1 - (t - 0.5) ** 2 * 4;

export class Beam {
  from: Vec3 = [0, 0, 0];
  to: Vec3 = [0, 0, 0];
  readonly #e: ChainEffect;
  #joints: Joint[] = [];
  #off = false;
  /** A pulse from the far end that has not come round yet. */
  #back = false;
  #scroll = 0;
  #start = 0;
  #waveAngle = 0;
  #waveSpin = 0;
  #wavePhase = 0;
  #arcAngle = 0;
  #arcSpin = 0;
  #flicker = 0;
  #pulse = 0;

  constructor(effect: ChainEffect) {
    this.#e = effect;
    this.#reset();
  }

  get joints(): number { return this.#joints.length; }
  get off(): boolean { return this.#off; }

  #has(flag: number): boolean { return (this.#e.flags & flag) !== 0; }

  /** A new throw of everything random (0x9a8ec0). */
  #reset(): void {
    const e = this.#e;
    this.#joints = [];
    this.#off = false;
    this.#waveAngle = between(e.waveAngle);
    this.#waveSpin = between(e.waveSpin);
    this.#wavePhase = this.#has(CHAIN.fixedPhase) ? e.wavePhase : random() * 2 * Math.PI;
    this.#arcAngle = between(e.arcAngle);
    this.#arcSpin = between(e.arcSpin);
    this.#flicker = between(e.on);
    this.#pulse = 0;
    if (e.pulseSpeed < 0) this.#back = true;
    this.#start = random();
  }

  #thrown(radius: number, first: boolean): Joint {
    const e = this.#e;
    return { x: signed() * radius, z: signed() * radius, vx: signed() * e.drift, vz: signed() * e.drift, sx: 0, sz: 0, fresh: true, jump: first ? between(e.jump) : random() * e.jump[1] };
  }

  /** Time passes (s) (0x9ab3b0). */
  step(dt: number): void {
    const e = this.#e;
    this.#flicker -= dt;
    if (this.#off) {
      if (this.#flicker > 0) return;
      this.#reset();
    } else if (this.#has(CHAIN.flicker) && this.#flicker <= 0) {
      this.#flicker = between(e.off);
      this.#off = true;
    }
    this.#scroll = (this.#scroll + e.scroll * dt) % 1;
    const long = Math.min(MAX_LENGTH, length(sub(this.to, this.from)));
    const radius = e.noise * long + e.radius;
    // How many joints (0x9ab2e0).
    const parts = e.segment > 0 ? Math.trunc(long / e.segment) : 0;
    const count = Math.max(2, Math.min(MAX_JOINTS, (this.#has(CHAIN.fixedJoints) ? e.joints : parts + 2) + 1));
    const first = this.#joints.length === 0;
    this.#joints.length = Math.min(this.#joints.length, count);
    while (this.#joints.length < count) this.#joints.push(this.#thrown(radius, first));
    this.#joints.forEach((joint, i) => {
      if (i === 0) return;
      joint.jump -= dt;
      if (this.#has(CHAIN.jumps) && joint.jump < 0) {
        const { sx, sz, fresh } = joint;
        Object.assign(joint, this.#thrown(radius, false), { sx, sz, fresh });
      } else {
        joint.x += joint.vx * dt;
        joint.z += joint.vz * dt;
      }
    });
    this.#waveAngle += this.#waveSpin * dt;
    this.#wavePhase -= e.waveSpeed * dt;
    this.#arcAngle += this.#arcSpin * dt;
    if (!this.#has(CHAIN.pulse)) return;
    this.#pulse += e.pulseSpeed * dt;
    if (!this.#back && !this.#has(CHAIN.loops)) return;
    const lit = e.pulseFade * 2 + e.pulseLength;
    if (this.#pulse - lit >= long) {
      this.#reset();
      this.#back = false;
    } else if (this.#pulse < 0) {
      this.#reset();
      this.#back = false;
      this.#pulse = lit + long;
    }
  }

  /** A joint's point: its smoothed stray in the axes across, `t` along `along` from `base` (0x9a9350). */
  #point(i: number, base: Vec3, along: Vec3, t: number, scale: number): Vec3 {
    const joint = this.#joints[i]!, keep = joint.fresh ? 0 : this.#e.smoothness;
    joint.sx = joint.sx * keep + joint.x * (1 - keep);
    joint.sz = joint.sz * keep + joint.z * (1 - keep);
    joint.fresh = false;
    const { x, z } = acrossAxes(along);
    return [0, 1, 2].map((k) => base[k]! + along[k]! * t + (x[k]! * joint.sx + z[k]! * joint.sz) * scale) as Vec3;
  }

  #points(): Vec3[] {
    const n = this.#joints.length, last = n - 1, e = this.#e;
    const points: Vec3[] = Array.from({ length: n }, () => [0, 0, 0]);
    points[0] = [...this.from];
    points[last] = [...this.to];
    const whole = sub(this.to, this.from);
    if (!this.#has(CHAIN.hierarchy)) {
      for (let i = 1; i < last; i++) points[i] = this.#point(i, points[0]!, whole, i / last, 1);
      return points;
    }
    // Major joints about the line, minor ones about the majors, the rest about those (0x9a9dc0).
    const minor = Math.max(1, e.perMinor), major = minor * Math.max(1, e.perMajor);
    for (let i = major; i < last; i += major) points[i] = this.#point(i, points[0]!, whole, i / last, e.majorScale);
    const fill = (step: number, coarse: number, scale: number) => {
      for (let from = 0; from < last; from += coarse) {
        const to = Math.min(from + coarse, last), along = sub(points[to]!, points[from]!);
        for (let i = from + step; i < to; i += step) points[i] = this.#point(i, points[from]!, along, (i - from) / (to - from), scale);
      }
    };
    fill(minor, major, e.minorScale);
    fill(1, minor, 1);
    return points;
  }

  /** How lit the beam is at each joint, 0–1 of its own alpha (0x9a9490). */
  #lit(n: number, long: number): number[] {
    const e = this.#e;
    if (!this.#has(CHAIN.pulse)) return Array.from({ length: n }, () => 1);
    const head = this.#pulse - e.pulseFade, tail = head - e.pulseLength, end = tail - e.pulseFade;
    return Array.from({ length: n }, (_, k) => {
      const at = (long / (n - 1)) * k;
      if (at < end || at >= this.#pulse) return 0;
      return at < tail ? (at - end) / e.pulseFade : at < head ? 1 : (this.#pulse - at) / e.pulseFade;
    });
  }

  /** This frame's band, turned to the eye, as triangles (0x9aa210). */
  draw(eye: readonly number[], out: Vertices): void {
    const e = this.#e, n = this.#joints.length;
    if (this.#off || n < 2) return;
    const points = this.#points(), whole = sub(this.to, this.from), long = length(whole);
    const { x, z } = acrossAxes(whole);
    const swing = (angle: number, height: number): Vec3 => [0, 1, 2].map((k) => (x[k]! * Math.sin(angle) + z[k]! * Math.cos(angle)) * height) as Vec3;
    const wave = swing(this.#waveAngle, e.waveHeight), arc = swing(this.#arcAngle, e.arcHeight);
    points.forEach((p, i) => {
      const t = i / (n - 1), up = belly(t), angle = t * e.waveFrequency * long + this.#wavePhase;
      const s = Math.sin(angle) * up, c = Math.cos(angle) * up;
      for (let k = 0; k < 3; k++) p[k] = p[k]! + (this.#has(CHAIN.spiral) ? (z[k]! * s + x[k]! * c) * e.waveHeight : wave[k]! * s) + arc[k]! * up;
    });
    const view = (a: Vec3, b: Vec3): Vec3 => [(a[0] + b[0]) / 2 - eye[0]!, (a[1] + b[1]) / 2 - eye[1]!, (a[2] + b[2]) / 2 - eye[2]!];
    const side = (a: Vec3, b: Vec3): Vec3 => {
      const normal = cross(sub(b, a), view(a, b)), size = length(normal), k = e.halfWidth / (size > 0.001 ? size : 1);
      return [normal[0] * k, normal[1] * k, normal[2] * k];
    };
    // Each joint is as wide as the two stretches it joins, on the average; the ends are points.
    const sides = points.slice(1).map((p, i) => side(points[i]!, p)), flat = side(this.from, this.to);
    const wide = points.map((_, i): Vec3 => {
      if (i === 0 || i === n - 1) return [0, 0, 0];
      if (this.#has(CHAIN.flat)) return flat;
      const a = sides[i - 1]!, b = sides[i]!;
      return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    });
    const lit = this.#lit(n, long), tiles = this.#has(CHAIN.tiled) && e.textureLength ? long / e.textureLength : 1;
    const moved = this.#start + this.#scroll + (this.#has(CHAIN.tiled) && this.#has(CHAIN.tileOffset) && e.textureLength ? long / e.textureLength : 0);
    const [r, g, b, a] = e.color;
    const corner = (i: number, up: 1 | -1) => {
      const p = points[i]!, w = wide[i]!, end = i === 0 || i === n - 1;
      out.push(p[0] + w[0] * up, p[1] + w[1] * up, p[2] + w[2] * up, (i / (n - 1)) * tiles - moved, end ? 0.5 : up > 0 ? 0 : 1, r, g, b, a * lit[i]!);
    };
    for (let i = 0; i < n - 1; i++) {
      if (lit[i]! <= 0 && lit[i + 1]! <= 0) continue;
      corner(i, -1); corner(i + 1, -1); corner(i + 1, 1);
      corner(i, -1); corner(i + 1, 1); corner(i, 1);
    }
  }
}
