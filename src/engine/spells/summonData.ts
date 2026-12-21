// The creature summons as cast.ts sees them (17 Dec 2026, the shaman's totems first): the kits' SPELL_EFFECT_SUMMON 28 effects, their
// SummonProperties and creatures (characters.json `summonProperties`, `summonCreatures`: tools/character-data.ts), which of them are built,
// and the slot through which summons.ts makes the unit. A leaf beside cast.ts: cast.ts gains a few lines only, and summons.ts (which casts
// through cast.ts) is not imported by it.

import data from "../../generated/characters.json" with { type: "json" };
import type { Unit, World } from "../types.ts";
import type { Point } from "../geometry.ts";
import { spellInfo, type EffectData, type SpellInfo } from "./data.ts";

/** SummonProperties.dbc's row (fields 1 Category, 2 Faction, 3 Type, 4 Slot, 5 Flags). */
export interface SummonPropertiesData { category: number; faction: number; type: number; slot: number; flags: number }
/**
 * A summoned creature (tools/character-data.ts): creature_template's stats, creature_template_spell's spells by index (Creature::m_spells)
 * and the combat reach of its first model; its bounding radius unscaled, creature_model_info.BoundingRadius
 * (scale.ts ownBoundingRadius multiplies it, 20 Dec 2026).
 */
export interface SummonCreatureData {
  name: string; spells: number[]; combatReach: number; boundingRadius: number; /** Its model's DisplayScale (CR l.539). */ scale: number; minLevel: number; maxLevel: number; faction: number; unitClass: number; type: number;
  baseAttackTime: number; rangeAttackTime: number; damageModifier: number; healthModifier: number; manaModifier: number; armorModifier: number;
  speedRun: number; aiName: string; scriptName: string;
  /** creature_template.detection_range: Creature::GetDetectionRange, GetAggroRange's base (Creature.cpp l.3475–3518; the ghouls' MoveInLineOfSight). */
  detectionRange: number;
  /** creature_template.flags_extra (tools/character-data.ts, 21 Dec 2026). */
  flagsExtra: number;
  /** Creature::SelectLevel's armour at each level the template can roll, minLevel first (tools/character-data.ts SummonCreatureOut.armorByLevel). */
  armorByLevel: number[];
  /** A guardian's rows for Guardian::InitStatsForLevel (tools/character-data.ts; character/guardianKinds.ts). */
  guardian?: SummonGuardianRows;
}
/**
 * creature_template's rank, exp, dmgschool and family; pet_levelstats of the entry at level 80 (null: none), its class's
 * creature_classlevelstats at level 80 (BaseHealth[exp], BaseMana); creature_template_addon's auras.
 */
export interface SummonGuardianRows {
  rank: number; exp: number; school: number; family: number; variance: number; addonAuras: number[];
  levelStats: { health: number; mana: number; armor: number; stats: number[] } | null; classStats: { health: number; mana: number };
  /** Creature::SelectLevel's weapon of an entry whose InitStatsForLevel sets none (tools/character-data.ts; guardianKinds.ts `selectLevel`). */
  selectLevel?: { level: number; baseDamage: number };
}

const D = data as { level: number; summonProperties?: Record<string, SummonPropertiesData>; summonCreatures?: Record<string, SummonCreatureData> };
/** The level the guardians' rows are exported at (tools/character-data.ts LEVEL: pet_levelstats and creature_classlevelstats). */
export const SUMMON_ROWS_LEVEL: number = D.level;

/** SummonPropertiesEntry by id: exported for a kit spell's summon only; another is an error. */
export function summonPropertiesOf(id: number): SummonPropertiesData {
  const p = D.summonProperties?.[id];
  if (!p) throw new Error(`SummonProperties ${id}: not in characters.json summonProperties (a kit spell's summon; run node tools/character-data.ts)`);
  return p;
}
/** A summoned creature's data by entry: exported for a kit spell's summon only; another is an error. */
export function summonCreatureOf(entry: number): SummonCreatureData {
  const c = D.summonCreatures?.[entry];
  if (!c) throw new Error(`creature ${entry}: not in characters.json summonCreatures (a kit spell's summon; run node tools/character-data.ts)`);
  return c;
}

