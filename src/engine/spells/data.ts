// The spell runner's records (stage S1, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md):
// Spell.dbc as tools/character-data.ts exports it (with SpellInfoCorrections.cpp applied), AzerothCore's
// spell_bonus_data, spell_threat, spell_proc, spell_script_names and the rank chains.

import data from "../../generated/characters.json" with { type: "json" };
import type { CreatureCombat } from "../boss.ts";
import type { World } from "../types.ts";
import type { CharmSlot, CharmSlots } from "../charm.ts";
import { JUDGEMENT_DEBUFFS, type Provision, type ProvisionChoice, type ProvisionNote } from "../character/providers.ts";

export interface EffectData {
  i: number; effect: number; aura: number; points: number; dieSides: number; perLevel: number; bonusMultiplier: number; target: number;
  /** EffectImplicitTargetB, and the effect's radius in yards for a level-80 caster (SI l.554–571, before SPELLMOD_RADIUS). */
  targetB: number; radius: number;
  misc: number; miscB: number; trigger: number; amplitude: number; classMask: [number, number, number];
  /** EffectChainTarget (S l.1929–1952) and EffectDamageMultiplier (S l.8630–8633); absent in a test's made-up record: 0 and 1. */
  chain?: number; damageMultiplier?: number;
  /** EffectMechanic (Spell.dbc fields 83–85); absent: none (Creature::IsImmunedToSpellEffect CR l.2341–2345). */
  mechanic?: number;
  /**
   * EffectValueMultiplier (Spell.dbc fields 101–103), exported for the effects that read it: PERIODIC_MANA_LEECH and PERIODIC_LEECH auras
   * (S8a2 Task 15: cast.ts tick), HEALTH_LEECH 9 (DoAllEffectOnTarget's leech heal, S l.2925–2946; Death Coil 47860) and JUMP_DEST 42
   * (CalculateJumpSpeeds' multiplier, SE l.1219–1223; spells/jump.ts).
   */
  valueMultiplier?: number;
  /** EffectItemType (Spell.dbc fields 107–109): a CREATE_ITEM effect's item (SE l.1869–1876); absent: none. */
  item?: number;
  /** EffectPointsPerComboPoint (Spell.dbc fields 119–121): added per combo point to the amount (SpellEffectInfo::CalcValue SI l.455–459); absent: 0. */
  perCombo?: number;
}
export interface CastData {
  castTime: number; recovery: number; categoryRecovery: number; category: number; gcdCategory: number; gcd: number; duration: number; maxDuration: number;
  powerType: number; manaCost: number; manaCostPct: number; range: number;
  /** SpellRange.dbc's friendly maximum (field 4): GetSpellMaxRangeForTarget for a friendly target (O l.3974–3986). */
  rangeFriendly: number;
  speed: number; dmgClass: number; attributesEx: number[];
  baseLevel: number; spellLevel: number; maxLevel: number; stackAmount: number;
  interruptFlags: number; channelInterruptFlags: number; maxTargets: number;
  /** SpellRange.dbc's row (RangeEntry; 1 is "self only", exempt from CheckRange) and Spell.dbc's Targets (TARGET_FLAG_*). */
  rangeIndex: number; targets: number;
  /** SpellRange.dbc's Flags (SPELL_RANGE_MELEE 1, SPELL_RANGE_RANGED 2) and Spell.dbc's FacingCasterFlags (read in S2c). */
  rangeFlags: number; facing: number;
  /** SpellRuneCost.dbc's row: the blood, unholy and frost runes (RuneType order, S l.5674–5677) and the runic power × 10 it gives. */
  runeCost?: [number, number, number, number];
  /** CasterAuraSpell (Spell.dbc field 24; CheckCast S l.6003–6004); absent: 0. */
  casterAuraSpell?: number;
  /** Reagent and ReagentCount (Spell.dbc fields 52–67): the [item, count] pairs CheckItems asks for (S l.7605–7645); absent: none. */
  reagents?: readonly [number, number][];
  /**
   * ExcludeCasterAuraSpell and ExcludeTargetAuraSpell (Spell.dbc fields 26 and 27; S7a1 Task 3): a caster or target holding it refuses
   * (Spell::CheckCast S l.6005–6006, SpellInfo::CheckTarget SI l.1860–1861: castable.ts), and a negative one is the spell's precast
   * (Spell::PrepareTriggersExecutedOnHit S l.9172–9180: cast.ts preCastSpell). Power Word: Shield's Weakened Soul 6788; absent: 0.
   */
  excludeCasterAuraSpell?: number; excludeTargetAuraSpell?: number;
  /**
   * CasterAuraState, TargetAuraState, CasterAuraStateNot, TargetAuraStateNot (Spell.dbc fields 20–23; CheckCast S l.5997–6001,
   * SpellInfo::CheckTarget); absent: none. The runner builds none of them (cast.ts checkAuraStates).
   */
  auraStates?: [number, number, number, number];
  /** PreventionType (Spell.dbc field 214: SPELL_PREVENTION_TYPE_SILENCE 1, _PACIFY 2); absent in a test's made-up record: 0. */
  preventionType?: number;
  /**
   * SpellVisual (Spell.dbc fields 131–132), for the reference replay (stage S2b): Spell::IsNeedSendToClient (S l.8469–8476)
   * sends no SMSG_SPELL_GO of a triggered spell without a visual, a channel or a speed. Absent in a test's made-up record.
   */
  visual?: [number, number];
  /**
   * TargetCreatureType (Spell.dbc field 17) and SpellRange.dbc's minimum hostile and friendly range (fields 1–2); absent: 0. Only the
   * client's tests read them (clientTargets.ts feeds them: Wow.exe 0x809610, 0x80bc80, 0x7ff480; S3c2 Task 2, 17 Dec 2026).
   */
  targetCreatureType?: number; minRange?: number; minRangeFriendly?: number;
  /** ActiveIconID (Spell.dbc field 134); absent: 0. The client's press reads it (UseAction's 0x802cb0, clientInput.ts clientToggleHeld). */
  activeIcon?: number;
  /**
   * EffectImplicitTargetA 1–3 as Spell.dbc has them (fields 86–88), before AzerothCore's corrections and for effects without an Effect
   * too, which `effects` drops: the client's tests read them (clientTargets.ts; Heart Strike's third is 25). Absent in a made-up record.
   */
  implicitTargetsA?: [number, number, number];
}
export interface SpellRecord {
  name: string; rank: string; attributes: number; family: number; familyFlags: [number, number, number]; school: number; effects: EffectData[]; cast?: CastData;
  /** Spell.dbc's Stances and StancesNot (fields 12, 14): the shapeshift forms it needs and forbids, bit form − 1 (SI l.1468–1520). */
  stances: number; stancesNot: number;
  /** AttributesEx1–7 (the same as cast.attributesEx where the spell has cast fields). */
  attributesEx: number[]; icon: number; itemClass: number;
  /** EquippedItemSubClassMask and EquippedItemInventoryTypeMask (Spell.dbc fields 69, 70). */
  itemSubclassMask: number; itemInventoryMask: number;
  /** Spell.dbc's procFlags, procChance, procCharges (fields 34–36): a spell_proc row's defaults (SM l.2119–2126). */
  procFlags: number; procChance: number; procCharges: number;
  /** A talent spell's rank (Talent.dbc). */
  talentRank?: number;
  /** Spell.dbc's Dispel (DISPEL_DISEASE 3, U l.5921–5975); absent in a made-up record: 0. */
  dispel?: number;
  /** Spell.dbc's AuraInterruptFlags (field 32); absent: 0 (LoadSpellSpecific's food and drink, SI l.2087). */
  auraInterruptFlags?: number;
  /** Spell.dbc's Mechanic (field 3); absent: none (Creature::IsImmunedToSpell CR l.2319–2320). */
  mechanic?: number;
  /** The effects without an Effect that hold base points (SI l.326–352, l.409–448). */
  valueOnly?: { i: number; points: number; dieSides: number; perLevel: number }[];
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

/** A spell_enchant_proc_data row (SM l.2580–2614): customChance, PPMChance, procEx, attributeMask (ENCHANT_PROC_ATTR_*, SMH l.304–308). */
export interface EnchantProcEntry { customChance: number; ppm: number; procEx: number; attributes: number }

const D = data as unknown as {
  spells: Record<string, SpellRecord>; spellBonus: Record<string, SpellBonus>; spellThreat: Record<string, ThreatEntry>;
  spellProc: Record<string, ProcEntry>; procConditions: Record<string, ProcCondition[]>; forms: Record<string, number>; formCreatureTypes: Record<string, number>; spellScripts: Record<string, string[]>; ranks: Record<string, number>; rankChains: Record<string, number[]>;
  moduleCasts: Record<string, ModuleCast>; moduleSpells: Record<string, SpellRecord>; absentSpells: number[]; serverOnlySpells: number[];
  creatureEntries: Record<string, [number, number, number, number]>; creatureImmunities: Record<string, CreatureImmunity>;
  creatureCombat: Record<string, CreatureCombat>;
  /** spell_enchant_proc_data of the premades' enchants (S12a2 Task 5). */
  enchantProc: Record<string, EnchantProcEntry>;
  /** Stage S5a1: spell_group and spell_group_stack_rules as SpellMgr keeps them, the same-effect groups' aura types and shared (aura, misc)
   * pairs, and each exported higher rank's first rank. */
  spellGroups?: Record<string, number[]>; spellGroupRules?: Record<string, number>; sameEffectAuras?: Record<string, number[]>;
  sameEffectSharedMisc?: Record<string, [number, number][]>; sameEffectTies?: Record<string, Record<string, [number, number][]>>; firstRanks?: Record<string, number>;
  /** spell_linked_spell's aura links (type 2) of the exported spells (tools/character-data.ts). */
  auraLinks?: Record<string, number[]>;
  /** spell_pet_auras rows by spell (S8a2 Task 10): its effect, the pet entry (0: any) and the aura the pet casts at itself. */
  petAuras?: Record<string, { effect: number; pet: number; aura: number }[]>;
  /** spell_linked_spell's type 0 rows of the exported spells: cast links by the casting spell, remove links by the removed aura. */
  castLinks?: Record<string, number[]>; removeLinks?: Record<string, number[]>; hitLinks?: Record<string, number[]>;
  /** Charmed runners Task 3: each runner premade's charm table by "class:role" (charm.ts, tools/character-data.ts). */
  charmSpells?: Record<string, { slots: CharmSlots; alternatives: Record<CharmSlot, number[]> }>;
  /** Charmed runners Task 8: a breakable crowd control's damage cap of a level-80 caster (SAE l.490–522; tools/character-data.ts). */
  ccDamageCap?: number;
  /** Stage S5a1 Task 4: the provider table by "class:role" (tools/character-data.ts). */
  providers?: Record<string, Provision[]>; deferred?: Record<string, ProvisionNote[]>; notBuilt?: Record<string, ProvisionNote[]>; choices?: Record<string, ProvisionChoice[]>;
  /** The premades' talents and glyphs by "class:role" (sheet.ts reads the same), and their known spells (HasSpell). */
  specs: Record<string, { talents: number[]; glyphs: number[]; known?: number[] }>;
  /** The pets by kind (S8a2 Task 1: tools/character-data.ts from specs.ts PET_KINDS). */
  pets?: Record<string, PetData>;
  /** The summoned trap objects by entry (S8a2 Task 14: tools/character-data.ts from gameobject_template). */
  gameObjects?: Record<string, TrapObject>;
  /** The items a runner carries, by entry (tools/character-data.ts from item_template; spells/items.ts). */
  carried?: Record<string, CarriedItem>;
};

/**
 * An item a runner carries (item_template): maxcount (0: no limit) and stackable (GetMaxStackSize), its ItemLimitCategory and the
 * category's Quantity (ItemLimitCategory.dbc), and its on-use spell with charges (negative: the item is used up) and the item's cooldowns
 * (Player::AddSpellAndCategoryCooldowns P l.11111–11145).
 */
export interface CarriedItem { /** ItemTemplate::IsPotion (class 0, subclass 1). */ potion?: true; maxCount: number; stackable: number; limitCategory?: number; limitCount?: number;
  use?: { spell: number; charges: number; cooldown: number; category: number; categoryCooldown: number } }
/** An item's template (characters.json `carried`); an entry not exported is an error. */
export function carriedItem(entry: number): CarriedItem {
  const item = D.carried?.[entry];
  if (!item) throw new Error(`item ${entry}: not in characters.json carried (a kit's reagent, created or starting item; run node tools/character-data.ts)`);
  return item;
}
/** The carried items by entry. */
export const carriedItems = (): Readonly<Record<string, CarriedItem>> => D.carried ?? {};

/**
 * A summoned GAMEOBJECT_TYPE_TRAP's template (gameobject_template, GameObjectData.h l.113–131): its diameter (yd), spell, type (0 stays,
 * 1 despawns after its cast, 2 a bomb), cooldown and start delay (seconds).
 */
export interface TrapObject { type: number; diameter: number; spell: number; trapType: number; cooldown: number; startDelay: number }
/** A summoned object's template (characters.json `gameObjects`); an entry not exported is an error. */
export function trapObjectOf(entry: number): TrapObject {
  const o = D.gameObjects?.[entry];
  if (!o) throw new Error(`gameobject ${entry}: not in characters.json gameObjects (a kit spell's summon; run node tools/character-data.ts)`);
  return o;
}

/**
 * A pet kind's data at level 80 (S8a2 Task 1; tools/character-data.ts): pet_levelstats (health, armour, the create stats; Guardian::InitStatsForLevel
 * PET l.1152–1177), the run speed rate (l.1112–1115), the attack time (l.1131–1137), the weapon damage (l.1206–1210); its level-up spells (highest
 * ranks), its family's passives, its talents (the premade link's spells), the spells it does not autocast (specs.ts PET_KINDS) and its combat reach.
 */
export interface PetData {
  family: number; levelStats: { health: number; armor: number; stats: number[]; mana?: number }; speedRate: number; attackTime: number; damage: [number, number];
  spells: number[]; passives: number[]; talents: number[]; autocastOff: number[]; combatReach: number;
  /** A SUMMON_PET (a warlock's demon, PET l.1092–1099): mana, no focus, no happiness (specs.ts PET_KINDS `summon`). */
  summon?: true;
  /** A demon's creature entry (its own, PET l.1117: GetEntry for the Guardian formulas' multiplicators). */
  entry?: number;
  /** Its melee's school mask (SetMeleeDamageSchool, PET l.1124–1127: a guardian's creature_template dmgschool); absent: physical. */
  school?: number;
  /**
   * A guardian's creature_template DamageModifier and BaseVariance, which Creature::CalculateMinMaxDamage reads (SS l.1117–1181) for a
   * non-physical swing (CalculateDamage without the total pct, U l.1763–1769).
   */
  damageModifier?: number; variance?: number;
  /** A guardian (guardians.ts): no pet of Player::GetPet; its data is built from summonCreatures by entry, not read from `pets`. */
  guardian?: true;
  /**
   * The native scale (tools/character-data.ts): a hunter pet's at level 80 (Pet::GetNativeObjectScale PET l.2502–2551), a SUMMON_PET's or a
   * guardian's creature_template_model.DisplayScale; `combatReach` is the reach at it (a Pet's 1.5 times it, CR l.3602–3605).
   */
  scale?: number;
}
/** The guardians' pet data by kind ("guardian:<entry>"), filled by guardians.ts (a hook: data.ts imports no engine module). */
export const petDataHooks: { guardian?: (kind: string) => PetData | undefined } = {};
/** A pet kind's data (characters.json `pets`, or a guardian's from guardians.ts); an unknown kind is an error. */
export function petDataOf(kind: string): PetData {
  const pet = D.pets?.[kind] ?? (kind.startsWith("guardian:") ? petDataHooks.guardian?.(kind) : undefined);
  if (!pet) throw new Error(`pet kind ${kind}: not in characters.json pets (specs.ts PET_KINDS; run node tools/character-data.ts), nor a built guardian (guardians.ts)`);
  return pet;
}
/** A CONDITION_SOURCE_TYPE_SPELL_PROC row (ConditionMgr: ConditionTarget 0 the actor, 1 the action target, SA l.2325). */
export interface ProcCondition { target: number; type: number; value1: number; value2: number; negative: boolean; elseGroup: number }
/** The spell's proc conditions (SA l.2323–2327), none for most. */
export const procConditionsOf = (id: number): readonly ProcCondition[] => D.procConditions[id] ?? [];
/** SpellShapeshiftForm.dbc's flags1 of a form (SI l.1489–1494 reads it); a form no spec takes is an error. */
export function formFlagsOf(form: number): number {
  const flags = D.forms[form];
  if (flags === undefined) throw new Error(`form ${form}: its SpellShapeshiftForm flags are not exported (tools/character-data.ts forms)`);
  return flags;
}
/** SpellShapeshiftForm.dbc's creatureType of a form (field 20; −1 or 0: none); a form no spec takes is an error. */
export function formCreatureTypeOf(form: number): number {
  const type = D.formCreatureTypes[form];
  if (type === undefined) throw new Error(`form ${form}: its SpellShapeshiftForm creature type is not exported (tools/character-data.ts formCreatureTypes)`);
  return type;
}
/** A form's SpellShapeshiftForm.dbc attackSpeed (field 22; the `formAttackSpeeds` export): 0 for a form without one; a form not exported throws. */
export function formAttackSpeedOf(form: number): number {
  const speed = (D as unknown as { formAttackSpeeds: Record<string, number> }).formAttackSpeeds[form];
  if (speed === undefined) throw new Error(`form ${form}: its SpellShapeshiftForm attack speed is not exported (tools/character-data.ts formAttackSpeeds)`);
  return speed;
}
/** The triggers neither Spell.dbc nor spell_dbc has (the export's absentSpells). */
const ABSENT: ReadonlySet<number> = new Set(D.absentSpells);
/** The exported spells the client's Spell.dbc lacks in enGB or deDE (the export's serverOnlySpells, from spell_dbc). */
const SERVER_ONLY: ReadonlySet<number> = (() => {
  // An export from before the list would pass every check against it: an error, never an empty set.
  if (!Array.isArray(D.serverOnlySpells)) throw new Error("characters.json has no serverOnlySpells (run node tools/character-data.ts)");
  return new Set(D.serverOnlySpells);
})();

/** SpellEffects (SharedDefines.h). */
export const EFFECT = {
  SCHOOL_DAMAGE: 2, DUMMY: 3, APPLY_AURA: 6, HEALTH_LEECH: 9, HEAL: 10, PERSISTENT_AREA_AURA: 27, ENERGIZE: 30, LEARN_SPELL: 36, POWER_BURN: 62, TRIGGER_SPELL: 64,
  INTERRUPT_CAST: 68, HEAL_MAX_HEALTH: 67, SCRIPT_EFFECT: 77, ATTACK_ME: 114, HEAL_PCT: 136, ENERGIZE_PCT: 137, ACTIVATE_RUNE: 146, DISPEL: 38,
  WEAPON_DAMAGE_NOSCHOOL: 17, WEAPON_PERCENT_DAMAGE: 31, WEAPON_DAMAGE: 58, NORMALIZED_WEAPON_DMG: 121, ADD_COMBO_POINTS: 80,
  ADD_EXTRA_ATTACKS: 19,
} as const;
/** The weapon-damage effects, all handled by Spell::EffectWeaponDmg (SpellEffects.cpp l.89, 103, 130, 193). */
export const WEAPON_EFFECTS: ReadonlySet<number> = new Set([EFFECT.WEAPON_DAMAGE_NOSCHOOL, EFFECT.WEAPON_PERCENT_DAMAGE, EFFECT.WEAPON_DAMAGE, EFFECT.NORMALIZED_WEAPON_DMG]);
/**
 * Powers (SharedDefines.h l.257–266): what Spell.dbc's PowerType names; a Death Knight's unit power is its runic power.
 * POWER_HEALTH 0xFFFFFFFE (−2): the health is the cost (SI l.2853–2856).
 */
export const POWER = { MANA: 0, RAGE: 1, FOCUS: 2, ENERGY: 3, HAPPINESS: 4, RUNE: 5, RUNIC_POWER: 6, HEALTH: -2 } as const;
/** SpellPreventionType (SharedDefines.h l.1555–1560). */
export const PREVENTION = { SILENCE: 1, PACIFY: 2 } as const;
/**
 * SpellEffects that put an aura on the unit: APPLY_AURA 6 and the area auras on the caster's group,
 * APPLY_AREA_AURA_PARTY 35 and _RAID 65: the part of SpellEffectInfo::IsUnitOwnedAuraEffect (SI l.378–388,
 * 404–407) that the player kits use. The sheet and the runner read the same set. APPLY_AREA_AURA_PET 119 (Focused Fire, Master
 * Demonologist) and APPLY_AREA_AURA_OWNER 143 (Demonic Knowledge 35696, the Demonology warlock 17 Dec 2026): a pet's, its owner gets the
 * application (areaAura.ts); the 143 aura's own holder has none of its effect (mods.ts appliedEffects).
 */
export const AURA_EFFECTS: ReadonlySet<number> = new Set([EFFECT.APPLY_AURA, 35, 65, 119, 143]);
/** SpellDmgClass. */
export const DMG_CLASS = { NONE: 0, MAGIC: 1, MELEE: 2, RANGED: 3 } as const;
/**
 * AuraStateType (SharedDefines.h l.1280–1303), those the runner reads: AURA_STATE_HEALTHLESS_20_PERCENT 2 (Hammer of Wrath's
 * TargetAuraState, S6a Task 7), AURA_STATE_JUDGEMENT 5 (the judgements' CasterAuraState, S6a Task 4) and AURA_STATE_SWIFTMEND 15
 * (Swiftmend's TargetAuraState).
 */
export const AURA_STATE = { DEFENSE: 1, HEALTHLESS_20_PERCENT: 2, FROZEN: 4, JUDGEMENT: 5, CONFLAGRATE: 14, SWIFTMEND: 15, DEADLY_POISON: 16, ENRAGE: 17, BLEEDING: 18 } as const;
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
  /** AttributesEx1 0x00100000 SPELL_ATTR1_FINISHING_MOVE_DAMAGE, 0x00400000 _DURATION (SharedDefines.h l.427, l.429): need combo points. */
  FINISHING_MOVE_DAMAGE: { ex: 1, bit: 0x00100000 },
  FINISHING_MOVE_DURATION: { ex: 1, bit: 0x00400000 },
  /** AttributesEx1 0x00000400 SPELL_ATTR1_NO_THREAT (SharedDefines.h l.417). */
  NO_THREAT: { ex: 1, bit: 0x00000400 },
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
  /** Attributes 0x00000004 SPELL_ATTR0_ON_NEXT_SWING_NO_DAMAGE (SharedDefines.h l.372). */
  ON_NEXT_SWING_NO_DAMAGE: { ex: 0, bit: 0x00000004 },
  /** Attributes 0x00000400 SPELL_ATTR0_ON_NEXT_SWING (SharedDefines.h l.380). */
  ON_NEXT_SWING: { ex: 0, bit: 0x00000400 },
  /** Attributes 0x00200000 SPELL_ATTR0_NO_ACTIVE_DEFENSE (SharedDefines.h l.391). */
  NO_ACTIVE_DEFENSE: { ex: 0, bit: 0x00200000 },
  /** AttributesEx2 0x00000020 SPELL_ATTR2_AUTO_REPEAT (SharedDefines.h l.449): Auto Shot 75, Shoot (wands). */
  AUTO_REPEAT: { ex: 2, bit: 0x00000020 },
  /** AttributesEx2 0x00020000 SPELL_ATTR2_DO_NOT_RESET_COMBAT_TIMERS (SharedDefines.h l.461). */
  DO_NOT_RESET_COMBAT_TIMERS: { ex: 2, bit: 0x00020000 },
  /** AttributesEx3 0x00000008 SPELL_ATTR3_COMPLETELY_BLOCKED (SharedDefines.h l.484). */
  COMPLETELY_BLOCKED: { ex: 3, bit: 0x00000008 },
  /** AttributesEx3 0x00000400 SPELL_ATTR3_REQUIRES_MAIN_HAND_WEAPON (SharedDefines.h). */
  REQUIRES_MAIN_HAND_WEAPON: { ex: 3, bit: 0x00000400 },
  /** AttributesEx3 0x01000000 SPELL_ATTR3_REQUIRES_OFF_HAND_WEAPON (SharedDefines.h l.505). */
  REQUIRES_OFF_HAND_WEAPON: { ex: 3, bit: 0x01000000 },
  /** AttributesEx4 0x00000100 SPELL_ATTR4_IGNORE_DAMAGE_TAKEN_MODIFIERS (SharedDefines.h l.526). */
  IGNORE_DAMAGE_TAKEN_MODIFIERS: { ex: 4, bit: 0x00000100 },
  /** AttributesEx5 0x00010000 SPELL_ATTR5_AURA_AFFECTS_NOT_JUST_REQ_EQUIPPED_ITEM (SharedDefines.h l.571). */
  AURA_AFFECTS_NOT_JUST_REQ_EQUIPPED_ITEM: { ex: 5, bit: 0x00010000 },
  /** AttributesEx6 0x02000000 SPELL_ATTR6_DOESNT_RESET_SWING_TIMER_IF_INSTANT (SharedDefines.h l.617). */
  DOESNT_RESET_SWING_TIMER_IF_INSTANT: { ex: 6, bit: 0x02000000 },
  /** AttributesEx7 0x00800000 SPELL_ATTR7_NO_ATTACK_DODGE (SharedDefines.h l.652). */
  NO_ATTACK_DODGE: { ex: 7, bit: 0x00800000 },
  /** AttributesEx7 0x01000000 SPELL_ATTR7_NO_ATTACK_PARRY (SharedDefines.h l.653). */
  NO_ATTACK_PARRY: { ex: 7, bit: 0x01000000 },
  /** AttributesEx7 0x02000000 SPELL_ATTR7_NO_ATTACK_MISS (SharedDefines.h l.654). */
  NO_ATTACK_MISS: { ex: 7, bit: 0x02000000 },
} as const;

