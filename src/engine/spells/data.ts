// The spell runner's records (stage S1, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md):
// Spell.dbc as tools/character-data.ts exports it (with SpellInfoCorrections.cpp applied), AzerothCore's
// spell_bonus_data, spell_threat, spell_proc, spell_script_names and the rank chains.

import data from "../../generated/characters.json" with { type: "json" };

export interface EffectData {
  i: number; effect: number; aura: number; points: number; dieSides: number; perLevel: number; bonusMultiplier: number; target: number;
  /** EffectImplicitTargetB, and the effect's radius in yards for a level-80 caster (SI l.554–571, before SPELLMOD_RADIUS). */
  targetB: number; radius: number;
  misc: number; miscB: number; trigger: number; amplitude: number; classMask: [number, number, number];
}
export interface CastData {
  castTime: number; recovery: number; categoryRecovery: number; category: number; gcdCategory: number; gcd: number; duration: number; maxDuration: number;
  powerType: number; manaCost: number; manaCostPct: number; range: number; speed: number; dmgClass: number; attributesEx: number[];
  baseLevel: number; spellLevel: number; maxLevel: number; stackAmount: number;
  interruptFlags: number; channelInterruptFlags: number; maxTargets: number;
  /** SpellRange.dbc's row (RangeEntry; 1 is "self only", exempt from CheckRange) and Spell.dbc's Targets (TARGET_FLAG_*). */
  rangeIndex: number; targets: number;
}
export interface SpellRecord {
  name: string; rank: string; attributes: number; family: number; familyFlags: [number, number, number]; school: number; effects: EffectData[]; cast?: CastData;
  /** AttributesEx1–7 (the same as cast.attributesEx where the spell has cast fields). */
  attributesEx: number[]; icon: number; itemClass: number;
  /** EquippedItemSubClassMask and EquippedItemInventoryTypeMask (Spell.dbc fields 69, 70). */
  itemSubclassMask: number; itemInventoryMask: number;
  /** Spell.dbc's procFlags, procChance, procCharges (fields 34–36): a spell_proc row's defaults (SM l.2119–2126). */
  procFlags: number; procChance: number; procCharges: number;
  /** A talent spell's rank (Talent.dbc). */
  talentRank?: number;
}
/** A castable spell: its record with its cast fields, and its id. */
export type SpellInfo = SpellRecord & { id: number; cast: CastData };

/** spell_bonus_data's row: direct_damage, dot_damage, ap_bonus, ap_dot_bonus. */
export interface SpellBonus { direct: number; dot: number; ap: number; apDot: number }

/** A spell_proc row as exported for one rank (SpellProcEntry, SMH l.285–300). Cooldown in ms. */
export interface ProcEntry {
  schoolMask: number; family: number; familyMask: [number, number, number]; procFlags: number; spellTypeMask: number; spellPhaseMask: number;
  hitMask: number; attributes: number; disableEffects: number; ppm: number; chance: number; cooldown: number; charges: number;
}

const D = data as unknown as {
  spells: Record<string, SpellRecord>; spellBonus: Record<string, SpellBonus>; spellThreat: Record<string, number>;
  spellProc: Record<string, ProcEntry>; procConditioned: number[]; spellScripts: Record<string, string[]>; ranks: Record<string, number>; rankChains: Record<string, number[]>;
};
/** The spells whose proc has conditions (SA l.2323–2327). */
const PROC_CONDITIONED: ReadonlySet<number> = new Set(D.procConditioned);

/** SpellEffects (SharedDefines.h). */
export const EFFECT = { SCHOOL_DAMAGE: 2, DUMMY: 3, APPLY_AURA: 6, ENERGIZE: 30, POWER_BURN: 62, TRIGGER_SPELL: 64 } as const;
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
  /** Attributes 0x00000040 SPELL_ATTR0_PASSIVE (SharedDefines.h l.376). */
  PASSIVE: { ex: 0, bit: 0x00000040 },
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
  /** AttributesEx1 0x00000004 SPELL_ATTR1_IS_CHANNELED (SharedDefines.h l.409). */
  IS_CHANNELED: { ex: 1, bit: 0x00000004 },
  /** AttributesEx1 0x00000040 SPELL_ATTR1_IS_SELF_CHANNELED (SharedDefines.h l.413). */
  IS_SELF_CHANNELED: { ex: 1, bit: 0x00000040 },
  /** AttributesEx2 0x00800000 SPELL_ATTR2_PROC_COOLDOWN_ON_FAILURE (SharedDefines.h l.467). */
  PROC_COOLDOWN_ON_FAILURE: { ex: 2, bit: 0x00800000 },
  /** AttributesEx3 0x00000200 SPELL_ATTR3_NOT_A_PROC (SharedDefines.h l.490). */
  NOT_A_PROC: { ex: 3, bit: 0x00000200 },
  /** AttributesEx3 0x00010000 SPELL_ATTR3_SUPPRESS_CASTER_PROCS (SharedDefines.h l.497). */
  SUPPRESS_CASTER_PROCS: { ex: 3, bit: 0x00010000 },
  /** AttributesEx3 0x00020000 SPELL_ATTR3_SUPPRESS_TARGET_PROCS (SharedDefines.h l.498). */
  SUPPRESS_TARGET_PROCS: { ex: 3, bit: 0x00020000 },
  /** AttributesEx3 0x00100000 SPELL_ATTR3_ALLOW_AURA_WHILE_DEAD (SharedDefines.h l.501). */
  ALLOW_AURA_WHILE_DEAD: { ex: 3, bit: 0x00100000 },
  /** AttributesEx3 0x04000000 SPELL_ATTR3_CAN_PROC_FROM_PROCS (SharedDefines.h l.507). */
  CAN_PROC_FROM_PROCS: { ex: 3, bit: 0x04000000 },
  /** AttributesEx6 0x00000020 SPELL_ATTR6_DO_NOT_CONSUME_RESOURCES (SharedDefines.h l.597). */
  DO_NOT_CONSUME_RESOURCES: { ex: 6, bit: 0x00000020 },
} as const;

