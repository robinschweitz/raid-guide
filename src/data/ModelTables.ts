// Which model a unit or game object shows (3.3.5a DBCs, from the locale's chain):
//
// - CreatureDisplayInfo.dbc: 1 model (CreatureModelData id), 3 extra display (CreatureDisplayInfoExtra,
//   the composed humanoids), 4 scale (f32), 6..8 the three skin textures (names without folder or
//   extension: the model's folder and `.blp` complete them).
// - CreatureModelData.dbc: 2 model path (often `.mdx`; the file is the `.m2`), 4 model scale (f32),
//   17..22 the model's box (GeoBox: min x, y, z, max x, y, z; the selection circle's size, Selection.ts).
//
// A unit's model scale (Wow.exe 0x71c110): the race's own display scale for a composed humanoid
// (0x71c050, through CreatureDisplayInfoExtra and ChrRaces; 1 otherwise) x the model's scale x the
// display's scale, 1 when that is not positive; OBJECT_FIELD_SCALE_X multiplies it when drawn.
// Not built here: the composed humanoid's race factor (taken as 1).
// - GameObjectDisplayInfo.dbc: 1 model path (an M2 or a WMO).

import { Dbc } from "./Dbc.ts";

export interface CreatureModel {
  model: string;
  scale: number;
  /** Full texture paths for the model's skin textures (M2 texture types 11, 12, 13). */
  skins: [string | undefined, string | undefined, string | undefined];
  /** CreatureDisplayInfoExtra id of a composed humanoid, or 0. */
  extra: number;
  /** CreatureDisplayInfo.dbc CreatureModelAlpha over 255: 1 opaque (a Ghost Wolf 0.4). */
  opacity: number;
  /** How spell effects take their size from the body (CreatureModelData.dbc). */
  effects: EffectSizes;
}

export interface EffectSizes {
  /** Field 24: the size of an effect on one of its attachment points (Festergut and Rotface 0.3; Wow.exe 0x6f8c50, record + 0x60). */
  attached: number;
  /** Field 23: the size of one planted at its feet (Sindragosa 0.4; 0x6f7950, record + 0x5c). */
  world: number;
  /** Field 1, flag 0x10 (the druids' bear): nothing shows on its hands, points 1 and 2 (0x6f8c50). */
  bareHands: boolean;
}

export const MODEL_TABLE_FILES = ["CreatureDisplayInfo.dbc", "CreatureModelData.dbc", "GameObjectDisplayInfo.dbc"] as const;

export class ModelTables {
  readonly #display: Dbc;
  readonly #models: Dbc;
  readonly #gameObjects: Dbc;

  constructor(display: Dbc, models: Dbc, gameObjects: Dbc) {
    this.#display = display;
    this.#models = models;
    this.#gameObjects = gameObjects;
  }

  static async load(read: (path: string) => Promise<Uint8Array | undefined>): Promise<ModelTables> {
    const [display, models, gameObjects] = await Promise.all(MODEL_TABLE_FILES.map(async (file) => {
      const bytes = await read(`DBFilesClient\\${file}`);
      if (!bytes) throw new Error(`The client has no DBFilesClient\\${file}`);
      return new Dbc(bytes, file);
    }));
    return new ModelTables(display!, models!, gameObjects!);
  }

  creature(displayId: number): CreatureModel | undefined {
    const row = this.#display.row(displayId);
    if (row === undefined) return undefined;
    const modelRow = this.#models.row(this.#display.u32(row, 1));
    if (modelRow === undefined) return undefined;
    const model = this.#models.string(modelRow, 2).replace(/\.(mdx|mdl)$/i, ".m2");
    const folder = model.slice(0, model.lastIndexOf("\\") + 1);
    const skin = (field: number) => {
      const name = this.#display.string(row, field);
      return name ? `${folder}${name}.blp` : undefined;
    };
    const scale = this.#models.f32(modelRow, 4) * this.#display.f32(row, 4);
    return { model, scale: scale > 0 ? scale : 1, skins: [skin(6), skin(7), skin(8)], extra: this.#display.u32(row, 3), opacity: this.#display.u32(row, 5) / 255,
      effects: { attached: this.#models.f32(modelRow, 24), world: this.#models.f32(modelRow, 23), bareHands: (this.#models.u32(modelRow, 1) & 0x10) !== 0 } };
  }

  /** A display's model box (CreatureModelData GeoBox), or undefined for an unknown display. */
  geoBox(displayId: number): [number, number, number, number, number, number] | undefined {
    const row = this.#display.row(displayId);
    const modelRow = row === undefined ? undefined : this.#models.row(this.#display.u32(row, 1));
    if (modelRow === undefined) return undefined;
    const f = (field: number) => this.#models.f32(modelRow, field);
    return [f(17), f(18), f(19), f(20), f(21), f(22)];
  }

  gameObject(displayId: number): string | undefined {
    const row = this.#gameObjects.row(displayId);
    if (row === undefined) return undefined;
    const model = this.#gameObjects.string(row, 1);
    return model ? model.replace(/\.(mdx|mdl)$/i, ".m2") : undefined;
  }
}