export const hasAttr = (spell: SpellInfo, attr: { ex: number; bit: number }): boolean =>
  ((attr.ex === 0 ? spell.attributes : spell.cast.attributesEx[attr.ex - 1] ?? 0) & attr.bit) !== 0;

/**
 * Spell::IsNextMeleeSwingSpell (Spell.cpp l.8443–8446; GetCurrentContainer l.8297–8307 puts such a spell in
 * CURRENT_MELEE_SPELL): AzerothCore reads SPELL_ATTR0_ON_NEXT_SWING_NO_DAMAGE only, not SPELL_ATTR0_ON_NEXT_SWING.
 */
export const isNextMeleeSpell = (spell: SpellInfo): boolean => hasAttr(spell, ATTR.ON_NEXT_SWING_NO_DAMAGE);

/** hasAttr for any exported record (a talent has no cast fields). */
export const recordHasAttr = (record: SpellRecord, attr: { ex: number; bit: number }): boolean =>
  ((attr.ex === 0 ? record.attributes : record.attributesEx[attr.ex - 1] ?? 0) & attr.bit) !== 0;

/** A spell's record, or undefined when characters.json does not carry it (a boss's spell). */
export const recordOf = (id: number): SpellRecord | undefined => D.spells[id];
/** Every exported spell record's id (the kits, their passives, talents and items, and the spells these trigger: tools/character-data.ts). */
export const recordIds = (): number[] => Object.keys(D.spells).map(Number);

