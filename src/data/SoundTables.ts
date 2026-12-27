// The client's sound tables: which file a sound id plays, and which ids weapons, armour, creatures and spell kits name.
//
// SoundEntries.dbc (3.3.5a, 30 fields): 0 id, 1 type, 2 name, 3–12 files, 13–22 their frequencies, 23 directory, 24 volume (float), 25 flags,
//   26 minimum distance (float), 27 distance cutoff (float), 28 EAX, 29 SoundEntriesAdvanced id.
// WeaponImpactSounds.dbc: 1 weapon subclass, 2 metal weapon, 3–12 sounds by what is hit, 13–22 the critical ones.
// WeaponSwingSounds2.dbc: 1 weapon size, 2 critical, 3 sound. ItemSubClass.dbc: 0 class, 1 subclass, 9 weapon size.
// Material.dbc: 1 flags (1 metal, 2 plate, 4 chain). CreatureDisplayInfo.dbc: 1 model, 2 sound data (before the model's); CreatureModelData.dbc:
// 13 sound data. CreatureSoundData.dbc: 1 exertion, 2 its critical, 3 injury, 4 critical, 5 crushing, 6 death, 10 aggro, 19–22 the attacks'
// own sounds, 25 impact type. The columns are those Wow.exe reads (0x7461e0, 0x7474b0, 0x756240, 0x7463e0).
// 0x7474b0, 0x732650): 9 what its feet sound like, 14–18 its fidgets, 33 its birth, 34 a spell let go, 35 diving, 36 lying under.
// A foot on the ground (0x4cf170): FootstepTerrainLookup.dbc 1 the creature's feet, 2 the ground's sound, 3 on dry ground, 4 in water; the ground's
// sound is TerrainType.dbc 4. A body on the ground (0x746610): DeathThudLookups.dbc 1 the body's size, 2 the ground's sound, 3 dry, 4 in water; the size is
// CreatureDisplayInfo.dbc 10, or its model's (CreatureModelData.dbc 3) where that is -1 (0x754f40). GroundEffectTexture.dbc 10: a terrain layer's kind of ground.
// ZoneMusic.dbc: 2–3 the shortest and 4–5 the longest silence between two pieces (day, night), 6–7 the sound. SoundAmbience.dbc: 1–2 the sound.

import { Dbc } from "./Dbc.ts";

export interface SoundEntry { id: number; files: { path: string; weight: number }[]; volume: number; flags: number; min: number; cutoff: number }

/** What a creature's or player's model sounds like (CreatureSoundData.dbc), 0 for none. */
export interface VoiceSounds {
  exertion: number; exertionCritical: number; injury: number; injuryCritical: number; death: number; aggro: number;
  attacks: readonly [number, number, number, number];
  impact: number;
  feet: number; fidgets: readonly number[]; birth: number; letGo: number; dive: number; under: number;
}

export class SoundTables {
  readonly #tables: Readonly<Record<string, Dbc>>;
  readonly #entries = new Map<number, SoundEntry | undefined>();
  readonly #names = new Map<string, number>();
  readonly #impacts = new Map<string, number>();
  readonly #swings = new Map<string, number>();
  readonly #sizes = new Map<number, number>();

