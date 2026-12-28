// Where WeakAuras stand: a display's own point at its parent's middle (the screen, a group) plus its offset, and a dynamic group's children one after
// the other (WeakAuras 5.20.2: WeakAuras.lua AnchorFrame l.5608, RegionPrototype.lua UpdatePosition l.257, DynamicGroup.lua growers). Units of the
// client's interface, y upwards, from the middle of the screen. Pure.

import { num, str, type Aura, type Data } from "./model.ts";
import type { Shown } from "./state.ts";

export interface Placed { aura: Aura; shown: Shown; /** Its middle. */ x: number; y: number; width: number; height: number; scale: number; /** The top group it belongs to. */ root: string }

/** A point of a box from its middle, in halves: TOPLEFT is [-1, 1]. */
export const pointOf = (name: string): [number, number] => [/LEFT$/.test(name) ? -1 : /RIGHT$/.test(name) ? 1 : 0, /^TOP/.test(name) ? 1 : /^BOTTOM/.test(name) ? -1 : 0];

type Item = { aura: Aura; shown: Shown; width: number; height: number };
const sizeOf = (aura: Aura, shown: Shown): Item => ({ aura, shown, width: num(shown.data.width, aura.region === "text" ? 0 : 64), height: num(shown.data.height, aura.region === "text" ? 0 : 64) });

/** staggerCoefficient (DynamicGroup.lua l.361). */
const coefficient = (align: string, stagger: number): number => (align === "LEFT" ? (stagger < 0 ? 1 : 0) : align === "RIGHT" ? (stagger > 0 ? 1 : 0) : 0.5);
/** The order a centred row is filled in (centeredIndexerStart and Next, l.441–500). */
export function centred(count: number, kind: string): number[] {
  const all = Array.from({ length: count }, (_, i) => i), even = all.filter((i) => i % 2 === 1), odd = all.filter((i) => i % 2 === 0);
  return kind === "RL" ? all.reverse() : kind === "CLR" ? [...even.reverse(), ...odd] : kind === "CRL" ? [...odd.reverse(), ...even] : all;
}

/** Each child's place in a dynamic group, from the group's own point. */
export function grown(data: Data, items: readonly { width: number; height: number }[]): [number, number][] {
  const space = num(data.space), stagger = num(data.stagger), align = str(data.align, "CENTER"), grow = str(data.grow, "DOWN"), n = items.length, out: [number, number][] = [];
  const along = (dx: number, dy: number, sign: number, share: number): void => {
    let x = dx ? 0 : -(n - 1) * sign * stagger * share, y = dx ? (dx < 0 ? 1 : -1) * (n - 1) * sign * stagger * share : 0;
    for (const item of items) { out.push([x, y]); if (dx) { x += dx * (item.width + space); y += (dx < 0 ? -1 : 1) * sign * stagger; } else { x += sign * stagger; y += dy * (item.height + space); } }
  };
  switch (grow) {
    case "LEFT": along(-1, 0, -1, coefficient(align, stagger)); break;
    case "RIGHT": along(1, 0, 1, 1 - coefficient(align, stagger)); break;
    case "UP": along(0, 1, 1, 1 - coefficient(align, stagger)); break;
    case "HORIZONTAL": case "VERTICAL": {
      const flat = grow === "HORIZONTAL", length = (item: { width: number; height: number }): number => (flat ? item.width : item.height), step = flat ? stagger : -stagger;
      let at = -(items.reduce((sum, item) => sum + length(item), 0) + (n - 1) * space) / 2, side = -(step * (n - 1)) / 2;
      for (const i of centred(n, str(data.centerType, "LR"))) { at += length(items[i]!) / 2; out[i] = flat ? [at, side] : [side, at]; at += length(items[i]!) / 2 + space; side += step; }
      break;
    }
    case "CIRCLE": case "COUNTERCIRCLE": {
      const kind = str(data.constantFactor, "RADIUS"), full = data.fullCircle !== false, arc = ((full ? 360 : num(data.arcLength)) * Math.PI) / 180;
      const radius = kind === "RADIUS" || kind === "ANGLE" ? num(data.radius, 200) : n <= 1 ? 0 : (n * space) / (2 * Math.PI);
      const step = (n === 1 ? 0 : kind === "ANGLE" ? (num(data.stepAngle) * Math.PI) / 180 : arc / (full ? n : n - 1)) * (grow === "CIRCLE" ? 1 : -1), start = (num(data.rotation) * Math.PI) / 180;
      items.forEach((_, i) => out.push([radius * Math.cos(start + i * step), radius * Math.sin(start + i * step)]));
      break;
    }
    case "GRID": {
      const type = str(data.gridType, "RD"), wide = Math.max(1, num(data.gridWidth, 5)), rowFirst = /^[RLH]/.test(type), right = type.includes("L") ? -1 : 1, up = type.includes("D") ? -1 : 1;
      const w = Math.max(0, ...items.map((i) => i.width)) + num(data.columnSpace, 1), h = Math.max(0, ...items.map((i) => i.height)) + num(data.rowSpace, 1);
      items.forEach((_, i) => { const first = i % wide, second = Math.floor(i / wide); out.push([(rowFirst ? first : second) * right * w, (rowFirst ? second : first) * up * h]); });
      break;
    }
    default: along(0, -1, 1, coefficient(align, stagger)); // DOWN
  }
  return out;
}