/**
 * A castable spell; an error when it is not a kit spell (run node tools/character-data.ts). Built once per record (the engine-speed
 * criterion, 13 Dec 2026: a fresh copy per call was a tenth of a scenario's time): the info is the record with its id, a function of the
 * record alone, frozen so that no reader can change the shared one; a test's record (defineSpellForTest) is another record, so it gets its own.
 */
const infoCache = new Map<number, { record: SpellRecord; info: SpellInfo }>();
export function spellInfo(id: number): SpellInfo {
  const record = D.spells[id];
  const hit = infoCache.get(id);
  if (hit && hit.record === record) return hit.info;
  if (!record?.cast) throw new Error(`spell ${id} is not a kit spell in characters.json (src/engine/character/specs.ts KITS, then node tools/character-data.ts)`);
  const info: SpellInfo = Object.freeze({ ...record, id, cast: record.cast });
  infoCache.set(id, { record, info });
  return info;
}

/** A boss module's cast as EffectInterruptCast reads it (SE l.3953–3958), from bosses/casts.ts; one not listed there is an error. */
export interface ModuleCast { name: string; school: number; preventionType: number; interruptFlags: number; channelInterruptFlags: number;
  /** Spell.dbc's Dispel (field 2): DISPEL_CURSE 2 for Curse of Torpor 71237. */
  dispel: number;
  /** Attributes (field 4) and the effects' Effect, aura and implicit targets: SpellInfo::IsPositive's reads (procs.ts isPositiveSpell). */
  attributes: number;
  /** AttributesEx to AttributesEx7 (fields 5–11): Spell::CheckCasterAuras' reads (creature.ts moduleCastRefusal). */
  attributesEx: number[];
  effects: { effect: number; aura: number; target: number; targetB: number }[] }