/** SummonCategory (SharedDefines.h l.3516–3523): WILD 0, ALLY 1, PET 2, PUPPET 3, VEHICLE 4, UNK 5. */
export const SUMMON_CATEGORY = { WILD: 0, ALLY: 1, PET: 2, PUPPET: 3, VEHICLE: 4, UNK: 5 } as const;
/** SummonType (SharedDefines.h l.3525–3536): NONE 0, PET 1, GUARDIAN 2, MINION 3, TOTEM 4, MINIPET 5, GUARDIAN2 6, … LIGHTWELL 11. */
export const SUMMON_TYPE = { NONE: 0, PET: 1, GUARDIAN: 2, MINION: 3, TOTEM: 4, MINIPET: 5, GUARDIAN2: 6, LIGHTWELL: 11 } as const;
/** SUMMON_SLOT_TOTEM_FIRE 1 … SUMMON_SLOT_TOTEM_AIR 4, MAX_TOTEM_SLOT 5 (SharedDefines.h l.3545–3550). */
export const SUMMON_SLOT = { TOTEM_FIRE: 1, TOTEM_EARTH: 2, TOTEM_WATER: 3, TOTEM_AIR: 4 } as const;

/**
 * The summon kinds the engine builds, by Spell::EffectSummonType's dispatch (SE l.2507–2556) and the class Map::SummonCreature makes (O
 * l.2253–2320):
 * - "totem": the categories WILD, ALLY and UNK with SummonType TOTEM (SE l.2537–2556; a Totem, O l.2280–2283, l.2320–2321);
 * - "guardian": Spell::SummonGuardian (SE l.6291–6430) making a Guardian (O l.2260–2261, l.2276–2279, l.2288–2291): the same categories
 *   with the properties' flag 512 (SE l.2516–2520; O l.2288–2291 for a SummonType without a case: NONE) or SummonType MINION, GUARDIAN or
 *   GUARDIAN2 (SE l.2521–2527; O l.2276–2279), and the category PET (SE l.2632–2637; O l.2260–2261).
 * Every other category and type is not built: such an effect stays checkEffects' error (SummonType PET without the flag makes a plain
 * TempSummon that SummonGuardian treats as a Guardian, O l.2286–2292: not built).
 */
export type SummonKind = "totem" | "guardian";
/** SummonProperties flag 512 (SE l.2516: `properties->Flags & 512`; O l.2288: "Mirror Image, Summon Gargoyle"). */
const PROP_FLAG_GUARDIAN = 512;
/** The SummonTypes with a case of their own in Map::SummonCreature (O l.2276–2287): TOTEM 4, MINIPET 5, VEHICLE 9, VEHICLE2 10, LIGHTWELL 11, JEEVES 12. */
const OTHER_MASK_TYPES: ReadonlySet<number> = new Set([4, 5, 9, 10, 11, 12]);
export function summonKindOf(p: SummonPropertiesData): SummonKind | null {
  const general = p.category === SUMMON_CATEGORY.WILD || p.category === SUMMON_CATEGORY.ALLY || p.category === SUMMON_CATEGORY.UNK;
  const guardianType = p.type === SUMMON_TYPE.MINION || p.type === SUMMON_TYPE.GUARDIAN || p.type === SUMMON_TYPE.GUARDIAN2;
  // With the flag, SummonGuardian makes the unit whatever its type (SE l.2515–2519), and Map::SummonCreature's mask is UNIT_MASK_GUARDIAN for
  // MINION, GUARDIAN and GUARDIAN2 and for every type without a case of its own (O l.2276–2291: Summon Gargoyle 49206's properties 209, type
  // WILD2 7, SummonProperties.dbc read 17 Dec 2026); TOTEM, LIGHTWELL, VEHICLE, VEHICLE2, MINIPET and JEEVES give another mask: not built.
  if (general && (p.flags & PROP_FLAG_GUARDIAN) !== 0) return OTHER_MASK_TYPES.has(p.type) ? null : "guardian";
  if (general && p.type === SUMMON_TYPE.TOTEM) return "totem";
  if (general && guardianType) return "guardian";
  if (p.category === SUMMON_CATEGORY.PET) return "guardian";
  return null;
}

/**
 * TARGET_DEST_CASTER_FRONT_RIGHT 41, _BACK_RIGHT 42, _BACK_LEFT 43, _FRONT_LEFT 44 (SharedDefines.h l.1449–1452): the summon places at the
 * caster built (SelectImplicitCasterDestTargets S l.1738–1775). Spell.dbc read 17 Dec 2026: Strength of Earth and Stoneskin 41, Mana
 * Spring, Healing Stream and Mana Tide 42, Windfury and Wrath of Air 43, the fire totems 44. Another place is not built yet.
 */
export const CASTER_DEST_TARGETS: ReadonlySet<number> = new Set([41, 42, 43, 44]);
/**
 * TARGET_DEST_TARGET_ENEMY 53 (SharedDefines.h l.1461): the explicit enemy's own position (SelectImplicitTargetDestTargets S l.1781–1791:
 * no offset for 53). The Shadowfiend 34433's summon (17 Dec 2026).
 */
