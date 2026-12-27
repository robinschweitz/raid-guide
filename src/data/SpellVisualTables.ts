// What a spell shows (3.3.5a DBCs), after Onixaz/benilla-wotlk benilla-formats spell_visual (the
// 12340 record readers at 0x8b93f0, 0x8b9120, 0x8b8fe0):
//
// - SpellVisual.dbc (32 fields): 1 precast kit, 2 cast kit, 3 impact kit, 4 state kit (an aura's),
//   5 state-done kit, 6 channel kit, 7 has missile, 8 missile model (SpellVisualEffectName),
//   10 missile destination attachment (an index into MISSILE_ATTACH_TABLE, or the attachment id
//   itself under flag 0x200), 13 flags, 14 caster impact kit, 15 target impact kit, 16 missile
//   source attachment (same encoding, -1 none), 23 instant area kit, 24 impact area kit,
//   25 persistent area kit, 26–28 the missile's cast offset, 29–31 its impact offset.
// - SpellVisualKit.dbc (38 fields): 1 start animation, 2 animation (AnimationData ids, -1 none);
//   effect slots 3 head, 4 chest, 5 base, 6 left hand, 7 right hand, 8 breath, 11–13 special 1–3
//   on the attachments KIT_SLOT_ATTACHMENTS; 9 and 10 the left and right weapon effects (at the
//   left and right hand, 2 and 1); 14 the world effect (planted at the unit's feet in the world);
//   17–20 four CharProc types (-1 none), 21–24, 25–28, 29–32, 33–36 their four float parameters.
//   CharProc 14 makes the body translucent: parameter 0 the alpha factor, parameter 2 the fade in
//   whole ms (0: 1000), a ghost's 0.5 and stealth's 0.3 (benilla-wotlk aura_visual.rs). The dispatcher is 0x7265c0: 0 and 12 a beam
//   (parameter 0 the SpellChainEffects row, 2 it lasts as long as the kit, 3 every hop leaves the caster), 1 a colour the body is
//   multiplied with (parameter 0, 0xRRGGBB) while the spell is on it, 11 how fast the body's animation runs (0: it stands still, an Ice
//   Tomb), 13 a flash of a colour (parameter 1 how long it stays, 2 how long it fades, in s). 8 a streak behind the weapons (parameter 0 its colour, 2 how long in ms, 3 how
//   opaque of 255). Not built: 7 (feign death), 15 (a fade out and back).
// - SpellVisualEffectName.dbc (7 fields): 2 model path (.mdx: the file is the .m2), 4 scale, 5 and 6 the
//   least and the most it is drawn at (0x6f8ae0, 0x6f8c50).
// - SpellVisualKitModelAttach.dbc (10 fields): further effect models of a kit: 1 the kit, 2 the effect name, 3 the attachment id (-1: none; taken
//   for the world effect [I]), 4–6 an offset from it, 7–9 its yaw, pitch and roll. Defile, the ooze puddles, the portals and most other ground
//   effects of Icecrown have their model only here.
// - SpellMissileMotion.dbc (5 fields): 2 the script (MissileMotion.ts), 4 how many missiles fly; SpellVisual column 21 names it.

import { readChainEffects, type ChainEffect } from "./ChainEffects.ts";
import { Dbc } from "./Dbc.ts";
import { compileMotion, type Motion } from "./MissileMotion.ts";

export const SPELL_VISUAL_FILES = ["SpellVisual.dbc", "SpellVisualKit.dbc", "SpellVisualEffectName.dbc", "SpellVisualKitModelAttach.dbc", "SpellMissileMotion.dbc", "SpellChainEffects.dbc", "SpellVisualKitAreaModel.dbc"] as const;

/** The kit columns of the attached effect slots and each slot's M2 attachment (the client's slot walk, 0x745230). */
const KIT_SLOT_COLUMNS = [3, 4, 5, 6, 7, 8, 11, 12, 13];
export const KIT_SLOT_ATTACHMENTS = [0x14, 0x22, 0x13, 0x15, 0x16, 0x11, 0x17, 0x18, 0x19];
/** The attachments of kit columns 9 and 10, the weapon effects (left, right hand). */
const WEAPON_EFFECT_ATTACHMENTS = [2, 1];
/** The client's missile destination attachments (0xadaa20), indexed by SpellVisual column 10. */
export const MISSILE_ATTACH_TABLE = [0x14, 0x22, 0x13, 0x15, 0x16, 0x11, 0x17, 0x18, 0x19, 0x0f, 0x10, 0x25, 0x26, 0x16, 0x2f, 0x30];
/** Where a kit's world effect goes: in the world at the unit's feet, not on a bone. */
export const WORLD_EFFECT = -1;

