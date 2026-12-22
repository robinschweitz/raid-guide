// A character's sheet at level 80 (stage S0 of the real characters,
// docs/superpowers/specs/2026-11-22-character-sheets-s0-design.md): stats, health, mana, armour,
// attack and spell power, crit, hit, haste, expertise, defence, dodge, parry, block, mana
// regeneration, after AzerothCore's StatSystem.cpp (.pb-build/src/server/game/Entities/Unit, "SS l."
// below), Player.cpp ("P l.") and SpellAuraEffects.cpp ("SAE l."). The data: specs.ts and
// src/generated/characters.json (tools/character-data.ts). Pure: the same character gives the same sheet.

import data from "../../generated/characters.json" with { type: "json" };
import { AMMO, visibleGear, wornGear, type GearTier } from "../../training/Gear.ts";
import type { Role } from "../types.ts";
import { ATTR, AURA_EFFECTS, auraLinksOf, recordHasAttr, recordOf } from "../spells/data.ts";
import { AURA, spellMod, type SpellModView } from "../spells/mods.ts";
import { handlerApplied, totalModifier, totalMultiplier } from "../spells/stacking.ts";
import { checkShapeshiftWith } from "../spells/shapeshift.ts";
import { CHILL_OF_THE_THRONE, CLASS_IDS, CLASS_PASSIVES, FORM_PASSIVES, LEADER_OF_THE_PACK, SURVIVAL_OF_THE_FITTEST, MASTER_SHAPESHIFTER, RACIALS, RAID_BUFFS, SCRIPT_TRIGGERS, SPECS, specKey, STANCE_SPELLS } from "./specs.ts";

/** Titan's Grip's damage reduction (EffectTitanGrip SE l.6226: CastSpell(unitTarget, 49152, true)). */
const TITANS_GRIP_PENALTY = 49152;

interface SpellData {
  name: string; rank: string; attributes: number; stances: number; stancesNot: number;
  /** AttributesEx … AttributesEx7 (tools/character-data.ts): [1] is AttributesEx2. */
  attributesEx: number[];
  itemClass: number; itemSubclassMask: number; itemInventoryMask: number; icon: number;
  family: number; familyFlags: [number, number, number];
  effects: { i: number; effect: number; aura: number; points: number; misc: number; miscB: number; trigger: number; classMask: [number, number, number] }[];
}
interface ItemData {
  armor: number; block: number; stats: [number, number][]; itemset: number; equip: number[]; inventoryType: number;
  /** item_template's spells with ITEM_SPELLTRIGGER_CHANCE_ON_HIT 2 (S12a2 Task 5). */
  onHit: number[]; cls: number; subclass: number; sockets: number[]; socketBonus: number; bonusArmor: number;
  /** item_template dmg_min1/dmg_max1, delay (ms), dmg_type1 (a school, not a mask), dmg_min2/dmg_max2. */
  damage: [number, number]; delay: number; damageType: number; damage2: [number, number];
  /** item_template holy_res … arcane_res (BASE_VALUE of each school's resistance, P l.7060–7076; charmed runners Task 7). */
  resist: number[];
}
interface Gem { enchant: number; color: number }
const D = data as unknown as {
  level: number;
  classes: Record<string, { id: number; hp: number; mana: number; stats: number[] }>;
  races: Record<string, number[]>;
  specs: Record<string, { link: string; talents: number[]; glyphs: number[] }>;
  items: Record<string, ItemData>;
  itemSets: Record<string, { bonuses: [number, number][] }>;
  gt: { combatRatings: number[]; meleeCritBase: Record<string, number>; meleeCrit: Record<string, number>; spellCritBase: Record<string, number>; spellCrit: Record<string, number>; regenMPPerSpt: Record<string, number>; ratingScalar: Record<string, number[]> };
  spells: Record<string, SpellData>;
  enchantments: Record<string, { effects: { type: number; amount: number; arg: number }[] }>;
  enhancements: Record<string, { meta: Gem; gem: Gem; enchants: Record<string, number>; imbues?: Record<string, number> }>;
  formAttackSpeeds: Record<string, number>;
  /** SpellShapeshiftForm.dbc flags1 by form (tools/character-data.ts forms). */
  forms: Record<string, number>;
};

/** What a sheet is made of. */
export interface CharacterInput {
  cls: string;
  role: Role;
  /** The spec's name (specs.ts SpecDef.spec); absent: the class and role's default. The sheet's tables are read by its specKey. */
  spec?: string;
  race: number;
  /** In Icecrown Citadel: Chill of the Throne's −20 % dodge. */
  icc: boolean;
  /** The raid's buffs on it (default: RAID_BUFFS); the parity check gives the reference character's own. */
  buffs?: readonly number[];
  /**
   * A buff's stack amount by spell (default 1): each of its effects' amounts times it (AuraEffect::CalculateAmount, SAE l.580).
   * spells/avoidance.ts folds a stacked rating aura held in the fight with it.
   */
  stacks?: Readonly<Record<number, number>>;
  /**
   * A received buff's amounts by effect, as its caster computed them (CalcValue with the caster's spell mods, SI l.409–470; S5a2): they
   * replace the receiver's own modded amount; the stacks still multiply. Absent: the receiver's mods, as RAID_BUFFS had them.
   */
  buffAmounts?: Readonly<Record<number, Readonly<Record<number, number>>>>;
  /** A received area aura's effects in range, as a bit mask by effect index (UnitAura::FillTargetMap per effect, SA l.2926–2985); absent: all. */
  buffMasks?: Readonly<Record<number, number>>;
  /** With the guide's gems and enchants (default); the parity check's reference character has none. */
  enhancements?: boolean;
  /** Better gear than the premade's own (Gear.ts GearTier: the 25-player heroic mode's); absent: its own. */
  gear?: GearTier;
  /**
   * Spells the character does not hold although the premade would give them (default none): a reference character the server could
   * not give them (S3b: Paritydru lacks Tree of Life's passive 5420, Player::LearnSpell refusing the talent 65139, P l.3327–3333), the
   * caster-form segment (without the form 33891, so without what the form brings: FORM_PASSIVES, the stance-bound talents), a glyph
   * taken off. Each is left out wherever the sheet would add it.
   */
  without?: readonly number[];
  /**
   * A runner's held auras that move its sheet in the fight (character/held.ts, S6a Task 2): each effect whose bit is in `mask`, at the
   * held amount (its caster's amount times its stacks, SAE l.580). They join the aura effects the sheet's formulas read; they never
   * join `auras` (the proc candidates: procs.ts reads the held aura itself) nor the sheet's `auraEffects` (mods.ts auraEffectsOf
   * reads the held aura itself, so they would count twice).
   */
  held?: readonly { spell: number; mask: number; amounts: Readonly<Record<number, number>> }[];
  /** A runner's sheet (S7a2 Task 10): the spec's `held` self buffs are left out of `self`; enableCaster applies them as held auras. */
  runner?: true;
  /**
   * The stance self buff the character holds now in place of its spec's own (specs.ts SPECS.self, STANCE_SPELLS: a druid's shapeshift
   * form, a Death Knight's presence, a warrior's stance), since a cast or a cancel in the fight changed it (stance.ts setStance;
   * AuraEffect::HandleAuraModShapeshift SAE l.2009–2270, the presences' SPELL_SPECIFIC_PRESENCE exclusivity SI l.1405–1445); 0: none of that
   * kind (a druid's caster form). Absent: the spec's own. The stance's own SCRIPT_TRIGGERS and its form's passives come with it, as the spec's own do.
   */
  stance?: number;
}

export const STAT_NAMES = ["strength", "agility", "stamina", "intellect", "spirit"] as const;

/**
 * UNIT_FIELD_(RANGED_)ATTACK_POWER, _MODS and _MULTIPLIER as the server sets them (StatSystem.cpp
 * l.517–522: the BASE_VALUE × BASE_PCT part and the TOTAL_VALUE part as whole numbers, TOTAL_PCT − 1).
 */
export interface AttackPowerFields { base: number; mods: number; multiplier: number }

/**
 * The attack power the client shows (UnitAttackPower 0x610b60, UnitRangedAttackPower 0x610ca0): each
 * field times (multiplier + 1.0f, the float at 0x9e1130), stored as a float (fstp dword) and rounded to
 * the nearest integer, ties to even (fistp), then added. It can differ from the server's
 * GetTotalAttackPowerValue by a point: 3306 and 925 at ×1.1 show 3637 + 1018 = 4655, the server's 4654.1.
 */
export function shownAttackPower(fields: AttackPowerFields): number {
  const scale = Math.fround(Math.fround(fields.multiplier) + 1);
  const shown = (value: number) => {
    const x = Math.fround(scale * value), floor = Math.floor(x), rest = x - floor;
    return rest > 0.5 || (rest === 0.5 && floor % 2 !== 0) ? floor + 1 : floor;
  };
  return shown(fields.base) + shown(fields.mods);
}

/**
 * A hand's weapon as the server holds it (stage S2a1), for the melee code (spells/melee.ts):
 * - the item: item_template dmg_min1, dmg_max1, delay (ms), dmg_type1 as a school mask (Player::GetMeleeDamageSchoolMask
 *   P l.7341–7349), dmg_min2/max2 (`second`), InventoryType, subclass;
 * - UNIT_MOD_DAMAGE_MAINHAND/_OFFHAND's TOTAL_VALUE and TOTAL_PCT as floats (U l.11772–11844, P l.5171–5224, the off
 *   hand's 0.5 U l.11822–11826);
 * - its speed: m_modAttackSpeedPct, UNIT_FIELD_BASEATTACKTIME as the float AzerothCore stores in it (`baseAttackTime`,
 *   SetFloatValue in ApplyAttackTimePercentMod U l.13134–13150; Unit::Attack reads it, U l.7257), GetAttackTime
 *   (UNIT_FIELD_BASEATTACKTIME / m_modAttackSpeedPct, Unit.h l.923–927) and the swing, int32(GetAttackTime ×
 *   m_modAttackSpeedPct) (resetAttackTimer U l.769–772);
 * - UNIT_FIELD_MINDAMAGE/MAXDAMAGE (or the off hand's) with the sheet's attack power (UpdateDamagePhysical SS l.60–90:
 *   damage index 0's range plus index 1's, the item's second damage unmodified, SS l.547–559);
 * - `ammoDps`: the ranged weapon's GetAmmoDPS (Player::_ApplyAmmoBonuses P l.7860–7882: the projectile's (min + max) / 2), 0 for a hand
 *   (S8a1 Task 2).
 */
export interface Weapon {
  entry: number; min: number; max: number; delay: number; school: number; second: [number, number]; inventoryType: number; subclass: number;
  totalValue: number; totalPct: number; speedPct: number; baseAttackTime: number; attackTime: number; swing: number; minDamage: number; maxDamage: number;
  ammoDps: number;
  /**
   * In a form with an attack speed of its own (IsAttackSpeedOverridenShapeShift, U l.15171–15178: cat, bear): the level the form's weapon
   * damage reads, at most 60 (SS l.590–595: lvl × 0.85 … lvl × 1.25 × the attack speed multiplier, for the weapon's range); unset otherwise.
   */
  formLevel?: number;
}

/** Unit::GetTotalAttackPowerValue (U l.11969–11994), melee: (UNIT_FIELD_ATTACK_POWER + _MODS) × (1 + the multiplier), a float; 0 below 0. */
export function totalAttackPower(sheet: Pick<Sheet, "attackPowerFields">): number {
  const f = Math.fround;
  const ap = sheet.attackPowerFields.base + sheet.attackPowerFields.mods;
  return ap < 0 ? 0 : f(ap * f(1 + f(sheet.attackPowerFields.multiplier)));
}

