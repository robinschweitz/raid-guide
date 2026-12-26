// The client's "ffxSpecial" screen effect, a fog that creeps in from the edges of the picture: what ScreenEffect.dbc
// shows with effect type 3 (Wow.exe 0x4f7020 case 3), as in Halion's Twilight Realm.
//
// Read from the 3.3.5a client (the object is built at 0x7ea5f0, its parameters set at 0x7e9010):
// - A small picture of 256 × 128 holds the fog. Each frame its lowest rows are filled with the effect's
//   colour, the fourth with that colour times one row of a noise texture that moves on by a row (0x7e92a0;
//   the noise 0x7e8e40: 256 × 256, five octaves of gradient noise at 64 cells, alpha (n + 3) / 4).
// - Then every point becomes the mean of four below it, at (-1, 1), (0, 1), (1, 1), (0, 2), its alpha less the
//   second parameter / 255 (0x7e9080, offsets 0xd38154, Shaders\Pixel\FFXPropagateFog): the fog rises and thins.
// - FFXFogCombine (0x7e9670) lays it over the scene: the scene greyed by the third parameter / 100 and drawn
//   0.1 (0x9e3004) towards white, both growing over the first 3 s (0x9ebbc4, 0xa12098), then the fog by its alpha.
//   The fog's picture is wrapped round the middle of the screen: across is the angle acos(x / r) / π, up is
//   r = √2 · the distance from the middle, 1 in the corners (0x7e8410, 0x7e8380), where the fog begins.
// Ours: the client steps once a frame, this 60 times a second; the noise's random gradients are not the client's.

import { link } from "./TerrainRenderer.ts";

export interface ScreenFogDef {
  /** ScreenEffect.dbc's first parameter, 0xAARRGGBB. */
  color: number;
  /** Its second: how much alpha the fog loses a step, of 255. */
  fade: number;
  /** Its third: how grey the scene turns, in percent. */
  grey: number;
}

const WIDTH = 256, HEIGHT = 128, NOISE = 256, STEP_MS = 1000 / 60, GROW_MS = 3000;

const FULL = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

/** Source and spread in one step: row 0 is the client's lowest. */
const STEP = `#version 300 es
precision highp float;
uniform sampler2D uFog;
uniform sampler2D uNoise;
uniform vec4 uColor;
uniform float uFade;
uniform int uRow;
out vec4 color;
vec4 fogAt(ivec2 p) {
  p = clamp(p, ivec2(0), ivec2(${WIDTH - 1}, ${HEIGHT - 1}));
  if (p.y < 3) return uColor;
  if (p.y == 3) return uColor * vec4(1.0, 1.0, 1.0, texelFetch(uNoise, ivec2(p.x, uRow), 0).r);
  return texelFetch(uFog, p, 0);
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 mean = (fogAt(p + ivec2(-1, -1)) + fogAt(p + ivec2(0, -1)) + fogAt(p + ivec2(1, -1)) + fogAt(p + ivec2(0, -2))) * 0.25;
  color = vec4(mean.rgb, mean.a - uFade);
}`;

