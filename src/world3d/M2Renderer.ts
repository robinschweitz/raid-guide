// Draws static M2 doodads (trees, bushes, props) from MDDF placements: each model once on the GPU,
// each placement with its matrix (the same placement order as WMOs, Wmo.ts placementMatrix).
// Blend modes: 0 opaque, 1 alpha key at 224/255, 2 alpha, 3 no-alpha add, 4 add, 5 mod, 6 mod 2x;
// render flag 0x1 unlit, 0x2 unfogged, 0x10 no depth write. A placement is drawn when its bounding
// sphere is in the view frustum and closer than the fog's end, and small models only up to a distance
// that grows with their size (an approximation: the native doodad visibility is not traced yet).
//
// The opaque and alpha-keyed batches draw as they come; the blended ones of every placement in view
// are gathered and drawn after them in the client's order (BatchOrder.ts, Wow.exe 0x81ef30): the
// farther placement first (its centre's squared distance), then priority plane, the batch's sort
// point far first, material layer. Units and spell effects (UnitRenderer) are sorted on their own,
// not into this list.
//
// Not yet: textures not named in the file (type 1+, from DBCs), animation (the bind pose is drawn),
// texture transforms and colour tracks.

import { throughBox } from "./ClearView.ts";
import { parseM2Collision, type M2Collision } from "./M2.ts";
import { segmentHit } from "./WmoRenderer.ts";
import type { Placement } from "./Adt.ts";
import { m2Path, parseM2, skinPath, type M2Batch } from "./M2.ts";
import { frustumPlanes, sphereVisible, type Mat4, invert, transformPoint } from "./Matrix.ts";
import { link, type Lighting } from "./TerrainRenderer.ts";
import { batchDistance, compareBlended, type BlendedDraw, type BlendedQueue } from "./BatchOrder.ts";
import { cameraAxes, parseSkeleton } from "./M2Animation.ts";
import { batchTint, IDENTITY3, parseM2Effects } from "./M2Effects.ts";
import { bindMaterial, bindStages, COMBINE_GLSL, MATERIAL_GLSL, setStageCamera, STAGE_UNIFORMS, STAGE_VERTEX, unbindMaterial, unbindStages } from "./M2Material.ts";
import { INDOOR_LIGHT_DIRECTION, type IndoorLight, placementMatrix } from "./Wmo.ts";
import type { Furniture } from "./WmoRenderer.ts";
import type { WorldTextures } from "./WorldTextures.ts";

const VERTEX = `#version 300 es
in vec3 aPos; in vec3 aNormal;
uniform mat4 uViewProj, uModel;
uniform vec3 uEye;
out vec3 vNormal; out vec3 vPos;
${STAGE_VERTEX}
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vPos = world.xyz;
  vNormal = mat3(uModel) * aNormal;
  vUv = stageUv(uCoord.x, uUvTransform, vPos - uEye, vNormal);
  vUv2 = stageUv(uCoord.y, uUvTransform2, vPos - uEye, vNormal);
  gl_Position = uViewProj * world;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vNormal; in vec3 vPos;
uniform int uBlend, uFlags;
uniform vec3 uSunDir, uSunColor, uAmbient, uFogColor, uEye;
uniform vec2 uFog;
uniform float uClipZ;
uniform vec4 uTint;
out vec4 color;
${MATERIAL_GLSL}${COMBINE_GLSL}
void main() {
  // The tactics editor's 3D view cuts away what lies above a height (the hall's ceiling).
  if (vPos.z > uClipZ) discard;
  vec3 light = (uFlags & 1) != 0 ? vec3(1.0) : min(uAmbient + uSunColor * max(dot(normalize(vNormal), -uSunDir), 0.0), vec3(1.0));
  vec4 t = combine(vec4(min(uTint.rgb * light, vec3(1.0)), uTint.a));
  if (cutOut(uBlend, t.a, uTint.a)) discard;
  vec3 c = t.rgb;
  if ((uFlags & 2) == 0) {
    float d = distance(vPos, uEye);
    float fog = clamp((d - uFog.x) / max(uFog.y - uFog.x, 1.0), 0.0, 1.0);
    c = mix(c, fogTo(uBlend, uFogColor), fog);
  }
  color = vec4(c, uBlend >= 2 ? t.a : 1.0);
}`;

/** The doodad collision grid's cell size, yards. */
const CELL = 16;