/** A boss module's damage or melee spell (bosses/casts.ts MODULE_DAMAGE) as a SpellInfo; one not listed there is an error. */
export function moduleSpellInfo(id: number): SpellInfo {
  const record = D.moduleSpells[id];
  if (!record?.cast) throw new Error(`spell ${id}: not a module damage spell of src/engine/bosses/casts.ts MODULE_DAMAGE (run node tools/character-data.ts)`);
  return { ...record, id, cast: record.cast };
}
/** Whether the spell is a boss module's damage spell of bosses/casts.ts MODULE_DAMAGE (moduleSpellInfo has its record). */
export const isModuleSpell = (id: number): boolean => D.moduleSpells[id] !== undefined;
/** Whether the spell is a boss module's cast of bosses/casts.ts (moduleCastOf has its fields). */
export const isModuleCast = (id: number): boolean => D.moduleCasts[id] !== undefined;
export function moduleCastOf(id: number): ModuleCast {
  const c = D.moduleCasts[id];
  if (!c) throw new Error(`spell ${id}: not a module cast of src/engine/bosses/casts.ts (its interrupt fields are not exported)`);
  return c;
}
/**
 * A creature's template immunities (creature_immunities, SpellMgr::LoadCreatureImmunities SM l.65–106; Creature::LoadTemplateImmunities
 * CR l.2271–2305) and its creature type: SchoolMask, DispelTypeMask, MechanicsMask (bit i is mechanic i), the effect and aura types,
 * ImmuneAoE and ImmuneChain. An entry without a row has all of them empty.
 */