/**
 * Player::CalculateMinMaxDamage (SS l.544–618) for damage index 0, in float: AP / 14 × `attackSpeedMod` (GetAPMultiplier,
 * U l.13305–13328) on the weapon's range, the ammunition's DPS × `attackSpeedMod` on each end (the ranged weapon's, l.605–611; 0 for a
 * hand), × BASE_PCT 1, + TOTAL_VALUE, × TOTAL_PCT when `addTotalPct`; out of 0 … 1e9 is 0, and min at most max (l.617–622). A form's
 * weapon (Weapon.formLevel, l.590–595) reads the level; disarms (l.596–604) are not built. The ranged weapon's caller passes the ranged attack power fields.
 */
export function weaponDamageRange(sheet: Pick<Sheet, "attackPowerFields">, w: Weapon, attackSpeedMod: number, addTotalPct: boolean): [number, number] {
  const f = Math.fround;
  const baseValue = f(f(totalAttackPower(sheet) / 14) * attackSpeedMod);
  const ammo = f(w.ammoDps * attackSpeedMod);
  const pct = addTotalPct ? w.totalPct : 1;
  // f(weapon + 0) is the hands' integer damage itself: their numbers do not move.
  const of = (weapon: number): number => { const v = f(f(f(f(f(weapon + ammo) + baseValue) * 1) + w.totalValue) * pct); return v < 0 || v > 1e9 ? 0 : v; };
  // A form's weapon damage (SS l.590–595): weaponMinDamage = lvl × 0.85f × attackSpeedMod, the max × 1.25f.
  const formRange = (k: number): number => f(f(w.formLevel! * f(k)) * attackSpeedMod);
  let min = of(w.formLevel !== undefined ? formRange(0.85) : w.min);
  const max = of(w.formLevel !== undefined ? formRange(1.25) : w.max);
  if (min > max) min = max;
  return [min, max];
}

export interface Sheet {
  cls: string; race: number; spec: string; level: number;
  /**
   * What it was made of, its buffs resolved (RAID_BUFFS when the input gave none): spells/avoidance.ts makes the sheet with a
   * rating aura held in the fight from it (the same sheetOf, the aura as one more buff).
   */
  input: CharacterInput;
  /** Shapeshift form or stance (SPELL_AURA_MOD_SHAPESHIFT's misc value), 0 for none. */
  form: number;
  stats: number[];
  maxHealth: number;
  /**
   * Stamina's UnitMods parts, as maxHealth used them (Unit::GetTotalStatValue: ((create + base) × basePct + total) × totalPct):
   * create (the class's and race's), base (the items' BASE_VALUE), basePct, total (TOTAL_VALUE: enchants, MOD_STAT), totalPct.
   * spells/stamina.ts maxHealthWith adds a stamina aura held in the fight to `total` (S2c1 Task 8).
   */
  staminaParts: { create: number; base: number; basePct: number; total: number; totalPct: number };
  /** UNIT_MOD_HEALTH's parts (Player::UpdateMaxHealth SS l.313–324): base (BASE_VALUE), classHp (GetCreateHealth), basePct, total, totalPct. */
  healthParts: { base: number; classHp: number; basePct: number; total: number; totalPct: number };
  maxMana: number;
  armor: number;
  /**
   * UNIT_FIELD_RESISTANCES by school (Player::UpdateResistances ST l.242–262; charmed runners Task 7): index 0 the armour (`armor`), 1–6
   * holy … arcane. Read by a player's spell at a player only (rolls.ts victimResistance).
   */
  resistances: number[];
  /** The server's attack power, GetTotalAttackPowerValue: (base + mods) × (1 + multiplier). */
  attackPower: number;
  rangedAttackPower: number;
  /** The update fields the server sends for them, which the client's character pane shows (shownAttackPower). */
  attackPowerFields: AttackPowerFields;
  rangedAttackPowerFields: AttackPowerFields;
  spellPower: number;
  healingPower: number;
  meleeCrit: number;
  rangedCrit: number;
  spellCrit: number;
  /** PLAYER_SPELL_CRIT_PERCENTAGE1 + school by SpellSchools (0 physical … 6 arcane); [2] is spellCrit. */
  spellCritBySchool: number[];
  /** Hit chance bonuses in percent (from rating and auras). */
  meleeHit: number;
  /** m_modRangedHitChance (Player::UpdateRangedHitChances SS l.877–881): MOD_HIT_CHANCE + the CR_HIT_RANGED bonus (S6a Task 4: the judgements' roll). */
  rangedHit: number;
  spellHit: number;
  /** Haste in percent (rating and auras). */
  meleeHaste: number;
  /** The ranged haste in percent (m_modAttackSpeedPct[RANGED_ATTACK] as a percent: 100 / pct − 100; 0 without a ranged weapon), for the views. */
  rangedHaste: number;
  spellHaste: number;
  expertise: number;
  defense: number;
  /** In percent, as the character sheet shows them, and the real values the attack table uses (after diminishing returns). */
  dodge: number;
  parry: number;
  block: number;
  realDodge: number;
  realParry: number;
  /** The chance a same-level attack misses it (defence, P l. GetMissPercentageFromDefence). */
  missFromDefense: number;
  blockValue: number;
  /** Resilience against melee crits, in percent (GetRatingBonusValue(CR_CRIT_TAKEN_MELEE)). */
  resilience: number;
  /** Attackers' melee hit chance against it, in percent (SPELL_AURA_MOD_ATTACKER_MELEE_HIT_CHANCE: Quickness −2). */
  attackerMeleeHit: number;
  /** Mana per 5 s while casting and while not (UNIT_FIELD_POWER_REGEN(_INTERRUPTED)_FLAT_MODIFIER × 5). */
  mp5Casting: number;
  mp5Resting: number;
  /**
   * UpdateManaRegen's parts (SS l.939–971) per second, for a held MOD_MANA_REGEN_INTERRUPT (runner.ts regenerate; Spirit Tap 15271, the
   * Shadow Priest, 11 Dec 2026): the flat part (power_regen_mp5 with the stat part), the spirit part (power_regen) and the sheet's interrupt
   * percent. Absent for a class without mana.
   */
  manaRegenParts?: { flat: number; spirit: number; interrupt: number };
  ratings: number[];
  /** Damage taken, as a factor, from its auras (SPELL_AURA_MOD_DAMAGE_PERCENT_TAKEN): physical and magic. */
  physicalTaken: number;
  magicTaken: number;
  /** The spells whose auras made it (for the editor and the checks). */
  auras: number[];
  /** The active passive auras' effects with their amounts after spell modifiers (the runner's talent and buff source). */
  auraEffects: { spell: number; i: number; aura: number; amount: number; misc: number; miscB: number }[];
  /** The ADD_FLAT/PCT_MODIFIER views its active auras give (castAmounts reads a caster's). */
  spellMods: readonly SpellModView[];
  /** The class's base mana at its level (GetCreateMana): a percentage power cost's base (SI l.2852–2861). */
  baseMana: number;
  /** GetCreateHealth: player_class_stats' basehealth (P l.2530); POWER_HEALTH costs read it (SI l.2853–2856). */
  baseHealth: number;
  /** The main hand's weapon; the off hand's when it holds a weapon (HasOffhandWeaponForAttack: item class 2), else null. */
  mainHand: Weapon | null;
  offHand: Weapon | null;
  /**
   * The ranged weapon (slot 18: INVTYPE_RANGED 15, THROWN 25, RANGEDRIGHT 26, item class 2), with the ammunition's DPS (P l.7860–7882),
   * its TOTAL_PCT and TOTAL_VALUE from the auras that fit it (UNIT_MOD_DAMAGE_RANGED, U l.11772–11844), its attack time
   * (UNIT_FIELD_RANGEDATTACKTIME with ApplyAttackTimePercentMod(RANGED_ATTACK), U l.13136–13152) and the unnormalized range with the
   * ranged attack power (UNIT_FIELD_MINRANGEDDAMAGE/MAXRANGEDDAMAGE); null without one (S8a1 Task 2).
   */
  ranged: Weapon | null;
  /** m_Expertise and m_OffhandExpertise (Player::UpdateExpertise SS l.895–925), floats; `expertise` is PLAYER_EXPERTISE, the int32. */
  meleeExpertise: [number, number];
  /**
   * GetWeaponSkillValue (U l.3707–3745) per attack type (main, off, ranged): the weapon's skill at its level-80 maximum (.maxskill) plus
   * CR_WEAPON_SKILL and the type's rating (CR_WEAPON_SKILL_MAINHAND 20, _OFFHAND 21, _RANGED 22), uint32 each; an empty off hand or
   * ranged slot is 0 (l.3714–3716).
   */
  weaponSkill: [number, number, number];
  /** GetRatingBonusValue(CR_ARMOR_PENETRATION) (P l.5387–5390), a float percent (CalcArmorReducedDamage U l.2282). */
  armorPenetration: number;
  /**
   * A Death Knight's maximum runic power × 10 (Player::UpdateMaxPower SS l.326–339; GetCreatePowers 1000, U l.12202–12203);
   * 0 for other classes. The server sets the field for every player (GetCreatePowers has no class check), but only a
   * Death Knight gains runic power.
   */
  maxRunicPower: number;
  /**
   * The weapons' ITEM_ENCHANTMENT_TYPE_COMBAT_SPELL 1 spells per hand (Player::CastItemCombatSpell, P l.7430–7604, reads them: the main
   * hand's on BASE_ATTACK, the off hand's on OFF_ATTACK; procs.ts castItemCombatSpell, S12a2 Task 5). Empty without the enhancements.
   * Models ignore it.
   */
  weaponEnchantProcs: readonly WeaponEnchantProc[];
  /** The held imbue auras' cast item, by aura spell: its equipment slot (16 main hand, 17 off hand; specs.ts SPECS imbues). */
  imbueSlots?: Readonly<Record<number, number>>;
  /**
   * The equipped items' own chance-on-hit spells (ITEM_SPELLTRIGGER_CHANCE_ON_HIT; Player::CastItemCombatSpell P l.7476–7519): not built,
   * a runner wearing one is refused (runner.ts checkKit); models ignore them (S12a2 Task 5).
   */
  itemOnHitSpells: readonly { slot: number; spell: number }[];
}

/**
 * One type-1 enchant spell of a weapon (ITEM_ENCHANTMENT_TYPE_COMBAT_SPELL): its hand (0 main, 1 off), the enchant, the spell and its amount
 * (the chance; 0: spell_enchant_proc_data's PPM); `temporary`: the weapon's TEMP_ENCHANTMENT_SLOT (an imbue: a rogue's poison).
 */
export interface WeaponEnchantProc { hand: 0 | 1; enchant: number; spell: number; amount: number; temporary?: true }

/**
 * The type-1 enchant spells (ITEM_ENCHANTMENT_TYPE_COMBAT_SPELL) of the weapons' permanent enchants, in the hands' and the enchants'
 * effect order (P l.7522–7531): the sheet's weaponEnchantProcs with enhancements, and S12b's view of the reference capture's runeforges.
 */
export function enchantProcsOf(enchants: readonly { hand: 0 | 1; enchant: number }[]): WeaponEnchantProc[] {
  return enchants.flatMap(({ hand, enchant }) => (D.enchantments[enchant]?.effects ?? []).filter((x) => x.type === 1).map((x) => ({ hand, enchant, spell: x.arg, amount: x.amount })));
}

/**
 * The enchant types the sheet reads (Player::ApplyEnchantment, PlayerStorage.cpp l.4414–4784, its switch from l.4460): 0 none, 2 damage on a weapon slot (enchantOfSlot), 3 an
 * equip spell, 4 resistance of armour (arg 0), 5 a stat; 1 (COMBAT_SPELL) on a weapon is carried per hand for Player::CastItemCombatSpell
 * (P l.7430–7604; S12a2). Any other type, or one of these elsewhere, is an error naming the premade, the enchant and the type
 * (correction 2 of the S12 design: every premade was checked on 6 Dec 2026; none holds one).
 */
