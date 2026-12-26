import assert from "node:assert/strict";
import { test } from "node:test";
import { trackState } from "../src/world3d/GlState.ts";
import { LIFE, sampleLife, sampleLifeComponent, seekLife, type LifeTrack } from "../src/world3d/M2Effects.ts";
import { Vertices } from "../src/world3d/Particles.ts";

/** A context that writes down the calls that reach it. */
function context(): { gl: WebGL2RenderingContext; calls: string[] } {
  const calls: string[] = [];
  const names = ["enable", "disable", "depthMask", "blendFunc", "blendFuncSeparate", "frontFace", "useProgram", "bindVertexArray", "activeTexture", "bindTexture", "bindSampler",
    "deleteTexture", "deleteSampler", "deleteVertexArray", "deleteProgram", "uniform1i", "uniform1f", "uniform2i", "uniform2f", "uniform3f", "uniform2fv", "uniform3fv", "uniform4fv", "uniformMatrix3fv", "uniformMatrix4fv"];
  const gl = { TEXTURE_2D: 0x0de1, TEXTURE0: 0x84c0 } as Record<string, unknown>;
  for (const name of names) gl[name] = (...args: unknown[]) => { calls.push(`${name} ${args.map((a) => (ArrayBuffer.isView(a) || Array.isArray(a) ? `[${Array.from(a as number[]).join()}]` : a && typeof a === "object" ? (a as { id: string }).id : String(a))).join(" ")}`); };
  return { gl: gl as unknown as WebGL2RenderingContext, calls };
}

test("a WebGL call that changes nothing does not reach the driver, one that does always", () => {
  const { gl, calls } = context();
  trackState(gl);
  trackState(gl);
  const texture = { id: "a" }, other = { id: "b" }, sampler = { id: "s" }, at = { id: "u" };
  gl.enable(1); gl.enable(1); gl.disable(1); gl.disable(2); gl.disable(2);
  gl.depthMask(true); gl.depthMask(true); gl.depthMask(false);
  gl.blendFunc(1, 2); gl.blendFunc(1, 2); gl.blendFuncSeparate(1, 2, 3, 4); gl.blendFunc(1, 2);
  assert.deepEqual(calls.splice(0), ["enable 1", "disable 1", "disable 2", "depthMask true", "depthMask false", "blendFunc 1 2", "blendFuncSeparate 1 2 3 4", "blendFunc 1 2"]);
  // A texture is bound per unit, and is gone from it once deleted.
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture); gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.activeTexture(gl.TEXTURE0 + 1); gl.bindTexture(gl.TEXTURE_2D, texture); gl.bindTexture(gl.TEXTURE_2D, other);
  gl.activeTexture(gl.TEXTURE0); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture);
  assert.deepEqual(calls.splice(0), ["activeTexture 33984", "bindTexture 3553 a", "activeTexture 33985", "bindTexture 3553 a", "bindTexture 3553 b", "activeTexture 33984"]);
  gl.deleteTexture(texture); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindTexture(gl.TEXTURE_2D, null);
  gl.bindSampler(0, sampler); gl.bindSampler(0, sampler); gl.bindSampler(2, sampler); gl.bindSampler(0, null); gl.bindSampler(0, null);
  assert.deepEqual(calls.splice(0), ["deleteTexture a", "bindTexture 3553 null", "bindSampler 0 s", "bindSampler 2 s", "bindSampler 0 null"]);
  // A uniform by its value, not by the array it came in.
  const moving = Float32Array.of(1, 2, 3);
  gl.uniform3fv(at, moving); gl.uniform3fv(at, [1, 2, 3]); moving[1] = 5; gl.uniform3fv(at, moving); gl.uniform3f(at, 1, 5, 3); gl.uniform1i(at, 1); gl.uniform1i(at, 1); gl.uniform1i(null, 1);
  assert.deepEqual(calls.splice(0), ["uniform3fv u [1,2,3]", "uniform3fv u [1,5,3]", "uniform1i u 1", "uniform1i null 1"]);
});

test("a life channel's keys are found once for all its components", () => {
  const tracks: LifeTrack[] = [
    { times: [], values: [] }, { times: [0], values: [[3, 4]] }, { times: [0, 1], values: [[0, 10], [10, 20]] },
    { times: [0, 0.25, 1], values: [[0, 1], [8, 2], [4, 3]] }, { times: [0, 0.2, 0.6, 1], values: [[0, 1], [8, 2], [4, 3], [2, 9]] },
  ];
  for (const track of tracks) for (const u of [0, 0.1, 0.25, 0.5, 0.6, 0.99, 1]) {
    const whole = sampleLife(track, u, [7, 7]);
    for (const c of [0, 1]) assert.ok(Math.abs(sampleLifeComponent(track, u, c, 7) - whole[c]!) < 1e-12, `${track.values.length} keys at ${u}`);
    assert.equal(seekLife(track, u), track.values.length > 0);
    if (track.values.length > 0) assert.ok(Math.abs(LIFE.a[1]! + (LIFE.b[1]! - LIFE.a[1]!) * LIFE.t - whole[1]!) < 1e-12);
  }
});

test("a quad's four corners go round it, so that 0 1 2 and 0 2 3 are its triangles", () => {
  const out = new Vertices();
  for (let i = 0; i < 700; i++) out.quad(i, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 0.5, 1, 1, 0, 0, 1);
  assert.equal(out.quads, 700, "the array grows");
  const corners = [0, 1, 2, 3].map((k) => [...out.data.subarray(699 * 36 + k * 9, 699 * 36 + k * 9 + 5)]);
  assert.deepEqual(corners, [[698, 2, 0, 0, 0], [698, -2, 0, 0, 1], [700, -2, 0, 0.5, 1], [700, 2, 0, 0.5, 0]]);
});
