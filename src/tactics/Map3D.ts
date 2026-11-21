// The tactics editor's 3D view (spec §3): the recorded run in the real hall at the timeline's moment,
// through WorldMap in its "3d" mode. It implements MapSurface as the 2D map does, so the page's drags,
// picks and undo work unchanged:
// - camera: orbits a target on the floor; right drag turns (the context menu is blocked), the wheel
//   zooms 15–90 yd, a left drag on free floor pans; it starts looking along the line between the two
//   bait spots (yaw π/2, pitch 1.05, 80 yd), so the middle and both bait spots are in a narrow view
//   (checked in the browser at the pane's width). The hall is drawn without what lies 16 yd above its floor and without camera collision:
//   the ceiling pulled a colliding camera in by 4–24 yd depending on the direction, so the picture
//   jumped while turning (measured in the browser); units are never cut;
// - floor picking: the screen ray met with the floor plane (picking.ts), not the world's own ray;
// - units: WorldView.pick (the models' boxes); handles: their projected point within 12 px, first;
// - on the floor (ground marks): Coldflame patches, the selected group's spot rings, the charge line,
//   the dashed selection circles; over the picture (this overlay canvas): the handles, the entrance's
//   name, the selected group's names, which ground marks behind the boss would hide.

import type { GroundMark, Rgba } from "../world3d/GroundMarks.ts";
import { invert } from "../world3d/Matrix.ts";
import type { Grip, MapMoment, MapPoint, MapSurface } from "./MapSurface.ts";
import type { Icons } from "./Icons.ts";
import { MAP_ICC, type WorldMap } from "./WorldMap.ts";
import { unitsAt } from "./frameUnits.ts";
import { dashedCircle, floorPoint } from "./picking.ts";
import { GUID_BASE } from "../training/unitObject.ts";
import { castsAt } from "./casts.ts";
import { castName, drawCastBar } from "./castBar.ts";
import { bossOf } from "../engine/bosses/index.ts";

export interface Map3DOptions {
  middle: MapPoint;
  entranceLabel: string;
  slotColor(slot: string | null): string;
  /** The names of the spells an enemy's cast bar shows. */
  spellNames: ReadonlyMap<number, string>;
}

/** How high over the floor an enemy's cast bar hangs (yd): over Lord Marrowgar's head. */
const CAST_BAR_HEIGHT = 12;

const HIT = 12;
/** The cut above the floor (yd): the walls and pillars stand, the ceiling is gone. */
const CUT = 16;
/** A height just above the hall's floor (42) that ground marks search the floor down from. */
const PROBE = 46;
const rgba = (hex: string, alpha: number): Rgba => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255, alpha];

export class Map3D implements MapSurface {
  readonly overlay: HTMLCanvasElement;
  readonly #world: WorldMap;
  readonly #options: Map3DOptions;
  #moment: MapMoment = { recording: null, t: 0, frame: null, playing: false, selectedSlot: null, handle: null, handleActive: true, anchor: null, entrance: null, pullLine: false };
  #target: MapPoint;
  #active = false;
  #dragging: Grip | null = null;
  #panning: MapPoint | null = null;
  #turning: { x: number; y: number } | null = null;
  onDrag: ((to: MapPoint, done: boolean, grip: Grip) => void) | undefined;
  onPick: ((slot: string) => void) | undefined;
  icons: Icons | undefined;
  selection: { boss: number; spike: number } | undefined;

