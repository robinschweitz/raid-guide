// Our own marks on the ground (decision 7 of the training design: what the native client cannot
// draw): rings and lines that lie on the floor in the 3D scene. Each point sits on the floor under it
// (the view's groundAt), so a ring follows steps and slopes. The marks are depth-tested against the
// world without writing depth, so characters, walls and the boss cover them as they would a spell's
// ground effect, and nothing breaks up near the camera as a projected 2D drawing did.

import { link } from "./TerrainRenderer.ts";
import type { Mat4 } from "./Matrix.ts";

export type Rgba = readonly [number, number, number, number];

export interface GroundRing {
  kind: "ring";
  x: number;
  y: number;
  /** A height near the floor the ring lies on (the floor is searched from here). */
  z: number;
  radius: number;
  color: Rgba;
  /** The band's width in yards (default 0.18). */
  width?: number;
  fill?: Rgba;
}

export interface GroundLine {
  kind: "line";
  from: { x: number; y: number };
  to: { x: number; y: number };
  z: number;
  color: Rgba;
  width?: number;
  /** Dashes: [on, off] in yards. */
  dash?: readonly [number, number];
}

export type GroundMark = GroundRing | GroundLine;

const VERTEX = `#version 300 es
in vec3 aPos;
in vec4 aColor;
uniform mat4 uViewProj;
out vec4 vColor;
void main() {
  vColor = aColor;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 color;
void main() { color = vColor; }`;

/** How far above the floor a mark lies (with the polygon offset, against z-fighting). */
const LIFT = 0.06;
const FLOATS = 7;

export class GroundMarks {
  readonly #gl: WebGL2RenderingContext;
  readonly #program: WebGLProgram;
  readonly #viewProj: WebGLUniformLocation | null;
  readonly #vao: WebGLVertexArrayObject;
  readonly #buffer: WebGLBuffer;
  readonly #floor: (x: number, y: number, z: number) => number | undefined;
  /** Floor heights by place (marks mostly stand still); cleared when the world's geometry changes. */
  readonly #heights = new Map<string, number>();
  #data = new Float32Array(4096);

  constructor(gl: WebGL2RenderingContext, floor: (x: number, y: number, z: number) => number | undefined) {
    this.#gl = gl;
    this.#floor = floor;
    this.#program = link(gl, VERTEX, FRAGMENT);
    this.#viewProj = gl.getUniformLocation(this.#program, "uViewProj");
    this.#vao = gl.createVertexArray()!;
    this.#buffer = gl.createBuffer()!;
    gl.bindVertexArray(this.#vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    const position = gl.getAttribLocation(this.#program, "aPos"), color = gl.getAttribLocation(this.#program, "aColor");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 3, gl.FLOAT, false, FLOATS * 4, 0);
    gl.enableVertexAttribArray(color);
    gl.vertexAttribPointer(color, 4, gl.FLOAT, false, FLOATS * 4, 12);
    gl.bindVertexArray(null);
  }

  /** The world's geometry changed (tiles loaded): floor heights are searched again. */
  invalidate(): void {
    this.#heights.clear();
  }

  #height(x: number, y: number, z: number): number {
    const key = `${Math.round(x * 8)},${Math.round(y * 8)},${Math.round(z)}`;
    let h = this.#heights.get(key);
    if (h === undefined) {
      if (this.#heights.size > 50000) this.#heights.clear();
      h = (this.#floor(x, y, z + 1) ?? z) + LIFT;
      this.#heights.set(key, h);
    }
    return h;
  }

  render(viewProjection: Mat4, marks: readonly GroundMark[]): void {
    if (marks.length === 0) return;
    let n = 0;
    const push = (x: number, y: number, z: number, c: Rgba) => {
      if (n + FLOATS > this.#data.length) { const grown = new Float32Array(this.#data.length * 2); grown.set(this.#data); this.#data = grown; }
      const d = this.#data;
      d[n++] = x; d[n++] = y; d[n++] = z; d[n++] = c[0]; d[n++] = c[1]; d[n++] = c[2]; d[n++] = c[3];
    };
    const at = (x: number, y: number, z: number, c: Rgba) => push(x, y, this.#height(x, y, z), c);
    /** A quad on the floor from a–b (one edge) to c–d (the other), as two triangles. */
    const quad = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number, z: number, c: Rgba) => {
      at(ax, ay, z, c); at(bx, by, z, c); at(cx, cy, z, c);
      at(cx, cy, z, c); at(bx, by, z, c); at(dx, dy, z, c);
    };

    for (const mark of marks) {
      if (mark.kind === "ring") {
        const segments = Math.max(24, Math.min(96, Math.ceil(mark.radius * 12)));
        const half = (mark.width ?? 0.18) / 2;
        const inner = Math.max(0, mark.radius - half), outer = mark.radius + half;
        for (let i = 0; i < segments; i++) {
          const a0 = (i / segments) * Math.PI * 2, a1 = ((i + 1) / segments) * Math.PI * 2;
          const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
          if (mark.fill) {
            at(mark.x, mark.y, mark.z, mark.fill);
            at(mark.x + c0 * inner, mark.y + s0 * inner, mark.z, mark.fill);
            at(mark.x + c1 * inner, mark.y + s1 * inner, mark.z, mark.fill);
          }
          quad(mark.x + c0 * inner, mark.y + s0 * inner, mark.x + c0 * outer, mark.y + s0 * outer,
            mark.x + c1 * inner, mark.y + s1 * inner, mark.x + c1 * outer, mark.y + s1 * outer, mark.z, mark.color);
        }
      } else {
        const dx = mark.to.x - mark.from.x, dy = mark.to.y - mark.from.y;
        const length = Math.hypot(dx, dy);
        if (length < 0.01) continue;
        const ux = dx / length, uy = dy / length, half = (mark.width ?? 0.4) / 2;
        const px = -uy * half, py = ux * half;
        const [on, off] = mark.dash ?? [length, 0];
        // Pieces of at most 1 yd, so a line over uneven floor follows it.
        for (let start = 0; start < length; start += on + off) {
          const end = Math.min(length, start + on);
          for (let s = start; s < end; s += 1) {
            const e = Math.min(end, s + 1);
            const sx = mark.from.x + ux * s, sy = mark.from.y + uy * s, ex = mark.from.x + ux * e, ey = mark.from.y + uy * e;
            quad(sx + px, sy + py, sx - px, sy - py, ex + px, ey + py, ex - px, ey - py, mark.z, mark.color);
          }
        }
      }
    }

    const gl = this.#gl;
    gl.useProgram(this.#program);
    gl.uniformMatrix4fv(this.#viewProj, false, viewProjection);
    gl.bindVertexArray(this.#vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.#data.subarray(0, n), gl.STREAM_DRAW);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-2, -2);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, n / FLOATS);
    gl.disable(gl.BLEND);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.enable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    this.#gl.deleteProgram(this.#program);
    this.#gl.deleteVertexArray(this.#vao);
    this.#gl.deleteBuffer(this.#buffer);
  }
}