export interface CreatureImmunity { type: number; school: number; dispel: number; mechanic: number; effects: number[]; auras: number[]; immuneAoE: boolean; immuneChain: boolean }
/**
 * The template immunities of a module creature (bosses/entries.ts) at a difficulty index (0 10N, 1 25N, 2 10H, 3 25H: the
 * difficulty_entry the map's difficulty selects, Creature::InitEntry); an entry not exported is an error.
 */
export function creatureImmunityOf(entry: number, difficulty: number): CreatureImmunity {
  const entries = D.creatureEntries[entry];
  if (!entries) throw new Error(`creature ${entry}: not in src/engine/bosses/entries.ts (its creature_immunities are not exported; run node tools/character-data.ts)`);
  return D.creatureImmunities[entries[difficulty]!]!;
}
/** The map's difficulty (Difficulty: RAID_DIFFICULTY_10MAN_NORMAL 0, 25MAN_NORMAL 1, 10MAN_HEROIC 2, 25MAN_HEROIC 3). */
export const DIFFICULTY: Readonly<Record<World["difficulty"], number>> = { "10n": 0, "25n": 1, "10h": 2, "25h": 3 };
/** SPELL_AURA_MOD_TAUNT 11 (SpellAuraDefines.h), SPELL_EFFECT_ATTACK_ME 114 (SharedDefines.h). */
const MOD_TAUNT = 11, ATTACK_ME = 114;
/**
 * Whether a module creature's template is immune to taunts at the world's difficulty: its creature_immunities row holds the aura
 * MOD_TAUNT or the effect ATTACK_ME (Creature::LoadTemplateImmunities, Creature.cpp l.2271–2305, applied at spawn, l.700). Of the
 * modules' entries only heroic Lady Deathwhisper's has it (38296 and 38297, row −287); a boss script's ApplySpellImmune (her
 * phase two, boss_lady_deathwhisper.cpp l.326–327) and its Reset (l.260–261) are the script's own and do not lift it [Fable,
 * 23 Nov 2026]. The module's tauntImmune is set from it at spawn, so the model taunts (bots.ts, combat.ts taunt) and the runner's
 * Dark Command (isImmuneToSpell) agree for every tank. Open against Rising Gods: whether its heroic Deathwhisper is taunt-immune
 * from the pull.
 */
