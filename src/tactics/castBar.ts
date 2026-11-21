// An enemy's cast bar on the tactics editor's maps (2D and the 3D view's overlay), over his head: the
// spell's icon, a gold bar filling while he casts (the colours of the training HUD's boss cast bar,
// src/training/Hud.ts), the spell's own name from Spell.dbc. An instant spell shows a full bar that
// fades out (casts.ts: INSTANT_SHOWN).

import { MARROWGAR } from "../engine/bosses/marrowgar/script.ts";
import { Icons } from "./Icons.ts";
import type { ShownCast } from "./casts.ts";

/** The boss's spells a cast bar can show (their names and icons are loaded at the start). */
export const CAST_SPELLS: readonly number[] = [MARROWGAR.spells.boneStorm, MARROWGAR.spells.boneSpikeGraveyard, MARROWGAR.spells.coldflame, MARROWGAR.spells.coldflameStorm];

/** A cast spell's name from the loaded ones; a spell outside CAST_SPELLS is an error. */
export function castName(names: ReadonlyMap<number, string>, spell: number): string {
  const name = names.get(spell);
  if (name === undefined) throw new Error(`spell ${spell} is cast but not in CAST_SPELLS`);
  return name;
}

/** The key a cast spell's icon is loaded under (Icons.load). */
export const castIconKey = (spell: number): string => `cast:${spell}`;

/** Draws the bar centred above (x, y) in canvas pixels; `px` scales CSS pixels to the canvas. */
export function drawCastBar(g: CanvasRenderingContext2D, x: number, y: number, px: (n: number) => number,
  cast: ShownCast, name: string, icons: Icons | undefined): void {
  const w = px(150), h = px(16), icon = px(20);
  const left = x - (w + icon) / 2 + icon, top = y - h;
  g.save();
  if (cast.ms === 0) g.globalAlpha = Math.max(0, 1 - cast.progress);
  g.fillStyle = "rgba(0, 0, 0, 0.75)";
  g.fillRect(left - icon - px(1), top - (icon - h) / 2 - px(1), w + icon + px(2), icon + px(2));
  const sprite = icons?.spell(castIconKey(cast.spell));
  if (sprite) Icons.draw(g, sprite, left - icon / 2, top + h / 2, icon);
  const fill = g.createLinearGradient(0, top, 0, top + h);
  fill.addColorStop(0, "#ffd34a"); fill.addColorStop(1, "#c78a10");
  g.fillStyle = fill;
  g.fillRect(left + px(1), top, (w - px(2)) * (cast.ms === 0 ? 1 : Math.min(1, cast.progress)), h);
  g.strokeStyle = "#8a6a20"; g.lineWidth = px(1);
  g.strokeRect(left + px(0.5), top + px(0.5), w - px(1), h - px(1));
  g.font = `bold ${px(11)}px system-ui, sans-serif`;
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = "#000"; g.fillText(name, left + w / 2 + px(1), top + h / 2 + px(1), w - px(6));
  g.fillStyle = "#fff"; g.fillText(name, left + w / 2, top + h / 2, w - px(6));
  g.restore();
}