export const hasAttr = (spell: SpellInfo, attr: { ex: number; bit: number }): boolean =>
  ((attr.ex === 0 ? spell.attributes : spell.cast.attributesEx[attr.ex - 1] ?? 0) & attr.bit) !== 0;

/** hasAttr for any exported record (a talent has no cast fields). */
export const recordHasAttr = (record: SpellRecord, attr: { ex: number; bit: number }): boolean =>
  ((attr.ex === 0 ? record.attributes : record.attributesEx[attr.ex - 1] ?? 0) & attr.bit) !== 0;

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

/** Aura types that can proc (isTriggerAura, SM l.1994–2025). */
const TRIGGER_AURAS: ReadonlySet<number> = new Set([4, 5, 10, 12, 13, 14, 22, 16, 7, 26, 56, 28, 40, 42, 43, 65, 72, 73, 74, 87, 99, 111, 112, 138, 184, 223, 225, 231, 57, 107, 108, 262]);
/** Aura types that proc from triggered spells too (isAlwaysTriggeredAura, SM l.2027–2035). */
const ALWAYS_TRIGGERED: ReadonlySet<number> = new Set([112, 5, 7, 26, 12, 56, 96, 69, 16]);
/** Their spell type masks (SM l.2037–2042); every other trigger aura: PROC_SPELL_TYPE_MASK_ALL 7 (SM l.1992). */
const TYPE_MASK: Readonly<Record<number, number>> = { 16: 5, 5: 1, 7: 1, 26: 1, 12: 1, 56: 1 };
/** TAKEN_HIT_PROC_FLAG_MASK (SMH l.178–182). */
const TAKEN_HIT = 0x8 | 0x80 | 0x20 | 0x200 | 0x800 | 0x2000 | 0x8000 | 0x20000 | 0x80000 | 0x100000;
/**
 * SpellEffectInfo::IsAura (SI l.363–366): a unit-owned aura effect (APPLY_AURA 6, the area auras 35, 65, 119,
 * 128, 129, 143; SI l.378–388, 404–407) or PERSISTENT_AREA_AURA 27, with an aura type.
 */
const IS_AURA_EFFECT: ReadonlySet<number> = new Set([6, 27, 35, 65, 119, 128, 129, 143]);
const isAura = (e: EffectData): boolean => IS_AURA_EFFECT.has(e.effect) && e.aura !== 0;

/**
 * The proc entry SM l.2208–2329 generates for a spell with DBC proc flags, a trigger aura and no spell_proc row.
 * The trigger auras are read on every effect (IsEffect: every exported effect is one), the reflect, spell-mod and
 * disable checks only on aura effects (IsAura), as there.
 */
