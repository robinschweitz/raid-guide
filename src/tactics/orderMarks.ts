// The picked order on both maps: its numbered places with who runs to each, every spot it sent someone to in the run (small crosses), and at the
// timeline's moment the ways: where someone stood when it sent him off (a hollow dot), the way walked, and what is left of it (dashed).

import type { MapPoint, MapOrder } from "./MapSurface.ts";

export const PLACE_HIT = 11;

export interface MarkPen {
  g: CanvasRenderingContext2D;
  px(n: number): number;
  /** The overlay's pixel for a point of the floor; undefined: not in view. */
  at(p: MapPoint): MapPoint | undefined;
  color(slot: string | null): string;
}

function shadowed(g: CanvasRenderingContext2D, px: (n: number) => number, text: string, x: number, y: number, color: string): void {
  g.fillStyle = "#000"; g.fillText(text, x + px(1), y + px(1));
  g.fillStyle = color; g.fillText(text, x, y);
}

export function drawOrder({ g, px, at, color }: MarkPen, order: MapOrder): void {
  g.save();
  g.lineCap = "round"; g.lineJoin = "round";
  for (const goal of order.goals) {
    const q = at(goal);
    if (!q) continue;
    const r = px(3);
    for (const [stroke, width] of [["rgba(0, 0, 0, 0.6)", 3], ["rgba(255, 210, 0, 0.75)", 1.25]] as const) {
      g.strokeStyle = stroke; g.lineWidth = px(width);
      g.beginPath(); g.moveTo(q.x - r, q.y - r); g.lineTo(q.x + r, q.y + r); g.moveTo(q.x + r, q.y - r); g.lineTo(q.x - r, q.y + r); g.stroke();
    }
  }
  // Names at a way's end, those that end together in one label.
  const ends: { x: number; y: number; names: string[] }[] = [];
  for (const way of order.ways) {
    const path = way.path.map(at).filter((p) => p !== undefined), now = path.at(-1), to = way.to ? at(way.to) : undefined, own = color(way.slot);
    const trace = (points: readonly MapPoint[], width: number, stroke: string) => {
      g.strokeStyle = stroke; g.lineWidth = px(width);
      g.beginPath(); points.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke();
    };
    if (path.length > 1) {
      trace(path, 5, "rgba(0, 0, 0, 0.55)"); trace(path, 2.5, own);
      g.fillStyle = "rgba(0, 0, 0, 0.55)"; g.strokeStyle = own; g.lineWidth = px(2);
      g.beginPath(); g.arc(path[0]!.x, path[0]!.y, px(4), 0, Math.PI * 2); g.fill(); g.stroke();
    }
    if (!now || !to) continue;
    g.setLineDash(way.kind === "act" ? [px(2), px(4)] : [px(6), px(5)]);
    trace([now, to], 3.5, "rgba(0, 0, 0, 0.55)"); trace([now, to], 1.75, own);
    g.setLineDash([]);
    const length = Math.hypot(to.x - now.x, to.y - now.y);
    if (length > px(10)) {
      const head = Math.atan2(to.y - now.y, to.x - now.x), r = px(8);
      g.fillStyle = own; g.beginPath(); g.moveTo(to.x, to.y);
      g.lineTo(to.x + Math.cos(head + 2.7) * r, to.y + Math.sin(head + 2.7) * r); g.lineTo(to.x + Math.cos(head - 2.7) * r, to.y + Math.sin(head - 2.7) * r); g.fill();
    }
    if (way.kind !== "walk" || way.placed) continue;
    const end = ends.find((e) => Math.hypot(e.x - to.x, e.y - to.y) < px(14));
    if (end) end.names.push(way.name); else ends.push({ x: to.x, y: to.y, names: [way.name] });
  }
  order.places.forEach((place, i) => {
    const q = at(place);
    if (!q) return;
    const taken = place.who.length > 0;
    g.fillStyle = taken ? "#ffd200" : "rgba(13, 17, 23, 0.8)"; g.strokeStyle = "#ffd200"; g.lineWidth = px(2);
    g.beginPath(); g.arc(q.x, q.y, px(PLACE_HIT), 0, Math.PI * 2); g.fill(); g.stroke();
    g.font = `bold ${px(11)}px system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = taken ? "#000" : "#ffd200"; g.fillText(String(i + 1), q.x, q.y);
    if (taken) shadowed(g, px, place.who.join(", "), q.x, q.y + px(21), "#ffe89a");
  });
  g.font = `bold ${px(11)}px system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "alphabetic";
  // More than three together are a group: how many.
  for (const end of ends) shadowed(g, px, end.names.length > 3 ? `${end.names.slice(0, 2).join(", ")} +${end.names.length - 2}` : end.names.join(", "), end.x, end.y - px(12), "#fff");
  g.restore();
}
