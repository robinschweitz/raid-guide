// The tactics editor's one WebGL canvas and its WorldView (spec §4.1), in two modes:
// - "top": Lord Marrowgar's hall from straight above under the 2D map (WorldView.renderTopDown), the
//   ceiling cut 10 yd above the floor; redrawn when the 2D map's view or the loaded hall changes, and
//   twice a second for textures arriving;
// - "3d": the recorded run in perspective (WorldView.render) with the units from FrameObjects, their
//   spell effects from FrameVisuals and the ground marks the 3D view gives it, drawn every animation frame.
// One draw loop; a mode switch draws the other picture at once.

import type { Ground } from "../engine/grounds.ts";
import { WorldTables } from "../data/WorldTables.ts";
import { WorldView, type ScreenDef } from "../world3d/WorldView.ts";
import type { GroundMark } from "../world3d/GroundMarks.ts";
import { FrameObjects } from "./FrameObjects.ts";
import type { BossModule, Mark, RealmDef, RoomDef } from "../engine/boss.ts";
import { Props } from "../training/props.ts";
import { GUID_BASE } from "../training/unitObject.ts";
import { Gestures } from "../training/gestures.ts";
import { enterRoom, foreignTo, musicAt, playSounds, voices } from "../training/soundscape.ts";
import { Sounds } from "../world/Sounds.ts";
import { sharedVolumes } from "../training/Mixer.ts";
import { WebOutput } from "../world/WebOutput.ts";
import { SoundTables } from "../data/SoundTables.ts";
import { firstSeat } from "../training/seats.ts";
import { FrameVisuals } from "./FrameVisuals.ts";
import type { SpellRecordLike } from "../training/Visuals.ts";
import { bakeField } from "./groundBake.ts";
import type { HeightFieldBox } from "../engine/heightField.ts";

/** What the 2D map shows: its centre (world yards), canvas pixels per yard and its size in pixels. */
export interface MapView { center: { x: number; y: number }; scale: number; width: number; height: number }

export interface ItemRecord { display: number; inventoryType: number; sheath: number; itemClass: number; subclass: number; material?: number; soundSubclass?: number }


export class WorldMap {
  readonly canvas: HTMLCanvasElement;
  readonly view: WorldView;
  readonly units = new FrameObjects();
  readonly props = new Props();
  readonly visuals: FrameVisuals;
  /** What the 3D view sounds like while the timeline plays (world/Sounds.ts); none if the client's tables could not be read. */
  sounds: Sounds | undefined;
  readonly #middle: { x: number; y: number };
  /** The place shown (BossModule.realms) and its middle: the boss's spot, or somewhere else on the map. */
  #realm: RealmDef | undefined;
  #spot: { x: number; y: number };
  /** The boss's room: map, floor, the height the floor is searched from, the cut heights. */
  readonly room: RoomDef;
  #mode: "top" | "3d" = "top";
  /** The screen effect of the place shown (RealmDef.screen): Map3D sets it. */
  screen: ScreenDef | undefined;
  /** The fight's lights over the map's own at the moment shown: Map3D sets them. */
  skies: readonly { light: number; weight: number }[] = [];
  #top: MapView | undefined;
  #drawn = "";
  #lastDraw = 0;
  #closed = false;
  readonly #closing = new AbortController();
  #sound = true;
  /** Called after each 3D frame is drawn (the 3D view's overlay follows the camera). */
  afterDraw: (() => void) | undefined;