export interface SpellVisual {
  precast: number; cast: number; impact: number; state: number; stateDone: number; channel: number;
  /** The missile's model (an effect name id), 0 for none. */
  missileModel: number;
  /** Where the missile flies to on the target, and where it leaves the caster (attachment ids). */
  missileDestination: number | undefined;
  missileSource: number | undefined;
  /** A beam's ends off those attachments, in their axes (columns 26–31, y turned round: 0x7fc6d8). */
  sourceOffset: readonly [number, number, number];
  targetOffset: readonly [number, number, number];
  /** The missile's motion (SpellMissileMotion id), 0 for the straight way. */
  missileMotion: number;
  /** Column 11: what it sounds like in flight (SoundEntries id, 0 none). */
  missileSound: number;
  /** The impact kits of a hit that is the caster and of any other (0: the common one, `impact`; 0x800d00). */
  casterImpact: number; targetImpact: number;
  /** Column 13: 0x1 a spell with a destination still sends a missile to each unit, 0x100 none to a destination nobody was hit at (0x7fffb0). */
  flags: number;
  instantArea: number; impactArea: number; persistentArea: number;
}

export interface KitEffect {
  attachment: number;
  model: string;
  scale: number;
  /** The least and the most it is drawn at in the world (`drawnScale`). */
  least: number; most: number;
  /** Off the attachment: x, y, z in its own axes, then yaw, pitch and roll (SpellVisualKitModelAttach). */
  offset?: readonly [number, number, number, number, number, number];
}

/** An effect's size in the world, kept between its least and most (0x6f8ae0, 0x6f8c50; one of nothing is left alone). */
export function drawnScale(size: number, { least, most }: { least: number; most: number }): number {
  return size <= 1e-6 ? size : size > most ? most : size < least ? least : size;
}

export interface SpellVisualKit {
  /** AnimationData ids the unit plays: at a precast's start, and the kit's own; undefined for none. */
  startAnimation: number | undefined;
  animation: number | undefined;
  /** Effect models and the attachment each hangs on (WORLD_EFFECT: in the world). */
  effects: KitEffect[];
  /** Field 15: its sound (SoundEntries.dbc). */
  sound?: number;
  /** CharProc 14: the body's alpha while the kit plays, and its fade in ms. */
  alpha?: { factor: number; fadeMs: number };
  /** CharProc 1: the colour the body is multiplied with (0–1 each). */
  tint?: Colour;
  /** CharProc 11: how fast the body's animation runs. */
  rate?: number;
  /** CharProc 13: a colour the body flashes in, how long it stays and how long it fades (ms). */
  flash?: { colour: Colour; stay: number; fade: number };
  /** CharProc 9: what falls about a ground effect, and how many of them a second (Wow.exe 0x704f60 on to 0x7fbd70). */
  shards?: { model: string; rate: number };
  /** CharProc 8: the streak its weapons leave (WeaponTrail.ts). */
  trail?: { colour: Colour; opacity: number; ms: number };
  /** CharProc 0 and 12: its beams, each one row of SpellChainEffects and those drawn with it. */
  beams?: readonly BeamDef[];
}

export type Colour = readonly [number, number, number];
export interface BeamDef {
  rows: readonly ChainEffect[];
  /** It lasts as long as the kit (a channel's), not one life of its row. */
  lasting: boolean;
  /** Every hop leaves the caster, not the one before. */
  fromCaster: boolean;
}

const CHAR_PROC = { beam: 0, tint: 1, shards: 9, rate: 11, beamToo: 12, trail: 8, flash: 13, alpha: 14 } as const;
const colour = (packed: number): Colour => [((packed >>> 16) & 0xff) / 255, ((packed >>> 8) & 0xff) / 255, (packed & 0xff) / 255];