/** A batch and its colour and opacity (M2 colour and transparency tracks) in the rest pose. */
type TintedBatch = M2Batch & { tint: number[] };

interface GpuModel {
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  batches: TintedBatch[];
  radius: number;
  /** The bounding box's centre in model space. */
  center: [number, number, number];
  /** The collision mesh, if the model has one. */
  collision: M2Collision | undefined;
  /** What it is drawn in, model space: lowest and highest corner. */
  bounds: readonly number[];
}

interface Instance { model: string; matrix: Mat4; tile: string; at: [number, number, number]; scale: number; inverse?: Mat4 | undefined }
/** A doodad that furnishes a building: walked through (the fight's own ground decides), lit by the building. */
interface Piece extends Instance { light: IndoorLight | undefined }

export class M2Renderer {
  readonly #gl: WebGL2RenderingContext;
  readonly #program: WebGLProgram;
  readonly #textures: WorldTextures;
  readonly #read: (path: string) => Promise<Uint8Array | undefined>;
  readonly #models = new Map<string, GpuModel | "pending" | "failed">();
  readonly #instances = new Map<number, Instance>();
  /** The same placements by model, so a model's buffers bind once per frame. */
  readonly #byModel = new Map<string, Set<Instance>>();
  /** What furnishes the buildings, by model. */
  #furniture = new Map<string, Set<Piece>>();
  readonly #u: Record<string, WebGLUniformLocation | null> = {};
  readonly #white: WebGLTexture;
  log: (message: string, error?: unknown) => void = () => {};

  constructor(gl: WebGL2RenderingContext, textures: WorldTextures, read: (path: string) => Promise<Uint8Array | undefined>) {
    this.#gl = gl;
    this.#textures = textures;
    this.#read = read;
    this.#program = link(gl, VERTEX, FRAGMENT);
    for (const name of ["uViewProj", "uModel", ...STAGE_UNIFORMS, "uBlend", "uFlags", "uSunDir", "uSunColor", "uAmbient", "uFogColor", "uEye", "uFog", "uClipZ", "uTint"]) {
      this.#u[name] = gl.getUniformLocation(this.#program, name);
    }
    this.#white = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.#white);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.of(255, 255, 255, 0));
  }

  /** Goes up whenever collision geometry comes or goes (cached floors are then asked again). */
  geometry = 0;