function checkEnchantType(key: string, slot: number | "gem" | "socket", enchant: number, x: { type: number; arg: number }): void {
  const weapon = slot === 16 || slot === 17, ranged = slot === 18;
  const ok = x.type === 0 || x.type === 5 || x.type === 3 || (x.type === 4 && x.arg === 0) || (x.type === 2 && (weapon || ranged)) || (x.type === 1 && weapon);
  if (!ok) throw new Error(`${key}: enchant ${enchant} on ${slot} has type ${x.type} (arg ${x.arg}), which the sheet does not read`);
}

const SPELL_ATTR0_PASSIVE = 0x40;
/** SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED (SharedDefines.h; AttributesEx2, the record's attributesEx[1]). */
const SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED = 0x80000;
// CombatRating (SharedDefines.h).
const CR = { DEFENSE: 1, DODGE: 2, PARRY: 3, BLOCK: 4, HIT_MELEE: 5, HIT_RANGED: 6, HIT_SPELL: 7, CRIT_MELEE: 8, CRIT_RANGED: 9, CRIT_SPELL: 10, HASTE_MELEE: 17, HASTE_RANGED: 18, HASTE_SPELL: 19, EXPERTISE: 23, ARMOR_PEN: 24 } as const;
/** ItemModType → combat ratings (Player::_ApplyItemBonuses, P l.6804). */
const ITEM_RATINGS: Readonly<Record<number, readonly number[]>> = {
  12: [CR.DEFENSE], 13: [CR.DODGE], 14: [CR.PARRY], 15: [CR.BLOCK], 16: [CR.HIT_MELEE], 17: [CR.HIT_RANGED], 18: [CR.HIT_SPELL],
  19: [CR.CRIT_MELEE], 20: [CR.CRIT_RANGED], 21: [CR.CRIT_SPELL], 28: [CR.HASTE_MELEE], 29: [CR.HASTE_RANGED], 30: [CR.HASTE_SPELL],
  31: [CR.HIT_MELEE, CR.HIT_RANGED, CR.HIT_SPELL], 32: [CR.CRIT_MELEE, CR.CRIT_RANGED, CR.CRIT_SPELL],
  36: [CR.HASTE_MELEE, CR.HASTE_RANGED, CR.HASTE_SPELL], 37: [CR.EXPERTISE], 44: [CR.ARMOR_PEN],
  35: [14, 15, 16], // ITEM_MOD_RESILIENCE_RATING: CR_CRIT_TAKEN_MELEE, _RANGED, _SPELL
};
const ITEM_STAT: Readonly<Record<number, number>> = { 4: 0, 3: 1, 7: 2, 5: 3, 6: 4 }; // STR, AGI, STA, INT, SPI

/** UnitMods' four parts: ((base + BASE_VALUE) × BASE_PCT + TOTAL_VALUE) × TOTAL_PCT (Unit::GetTotalStatValue). */
class Mod { base = 0; basePct = 1; total = 0; totalPct = 1; }

// Player.cpp tables (P l.5297–5338, SS l.711–825).
const DODGE_BASE = [0.036640, 0.034943, -0.040873, 0.020957, 0.034178, 0.036640, 0.021080, 0.036587, 0.024211, 0, 0.056097];
const CRIT_TO_DODGE = [0.85 / 1.15, 1 / 1.15, 1.11 / 1.15, 2 / 1.15, 1 / 1.15, 0.85 / 1.15, 1.6 / 1.15, 1 / 1.15, 0.97 / 1.15, 0, 2 / 1.15];
const DIMINISHING_K = [0.956, 0.956, 0.988, 0.988, 0.983, 0.956, 0.988, 0.983, 0.983, 0, 0.972];
const MISS_CAP = 16;
const PARRY_CAP = [47.003525, 47.003525, 145.560408, 145.560408, 0, 47.003525, 145.560408, 0, 0, 0, 0];
const DODGE_CAP = [88.129021, 88.129021, 145.560408, 145.560408, 150.37594, 88.129021, 145.560408, 150.37594, 150.37594, 0, 116.890707];
/** The maximum skill at level 80 (Unit::GetMaxSkillValueForLevel: level × 5). */
const MAX_SKILL = 400;
const pct = (value: number, percent: number) => (value * percent) / 100;

/** The equipped items of a spec (specs.ts specKey) by slot (Gear.ts: the visible ones and the jewellery). */
function itemsOf(key: string, tier: GearTier | undefined): [number, ItemData][] {
  return Object.entries(wornGear(key, tier)).map(([slot, entry]) => {
    const item = D.items[entry];
    if (!item) throw new Error(`no item ${entry} in characters.json (run node tools/character-data.ts)`);
    return [Number(slot), item];
  });
}

/**
 * The enchantments on the items: each slot's enchant, the gems in its sockets (the meta gem in a meta
 * socket, the spec's gem elsewhere), and the socket bonus when every socket holds a gem of its colour
 * (Gear.ts ENHANCEMENTS; Player::ApplyEnchantment, PlayerStorage.cpp l.4440).
 */
function enchantmentsOf(key: string, items: readonly [number, ItemData][]): number[] {
  const e = D.enhancements[key];
  if (!e) throw new Error(`no gems and enchants for ${key}`);
  const out: number[] = [];
  const push = (slot: number | "gem" | "socket", id: number) => {
    for (const x of D.enchantments[id]?.effects ?? []) checkEnchantType(key, slot, id, x);
    out.push(id);
  };
  for (const [slot, item] of items) {
    const enchant = e.enchants[slot];
    if (enchant) push(slot, enchant);
    if (!item.sockets.length) continue;
    let matched = true;
    for (const color of item.sockets) {
      const gem = color === 1 ? e.meta : e.gem;
      push("gem", gem.enchant);
      if (!(gem.color & color)) matched = false;
    }
    if (matched && item.socketBonus) push("socket", item.socketBonus);
  }
  return out;
}

/** Whether an equipped item fits a spell's item requirement (Item::IsFitToSpellRequirements). */
function itemFits(spell: SpellData, items: readonly ItemData[]): boolean {
  if (spell.itemClass < 0) return true;
  return items.some((item) => item.cls === spell.itemClass && (spell.itemSubclassMask === 0 || (spell.itemSubclassMask & (1 << item.subclass)) !== 0)
    && (spell.itemInventoryMask === 0 || (spell.itemInventoryMask & (1 << item.inventoryType)) !== 0));
}

const spellOf = (id: number): SpellData => {
  const spell = D.spells[id];
  if (!spell) throw new Error(`no spell ${id} in characters.json (run node tools/character-data.ts)`);
  return spell;
};

/**
 * The talent tree of a spec (its TalentTab.dbc order within the class: the start page's spec name and icon): the tree of mod-playerbots'
 * premade build (characters.json specs[key].link, PremadeSpecLink, one page of digits per tree in TalentTab order, tools/character-data.ts)
 * that holds the most points. A spec without a build, or a build with two trees of the most points, is an error.
 */
export function talentTabOf(key: string): number {
  const spec = D.specs[key];
  if (!spec) throw new Error(`no talents for ${key} (run node tools/character-data.ts)`);
  const points = spec.link.split("-").map((page) => [...page].reduce((sum, digit) => sum + Number(digit), 0));
  const most = Math.max(...points);
  if (points.filter((p) => p === most).length !== 1) throw new Error(`${key}: the premade build ${spec.link} has no single tree of the most points`);
  return points.indexOf(most);
}