/** Every shown display's place. `moved`: how far the player shifted a top group; `half`: half the screen in interface units. */
export function placed(auras: readonly Aura[], shown: ReadonlyMap<string, readonly Shown[]>, moved: Readonly<Record<string, { x: number; y: number }>>, half: { x: number; y: number }): Placed[] {
  const out: Placed[] = [], byId = new Map(auras.map((a) => [a.id, a])), children = new Map<string, Aura[]>();
  for (const a of auras) if (a.parent !== null) children.set(a.parent, [...(children.get(a.parent) ?? []), a]);
  const kids = (group: Aura): Aura[] => { const own = children.get(group.id) ?? [], rank = new Map(group.children.map((id, i) => [id, i])); return [...own].sort((a, b) => (rank.get(a.id) ?? 1e6) - (rank.get(b.id) ?? 1e6)); };
  const put = (item: Item, x: number, y: number, scale: number, root: string): void => {
    const [px, py] = pointOf(str(item.shown.data.selfPoint, "CENTER"));
    out.push({ aura: item.aura, shown: item.shown, x: x - (px * item.width * scale) / 2, y: y - (py * item.height * scale) / 2, width: item.width, height: item.height, scale, root });
  };
  const walk = (aura: Aura, x: number, y: number, scale: number, root: string): void => {
    const at = (data: Data): [number, number] => [x + num(data.xOffset) * scale, y + num(data.yOffset) * scale];
    if (aura.region === "group") {
      const [gx, gy] = at(aura.data), own = num(aura.data.scale, 1), inner = scale * (own > 0 && own <= 10 ? own : 1);
      for (const kid of kids(aura)) walk(kid, gx, gy, inner, root);
    } else if (aura.region === "dynamicgroup") {
      const [gx, gy] = at(aura.data), own = num(aura.data.scale, 1), inner = scale * (own > 0 && own <= 10 ? own : 1);
      let items = kids(aura).flatMap((kid) => (shown.get(kid.id) ?? []).map((s) => sizeOf(kid, s)));
      const sort = str(aura.data.sort, "none"), end = (i: Item): number => i.shown.active.expires ?? Infinity;
      if (sort === "ascending") items.sort((a, b) => end(a) - end(b) || 0); else if (sort === "descending") items.sort((a, b) => end(b) - end(a) || 0);
      if (aura.data.useLimit === true) items = items.slice(0, Math.max(0, num(aura.data.limit, items.length)));
      const [px, py] = pointOf(str(aura.data.selfPoint, "TOP"));
      grown(aura.data, items).forEach(([dx, dy], i) => {
        const item = items[i]!;
        // The child's group point lies on its place in the row.
        out.push({ aura: item.aura, shown: item.shown, width: item.width, height: item.height, scale: inner, root,
          x: gx + (dx + num(item.shown.data.xOffset) - (px * item.width) / 2) * inner, y: gy + (dy + num(item.shown.data.yOffset) - (py * item.height) / 2) * inner });
      });
    } else for (const s of shown.get(aura.id) ?? []) put(sizeOf(aura, s), ...at(s.data), scale, root);
  };
  for (const aura of auras) if (aura.parent === null || !byId.has(aura.parent)) {
    const [px, py] = pointOf(str(aura.data.anchorPoint, "CENTER")), shift = moved[aura.id];
    walk(aura, px * half.x + (shift?.x ?? 0), py * half.y + (shift?.y ?? 0), 1, aura.id);
  }
  return out;
}

/** A text's place on its display: the anchor (from the display's middle) and the text's own point. `icon`: a bar's icon square, from its middle. */
export function textPoint(part: Data, region: string, size: { width: number; height: number }, icon?: { x: number; size: number }): { x: number; y: number; point: [number, number] } {
  const anchor = str(part.anchor_point ?? part.text_anchorPoint, "CENTER"), name = anchor.replace(/^(INNER|OUTER|ICON)_/, ""), at = pointOf(name);
  let point = pointOf(str(part.text_selfPoint, "AUTO"));
  if (str(part.text_selfPoint, "AUTO") === "AUTO") {
    const away: [number, number] = [-at[0] || 0, -at[1] || 0];
    point = region === "icon" ? (/^INNER_/.test(anchor) ? at : /^OUTER_/.test(anchor) ? away : [0, 0]) : region === "aurabar" ? at : away;
  }
  const box = /^ICON_/.test(anchor) && icon ? { x: icon.x, width: icon.size, height: icon.size } : { x: 0, ...size };
  return { x: box.x + (at[0] * box.width) / 2 + num(part.text_anchorXOffset), y: (at[1] * box.height) / 2 + num(part.text_anchorYOffset), point };
}
