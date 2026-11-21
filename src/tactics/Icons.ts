// The tactics editor's icons, all the client's own textures with the coordinates its interface uses:
// - the raid target marks (Interface\TargetingFrame\UI-RaidTargetingIcons): TargetFrame.lua
//   SetRaidTargetIconTexture, a 4 × 4 grid of 64 px in 256 (RAID_TARGET_ICON_DIMENSION /
//   RAID_TARGET_TEXTURE_DIMENSION, RAID_TARGET_TEXTURE_COLUMNS); 8 is the skull;
// - the class icons (Interface\WorldStateFrame\Icons-Classes, as WorldStateFrame.lua uses it) at
//   Constants.lua's CLASS_ICON_TCOORDS;
// - the role icons (Interface\LFGFrame\UI-LFG-ICON-ROLES): LFGFrame.lua GetTexCoordsForRole, cells
//   of 67 px in 256 by UIParent.lua GetTexCoordsByGrid (TANK 1,2; HEALER 2,1; DAMAGER 2,2);
// - spell icons (Interface\Icons\…) from the spells' records.

import { decodeBlp } from "../render/Blp.ts";

/** A part of a texture: the image and the source rectangle in its pixels. */
export interface Sprite { image: CanvasImageSource; sx: number; sy: number; sw: number; sh: number }

/** Constants.lua CLASS_ICON_TCOORDS: left, right, top, bottom. */
const CLASS_ICON_TCOORDS: Record<string, [number, number, number, number]> = {
  WARRIOR: [0, 0.25, 0, 0.25], MAGE: [0.25, 0.49609375, 0, 0.25], ROGUE: [0.49609375, 0.7421875, 0, 0.25],
  DRUID: [0.7421875, 0.98828125, 0, 0.25], HUNTER: [0, 0.25, 0.25, 0.5], SHAMAN: [0.25, 0.49609375, 0.25, 0.5],
  PRIEST: [0.49609375, 0.7421875, 0.25, 0.5], WARLOCK: [0.7421875, 0.98828125, 0.25, 0.5], PALADIN: [0, 0.25, 0.5, 0.75],
  DEATHKNIGHT: [0.25, 0.5, 0.5, 0.75],
};

/** GetTexCoordsForRole's grid cell (column, row) per role. */
const ROLE_CELL: Record<"TANK" | "HEALER" | "DAMAGER", [number, number]> = { TANK: [1, 2], HEALER: [2, 1], DAMAGER: [2, 2] };

export class Icons {
  readonly #raid: HTMLCanvasElement;
  readonly #classes: HTMLCanvasElement;
  readonly #roles: HTMLCanvasElement;
  readonly #spells: Map<string, HTMLCanvasElement>;

  private constructor(raid: HTMLCanvasElement, classes: HTMLCanvasElement, roles: HTMLCanvasElement, spells: Map<string, HTMLCanvasElement>) {
    this.#raid = raid; this.#classes = classes; this.#roles = roles; this.#spells = spells;
  }

  /** Reads the textures; `spellIcons` names spell icons by key (e.g. "spike": "Interface\\Icons\\INV_Misc_Bone_03"). */
  static async load(read: (path: string) => Promise<Uint8Array | undefined>, spellIcons: Record<string, string>): Promise<Icons> {
    const texture = async (path: string): Promise<HTMLCanvasElement> => {
      const bytes = await read(`${path}.blp`);
      if (!bytes) throw new Error(`the client has no ${path}.blp`);
      const image = decodeBlp(bytes, path);
      const canvas = document.createElement("canvas");
      canvas.width = image.width; canvas.height = image.height;
      canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(image.pixels), image.width, image.height), 0, 0);
      return canvas;
    };
    const [raid, classes, roles, ...spells] = await Promise.all([
      texture("Interface\\TargetingFrame\\UI-RaidTargetingIcons"),
      texture("Interface\\WorldStateFrame\\Icons-Classes"),
      texture("Interface\\LFGFrame\\UI-LFG-ICON-ROLES"),
      ...Object.values(spellIcons).map(texture),
    ]);
    return new Icons(raid!, classes!, roles!, new Map(Object.keys(spellIcons).map((key, i) => [key, spells[i]!])));
  }

  #part(image: HTMLCanvasElement, left: number, right: number, top: number, bottom: number): Sprite {
    return { image, sx: left * image.width, sy: top * image.height, sw: (right - left) * image.width, sh: (bottom - top) * image.height };
  }

  /** A raid target mark, 1 (star) to 8 (skull). */
  raidTarget(index: number): Sprite {
    const i = index - 1, step = 64 / 256;
    return this.#part(this.#raid, (i % 4) * step, (i % 4) * step + step, Math.floor(i / 4) * step, Math.floor(i / 4) * step + step);
  }

  /** A class's icon by our class name ("deathknight"), or undefined for an unknown one. */
  classIcon(cls: string | undefined): Sprite | undefined {
    const coords = cls ? CLASS_ICON_TCOORDS[cls.toUpperCase()] : undefined;
    return coords ? this.#part(this.#classes, ...coords) : undefined;
  }

  role(role: "TANK" | "HEALER" | "DAMAGER"): Sprite {
    const [column, row] = ROLE_CELL[role];
    const w = 67 / 256, h = 67 / 256;
    return this.#part(this.#roles, (column - 1) * w, column * w, (row - 1) * h, row * h);
  }

  /** A spell icon loaded by its key, trimmed by 8 % each side so its frame does not show. */
  spell(key: string): Sprite | undefined {
    const image = this.#spells.get(key);
    return image ? this.#part(image, 0.08, 0.92, 0.08, 0.92) : undefined;
  }

  /** Draws a sprite centred on a point, `size` pixels wide; round clips it to a circle. */
  static draw(g: CanvasRenderingContext2D, sprite: Sprite, x: number, y: number, size: number, round = false): void {
    if (round) { g.save(); g.beginPath(); g.arc(x, y, size / 2, 0, Math.PI * 2); g.clip(); }
    g.drawImage(sprite.image, sprite.sx, sprite.sy, sprite.sw, sprite.sh, x - size / 2, y - size / 2, size, size);
    if (round) g.restore();
  }

  /** A small canvas showing a sprite, for the lists. */
  static element(sprite: Sprite, size: number): HTMLCanvasElement {
    const ratio = window.devicePixelRatio || 1;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.round(size * ratio);
    canvas.style.width = canvas.style.height = `${size}px`;
    canvas.className = "icon";
    Icons.draw(canvas.getContext("2d")!, sprite, canvas.width / 2, canvas.height / 2, canvas.width);
    return canvas;
  }
}