export function sheetOf(input: CharacterInput): Sheet {
  const { cls, role, race } = input;
  const klass = D.classes[cls];
  if (!klass) throw new Error(`no class "${cls}"`);
  const classIndex = klass.id - 1;
  // The spec's key in every per-spec table (specs.ts specKey): `class:role` for the pair's default, `class:role:spec` for another.
  const key = specKey(cls, role, input.spec);
  const def = SPECS[key]!;
  const spec = D.specs[key];
  if (!spec) throw new Error(`no talents for ${key}`);
  const raceStats = D.races[race];
  if (!raceStats) throw new Error(`no race ${race}`);
  const bySlot = itemsOf(key, input.gear);
  const items = bySlot.map(([, item]) => item);
  // GetWeaponForAttack (P l.~3530): the main hand's weapon (item class 2) and the ranged slot's (INVTYPE_RANGED 15, _THROWN 25,
  // _RANGEDRIGHT 26), read from the visible gear and the jewellery alike (Gear.ts puts some ranged weapons in JEWELRY).
  const slotItem = (slot: number) => bySlot.find(([s]) => s === slot)?.[1];
  const RANGED_WEAPONS = new Set([15, 25, 26]);
  const rangedItem = slotItem(18) !== undefined && slotItem(18)!.cls === 2 && RANGED_WEAPONS.has(slotItem(18)!.inventoryType) ? slotItem(18) : undefined;
  // The enchantments' effects (SpellItemEnchantment): stats (type 5), armour (type 4), an equip spell (type 3).
  const enchantEffects = input.enhancements === false ? [] : enchantmentsOf(key, bySlot).flatMap((id) => D.enchantments[id]?.effects ?? []);
  /** Every stat bonus: the items' (BASE_VALUE for stats) and the enchantments' (TOTAL_VALUE for stats). */
  const statBonuses: { type: number; value: number; enchant: boolean }[] = [
    ...items.flatMap((item) => item.stats.map(([type, value]) => ({ type, value, enchant: false }))),
    ...enchantEffects.filter((x) => x.type === 5).map((x) => ({ type: x.arg, value: x.amount, enchant: true })),
  ];
  const bonusOf = (type: number) => statBonuses.filter((b) => b.type === type).reduce((a, b) => a + b.value, 0);

  // ---- the auras on it ----
  const auras: number[] = [];
  const without = new Set(input.without ?? []);
  const add = (id: number) => { if (!without.has(id) && !auras.includes(id)) auras.push(id); };
  for (const id of RACIALS[race] ?? []) add(id);
  // A stance changed in the fight (CharacterInput.stance) stands in for the spec's own stance self buffs (STANCE_SPELLS).
  const self = input.stance === undefined ? def.self : [...def.self.filter((id) => !STANCE_SPELLS.has(id)), ...(input.stance ? [input.stance] : [])];
  if (input.stance && !STANCE_SPELLS.has(input.stance)) throw new Error(`${key}: stance ${input.stance} is not one of specs.ts STANCE_SPELLS`);
  for (const id of self) {
    if (without.has(id) || (input.runner && def.held?.includes(id))) continue;
    add(id);
    for (const t of SCRIPT_TRIGGERS[id] ?? []) add(t);
  }
  const sheetForm = auras.flatMap((id) => spellOf(id).effects).find((e) => e.aura === AURA.MOD_SHAPESHIFT)?.misc ?? 0;
  // A held shapeshift (character/held.ts: Ghost Wolf 2645, FORM_GHOSTWOLF 16, 17 Dec 2026): HandleAuraModShapeshift's SetShapeshiftForm on
  // its holder (SAE l.2157). Its apply removes every other shapeshift aura first (RemoveAurasByType SAE l.2099–2102): a held form beside the
  // sheet's own, or two held forms, is that removal, which is not built (no runner can meet it: the held form is a shaman's).
  const heldForms = (input.held ?? []).flatMap((h) => spellOf(h.spell).effects
    .filter((e) => (h.mask & (1 << e.i)) !== 0 && AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_SHAPESHIFT).map((e) => e.misc));
  // Two held forms of a rogue (Stealth 30 and Shadow Dance 13, 19 Dec 2026): a SPELLFAMILY_ROGUE form removes no other (SAE l.2098–2101), and
  // the last applied one is the form (SetShapeshiftForm l.2155; `held` is in the order applied). Neither has passives (HandleShapeshiftBoosts).
  if ((heldForms.length > 1 && cls !== "rogue") || (heldForms.length && sheetForm))
    throw new Error(`${key}: a held shapeshift (form ${heldForms.join(", ")}) beside ${sheetForm ? `the sheet's form ${sheetForm}` : "another"}: RemoveAurasByType(SPELL_AURA_MOD_SHAPESHIFT) (SAE l.2099–2102) is not built`);
  const form = sheetForm || (heldForms.at(-1) ?? 0);
  // In a feral form (IsInFeralForm: cat, bear, dire bear) GetWeaponForAttack(attType, true) gives none (PS l.521): the auras fit to a
  // weapon and the weapon's crit and expertise read no item (P l.7249–7275, SS l.895–925).
  const formAttackSpeed = cls === "druid" ? D.formAttackSpeeds[form] ?? 0 : 0;
  const feral = cls === "druid" && (form === 1 || form === 5 || form === 8);
  const mainHandItem = slotItem(16)?.cls === 2 && !feral ? slotItem(16) : undefined;
  // A stance requirement holds in one of its forms, or in none when the spell has SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED
  // (Player::IsNeedCastPassiveSpellAtLearn P l.3418–3424; for a cast self buff Aura::IsRemovedOnShapeLost SA l.1158–1161 and
  // SpellInfo::CheckShapeshift SI l.1504–1508): Inner Fire 48168 lists Shadowform and carries the attribute (S7a1 Task 1).
  const fits = (s: SpellData) => (!s.stances || (form > 0 && (s.stances & (1 << (form - 1))) !== 0) || (form === 0 && (s.attributesEx[1]! & SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED) !== 0))
    && !(form > 0 && (s.stancesNot & (1 << (form - 1)))) && itemFits(s, items);
  // Talents and glyphs: the passive ones, those tied to a form only in it (HandleShapeshiftBoosts, SAE l.1460–1490).
  for (const id of [...spec.talents, ...spec.glyphs]) { const s = spellOf(id); if ((s.attributes & SPELL_ATTR0_PASSIVE) && fits(s)) add(id); }
  // A talent's LEARN_SPELL teaches a spell (Player::_addTalentAurasAndSpells P l.3126–3134), cast as a passive when it is one
  // (P l.3335–3339): Will of the Necropolis 50150 teaches its absorb 52286 (the talent itself is not passive).
  for (const id of spec.talents) for (const e of spellOf(id).effects)
    if (e.effect === 36 && e.trigger) { const s = spellOf(e.trigger); if ((s.attributes & SPELL_ATTR0_PASSIVE) && fits(s)) add(e.trigger); }
  // A talent's SPELL_EFFECT_TITAN_GRIP 155 (Titan's Grip 46917): EffectTitanGrip casts the effect's misc, 49152, at the caster when it is
  // learnt (SE l.6212–6229); its amount below.
  for (const id of spec.talents) for (const e of spellOf(id).effects) if (e.effect === 155 && e.misc) add(e.misc);
  // A talent's script casts (specs.ts SCRIPT_TRIGGERS: Feral Swiftness's dodge), when the cast spell fits the form.
  for (const id of spec.talents) if (auras.includes(id)) for (const t of SCRIPT_TRIGGERS[id] ?? []) if (fits(spellOf(t))) add(t);
  // The class's own passives (specs.ts CLASS_PASSIVES), a form's only in it (Savage Defense in the bear forms).
  for (const id of CLASS_PASSIVES[cls] ?? []) if (fits(spellOf(id))) add(id);
  if (form && FORM_PASSIVES[form]) for (const id of FORM_PASSIVES[form]!.spells) if (fits(spellOf(id))) add(id);
  if (form && spec.talents.includes(LEADER_OF_THE_PACK.talent) && fits(spellOf(LEADER_OF_THE_PACK.aura))) add(LEADER_OF_THE_PACK.aura);
  // Master Shapeshifter (HandleShapeshiftBoosts SAE l.1575–1608, specs.ts MASTER_SHAPESHIFTER): in a form, the talent's DUMMY (family 0,
  // icon 2851, effect 0) casts the form's boost with the talent's amount as base point 0 (its effect amount below).
  const shapeshifter = form ? auras.find((id) => { const s = spellOf(id); return s.family === MASTER_SHAPESHIFTER.family && s.icon === MASTER_SHAPESHIFTER.icon && s.effects.some((e) => e.i === 0 && e.aura === AURA.DUMMY); }) : undefined;
  const boost = shapeshifter ? MASTER_SHAPESHIFTER.forms[form] : undefined;
  if (shapeshifter && !boost) throw new Error(`Master Shapeshifter ${shapeshifter} in form ${form} (HandleShapeshiftBoosts SAE l.1520–1608) is not built`);
  if (boost) add(boost);
  const fittest = (SURVIVAL_OF_THE_FITTEST.forms as readonly number[]).includes(form) ? auras.map(spellOf).find((s) => s.family === SURVIVAL_OF_THE_FITTEST.family && s.icon === SURVIVAL_OF_THE_FITTEST.icon && s.effects.some((e) => e.i === 0 && e.aura === AURA.MOD_TOTAL_STAT_PERCENTAGE)) : undefined;
  if (fittest) add(SURVIVAL_OF_THE_FITTEST.spell);
  const buffs = input.buffs ?? RAID_BUFFS;
  for (const id of buffs) add(id);
  // Item sets: a bonus once enough of its items are worn (Item.cpp l.33).
  const worn = new Map<number, number>();
  for (const item of items) if (item.itemset) worn.set(item.itemset, (worn.get(item.itemset) ?? 0) + 1);
  for (const [set, count] of worn) for (const [threshold, spell] of D.itemSets[set]?.bonuses ?? []) if (count >= threshold) add(spell);
  for (const item of items) for (const id of item.equip) add(id);
  for (const x of enchantEffects) if (x.type === 3 && x.arg && D.spells[x.arg]) add(x.arg);
  // In a held form, Player::InitDataForForm's UpdateEquipSpellsAtFormChange (P l.10813–10814, PU l.1379–1415) removes the equip, enchant and set
  // spells CheckShapeshift refuses in the form (ApplyEquipSpell P l.7391–7428: SI l.1468–1520, which reads SPELL_ATTR0_NOT_SHAPESHIFTED for a
  // form without SHAPESHIFT_FLAG_STANCE); `fits` reads the Stances masks only. One it would refuse is not built (none of the shamans' gear).
  if (heldForms.length) {
    const flags = D.forms[form];
    if (flags === undefined) throw new Error(`form ${form}: its SpellShapeshiftForm flags are not exported (tools/character-data.ts forms)`);
    const itemSpells = [...items.flatMap((item) => item.equip), ...enchantEffects.filter((x) => x.type === 3 && x.arg && D.spells[x.arg]).map((x) => x.arg),
      ...[...worn].flatMap(([set, count]) => (D.itemSets[set]?.bonuses ?? []).filter(([threshold]) => count >= threshold).map(([, spell]) => spell))];
    for (const id of itemSpells) {
      const sp = spellOf(id);
      if (checkShapeshiftWith({ stances: sp.stances, stancesNot: sp.stancesNot, attributes: sp.attributes, attributesEx: sp.attributesEx }, form, flags))
        throw new Error(`${key}: item spell ${id} is refused in the held form ${form} (UpdateEquipSpellsAtFormChange PU l.1379–1415): not built`);
    }
  }
  // The temporary enchants before the pull (specs.ts SPECS imbues), on a weapon the slot holds: ITEM_ENCHANTMENT_TYPE_EQUIP_SPELL, its
  // aura held with the slot as its cast item (imbueSlots); ITEM_ENCHANTMENT_TYPE_COMBAT_SPELL (a rogue's poison, 17 Dec 2026), the hand's
  // combat spell for Player::CastItemCombatSpell (tempProcs, below). Any other type is not built.
  const imbueSlots: Record<number, number> = {};
  const tempProcs: WeaponEnchantProc[] = [];
  if (input.enhancements !== false) for (const [slot, id] of Object.entries(D.enhancements[key]?.imbues ?? {})) {
    const item = slotItem(Number(slot));
    if (!item || item.cls !== 2) throw new Error(`${key}: the imbue ${id} on slot ${slot} without a weapon there`);
    for (const x of D.enchantments[id]?.effects ?? []) {
      if (x.type === 1 && x.arg && D.spells[x.arg] && (slot === "16" || slot === "17")) {
        tempProcs.push({ hand: slot === "16" ? 0 : 1, enchant: id, spell: x.arg, amount: x.amount, temporary: true });
        continue;
      }
      if (x.type !== 3 || !x.arg || !D.spells[x.arg]) throw new Error(`${key}: the imbue ${id}'s enchant type ${x.type} (arg ${x.arg}) is not built`);
      if (imbueSlots[x.arg] !== undefined) throw new Error(`${key}: one imbue aura ${x.arg} on two weapons (two auras of one spell) is not built`);
      add(x.arg);
      imbueSlots[x.arg] = Number(slot);
    }
  }
  if (input.icc) add(CHILL_OF_THE_THRONE);

  // The spell modifiers among them (SPELL_AURA_ADD_FLAT_MODIFIER 107, _PCT_MODIFIER 108), which change
  // other auras' amounts (a glyph's: Glyph of Molten Armor +20 to Molten Armor's third effect).
  const active = auras.filter((id) => fits(spellOf(id)) || buffs.includes(id) || id === CHILL_OF_THE_THRONE);
  // spell_linked_spell's aura links (type 2, SPELL_LINK_AURA; SpellMgr::LoadSpellLinked SM l.2625–2669, data.ts auraLinksOf): an applied
  // aura's caster adds each linked aura (Aura::HandleAuraSpecificMods SA l.1364–1378: caster->AddAura, which asks for no shapeshift).
  // Unit::_ApplyAura calls it before it applies the aura's own effects (U l.4602, then l.4604–4609), so a linked aura's effects come
  // first (the order GetTotalAuraMultiplier multiplies in), and its own links before it. Frost Presence 48263 and Righteous Fury 25780
  // bring "Tank Class Passive Threat" 57340. An immunity link (a negative id: ApplySpellImmune IMMUNITY_ID, l.1374–1375) is not built.
  {
    const ordered: number[] = [], placed = new Set<number>();
    const place = (id: number) => {
      if (placed.has(id)) return;
      placed.add(id);
      for (const link of auraLinksOf(id)) {
        if (link < 0) throw new Error(`aura ${id}: its spell_linked_spell immunity to spell ${-link} (SA l.1374–1375) is not built`);
        if (without.has(link) || active.includes(link) || placed.has(link)) continue;
        // An area aura (APPLY_AREA_AURA_PARTY 35, _RAID 65) reaches its owner and the raid through the provider table instead (S5a1:
        // providers' source "linked", raidBuffs.ts: Improved Moonkin Form 48396's 50172, the owner's own `received` included).
        if (spellOf(link).effects.some((e) => e.effect === 35 || e.effect === 65)) continue;
        place(link);
        if (!auras.includes(link)) auras.splice(auras.indexOf(id), 0, link);
      }
      ordered.push(id);
    };
    for (const id of [...active]) place(id);
    active.splice(0, active.length, ...ordered);
  }
  // A received buff's effects out of range are not on the receiver (buffMasks); its caster's amounts replace the receiver's (buffAmounts).
  const inRange = (id: number, i: number) => { const mask = buffs.includes(id) ? input.buffMasks?.[id] : undefined; return mask === undefined || (mask & (1 << i)) !== 0; };
  const givenOf = (id: number, i: number) => (buffs.includes(id) ? input.buffAmounts?.[id]?.[i] : undefined);
  const mods: SpellModView[] = active.flatMap((id) => { const s = spellOf(id); return s.effects.filter((e) => AURA_EFFECTS.has(e.effect) && (e.aura === 107 || e.aura === 108) && inRange(id, e.i)).map((e) => ({ aura: e.aura, amount: givenOf(id, e.i) ?? e.points, misc: e.misc, family: s.family, classMask: e.classMask })); });
  /**
   * An effect's amount after the spell modifiers on it (Unit::ApplyEffectModifiers, Unit.cpp
   * l.11396–11414: SPELLMOD_ALL_EFFECTS, then the effect's own: EFFECT1 3, EFFECT2 12, EFFECT3 23; each
   * Player::ApplySpellMod, P l.10035–10115, the runner's spellMod: base × (1 + Σpct) + flat, percents
   * adding up as they do on every op but DAMAGE and DOT); a modifier affects a spell of its family whose
   * family flags meet its class mask, and one of family 0 every spell (SpellInfo::IsAffected, SpellInfo.cpp
   * l.1338–1350). In float32, as CalcValue keeps it: Demonic Aegis' 180 × 1.3f is 233.99998, 233 (the kit capture, 19 Dec 2026).
   */
  const modded = (s: SpellData, index: number, amount: number): number => {
    // IGNORE_CASTER_MODIFIERS (SI l.1356–1360) is not checked: passive records carry no attributesEx.
    const apply = (op: number, value: number) => spellMod(s, op, value, mods, Math.fround);
    // CalcValue keeps a float through both (SI l.450–461); the aura's amount is its int32 (SAE l.456).
    return Math.trunc(apply([3, 12, 23][index] ?? -1, apply(8, amount)));
  };
  // Effects that apply (aura effects of auras whose requirements hold), each with its amount.
  const effects: { aura: number; amount: number; misc: number; miscB: number; spell: number; i: number }[] = [];
  for (const id of active) {
    const s = spellOf(id);
    // The amount times the buff's stacks (SAE l.580: amount *= GetStackAmount()).
    const stacks = buffs.includes(id) ? input.stacks?.[id] ?? 1 : 1;
    // Master Shapeshifter's boost: CastCustomSpell's base point 0 is the talent's amount (AuraEffect::GetAmount, its own effect after the
    // spell mods), through the boost's CalcValue (SI l.409–470: ApplyEffectModifiers), not the DBC's.
    const points = (e: SpellData["effects"][number]) => (id === SURVIVAL_OF_THE_FITTEST.spell && e.i === 0 ? fittest!.effects.find((x) => x.i === 2)!.points : id === boost && e.i === 0 ? modded(spellOf(shapeshifter!), 0, spellOf(shapeshifter!).effects.find((x) => x.i === 0)!.points) : e.points + levelPart(id, e.i, D.level));
    for (const e of s.effects) {
      if (!AURA_EFFECTS.has(e.effect) || !e.aura || !inRange(id, e.i)) continue;
      effects.push({ aura: e.aura, amount: (givenOf(id, e.i) ?? modded(s, e.i, points(e))) * stacks, misc: e.misc, miscB: e.miscB, spell: id, i: e.i });
    }
  }
  // Titan's Grip's 49152 (AuraEffect::CalculateAmount SAE l.528–547): its MOD_DAMAGE_PERCENT_DONE is −10 with a weapon in the main hand
  // and one in the off hand (or else a shield) when either is a two-hander (INVTYPE_2HWEAPON 17), else 0.
  for (const e of effects) if (e.spell === TITANS_GRIP_PENALTY && e.aura === AURA.MOD_DAMAGE_PERCENT_DONE) {
    const main = slotItem(16), off = slotItem(17);
    const weaponOrShield = (item: ItemData | undefined) => item !== undefined && (item.cls === 2 || (item.cls === 4 && item.subclass === 6));
    e.amount = main?.cls === 2 && weaponOrShield(off) && (main.inventoryType === 17 || off!.inventoryType === 17) ? -10 : 0;
  }
  // Heart of the Wild in cat or bear: half its intellect percentage as the form's stamina or attack power (SAE l.1504–1517).
  const hotw = form ? FORM_PASSIVES[form]?.heartOfTheWild : undefined;
  if (hotw) {
    const talent = effects.find((e) => e.aura === AURA.MOD_TOTAL_STAT_PERCENTAGE && e.misc === 3 && spellOf(e.spell).icon === 240);
    if (talent) for (const e of spellOf(hotw).effects) if (AURA_EFFECTS.has(e.effect) && e.aura) effects.push({ aura: e.aura, amount: Math.trunc(talent.amount / 2), misc: e.misc, miscB: e.miscB, spell: hotw, i: e.i });
  }
  // The held auras' effects (CharacterInput.held): the handlers recompute these very numbers (HandleAuraModStat SAE l.4225–4255 →
  // UpdateStats SS l.97–119; UpdateBlockPercentage SS l.633–656; UpdateDodgePercentage SS l.799–837; UpdateShieldBlockValue
  // SS l.539–542), so they join the formulas' list; the sheet's own `auraEffects` stays without them (see the field).
  const ownEffects = effects.length;
  for (const h of input.held ?? []) {
    // A held aura of another aura's script (held.ts SCRIPT_HELD): Enrage. spell_dru_bear_form_passive's CalculateAmount (DRU l.124–147):
    // without the T10 Feral 4P bonus 70726, Bear Form (Passive) 1178's armour effect 0 gets −48, Dire Bear Form (Passive) 9635's −59.
    if (h.spell === 5229) {
      if (!auras.includes(70726)) for (const e of effects) if (e.i === 0 && e.aura === AURA.MOD_BASE_RESISTANCE_PCT && (e.spell === 1178 || e.spell === 9635)) e.amount += e.spell === 1178 ? -48 : -59;
      continue;
    }
    const record = recordOf(h.spell);
    if (!record) throw new Error(`held aura ${h.spell} has no record (tools/character-data.ts)`);
    for (const e of record.effects) {
      if (!(h.mask & (1 << e.i)) || !AURA_EFFECTS.has(e.effect)) continue;
      // A held MOD_SHAPESHIFT is the sheet's form (above), no formula's input.
      if (e.aura === AURA.MOD_SHAPESHIFT) continue;
      const amount = h.amounts[e.i];
      if (amount === undefined) throw new Error(`held aura ${h.spell} effect ${e.i}: no held amount`);
      effects.push({ aura: e.aura, amount, misc: e.misc, miscB: e.miscB, spell: h.spell, i: e.i });
    }
  }
  const of = (aura: number) => effects.filter((e) => e.aura === aura);
  // Unit::GetTotalAuraModifier and GetTotalAuraMultiplier (U l.5998–6051): rule 3's groups count their largest amount once (stacking.ts).
  const sum = (aura: number, when: (e: { misc: number; miscB: number }) => boolean = () => true) => totalModifier(of(aura).filter(when));
  const product = (aura: number, when: (e: { misc: number }) => boolean = () => true) => totalMultiplier(of(aura).filter(when), (m, a) => m * (1 + a / 100));

  // ---- stats (Unit::GetTotalStatValue; items to BASE_VALUE, P l.6868–6892) ----
  const statMods = STAT_NAMES.map(() => new Mod());
  for (const b of statBonuses) { const i = ITEM_STAT[b.type]; if (i !== undefined) { if (b.enchant) statMods[i]!.total += b.value; else statMods[i]!.base += b.value; } }
  for (let i = 0; i < 5; i++) {
    const m = statMods[i]!;
    // MOD_STAT: TOTAL_VALUE, misc −1 all (SAE l.4225); MOD_PERCENT_STAT: BASE_PCT (l.4257); MOD_TOTAL_STAT_PERCENTAGE: TOTAL_PCT (l.4366).
    m.total += sum(AURA.MOD_STAT, (e) => e.misc < 0 || e.misc === i);
    m.basePct *= product(AURA.MOD_PERCENT_STAT, (e) => e.misc === -1 || e.misc === i);
    m.totalPct *= product(AURA.MOD_TOTAL_STAT_PERCENTAGE, (e) => e.misc === -1 || e.misc === i);
  }
  const create = klass.stats.map((v, i) => v + raceStats[i]!);
  const stats = statMods.map((m, i) => Math.trunc(((create[i]! + m.base) * m.basePct + m.total) * m.totalPct));
  const baseStat = (i: number) => create[i]! * statMods[i]!.basePct;

  // ---- ratings ----
  const ratings = new Array<number>(32).fill(0);
  for (const b of statBonuses) for (const cr of ITEM_RATINGS[b.type] ?? []) ratings[cr]! += b.value;
  for (const e of of(AURA.MOD_RATING)) for (let cr = 0; cr < 32; cr++) if (e.misc & (1 << cr)) ratings[cr]! += e.amount;
  for (const e of of(AURA.MOD_RATING_FROM_STAT)) for (let cr = 0; cr < 32; cr++) if (e.misc & (1 << cr)) ratings[cr]! += Math.trunc(pct(stats[e.miscB]!, e.amount));
  /** Player::GetRatingBonusValue (P l.5387): rating × the class scalar / gtCombatRatings at level 80. */
  const bonus = (cr: number) => ratings[cr]! * (D.gt.ratingScalar[klass.id]![cr]! / D.gt.combatRatings[cr]!);

  // ---- health and mana (SS l.293–339) ----
  const health = new Mod();
  health.base += bonusOf(1);
  health.total += sum(AURA.MOD_INCREASE_HEALTH);
  health.totalPct *= product(AURA.MOD_INCREASE_HEALTH_PERCENT);
  const stamina = stats[2]!, intellect = stats[3]!;
  const healthFromStamina = Math.min(stamina, 20) + Math.max(0, stamina - 20) * 10;
  const maxHealth = Math.trunc(((health.base + klass.hp) * health.basePct + health.total + healthFromStamina) * health.totalPct);
  const mana = new Mod();
  mana.base += bonusOf(2);
  mana.total += sum(AURA.MOD_INCREASE_ENERGY, (e) => e.misc === 0);
  mana.totalPct *= product(AURA.MOD_INCREASE_ENERGY_PERCENT, (e) => e.misc === 0);
  const manaFromIntellect = klass.mana > 0 ? Math.min(intellect, 20) + Math.max(0, intellect - 20) * 15 : 0;
  const maxMana = klass.mana > 0 ? Math.trunc(((mana.base + klass.mana) * mana.basePct + mana.total + manaFromIntellect) * mana.totalPct) : 0;

  // ---- armour (SS l.269–291) ----
  const armorMod = new Mod();
  // An item's armour without its bonus armour is BASE_VALUE; the bonus armour (ArmorDamageModifier) is
  // TOTAL_VALUE, untouched by base-armour percentages (Player::_ApplyItemBonuses, P l.7031–7055).
  // Only cloth, leather, mail, plate and shields give BASE_VALUE armour; any other item's (a neck, a
  // ring, a trinket) is TOTAL_VALUE (P l.7033–7050).
  const BASE_ARMOUR = new Set([1, 2, 3, 4, 6]);
  for (const item of items) {
    // The bonus is taken off only an armour that is there (P l.7031–7032): a ranged weapon's ArmorDamageModifier (its extra damage in the
    // client's data) is armour on the server, TOTAL_VALUE (P l.7053–7055; found by the kit capture, 19 Dec 2026).
    const own = item.armor ? item.armor - Math.trunc(item.bonusArmor) : 0;
    if (item.cls === 4 && BASE_ARMOUR.has(item.subclass)) armorMod.base += own; else armorMod.total += own;
    // Only above 0 (P l.7054): a caster weapon's is negative.
    if (item.bonusArmor > 0) armorMod.total += item.bonusArmor;
  }
  // An enchant's armour (type 4, school 0) is TOTAL_VALUE.
  armorMod.total += enchantEffects.filter((x) => x.type === 4 && x.arg === 0).reduce((a, x) => a + x.amount, 0);
  armorMod.basePct *= product(AURA.MOD_BASE_RESISTANCE_PCT, (e) => (e.misc & 1) !== 0);
  armorMod.total += sum(AURA.MOD_RESISTANCE, (e) => (e.misc & 1) !== 0);
  armorMod.totalPct *= product(AURA.MOD_RESISTANCE_PCT, (e) => (e.misc & 1) !== 0);
  const armor = Math.trunc((armorMod.base * armorMod.basePct + stats[1]! * 2 + armorMod.total) * armorMod.totalPct);

  // ---- resistances (Player::UpdateResistances ST l.242–262; charmed runners Task 7) ----
  // Per magic school: BASE_VALUE (the items' resistances, P l.7060–7076, and HandleAuraModResistanceExclusive's largest positive amount,
  // SAE l.4104–4125: GetMaxPositiveAuraModifierByMiscMask) × BASE_PCT (MOD_BASE_RESISTANCE_PCT, SAE l.4145–4164) + TOTAL_VALUE
  // (MOD_RESISTANCE, SAE l.4127–4143), × TOTAL_PCT, int32. MOD_RESISTANCE_PCT of a magic school (HandleModResistancePercent SAE
  // l.4166–4186) and MOD_RESISTANCE_OF_STAT_PERCENT 182 (ST l.253–257) are not built (an error).
  for (const e of [...of(AURA.MOD_RESISTANCE_PCT), ...of(182)]) if (e.misc & 126) throw new Error(`spell ${e.spell} effect ${e.i}: aura ${e.aura} of the magic schools ${e.misc} (Player::UpdateResistances ST l.242–262) is not built`);
  const resistances = [armor, ...[1, 2, 3, 4, 5, 6].map((school) => {
    const bit = (e: { misc: number }) => (e.misc & (1 << school)) !== 0;
    const exclusive = Math.max(0, ...of(AURA.MOD_RESISTANCE_EXCLUSIVE).filter(bit).map((e) => e.amount));
    const base = items.reduce((a, item) => a + item.resist[school - 1]!, 0) + exclusive;
    const fr = Math.fround;
    return Math.trunc(fr(fr(fr(base) * fr(product(AURA.MOD_BASE_RESISTANCE_PCT, bit))) + fr(sum(AURA.MOD_RESISTANCE, bit))));
  })];

  // ---- attack power (SS l.347–538) ----
  const level = D.level, [str, agi] = [stats[0]!, stats[1]!];
  const fr = Math.fround;
  // A druid's feral attack power (UpdateAttackPowerAndDamage SS l.403–480; the Feral Druid, 11 Dec 2026): m_baseFeralAP, every equipped
  // weapon's feral bonus (Player::_ApplyItemBonuses P l.7086–7098: ItemTemplate::getFeralBonus IT l.742–755, int32(getDPS() × 14.0f) − 767,
  // at least 0, for INVTYPE_WEAPON 13, _2HWEAPON 17, _WEAPONMAINHAND 21, _WEAPONOFFHAND 22; getDPS l.733–739: the damages' sum × 500 /
  // Delay, a float), in cat, bear, dire bear and moonkin; in a feral form Predatory Strikes' DUMMY of SpellIconID 1563: effect 0 the level ×
  // CalculatePct(1.0f, amount), effect 1 CalculatePct of the main hand's feral bonus + its ITEM_MOD_ATTACK_POWER stats + its equip spells'
  // MOD_ATTACK_POWER (CalcValue: the base points).
  const feralBonusOf = (item: ItemData): number => {
    if (item.cls !== 2 || ![13, 17, 21, 22].includes(item.inventoryType) || !item.delay) return 0;
    const dps = fr(fr((item.damage[0] + item.damage[1] + item.damage2[0] + item.damage2[1]) * 500) / item.delay);
    return Math.max(0, Math.trunc(fr(dps * 14)) - 767);
  };
  const feralAp = cls === "druid" ? items.reduce((a, item) => a + feralBonusOf(item), 0) : 0;
  let levelMult = 0, weaponShare = 0;
  if (feral) for (const e of of(AURA.DUMMY)) {
    if (spellOf(e.spell).icon !== 1563) continue;
    if (e.i === 0) levelMult = fr(e.amount / 100);
    const weapon = slotItem(16);
    if (e.i === 1 && weapon) {
      const ap = feralBonusOf(weapon) + weapon.stats.filter(([type]) => type === 38).reduce((a, [, v]) => a + v, 0)
        + weapon.equip.flatMap((id) => spellOf(id).effects).filter((x) => x.aura === AURA.MOD_ATTACK_POWER).reduce((a, x) => a + x.points, 0);
      weaponShare = fr(fr(ap * e.amount) / 100);
    }
  }
  const feralPart = form === 1 || form === 5 || form === 8 ? fr(fr(fr(level * levelMult) + weaponShare) + feralAp) : form === 31 ? fr(fr(level * levelMult) + feralAp) : 0;
  const meleeBase = cls === "paladin" || cls === "deathknight" || cls === "warrior" ? level * 3 + str * 2 - 20
    : cls === "hunter" || cls === "shaman" || cls === "rogue" ? level * 2 + str + agi - 20
    : cls === "druid" ? (form === 1 ? str * 2 + agi - 20 + feralPart : form === 5 || form === 8 || form === 31 ? str * 2 - 20 + feralPart : str * 2 - 20)
    : str - 10;
  const rangedBase = cls === "hunter" ? level * 2 + agi - 10 : cls === "rogue" || cls === "warrior" ? level + agi - 10
    : cls === "druid" && (form === 1 || form === 5 || form === 8) ? 0 : agi - 10;
  const itemAp = bonusOf(38);
  // UNIT_FIELD_ATTACK_POWER (BASE_VALUE × BASE_PCT) and _MODS (TOTAL_VALUE: auras and items, plus AP of a
  // stat or of armour), as whole numbers; the total is their sum × TOTAL_PCT (GetTotalAttackPowerValue).
  const apMod = sum(AURA.MOD_ATTACK_POWER) + itemAp
    + of(AURA.MOD_ATTACK_POWER_OF_STAT_PERCENT).reduce((a, e) => a + pct(stats[e.misc]!, e.amount), 0)
    + of(AURA.MOD_ATTACK_POWER_OF_ARMOR).reduce((a, e) => a + Math.trunc(armor / e.amount), 0);
  const meleePct = product(AURA.MOD_ATTACK_POWER_PCT);
  const attackPowerFields = { base: Math.trunc(meleeBase), mods: Math.trunc(apMod), multiplier: meleePct - 1 };
  const attackPower = Math.trunc((attackPowerFields.base + attackPowerFields.mods) * meleePct);
  const rapMod = sum(AURA.MOD_RANGED_ATTACK_POWER) + itemAp + of(AURA.MOD_RANGED_ATTACK_POWER_OF_STAT_PERCENT).reduce((a, e) => a + pct(stats[e.misc]!, e.amount), 0);
  const rangedPct = product(AURA.MOD_RANGED_ATTACK_POWER_PCT);
  const rangedAttackPowerFields = { base: Math.trunc(rangedBase), mods: Math.trunc(rapMod), multiplier: rangedPct - 1 };
  const rangedAttackPower = Math.trunc((rangedAttackPowerFields.base + rangedAttackPowerFields.mods) * rangedPct);

  // ---- spell power (Unit::SpellBaseDamageBonusDone, Unit.cpp l.8847; healing l.9614) ----
  const itemSpellPower = bonusOf(45);
  const ALL_MAGIC = 126;
  const spellPower = Math.trunc(itemSpellPower + sum(AURA.MOD_DAMAGE_DONE, (e) => (e.misc & ALL_MAGIC) !== 0)
    + of(AURA.MOD_SPELL_DAMAGE_OF_STAT_PERCENT).filter((e) => e.misc & ALL_MAGIC).reduce((a, e) => a + Math.trunc(pct(stats[e.miscB]!, e.amount)), 0)
    + Math.trunc(pct(attackPower, sum(AURA.MOD_SPELL_DAMAGE_OF_ATTACK_POWER, (e) => (e.misc & ALL_MAGIC) !== 0))));
  const healingPower = Math.trunc(itemSpellPower + sum(AURA.MOD_HEALING_DONE)
    + of(AURA.MOD_SPELL_HEALING_OF_STAT_PERCENT).reduce((a, e) => a + Math.trunc(pct(stats[e.misc]!, e.amount)), 0)
    + Math.trunc(pct(attackPower, sum(AURA.MOD_SPELL_HEALING_OF_ATTACK_POWER))));

  // ---- crit (P l.5284, l.5354; SS l.658–725, l.840–863) ----
  const meleeCritFromAgi = (D.gt.meleeCritBase[klass.id]! + agi * D.gt.meleeCrit[klass.id]!) * 100;
  // UpdateWeaponDependentCritAuras (P l.7249–7275): each attack type takes the MOD_WEAPON_CRIT_PERCENT auras of no item class or fit to
  // its weapon (CheckAttackFitToAuraRequirement P l.7328–7339: GetWeaponForAttack, none fits nothing), plus MOD_CRIT_PCT (S8a1 Task 2
  // [Q 3]). Lethal Shots 19431 (ranged weapons only) is the ranged crit's alone.
  const critFit = (item: ItemData | undefined) => of(AURA.MOD_WEAPON_CRIT_PERCENT).filter((e) => spellOf(e.spell).itemClass < 0 || (item !== undefined && itemFits(spellOf(e.spell), [item])))
    .reduce((a, e) => a + e.amount, 0) + sum(AURA.MOD_CRIT_PCT);
  const meleeCrit = Math.max(0, meleeCritFromAgi + critFit(mainHandItem) + bonus(CR.CRIT_MELEE));
  // Without a ranged weapon the ranged weapon skill is 0 (Unit::GetWeaponSkillValue): 400 points short, −16 % (SS l.692).
  const rangedCrit = Math.max(0, meleeCritFromAgi + critFit(rangedItem) + bonus(CR.CRIT_RANGED) - (rangedItem ? 0 : MAX_SKILL * 0.04));
  // PLAYER_SPELL_CRIT_PERCENTAGE1 + school (Player::UpdateSpellCritChance SS l.840–863): 0 for physical; else from intellect,
  // + MOD_SPELL_CRIT_CHANCE, + MOD_CRIT_PCT, + MOD_SPELL_CRIT_CHANCE_SCHOOL of that school, + the rating. The fire one is the
  // sheet's spellCrit, in the order it had.
  const spellCritBySchool = [0, 1, 2, 3, 4, 5, 6].map((school) => school === 0 ? 0
    : (D.gt.spellCritBase[klass.id]! + intellect * D.gt.spellCrit[klass.id]!) * 100 + sum(AURA.MOD_SPELL_CRIT_CHANCE) + sum(AURA.MOD_CRIT_PCT)
      + sum(AURA.MOD_SPELL_CRIT_CHANCE_SCHOOL, (e) => (e.misc & (1 << school)) !== 0) + bonus(CR.CRIT_SPELL));
  const spellCrit = spellCritBySchool[2]!;

  // ---- hit, haste, expertise (SS l.871–926) ----
  const meleeHit = sum(AURA.MOD_HIT_CHANCE) + bonus(CR.HIT_MELEE);
  const rangedHit = sum(AURA.MOD_HIT_CHANCE) + bonus(CR.HIT_RANGED);
  const spellHit = sum(AURA.MOD_SPELL_HIT_CHANCE) + bonus(CR.HIT_SPELL);
  // The haste handlers apply each aura over its group's value (GetHighestExclusiveSameEffectSpellGroupValue U l.4333–4355; stacking.ts
  // handlerApplied): HandleModCastingSpeed for MOD_CASTING_SPEED_NOT_STACK 65 and HASTE_SPELLS 216 (SAE l.4770–4792, by its own aura
  // type, l.4784), HandleModMeleeSpeedPct for MOD_MELEE_HASTE 138 (l.4840–4857), HandleModCombatSpeedPct for MELEE_SLOW 193 (l.4806–4828:
  // the cast time and every attack time alike). HandleModMeleeRangedSpeedPct (MOD_MELEE_RANGED_HASTE 192, l.4794–4804) reads no group
  // value: each of its auras applies.
  const hasteOf = (aura: number) => handlerApplied(of(aura)).reduce((m, e) => m * (1 + e.amount / 100), 1);
  const eachOf = (aura: number) => of(aura).reduce((m, e) => m * (1 + e.amount / 100), 1);
  const meleeHaste = ((1 + bonus(CR.HASTE_MELEE) / 100) * hasteOf(AURA.MOD_MELEE_HASTE) * eachOf(AURA.MOD_MELEE_RANGED_HASTE) * hasteOf(AURA.MELEE_SLOW) - 1) * 100;
  const spellHaste = ((1 + bonus(CR.HASTE_SPELL) / 100) * hasteOf(AURA.HASTE_SPELLS) * hasteOf(AURA.MOD_CASTING_SPEED_NOT_STACK) * hasteOf(AURA.MELEE_SLOW) - 1) * 100;
  const expertise = Math.max(0, Math.trunc(bonus(CR.EXPERTISE) + sum(AURA.MOD_EXPERTISE)));

  // ---- defence, dodge, parry, block (SS l.626–838) ----
  const defenseFromRating = Math.trunc(bonus(CR.DEFENSE));
  const defense = MAX_SKILL + sum(AURA.MOD_SKILL, (e) => e.misc === 95) + defenseFromRating;
  const skillDiff = (defense - defenseFromRating) - MAX_SKILL; // GetSkillValue(SKILL_DEFENSE) − max (the rating's part is "diminishing")
  const defenseDiminishing = defenseFromRating * 0.04;
  const k = DIMINISHING_K[classIndex]!;
  const missFromDefense = skillDiff * 0.04 + (defenseDiminishing * MISS_CAP / (defenseDiminishing + MISS_CAP * k));
  // Dodge from agility: the base agility's part does not diminish (P l.5299–5342).
  const ratio = D.gt.meleeCrit[klass.id]!;
  const baseAgi = baseStat(1);
  let dodgeDim = 100 * (agi - baseAgi) * ratio * CRIT_TO_DODGE[classIndex]!;
  let dodgeNon = 100 * (DODGE_BASE[classIndex]! + baseAgi * ratio * CRIT_TO_DODGE[classIndex]!);
  dodgeNon += skillDiff * 0.04 + sum(AURA.MOD_DODGE_PERCENT);
  dodgeDim += defenseDiminishing + bonus(CR.DODGE);
  const realDodge = Math.max(0, dodgeNon + dodgeDim * DODGE_CAP[classIndex]! / (dodgeDim + DODGE_CAP[classIndex]! * k));
  const dodge = Math.max(0, dodgeDim + dodgeNon);
  // [I] Who can parry (Player::CanParry: the Parry skill): the classes with a parry cap; a shaman only as
  // enhancement, to be checked against the reference server.
  const canParry = PARRY_CAP[classIndex]! > 0 && !(cls === "shaman" && role !== "melee");
  let realParry = 0, parry = 0;
  if (canParry) {
    const parryNon = 5 + skillDiff * 0.04 + sum(AURA.MOD_PARRY_PERCENT);
    const parryDim = bonus(CR.PARRY) + defenseDiminishing;
    realParry = Math.max(0, parryNon + parryDim * PARRY_CAP[classIndex]! / (parryDim + PARRY_CAP[classIndex]! * k));
    parry = Math.max(0, parryDim + parryNon);
  }
  // Blocking needs a shield (CanBlock): an off-hand of item class 4 (armour), subclass 6.
  const shield = items.find((i) => i.cls === 4 && i.subclass === 6);
  // UpdateBlockPercentage (SS l.633): the whole defence skill counts (GetDefenseSkillValue: skill and rating).
  const block = shield ? Math.max(0, 5 + (defense - MAX_SKILL) * 0.04 + sum(AURA.MOD_BLOCK_PERCENT) + bonus(CR.BLOCK)) : 0;
  let itemBlockValue = 0;
  for (const item of items) itemBlockValue += item.block;
  itemBlockValue += bonusOf(48);
  // Player::GetShieldBlockValue (P l.5275–5282), PLAYER_SHIELD_BLOCK (UpdateShieldBlockValue SS l.539–542): no shield check, so
  // a player without one has its strength's part too (the reference server's fields: the premade DK 761, the druid 138, the
  // mage 101, tests/fixtures/sheets). A melee spell can be blocked without a shield (isSpellBlocked U l.3305–3329: the skill
  // difference's 0.04 a point), and then takes this off (CalculateSpellDamageTaken U l.1599–1608).
  const blockValue = Math.max(0, Math.trunc((itemBlockValue + sum(AURA.MOD_SHIELD_BLOCKVALUE) + str * 0.5 - 10) * product(AURA.MOD_SHIELD_BLOCKVALUE_PCT)));

  // ---- mana regeneration (SS l.939–971) ----
  const itemMp5 = bonusOf(43);
  const spiritRegen = Math.sqrt(intellect) * stats[4]! * D.gt.regenMPPerSpt[klass.id]! * product(AURA.MOD_POWER_REGEN_PERCENT, (e) => e.misc === 0);
  const flatMp5 = (sum(AURA.MOD_POWER_REGEN, (e) => e.misc === 0) + itemMp5) / 5
    + of(AURA.MOD_MANA_REGEN_FROM_STAT).reduce((a, e) => a + stats[e.misc]! * e.amount / 500, 0);
  const interrupt = Math.min(100, sum(AURA.MOD_MANA_REGEN_INTERRUPT));
  const mp5Casting = klass.mana > 0 ? (flatMp5 + pct(spiritRegen, interrupt)) * 5 : 0;
  const mp5Resting = klass.mana > 0 ? (flatMp5 + spiritRegen) * 5 : 0;

  // ---- weapons, expertise, weapon skill, armour penetration, runic power (stage S2a1) ----
  const f = Math.fround;
  /** GetRatingBonusValue (P l.5371–5390) in float: rating × (class scalar / gtCombatRatings). */
  const ratingF = (cr: number) => f(ratings[cr]! * f(f(D.gt.ratingScalar[klass.id]![cr]!) / f(D.gt.combatRatings[cr]!)));
  /** GetTotalAuraMultiplier (U l.6026–6051): AddPct per effect in float, from 1; rule 3's groups their largest once, after the others. */
  const productF = (list: readonly { spell: number; aura: number; misc: number; amount: number }[]) => totalMultiplier(list, (m, a) => f(m + f(f(m * a) / 100)), f(1));
  // ApplyAttackTimePercentMod (U l.13134–13151) for the haste rating (P l.5453–5468: both hands) and each aura that calls
  // it (SAE l.4794–4857): MOD_MELEE_HASTE 138 on both hands, MOD_MELEE_RANGED_HASTE 192, MELEE_SLOW 193 and 252 on all,
  // MOD_ATTACKSPEED 9 on the main hand only; 100 / (100 + v) for a positive v, (100 − v) / 100 for a negative one
  // (ApplyPercentModFloatVar U l.13129–13132). The server applies the rating as each item changes it and the auras as
  // they come; the one final value here can differ by an ulp, a swing by 1 ms (S2b's capture measures it). 138 and 193 apply
  // over their exclusive same-effect group's value (SAE l.4811–4823, 4845–4855: stacking.ts handlerApplied, S5a3); 192 reads none
  // (l.4794–4804). 252 (HandleModCombatSpeedPct, the group value of the MELEE_SLOW auras, l.4812) applies each: no premade or
  // provider holds one.
  const hasteBoth = [ratingF(CR.HASTE_MELEE), ...handlerApplied(of(AURA.MOD_MELEE_HASTE)).map((e) => e.amount), ...of(AURA.MOD_MELEE_RANGED_HASTE).map((e) => e.amount),
    ...handlerApplied(of(AURA.MELEE_SLOW)).map((e) => e.amount), ...of(AURA.MOD_COMBAT_SPEED_252).map((e) => e.amount)];
  const hasteMain = of(AURA.MOD_ATTACKSPEED).map((e) => e.amount);
  // The ranged attack time (S8a1 Task 2): CR_HASTE_RANGED (P l.5448–5475), MOD_MELEE_RANGED_HASTE 192 (each, SAE l.4794–4804), MELEE_SLOW
  // 193 and 252 (HandleModCombatSpeedPct l.4806–4828, as on the hands), MOD_RANGED_HASTE 140 and HASTE_RANGED 218 (HandleAuraModRangedHaste
  // l.4860–4868: no group value, each), RANGED_AMMO_HASTE 141 (HandleRangedAmmoHaste l.4870–4881: a player's, each).
  const hasteRanged = [ratingF(CR.HASTE_RANGED), ...of(AURA.MOD_MELEE_RANGED_HASTE).map((e) => e.amount), ...handlerApplied(of(AURA.MELEE_SLOW)).map((e) => e.amount),
    ...of(AURA.MOD_COMBAT_SPEED_252).map((e) => e.amount), ...[AURA.MOD_RANGED_HASTE, AURA.HASTE_RANGED, AURA.RANGED_AMMO_HASTE].flatMap((a) => of(a).map((e) => e.amount))];
  const enchantOfSlot = (slot: number): number => {
    if (input.enhancements === false) return 0;
    const id = D.enhancements[key]?.enchants[slot];
    // ITEM_ENCHANTMENT_TYPE_DAMAGE 2 adds to the hand's TOTAL_VALUE (P l.5207–5211); _TOTEM 6 is the shaman's (not built).
    const list = id ? D.enchantments[id]?.effects ?? [] : [];
    if (list.some((x) => x.type === 6)) throw new Error(`enchant ${id}: ITEM_ENCHANTMENT_TYPE_TOTEM (P l.5212–5215) is not built`);
    return list.filter((x) => x.type === 2).reduce((a, x) => a + x.amount, 0);
  };
  const weaponOf = (slot: 16 | 17 | 18): Weapon | null => {
    // The ranged slot is read from the visible gear and the jewellery alike (Gear.ts puts the warrior's and rogue's there).
    const entry = (slot === 18 ? wornGear(key, input.gear) : visibleGear(key, input.gear))[slot];
    if (entry === undefined) return null;
    const item = D.items[entry];
    if (!item || item.cls !== 2) return null;
    if (slot === 18 && item !== rangedItem) return null;
    const off = slot === 17;
    // A form with its own attack speed (InitDataForForm P l.10776–10782): both hands' attack time is the form's (BASE_ATTACK_TIME for the
    // ranged one); its damage the level's (Weapon.formLevel). An off-hand weapon in such a form (CanUseAttackType) is not built.
    if (formAttackSpeed && off) throw new Error(`${key}: an off-hand weapon in form ${form} is not built`);
    // Player::CheckAttackFitToAuraRequirement (P l.7328–7339): an aura of no item class, or one the hand's weapon fits (none in a feral form).
    const fit = (e: { spell: number }) => itemFits(spellOf(e.spell), feral ? [] : [item]);
    // UpdateDamagePctDoneMods (U l.11808–11844): the hand's factor (1, the off hand's 0.5) × the physical
    // MOD_DAMAGE_PERCENT_DONE multiplier, then × MOD_OFFHAND_DAMAGE_PCT's for the off hand.
    let totalPct = f((off ? 0.5 : 1) * productF(of(AURA.MOD_DAMAGE_PERCENT_DONE).filter((e) => (e.misc & 1) !== 0 && fit(e))));
    if (off) totalPct = f(totalPct * productF(of(AURA.MOD_OFFHAND_DAMAGE_PCT).filter(fit)));
    // UpdateDamageDoneMods (U l.11772–11800, P l.5171–5224): the physical MOD_DAMAGE_DONE auras, then the enchants' damage.
    const totalValue = f(f(of(AURA.MOD_DAMAGE_DONE).filter((e) => (e.misc & 1) !== 0 && fit(e)).reduce((a, e) => a + e.amount, 0)) + enchantOfSlot(slot));
    let speedPct = f(1), field = f(formAttackSpeed && slot !== 18 ? formAttackSpeed : item.delay);
    for (const v of slot === 18 ? hasteRanged : off ? hasteBoth : [...hasteBoth, ...hasteMain]) {
      if (!v) continue;
      const k = v > 0 ? f(100 / f(100 + v)) : f(f(100 - v) / 100);
      speedPct = f(speedPct * k);
      field = f(field * k);
    }
    const attackTime = Math.trunc(f(field / speedPct));
    return {
      entry, min: item.damage[0], max: item.damage[1], delay: item.delay, school: 1 << item.damageType, second: item.damage2, inventoryType: item.inventoryType,
      subclass: item.subclass, totalValue, totalPct, speedPct, baseAttackTime: field, attackTime, swing: Math.trunc(f(attackTime * speedPct)), minDamage: 0, maxDamage: 0,
      ammoDps: slot === 18 ? ammoDpsOf(item) : 0, ...(formAttackSpeed && slot !== 18 ? { formLevel: Math.min(D.level, 60) } : {}),
    };
  };
  // GetAmmoDPS (Player::_ApplyAmmoBonuses P l.7860–7882): the projectile's (DamageMin + DamageMax) / 2 when it is ammunition (class 6) that
  // fits the ranged weapon (CheckAmmoCompatibility l.7886–7916: arrows 2 for bows 2 and crossbows 18, bullets 3 for guns 3), else 0. The
  // projectile: Gear.ts AMMO (the playerbots' InitAmmo, S8a1 Task 1).
  function ammoDpsOf(weapon: ItemData): number {
    const id = AMMO[key];
    if (id === undefined) return 0;
    const ammo = D.items[id];
    if (!ammo) throw new Error(`no item ${id} in characters.json (run node tools/character-data.ts)`);
    const fits = (weapon.subclass === 2 || weapon.subclass === 18) ? ammo.subclass === 2 : weapon.subclass === 3 ? ammo.subclass === 3 : false;
    return ammo.cls === 6 && fits ? (ammo.damage[0] + ammo.damage[1]) / 2 : 0;
  }
  const mainHand = weaponOf(16), offHand = weaponOf(17), ranged = weaponOf(18);
  const rangedHaste = ranged ? f(100 / ranged.speedPct) - 100 : 0;
  // UpdateDamagePhysical (SS l.60–90): damage index 0's range plus index 1's, the item's second damage as it is (SS l.547–559).
  for (const w of [mainHand, offHand]) {
    if (!w) continue;
    const [min, max] = weaponDamageRange({ attackPowerFields }, w, f(w.attackTime / 1000), true);
    w.minDamage = f(min + w.second[0]);
    w.maxDamage = f(max + w.second[1]);
  }
  // UpdateDamagePhysical(RANGED_ATTACK): the ranged attack power (GetTotalAttackPowerValue(attType), SS l.579).
  if (ranged) {
    const [min, max] = weaponDamageRange({ attackPowerFields: rangedAttackPowerFields }, ranged, f(ranged.attackTime / 1000), true);
    ranged.minDamage = f(min + ranged.second[0]);
    ranged.maxDamage = f(max + ranged.second[1]);
  }
  // UpdateExpertise (SS l.895–925): the rating plus MOD_EXPERTISE of no item class or fit to the hand's weapon, at least 0.
  const expertiseOf = (w: Weapon | null): number => {
    const item = w && !feral ? D.items[w.entry]! : undefined;
    const total = of(AURA.MOD_EXPERTISE).filter((e) => spellOf(e.spell).itemClass < 0 || (item !== undefined && itemFits(spellOf(e.spell), [item]))).reduce((a, e) => a + e.amount, 0);
    return Math.max(0, f(ratingF(CR.EXPERTISE) + total));
  };
  const meleeExpertise: [number, number] = [expertiseOf(mainHand), expertiseOf(offHand)];
  // GetWeaponSkillValue (U l.3707–3745): GetSkillValue(the weapon's skill) at MAX_SKILL, + uint32 of CR_WEAPON_SKILL 0, +
  // the hand's CR_WEAPON_SKILL_MAINHAND 20 or _OFFHAND 21; an off hand without a weapon is 0 (l.3714–3716). A skill bonus
  // aura on a weapon skill (MOD_SKILL 30, MOD_SKILL_TALENT 98, other than defence 95) would add to GetSkillValue: not built.
  const skillAura = [...of(AURA.MOD_SKILL), ...of(AURA.MOD_SKILL_TALENT)].find((e) => e.misc !== 95);
  if (skillAura && (mainHand || offHand || ranged)) throw new Error(`spell ${skillAura.spell}: a skill bonus on skill ${skillAura.misc} (GetSkillValue in GetWeaponSkillValue, U l.3727–3729) is not built`);
  const weaponSkill: [number, number, number] = [MAX_SKILL + Math.trunc(ratingF(0)) + Math.trunc(ratingF(20)), offHand ? MAX_SKILL + Math.trunc(ratingF(0)) + Math.trunc(ratingF(21)) : 0,
    ranged ? MAX_SKILL + Math.trunc(ratingF(0)) + Math.trunc(ratingF(22)) : 0];
  // ITEM_ENCHANTMENT_TYPE_COMBAT_SPELL on the weapons (P l.7522–7604 reads it per hand: the main hand's on BASE_ATTACK, the off hand's on
  // OFF_ATTACK).
  // Each hand's permanent enchant's spells, then its temporary one's (Player::CastItemCombatSpell's enchantment slots in order, P l.7522:
  // PERM_ENCHANTMENT_SLOT 0 before TEMP_ENCHANTMENT_SLOT 1).
  const weaponEnchantProcs = input.enhancements === false ? [] : ([[16, 0], [17, 1]] as const).flatMap(([slot, hand]) => {
    const id = D.enhancements[key]?.enchants[slot];
    return [...enchantProcsOf(id ? [{ hand, enchant: id }] : []), ...tempProcs.filter((p) => p.hand === hand)];
  });
  // The items' own chance-on-hit spells (P l.7476–7519; S12a2 Task 5): carried for the runner's refusal (runner.ts checkKit).
  const itemOnHitSpells = bySlot.flatMap(([slot, item]) => item.onHit.map((spell) => ({ slot, spell })));
  const maxRunicPower = cls === "deathknight"
    ? Math.trunc(f(f(1000 + sum(AURA.MOD_INCREASE_ENERGY, (e) => e.misc === 6)) * f(product(AURA.MOD_INCREASE_ENERGY_PERCENT, (e) => e.misc === 6)))) : 0;

  return {
    cls, race, spec: def.spec, level, input: { ...input, buffs: [...buffs] }, form, stats, maxHealth,
    staminaParts: { create: create[2]!, base: statMods[2]!.base, basePct: statMods[2]!.basePct, total: statMods[2]!.total, totalPct: statMods[2]!.totalPct },
    healthParts: { base: health.base, classHp: klass.hp, basePct: health.basePct, total: health.total, totalPct: health.totalPct },
    maxMana, armor, resistances, attackPower, rangedAttackPower, attackPowerFields, rangedAttackPowerFields, spellPower, healingPower,
    meleeCrit, rangedCrit, spellCrit, spellCritBySchool, meleeHit, rangedHit, spellHit, meleeHaste, rangedHaste, spellHaste, expertise, defense, dodge, parry, block,
    realDodge, realParry, missFromDefense, blockValue, mp5Casting, mp5Resting, ...(klass.mana > 0 ? { manaRegenParts: { flat: flatMp5, spirit: spiritRegen, interrupt } } : {}), ratings, auras,
    auraEffects: effects.slice(0, ownEffects).map(({ spell, i, aura, amount, misc, miscB }) => ({ spell, i, aura, amount, misc, miscB })), spellMods: mods, baseMana: klass.mana, baseHealth: klass.hp,
    mainHand, offHand, ranged, meleeExpertise, weaponSkill, armorPenetration: ratingF(CR.ARMOR_PEN), maxRunicPower, weaponEnchantProcs, itemOnHitSpells,
    ...(Object.keys(imbueSlots).length ? { imbueSlots } : {}),
    resilience: bonus(15),
    attackerMeleeHit: sum(184),
    physicalTaken: product(AURA.MOD_DAMAGE_PERCENT_TAKEN, (e) => (e.misc & 1) !== 0),
    magicTaken: product(AURA.MOD_DAMAGE_PERCENT_TAKEN, (e) => (e.misc & 126) !== 0),
  };
}

/**
 * The sheets made so far by input (sheetOf is a pure function of it): the received path (character/received.ts) and the held avoidance
 * (spells/avoidance.ts sheetWith) share them, so a set seen before gives the same sheet object.
 */
const MEMO = new Map<string, Sheet>();
export function sheetMemo(input: CharacterInput): Sheet {
  const key = JSON.stringify(input);
  let sheet = MEMO.get(key);
  // Shared by every unit and run with this input: frozen, so that no reader changes a shared one in place (a test's changed sheet is a copy).
  if (!sheet) { sheet = Object.freeze(sheetOf(input)); MEMO.set(key, sheet); }
  return sheet;
}

type RawLevels = { effects: { i: number; perLevel?: number; dieSides?: number }[]; cast?: { baseLevel: number; spellLevel: number; maxLevel: number } };
/** An effect's per-level part (SI l.418–427) for a caster of `level`; 0 for most (the passives: Cat Form 3025, the bears' 1178 and 9635, Magic Absorption). */
function levelPart(spell: number, i: number, level: number): number {
  const { effects, cast: c } = D.spells[spell] as unknown as RawLevels, perLevel = effects.find((x) => x.i === i)?.perLevel;
  if (!perLevel) return 0;
  if (!c) throw new Error(`spell ${spell} effect ${i}: a per-level part needs the spell's levels (its cast fields: tools/character-data.ts castIds)`);
  if (c.maxLevel > 0 && level > c.maxLevel) level = c.maxLevel; else if (level < c.baseLevel) level = c.baseLevel;
  return Math.trunc(Math.fround((level - Math.max(c.baseLevel, c.spellLevel)) * Math.fround(perLevel)));
}

/**
 * A buff's or debuff's amounts by effect as `caster` casts it: SpellEffectInfo::CalcValue (SI l.409–470) with the caster's spell mods.
 * - The per-level part (SI l.418–427): the caster's level clamped to MaxLevel (when set) and BaseLevel, less max(BaseLevel, SpellLevel),
 *   `int32(level × RealPointsPerLevel)` in float; it needs the record's cast fields (a debuff provision's, S5a1 Task 4).
 * - DieSides 1 adds 1 (SI l.431–436; the export's points hold it); a roll (DieSides > 1) is not built: an error.
 * - Unit::ApplyEffectModifiers (U l.11396–11414): SPELLMOD_ALL_EFFECTS, then the effect's own, then the int32 (SAE l.456). This is the
 *   same arithmetic as sheetOf's `modded`, over the caster's Sheet.spellMods; skipped for SPELL_ATTR3_IGNORE_CASTER_MODIFIERS.
 * The raid buff system compares a debuff's providers by these amounts (the strongest application, S5a3–S5a4 plan Task 18).
 */
export function castAmounts(caster: Sheet, spell: number): Record<number, number> {
  const s = spellOf(spell);
  const raw = D.spells[spell] as unknown as RawLevels;
  const record = recordOf(spell);
  const ignoresMods = !!record && recordHasAttr(record, ATTR.IGNORE_CASTER_MODIFIERS);
  const out: Record<number, number> = {};
  for (const e of s.effects) {
    if (!AURA_EFFECTS.has(e.effect) || !e.aura) continue;
    const r = raw.effects.find((x) => x.i === e.i)!;
    if ((r.dieSides ?? 0) > 1) throw new Error(`spell ${spell} effect ${e.i}: a roll in a received buff's or a debuff's amount (SI l.437–444) is not built`);
    let points = e.points;
    points += levelPart(spell, e.i, caster.level);
    // SPELL_ATTR3_IGNORE_CASTER_MODIFIERS: no spell mod applies (IsAffectedBySpellMod SI l.1352–1362); none of the providers has it.
    if (ignoresMods) { out[e.i] = points; continue; }
    const apply = (op: number, value: number) => spellMod(s, op, value, caster.spellMods, (x) => x);
    out[e.i] = Math.trunc(apply([3, 12, 23][e.i] ?? -1, apply(8, points)));
  }
  return out;
}

export { CLASS_IDS };
