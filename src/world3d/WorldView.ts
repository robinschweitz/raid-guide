// The 3D world around the character: the map's WDT, the ADT tiles within one tile of the character
// (3 × 3, loaded as it moves, dropped when two tiles away), the camera behind the character, drawn
// on the page's canvas before the interface.

import { GroundMarks, type GroundMark } from "./GroundMarks.ts";
import { STEP_SLACK, STEP_UP_HEIGHT } from "./Mover.ts";
import { Camera, CollisionArm, PIVOT_HEIGHT } from "./Camera.ts";
import { invert, lookAt, multiply, ortho, transformPoint, type Mat4 } from "./Matrix.ts";
import type { ModelEvent } from "./ModelEvents.ts";
import { adtPath, groundEffectAt, heightAt, parseAdt, parseWdt, tileOf, wdtPath, type Adt, type Wdt } from "./Adt.ts";
import { DEFAULT_LIGHTING, TerrainRenderer, type Lighting } from "./TerrainRenderer.ts";
import { WorldTextures } from "./WorldTextures.ts";
import { WmoRenderer, type Furniture } from "./WmoRenderer.ts";
import { M2Renderer } from "./M2Renderer.ts";
import { m2Path } from "./M2.ts";
import type { Swing, SwingTimes } from "./MeleeAnimation.ts";
import { UnitRenderer, type ItemLook, type Placed, type Seat } from "./UnitRenderer.ts";
import { ModelTables } from "../data/ModelTables.ts";
import { CharacterModels } from "../data/CharacterModels.ts";
import { LightTables, SLOT_DEATH, sunDirection, type OutdoorLight } from "../data/LightTables.ts";
import { SkyRenderer } from "./Sky.ts";
import { WaterRenderer } from "./WaterRenderer.ts";
import { ParticleRenderer } from "./Particles.ts";
import { SpellEffects } from "./SpellEffects.ts";
import { BlendedQueue } from "./BatchOrder.ts";
import { DeathEffect } from "./DeathEffect.ts";
import { ScreenFog, type ScreenFogDef } from "./ScreenFog.ts";
import { Portraits } from "./Portraits.ts";
import type { WorldObject } from "../world/WorldState.ts";
import type { ActiveBeam, ActiveKit, Missile } from "../world/SpellVisuals.ts";
import { unbindMaterial, unbindStages } from "./M2Material.ts";
import { trackState } from "./GlState.ts";

export interface WorldPositionLike { map: number; x: number; y: number; z: number; facing: number }

/** A screen effect on the player (ScreenEffect.dbc): the LightParams slot that holds under it, and its fog. */
export interface ScreenDef extends ScreenFogDef { light: number }

export interface WorldViewHost {
  readonly gl: WebGL2RenderingContext;
  read(path: string): Promise<Uint8Array | undefined>;
  /** Map.dbc's directory for a map id ("Azeroth"). */
  mapDirectory(map: number): string | undefined;
  log(message: string, error?: unknown): void;
  /** The units and game objects the server shows. */
  objects(): Iterable<WorldObject>;
  /** An item's display id from the item cache (asking the server when it has none yet). */
  itemDisplay(entry: number): number | undefined;
  /** The quest marker model over a unit's head, if it has one. */
  marker?(guid: bigint): string | undefined;
  /** An item's look from the client's Item.dbc (display, inventory type, sheath), asked for when unknown. */
  itemLook?(entry: number): ItemLook | undefined;
  /** The server's time of day in half minutes after midnight (Light.dbc's unit), once it is known. */
  halfMinutes(): number | undefined;
  /** What spells show now: the kits playing and the missiles in flight. */
  spellVisuals?(): { kits: readonly ActiveKit[]; missiles: readonly Missile[]; beams: readonly ActiveBeam[]; nextModel?(): string | undefined } | undefined;
  /** Whether the player is a released ghost (the ghost's light and grey world). */
  ghost?(): boolean;
  /** The screen effect on the player: its light (LightTables.at) and the fog at the edges of the picture. */
  screen?(): ScreenDef | undefined;
  /** The lights laid over the map's own now, and how far each has come (LightTables.at). */
  skies?(): readonly { light: number; weight: number }[];
  /** A unit's body alpha from its auras (a ghost's, stealth), 1 for none. */
  unitAlpha?(guid: bigint): number;
  /** The colour a spell lays on a unit's body, and how fast its body moves (SpellVisuals.tint, rate). */
  unitTint?(guid: bigint): readonly [number, number, number] | undefined;
  unitRate?(guid: bigint): number;
  /** The animation a casting unit plays (a spell kit's), if any. */
  kitAnimation?(guid: bigint): { id: number; since: number; loop: boolean } | undefined;
  /** An emote's animation (Emotes.dbc field 2). */
  emoteAnimation?(emote: number): number | undefined;
  /** A unit's swing began, with the moments of its animation (MeleeAnimation.ts). */
  /** A moment of a unit's animation that is heard (ModelEvents.ts); `ground`: what it stands on then (TerrainType.dbc). */
  modelEvent?(object: WorldObject, event: ModelEvent, ground: () => number | undefined): void;
  /** A sound a spell effect's model asks for. */
  effectSounded?(kit: ActiveKit, sound: number): void;
  swingBegan?(attacker: WorldObject, swing: Swing, times: SwingTimes, since: number): void;
  /** An animation's variant for a unit in the air (WorldTables.animationInTier). */
  animationInTier?(id: number, tier: number): readonly number[];
  /** What stands in for an animation a model lacks (WorldTables.animationFallbacks). */
  animationFallbacks?(id: number): readonly number[];
  /** Whether a unit auto attacks (its weapons drawn). */
  engaged?(guid: bigint): boolean;
  /** The weapons a unit drew last (UnitRenderer.weaponsDrawn). */
  weaponsDrawn?(guid: bigint): number | undefined;
  /** The seat a unit rides on a vehicle (UnitRenderer.seat). */
  seat?(object: WorldObject): Seat | undefined;
}

