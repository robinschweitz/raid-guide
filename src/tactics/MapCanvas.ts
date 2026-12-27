// The tactics editor's map: the room from above at one moment of a recorded run (north up, as the
// game's map shows it: world +x is up, +y is left). Units in their slot colours, the bots' orders as
// rings, Coldflame, Bone Storm's charge, a handle for the selected slot's spot and one for the
// entrance (where the raid waits before the pull) to drag.

import { aggroRings } from "./aggro.ts";
import type { Frame } from "../engine/recording.ts";
import { Icons } from "./Icons.ts";
import { drawOrder, PLACE_HIT } from "./orderMarks.ts";
import { castsAt } from "./casts.ts";
import { castName, drawCastBar } from "./castBar.ts";
import type { Grip, MapMoment, MapPoint, MapSurface } from "./MapSurface.ts";
import { bossOf } from "../engine/bosses/index.ts";
import { isLord } from "../engine/boss.ts";
import { DEFENSIVE_SPELLS } from "../engine/defensives.ts";
import { auraIconKey } from "./RaidFrames.ts";
import { auraItems, drawAuraRow, type AuraItem } from "./auraIcons.ts";
import { drawHealthBar } from "./auraIcons.ts";
import { percent, recordingDef } from "./overhead.ts";

export type { Grip, MapPoint } from "./MapSurface.ts";

export interface MapOptions {
  middle: MapPoint;
  /** The entrance handle's name on the map. */
  entranceLabel: string;
  /** The aggro range's name on the map (aggro.ts). */
  aggroLabel: string;
  /** The room's lines (RoomDef.lines), dashed in amber. */
  lines: readonly { from: MapPoint; to: MapPoint }[];

  slotColor(slot: string | null): string;
  /** The names of the spells an enemy's cast bar shows. */
  spellNames: ReadonlyMap<number, string>;
}

const HIT = 12;
/** A member's own ring (mode "each"): its radius and the pointer's reach (px). */
const MEMBER_HIT = 8;

export class MapCanvas implements MapSurface {
  readonly canvas: HTMLCanvasElement;
  readonly #options: MapOptions;
  #state: MapMoment = { recording: null, t: 0, frame: null, playing: false, selectedSlot: null, handle: null, handleActive: true, members: [], anchor: null, entrance: null, pullLine: false, auras: null, addHealth: null, order: null };
  #dragging: Grip | null = null;
  /** A pan in progress: where the pointer went down and the view's centre then. */
  #panning: { at: MapPoint; center: MapPoint } | null = null;
  #center: MapPoint;
  #yards = 95;
  /** A handle was dragged to a point (live), and let go. */
  onDrag: ((to: MapPoint, done: boolean, grip: Grip) => void) | undefined;
  /** The game's icons once loaded: the boss's skull, the spikes', the players' classes. */
  icons: Icons | undefined;
  /** The selection circles' radii (yd), once known. */
  selection: Record<string, (size: number) => number> | undefined;
  /** The area shown changed (centre, canvas pixels per yard, size): the room layer under it follows. */
  onView: ((view: { center: MapPoint; scale: number; width: number; height: number }) => void) | undefined;
  /** A unit was clicked: its slot. */
  onPick: ((slot: string) => void) | undefined;

  constructor(canvas: HTMLCanvasElement, options: MapOptions) {
    this.canvas = canvas;
    this.#options = options;
    this.#center = { ...options.middle };
    canvas.addEventListener("pointerdown", (event) => this.#down(event));
    canvas.addEventListener("pointermove", (event) => this.#move(event));
    canvas.addEventListener("pointerup", (event) => this.#up(event));
    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      this.#yards = Math.max(30, Math.min(200, this.#yards * (event.deltaY > 0 ? 1.1 : 1 / 1.1)));
      this.draw();
    }, { passive: false });
    new ResizeObserver(() => this.draw()).observe(canvas);
  }

  /** Shows these points with a margin (yd): his room and the entrance on opening. */
  fit(points: readonly MapPoint[], margin = 6): void {
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    this.#center = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    const box = this.canvas.getBoundingClientRect();
    // The view's yards span its shorter side; the room's height (world x) runs up the screen.
    const aspect = box.width && box.height ? box.width / box.height : 1;
    const tall = x1 - x0 + 2 * margin, wide = y1 - y0 + 2 * margin;
    this.#yards = Math.max(30, Math.min(200, aspect >= 1 ? Math.max(tall, wide / aspect) : Math.max(wide, tall * aspect)));
    this.draw();
  }

  show(moment: MapMoment): void {
    this.#state = moment;
    this.draw();
  }
  activate(): void { this.canvas.hidden = false; this.draw(); }

  deactivate(): void { this.canvas.hidden = true; }


  #scale(): number {
    const { width, height } = this.canvas;
    return Math.min(width, height) / this.#yards;
  }