export const DEST_TARGET_ENEMY = 53;
/**
 * TARGET_UNIT_DEST_AREA_ENTRY 8 (SharedDefines.h l.1421) of a summon with radius 0 (Force of Nature 33831's effect 0, Spell.dbc read 17 Dec
 * 2026): a unit target type, but Spell::SelectSpellTargets gives every effect the cast's destination (AddDestTarget of m_targets' dst, S
 * l.899–900), where EffectSummonType summons at HANDLE_HIT (SE l.2448–2451). Its units at the destination within radius 0 (its conditions'
 * TypeMask 144, conditions SourceType 13) take nothing from the effect (EffectSummonType returns at HANDLE_HIT_TARGET); they are not
 * selected [I]: no hit, no proc.
 */
export const UNIT_DEST_AREA_ENTRY = 8;
/**
 * TARGET_DEST_CASTER_FRONT 47 (SharedDefines.h l.1455): the point the effect's radius before the caster (SelectImplicitCasterDestTargets S
 * l.1735–1772, traps.ts casterFrontPoint). Feral Spirit 51533's summon, with TargetB TARGET_UNIT_CASTER 1 (Spell.dbc read 17 Dec 2026).
 */
export const DEST_CASTER_FRONT_SUMMON = 47;
/** TARGET_DEST_CASTER 18 (SharedDefines.h): the caster's place (the Mirror Image's summons after SpellInfoCorrections l.1116–1121; guardians.ts). */
export const DEST_CASTER_SUMMON = 18;
/**
 * TARGET_DEST_DEST 87 (SharedDefines.h): the cast's destination as its caster gave it (SpellCastTargets::SetDst; SelectImplicitDestDestTargets
 * S l.1818–1834 keeps it), with TargetB TARGET_DEST_DEST_RANDOM 86 (Raise Dead's 46585, Spell.dbc read 17 Dec 2026: spell_dk_raise_dead casts
 * it at the corpse or the caster, DK l.2179–2186); TARGET_DEST_DEST_RANDOM 86 as TargetA after an effect at TARGET_DEST_CASTER_RANDOM 72 (Army
 * of the Dead's 42651: effect 0 a DUMMY at 72, effect 1 the summon at 86). guardians.ts guardianDest.
 */
export const DEST_DEST = 87, DEST_DEST_RANDOM = 86, DEST_CASTER_RANDOM = 72;
/** The summon places built: the totems' corners at the caster, the guardians' destination at the target, the cast's ground point, before the caster or at him. */
export const SUMMON_DEST_TARGETS: ReadonlySet<number> = new Set([...CASTER_DEST_TARGETS, DEST_TARGET_ENEMY, UNIT_DEST_AREA_ENTRY, DEST_CASTER_FRONT_SUMMON, DEST_CASTER_SUMMON, DEST_DEST, DEST_DEST_RANDOM]);

/**
 * A built summon: SPELL_EFFECT_SUMMON 28 at a built place (SUMMON_DEST_TARGETS) with no TargetB, whose SummonProperties (EffectMiscValueB)
 * is exported and of a built kind. Its target is a destination (TARGET_OBJECT_TYPE_DEST), so it takes no unit; Spell::EffectSummonType works
 * at SPELL_EFFECT_HANDLE_HIT (SE l.2448–2451), once per cast.
 */
export function isBuiltSummon(e: EffectData): boolean {
  // TargetB TARGET_UNIT_CASTER 1 beside the destination (Feral Spirit): the caster is the effect's unit (SelectImplicitCasterObjectTargets S
  // l.1854–1905), where EffectSummonType does nothing (HANDLE_HIT_TARGET, SE l.2448–2451); cast.ts hits him with no effect.
  if (e.effect !== 28 || !SUMMON_DEST_TARGETS.has(e.target) || (e.targetB !== 0 && !(e.targetB === 1 && e.target === DEST_CASTER_FRONT_SUMMON) && !(e.targetB === DEST_DEST_RANDOM && e.target === DEST_DEST))) return false;
  if (e.target === DEST_DEST && e.targetB !== DEST_DEST_RANDOM) return false;
  if (e.target === UNIT_DEST_AREA_ENTRY && e.radius !== 0) return false;
  const p = D.summonProperties?.[e.miscB];
  return p !== undefined && D.summonCreatures?.[e.misc] !== undefined && summonKindOf(p) !== null;
}

/**
 * Filled by summons.ts: Spell::EffectSummonType (SE l.2448–2557) for one effect of a cast, at its HANDLE_HIT. A slot rather than an import:
 * summons.ts casts through cast.ts.
 */