  addTile(tile: string, placements: readonly Placement[]): void {
    this.geometry++;
    for (const placement of placements) {
      if (this.#instances.has(placement.uniqueId)) continue;
      const model = m2Path(placement.model);
      const instance: Instance = {
        model: model.toLowerCase(), matrix: placementMatrix(placement.position, placement.rotation, placement.scale), tile,
        at: placement.position, scale: placement.scale,
      };
      this.#instances.set(placement.uniqueId, instance);
      this.#cell(instance.at[0], instance.at[1], true)!.add(instance);
      const known = this.#models.get(instance.model);
      const bounds = known && typeof known !== "string" ? known.collision?.bounds : undefined;
      if (bounds) this.#maxReach = Math.max(this.#maxReach, instance.scale * Math.max(Math.abs(bounds[0]), Math.abs(bounds[1]), Math.abs(bounds[3]), Math.abs(bounds[4]), Math.hypot(bounds[3] - bounds[0], bounds[4] - bounds[1])));
      let list = this.#byModel.get(instance.model);
      if (!list) this.#byModel.set(instance.model, (list = new Set()));
      list.add(instance);
      this.#load(model);
    }
  }

  /** The map's own doodads as they stand (the same object as long as one stands), and the models of theirs that something else draws, moving. */
  placements(): Furniture[] { return [...this.#instances.values()].map((instance) => instance as Instance & { light: undefined }); }
  moving: ReadonlySet<string> = new Set();

  /** The still doodads that furnish the buildings (WmoRenderer.furniture), in place of those before. */
  furnish(pieces: readonly Furniture[]): void {
    this.#furniture = new Map();
    for (const piece of pieces) {
      const model = m2Path(piece.model), key = model.toLowerCase();
      let list = this.#furniture.get(key);
      if (!list) this.#furniture.set(key, (list = new Set()));
      list.add({ model: key, matrix: piece.matrix, tile: "", at: piece.at, scale: piece.scale, light: piece.light });
      this.#load(model);
    }
  }

  /**
   * The placements whose collision mesh can reach a box (world space): their models are loaded and
   * their collision bounds, scaled, come within the box.
   */
  *#colliding(lo: readonly number[], hi: readonly number[]): Generator<{ instance: Instance; collision: M2Collision }> {
    // Only the grid cells the box, widened by the farthest reach of any collision mesh, touches.
    const reachMax = this.#maxReach;
    const [cx0, cy0] = [Math.floor((lo[0]! - reachMax) / CELL), Math.floor((lo[1]! - reachMax) / CELL)];
    const [cx1, cy1] = [Math.floor((hi[0]! + reachMax) / CELL), Math.floor((hi[1]! + reachMax) / CELL)];
    for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
      const cell = this.#grid.get(`${cx},${cy}`);
      if (!cell) continue;
      for (const instance of cell) {
      const model = this.#models.get(instance.model);
      if (!model || typeof model === "string" || !model.collision) continue;
      const b = model.collision.bounds;
      const reach = Math.max(Math.abs(b[0]), Math.abs(b[1]), Math.abs(b[3]), Math.abs(b[4]), Math.hypot(b[3] - b[0], b[4] - b[1])) * instance.scale;
      const [x, y, z] = instance.at;
      if (hi[0]! < x - reach || lo[0]! > x + reach || hi[1]! < y - reach || lo[1]! > y + reach) continue;
      if (hi[2]! < z + Math.min(b[2], -reach) || lo[2]! > z + Math.max(b[5] * instance.scale, reach)) continue;
      instance.inverse ??= invert(instance.matrix);
      if (!instance.inverse) continue;
      yield { instance, collision: model.collision };
      }
    }
  }

  /** Placements by grid cell of their position (CELL yards), for the collision queries. */
  readonly #grid = new Map<string, Set<Instance>>();
  /** How far any loaded collision mesh reaches from its placement (scaled), yards. */
  #maxReach = 0;

  #cell(x: number, y: number, create: boolean): Set<Instance> | undefined {
    const key = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
    let cell = this.#grid.get(key);
    if (!cell && create) this.#grid.set(key, (cell = new Set()));
    return cell;
  }

  /** Where a segment (world space) first meets a doodad's collision mesh, 0..1 of the way; undefined for none. */
  segment(from: readonly number[], to: readonly number[]): number | undefined {
    const lo = [0, 1, 2].map((i) => Math.min(from[i]!, to[i]!)), hi = [0, 1, 2].map((i) => Math.max(from[i]!, to[i]!));
    let best: number | undefined;
    for (const { instance, collision } of this.#colliding(lo, hi)) {
      const origin = transformPoint(instance.inverse!, from);
      const end = transformPoint(instance.inverse!, to);
      const t = segmentHit(collision.positions, collision.indices, undefined, origin, [end[0]! - origin[0]!, end[1]! - origin[1]!, end[2]! - origin[2]!]);
      if (t !== undefined && (best === undefined || t < best)) best = t;
    }
    return best;
  }

  /** Whether a segment passes through the box of a tall doodad (over `tall` yd, a tree with its crown, which has no collision). */
  hides(from: readonly number[], to: readonly number[], tall = 8): boolean {
    for (const instance of this.#instances.values()) {
      const model = this.#models.get(instance.model);
      if (!model || typeof model === "string") continue;
      const b = model.bounds;
      if ((b[5]! - b[2]!) * instance.scale < tall) continue;
      instance.inverse ??= invert(instance.matrix);
      if (!instance.inverse) continue;
      if (throughBox(transformPoint(instance.inverse, from), transformPoint(instance.inverse, to), b)) return true;
    }
    return false;
  }

  /** The highest doodad surface under a column between `top` and `bottom` (world z). */
  floorAt(x: number, y: number, top: number, bottom: number): number | undefined {
    const t = this.segment([x, y, top], [x, y, bottom]);
    return t === undefined ? undefined : top + (bottom - top) * t;
  }

  removeTile(tile: string): void {
    this.geometry++;
    for (const [id, instance] of this.#instances) {
      if (instance.tile !== tile) continue;
      this.#instances.delete(id);
      this.#cell(instance.at[0], instance.at[1], false)?.delete(instance);
      this.#byModel.get(instance.model)?.delete(instance);
    }
  }

  /** Placements drawn in the last frame. */
  drawn = 0;

