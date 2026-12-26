// The tactics editor's one WebGL canvas and its WorldView (spec §4.1), in two modes:
// - "top": Lord Marrowgar's hall from straight above under the 2D map (WorldView.renderTopDown), the
//   ceiling cut 10 yd above the floor; redrawn when the 2D map's view or the loaded hall changes, and
//   twice a second for textures arriving;
// - "3d": the recorded run in perspective (WorldView.render) with the units from FrameObjects, their
//   spell effects from FrameVisuals and the ground marks the 3D view gives it, drawn every animation frame.
// One draw loop; a mode switch draws the other picture at once.

import { WorldTables } from "../data/WorldTables.ts";
import { WorldView } from "../world3d/WorldView.ts";
import type { GroundMark } from "../world3d/GroundMarks.ts";
import { FrameObjects } from "./FrameObjects.ts";
import type { RoomDef } from "../engine/boss.ts";
import { FrameVisuals, type SpellRecordLike } from "./FrameVisuals.ts";
import { bakeField } from "./groundBake.ts";
import type { HeightFieldBox } from "../engine/heightField.ts";

/** What the 2D map shows: its centre (world yards), canvas pixels per yard and its size in pixels. */
export interface MapView { center: { x: number; y: number }; scale: number; width: number; height: number }

export interface ItemRecord { display: number; inventoryType: number; sheath: number }


export class WorldMap {
  readonly canvas: HTMLCanvasElement;
  readonly view: WorldView;
  readonly units = new FrameObjects();
  readonly visuals: FrameVisuals;
  readonly #middle: { x: number; y: number };
  /** The boss's room: map, floor, the height the floor is searched from, the cut heights. */
  readonly room: RoomDef;
  #mode: "top" | "3d" = "top";
  #top: MapView | undefined;
  #drawn = "";
  #lastDraw = 0;
  #closed = false;
  /** Called after each 3D frame is drawn (the 3D view's overlay follows the camera). */
  afterDraw: (() => void) | undefined;

  private constructor(canvas: HTMLCanvasElement, view: WorldView, visuals: FrameVisuals, middle: { x: number; y: number }, room: RoomDef) {
    this.canvas = canvas;
    this.view = view;
    this.visuals = visuals;
    this.room = room;
    visuals.ground = (x, y) => view.groundAt(x, y, room.probe) ?? room.floor;
    this.#middle = middle;
    this.units.ground = (x, y) => view.groundAt(x, y, room.probe) ?? room.floor;
    // Tiles, buildings and doodads load around the boss's spot (the room fits in the tiles around it).
    view.place({ map: room.map, x: middle.x, y: middle.y, z: room.floor, facing: 0 });
    if (room.buildings) view.setBuildings(room.buildings);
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
    middle: { x: number; y: number }, room: RoomDef, items: ReadonlyMap<number, ItemRecord>, fetchSpells: (ids: number[]) => Promise<SpellRecordLike[]>,
    log: (message: string, error?: unknown) => void): Promise<WorldMap> {
    const gl = canvas.getContext("webgl2", { antialias: true, premultipliedAlpha: false });
    if (!gl) throw new Error("no WebGL2");
    const tables = await WorldTables.load(locale, read);
    let units: FrameObjects | undefined;
    const visuals = new FrameVisuals(read, fetchSpells, log);
    const view = new WorldView({
      gl, read, mapDirectory: (id) => tables.mapDirectory(id), log,
      objects: () => (units ? units.objects() : []),
      itemDisplay: (entry) => items.get(entry)?.display,
      itemLook: (entry) => items.get(entry),
      // Noon (Light.dbc's half minutes), as the training page lights the hall.
      halfMinutes: () => 12 * 60 * 2,
      spellVisuals: () => visuals.system,
      kitAnimation: (guid) => visuals.system.animation(guid),
      unitAlpha: (guid) => visuals.system.alpha(guid),
    });
    const map = new WorldMap(canvas, view, visuals, middle, room);
    units = map.units;
    return map;
  }

  /** Draws no more and gives the graphics memory back (the browser keeps only a few WebGL contexts). */
  close(): void {
    this.#closed = true;
    this.view.dispose();
    (this.canvas.getContext("webgl2") as WebGL2RenderingContext).getExtension("WEBGL_lose_context")?.loseContext();
  }

  get mode(): "top" | "3d" { return this.#mode; }

  /** The floor under the boss's spot (the hall's floor once loaded; the room's declared floor before). */
  get floor(): number { return this.view.groundAt(this.#middle.x, this.#middle.y, this.room.probe) ?? this.room.floor; }

  setMode(mode: "top" | "3d"): void {
    this.#mode = mode;
    this.#drawn = "";
    this.canvas.classList.toggle("mode-3d", mode === "3d");
  }

  /** The 2D map moved, zoomed or resized: the top view draws that area. */
  showTop(view: MapView): void { this.#top = view; }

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
    if (key === this.#drawn && now - this.#lastDraw < 500) return;
    this.#drawn = key;
    this.#lastDraw = now;
    this.view.renderTopDown(want.width, want.height, want.center, want.height / 2 / want.scale, want.width / 2 / want.scale, floor + this.room.cut.top);
  }
}