const COMBINE = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uFog;
uniform float uGrey;
uniform float uWhite;
out vec4 color;
void main() {
  vec3 scene = texture(uScene, vUv).rgb;
  scene = mix(scene, vec3(dot(scene, vec3(0.333333))), uGrey);
  scene = mix(scene, vec3(1.0), uWhite);
  vec2 from = (vUv - 0.5) * 1.41421366;
  float r = length(from);
  float turn = r == 0.0 ? 0.0 : acos(clamp(from.x / r, -1.0, 1.0)) * 0.318309873;
  vec4 fog = texture(uFog, vec2(turn, 1.0 - r));
  color = vec4(mix(scene, fog.rgb, fog.a), 1.0);
}`;

/** Five octaves of gradient noise over 64 × 64 cells, as the client's fog takes its alpha: (n + 3) / 4 in bytes. */
export function fogNoise(size = NOISE): Uint8Array {
  const turn = (x: number, y: number): number => {
    let h = Math.imul(x & 255, 374761393) ^ Math.imul(y & 255, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (((h ^ (h >>> 16)) >>> 0) / 4294967296) * Math.PI * 2;
  };
  const at = (x: number, y: number): number => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const corner = (i: number, j: number): number => { const a = turn(x0 + i, y0 + j); return Math.cos(a) * (fx - i) + Math.sin(a) * (fy - j); };
    const s = fx * fx * (3 - 2 * fx), t = fy * fy * (3 - 2 * fy);
    const top = corner(0, 0) + s * (corner(1, 0) - corner(0, 0)), low = corner(0, 1) + s * (corner(1, 1) - corner(0, 1));
    return top + t * (low - top);
  };
  const out = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let n = 0;
    for (let octave = 0; octave < 5; octave++) n += at((x * 64 * 2 ** octave) / size, (y * 64 * 2 ** octave) / size) / 2 ** octave;
    out[y * size + x] = Math.max(0, Math.min(255, Math.floor(((n + 3) / 4) * 255 + 0.5)));
  }
  return out;
}

export class ScreenFog {
  readonly #gl: WebGL2RenderingContext;
  readonly #step: WebGLProgram;
  readonly #combine: WebGLProgram;
  readonly #vao: WebGLVertexArrayObject;
  readonly #buffer: WebGLBuffer;
  readonly #noise: WebGLTexture;
  readonly #fogs: { texture: WebGLTexture; framebuffer: WebGLFramebuffer }[];
  readonly #scene: { texture: WebGLTexture; framebuffer: WebGLFramebuffer };
  #size = [0, 0];
  #current = 0;
  #row = 0;
  /** When it began and up to when it has been stepped; undefined while it does not show. */
  #since: number | undefined;
  #stepped = 0;

  constructor(gl: WebGL2RenderingContext) {
    this.#gl = gl;
    this.#step = link(gl, FULL, STEP);
    this.#combine = link(gl, FULL, COMBINE);
    this.#vao = gl.createVertexArray()!;
    this.#buffer = gl.createBuffer()!;
    gl.bindVertexArray(this.#vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.of(-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1), gl.STATIC_DRAW);
    for (const program of [this.#step, this.#combine]) {
      const at = gl.getAttribLocation(program, "aPos");
      if (at < 0) continue;
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    }
    gl.bindVertexArray(null);
    this.#noise = this.#texture(gl.NEAREST);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, NOISE, NOISE, 0, gl.RED, gl.UNSIGNED_BYTE, fogNoise());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    this.#fogs = [0, 1].map(() => {
      const texture = this.#texture(gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, WIDTH, HEIGHT, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      return { texture, framebuffer: this.#target(texture) };
    });
    const texture = this.#texture(gl.NEAREST);
    this.#scene = { texture, framebuffer: gl.createFramebuffer()! };
  }

  #texture(filter: number): WebGLTexture {
    const gl = this.#gl;
    const texture = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, name, value);
    return texture;
  }

  #target(texture: WebGLTexture): WebGLFramebuffer {
    const gl = this.#gl;
    const framebuffer = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return framebuffer;
  }

  /** The effect is not on: the next time it begins anew. */
  rest(): void { this.#since = undefined; }

  /** Moves the fog on to `now` (ms) and lays it over what is drawn in the viewport (`width` × `height`). */
  apply(def: ScreenFogDef, width: number, height: number, now: number): void {
    const gl = this.#gl;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    if (this.#since === undefined) {
      this.#since = this.#stepped = now;
      gl.clearColor(0, 0, 0, 0);
      for (const fog of this.#fogs) { gl.bindFramebuffer(gl.FRAMEBUFFER, fog.framebuffer); gl.clear(gl.COLOR_BUFFER_BIT); }
    }
    const at = (program: WebGLProgram, name: string) => gl.getUniformLocation(program, name);
    gl.bindVertexArray(this.#vao);
    // The renderers' samplers would rule over these textures' own filters.
    gl.bindSampler(0, null);
    gl.bindSampler(1, null);
    // A page that slept does not catch up: at most four steps a frame.
    this.#stepped = Math.max(this.#stepped, now - 4 * STEP_MS);
    if (this.#stepped + STEP_MS <= now) {
      gl.useProgram(this.#step);
      gl.viewport(0, 0, WIDTH, HEIGHT);
      gl.uniform1i(at(this.#step, "uFog"), 0);
      gl.uniform1i(at(this.#step, "uNoise"), 1);
      const byte = (shift: number): number => ((def.color >>> shift) & 255) / 255;
      gl.uniform4f(at(this.#step, "uColor"), byte(16), byte(8), byte(0), byte(24));
      gl.uniform1f(at(this.#step, "uFade"), def.fade / 255);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.#noise);
      gl.activeTexture(gl.TEXTURE0);
      for (; this.#stepped + STEP_MS <= now; this.#stepped += STEP_MS) {
        gl.uniform1i(at(this.#step, "uRow"), this.#row);
        this.#row = (this.#row + 1) % NOISE;
        gl.bindTexture(gl.TEXTURE_2D, this.#fogs[this.#current]!.texture);
        this.#current = 1 - this.#current;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.#fogs[this.#current]!.framebuffer);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.#scene.texture);
    if (this.#size[0] !== width || this.#size[1] !== height) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.#scene.framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.#scene.texture, 0);
      this.#size = [width, height];
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.#scene.framebuffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.#combine);
    gl.uniform1i(at(this.#combine, "uScene"), 0);
    gl.uniform1i(at(this.#combine, "uFog"), 1);
    const grown = Math.min(1, (now - this.#since) / GROW_MS);
    gl.uniform1f(at(this.#combine, "uGrey"), Math.min(1, (def.grey / 100) * grown));
    gl.uniform1f(at(this.#combine, "uWhite"), 0.1 * grown);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.#fogs[this.#current]!.texture);
    gl.activeTexture(gl.TEXTURE0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.#gl;
    for (const each of [...this.#fogs, this.#scene]) { gl.deleteFramebuffer(each.framebuffer); gl.deleteTexture(each.texture); }
    gl.deleteTexture(this.#noise);
    gl.deleteBuffer(this.#buffer);
    gl.deleteVertexArray(this.#vao);
    gl.deleteProgram(this.#step);
    gl.deleteProgram(this.#combine);
  }
}