/** [I] How far over the cut the top view still sees units (yd): higher than any boss of the raid flies in his fight. */
const FLIGHT_ROOM = 60;

/** How far off the sky's model is brought (the camera sees 1000 yd). */
const SKY_REACH = 900;

/** How many models of the spells to come load at a time. */
const LOADING_AHEAD = 4;

export class WorldView {
  readonly camera = new Camera();
  readonly textures: WorldTextures;
  readonly #host: WorldViewHost;
  readonly #terrain: TerrainRenderer;
  readonly #wmos: WmoRenderer;
  readonly #doodads: M2Renderer;
  readonly #units: UnitRenderer;
  /** Goes up as terrain tiles arrive (with the buildings' and doodads' counters: UnitRenderer's ground cache). */
  #terrainGeometry = 0;
  #modelTables: ModelTables | undefined;
  #characterModels: CharacterModels | undefined;
  #lights: LightTables | undefined;
  readonly #sky: SkyRenderer;
  readonly #water: WaterRenderer;
  readonly #particles: ParticleRenderer;
  readonly #effects: SpellEffects;
  readonly #groundMarks: GroundMarks;
  #marksGeometry = -1;
  /** Our own marks on the floor (the training's rings and lines), drawn with the world. */
  marks: readonly GroundMark[] = [];
  /** The frame's blended M2 batches (BatchOrder.ts). */
  readonly #queue = new BlendedQueue();
  readonly #death: DeathEffect;
  /** Built when first asked for. */
  #screenFog: ScreenFog | undefined;
  readonly #portraits: Portraits;
  readonly #timings = new Map<string, number>();
  /** The light last drawn with (Light.dbc), for the sky; undefined until the tables are there. */
  outdoorLight: OutdoorLight | undefined;
  readonly #adts = new Map<string, Adt>();
  readonly #loading = new Set<string>();
  #map: { id: number; directory: string; wdt: Promise<Wdt | undefined> } | undefined;
  lighting: Lighting = DEFAULT_LIGHTING;
  /** Whether the camera comes in front of what lies between it and its target (off in the tactics editor's 3D view). */
  cameraCollision = true;
  /** Buildings, doodads and terrain above this height are not drawn (the tactics editor's 3D view cuts the ceiling away). */
  clipAbove: number | undefined;
  /** The character's position; the camera looks at it. */
  position: WorldPositionLike | undefined;