export function templateTauntImmune(entry: number, difficulty: World["difficulty"]): boolean {
  const t = creatureImmunityOf(entry, DIFFICULTY[difficulty]);
  return t.auras.includes(MOD_TAUNT) || t.effects.includes(ATTACK_ME);
}

/**
 * A module creature's combat data at a difficulty index (0 10N, 1 25N, 2 10H, 3 25H), exported from creature_template
 * (type_flags BOSS_MOB, type, flags_extra), ceil(creature_classlevelstats.BaseArmor × ArmorModifier) (CD l.327–330) and
 * creature_model_info.BoundingRadius × the scale (Creature.cpp l.3599); an entry not exported is an error.
 */
export function creatureCombatOf(entry: number, difficulty: number): CreatureCombat {
  const entries = D.creatureEntries[entry];
  if (!entries) throw new Error(`creature ${entry}: not in src/engine/bosses/entries.ts (its combat data is not exported; run node tools/character-data.ts)`);
  const c = D.creatureCombat[entries[difficulty]!];
  if (!c) throw new Error(`creature ${entry} difficulty ${difficulty}: no combat data in characters.json (node tools/character-data.ts)`);
  return c;
}

/** A spell neither Spell.dbc nor spell_dbc has, named as a trigger by an exported spell (EffectTriggerSpell SE l.931–937: nothing). */
export const isAbsentSpell = (id: number): boolean => ABSENT.has(id);

/**
 * An exported spell the client cannot name: its Spell.dbc has no row for it in enGB or deDE (AzerothCore's spell_dbc has one,
 * e.g. Rune Strike's window 56817). The gateway returns no record for it, so a page never asks for its name or icon.
 */
export const isServerOnlySpell = (id: number): boolean => SERVER_ONLY.has(id);

/** spell_bonus_data's row (Unit::SpellDamageBonusDone, U l.8654–8680), if any. */
export const bonusOf = (id: number): SpellBonus | undefined => D.spellBonus[id];
/** spell_threat's row (SpellThreatEntry): flatMod, pctMod, apPctMod (S l.5800–5807, TM l.721–723). */
export interface ThreatEntry { flat: number; pct: number; apPct: number }
/** spell_threat's row, with its first rank's fallback applied by the export (SM l.975–988), if any. */
export const threatEntryOf = (id: number): ThreatEntry | undefined => D.spellThreat[id];
/** spell_threat's pctMod (TM l.721–723), 1 without a row. */
export const threatPctOf = (id: number): number => D.spellThreat[id]?.pct ?? 1;
/** DispelType (SharedDefines.h l.1374–1378). */
export const DISPEL = { MAGIC: 1, DISEASE: 3, POISON: 4 } as const;
/**
 * Effect `i`'s BasePoints (+1 for DieSides > 0, as exported), DieSides and RealPointsPerLevel, also of an effect without an
 * Effect (valueOnly); zeros for an index with nothing.
 */
export function effectPoints(record: SpellRecord, i: number): { points: number; dieSides: number; perLevel: number } {
  const e = record.effects.find((x) => x.i === i) ?? record.valueOnly?.find((x) => x.i === i);
  return e ? { points: e.points, dieSides: e.dieSides, perLevel: e.perLevel } : { points: 0, dieSides: 0, perLevel: 0 };
}

/**
 * An effect's CalcValue without a caster (a script's Load: GetSpellInfo()->Effects[i].CalcValue(), no spell mods): its points; a roll or a
 * per-level part is not built (moved from scripts/paladin.ts in S7a1 Task 3).
 */
export function plainValue(spell: number, i: number): number {
  const { points, dieSides, perLevel } = effectPoints(recordOf(spell)!, i);
  if (dieSides > 1 || perLevel) throw new Error(`spell ${spell} effect ${i}: a rolled or per-level CalcValue in a script's Load is not built`);
  return points;
}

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
 * where the row has 0 (SM l.2119–2126), else the generated one, else none (it cannot proc). Its conditions
 * (CONDITION_SOURCE_TYPE_SPELL_PROC, SA l.2323–2327) are procConditionsOf's; procs.ts checks them where AzerothCore does.
 */