  private constructor(canvas: HTMLCanvasElement, view: WorldView, visuals: FrameVisuals, middle: { x: number; y: number }, room: RoomDef) {
    this.canvas = canvas;
    this.view = view;
    this.visuals = visuals;
    this.room = room;
    this.#middle = middle;
    this.#spot = middle;
    const ground = (x: number, y: number): number => view.groundAt(x, y, this.probe) ?? this.#realm?.at?.z ?? room.floor;
    visuals.ground = ground;
    this.units.ground = ground;
    // Tiles, buildings and doodads load around the boss's spot (the room fits in the tiles around it).
    view.place({ map: room.map, x: middle.x, y: middle.y, z: room.floor, facing: 0 });
    if (room.buildings) view.setBuildings(room.buildings);
    view.preloadBuildings((room.objects ?? []).flatMap((o) => (o.model === undefined ? [] : [o.model])));
    if (import.meta.env.DEV) Object.assign(window, { tacticsWorld: this, tacticsBake: (boss: string, box: HeightFieldBox) => this.#bake(boss, box) });
    const tick = (now: number) => { if (this.#closed) return; this.#draw(now); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }

  /**
   * Dev builds: bakes a boss room's floor from the map (src/tactics/groundBake.ts) into
   * src/engine/bosses/<boss>/ground.json, once the geometry around the box's middle has stopped loading.
   * The view is left at the box; reload the page afterwards.
   */
  async #bake(boss: string, box: HeightFieldBox): Promise<{ cells: number; chars: number; ms: number }> {
    const view = this.view;
    view.place({ map: box.map, x: box.x0 + (box.nx * box.step) / 2, y: box.y0 + (box.ny * box.step) / 2, z: box.zHigh, facing: 0 });
    for (let last = -1, still = 0; still < 3;) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      still = view.geometryVersion === last ? still + 1 : 0;
      last = view.geometryVersion;
    }
    const t0 = performance.now();
    const data = bakeField((x, y, z) => view.groundAt(x, y, z), box);
    const ms = Math.round(performance.now() - t0);
    const response = await fetch(`/__ground/${boss}`, { method: "POST", body: JSON.stringify(data) });
    if (!response.ok) throw new Error(`the ground store: ${response.status} ${await response.text()}`);
    return { cells: box.nx * box.ny, chars: data.runs.length, ms };
  }

  static async load(canvas: HTMLCanvasElement, read: (path: string) => Promise<Uint8Array | undefined>, locale: Parameters<typeof WorldTables.load>[0],
    middle: { x: number; y: number }, module: BossModule, items: ReadonlyMap<number, ItemRecord>, fetchSpells: (ids: number[]) => Promise<SpellRecordLike[]>,
    log: (message: string, error?: unknown) => void): Promise<WorldMap> {
    const gl = canvas.getContext("webgl2", { antialias: true, premultipliedAlpha: false });
    if (!gl) throw new Error("no WebGL2");
    const tables = await WorldTables.load(locale, read);
    let map: WorldMap | undefined;
    const visuals = new FrameVisuals(read, fetchSpells, log);
    const gestures = new Gestures((emote) => tables.emoteAnimation(emote));
    const entryOf = (id: number) => module.units[map?.units.kindOf(id) ?? ""]?.entry, guid = (id: number) => GUID_BASE + BigInt(id);
    visuals.gestures = (events, from, to) => {
      gestures.take(events, from, to, guid, module.texts.yells, entryOf, performance.now());
      if (map?.sounds) playSounds(map.sounds, module, events, from, to, guid, entryOf);
    };
    const view = new WorldView({
      gl, read, mapDirectory: (id) => tables.mapDirectory(id), animationInTier: (id, tier) => tables.animationInTier(id, tier), animationFallbacks: (id) => tables.animationFallbacks(id), log,
      // Under the 2D map only what stands about: it draws the units itself.
      objects: () => (map ? [...(map.mode === "3d" ? map.units.objects() : []), ...map.props.objects()] : []),
      seat: (object) => { const ride = map?.units.ride(object); return ride && firstSeat(tables, ride.on, ride.vehicle); },
      itemDisplay: (entry) => items.get(entry)?.display,
      itemLook: (entry) => items.get(entry),
      // Noon (Light.dbc's half minutes), as the training page lights the hall.
      halfMinutes: () => 12 * 60 * 2,
      screen: () => map?.screen,
      skies: () => map?.skies ?? [],
      spellVisuals: () => visuals.system,
      kitAnimation: (guid) => visuals.system.animation(guid) ?? gestures.of(guid),
      emoteAnimation: (emote) => tables.emoteAnimation(emote),
      unitAlpha: (guid) => visuals.system.alpha(guid),
      unitTint: (guid) => visuals.system.tint(guid),
      unitRate: (guid) => visuals.system.rate(guid),
      weaponsDrawn: (guid) => visuals.weaponsOf(guid),
      swingBegan: (...swing) => map?.sounds?.swing(...swing),
      modelEvent: (...moment) => map?.sounds?.modelEvent(...moment),
      effectSounded: (kit, sound) => map?.sounds?.effect(kit, sound),
    });
    visuals.swing = (attacker, swing) => view.swing(attacker, swing);
    map = new WorldMap(canvas, view, visuals, middle, module.room);
    const shown = map, closing = shown.#closing.signal;
    void SoundTables.load(read).then((soundTables) => {
      if (closing.aborted) return;
      view.groundEffect = (id) => soundTables.groundEffect(id);
      const sounds = new Sounds({
        tables: soundTables, output: new WebOutput(read, log, closing), now: () => performance.now(), random: Math.random,
        object: (guid) => shown.units.objects().find((o) => o.guid === guid) ?? shown.props.objects().find((o) => o.guid === guid),
        // The point looked at listens [I]: nobody here is the player's character.
        listener: () => { const [x, y, z] = view.camera.target; return { x, y, z, facing: view.camera.yaw }; },
        own: () => undefined, item: (entry) => items.get(entry),
        side: (guid) => (["player", "pet"].includes(shown.units.kindOf(Number(guid - GUID_BASE)) ?? "") ? "raid" : "foe"),
        foreign: foreignTo(module), volumes: sharedVolumes(),
      });
      sounds.enabled = shown.#sound;
      sounds.running = false;
      sounds.prepare(voices(module));
      shown.sounds = sounds;
    }).catch((error: unknown) => log("sounds", error));
    visuals.began = (kit) => shown.sounds?.kit(kit);
    visuals.jumped = (events, to) => shown.sounds?.jump(musicAt(events, to));
    return map;
  }

  /** Draws no more and gives the graphics memory back (the browser keeps only a few WebGL contexts). */
  close(): void {
    this.#closed = true;
    this.sounds?.silence();
    this.#closing.abort();
    this.view.dispose();
    (this.canvas.getContext("webgl2") as WebGL2RenderingContext).getExtension("WEBGL_lose_context")?.loseContext();
  }

  get mode(): "top" | "3d" { return this.#mode; }

  /** The viewer's sound switch. */
  set sound(on: boolean) { this.#sound = on; if (this.sounds) this.sounds.enabled = on; }
  /** The timeline plays or stands, and where one listens. Heard in the 3D view only: the 2D map runs over no events. */
  listen(playing: boolean, module: BossModule, realm: string | undefined): void {
    if (!this.sounds) return;
    this.sounds.running = playing && this.#mode === "3d";
    enterRoom(this.sounds, module, realm);
  }

  /** The floor under the boss's spot (the hall's floor once loaded; the room's declared floor before). */
  get floor(): number { return this.view.groundAt(this.#spot.x, this.#spot.y, this.probe) ?? this.#realm?.at?.z ?? this.room.floor; }

  /** The height the floor is searched down from (the place's; the room's declared one). */
  get probe(): number { return this.#realm?.at ? this.#realm.at.z + 5 : this.room.probe; }

  /** Shows another place of the fight: one elsewhere on the map loads round its own middle. */
  look(realm: RealmDef | undefined): void {
    const spot = realm?.at ?? this.#middle;
    this.#realm = realm;
    this.#drawn = "";
    if (spot.x === this.#spot.x && spot.y === this.#spot.y) return;
    this.#spot = spot;
    this.view.place({ map: this.room.map, x: spot.x, y: spot.y, z: realm?.at?.z ?? this.room.floor, facing: 0 });
  }

  setMode(mode: "top" | "3d"): void {
    this.#mode = mode;
    this.#drawn = "";
    this.canvas.classList.toggle("mode-3d", mode === "3d");
  }

  /** The 2D map moved, zoomed or resized: the top view draws that area. */
  showTop(view: MapView): void { this.#top = view; }

  /** What stands about at this moment (training/props.ts). */
  showProps(module: BossModule, marks: readonly Mark[], states: readonly number[] | undefined, realm: RealmDef | undefined, playing: boolean, grounds: readonly Ground[] = []): void {
    const before = this.props.buildings();
    this.props.update(module, marks, states, this.units.ground, realm, playing, grounds);
    if (this.props.buildings() !== before) this.view.setBuildings(this.props.buildings());
  }

  /** The 3D view's ground marks. */
  set marks(marks: readonly GroundMark[]) { this.view.marks = marks; }

  #draw(now: number): void {
    const canvas = this.canvas;
    if (this.#mode === "3d") {
      const box = canvas.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      const w = Math.round(box.width * ratio), h = Math.round(box.height * ratio);
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      this.visuals.update();
      this.sounds?.update(this.visuals.system.kits, this.visuals.system.missiles);
      this.view.render(w, h);
      this.afterDraw?.();
      return;
    }
    const want = this.#top;
    if (!want || want.width === 0 || want.height === 0) return;
    if (canvas.width !== want.width || canvas.height !== want.height) { canvas.width = want.width; canvas.height = want.height; }
    const floor = this.floor;
    const key = `${want.center.x},${want.center.y},${want.scale},${want.width},${want.height},${this.view.geometryVersion},${floor}`;
    // Redrawn when the view or the loaded geometry changes, and twice a second for textures arriving.
    // Every frame while something stands about: its effects move.
    if (key === this.#drawn && now - this.#lastDraw < (this.props.objects().length || this.props.areas().length ? 0 : 500)) return;
    this.#drawn = key;
    this.#lastDraw = now;
    this.visuals.update();
    this.view.renderTopDown(want.width, want.height, want.center, want.height / 2 / want.scale, want.width / 2 / want.scale, floor + this.room.cut.top);
  }
}