  constructor(tables: Readonly<Record<string, Dbc>>) {
    this.#tables = tables;
    const impacts = tables["WeaponImpactSounds"]!, swings = tables["WeaponSwingSounds2"]!, sub = tables["ItemSubClass"]!;
    for (let r = 0; r < impacts.recordCount; r++) {
      for (let k = 0; k < 20; k++) this.#impacts.set(`${impacts.u32(r, 1)}:${impacts.u32(r, 2)}:${k % 10}:${k < 10 ? 0 : 1}`, impacts.u32(r, 3 + k));
    }
    for (let r = 0; r < swings.recordCount; r++) this.#swings.set(`${swings.u32(r, 1)}:${swings.u32(r, 2)}`, swings.u32(r, 3));
    for (let r = 0; r < sub.recordCount; r++) if (sub.u32(r, 0) === 2) this.#sizes.set(sub.u32(r, 1), sub.u32(r, 9));
    const entries = tables["SoundEntries"]!;
    for (let r = 0; r < entries.recordCount; r++) { const name = entries.string(r, 2); if (name.startsWith("(DONOTRENAME)")) this.#names.set(name.slice(13), entries.u32(r, 0)); }
  }

  static async load(read: (path: string) => Promise<Uint8Array | undefined>): Promise<SoundTables> {
    const names = ["SoundEntries", "WeaponImpactSounds", "WeaponSwingSounds2", "ItemSubClass", "Material", "CreatureDisplayInfo", "CreatureModelData", "CreatureSoundData", "ZoneMusic", "SoundAmbience", "TerrainType", "FootstepTerrainLookup", "DeathThudLookups", "GroundEffectTexture"];
    const files = await Promise.all(names.map(async (name) => {
      const bytes = await read(`DBFilesClient\\${name}.dbc`);
      if (!bytes) throw new Error(`the client has no DBFilesClient\\${name}.dbc`);
      return [name, new Dbc(bytes, `${name}.dbc`)] as const;
    }));
    return new SoundTables(Object.fromEntries(files));
  }

  entry(id: number): SoundEntry | undefined {
    if (!this.#entries.has(id)) {
      const dbc = this.#tables["SoundEntries"]!, row = id > 0 ? dbc.row(id) : undefined;
      const files: SoundEntry["files"] = [];
      if (row !== undefined) for (let i = 0; i < 10; i++) {
        const name = dbc.u32(row, 3 + i) ? dbc.string(row, 3 + i) : "";
        if (name) files.push({ path: `${dbc.string(row, 23)}\\${name}`, weight: dbc.u32(row, 13 + i) });
      }
      this.#entries.set(id, row === undefined || !files.length ? undefined : { id, files, volume: dbc.f32(row, 24), flags: dbc.u32(row, 25), min: dbc.f32(row, 26), cutoff: dbc.f32(row, 27) });
    }
    return this.#entries.get(id);
  }

  /** The entry's own name in the client's data (one for every language). */
  name(id: number): string { const dbc = this.#tables["SoundEntries"]!, row = dbc.row(id); return row === undefined ? "" : dbc.string(row, 2).replace("(DONOTRENAME)", ""); }

  /** One of the sounds the client's code plays by name ("Combat Miss 1H", "AbsorbGetHit"). */
  named(name: string): number { return this.#names.get(name) ?? 0; }

  /** A weapon on what it hits (0 flesh, 1 chain, 2 plate, 3 metal and 4 wooden shield, 5 metal and 6 wooden weapon, 7–9 a creature's hide). */
  impact(subclass: number, metal: boolean, on: number, critical: boolean): number { return this.#impacts.get(`${subclass}:${metal ? 1 : 0}:${on}:${critical ? 1 : 0}`) ?? 0; }

  swing(size: number, critical: boolean): number { return this.#swings.get(`${size}:${critical ? 1 : 0}`) ?? 0; }

  /** ItemSubClass.dbc's size of a weapon: 0 light, 1 middle, 2 heavy. */
  weaponSize(subclass: number): number | undefined { return this.#sizes.get(subclass); }

  material(id: number): number { const dbc = this.#tables["Material"]!, row = dbc.row(id); return row === undefined ? 0 : dbc.u32(row, 1); }

  /** The sounds of a display: its own, else its model's. */
  voice(display: number): VoiceSounds | undefined {
    const displays = this.#tables["CreatureDisplayInfo"]!, models = this.#tables["CreatureModelData"]!, data = this.#tables["CreatureSoundData"]!;
    const row = displays.row(display);
    if (row === undefined) return undefined;
    const model = models.row(displays.u32(row, 1)), id = displays.u32(row, 2) || (model === undefined ? 0 : models.u32(model, 13)), at = data.row(id);
    if (at === undefined) return undefined;
    const f = (column: number) => data.u32(at, column);
    return { exertion: f(1), exertionCritical: f(2), injury: f(3), injuryCritical: f(4), death: f(6), aggro: f(10), attacks: [f(19), f(20), f(21), f(22)], impact: f(25), feet: f(9), fidgets: [14, 15, 16, 17, 18].map(f), birth: f(33), letGo: f(34), dive: f(35), under: f(36) };
  }

  /** The sound of a kind of ground (TerrainType.dbc id). */
  #ground(kind: number): number | undefined { const dbc = this.#tables["TerrainType"]!, row = dbc.row(kind); return row === undefined ? undefined : dbc.u32(row, 4); }
  #look(table: string, first: number, ground: number): number {
    const dbc = this.#tables[table]!, sound = this.#ground(ground);
    for (let r = 0; sound !== undefined && r < dbc.recordCount; r++) if (dbc.u32(r, 1) === first && dbc.u32(r, 2) === sound) return dbc.u32(r, 3);
    return 0;
  }
  /** A foot on dry ground of a kind. */
  footstep(feet: number, ground: number): number { return feet ? this.#look("FootstepTerrainLookup", feet, ground) : 0; }
  /** A display's body falling on dry ground of a kind. */
  thud(display: number, ground: number): number { const size = this.size(display); return size === undefined ? 0 : this.#look("DeathThudLookups", size, ground); }
  size(display: number): number | undefined {
    const displays = this.#tables["CreatureDisplayInfo"]!, models = this.#tables["CreatureModelData"]!, row = displays.row(display);
    if (row === undefined) return undefined;
    const own = displays.i32(row, 10), model = models.row(displays.u32(row, 1));
    return own !== -1 ? own : model === undefined ? undefined : models.u32(model, 3);
  }
  /** The kind of ground of a terrain layer (GroundEffectTexture.dbc id). */
  groundEffect(id: number): number | undefined { const dbc = this.#tables["GroundEffectTexture"]!, row = dbc.row(id); return row === undefined ? undefined : dbc.u32(row, 10); }

  ambience(id: number): number { const dbc = this.#tables["SoundAmbience"]!, row = dbc.row(id); return row === undefined ? 0 : dbc.u32(row, 1); }

  music(id: number): { sound: number; silence: readonly [number, number] } | undefined {
    const dbc = this.#tables["ZoneMusic"]!, row = dbc.row(id);
    return row === undefined ? undefined : { sound: dbc.u32(row, 6), silence: [dbc.u32(row, 2), dbc.u32(row, 4)] };
  }
}
