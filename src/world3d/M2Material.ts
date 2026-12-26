// How an M2 batch's material sets the device, as the client does for each batch it draws (Wow.exe
// 0x81fe90): the blend from the table 0xa453b0 (seven blend modes, a second row for a batch that is
// faded), the alpha limit, and three switches off the material's flags, each taken inverted:
// 0x4 no back-face culling (render state 0x11), 0x8 no depth test (0xd), 0x10 no depth write (0xf).
// Blending alone does not stop the depth write. A front face winds counter-clockwise, as the stored
// normals point (Creature_IceBlock_Sindragosa, ArthasLichKing, OrcMale, Bear: all but a few triangles).

import type { M2Batch } from "./M2.ts";

export type Factor = "ONE" | "ZERO" | "SRC_ALPHA" | "ONE_MINUS_SRC_ALPHA" | "DST_COLOR" | "SRC_COLOR";

export interface MaterialState {
  /** The blend's factors; undefined: drawn over what is there. */
  blend: readonly [Factor, Factor] | undefined;
  cull: boolean;
  depthTest: boolean;
  depthWrite: boolean;
}

/** 0xa453b0's rows: opaque, alpha key, alpha, no-alpha add, add, modulate, modulate twice. */
const BLENDS: readonly (MaterialState["blend"])[] = [
  undefined, undefined, ["SRC_ALPHA", "ONE_MINUS_SRC_ALPHA"], ["ONE", "ONE"], ["SRC_ALPHA", "ONE"], ["DST_COLOR", "ZERO"], ["DST_COLOR", "SRC_COLOR"],
];

/** True when a batch blends with what is behind it, so it waits for the opaque ones: its mode, or a fade (the table's second row). */
export const blends = (blendMode: number, alpha: number): boolean => blendMode >= 2 || alpha < 1;

export function materialState(blendMode: number, flags: number, alpha = 1): MaterialState {
  return {
    blend: BLENDS[blendMode < 2 && alpha < 1 ? 2 : Math.min(blendMode, BLENDS.length - 1)],
    cull: (flags & 0x4) === 0,
    depthTest: (flags & 0x8) === 0,
    depthWrite: (flags & 0x10) === 0,
  };
}

export function bindMaterial(gl: WebGL2RenderingContext, blendMode: number, flags: number, alpha = 1): void {
  const state = materialState(blendMode, flags, alpha);
  if (state.blend) { gl.enable(gl.BLEND); gl.blendFunc(gl[state.blend[0]], gl[state.blend[1]]); } else gl.disable(gl.BLEND);
  if (state.cull) gl.enable(gl.CULL_FACE); else gl.disable(gl.CULL_FACE);
  if (state.depthTest) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST);
  gl.depthMask(state.depthWrite);
}

/** The state the other passes expect between models. */
export function unbindMaterial(gl: WebGL2RenderingContext): void {
  gl.disable(gl.BLEND);
  gl.disable(gl.CULL_FACE);
  gl.enable(gl.DEPTH_TEST);
  gl.depthMask(true);
}

/** GLSL for a batch's colour `c` and alpha `a`: the alpha limits (224/255 of the fade for a keyed batch, 1/255 for a blended one)
 *  and the colour fog fades to, which leaves what is behind an additive or modulating batch as it is. */
export const MATERIAL_GLSL = `
bool cutOut(int blend, float a, float fade) { return blend == 1 ? a < 224.0 / 255.0 * fade : blend >= 2 && a < 1.0 / 255.0; }
vec3 fogTo(int blend, vec3 fog) { return blend == 5 ? vec3(1.0) : blend == 6 ? vec3(0.5) : blend >= 3 ? vec3(0.0) : fog; }
`;

/** The uniforms of a batch's textures (`STAGE_VERTEX`, `COMBINE_GLSL`). */
export const STAGE_UNIFORMS = ["uTexture", "uTexture2", "uCoord", "uUvTransform", "uUvTransform2", "uAxes", "uCombiner"] as const;

/**
 * GLSL for a vertex's texture coordinates, `stageUv(k-th coordinate source, its transform, from the
 * eye, normal)`: the first set, the second, or the reflection, a sphere map seen with z ahead as
 * the client's Diffuse_Env shaders make it (Shaders\\Vertex\\vs_1_1\\Diffuse_T1_Env.bls; its
 * coordinates take no transform, Wow.exe 0x81f450). `uAxes`: the camera's right, up and ahead.
 */
