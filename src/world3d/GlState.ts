// What the WebGL context already holds, so that what a draw sets again reaches the driver only when it changes: a raid's frame sets some
// 25 000 states, two thirds of them to what they were, and each call costs the browser more than the comparison here. The methods are
// replaced on the context itself, so every renderer on it goes through the same record.
//
// Recorded: the switches (enable / disable), the depth mask, the blend factors, the winding, the program, the vertex array, each unit's
// 2D texture and sampler, the active unit, and each uniform's value (kept with its location, which a renderer asks for once). Whoever
// changes one of these does it by the context's methods; frame buffers, buffers and texture parameters are not recorded.

type Values = ArrayLike<number>;

const tracked = new WeakSet<WebGL2RenderingContext>();

/** Makes `gl` leave out calls that change nothing (once; a context already doing so is left as it is). */
export function trackState(gl: WebGL2RenderingContext): void {
  if (tracked.has(gl)) return;
  tracked.add(gl);
  const raw = {
    enable: gl.enable.bind(gl), disable: gl.disable.bind(gl), depthMask: gl.depthMask.bind(gl), blendFunc: gl.blendFunc.bind(gl), frontFace: gl.frontFace.bind(gl),
    useProgram: gl.useProgram.bind(gl), bindVertexArray: gl.bindVertexArray.bind(gl), activeTexture: gl.activeTexture.bind(gl),
    bindTexture: gl.bindTexture.bind(gl), bindSampler: gl.bindSampler.bind(gl),
    deleteTexture: gl.deleteTexture.bind(gl), deleteSampler: gl.deleteSampler.bind(gl), deleteVertexArray: gl.deleteVertexArray.bind(gl), deleteProgram: gl.deleteProgram.bind(gl),
  };

  // A switch not set here yet is unknown: its first call goes through.
  const switches = new Map<number, boolean>();
  gl.enable = (cap) => { if (switches.get(cap) !== true) { switches.set(cap, true); raw.enable(cap); } };
  gl.disable = (cap) => { if (switches.get(cap) !== false) { switches.set(cap, false); raw.disable(cap); } };
  let mask: boolean | undefined, source: number | undefined, target: number | undefined, winding: number | undefined;
  gl.depthMask = (flag) => { if (mask !== flag) { mask = flag; raw.depthMask(flag); } };
  gl.blendFunc = (s, d) => { if (source !== s || target !== d) { source = s; target = d; raw.blendFunc(s, d); } };
  const separate = gl.blendFuncSeparate.bind(gl);
  gl.blendFuncSeparate = (...factors) => { source = target = undefined; separate(...factors); };
  gl.frontFace = (mode) => { if (winding !== mode) { winding = mode; raw.frontFace(mode); } };

  let program: WebGLProgram | null | undefined, array: WebGLVertexArrayObject | null | undefined;
  gl.useProgram = (next) => { if (program !== next) { program = next; raw.useProgram(next); } };
  gl.bindVertexArray = (next) => { if (array !== next) { array = next; raw.bindVertexArray(next); } };

  let unit: number | undefined;
  const textures = new Map<number, WebGLTexture | null>(), samplers = new Map<number, WebGLSampler | null>();
  gl.activeTexture = (next) => { if (unit !== next) { unit = next; raw.activeTexture(next); } };
  gl.bindTexture = (kind, texture) => {
    if (kind !== gl.TEXTURE_2D || unit === undefined) { raw.bindTexture(kind, texture); return; }
    if (textures.get(unit) === texture) return;
    textures.set(unit, texture);
    raw.bindTexture(kind, texture);
  };
  gl.bindSampler = (at, sampler) => { if (samplers.get(at) !== sampler) { samplers.set(at, sampler); raw.bindSampler(at, sampler); } };

  // What is deleted is unbound by the driver.
  gl.deleteTexture = (texture) => { for (const [at, bound] of textures) if (bound === texture) textures.delete(at); raw.deleteTexture(texture); };
  gl.deleteSampler = (sampler) => { for (const [at, bound] of samplers) if (bound === sampler) samplers.delete(at); raw.deleteSampler(sampler); };
  gl.deleteVertexArray = (old) => { if (array === old) array = undefined; raw.deleteVertexArray(old); };
  gl.deleteProgram = (old) => { if (program === old) program = undefined; raw.deleteProgram(old); };

  const values = new WeakMap<WebGLUniformLocation, number[]>();
  /** Whether `location` holds other values than these (which it is taken to hold from here on). */
  const changed = (location: WebGLUniformLocation, next: Values): boolean => {
    let held = values.get(location);
    if (!held) values.set(location, (held = []));
    let differs = held.length !== next.length;
    if (differs) held.length = next.length;
    for (let i = 0; i < next.length; i++) if (held[i] !== next[i]) { held[i] = next[i]!; differs = true; }
    return differs;
  };
  const one = [0], two = [0, 0];
  const scalar = <T extends "uniform1i" | "uniform1f">(name: T): void => {
    const set = gl[name].bind(gl);
    gl[name] = (location: WebGLUniformLocation | null, x: number) => { one[0] = x; if (!location || changed(location, one)) set(location, x); };
  };
  scalar("uniform1i");
  scalar("uniform1f");
  const pair = <T extends "uniform2i" | "uniform2f">(name: T): void => {
    const set = gl[name].bind(gl);
    gl[name] = (location: WebGLUniformLocation | null, x: number, y: number) => { two[0] = x; two[1] = y; if (!location || changed(location, two)) set(location, x, y); };
  };
  pair("uniform2i");
  pair("uniform2f");
  const three = [0, 0, 0], set3f = gl.uniform3f.bind(gl);
  gl.uniform3f = (location, x, y, z) => { three[0] = x; three[1] = y; three[2] = z; if (!location || changed(location, three)) set3f(location, x, y, z); };
  // Whole arrays only (no renderer passes an offset or a length).
  const vector = <T extends "uniform2fv" | "uniform3fv" | "uniform4fv">(name: T): void => {
    const set = gl[name].bind(gl) as (location: WebGLUniformLocation | null, data: Float32List) => void;
    gl[name] = ((location: WebGLUniformLocation | null, data: Float32List) => { if (!location || changed(location, data)) set(location, data); }) as WebGL2RenderingContext[T];
  };
  vector("uniform2fv");
  vector("uniform3fv");
  vector("uniform4fv");
  const matrix = <T extends "uniformMatrix3fv" | "uniformMatrix4fv">(name: T): void => {
    const set = gl[name].bind(gl) as (location: WebGLUniformLocation | null, transpose: boolean, data: Float32List) => void;
    gl[name] = ((location: WebGLUniformLocation | null, transpose: boolean, data: Float32List) => { if (transpose || !location || changed(location, data)) set(location, transpose, data); }) as WebGL2RenderingContext[T];
  };
  matrix("uniformMatrix3fv");
  matrix("uniformMatrix4fv");
}