const m2Path = (path: string): string => path.replace(/\.(mdx|mdl)$/i, ".m2");

export class SpellVisualTables {
  readonly #visuals: Dbc;
  readonly #kits: Dbc;
  readonly #names: Dbc;
  readonly #attached = new Map<number, KitEffect[]>();
  readonly #motions: Dbc;
  readonly #motionCache = new Map<number, { run: Motion; count: number } | undefined>();
  readonly #chains: ReadonlyMap<number, ChainEffect>;
  readonly #areaModels: readonly string[];
  readonly #kitCache = new Map<number, SpellVisualKit | undefined>();

  constructor(visuals: Dbc, kits: Dbc, names: Dbc, attach: Dbc, motions: Dbc, chains: ReadonlyMap<number, ChainEffect>, areaModels: Dbc) {
    this.#chains = chains;
    // The shards' parameter is the row's place in the file, not its id; one outside it takes the first (0x7fbd70).
    this.#areaModels = Array.from({ length: areaModels.recordCount }, (_, row) => m2Path(areaModels.string(row, 1)));
    const expect = (dbc: Dbc, fields: number) => {
      if (dbc.fieldCount !== fields) throw new Error(`${dbc.name} has ${dbc.fieldCount} fields, not ${fields}`);
    };
    expect(visuals, 32);
    expect(kits, 38);
    expect(names, 7);
    this.#visuals = visuals;
    this.#kits = kits;
    this.#names = names;
    expect(attach, 10);
    expect(motions, 5);
    this.#motions = motions;
    for (let row = 0; row < attach.recordCount; row++) {
      const effect = this.effect(attach.u32(row, 2));
      if (!effect) continue;
      const at = [4, 5, 6, 7, 8, 9].map((field) => attach.f32(row, field)) as unknown as NonNullable<KitEffect["offset"]>;
      const list = this.#attached.get(attach.u32(row, 1)) ?? [];
      list.push({ attachment: attach.i32(row, 3), ...effect, ...(at.some((v) => v !== 0) ? { offset: at } : {}) });
      this.#attached.set(attach.u32(row, 1), list);
    }
  }