export const summonHooks: {
  summon?: (world: World, caster: Unit, spell: SpellInfo, e: EffectData, at: number, explicit: Unit | null, dest?: Point) => void;
  /** The kit check of a built summon's effect (cast.ts checkEffects): its layer's errors for what is not built, at enable (guardians.ts). */
  check?: (spell: SpellInfo, e: EffectData) => void;
  /** SPELL_EFFECT_SUMMON_PET 56 (Spell::EffectSummonPet SE l.3371–3483) at its HANDLE_HIT, and its kit check: petSummon.ts. */
  summonPet?: (world: World, caster: Unit, spell: SpellInfo, e: EffectData, at: number) => void;
  checkPet?: (spell: SpellInfo, e: EffectData) => void;
} = {};
/** SPELL_EFFECT_SUMMON_PET (SharedDefines.h). */
export const SUMMON_PET_EFFECT = 56;

/**
 * A summon's own state (Unit.ai.summon; TempSummon's): the spell that made it (UNIT_CREATED_BY_SPELL), its creature entry, its
 * SummonProperties id and slot (0: none), its kind, and when it unsummons (TempSummon's m_timer of TEMPSUMMON_TIMED_DESPAWN; Infinity for
 * TEMPSUMMON_DEAD_DESPAWN, a duration of 0: TempSummon::InitStats l.212–213).
 */
export interface SummonState {
  spell: number; entry: number; properties: number; slot: number; kind: SummonKind; until: number;
  /** The template level Creature::SelectLevel rolled (melee.ts totemCreature: drawn at its first need). */
  templateLevel?: number;
}

/** The kinds' layers' creature kind: a totem is a "totem" unit, a guardian a "pet" unit (pet.ts: a player's Guardian on the runner). */
export const UNIT_KIND_OF: Readonly<Record<SummonKind, "totem" | "pet">> = { totem: "totem", guardian: "pet" };
export const summonStateOf = (unit: Unit): SummonState | undefined => unit.ai.summon as SummonState | undefined;

/** The owner's slots (Unit::m_SummonSlot): slot → the summon's unit id (Unit.ai.summonSlots). */
export const summonSlotsOf = (owner: Unit): Record<number, number> => ((owner.ai.summonSlots ??= {}) as Record<number, number>);

/** The living summon in the owner's slot (GetMap()->GetCreature(m_SummonSlot[slot])), or undefined. */
export function summonInSlot(world: World, owner: Unit, slot: number): Unit | undefined {
  const id = (owner.ai.summonSlots as Record<number, number> | undefined)?.[slot];
  if (id === undefined || !world.present.includes(id)) return undefined;
  return world.units[id];
}

/** Mana Tide Totem's summon (PB's MANA_TIDE_TOTEM list: one rank, 16190). */
const MANA_TIDE_TOTEM = 16190;
/** mod-playerbots' totem range (ShamanTriggers.cpp l.317–324: `totem->GetDistance(bot) > 30.0f`). */
const PB_TOTEM_RANGE = 30;
/**
 * Whether the summon spell's totem slot is held as mod-playerbots' No<Element>TotemTrigger reads it (PB Ai/Class/Shaman/ShamanTriggers.cpp
 * l.287–326 earth, l.328–368 fire, l.370–412 water, the air one alike): its trigger does not fire while the slot holds a totem whose
 * UNIT_CREATED_BY_SPELL is this spell within 30 yd of the owner (GetDistance O l.1304–1308: the exact 3D distance less both combat reaches),
 * nor while the water slot holds Mana Tide Totem within 30 yd (l.395–399). The rotations' `totem` condition (rotation.ts totemUp).
 * [I] Stoneclaw's and Fire Elemental's exceptions (l.311–315, l.353–357) need summons no kit has.
 */
export function totemSlotHeld(world: World, owner: Unit, summonSpell: number): boolean {
  const e = spellInfo(summonSpell).effects.find(isBuiltSummon);
  if (!e) throw new Error(`spell ${summonSpell}: not a built summon (a totem condition names a totem spell)`);
  const slot = summonPropertiesOf(e.miscB).slot;
  if (!slot) throw new Error(`spell ${summonSpell}: its summon has no slot`);
  const totem = summonInSlot(world, owner, slot);
  if (!totem) return false;
  const created = summonStateOf(totem)?.spell;
  if (created !== summonSpell && created !== MANA_TIDE_TOTEM) return false;
  const dx = totem.pos.x - owner.pos.x, dy = totem.pos.y - owner.pos.y, dz = (totem.z ?? 0) - (owner.z ?? 0);
  return Math.max(0, Math.hypot(dx, dy, dz) - totem.combatReach - owner.combatReach) <= PB_TOTEM_RANGE;
}