  constructor(host: WorldViewHost) {
    this.#host = host;
    trackState(host.gl);
    this.textures = new WorldTextures(host.gl, host.read);
    this.#terrain = new TerrainRenderer(host.gl, this.textures);
    this.#wmos = new WmoRenderer(host.gl, this.textures, host.read);
    this.#wmos.log = host.log;
    this.#doodads = new M2Renderer(host.gl, this.textures, host.read);
    this.#doodads.log = host.log;
    this.#units = new UnitRenderer(host.gl, this.textures, host.read, () => this.#modelTables, () => this.#characterModels);
    void CharacterModels.load(host.read).then((models) => { this.#characterModels = models; }, (error: unknown) => host.log("character tables", error));
    this.#units.log = host.log;
    this.#units.itemDisplay = (entry) => host.itemDisplay(entry);
    this.#units.itemLook = (entry) => host.itemLook?.(entry);
    this.#units.marker = (guid) => host.marker?.(guid);
    this.#units.kitAnimation = (guid) => host.kitAnimation?.(guid);
    this.#units.emoteAnimation = (emote) => host.emoteAnimation?.(emote);
    this.#units.modelEvent = (object, event) => host.modelEvent?.(object, event, () => { const at = this.#units.unitFrame(object.guid)?.matrix; return at && this.groundKind(at[12]!, at[13]!, at[14]!); });
    this.#units.swingBegan = (...swing) => host.swingBegan?.(...swing);
    this.#units.animationInTier = (id, tier) => host.animationInTier?.(id, tier) ?? [];
    this.#units.animationFallbacks = (id) => host.animationFallbacks?.(id) ?? [];
    this.#units.engaged = (guid) => host.engaged?.(guid) ?? false;
    this.#units.weaponsDrawn = (guid) => host.weaponsDrawn?.(guid);
    this.#units.seat = (object) => host.seat?.(object);
    this.#particles = new ParticleRenderer(host.gl, this.textures);
    this.#effects = new SpellEffects(this.#units, this.#particles);
    this.#effects.sounded = (kit, sound) => host.effectSounded?.(kit, sound);
    this.#death = new DeathEffect(host.gl);
    this.#portraits = new Portraits(host.gl, this.#units);
    this.#units.unitAlpha = (guid) => host.unitAlpha?.(guid) ?? 1;
    this.#units.unitTint = (guid) => host.unitTint?.(guid);
    this.#units.unitRate = (guid) => host.unitRate?.(guid) ?? 1;
    this.#units.floor = (x, y, z) => this.groundAt(x, y, z);
    this.#units.figureLight = (x, y, z) => this.#wmos.figureLight(x, y, z);
    this.#units.groundVersion = () => this.#terrainGeometry + this.#wmos.geometry + this.#doodads.geometry;
    this.#units.waterLevel = (x, y) => this.#water.levelAt(x, y);
    this.#sky = new SkyRenderer(host.gl);
    this.#groundMarks = new GroundMarks(host.gl, (x, y, z) => this.groundAt(x, y, z));
    this.#water = new WaterRenderer(host.gl, this.textures, host.read, (message, error) => host.log(message, error));
    void LightTables.load(host.read).then((tables) => { this.#lights = tables; }, (error: unknown) => host.log("light tables", error));
    void ModelTables.load(host.read).then((tables) => { this.#modelTables = tables; }, (error: unknown) => host.log("model tables", error));
  }

  /** The character is here (login, movement, teleport): the camera follows; tiles load around it. */
  place(position: WorldPositionLike, faceCamera = false): void {
    const changedMap = this.position?.map !== position.map;
    this.position = { ...position };
    this.camera.target = [position.x, position.y, position.z];
    if (faceCamera || changedMap) this.camera.yaw = position.facing;
    if (changedMap) this.#enterMap(position.map);
    this.#loadAround(position.x, position.y);
  }

  /**
   * The ground under a column for a body at height `z`: the highest of the terrain and the buildings'
   * walkable faces no more than a step (2 yards) above it, so stairs are climbed and roofs above stay
   * roofs. Undefined where nothing is loaded.
   */
  groundAt(x: number, y: number, z?: number): number | undefined {
    const { tileX, tileY } = tileOf(x, y);
    const adt = this.#adts.get(`${tileX}_${tileY}`);
    const terrain = adt ? heightAt(adt, x, y) : undefined;
    if (z === undefined) return terrain;
    // The highest floor the body can step onto: at most its step height above the feet.
    const top = z + STEP_UP_HEIGHT + STEP_SLACK;
    const building = this.#wmos.floorAt(x, y, top, z - 40);
    // Doodads carry the body too where they have a collision mesh (steps, bridges, crates).
    const doodad = this.#doodads.floorAt(x, y, top, z - 4);
    const candidates = [terrain, building, doodad].filter((each): each is number => each !== undefined && each <= top);
    return candidates.length > 0 ? Math.max(...candidates) : terrain;
  }

  /** What the ground under a body at height `z` is (TerrainType.dbc id): the building's floor, else the terrain. */
  groundKind(x: number, y: number, z: number): number | undefined {
    const { tileX, tileY } = tileOf(x, y), adt = this.#adts.get(`${tileX}_${tileY}`), terrain = adt && heightAt(adt, x, y), floor = this.#wmos.floorAt(x, y, z + 1, z - 40);
    if (floor !== undefined && (terrain === undefined || terrain > z + 1 || floor >= terrain)) return this.#wmos.groundKind(x, y, z);
    const effect = adt && groundEffectAt(adt, x, y);
    return effect === undefined ? undefined : this.groundEffect(effect);
  }
  /** GroundEffectTexture.dbc's kind of ground (set by the page, which reads the table with the sounds'). */
  groundEffect: (id: number) => number | undefined = () => undefined;

  #enterMap(id: number): void {
    for (const key of this.#terrain.keys()) { this.#terrain.remove(key); this.#wmos.removeTile(key); this.#doodads.removeTile(key); this.#water.removeTile(key); }
    this.#adts.clear();
    const directory = this.#host.mapDirectory(id);
    if (!directory) {
      this.#host.log(`map ${id} has no directory in Map.dbc`);
      this.#map = undefined;
      return;
    }
    this.#map = {
      id, directory,
      wdt: this.#host.read(wdtPath(directory)).then((bytes) => (bytes ? parseWdt(bytes) : undefined)),
    };
  }

  #loadAround(x: number, y: number): void {
    const map = this.#map;
    if (!map) return;
    const { tileX, tileY } = tileOf(x, y);
    for (const key of this.#terrain.keys()) {
      const [kx, ky] = key.split("_").map(Number);
      if (Math.abs(kx! - tileX) > 2 || Math.abs(ky! - tileY) > 2) {
        this.#terrain.remove(key);
        this.#wmos.removeTile(key);
        this.#doodads.removeTile(key);
        this.#water.removeTile(key);
        this.#adts.delete(key);
      }
    }
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const tx = tileX + dx, ty = tileY + dy;
        const key = `${tx}_${ty}`;
        if (tx < 0 || ty < 0 || tx > 63 || ty > 63 || this.#adts.has(key) || this.#loading.has(key)) continue;
        this.#loading.add(key);
        void map.wdt.then(async (wdt) => {
          if (!wdt || !wdt.tiles[ty * 64 + tx]) return;
          const bytes = await this.#host.read(adtPath(map.directory, tx, ty));
          if (!bytes || this.#map !== map) return;
          const adt = parseAdt(bytes, wdt.flags);
          this.#adts.set(key, adt);
          this.#terrainGeometry++;
          this.#terrain.add(key, adt);
          // MODF flag 0x1: a destructible building (Wintergrasp's walls, the Lich King's platform). The server's game object
          // stands there and changes its model, so the map's own copy is not drawn (setBuildings).
          this.#wmos.addTile(key, adt.wmos.filter((w) => !(w.flags & 0x1)));
          this.#doodads.addTile(key, adt.doodads);
          this.#water.addTile(key, adt.liquids, (x, y) => heightAt(adt, x, y));
        }).catch((error: unknown) => this.#host.log(`tile ${key}`, error)).finally(() => this.#loading.delete(key));
      }
    }
  }

  /** Where a segment first meets a building (0..1 of its length), for walls and the camera. */
  /** Where the camera sat in the last frame, after collision (checks read it). */
  cameraSeated = 0;
  /** The camera's distance after collision (the zoom kept apart), and when it was last stepped. */
  readonly #arm = new CollisionArm();
  #armAt: number | undefined;

  /**
   * Where a segment first goes under the terrain, as a fraction 0..1 of the way (marched in half
   * yards and refined by halving, as groundPoint does); undefined when it stays above it.
   */
  #terrainSegment(from: readonly number[], to: readonly number[]): number | undefined {
    const length = Math.hypot(to[0]! - from[0]!, to[1]! - from[1]!, to[2]! - from[2]!);
    if (length === 0) return undefined;
    const below = (t: number) => {
      const x = from[0]! + (to[0]! - from[0]!) * t, y = from[1]! + (to[1]! - from[1]!) * t, z = from[2]! + (to[2]! - from[2]!) * t;
      const ground = this.groundAt(x, y);
      return ground !== undefined && z <= ground;
    };
    if (below(0)) return undefined;
    const step = 0.5 / length;
    for (let t = step; t < 1 + step; t += step) {
      const at = Math.min(1, t);
      if (!below(at)) continue;
      let lo = at - step, hi = at;
      for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2; if (below(mid)) hi = mid; else lo = mid; }
      return Math.max(0, lo);
    }
    return undefined;
  }

  /** Changes when what may hide the room does. */
  get hidingVersion(): number { return this.geometryVersion * 100 + this.#units.tallObjects(); }

  /** Whether something drawn hides one point from another above it: a wall below the cut (clipAbove), a doodad's mesh or a tree's crown. */
  hidden(from: readonly number[], to: readonly number[]): boolean {
    const t = this.blocked(from, to);
    if (t !== undefined && from[2]! + (to[2]! - from[2]!) * t < (this.clipAbove ?? Infinity)) return true;
    return this.#doodads.hides(from, to) || this.#units.hides(from, to);
  }

  blocked(from: readonly number[], to: readonly number[]): number | undefined {
    const building = this.#wmos.segment(from, to);
    const doodad = this.#doodads.segment(from, to);
    return building === undefined ? doodad : doodad === undefined ? building : Math.min(building, doodad);
  }

  /**
   * The unit under a point of the screen (interface units: the 768-high space, origin bottom left),
   * by a ray from the camera through it; `skip` is the player's own GUID.
   */
  pick(x: number, y: number, screenWidth: number, skip: bigint | undefined): bigint | undefined {
    const inverse = invert(this.drawnViewProjection(screenWidth / 768));
    if (!inverse) return undefined;
    const ndc = [(x / screenWidth) * 2 - 1, (y / 768) * 2 - 1];
    const near = transformPoint(inverse, [ndc[0]!, ndc[1]!, -1]);
    const far = transformPoint(inverse, [ndc[0]!, ndc[1]!, 1]);
    const d = [far[0]! - near[0]!, far[1]! - near[1]!, far[2]! - near[2]!];
    const length = Math.hypot(d[0]!, d[1]!, d[2]!) || 1;
    return this.#units.pick(near, d.map((v) => v / length), skip);
  }

  /**
   * The ground point under a point of the screen (a ground-targeted spell's spot): the camera's ray
   * against the buildings and doodads (their segment test) and the terrain (marched in half yards
   * and refined by halving), whichever it meets first, within `reach` yards. Undefined over nothing.
   */
  groundPoint(x: number, y: number, screenWidth: number, reach = 150): [number, number, number] | undefined {
    const inverse = invert(this.drawnViewProjection(screenWidth / 768));
    if (!inverse) return undefined;
    const ndc = [(x / screenWidth) * 2 - 1, (y / 768) * 2 - 1];
    const near = transformPoint(inverse, [ndc[0]!, ndc[1]!, -1]);
    const far = transformPoint(inverse, [ndc[0]!, ndc[1]!, 1]);
    const d = [far[0]! - near[0]!, far[1]! - near[1]!, far[2]! - near[2]!];
    const length = Math.hypot(d[0]!, d[1]!, d[2]!) || 1;
    const dir = d.map((v) => v / length);
    const at = (t: number) => [near[0]! + dir[0]! * t, near[1]! + dir[1]! * t, near[2]! + dir[2]! * t];
    const end = at(reach);
    const hit = this.blocked(near, end);
    let limit = hit === undefined ? reach : hit * reach;
    // The terrain: the first step whose point is below the ground.
    const below = (t: number) => { const p = at(t); const ground = this.groundAt(p[0]!, p[1]!); return ground !== undefined && p[2]! <= ground; };
    for (let t = 0.5; t <= limit; t += 0.5) {
      if (!below(t)) continue;
      let lo = t - 0.5, hi = t;
      for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (below(mid)) hi = mid; else lo = mid; }
      limit = hi;
      break;
    }
    if (hit === undefined && limit === reach) return undefined;
    const p = at(limit);
    return [p[0]!, p[1]!, p[2]!];
  }

  /** A world point on the screen, in interface units (undefined behind the camera). */
  /** A unit swung in melee: its attack animation plays, and what comes of it at the victim. */
  swing(guid: bigint, swing?: Swing): void {
    this.#units.swing(guid, swing);
  }

  /** The units drawn last frame, with where they stand and the top of their model. */
  placedUnits(): ReadonlyMap<WorldObject, Placed> {
    return this.#units.placed();
  }

  /** A unit's portrait texture (SetPortraitTexture), once drawn; asking keeps it drawn. */
  portrait(guid: bigint): WebGLTexture | undefined {
    return this.#portraits.texture(guid);
  }

  /** Where a unit's attachment point was last frame (world x, y, z), for checks. */
  attachmentPoint(guid: bigint, id: number): [number, number, number] | undefined {
    const m = this.#units.attachmentMatrix(guid, id);
    return m && [m[12]!, m[13]!, m[14]!];
  }

  project(point: readonly number[], screenWidth: number): { x: number; y: number } | undefined {
    // Through the camera as the last frame drew it: at its distance after collision, not the zoom.
    const m = this.drawnViewProjection(screenWidth / 768);
    const w = m[3]! * point[0]! + m[7]! * point[1]! + m[11]! * point[2]! + m[15]!;
    if (w <= 0) return undefined;
    const p = transformPoint(m, point);
    return { x: (p[0]! + 1) / 2 * screenWidth, y: (p[1]! + 1) / 2 * 768 };
  }

  /**
   * The view-projection matrix as the last frame drew it: the camera at its distance after collision, not the zoom's. What lies under a point
   * of the screen (pick, groundPoint) is read in it: from the zoom's place, inside a wall, every ray ended at the wall's back (the ground
   * circle sat at the camera, 19 Dec 2026).
   */
  drawnViewProjection(aspect: number): Mat4 {
    const wanted = this.camera.distance;
    if (this.cameraSeated > 0) this.camera.distance = this.cameraSeated;
    const m = this.camera.viewProjection(aspect);
    this.camera.distance = wanted;
    return m;
  }

  /** Clears the canvas and draws the world; the interface draws over it. */
  render(width: number, height: number): void {
    const gl = this.#host.gl;
    this.#portraits.update(this.#host.objects(), (object) => this.#units.lookSignature(object), width, height);
    gl.viewport(0, 0, width, height);
    this.#updateLight();
    const [r, g, b] = this.lighting.fogColor;
    gl.clearColor(r, g, b, 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!this.position) return;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
    gl.disable(gl.BLEND);
    // The camera comes in front of what lies between it and the character (a little short of it):
    // the ray to the eye and to the corners of a box around it as wide as the near plane and a margin,
    // so no wall beside the line cuts into the view (the client's own trace is a bare ray). It meets
    // buildings (less their MOPY NOCAMCOLLIDE faces), doodads and game objects with a collision mesh,
    // and the terrain. A hit pulls it in at once; it goes back out over two seconds (CollisionArm).
    const pivot = [this.camera.target[0], this.camera.target[1], this.camera.target[2] + PIVOT_HEIGHT];
    const wanted = this.camera.distance;
    const now = performance.now();
    const seconds = this.#armAt === undefined ? 0 : Math.min(0.25, (now - this.#armAt) / 1000);
    this.#armAt = now;
    if (wanted > 0 && this.cameraCollision) {
      const eyeAt = this.camera.eye();
      const forward = [eyeAt[0]! - pivot[0]!, eyeAt[1]! - pivot[1]!, eyeAt[2]! - pivot[2]!];
      const length = Math.hypot(forward[0]!, forward[1]!, forward[2]!) || 1;
      const side = [-forward[1]! / length, forward[0]! / length, 0];
      const margin = 0.35;
      let hit: number | undefined;
      for (const [s, up] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const end = [eyeAt[0]! + side[0]! * s * margin, eyeAt[1]! + side[1]! * s * margin, eyeAt[2]! + up * margin * 0.7];
        const building = this.#wmos.segment(pivot, end, true);
        const doodad = this.#doodads.segment(pivot, end);
        const object = this.#units.segment(pivot, end);
        const ground = this.#terrainSegment(pivot, end);
        for (const t of [building, doodad, object, ground]) if (t !== undefined && (hit === undefined || t < hit)) hit = t;
      }
      const open = hit === undefined ? wanted : Math.max(0.3, wanted * hit - 0.3);
      this.camera.distance = this.#arm.step(open, wanted, seconds);
    }
    this.cameraSeated = this.camera.distance;
    const viewProjection = this.camera.viewProjection(width / height);
    const eye = this.camera.eye();
    const viewMatrix = this.camera.view();
    this.camera.distance = wanted;
    const inverse = this.outdoorLight ? invert(viewProjection) : undefined;
    if (inverse && this.outdoorLight) {
      this.#sky.render(inverse, this.outdoorLight);
      gl.enable(gl.DEPTH_TEST);
      if (this.outdoorLight.skybox) {
        this.#units.drawSky(m2Path(this.outdoorLight.skybox), viewProjection, eye, this.lighting, SKY_REACH);
        unbindMaterial(gl);
        gl.clear(gl.DEPTH_BUFFER_BIT);
      }
    }
    // CPU time per part (submitting draws, culling, animation), averaged: the agent's `state` shows it.
    let mark = performance.now();
    const time = (part: string) => {
      const now = performance.now();
      this.#timings.set(part, (this.#timings.get(part) ?? now - mark) * 0.9 + (now - mark) * 0.1);
      mark = now;
    };
    // The world without what lies above the cut (if any); units are never cut.
    const world = this.clipAbove === undefined ? this.lighting : { ...this.lighting, clipZ: this.clipAbove };
    this.#terrain.render(viewProjection, eye, world);
    time("terrain");
    this.#wmos.render(viewProjection, eye, world);
    time("wmos");
    this.#furnish();
    // The M2s' blended batches (doodads, units, held items, effect models) go into one list, drawn
    // after all their opaque batches, back to front (BatchOrder.ts), before the particles.
    const queue = this.#queue;
    this.#doodads.render(viewProjection, eye, world, queue);
    time("doodads");
    this.#units.queue = queue;
    this.#units.render(this.#host.objects(), viewProjection, eye, this.lighting);
    // The marks on the floor, under the units and walls just drawn (before the blended batches).
    const geometry = this.#terrainGeometry + this.#wmos.geometry + this.#doodads.geometry;
    if (geometry !== this.#marksGeometry) { this.#marksGeometry = geometry; this.#groundMarks.invalidate(); }
    this.#groundMarks.render(viewProjection, this.marks);
    time("units");
    let flushed = false;
    const flush = () => {
      if (flushed) return;
      flushed = true;
      queue.flush();
      unbindStages(gl);
      unbindMaterial(gl);
      gl.bindVertexArray(null);
      time("blended");
    };
    const visuals = this.#host.spellVisuals?.();
    this.#loadAhead(visuals?.nextModel?.bind(visuals));
    if (visuals || this.#lively.length > 0) {
      const clip = this.clipAbove;
      this.#effects.render(visuals?.kits ?? [], visuals?.missiles ?? [], visuals?.beams ?? [], {
        viewProjection, right: [viewMatrix[0]!, viewMatrix[4]!, viewMatrix[8]!], up: [viewMatrix[1]!, viewMatrix[5]!, viewMatrix[9]!], eye,
      }, flush, clip === undefined ? this.#lively : this.#lively.filter((piece) => piece.at[2] < clip));
      gl.enable(gl.DEPTH_TEST);
      time("effects");
    }
    flush();
    this.#units.queue = undefined;
    this.#water.render(viewProjection, eye, this.lighting, this.outdoorLight, performance.now());
    time("water");
    if (this.#host.ghost?.()) {
      this.#death.apply(width, height);
      time("death");
    }
    const screen = this.#host.screen?.();
    if (screen) {
      (this.#screenFog ??= new ScreenFog(gl)).apply(screen, width, height, performance.now());
      time("screen");
    } else this.#screenFog?.rest();
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
  }

  /**
   * The world from straight above in an orthographic view, for the tactics editor's map: the area
   * `center` ± `halfX` yards along world x (up the screen) and ± `halfY` along world y (+y to the
   * left), as the game's map shows it. Nothing above `top` is drawn (the near plane lies there), so a
   * room's ceiling is cut away and its floor shows; `depth` yards below it are drawn. No sky; the host
   * gives what stands about (doors, ground effects) but not the units, which the editor draws over it. Fog is off, so the far corners stay clear.
   */
  renderTopDown(width: number, height: number, center: { x: number; y: number }, halfX: number, halfY: number, top: number, depth = 80): void {
    const gl = this.#host.gl;
    gl.viewport(0, 0, width, height);
    this.#updateLight();
    const lighting: Lighting = { ...this.lighting, fog: [1e5, 1e6] };
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!this.position) return;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
    gl.disable(gl.BLEND);
    // Looking down -z with world +x up the screen: the screen's right is world -y.
    // The room is cut open at `top`; who flies above that is still seen whole (Valithria hovers 19 yd up in the dream).
    const eye = [center.x, center.y, top + FLIGHT_ROOM];
    const viewMatrix = lookAt(eye, [center.x, center.y, eye[2]! - 1], [1, 0, 0]);
    const viewProjection = multiply(ortho(-halfY, halfY, -halfX, halfX, 0, depth + FLIGHT_ROOM), viewMatrix);
    const world = { ...lighting, clipZ: top };
    this.#terrain.render(viewProjection, eye, world);
    this.#wmos.render(viewProjection, eye, world);
    const queue = this.#queue;
    this.#doodads.render(viewProjection, eye, world, queue);
    this.#units.queue = queue;
    this.#units.render(this.#host.objects(), viewProjection, eye, lighting);
    let flushed = false;
    const flush = () => {
      if (flushed) return;
      flushed = true;
      queue.flush();
      unbindStages(gl);
      unbindMaterial(gl);
      gl.bindVertexArray(null);
    };
    const visuals = this.#host.spellVisuals?.();
    if (visuals || this.#lively.length > 0) {
      this.#effects.render(visuals?.kits ?? [], visuals?.missiles ?? [], visuals?.beams ?? [], {
        viewProjection, right: [viewMatrix[0]!, viewMatrix[4]!, viewMatrix[8]!], up: [viewMatrix[1]!, viewMatrix[5]!, viewMatrix[9]!], eye,
      }, flush, this.#lively.filter((piece) => piece.at[2] < top));
      gl.enable(gl.DEPTH_TEST);
    }
    flush();
    this.#units.queue = undefined;
    this.#water.render(viewProjection, eye, lighting, this.outdoorLight, performance.now());
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
  }

  /** The buildings' furniture and the map's doodads that move or burn; the still ones are M2Renderer's. */
  #lively: Furniture[] = [];
  #furnished = -1;
  #sorting: Furniture[] = [];
  #planted = -1;
  #outside: Furniture[] = [];
  #inside: Furniture[] = [];

  /** Sorts the furniture once its buildings stand and its models are read. */
  #furnish(): void {
    this.#furnishBuildings();
    // The map's own doodads: the trees that sway, lamps and fires outdoors.
    if (this.#planted === this.#doodads.geometry) return;
    const planted = this.#doodads.geometry, pieces = this.#doodads.placements(), names = new Set(pieces.map((piece) => piece.model));
    const moving = new Map([...names].map((model) => [model, this.#units.lively(model)]));
    if ([...moving.values()].includes(undefined)) return;
    this.#planted = planted;
    this.#doodads.moving = new Set([...names].filter((model) => moving.get(model)));
    this.#outside = pieces.filter((piece) => moving.get(piece.model));
    this.#lively = [...this.#inside, ...this.#outside];
  }

  #furnishBuildings(): void {
    if (this.#furnished !== this.#wmos.geometry) {
      this.#furnished = this.#wmos.geometry;
      this.#sorting = this.#wmos.furniture().map((piece) => ({ ...piece, model: m2Path(piece.model) }));
    }
    if (this.#sorting.length === 0) return;
    const models = new Map([...new Set(this.#sorting.map((piece) => piece.model))].map((model) => [model, this.#units.lively(model)]));
    if ([...models.values()].includes(undefined)) return;
    this.#inside = this.#sorting.filter((piece) => models.get(piece.model));
    this.#lively = [...this.#inside, ...this.#outside];
    this.#doodads.furnish(this.#sorting.filter((piece) => !models.get(piece.model)));
    this.#sorting = [];
  }

  /** Buildings a fight puts into the map (RoomDef.buildings): they stay whatever tiles come and go. */
  setBuildings(buildings: readonly { model: string; pos: readonly [number, number, number]; facing: number }[]): void {
    this.#wmos.removeTile("room");
    this.#wmos.addTile("room", buildings.map((b, i) => ({
      // placementMatrix turns by the file's rotation plus 180°.
      model: b.model, position: [...b.pos], rotation: [0, (b.facing * 180) / Math.PI - 180, 0], uniqueId: -1 - i, scale: 1, flags: 0, doodadSet: 0,
    })));
  }

  /** The effect models of the spells to come that are loading now. */
  #coming: string[] = [];

  /** Loads the models of what will be cast, a few at a time, so that the first of each is seen. */
  #loadAhead(next: (() => string | undefined) | undefined): void {
    if (!next) return;
    this.#coming = this.#coming.filter((model) => this.#units.lively(model) === undefined);
    while (this.#coming.length < LOADING_AHEAD) {
      const model = next();
      if (model === undefined) return;
      this.#units.effectModel(model);
      this.#coming.push(model);
    }
  }

  /** Buildings the fight may put there later (the broken platform): loaded ahead. */
  preloadBuildings(models: readonly string[]): void { this.#wmos.preload(models); }

  /** Goes up as terrain tiles, buildings and doodads arrive (a top-down view redraws then). */
  get geometryVersion(): number { return this.#terrainGeometry + this.#wmos.geometry + this.#doodads.geometry; }

  /** What is loaded, for checks. */
  stats(): { tiles: string[]; wmos: ReturnType<WmoRenderer["count"]>; doodads: ReturnType<M2Renderer["count"]>; units: number; blended: number; effects: { models: number; particles: number; trails: number }; water: ReturnType<WaterRenderer["count"]>; missingTextures: number; cpuMs: Record<string, number> } {
    return {
      tiles: this.#terrain.keys(), wmos: this.#wmos.count(), doodads: this.#doodads.count(), units: this.#units.drawn, blended: this.#queue.drawn, effects: this.#effects.drawn, water: this.#water.count(), missingTextures: this.textures.missing.size,
      cpuMs: Object.fromEntries([...this.#timings].map(([part, ms]) => [part, Math.round(ms * 100) / 100])),
    };
  }

  /**
   * The client's light at the character's place and the server's time of day (Light.dbc): the sun
   * and ambient colours, fog colour and distances, and the sun's direction from the DayNight table.
   */
  #updateLight(): void {
    const at = this.position;
    const time = this.#host.halfMinutes();
    const light = at && time !== undefined ? this.#lights?.at(at.map, at.x, at.y, at.z, time, this.#host.ghost?.() ? SLOT_DEATH : this.#host.screen?.()?.light ?? 0, this.#host.skies?.()) : undefined;
    this.outdoorLight = light;
    if (!light) return;
    this.lighting = {
      sunDir: sunDirection(time!), sunColor: light.direct, ambient: light.ambient, fogColor: light.fogColor,
      fog: [light.fogStart, light.fogEnd],
    };
  }

  dispose(): void {
    this.#sky.dispose();
    this.#water.dispose();
    this.#terrain.dispose();
    this.#wmos.dispose();
    this.#doodads.dispose();
    this.#units.dispose();
    this.#particles.dispose();
    this.#groundMarks.dispose();
    this.#death.dispose();
    this.#screenFog?.dispose();
    this.#portraits.dispose();
    this.textures.dispose();
    this.#adts.clear();
  }
}