export const STAGE_VERTEX = `
in vec2 aUv; in vec2 aUv2;
uniform ivec2 uCoord;
uniform mat3 uUvTransform, uUvTransform2, uAxes;
out vec2 vUv; out vec2 vUv2;
vec2 stageUv(int coord, mat3 transform, vec3 fromEye, vec3 normal) {
  if (coord != 2) return (transform * vec3(coord == 0 ? aUv : aUv2, 1.0)).xy;
  vec3 p = normalize(fromEye * uAxes), n = normalize(normal * uAxes);
  vec3 r = 2.0 * dot(p, n) * n - p;
  return r.xy / max(length(r + vec3(0.0, 0.0, 1.0)), 1e-6) * 0.5 + 0.5;
}
`;

/** GLSL for the colour of a batch: its textures `a` and `b` and the lit colour `v`, as the client's Combiners_* pixel shaders (Shaders\\Pixel\\ps_1_1) do. */
export const COMBINE_GLSL = `
in vec2 vUv; in vec2 vUv2;
uniform sampler2D uTexture, uTexture2;
uniform int uCombiner;
vec4 combine(vec4 v) {
  vec4 a = texture(uTexture, vUv);
  int first = uCombiner >> 4 & 7, second = uCombiner & 7;
  if (uCombiner < 256) {
    if (first == 0) return vec4(a.rgb * v.rgb, v.a);
    if (first == 2) return vec4(mix(a.rgb, v.rgb, v.a), v.a);
    if (first == 3) return min(a + v, vec4(1.0));
    if (first == 4) return min(a * v * 2.0, vec4(1.0));
    if (first == 5) return vec4(mix(v.rgb, a.rgb, v.a), v.a);
    return a * v;
  }
  vec4 b = texture(uTexture2, vUv2);
  if (first == 3) return min(vec4(a.rgb * b.rgb + b.rgb * v.rgb, (a.a + v.a) * b.a), vec4(1.0));
  if (first == 4) return min(a * b * v * 4.0, vec4(1.0));
  float alpha = first == 0 ? v.a : a.a * v.a;
  vec3 both = a.rgb * b.rgb * v.rgb, sum = a.rgb * v.rgb + b.rgb;
  vec4 c = second == 0 ? vec4(both, alpha) : second == 3 ? vec4(sum, alpha + b.a) : second == 4 ? vec4(both, alpha * b.a) * 2.0
    : second == 6 ? vec4(both * 2.0, alpha) : second == 7 ? vec4(sum, alpha) : vec4(both, alpha * b.a);
  return min(c, vec4(1.0));
}
`;

/** The texture unit of a batch's second texture (0 its first, 1 the units' bones). */
const SECOND_UNIT = 2;

/** Binds a batch's textures, where they lie and how they are combined; `unbindStages` after a run of draws. */
export function bindStages(gl: WebGL2RenderingContext, u: Record<string, WebGLUniformLocation | null>, textures: { sampler(wrap: number): WebGLSampler }, batch: M2Batch,
  first: WebGLTexture, second: WebGLTexture | undefined, transform: Float32Array, transform2: Float32Array): void {
  gl.bindTexture(gl.TEXTURE_2D, first);
  gl.bindSampler(0, textures.sampler(batch.wrap));
  gl.uniform1i(u["uCombiner"]!, batch.combiner);
  gl.uniform2i(u["uCoord"]!, batch.coord, batch.second?.coord ?? 0);
  gl.uniformMatrix3fv(u["uUvTransform"]!, false, transform);
  if (!batch.second || !second) return;
  gl.uniformMatrix3fv(u["uUvTransform2"]!, false, transform2);
  gl.activeTexture(gl.TEXTURE0 + SECOND_UNIT);
  gl.bindTexture(gl.TEXTURE_2D, second);
  gl.bindSampler(SECOND_UNIT, textures.sampler(batch.second.wrap));
  gl.activeTexture(gl.TEXTURE0);
}

/** Takes the samplers off again: what else draws reads its textures by their own settings. */
export function unbindStages(gl: WebGL2RenderingContext): void {
  gl.bindSampler(0, null);
  gl.bindSampler(SECOND_UNIT, null);
}

/** The units the samplers read and the camera's axes, once a frame. */
export function setStageCamera(gl: WebGL2RenderingContext, u: Record<string, WebGLUniformLocation | null>, axes: { right: readonly number[]; up: readonly number[]; back: readonly number[] }): void {
  gl.uniform1i(u["uTexture"]!, 0);
  gl.uniform1i(u["uTexture2"]!, SECOND_UNIT);
  gl.uniformMatrix3fv(u["uAxes"]!, false, [...axes.right, ...axes.up, ...axes.back.map((v) => -v)]);
}
