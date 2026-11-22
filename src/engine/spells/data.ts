// The spell runner's records (stage S1, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md):
// Spell.dbc as tools/character-data.ts exports it, AzerothCore's spell_bonus_data and spell_threat.

import data from "../../generated/characters.json" with { type: "json" };

export interface EffectData {
  i: number; effect: number; aura: number; points: number; dieSides: number; perLevel: number; bonusMultiplier: number; target: number;
  misc: number; miscB: number; trigger: number; amplitude: number; classMask: [number, number, number];
}
export interface CastData {
  castTime: number; recovery: number; categoryRecovery: number; category: number; gcdCategory: number; gcd: number; duration: number; maxDuration: number;
  powerType: number; manaCost: number; manaCostPct: number; range: number; speed: number; dmgClass: number; attributesEx: number[];
  baseLevel: number; spellLevel: number; maxLevel: number; stackAmount: number;
}
export interface SpellRecord {
  name: string; rank: string; attributes: number; family: number; familyFlags: [number, number, number]; school: number; effects: EffectData[]; cast?: CastData;
}
/** A castable spell: its record with its cast fields, and its id. */
export type SpellInfo = SpellRecord & { id: number; cast: CastData };

/** spell_bonus_data's row: direct_damage, dot_damage, ap_bonus, ap_dot_bonus. */
export interface SpellBonus { direct: number; dot: number; ap: number; apDot: number }

const D = data as unknown as { spells: Record<string, SpellRecord>; spellBonus: Record<string, SpellBonus>; spellThreat: Record<string, number> };

/** SpellEffects (SharedDefines.h). */
export const EFFECT = { SCHOOL_DAMAGE: 2, DUMMY: 3, APPLY_AURA: 6, TRIGGER_SPELL: 64 } as const;
/**
 * SpellEffects that put an aura on the unit: APPLY_AURA 6 and the area auras on the caster's group,
 * APPLY_AREA_AURA_PARTY 35 and _RAID 65: the part of SpellEffectInfo::IsUnitOwnedAuraEffect (SI l.378–388,
 * 404–407) that the player kits use. The sheet and the runner read the same set.
 */
export const AURA_EFFECTS: ReadonlySet<number> = new Set([EFFECT.APPLY_AURA, 35, 65]);
/** SpellDmgClass. */
export const DMG_CLASS = { NONE: 0, MAGIC: 1, MELEE: 2, RANGED: 3 } as const;
/**
 * Attribute bits read by the runner (src/server/shared/SharedDefines.h): `ex` 0 is Attributes, 1–7 are
 * AttributesEx1–7 (attributesEx[ex - 1]).
 */
export const ATTR = {
  /** Attributes 0x00000002 SPELL_ATTR0_USES_RANGED_SLOT (SharedDefines.h l.371). */
  USES_RANGED_SLOT: { ex: 0, bit: 0x00000002 },
  /** Attributes 0x00000010 SPELL_ATTR0_IS_ABILITY (SharedDefines.h l.374). */
  IS_ABILITY: { ex: 0, bit: 0x00000010 },
  /** AttributesEx2 0x20000000 SPELL_ATTR2_CANT_CRIT (SharedDefines.h l.473). */
  CANT_CRIT: { ex: 2, bit: 0x20000000 },
  /** AttributesEx3 0x00040000 SPELL_ATTR3_ALWAYS_HIT (SharedDefines.h l.499). */
  ALWAYS_HIT: { ex: 3, bit: 0x00040000 },
  /** AttributesEx3 0x20000000 SPELL_ATTR3_IGNORE_CASTER_MODIFIERS (SharedDefines.h l.510). */
  IGNORE_CASTER_MODIFIERS: { ex: 3, bit: 0x20000000 },
  /** AttributesEx5 0x00002000 SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC (SharedDefines.h l.568). */
  HASTE_AFFECTS_PERIODIC: { ex: 5, bit: 0x00002000 },
  /** AttributesEx6 0x20000000 SPELL_ATTR6_IGNORE_CASTER_DAMAGE_MODIFIERS (SharedDefines.h l.621). */
  IGNORE_CASTER_DAMAGE_MODIFIERS: { ex: 6, bit: 0x20000000 },
  /** AttributesEx6 0x80000000 SPELL_ATTR6_NO_CATEGORY_COOLDOWN_MODS (SharedDefines.h l.623). */
  NO_CATEGORY_COOLDOWN_MODS: { ex: 6, bit: 0x80000000 },
} as const;

export const hasAttr = (spell: SpellInfo, attr: { ex: number; bit: number }): boolean =>
  ((attr.ex === 0 ? spell.attributes : spell.cast.attributesEx[attr.ex - 1] ?? 0) & attr.bit) !== 0;

/** A spell's record, or undefined when characters.json does not carry it (a boss's spell). */
export const recordOf = (id: number): SpellRecord | undefined => D.spells[id];

/** A castable spell; an error when it is not a kit spell (run node tools/character-data.ts). */
export function spellInfo(id: number): SpellInfo {
  const record = D.spells[id];
  if (!record?.cast) throw new Error(`spell ${id} is not a kit spell in characters.json (src/engine/character/specs.ts KITS, then node tools/character-data.ts)`);
  return { ...record, id, cast: record.cast };
}

/** spell_bonus_data's row (Unit::SpellDamageBonusDone, U l.8654–8680), if any. */
export const bonusOf = (id: number): SpellBonus | undefined => D.spellBonus[id];
/** spell_threat's pctMod (TM l.721–723), 1 without a row. */
export const threatPctOf = (id: number): number => D.spellThreat[id] ?? 1;
