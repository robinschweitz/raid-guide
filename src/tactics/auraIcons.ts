// Aura icons over a unit's head on the maps (owner, 22 Nov 2026: "die Icons der Debuffs auch direkt über
// dem Kopf des Spielers"), switched on by the page: a row of small icons, the boss's debuffs edged red,
// the raid's own defensives green, with the seconds left. The raid frames show the same auras.

import { Icons } from "./Icons.ts";
import { auraIconKey } from "./RaidFrames.ts";

/** Which auras the maps show over heads (the module's HUD spells and the defensives), and which are the raid's own. */
export interface AuraShow { shown: ReadonlySet<number>; own: ReadonlySet<number> }

export interface AuraItem { spell: number; end: number | null }

/** A unit's auras the maps show, at most `max`. */
export function auraItems(u: { auras: readonly number[]; auraEnds: readonly (number | null)[] }, show: AuraShow, max = 4): AuraItem[] {
  return u.auras.map((spell, i) => ({ spell, end: u.auraEnds[i] ?? null })).filter((a) => show.shown.has(a.spell)).slice(0, max);
}

/** Draws a row of aura icons centred on x, its bottom edge at y. */
export function drawAuraRow(g: CanvasRenderingContext2D, x: number, y: number, px: (n: number) => number, items: readonly AuraItem[], t: number, icons: Icons | undefined, show: AuraShow): void {
  if (!items.length) return;
  const size = px(15), gap = px(2);
  const width = items.length * size + (items.length - 1) * gap;
  let left = x - width / 2;
  g.font = `bold ${px(9)}px system-ui, sans-serif`;
  g.textAlign = "right";
  for (const a of items) {
    const top = y - size;
    g.fillStyle = show.own.has(a.spell) ? "#40d040" : "#e03030";
    g.fillRect(left - px(1), top - px(1), size + px(2), size + px(2));
    const sprite = icons?.spell(auraIconKey(a.spell));
    if (sprite) Icons.draw(g, sprite, left + size / 2, top + size / 2, size);
    else { g.fillStyle = "#222"; g.fillRect(left, top, size, size); }
    if (a.end !== null) {
      const text = String(Math.max(0, Math.ceil((a.end - t) / 1000)));
      g.fillStyle = "#000"; g.fillText(text, left + size + px(1), top + size + px(1));
      g.fillStyle = "#fff"; g.fillText(text, left + size, top + size);
    }
    left += size + gap;
  }
  g.textAlign = "start";
}

/**
 * A health bar over a creature's head (owner, 22 Nov 2026: "wenn gewollt sollte man auch das Leben direkt
 * über den Köpfen der Adds sehen"): centred on x, its bottom edge at y, with the share in the page's
 * number format.
 */
export function drawHealthBar(g: CanvasRenderingContext2D, x: number, y: number, px: (n: number) => number, share: number, text: string): void {
  const w = px(44), h = px(9), left = x - w / 2, top = y - h;
  g.fillStyle = "#000"; g.fillRect(left - px(1), top - px(1), w + px(2), h + px(2));
  g.fillStyle = "#b02020"; g.fillRect(left, top, w * Math.max(0, Math.min(1, share)), h);
  g.font = `bold ${px(8)}px system-ui, sans-serif`;
  g.textAlign = "center";
  g.fillStyle = "#000"; g.fillText(text, x + px(1), top + h - px(1));
  g.fillStyle = "#fff"; g.fillText(text, x, top + h - px(2));
  g.textAlign = "start";
}