  toScreen(p: MapPoint): MapPoint {
    const s = this.#scale(), m = this.#center;
    return { x: this.canvas.width / 2 - (p.y - m.y) * s, y: this.canvas.height / 2 - (p.x - m.x) * s };
  }

  toWorld(sx: number, sy: number): MapPoint {
    const s = this.#scale(), m = this.#center;
    return { x: m.x - (sy - this.canvas.height / 2) / s, y: m.y - (sx - this.canvas.width / 2) / s };
  }

  #local(event: PointerEvent): MapPoint {
    const box = this.canvas.getBoundingClientRect();
    const ratio = this.canvas.width / box.width;
    return { x: (event.clientX - box.left) * ratio, y: (event.clientY - box.top) * ratio };
  }

  /** The handle under a point: the slot's spot before the entrance, as it is drawn on top. */
  #grip(at: MapPoint): Grip | null {
    const ratio = this.canvas.width / this.canvas.getBoundingClientRect().width;
    const near = (p: MapPoint | null, r = HIT) => { if (!p) return false; const q = this.toScreen(p); return Math.hypot(q.x - at.x, q.y - at.y) <= r * ratio; };
    // A member's own ring first: it is smaller and drawn over the group's.
    const member = this.#state.members.findIndex((p) => near(p, MEMBER_HIT));
    if (member >= 0) return `member:${member}`;
    const place = (this.#state.order?.places ?? []).findIndex((p) => near(p, PLACE_HIT));
    if (place >= 0) return `place:${place}`;
    if (near(this.#state.handle)) return "slot";
    if (near(this.#state.entrance)) return "entrance";
    return null;
  }

  #down(event: PointerEvent): void {
    const at = this.#local(event);
    const ratio = this.canvas.width / this.canvas.getBoundingClientRect().width;
    const grip = this.#grip(at);
    if (grip) {
      this.#dragging = grip;
      this.canvas.setPointerCapture(event.pointerId);
      return;
    }
    // A click on a unit selects its slot.
    const frame = this.#state.frame;
    let best: { slot: string; d: number } | null = null;
    for (const u of frame?.units ?? []) {
      if (u.kind !== "player" || !u.slot) continue;
      const p = this.toScreen(u);
      const d = Math.hypot(p.x - at.x, p.y - at.y);
      if (d <= HIT * ratio && (!best || d < best.d)) best = { slot: u.slot, d };
    }
    if (best) { this.onPick?.(best.slot); return; }
    // Empty ground: drag the view.
    this.#panning = { at, center: { ...this.#center } };
    this.canvas.setPointerCapture(event.pointerId);
  }

  #move(event: PointerEvent): void {
    const at = this.#local(event);
    if (this.#dragging) { this.onDrag?.(this.toWorld(at.x, at.y), false, this.#dragging); return; }
    if (this.#panning) {
      const s = this.#scale(), p = this.#panning;
      this.#center = { x: p.center.x + (at.y - p.at.y) / s, y: p.center.y + (at.x - p.at.x) / s };
      this.draw();
      return;
    }
    this.canvas.style.cursor = this.#grip(at) ? "grab" : "default";
  }

  #up(event: PointerEvent): void {
    if (this.#panning) { this.#panning = null; this.canvas.releasePointerCapture(event.pointerId); return; }
    const grip = this.#dragging;
    if (!grip) return;
    this.#dragging = null;
    this.canvas.releasePointerCapture(event.pointerId);
    const at = this.#local(event);
    this.onDrag?.(this.toWorld(at.x, at.y), true, grip);
  }

  draw(): void {
    const c = this.canvas;
    const box = c.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const w = Math.round(box.width * ratio), h = Math.round(box.height * ratio);
    if (w === 0 || h === 0) return;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext("2d")!;
    const s = this.#scale(), o = this.#options;
    const px = (n: number) => n * ratio;
    // Transparent: the hall (WorldMap, top view) shows through from the layer below.
    g.clearRect(0, 0, w, h);
    this.onView?.({ center: { ...this.#center }, scale: s, width: w, height: h });

    // Yard rings around his spot, every 10 yd, and his reach.
    const mid = this.toScreen(o.middle);
    g.lineWidth = px(1);
    g.font = `${px(10)}px system-ui, sans-serif`;
    // Dashed and with a dark edge, so they read on the room's floor as on the plain map.
    g.setLineDash([px(4), px(6)]);
    for (let r = 10; r <= 60; r += 10) {
      g.strokeStyle = "rgba(0, 0, 0, 0.35)"; g.lineWidth = px(2.5);
      g.beginPath(); g.arc(mid.x, mid.y, r * s, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = "rgba(170, 195, 225, 0.45)"; g.lineWidth = px(1);
      g.beginPath(); g.arc(mid.x, mid.y, r * s, 0, Math.PI * 2); g.stroke();
      g.fillStyle = "#000"; g.fillText(`${r}`, mid.x + px(4), mid.y - r * s - px(1));
      g.fillStyle = "rgba(200, 215, 235, 0.85)"; g.fillText(`${r}`, mid.x + px(3), mid.y - r * s - px(2));
    }
    g.setLineDash([]);
    // The room's lines (Marrowgar's: players past it, towards the entrance, are never charged).
    g.strokeStyle = "rgba(255, 200, 80, 0.6)";
    g.setLineDash([px(6), px(5)]);
    for (const line of o.lines) {
      const a = this.toScreen(line.from), b = this.toScreen(line.to);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    }
    g.setLineDash([]);
    // The pull spot's line: from his spot towards the entrance.
    const entrance = this.#state.entrance;
    if (entrance && this.#state.pullLine) {
      const e = this.toScreen(entrance);
      g.strokeStyle = o.slotColor(this.#state.selectedSlot); g.globalAlpha = 0.6; g.lineWidth = px(1);
      g.setLineDash([px(4), px(4)]);
      g.beginPath(); g.moveTo(mid.x, mid.y); g.lineTo(e.x, e.y); g.stroke();
      g.setLineDash([]); g.globalAlpha = 1;
    }

    const frame = this.#state.frame;
    if (frame) this.#drawFrame(g, frame, px);

    if (this.#state.order) drawOrder({ g, px, at: (p) => this.toScreen(p), color: (slot) => o.slotColor(slot) }, this.#state.order);

    // The entrance: a square to drag, with its name.
    if (entrance) {
      const e = this.toScreen(entrance), r = px(HIT * 0.75);
      g.fillStyle = "rgba(255, 200, 80, 0.25)"; g.strokeStyle = "rgba(255, 200, 80, 0.95)"; g.lineWidth = px(2);
      g.fillRect(e.x - r, e.y - r, 2 * r, 2 * r); g.strokeRect(e.x - r, e.y - r, 2 * r, 2 * r);
      // The name below it, on the room's side, clear of the rows that wait behind it.
      g.font = `bold ${px(11)}px system-ui, sans-serif`; g.textAlign = "center";
      g.fillStyle = "#000"; g.fillText(o.entranceLabel, e.x + px(1), e.y + r + px(14));
      g.fillStyle = "#ffd27a"; g.fillText(o.entranceLabel, e.x, e.y + r + px(13));
      g.textAlign = "start";
    }

    // The handle: the selected slot's spot in the selected stage.
    const handle = this.#state.handle;
    if (handle) {
      const color = o.slotColor(this.#state.selectedSlot);
      if (this.#state.anchor) {
        const a = this.toScreen(this.#state.anchor), b = this.toScreen(handle);
        g.strokeStyle = color; g.lineWidth = px(1); g.globalAlpha = 0.6;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.globalAlpha = 1;
      }
      const q = this.toScreen(handle);
      // A stage that does not hold now: faded and dashed (the bots follow another stage's order).
      if (!this.#state.handleActive) { g.globalAlpha = 0.55; g.setLineDash([px(5), px(4)]); }
      g.fillStyle = "rgba(255,255,255,0.12)"; g.strokeStyle = color; g.lineWidth = px(3);
      g.beginPath(); g.arc(q.x, q.y, px(HIT), 0, Math.PI * 2); g.fill(); g.stroke();
      g.setLineDash([]);
      g.fillStyle = color; g.beginPath(); g.arc(q.x, q.y, px(3), 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
    // Every member's own spot (mode "each"): a small numbered ring each.
    this.#state.members.forEach((p, i) => {
      const q = this.toScreen(p);
      if (!this.#state.handleActive) g.globalAlpha = 0.55;
      g.fillStyle = "rgba(0,0,0,0.55)"; g.strokeStyle = o.slotColor(this.#state.selectedSlot); g.lineWidth = px(2);
      g.beginPath(); g.arc(q.x, q.y, px(MEMBER_HIT), 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = "#fff"; g.font = `${px(10)}px system-ui`; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(String(i + 1), q.x, q.y);
      g.textAlign = "start"; g.textBaseline = "alphabetic"; g.globalAlpha = 1;
    });
  }

  #drawFrame(g: CanvasRenderingContext2D, frame: Frame, px: (n: number) => number): void {
    const s = this.#scale(), o = this.#options;
    const ring = (p: MapPoint, radius: number, stroke: string, fill?: string, width = 1.5) => {
      const q = this.toScreen(p);
      g.beginPath(); g.arc(q.x, q.y, radius, 0, Math.PI * 2);
      if (fill) { g.fillStyle = fill; g.fill(); }
      g.strokeStyle = stroke; g.lineWidth = px(width); g.stroke();
    };

    // A selection circle: the game's hostile red, dashed, with a dark edge so it reads on the floor.
    const selected = (p: MapPoint, radius: number) => {
      const q = this.toScreen(p);
      g.setLineDash([px(7), px(5)]);
      g.beginPath(); g.arc(q.x, q.y, radius * s, 0, Math.PI * 2);
      g.strokeStyle = "rgba(0, 0, 0, 0.55)"; g.lineWidth = px(4); g.stroke();
      g.strokeStyle = "rgba(255, 45, 45, 0.95)"; g.lineWidth = px(2); g.stroke();
      g.setLineDash([]);
    };

    for (const m of frame.marks) if (m.kind === "zone" && !m.bare) ring(m, m.radius * s, "rgba(120, 200, 255, 0.85)", "rgba(80, 160, 255, 0.25)");

    aggroRings(this.#state).forEach((a, i) => {
      g.setLineDash([px(7), px(5)]);
      ring(a, a.radius * s, "rgba(255, 200, 80, 0.95)");
      g.setLineDash([]);
      if (i > 0) return;
      const at = this.toScreen({ x: a.x, y: a.y - a.radius });
      g.font = `bold ${px(11)}px system-ui, sans-serif`; g.textAlign = "center";
      g.fillStyle = "#000"; g.fillText(o.aggroLabel, at.x + px(1), at.y + px(15));
      g.fillStyle = "#ffd27a"; g.fillText(o.aggroLabel, at.x, at.y + px(14));
      g.textAlign = "start";
    });

    // The bots' orders: a ring at the spot (its leash), a line from the unit when it is away.
    for (const u of frame.units) {
      const order = frame.orders[u.id];
      if (u.kind !== "player" || !u.alive || !order) continue;
      const selected = u.slot === this.#state.selectedSlot;
      const color = o.slotColor(u.slot);
      ring(order, Math.max(px(3), order.leash * s), selected ? color : "rgba(255,255,255,0.18)", undefined, selected ? 1.5 : 1);
      if (selected && Math.hypot(order.x - u.x, order.y - u.y) > order.leash) {
        const a = this.toScreen(u), b = this.toScreen(order);
        g.strokeStyle = color; g.lineWidth = px(1); g.setLineDash([px(3), px(3)]);
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]);
      }
    }

    // The module's lines (Marrowgar's: Bone Storm's charge, from him to where he charges).
    for (const m of frame.marks) {
      if (m.kind !== "line") continue;
      const a = this.toScreen(m.from), b = this.toScreen(m.to);
      g.strokeStyle = "rgba(255, 70, 70, 0.95)"; g.lineWidth = px(3); g.setLineDash([px(8), px(5)]);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]);
    }

    // The players' pets, guardians and totems: small dots in their owner's group's colour, under everyone (a totem's a square).
    for (const c of frame.companions ?? []) {
      if (!c.alive) continue;
      const p = this.toScreen(c), r = px(3.5);
      g.fillStyle = o.slotColor(frame.units.find((u) => u.id === c.owner)?.slot ?? null); g.strokeStyle = "#000"; g.lineWidth = px(1);
      g.beginPath();
      if (c.kind === "totem") g.rect(p.x - r, p.y - r, 2 * r, 2 * r); else g.arc(p.x, p.y, r, 0, Math.PI * 2);
      g.fill(); g.stroke();
    }

    // Units: the boss with his reach and facing, spikes, players in their slot colours. Players on
    // one point (a stack) draw as one dot; it shows how many stand there.
    const piles = new Map<string, { x: number; y: number; n: number }>();
    // The players' auras over their heads, a stack's together (the page's switch).
    const overhead = new Map<string, { x: number; y: number; items: AuraItem[] }>();
    const names: { x: number; y: number; names: string[] }[] = [];
    for (const u of frame.units) {
      if (u.kind !== "player" || !u.alive) continue;
      const p = this.toScreen(u);
      const key = `${Math.round(p.x / px(5))},${Math.round(p.y / px(5))}`;
      const pile = piles.get(key);
      if (pile) pile.n++; else piles.set(key, { x: p.x, y: p.y, n: 1 });
      if (this.#state.auras) {
        const row = overhead.get(key) ?? { x: p.x, y: p.y, items: [] };
        for (const a of auraItems(u, this.#state.auras)) if (!row.items.some((b) => b.spell === a.spell)) row.items.push(a);
        overhead.set(key, row);
      }
    }
    for (const u of frame.units) {
      if (!u.alive) continue;
      const p = this.toScreen(u);
      const icons = this.icons;
      const module = this.#state.recording ? bossOf(this.#state.recording.boss) : undefined, focused = u.id === frame.focus;
      if (u.kind === "boss" || (module && isLord(module, u.kind))) {
        // The red circle the game shows under him when he is selected, dashed; his facing (an
        // arrow) and the skull mark the raid puts on him.
        const bossRadius = this.selection?.[u.kind]?.(u.size ?? 1), front = focused ? frame.bossFrame : u.facing;
        if (bossRadius !== undefined) selected(u, bossRadius);
        const f = this.toScreen({ x: u.x + Math.cos(front) * 7, y: u.y + Math.sin(front) * 7 });
        g.strokeStyle = "#ffb0b0"; g.lineWidth = px(3);
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(f.x, f.y); g.stroke();
        const head = Math.atan2(f.y - p.y, f.x - p.x);
        g.fillStyle = "#ffb0b0"; g.beginPath();
        g.moveTo(f.x + Math.cos(head) * px(6), f.y + Math.sin(head) * px(6));
        g.lineTo(f.x + Math.cos(head + 2.4) * px(6), f.y + Math.sin(head + 2.4) * px(6));
        g.lineTo(f.x + Math.cos(head - 2.4) * px(6), f.y + Math.sin(head - 2.4) * px(6));
        g.fill();
        g.fillStyle = "#8a1010"; g.strokeStyle = "#ff6060"; g.lineWidth = px(2);
        g.beginPath(); g.arc(p.x, p.y, px(13), 0, Math.PI * 2); g.fill(); g.stroke();
        // The skull is on whom the raid fights; the other princes show their own icon.
        if (icons) { const sprite = focused ? icons.raidTarget(8) : icons.spell(u.kind); if (sprite) Icons.draw(g, sprite, p.x, p.y, px(20)); }
        // His health and, when he has some, his power (her Mana Barrier, his Blood Power): thin bars under the mark.
        const share = u.maxHp > 0 ? Math.max(0, u.hp / u.maxHp) : 0;
        g.fillStyle = "#000"; g.fillRect(p.x - px(13), p.y + px(16), px(26), px(4));
        g.fillStyle = "#e05050"; g.fillRect(p.x - px(13), p.y + px(16), px(26) * share, px(4));
        if (u.power !== undefined) {
          const manaShare = (u.maxPower ?? 0) > 0 ? Math.max(0, u.power / u.maxPower!) : 0;
          g.fillStyle = "#000"; g.fillRect(p.x - px(13), p.y + px(21), px(26), px(4));
          g.fillStyle = u.powerType === "energy" ? "#e0e040" : u.powerType === "rage" ? "#d02020" : "#3050ff"; g.fillRect(p.x - px(13), p.y + px(21), px(26) * manaShare, px(4));
        }
      } else if (u.kind !== "player") {
        // Any other creature of the boss: its selection circle, its icon (the module's, by unit kind) in a frame.
        const radius = this.selection?.[u.kind]?.(u.size ?? 1);
        if (radius !== undefined) selected(u, radius);
        const sprite = icons?.spell(u.kind);
        g.fillStyle = "#000"; g.fillRect(p.x - px(10), p.y - px(10), px(20), px(20));
        if (sprite) Icons.draw(g, sprite, p.x, p.y, px(18));
        else { g.fillStyle = "#d8d0b8"; g.fillRect(p.x - px(7), p.y - px(7), px(14), px(14)); }
        g.strokeStyle = "#e8dcc0"; g.lineWidth = px(1.5); g.strokeRect(p.x - px(10), p.y - px(10), px(20), px(20));
        // Its health, a thin bar under it.
        const share = u.maxHp > 0 ? Math.max(0, u.hp / u.maxHp) : 0;
        g.fillStyle = "#000"; g.fillRect(p.x - px(10), p.y + px(12), px(20), px(4));
        g.fillStyle = "#e05050"; g.fillRect(p.x - px(10), p.y + px(12), px(20) * share, px(4));
        // With the page's switch, its health with the share over it (a creature with a body only).
        if (this.#state.addHealth && recordingDef(this.#state.recording, u.kind)?.display !== undefined)
          drawHealthBar(g, p.x, p.y - px(14), px, share, percent(this.#state.addHealth, share));
      } else if (u.kind === "player") {
        // The class icon in a ring of the group's colour; the selected group's larger, ringed white, named.
        const selected = u.slot === this.#state.selectedSlot;
        const r = px(selected ? 10 : 8);
        const icon = icons?.classIcon(u.cls);
        g.fillStyle = o.slotColor(u.slot);
        g.beginPath(); g.arc(p.x, p.y, r + px(2.5), 0, Math.PI * 2); g.fill();
        if (icon) Icons.draw(g, icon, p.x, p.y, r * 2, true);
        // A defensive cooldown running on him (a tank's, defensives.ts): a green ring and its icon beside him.
        const defensive = u.auras.find((spell) => DEFENSIVE_SPELLS.includes(spell));
        if (defensive !== undefined) {
          g.strokeStyle = "#40e040"; g.lineWidth = px(2.5);
          g.beginPath(); g.arc(p.x, p.y, r + px(5.5), 0, Math.PI * 2); g.stroke();
          const sprite = icons?.spell(auraIconKey(defensive));
          if (sprite) {
            const ix = p.x - r - px(12), iy = p.y - r - px(4);
            g.fillStyle = "#40e040"; g.fillRect(ix - px(9), iy - px(9), px(18), px(18));
            Icons.draw(g, sprite, ix, iy, px(16));
          }
        }
        if (selected) {
          g.strokeStyle = "#fff"; g.lineWidth = px(1.5);
          g.beginPath(); g.arc(p.x, p.y, r + px(3.5), 0, Math.PI * 2); g.stroke();
          // Names once per place: bots of the group within a line's height share one label
          // ("Stellena, Yegos"), so the names never lie over each other.
          const x = p.x + r + px(5), y = p.y + px(4);
          const label = names.find((each) => Math.abs(each.x - x) < px(40) && Math.abs(each.y - y) < px(13));
          if (label) label.names.push(u.name); else names.push({ x, y, names: [u.name] });
        }
      }
    }
    g.font = `bold ${px(11)}px system-ui, sans-serif`;
    for (const label of names) {
      const text = label.names.join(", ");
      g.fillStyle = "#000"; g.fillText(text, label.x + px(1), label.y + px(1));
      g.fillStyle = "#fff"; g.fillText(text, label.x, label.y);
    }
    if (this.#state.auras) for (const row of overhead.values()) drawAuraRow(g, row.x, row.y - px(14), px, row.items.slice(0, 4), this.#state.t, this.icons, this.#state.auras);
    for (const pile of piles.values()) {
      if (pile.n < 2) continue;
      g.fillStyle = "#000"; g.fillText(`×${pile.n}`, pile.x + px(11), pile.y - px(8));
      g.fillStyle = "#ffe08a"; g.fillText(`×${pile.n}`, pile.x + px(10), pile.y - px(9));
    }
    // His casts: a cast bar over him (casts.ts, castBar.ts).
    const recording = this.#state.recording;
    if (recording) {
      const bosses = new Map(frame.units.filter((u) => isLord(bossOf(recording.boss), u.kind) && u.alive).map((u) => [u.id, u]));
      for (const cast of castsAt(recording.events, this.#state.t, (id) => bosses.has(id), bossOf(recording.boss).show.swings, bossOf(recording.boss).show.casts)) {
        const p = this.toScreen(bosses.get(cast.unit)!);
        drawCastBar(g, p.x, p.y - px(22), px, cast, castName(o.spellNames, cast.spell), this.icons);
      }
    }
  }
}