  /** A missile motion's script and how many missiles fly by it. */
  motion(id: number): { run: Motion; count: number } | undefined {
    if (this.#motionCache.has(id)) return this.#motionCache.get(id);
    const row = id > 0 ? this.#motions.row(id) : undefined;
    const run = row === undefined ? undefined : compileMotion(this.#motions.string(row, 2));
    const motion = run && { run, count: Math.max(1, this.#motions.u32(row!, 4)) };
    this.#motionCache.set(id, motion);
    return motion;
  }

  static async load(read: (path: string) => Promise<Uint8Array | undefined>): Promise<SpellVisualTables> {
    const [visuals, kits, names, attach, motions, chains, areaModels] = await Promise.all(SPELL_VISUAL_FILES.map(async (file) => {
      const bytes = await read(`DBFilesClient\\${file}`);
      if (!bytes) throw new Error(`The client has no DBFilesClient\\${file}`);
      return bytes;
    }));
    const dbc = (bytes: Uint8Array | undefined, i: number) => new Dbc(bytes!, SPELL_VISUAL_FILES[i]!);
    return new SpellVisualTables(dbc(visuals, 0), dbc(kits, 1), dbc(names, 2), dbc(attach, 3), dbc(motions, 4), readChainEffects(chains!), dbc(areaModels, 6));
  }

  visual(id: number): SpellVisual | undefined {
    const row = id > 0 ? this.#visuals.row(id) : undefined;
    if (row === undefined) return undefined;
    const v = (field: number) => this.#visuals.u32(row, field);
    const flags = v(13);
    // Column 10 and 16: an index into the table, or (flag 0x200) the attachment id itself; index 13 is the held weapon, read as its table entry.
    const attachment = (column: number) => {
      const value = this.#visuals.i32(row, column);
      if (value < 0) return undefined;
      return flags & 0x200 ? value : MISSILE_ATTACH_TABLE[value];
    };
    const f = (field: number) => this.#visuals.f32(row, field);
    return {
      sourceOffset: [f(26), -f(27), f(28)], targetOffset: [f(29), -f(30), f(31)],
      precast: v(1), cast: v(2), impact: v(3), state: v(4), stateDone: v(5), channel: v(6),
      missileModel: v(8), missileDestination: attachment(10), missileSource: attachment(16),
      missileMotion: v(21), missileSound: v(11), flags,
      casterImpact: v(14), targetImpact: v(15), instantArea: v(23), impactArea: v(24), persistentArea: v(25),
    };
  }

  /** Every effect model a visual can show, in any of its stages. */
  models(id: number): string[] {
    const v = this.visual(id);
    if (!v) return [];
    const kits = [v.precast, v.cast, v.channel, v.instantArea, v.persistentArea, v.impact, v.impactArea, v.targetImpact, v.casterImpact, v.state, v.stateDone].map((kit) => this.kit(kit));
    const missile = this.effect(v.missileModel);
    return [...new Set([...(missile ? [missile.model] : []), ...kits.flatMap((kit) => kit ? [...kit.effects.map((effect) => effect.model), ...(kit.shards ? [kit.shards.model] : [])] : [])])];
  }

  /** An effect name's model (the .m2), its scale and the sizes it keeps between in the world. */
  effect(id: number): { model: string; scale: number; least: number; most: number } | undefined {
    const row = id > 0 && id !== 0xffffffff ? this.#names.row(id) : undefined;
    if (row === undefined) return undefined;
    const path = this.#names.string(row, 2);
    if (!path) return undefined;
    return { model: m2Path(path), scale: this.#names.f32(row, 4) || 1, least: this.#names.f32(row, 5), most: this.#names.f32(row, 6) };
  }

  kit(id: number): SpellVisualKit | undefined {
    if (this.#kitCache.has(id)) return this.#kitCache.get(id);
    const row = id > 0 ? this.#kits.row(id) : undefined;
    let kit: SpellVisualKit | undefined;
    if (row !== undefined) {
      const effects: SpellVisualKit["effects"] = [];
      const add = (column: number, attachment: number) => {
        const effect = this.effect(this.#kits.u32(row, column));
        if (effect) effects.push({ attachment, ...effect });
      };
      KIT_SLOT_COLUMNS.forEach((column, i) => add(column, KIT_SLOT_ATTACHMENTS[i]!));
      [9, 10].forEach((column, i) => add(column, WEAPON_EFFECT_ATTACHMENTS[i]!));
      add(14, WORLD_EFFECT);
      effects.push(...(this.#attached.get(id) ?? []));
      const anim = (field: number) => {
        const value = this.#kits.i32(row, field);
        return value >= 0 ? value : undefined;
      };
      kit = { startAnimation: anim(1), animation: anim(2), effects, ...(this.#kits.u32(row, 15) ? { sound: this.#kits.u32(row, 15) } : {}) };
      for (let slot = 0; slot < 4; slot++) {
        const type = this.#kits.i32(row, 17 + slot), p = (k: number) => this.#kits.f32(row, 21 + slot + 4 * k);
        if (type === CHAR_PROC.alpha) kit.alpha ??= { factor: p(0), fadeMs: Math.trunc(p(2)) || 1000 };
        else if (type === CHAR_PROC.tint) kit.tint = colour(Math.round(p(0)));
        else if (type === CHAR_PROC.rate) kit.rate = p(0);
        else if (type === CHAR_PROC.shards) kit.shards ??= { model: this.#areaModels[Math.round(p(0))] ?? this.#areaModels[0]!, rate: p(1) };
        else if (type === CHAR_PROC.trail) kit.trail = { colour: colour(Math.round(p(0))), opacity: Math.round(p(3)) & 0xff, ms: Math.round(p(2)) };
        else if (type === CHAR_PROC.flash) kit.flash = { colour: colour(Math.round(p(0))), stay: p(1) * 1000, fade: p(2) * 1000 };
        else if (type === CHAR_PROC.beam || type === CHAR_PROC.beamToo) {
          const root = this.#chains.get(Math.trunc(p(0)));
          if (root) kit.beams = [...(kit.beams ?? []), { rows: [root, ...root.combo.map((each) => this.#chains.get(each)!)], lasting: p(2) !== 0, fromCaster: p(3) !== 0 }];
        }
      }
    }
    this.#kitCache.set(id, kit);
    return kit;
  }
}