  count(): { models: number; instances: number; drawn: number } {
    return { models: this.#models.size, instances: this.#instances.size, drawn: this.drawn };
  }

  #load(path: string): void {
    const key = path.toLowerCase();
    if (this.#models.has(key)) return;
    this.#models.set(key, "pending");
    void Promise.all([this.#read(path), this.#read(skinPath(path))]).then(([bytes, skin]) => {
      if (!bytes || !skin) throw new Error("not in the client");
      const model = parseM2(bytes, skin);
      for (const batch of model.batches) for (const { texture } of [batch, ...(batch.second ? [batch.second] : [])]) if (texture) this.#textures.request(texture, true);
      const gl = this.#gl;
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      const buffers: WebGLBuffer[] = [];
      const attribute = (name: string, data: ArrayBufferView, size: number) => {
        const at = gl.getAttribLocation(this.#program, name);
        const buffer = gl.createBuffer()!;
        buffers.push(buffer);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        if (at < 0) return;
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
      };
      attribute("aPos", model.positions, 3);
      attribute("aNormal", model.normals, 3);
      attribute("aUv", model.uvs, 2);
      attribute("aUv2", model.uvs2, 2);
      const index = gl.createBuffer()!;
      buffers.push(index);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, model.indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      const [ax, ay, az, bx, by, bz] = model.bounds;
      // Opaque and keyed batches first, then the blended ones.
      const skeleton = parseSkeleton(bytes), effects = parseM2Effects(bytes, skeleton.sequences);
      const batches = model.batches.map((batch) => ({ ...batch, tint: batchTint(effects, batch.color, batch.transparency, 0, 0, skeleton.globalSequences) })).sort((a, b) => Number(a.blendMode >= 2) - Number(b.blendMode >= 2));
      this.#models.set(key, {
        vao, buffers, batches, radius: Math.hypot(bx - ax, by - ay, bz - az) / 2, center: [(ax + bx) / 2, (ay + by) / 2, (az + bz) / 2],
        collision: (this.geometry++, parseM2Collision(bytes)), bounds: model.bounds,
      });
      // The farthest reach of this model's collision mesh at any of its placements widens the queries.
      const loaded = this.#models.get(key);
      const bounds = loaded && typeof loaded !== "string" ? loaded.collision?.bounds : undefined;
      if (bounds) {
        const reach = Math.max(Math.abs(bounds[0]), Math.abs(bounds[1]), Math.abs(bounds[3]), Math.abs(bounds[4]), Math.hypot(bounds[3] - bounds[0], bounds[4] - bounds[1]));
        for (const instance of this.#byModel.get(key) ?? []) this.#maxReach = Math.max(this.#maxReach, reach * instance.scale);
      }
    }).catch((error: unknown) => {
      this.#models.set(key, "failed");
      this.log(`M2 ${path}`, error);
    });
  }

  /** One batch with the model's VAO and matrix bound (skipped while its texture loads). */
  #draw(batch: TintedBatch): void {
    if (batch.tint[3]! <= 0.002) return;
    const gl = this.#gl;
    const u = this.#u;
    gl.uniform4fv(u["uTint"]!, batch.tint);
    const texture = batch.texture ? this.#textures.get(batch.texture) : undefined;
    const second = batch.second?.texture ? this.#textures.get(batch.second.texture) : undefined;
    if ((batch.texture && !texture) || (batch.second?.texture && !second)) return;
    bindStages(gl, u, this.#textures, batch, texture ?? this.#white, batch.second ? second ?? this.#white : undefined, IDENTITY3, IDENTITY3);
    gl.uniform1i(u["uBlend"]!, batch.blendMode);
    gl.uniform1i(u["uFlags"]!, batch.flags);
    bindMaterial(gl, batch.blendMode, batch.flags);
    gl.drawElements(gl.TRIANGLES, batch.count, gl.UNSIGNED_SHORT, batch.start * 2);
  }

  /** `queue`: the frame's shared list for blended batches (else they are sorted and drawn here). */
  render(viewProjection: Mat4, eye: readonly number[], lighting: Lighting, queue?: BlendedQueue): void {
    const gl = this.#gl;
    const u = this.#u;
    gl.useProgram(this.#program);
    gl.uniformMatrix4fv(u["uViewProj"]!, false, viewProjection);
    let lit: IndoorLight | undefined | null = null;
    const shine = (light: IndoorLight | undefined) => {
      if (light === lit) return;
      lit = light;
      gl.uniform3fv(u["uSunDir"]!, light ? INDOOR_LIGHT_DIRECTION : lighting.sunDir);
      gl.uniform3fv(u["uSunColor"]!, light ? light.direct : lighting.sunColor);
      gl.uniform3fv(u["uAmbient"]!, light ? light.ambient : lighting.ambient);
    };
    gl.uniform3fv(u["uFogColor"]!, lighting.fogColor);
    gl.uniform3fv(u["uEye"]!, eye as number[]);
    gl.uniform2fv(u["uFog"]!, lighting.fog);
    gl.uniform1f(u["uClipZ"]!, lighting.clipZ ?? 1e9);
    setStageCamera(gl, u, cameraAxes(viewProjection));
    gl.activeTexture(gl.TEXTURE0);
    gl.disable(gl.CULL_FACE);
    const far = lighting.fog[1];
    const planes = frustumPlanes(viewProjection);
    this.drawn = 0;
    const blended: BlendedDraw<{ vao: WebGLVertexArrayObject; matrix: Mat4; light: IndoorLight | undefined; batch: TintedBatch }>[] = [];
    for (const [key, instances] of [...[...this.#byModel].filter(([model]) => !this.moving.has(model)), ...this.#furniture]) {
      const model = this.#models.get(key);
      if (!model || typeof model === "string") continue;
      let bound = false;
      for (const instance of instances) {
      const m = instance.matrix;
      const [cx, cy, cz] = model.center;
      const x = m[0]! * cx + m[4]! * cy + m[8]! * cz + m[12]!, y = m[1]! * cx + m[5]! * cy + m[9]! * cz + m[13]!, z = m[2]! * cx + m[6]! * cy + m[10]! * cz + m[14]!;
      const radius = model.radius * instance.scale;
      const distance = Math.hypot(x - eye[0]!, y - eye[1]!, z - eye[2]!) - radius;
      if (distance > Math.min(far, 60 + radius * 30) || !sphereVisible(planes, x, y, z, radius)) continue;
      if (!bound) { gl.bindVertexArray(model.vao); bound = true; }
      this.drawn++;
      const light = (instance as Partial<Piece>).light;
      shine(light);
      gl.uniformMatrix4fv(u["uModel"]!, false, instance.matrix);
      const modelDistance = (x - eye[0]!) ** 2 + (y - eye[1]!) ** 2 + (z - eye[2]!) ** 2;
      model.batches.forEach((batch, index) => {
        if (batch.blendMode >= 2 && queue) {
          const { vao } = model, matrix = instance.matrix;
          queue.push(batch, index, modelDistance, batchDistance(batch, undefined, matrix, eye, viewProjection), () => {
            gl.useProgram(this.#program);
            gl.bindVertexArray(vao);
            shine(light);
            gl.uniformMatrix4fv(u["uModel"]!, false, matrix);
            this.#draw(batch);
          });
          return;
        }
        if (batch.blendMode >= 2) {
          blended.push({ batch, index, modelDistance, distance: batchDistance(batch, undefined, instance.matrix, eye, viewProjection), owner: { vao: model.vao, matrix: instance.matrix, light, batch } });
          return;
        }
        this.#draw(batch);
      });
      }
    }
    // The blended batches, back to front as the client orders them.
    blended.sort(compareBlended);
    let vao: WebGLVertexArrayObject | undefined, matrix: Mat4 | undefined;
    for (const draw of blended) {
      if (draw.owner.vao !== vao) { vao = draw.owner.vao; gl.bindVertexArray(vao); }
      if (draw.owner.matrix !== matrix) { matrix = draw.owner.matrix; gl.uniformMatrix4fv(u["uModel"]!, false, matrix); }
      shine(draw.owner.light);
      this.#draw(draw.owner.batch);
    }
    unbindStages(gl);
    unbindMaterial(gl);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.#gl;
    for (const model of this.#models.values()) {
      if (typeof model === "string") continue;
      gl.deleteVertexArray(model.vao);
      for (const buffer of model.buffers) gl.deleteBuffer(buffer);
    }
    this.#models.clear();
    this.#instances.clear();
    this.#byModel.clear();
    gl.deleteProgram(this.#program);
    gl.deleteTexture(this.#white);
  }
}