  constructor(overlay: HTMLCanvasElement, world: WorldMap, options: Map3DOptions) {
    this.overlay = overlay;
    this.#world = world;
    this.#options = options;
    this.#target = { ...options.middle };
    overlay.addEventListener("contextmenu", (event) => event.preventDefault());
    overlay.addEventListener("pointerdown", (event) => this.#down(event));
    overlay.addEventListener("pointermove", (event) => this.#move(event));
    overlay.addEventListener("pointerup", (event) => this.#up(event));
    overlay.addEventListener("wheel", (event) => {
      event.preventDefault();
      const camera = this.#world.view.camera;
      camera.distance = Math.max(15, Math.min(90, camera.distance * (event.deltaY > 0 ? 1.1 : 1 / 1.1)));
    }, { passive: false });
  }

  activate(): void {
    this.#active = true;
    this.overlay.hidden = false;
    const view = this.#world.view;
    view.cameraCollision = false;
    view.clipAbove = this.#world.floor + CUT;
    view.camera.distance = 80;
    view.camera.pitch = 1.05;
    view.camera.yaw = Math.PI / 2;
    this.#place();
    this.#world.setMode("3d");
    this.#world.afterDraw = () => this.#drawOverlay();
    this.show(this.#moment);
  }

  deactivate(): void {
    this.#active = false;
    this.overlay.hidden = true;
    this.#world.afterDraw = undefined;
    this.#world.marks = [];
    this.#world.visuals.show([], []);
    this.#world.visuals.update();
    this.#world.view.cameraCollision = true;
    this.#world.view.clipAbove = undefined;
    this.#world.setMode("top");
  }

  fit(points: readonly MapPoint[]): void {
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    this.#target = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    if (this.#active) this.#place();
  }

  draw(): void { /* the world's loop draws every frame */ }

  show(moment: MapMoment): void {
    this.#moment = moment;
    if (!this.#active || !moment.recording) return;
    const zero = moment.recording.summary.engaged;
    const units = unitsAt(moment.recording, moment.t);
    this.#world.units.update(units, moment.playing, zero !== null && moment.t >= zero, bossOf(moment.recording.boss).units);
    this.#world.visuals.show(units, moment.frame?.patches ?? [], { events: moment.recording.events, t: moment.t });
    this.#world.marks = this.#marks(moment);
  }

  #place(): void {
    this.#world.view.place({ map: MAP_ICC, x: this.#target.x, y: this.#target.y, z: this.#world.floor, facing: this.#world.view.camera.yaw });
  }

  #marks(m: MapMoment): GroundMark[] {
    const marks: GroundMark[] = [];
    const frame = m.frame;
    if (!frame) return marks;
    for (const p of frame.patches) marks.push({ kind: "ring", x: p.x, y: p.y, z: PROBE, radius: 3, color: [0.47, 0.78, 1, 0.9], fill: [0.31, 0.63, 1, 0.22] });
    for (const u of frame.units) {
      const order = frame.orders[u.id];
      if (u.kind !== "player" || !u.alive || !order || u.slot !== m.selectedSlot) continue;
      const color = this.#options.slotColor(u.slot);
      marks.push({ kind: "ring", x: order.x, y: order.y, z: PROBE, radius: Math.max(0.6, Math.min(order.leash, 3)), color: rgba(color, 0.95), width: 0.2 });
      marks.push({ kind: "line", from: { x: u.x, y: u.y }, to: { x: order.x, y: order.y }, z: PROBE, color: rgba(color, 0.7), width: 0.12, dash: [0.6, 0.6] });
    }
    const boss = frame.units[0];
    if (frame.charge && boss) marks.push({ kind: "line", from: { x: boss.x, y: boss.y }, to: { x: frame.charge.x, y: frame.charge.y }, z: PROBE, color: [1, 0.24, 0.24, 0.9], width: 0.5, dash: [2, 1.2] });
    const sel = this.selection;
    if (sel) {
      const red: Rgba = [1, 0.18, 0.18, 0.95];
      for (const u of frame.units) {
        if (!u.alive) continue;
        if (u.kind === "boss") marks.push(...dashedCircle(u.x, u.y, sel.boss, PROBE, red, 48, 0.3));
        if (u.kind === "spike") marks.push(...dashedCircle(u.x, u.y, sel.spike, PROBE, red, 16, 0.15));
      }
    }
    return marks;
  }

  // ---- screen and floor ----
  /** The overlay's pixel for a world point (undefined behind the camera). */
  #toScreen(p: MapPoint, z: number): MapPoint | undefined {
    const c = this.overlay;
    const width = (c.width * 768) / c.height;
    const q = this.#world.view.project([p.x, p.y, z], width);
    return q && { x: (q.x * c.height) / 768, y: ((768 - q.y) * c.height) / 768 };
  }

  #local(event: PointerEvent): MapPoint {
    const box = this.overlay.getBoundingClientRect();
    const ratio = this.overlay.width / box.width;
    return { x: (event.clientX - box.left) * ratio, y: (event.clientY - box.top) * ratio };
  }

  /** The floor point under an overlay pixel. */
  #floorAt(at: MapPoint): MapPoint | undefined {
    const c = this.overlay;
    const inverse = invert(this.#world.view.drawnViewProjection(c.width / c.height));
    if (!inverse) return undefined;
    return floorPoint(inverse, (at.x / c.width) * 2 - 1, 1 - (at.y / c.height) * 2, this.#world.floor);
  }

  #grip(at: MapPoint): Grip | null {
    const ratio = window.devicePixelRatio || 1;
    const near = (p: MapPoint | null) => { if (!p) return false; const q = this.#toScreen(p, this.#world.floor); return !!q && Math.hypot(q.x - at.x, q.y - at.y) <= HIT * ratio; };
    if (near(this.#moment.handle)) return "slot";
    if (near(this.#moment.entrance)) return "entrance";
    return null;
  }

  // ---- input ----
  #down(event: PointerEvent): void {
    const at = this.#local(event);
    // The drag keeps the pointer even outside the canvas (a pointer the browser no longer knows cannot be captured).
    try { this.overlay.setPointerCapture(event.pointerId); } catch { /* not captured */ }
    if (event.button === 2) { this.#turning = { x: event.clientX, y: event.clientY }; return; }
    const grip = this.#grip(at);
    if (grip) { this.#dragging = grip; return; }
    // A unit under the pointer selects its group.
    const c = this.overlay;
    const width = (c.width * 768) / c.height;
    const guid = this.#world.view.pick((at.x * 768) / c.height, ((c.height - at.y) * 768) / c.height, width, undefined);
    const id = guid === undefined ? undefined : Number(guid - GUID_BASE);
    const slot = id === undefined ? null : this.#moment.frame?.units.find((u) => u.id === id)?.slot ?? null;
    if (slot) { this.onPick?.(slot); return; }
    this.#panning = this.#floorAt(at) ?? null;
  }

  #move(event: PointerEvent): void {
    const at = this.#local(event);
    if (this.#turning) {
      const camera = this.#world.view.camera;
      camera.yaw -= (event.clientX - this.#turning.x) * 0.006;
      camera.pitch = Math.max(0.15, Math.min(1.45, camera.pitch + (event.clientY - this.#turning.y) * 0.006));
      this.#turning = { x: event.clientX, y: event.clientY };
      return;
    }
    if (this.#dragging) { const to = this.#floorAt(at); if (to) this.onDrag?.(to, false, this.#dragging); return; }
    if (this.#panning) {
      const now = this.#floorAt(at);
      if (!now) return;
      this.#target = { x: this.#target.x + this.#panning.x - now.x, y: this.#target.y + this.#panning.y - now.y };
      this.#place();
      return;
    }
    this.overlay.style.cursor = this.#grip(at) ? "grab" : "default";
  }

  #up(event: PointerEvent): void {
    if (this.overlay.hasPointerCapture(event.pointerId)) this.overlay.releasePointerCapture(event.pointerId);
    const grip = this.#dragging;
    this.#dragging = null;
    this.#panning = null;
    this.#turning = null;
    if (grip) { const to = this.#floorAt(this.#local(event)); if (to) this.onDrag?.(to, true, grip); }
  }

  // ---- over the picture ----
  #drawOverlay(): void {
    const c = this.overlay;
    const box = c.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const w = Math.round(box.width * ratio), h = Math.round(box.height * ratio);
    if (!w || !h) return;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, w, h);
    const px = (n: number) => n * ratio;
    const floor = this.#world.floor;
    const m = this.#moment;
    const o = this.#options;
    // The entrance: a square to drag, with its name.
    const e = m.entrance && this.#toScreen(m.entrance, floor);
    if (e) {
      const r = px(HIT * 0.75);
      g.fillStyle = "rgba(255, 200, 80, 0.25)"; g.strokeStyle = "rgba(255, 200, 80, 0.95)"; g.lineWidth = px(2);
      g.fillRect(e.x - r, e.y - r, 2 * r, 2 * r); g.strokeRect(e.x - r, e.y - r, 2 * r, 2 * r);
      g.font = `bold ${px(11)}px system-ui, sans-serif`; g.textAlign = "center";
      g.fillStyle = "#000"; g.fillText(o.entranceLabel, e.x + px(1), e.y + r + px(14));
      g.fillStyle = "#ffd27a"; g.fillText(o.entranceLabel, e.x, e.y + r + px(13));
      g.textAlign = "start";
    }
    // The selected group's names over their heads, a stack's once.
    if (m.recording) {
      g.font = `bold ${px(11)}px system-ui, sans-serif`;
      const labels: { x: number; y: number; names: string[] }[] = [];
      for (const u of unitsAt(m.recording, m.t)) {
        if (u.kind !== "player" || u.slot !== m.selectedSlot || !u.shown) continue;
        const q = this.#toScreen(u, this.#world.units.ground(u.x, u.y) + 2.6);
        if (!q) continue;
        const near = labels.find((l) => Math.abs(l.x - q.x) < px(40) && Math.abs(l.y - q.y) < px(13));
        if (near) near.names.push(u.name); else labels.push({ x: q.x, y: q.y, names: [u.name] });
      }
      g.textAlign = "center";
      for (const l of labels) {
        const text = l.names.join(", ");
        g.fillStyle = "#000"; g.fillText(text, l.x + px(1), l.y + px(1));
        g.fillStyle = "#fff"; g.fillText(text, l.x, l.y);
      }
      g.textAlign = "start";
      // His casts: a cast bar over his head (casts.ts, castBar.ts).
      const bosses = new Map(unitsAt(m.recording, m.t).filter((u) => u.kind === "boss" && u.alive && u.shown).map((u) => [u.id, u]));
      for (const cast of castsAt(m.recording.events, m.t, (id) => bosses.has(id))) {
        const u = bosses.get(cast.unit)!;
        const q = this.#toScreen(u, this.#world.units.ground(u.x, u.y) + CAST_BAR_HEIGHT);
        if (q) drawCastBar(g, q.x, q.y, px, cast, castName(o.spellNames, cast.spell), this.icons);
      }
    }
    // The handle: the selected group's spot, a ring on the floor drawn over the picture.
    const handle = m.handle && this.#toScreen(m.handle, floor);
    if (handle) {
      const color = o.slotColor(m.selectedSlot);
      const anchor = m.anchor && this.#toScreen(m.anchor, floor);
      if (anchor) { g.strokeStyle = color; g.lineWidth = px(1); g.globalAlpha = 0.6; g.beginPath(); g.moveTo(anchor.x, anchor.y); g.lineTo(handle.x, handle.y); g.stroke(); g.globalAlpha = 1; }
      // A stage that does not hold now: faded and dashed (the bots follow another stage's order).
      if (!m.handleActive) { g.globalAlpha = 0.55; g.setLineDash([px(5), px(4)]); }
      g.fillStyle = "rgba(255,255,255,0.12)"; g.strokeStyle = color; g.lineWidth = px(3);
      g.beginPath(); g.arc(handle.x, handle.y, px(HIT), 0, Math.PI * 2); g.fill(); g.stroke();
      g.setLineDash([]);
      g.fillStyle = color; g.beginPath(); g.arc(handle.x, handle.y, px(3), 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
  }
}