export function generatedProcEntry(r: SpellRecord): ProcEntry | undefined {
  let found = false, addTrigger = false, spellTypeMask = 0;
  for (const e of r.effects) {
    if (!e.aura || !TRIGGER_AURAS.has(e.aura)) continue;
    found = true;
    spellTypeMask |= TYPE_MASK[e.aura] ?? 7;
    if (ALWAYS_TRIGGERED.has(e.aura)) addTrigger = true;
    // PROC_TRIGGER_SPELL 42 and PROC_TRIGGER_DAMAGE 43 on a taken hit proc from triggered spells (SM l.2236–2252).
    if (r.procFlags & TAKEN_HIT && (e.aura === 42 || e.aura === 43)) addTrigger = true;
  }
  if (!found || !r.procFlags) return undefined;
  const familyMask: [number, number, number] = [0, 0, 0];
  for (const e of r.effects) if (TRIGGER_AURAS.has(e.aura)) for (const k of [0, 1, 2] as const) familyMask[k] = (familyMask[k] | e.classMask[k]) >>> 0;
  // PROC_FLAG_KILL 0x2 → PROC_ATTR_REQ_EXP_OR_HONOR 0x1; PROC_ATTR_TRIGGERED_CAN_PROC 0x2 (SM l.2292–2296, SMH l.276–277).
  let attributes = (r.procFlags & 0x2 ? 0x1 : 0) | (addTrigger ? 0x2 : 0);
  // ADD_FLAT_MODIFIER 107 or ADD_PCT_MODIFIER 108 with charges → PROC_ATTR_REQ_SPELLMOD 0x8 (SM l.2298–2310).
  if (r.procCharges && r.effects.some((e) => isAura(e) && (e.aura === 107 || e.aura === 108))) attributes |= 0x8;
  let disableEffects = 0;
  for (const e of r.effects) if (isAura(e) && !TRIGGER_AURAS.has(e.aura)) disableEffects |= 1 << e.i;
  // REFLECT_SPELLS 28 or REFLECT_SPELLS_SCHOOL 74 → PROC_HIT_REFLECT 0x800 (SM l.2282–2290, SMH l.268).
  const hitMask = r.effects.some((e) => isAura(e) && (e.aura === 28 || e.aura === 74)) ? 0x800 : 0;
  return { schoolMask: 0, family: familyMask.some(Boolean) ? r.family : 0, familyMask, procFlags: r.procFlags, spellTypeMask, spellPhaseMask: 2,
    hitMask, attributes, disableEffects, ppm: 0, chance: r.procChance, cooldown: 0, charges: r.procCharges };
}

/**
 * A spell's proc entry (SpellMgr::GetSpellProcEntry): its spell_proc row with the DBC's flags, charges and chance
 * where the row has 0 (SM l.2119–2126), else the generated one, else none (it cannot proc). A spell whose proc has
 * conditions (CONDITION_SOURCE_TYPE_SPELL_PROC, SA l.2323–2327) throws: they are not built.
 */
export function procOf(id: number): ProcEntry | undefined {
  if (PROC_CONDITIONED.has(id)) throw new Error(`spell ${id}'s proc has conditions (CONDITION_SOURCE_TYPE_SPELL_PROC, SpellAuras.cpp l.2323–2327): not built`);
  const row = D.spellProc[id], record = D.spells[id];
  if (!row) return record ? generatedProcEntry(record) : undefined;
  const charges = row.charges || record?.procCharges || 0, chance = !row.chance && !row.ppm ? record?.procChance ?? 0 : row.chance;
  // The row's checks after the defaults (SM l.2132–2146): a negative chance or rate is 0, charges are at most 99.
  return { ...row, procFlags: row.procFlags || record?.procFlags || 0, charges: Math.min(charges, 99), chance: Math.max(chance, 0), ppm: Math.max(row.ppm, 0) };
}

/** The spell's ScriptNames in spell_script_names, for every rank (a multimap: ObjectMgr.cpp l.6400). */
export const scriptNamesOf = (id: number): readonly string[] => D.spellScripts[id] ?? [];
/** The spell's one ScriptName; a spell with several throws (read them with scriptNamesOf). */
export function scriptNameOf(id: number): string | undefined {
  const names = scriptNamesOf(id);
  if (names.length > 1) throw new Error(`spell ${id} has several scripts (${names.join(", ")}): use scriptNamesOf`);
  return names[0];
}
/** Its rank in its chain (SpellMgr::GetSpellRank), 0 outside a chain. */
export const rankOf = (id: number): number => D.ranks[id] ?? 0;
/** A chain by its first rank (SpellMgr::GetSpellWithRank reads it). */
export const chainOf = (first: number): readonly number[] => D.rankChains[first] ?? [];

/** Tests only: the definitions in force per spell, newest last, and the real data under them. */
const testLayers = new Map<number, { layers: { record: SpellRecord; proc: ProcEntry | undefined }[]; record: SpellRecord | undefined; proc: ProcEntry | undefined }>();

/**
 * Tests only: a synthetic record and proc row in the data for the test's process; returns the undo (call it in
 * `t.after`). Without `proc` the spell has no spell_proc row while it is defined. Definitions of one spell nest:
 * the newest one in force is shown, and the real data comes back when the last is undone, in any order. The rule
 * under test stays AzerothCore's; only its input is made up.
 */
export function defineSpellForTest(id: number, record: SpellRecord, proc?: ProcEntry): () => void {
  let entry = testLayers.get(id);
  if (!entry) testLayers.set(id, entry = { layers: [], record: D.spells[id], proc: D.spellProc[id] });
  const layer = { record, proc };
  entry.layers.push(layer);
  showTestLayer(id);
  let undone = false;
  return () => {
    if (undone) return;
    undone = true;
    entry.layers.splice(entry.layers.indexOf(layer), 1);
    showTestLayer(id);
  };
}

function showTestLayer(id: number): void {
  const entry = testLayers.get(id)!, top = entry.layers.at(-1);
  const shown = top ?? { record: entry.record, proc: entry.proc };
  if (shown.record) D.spells[id] = shown.record; else delete D.spells[id];
  if (shown.proc) D.spellProc[id] = shown.proc; else delete D.spellProc[id];
  if (!top) testLayers.delete(id);
}