/** SpellMgr::GetSpellEnchantProcEvent: the enchant's spell_enchant_proc_data row, or undefined (S12a2 Task 5). */
export const enchantProcOf = (enchant: number): EnchantProcEntry | undefined => D.enchantProc[enchant];

/**
 * The proc entry is a function of the spell's spell_proc row and record: built once per pair (the engine-speed criterion, 13 Dec 2026),
 * frozen, and built again when a test defines either anew (defineSpellForTest puts other objects in place).
 */
const procCache = new Map<number, { row: unknown; record: SpellRecord | undefined; entry: ProcEntry | undefined }>();
export function procOf(id: number): ProcEntry | undefined {
  const row = D.spellProc[id], record = D.spells[id];
  const hit = procCache.get(id);
  if (hit && hit.row === row && hit.record === record) return hit.entry;
  const built = buildProcEntry(row, record);
  const entry = built && Object.freeze(built);
  procCache.set(id, { row, record, entry });
  return entry;
}
function buildProcEntry(row: ProcEntry | undefined, record: SpellRecord | undefined): ProcEntry | undefined {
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

/**
 * SpellInfo::GetFirstRankSpell (SpellMgr::GetFirstSpellInChain): the chain's first rank, an exported spell outside a chain itself. A spell
 * the export does not carry is an error (its chain is unknown here), as is an export without the map.
 */
export function firstRankOf(id: number): number {
  if (!D.firstRanks) throw new Error("characters.json has no firstRanks (run node tools/character-data.ts)");
  const first = D.firstRanks[id];
  if (first !== undefined) return first;
  if (!D.spells[id]) throw new Error(`spell ${id} is not exported: its first rank is unknown (tools/character-data.ts)`);
  return id;
}
/**
 * spell_linked_spell's aura links of a spell (type 2, SPELL_LINK_AURA SpellMgr.h l.101; SpellMgr::LoadSpellLinked SM l.2625–2669):
 * GetSpellLinked(id + SPELL_LINK_AURA), in the table's order. A positive id is an aura the applied aura's caster adds to its holder, a
 * negative one an immunity to that spell id (Aura::HandleAuraSpecificMods SA l.1364–1402). An export without the map is an error.
 */
/**
 * spell_pet_auras of a spell (SpellMgr::GetPetAura SM l.1004–1012, LoadSpellPetAuras l.2476–2534): per DUMMY effect, the aura a player's pet
 * casts at itself while he holds the spell (Unit::AddPetAura U l.13384–13394, Pet::CastPetAuras PET l.2388–2408).
 */
export function petAurasOf(id: number): readonly { effect: number; pet: number; aura: number }[] {
  if (!D.petAuras) throw new Error("characters.json has no petAuras (run node tools/character-data.ts)");
  return D.petAuras[id] ?? [];
}
export function auraLinksOf(id: number): readonly number[] {
  if (!D.auraLinks) throw new Error("characters.json has no auraLinks (run node tools/character-data.ts)");
  return D.auraLinks[id] ?? [];
}
/**
 * spell_linked_spell's cast links of a spell (type 0 with a positive trigger, SPELL_LINK_CAST; SM l.2625–2669): at the end of Spell::_cast
 * (S l.4204–4215) a positive id is cast at the cast's unit target (else the caster), triggered; a negative one's auras leave the caster.
 */
export function castLinksOf(id: number): readonly number[] {
  if (!D.castLinks) throw new Error("characters.json has no castLinks (run node tools/character-data.ts)");
  return D.castLinks[id] ?? [];
}
/**
 * spell_linked_spell's remove links of an aura (type 0 with a negative trigger, SPELL_LINK_REMOVE: GetSpellLinked(−id)): when the aura goes
 * (Aura::HandleAuraSpecificMods SA l.1384–1392) a positive id is cast at the holder by the aura's caster unless it went by death, and a
 * negative one's auras leave the holder.
 */
export function removeLinksOf(id: number): readonly number[] {
  if (!D.removeLinks) throw new Error("characters.json has no removeLinks (run node tools/character-data.ts)");
  return D.removeLinks[id] ?? [];
}
/**
 * spell_linked_spell's hit links (type 1) of a spell (Spell::DoTriggersOnSpellHit, S l.3411–3424): at each hit unit, a negative id's auras
 * leave it (RemoveAurasDueToSpell), a positive id is cast by the unit at itself, triggered, with the spell's caster as original caster.
 */
export function hitLinksOf(id: number): readonly number[] {
  if (!D.hitLinks) throw new Error("characters.json has no hitLinks (run node tools/character-data.ts)");
  return D.hitLinks[id] ?? [];
}
/** A premade's charm table (charm.ts, exported by tools/character-data.ts; charmed runners Task 3): an export without it is an error. */
/**
 * AuraEffect::CalculateAmount's crowd-control amount (SAE l.490–522) for a level-80 caster: GetCreatureBaseStats(80, CLASS_WARRIOR)
 * ->BaseHealth[EXPANSION_WRATH_OF_THE_LICH_KING] / 4.75f, the damage that breaks it (HandleBreakableCCAuraProc SAE l.6925–6933).
 */
export function ccDamageCap(): number {
  if (D.ccDamageCap === undefined) throw new Error("characters.json has no ccDamageCap (run node tools/character-data.ts)");
  return D.ccDamageCap;
}

export function charmRowOf(key: string): { slots: CharmSlots; alternatives: Record<CharmSlot, number[]> } {
  if (!D.charmSpells) throw new Error("characters.json has no charmSpells (run node tools/character-data.ts)");
  const row = D.charmSpells[key];
  if (!row) throw new Error(`${key}: no charm table (charm.ts CHARM_PREMADES; that class's stage adds its row)`);
  return row;
}
/** The provider table by "class:role" (tools/character-data.ts, S5a1); a key without an entry, or an export without the table, is an error. */
export function providersOf(key: string): readonly Provision[] {
  const list = D.providers?.[key];
  if (!list) throw new Error(`no providers for ${key} in characters.json (run node tools/character-data.ts)`);
  return list;
}
/** A spec's talent spells (characters.json specs[key].talents, the premade's link; sheet.ts reads the same list). S5b Task 21. */
export const specTalentsOf = (key: string): readonly number[] => {
  const s = D.specs[key];
  if (!s) throw new Error(`no spec ${key} in characters.json (run node tools/character-data.ts)`);
  return s.talents;
};
/** A spec's known spells (characters.json specs[key].known: Player::HasSpell of the premade); an export without them is an error. */
export const specKnownOf = (key: string): readonly number[] => {
  const known = D.specs[key]?.known;
  if (!known) throw new Error(`no known spells for ${key} in characters.json (run node tools/character-data.ts)`);
  return known;
};
/**
 * Every provider debuff's spell: the provider table's debuffs of every class and role (S5a4). Here beside providersOf, not in
 * raidBuffs.ts, because combat.ts reads it (takenModifier) and data.ts imports nothing that imports combat.ts.
 */
const PROVIDER_DEBUFFS: ReadonlySet<number> = new Set([...Object.values(D.providers ?? {}).flatMap((list) => list.filter((p) => p.kind === "debuff").map((p) => p.spell)),
  // S5b Task 23: the playbook's judgements (raidBuffs.ts raidProvisions), not in the provider table (a judgement is the playbook's choice).
  ...Object.values(JUDGEMENT_DEBUFFS).map((j) => j.debuff)]);
/** Whether the spell is a provider debuff (a boss debuff the raid's composition puts on the boss and the adds, raidBuffs.ts). */
export const isProviderDebuff = (spell: number): boolean => PROVIDER_DEBUFFS.has(spell);
/** Every provider debuff's spell, in the table's order (the training HUD loads their names and icons). */
export const providerDebuffSpells = (): number[] => [...PROVIDER_DEBUFFS];
const tableOf = <T>(table: Record<string, T[]> | undefined, name: string, key: string): readonly T[] => {
  if (!table) throw new Error(`characters.json has no ${name} (run node tools/character-data.ts)`);
  if (!D.providers?.[key]) throw new Error(`no providers for ${key} in characters.json (run node tools/character-data.ts)`);
  return table[key] ?? [];
};
/** The spells S5b brings for a class and role, with the reason (providers.ts DEFERRED). */
export const deferredOf = (key: string): readonly ProvisionNote[] => tableOf(D.deferred, "deferred", key);
/** What a class and role would bring that S5a does not build (totems, an area aura of finite duration, ...): a run logs each (S5a3). */
export const notBuiltOf = (key: string): readonly ProvisionNote[] => tableOf(D.notBuilt, "notBuilt", key);
/** One spell per SpellSpecific-per-caster kind (a paladin's aura, a curse, a sting, an aspect), with its default until S5b. */
export const choicesOf = (key: string): readonly ProvisionChoice[] => tableOf(D.choices, "choices", key);
/** spell_group and spell_group_stack_rules as SpellMgr loads them (stacking.ts reads them; SM l.1712–1968). */
export function spellGroupData(): {
  groups: Readonly<Record<number, readonly number[]>>; rules: Readonly<Record<number, number>>;
  sameEffect: Readonly<Record<number, readonly number[]>>; sharedMisc: Readonly<Record<number, readonly (readonly [number, number])[]>>;
  /** The rule-3 groups whose aura-type guess ties (SM l.1890–1899: the hash order decides): each tied aura type with its shared pairs. */
  ties: Readonly<Record<number, Readonly<Record<number, readonly (readonly [number, number])[]>>>>;
} {
  if (!D.spellGroups || !D.spellGroupRules || !D.sameEffectAuras || !D.sameEffectSharedMisc || !D.sameEffectTies) throw new Error("characters.json has no spell groups (run node tools/character-data.ts)");
  return { groups: D.spellGroups, rules: D.spellGroupRules, sameEffect: D.sameEffectAuras, sharedMisc: D.sameEffectSharedMisc, ties: D.sameEffectTies };
}

/** Tests only: the definitions in force per spell, newest last, and the real data under them. */
const testLayers = new Map<number, {
  layers: { record: SpellRecord; proc: ProcEntry | undefined; bonus: SpellBonus | undefined; scripts: readonly string[] | undefined; conditions: readonly ProcCondition[] | undefined }[];
  record: SpellRecord | undefined; proc: ProcEntry | undefined; bonus: SpellBonus | undefined; scripts: string[] | undefined; conditions: ProcCondition[] | undefined;
}>();

/**
 * Tests only: a synthetic record, proc row, spell_bonus_data row and spell_script_names in the data for the test's
 * process; returns the undo (call it in `t.after`). Without `proc` the spell has no spell_proc row while it is defined,
 * without `bonus` no spell_bonus_data row (U l.8654–8680 reads it), without `scripts` no script, without `conditions` no proc
 * condition (SA l.2323–2327). Definitions of one spell nest:
 * the newest one in force is shown, and the real data comes back when the last is undone, in any order. The rule
 * under test stays AzerothCore's; only its input is made up.
 */
export function defineSpellForTest(id: number, record: SpellRecord, proc?: ProcEntry, bonus?: SpellBonus, scripts?: readonly string[], conditions?: readonly ProcCondition[]): () => void {
  let entry = testLayers.get(id);
  if (!entry) testLayers.set(id, entry = { layers: [], record: D.spells[id], proc: D.spellProc[id], bonus: D.spellBonus[id], scripts: D.spellScripts[id], conditions: D.procConditions[id] });
  const layer = { record, proc, bonus, scripts, conditions };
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

/**
 * The data's generation: it moves whenever a test's definition changes the data (showTestLayer). Caches of values made from the data
 * (procs.ts candidatesOf) keep the generation they were made at and are made again after it moved.
 */
let generation = 0;
export const dataGeneration = (): number => generation;

function showTestLayer(id: number): void {
  generation++;
  const entry = testLayers.get(id)!, top = entry.layers.at(-1);
  const shown = top ?? { record: entry.record, proc: entry.proc, bonus: entry.bonus, scripts: entry.scripts, conditions: entry.conditions };
  if (shown.record) D.spells[id] = shown.record; else delete D.spells[id];
  if (shown.proc) D.spellProc[id] = shown.proc; else delete D.spellProc[id];
  if (shown.bonus) D.spellBonus[id] = shown.bonus; else delete D.spellBonus[id];
  if (shown.scripts) D.spellScripts[id] = [...shown.scripts]; else delete D.spellScripts[id];
  if (shown.conditions) D.procConditions[id] = [...shown.conditions]; else delete D.procConditions[id];
  if (!top) testLayers.delete(id);
}
