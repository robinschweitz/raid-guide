// A character's sheet at level 80 (stage S0 of the real characters,
// docs/superpowers/specs/2026-11-22-character-sheets-s0-design.md): stats, health, mana, armour,
// attack and spell power, crit, hit, haste, expertise, defence, dodge, parry, block, mana
// regeneration, after AzerothCore's StatSystem.cpp (.pb-build/src/server/game/Entities/Unit, "SS l."
// below), Player.cpp ("P l.") and SpellAuraEffects.cpp ("SAE l."). The data: specs.ts and
// src/generated/characters.json (tools/character-data.ts). Pure: the same character gives the same sheet.

import data from "../../generated/characters.json" with { type: "json" };
import { GEAR, JEWELRY } from "../../training/Gear.ts";
import type { Role } from "../types.ts";
import { AURA_EFFECTS } from "../spells/data.ts";
import { spellMod, type SpellModView } from "../spells/mods.ts";
import { CHILL_OF_THE_THRONE, CLASS_IDS, CLASS_PASSIVES, FORM_PASSIVES, LEADER_OF_THE_PACK, RACIALS, RAID_BUFFS, SCRIPT_TRIGGERS, specOf } from "./specs.ts";

interface SpellData {
  name: string; rank: string; attributes: number; stances: number; stancesNot: number;
  itemClass: number; itemSubclassMask: number; itemInventoryMask: number; icon: number;
  family: number; familyFlags: [number, number, number];
  effects: { i: number; effect: number; aura: number; points: number; misc: number; miscB: number; classMask: [number, number, number] }[];
}
interface ItemData { armor: number; block: number; stats: [number, number][]; itemset: number; equip: number[]; inventoryType: number; cls: number; subclass: number; sockets: number[]; socketBonus: number; bonusArmor: number }
interface Gem { enchant: number; color: number }
const D = data as unknown as {
  level: number;
  classes: Record<string, { id: number; hp: number; mana: number; stats: number[] }>;
  races: Record<string, number[]>;
  specs: Record<string, { talents: number[]; glyphs: number[] }>;
  items: Record<string, ItemData>;
  itemSets: Record<string, { bonuses: [number, number][] }>;
  gt: { combatRatings: number[]; meleeCritBase: Record<string, number>; meleeCrit: Record<string, number>; spellCritBase: Record<string, number>; spellCrit: Record<string, number>; regenMPPerSpt: Record<string, number>; ratingScalar: Record<string, number[]> };
  spells: Record<string, SpellData>;
  enchantments: Record<string, { effects: { type: number; amount: number; arg: number }[] }>;
  enhancements: Record<string, { meta: Gem; gem: Gem; enchants: Record<string, number> }>;
};

/** What a sheet is made of. */
export interface CharacterInput {
  cls: string;
  role: Role;
  race: number;
  /** In Icecrown Citadel: Chill of the Throne's −20 % dodge. */
  icc: boolean;
  /** The raid's buffs on it (default: RAID_BUFFS); the parity check gives the reference character's own. */
  buffs?: readonly number[];
  /** With the guide's gems and enchants (default); the parity check's reference character has none. */
  enhancements?: boolean;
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

export interface Sheet {
  cls: string; race: number; spec: string; level: number;
  /** Shapeshift form or stance (SPELL_AURA_MOD_SHAPESHIFT's misc value), 0 for none. */
  form: number;
  stats: number[];
  maxHealth: number;
  maxMana: number;
  armor: number;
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
  /** Hit chance bonuses in percent (from rating and auras). */
  meleeHit: number;
  spellHit: number;
  /** Haste in percent (rating and auras). */
  meleeHaste: number;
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
  ratings: number[];
  /** Damage taken, as a factor, from its auras (SPELL_AURA_MOD_DAMAGE_PERCENT_TAKEN): physical and magic. */
  physicalTaken: number;
  magicTaken: number;
  /** The spells whose auras made it (for the editor and the checks). */
  auras: number[];
  /** The active passive auras' effects with their amounts after spell modifiers (the runner's talent and buff source). */
  auraEffects: { spell: number; i: number; aura: number; amount: number; misc: number; miscB: number }[];
  /** The class's base mana at its level (GetCreateMana): a percentage power cost's base (SI l.2852–2861). */
  baseMana: number;
}

// SpellAuraNames (SharedDefines.h): the stat-related ones.
const A = {
  MOD_RESISTANCE: 22, MOD_STAT: 29, MOD_SKILL: 30, MOD_INCREASE_HEALTH: 34, MOD_INCREASE_ENERGY: 35, MOD_SHAPESHIFT: 36,
  MOD_PARRY_PERCENT: 47, MOD_DODGE_PERCENT: 49, MOD_BLOCK_PERCENT: 51, MOD_WEAPON_CRIT_PERCENT: 52, MOD_HIT_CHANCE: 54,
  MOD_SPELL_HIT_CHANCE: 55, MOD_SPELL_CRIT_CHANCE: 57, MOD_CASTING_SPEED_NOT_STACK: 65, MOD_SPELL_CRIT_CHANCE_SCHOOL: 71,
  MOD_POWER_REGEN: 85, MOD_DAMAGE_DONE: 13, MOD_ATTACK_POWER: 99, MOD_RESISTANCE_PCT: 101, MOD_POWER_REGEN_PERCENT: 110,
  MOD_RANGED_ATTACK_POWER: 124, MOD_INCREASE_ENERGY_PERCENT: 132, MOD_INCREASE_HEALTH_PERCENT: 133, MOD_MANA_REGEN_INTERRUPT: 134,
  MOD_HEALING_DONE: 135, MOD_TOTAL_STAT_PERCENTAGE: 137, MOD_MELEE_HASTE: 138, MOD_RANGED_HASTE: 140, MOD_BASE_RESISTANCE_PCT: 142,
  MOD_SHIELD_BLOCKVALUE_PCT: 150, MOD_SHIELD_BLOCKVALUE: 158, MOD_ATTACK_POWER_PCT: 166, MOD_RANGED_ATTACK_POWER_PCT: 167,
  MOD_SPELL_DAMAGE_OF_STAT_PERCENT: 174, MOD_SPELL_HEALING_OF_STAT_PERCENT: 175, MOD_RATING: 189, MOD_MANA_REGEN_FROM_STAT: 219,
  MOD_RATING_FROM_STAT: 220, MOD_RANGED_ATTACK_POWER_OF_STAT_PERCENT: 212, MOD_SPELL_DAMAGE_OF_ATTACK_POWER: 237,
  MOD_SPELL_HEALING_OF_ATTACK_POWER: 238, MOD_EXPERTISE: 240, MOD_PERCENT_STAT: 80, MOD_ATTACK_POWER_OF_STAT_PERCENT: 268,
  MOD_ATTACK_POWER_OF_ARMOR: 285, MOD_CRIT_PCT: 290, HASTE_SPELLS: 216, MOD_MELEE_RANGED_HASTE: 192, MELEE_SLOW: 193,
  MOD_DAMAGE_PERCENT_TAKEN: 87,
};
const SPELL_ATTR0_PASSIVE = 0x40;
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

/** The equipped items of a class and role by slot (Gear.ts: the visible ones and the jewellery). */
function itemsOf(cls: string, role: Role): [number, ItemData][] {
  const gear = GEAR[`${cls}:${role}`];
  if (!gear) throw new Error(`no gear for a ${cls} playing ${role}`);
  return Object.entries({ ...gear, ...(JEWELRY[`${cls}:${role}`] ?? {}) }).map(([slot, entry]) => {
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
  for (const [slot, item] of items) {
    const enchant = e.enchants[slot];
    if (enchant) out.push(enchant);
    if (!item.sockets.length) continue;
    let matched = true;
    for (const color of item.sockets) {
      const gem = color === 1 ? e.meta : e.gem;
      out.push(gem.enchant);
      if (!(gem.color & color)) matched = false;
    }
    if (matched && item.socketBonus) out.push(item.socketBonus);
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

export function sheetOf(input: CharacterInput): Sheet {
  const { cls, role, race } = input;
  const klass = D.classes[cls];
  if (!klass) throw new Error(`no class "${cls}"`);
  const classIndex = klass.id - 1;
  const def = specOf(cls, role);
  const spec = D.specs[`${cls}:${role}`];
  if (!spec) throw new Error(`no talents for ${cls}:${role}`);
  const raceStats = D.races[race];
  if (!raceStats) throw new Error(`no race ${race}`);
  const bySlot = itemsOf(cls, role);
  const items = bySlot.map(([, item]) => item);
  // The enchantments' effects (SpellItemEnchantment): stats (type 5), armour (type 4), an equip spell (type 3).
  const enchantEffects = input.enhancements === false ? [] : enchantmentsOf(`${cls}:${role}`, bySlot).flatMap((id) => D.enchantments[id]?.effects ?? []);
  /** Every stat bonus: the items' (BASE_VALUE for stats) and the enchantments' (TOTAL_VALUE for stats). */
  const statBonuses: { type: number; value: number; enchant: boolean }[] = [
    ...items.flatMap((item) => item.stats.map(([type, value]) => ({ type, value, enchant: false }))),
    ...enchantEffects.filter((x) => x.type === 5).map((x) => ({ type: x.arg, value: x.amount, enchant: true })),
  ];
  const bonusOf = (type: number) => statBonuses.filter((b) => b.type === type).reduce((a, b) => a + b.value, 0);

  // ---- the auras on it ----
  const auras: number[] = [];
  const add = (id: number) => { if (!auras.includes(id)) auras.push(id); };
  for (const id of RACIALS[race] ?? []) add(id);
  for (const id of CLASS_PASSIVES[cls] ?? []) add(id);
  for (const id of def.self) { add(id); for (const t of SCRIPT_TRIGGERS[id] ?? []) add(t); }
  const form = auras.flatMap((id) => spellOf(id).effects).find((e) => e.aura === A.MOD_SHAPESHIFT)?.misc ?? 0;
  const fits = (s: SpellData) => (!s.stances || (form > 0 && (s.stances & (1 << (form - 1))) !== 0)) && !(form > 0 && (s.stancesNot & (1 << (form - 1))))
    && itemFits(s, items);
  // Talents and glyphs: the passive ones, those tied to a form only in it (HandleShapeshiftBoosts, SAE l.1460–1490).
  for (const id of [...spec.talents, ...spec.glyphs]) { const s = spellOf(id); if ((s.attributes & SPELL_ATTR0_PASSIVE) && fits(s)) add(id); }
  if (form && FORM_PASSIVES[form]) for (const id of FORM_PASSIVES[form]!.spells) if (fits(spellOf(id))) add(id);
  if (form && spec.talents.includes(LEADER_OF_THE_PACK.talent) && fits(spellOf(LEADER_OF_THE_PACK.aura))) add(LEADER_OF_THE_PACK.aura);
  const buffs = input.buffs ?? RAID_BUFFS;
  for (const id of buffs) add(id);
  // Item sets: a bonus once enough of its items are worn (Item.cpp l.33).
  const worn = new Map<number, number>();
  for (const item of items) if (item.itemset) worn.set(item.itemset, (worn.get(item.itemset) ?? 0) + 1);
  for (const [set, count] of worn) for (const [threshold, spell] of D.itemSets[set]?.bonuses ?? []) if (count >= threshold) add(spell);
  for (const item of items) for (const id of item.equip) add(id);
  for (const x of enchantEffects) if (x.type === 3 && x.arg && D.spells[x.arg]) add(x.arg);
  if (input.icc) add(CHILL_OF_THE_THRONE);

  // The spell modifiers among them (SPELL_AURA_ADD_FLAT_MODIFIER 107, _PCT_MODIFIER 108), which change
  // other auras' amounts (a glyph's: Glyph of Molten Armor +20 to Molten Armor's third effect).
  const active = auras.filter((id) => fits(spellOf(id)) || buffs.includes(id) || id === CHILL_OF_THE_THRONE);
  const mods: SpellModView[] = active.flatMap((id) => { const s = spellOf(id); return s.effects.filter((e) => AURA_EFFECTS.has(e.effect) && (e.aura === 107 || e.aura === 108)).map((e) => ({ aura: e.aura, amount: e.points, misc: e.misc, family: s.family, classMask: e.classMask })); });
  /**
   * An effect's amount after the spell modifiers on it (Unit::ApplyEffectModifiers, Unit.cpp
   * l.11396–11414: SPELLMOD_ALL_EFFECTS, then the effect's own: EFFECT1 3, EFFECT2 12, EFFECT3 23; each
   * Player::ApplySpellMod, P l.10035–10115, the runner's spellMod: base × (1 + Σpct) + flat, percents
   * adding up as they do on every op but DAMAGE and DOT); a modifier affects a spell of its family whose
   * family flags meet its class mask, and one of family 0 every spell (SpellInfo::IsAffected, SpellInfo.cpp
   * l.1338–1350). In doubles, as the sheet computes.
   */
  const modded = (s: SpellData, index: number, amount: number): number => {
    // IGNORE_CASTER_MODIFIERS (SI l.1356–1360) is not checked: passive records carry no attributesEx.
    const apply = (op: number, value: number) => spellMod(s, op, value, mods, (x) => x);
    // CalcValue keeps a float through both (SI l.450–461); the aura's amount is its int32 (SAE l.456).
    return Math.trunc(apply([3, 12, 23][index] ?? -1, apply(8, amount)));
  };
  // Effects that apply (aura effects of auras whose requirements hold), each with its amount.
  const effects: { aura: number; amount: number; misc: number; miscB: number; spell: number; i: number }[] = [];
  for (const id of active) {
    const s = spellOf(id);
    for (const e of s.effects) if (AURA_EFFECTS.has(e.effect) && e.aura) effects.push({ aura: e.aura, amount: modded(s, e.i, e.points), misc: e.misc, miscB: e.miscB, spell: id, i: e.i });
  }
  // Heart of the Wild in cat or bear: half its intellect percentage as the form's stamina or attack power (SAE l.1504–1517).
  const hotw = form ? FORM_PASSIVES[form]?.heartOfTheWild : undefined;
  if (hotw) {
    const talent = effects.find((e) => e.aura === A.MOD_TOTAL_STAT_PERCENTAGE && e.misc === 3 && spellOf(e.spell).icon === 240);
    if (talent) for (const e of spellOf(hotw).effects) if (AURA_EFFECTS.has(e.effect) && e.aura) effects.push({ aura: e.aura, amount: Math.trunc(talent.amount / 2), misc: e.misc, miscB: e.miscB, spell: hotw, i: e.i });
  }
  const of = (aura: number) => effects.filter((e) => e.aura === aura);
  const sum = (aura: number, when: (e: { misc: number; miscB: number }) => boolean = () => true) => of(aura).filter(when).reduce((a, e) => a + e.amount, 0);
  const product = (aura: number, when: (e: { misc: number }) => boolean = () => true) => of(aura).filter(when).reduce((a, e) => a * (1 + e.amount / 100), 1);

  // ---- stats (Unit::GetTotalStatValue; items to BASE_VALUE, P l.6868–6892) ----
  const statMods = STAT_NAMES.map(() => new Mod());
  for (const b of statBonuses) { const i = ITEM_STAT[b.type]; if (i !== undefined) { if (b.enchant) statMods[i]!.total += b.value; else statMods[i]!.base += b.value; } }
  for (let i = 0; i < 5; i++) {
    const m = statMods[i]!;
    // MOD_STAT: TOTAL_VALUE, misc −1 all (SAE l.4225); MOD_PERCENT_STAT: BASE_PCT (l.4257); MOD_TOTAL_STAT_PERCENTAGE: TOTAL_PCT (l.4366).
    m.total += sum(A.MOD_STAT, (e) => e.misc < 0 || e.misc === i);
    m.basePct *= product(A.MOD_PERCENT_STAT, (e) => e.misc === -1 || e.misc === i);
    m.totalPct *= product(A.MOD_TOTAL_STAT_PERCENTAGE, (e) => e.misc === -1 || e.misc === i);
  }
  const create = klass.stats.map((v, i) => v + raceStats[i]!);
  const stats = statMods.map((m, i) => Math.trunc(((create[i]! + m.base) * m.basePct + m.total) * m.totalPct));
  const baseStat = (i: number) => create[i]! * statMods[i]!.basePct;

  // ---- ratings ----
  const ratings = new Array<number>(32).fill(0);
  for (const b of statBonuses) for (const cr of ITEM_RATINGS[b.type] ?? []) ratings[cr]! += b.value;
  for (const e of of(A.MOD_RATING)) for (let cr = 0; cr < 32; cr++) if (e.misc & (1 << cr)) ratings[cr]! += e.amount;
  for (const e of of(A.MOD_RATING_FROM_STAT)) for (let cr = 0; cr < 32; cr++) if (e.misc & (1 << cr)) ratings[cr]! += Math.trunc(pct(stats[e.miscB]!, e.amount));
  /** Player::GetRatingBonusValue (P l.5387): rating × the class scalar / gtCombatRatings at level 80. */
  const bonus = (cr: number) => ratings[cr]! * (D.gt.ratingScalar[klass.id]![cr]! / D.gt.combatRatings[cr]!);

  // ---- health and mana (SS l.293–339) ----
  const health = new Mod();
  health.base += bonusOf(1);
  health.total += sum(A.MOD_INCREASE_HEALTH);
  health.totalPct *= product(A.MOD_INCREASE_HEALTH_PERCENT);
  const stamina = stats[2]!, intellect = stats[3]!;
  const healthFromStamina = Math.min(stamina, 20) + Math.max(0, stamina - 20) * 10;
  const maxHealth = Math.trunc(((health.base + klass.hp) * health.basePct + health.total + healthFromStamina) * health.totalPct);
  const mana = new Mod();
  mana.base += bonusOf(2);
  mana.total += sum(A.MOD_INCREASE_ENERGY, (e) => e.misc === 0);
  mana.totalPct *= product(A.MOD_INCREASE_ENERGY_PERCENT, (e) => e.misc === 0);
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
    const own = item.armor - item.bonusArmor;
    if (item.cls === 4 && BASE_ARMOUR.has(item.subclass)) armorMod.base += own; else armorMod.total += own;
    armorMod.total += item.bonusArmor;
  }
  // An enchant's armour (type 4, school 0) is TOTAL_VALUE.
  armorMod.total += enchantEffects.filter((x) => x.type === 4 && x.arg === 0).reduce((a, x) => a + x.amount, 0);
  armorMod.basePct *= product(A.MOD_BASE_RESISTANCE_PCT, (e) => (e.misc & 1) !== 0);
  armorMod.total += sum(A.MOD_RESISTANCE, (e) => (e.misc & 1) !== 0);
  armorMod.totalPct *= product(A.MOD_RESISTANCE_PCT, (e) => (e.misc & 1) !== 0);
  const armor = Math.trunc((armorMod.base * armorMod.basePct + stats[1]! * 2 + armorMod.total) * armorMod.totalPct);

  // ---- attack power (SS l.347–538) ----
  const level = D.level, [str, agi] = [stats[0]!, stats[1]!];
  const meleeBase = cls === "paladin" || cls === "deathknight" || cls === "warrior" ? level * 3 + str * 2 - 20
    : cls === "hunter" || cls === "shaman" || cls === "rogue" ? level * 2 + str + agi - 20
    : cls === "druid" ? (form === 1 ? str * 2 + agi - 20 : form === 5 || form === 8 || form === 31 ? str * 2 - 20 : str * 2 - 20)
    : str - 10;
  const rangedBase = cls === "hunter" ? level * 2 + agi - 10 : cls === "rogue" || cls === "warrior" ? level + agi - 10
    : cls === "druid" && (form === 1 || form === 5 || form === 8) ? 0 : agi - 10;
  // [I] Predatory Strikes' level and weapon share for a druid in a feral form (the dummy aura of icon 1563) is not added yet.
  const itemAp = bonusOf(38);
  // UNIT_FIELD_ATTACK_POWER (BASE_VALUE × BASE_PCT) and _MODS (TOTAL_VALUE: auras and items, plus AP of a
  // stat or of armour), as whole numbers; the total is their sum × TOTAL_PCT (GetTotalAttackPowerValue).
  const apMod = sum(A.MOD_ATTACK_POWER) + itemAp
    + of(A.MOD_ATTACK_POWER_OF_STAT_PERCENT).reduce((a, e) => a + pct(stats[e.misc]!, e.amount), 0)
    + of(A.MOD_ATTACK_POWER_OF_ARMOR).reduce((a, e) => a + Math.trunc(armor / e.amount), 0);
  const meleePct = product(A.MOD_ATTACK_POWER_PCT);
  const attackPowerFields = { base: Math.trunc(meleeBase), mods: Math.trunc(apMod), multiplier: meleePct - 1 };
  const attackPower = Math.trunc((attackPowerFields.base + attackPowerFields.mods) * meleePct);
  const rapMod = sum(A.MOD_RANGED_ATTACK_POWER) + itemAp + of(A.MOD_RANGED_ATTACK_POWER_OF_STAT_PERCENT).reduce((a, e) => a + pct(stats[e.misc]!, e.amount), 0);
  const rangedPct = product(A.MOD_RANGED_ATTACK_POWER_PCT);
  const rangedAttackPowerFields = { base: Math.trunc(rangedBase), mods: Math.trunc(rapMod), multiplier: rangedPct - 1 };
  const rangedAttackPower = Math.trunc((rangedAttackPowerFields.base + rangedAttackPowerFields.mods) * rangedPct);

  // ---- spell power (Unit::SpellBaseDamageBonusDone, Unit.cpp l.8847; healing l.9614) ----
  const itemSpellPower = bonusOf(45);
  const ALL_MAGIC = 126;
  const spellPower = Math.trunc(itemSpellPower + sum(A.MOD_DAMAGE_DONE, (e) => (e.misc & ALL_MAGIC) !== 0)
    + of(A.MOD_SPELL_DAMAGE_OF_STAT_PERCENT).filter((e) => e.misc & ALL_MAGIC).reduce((a, e) => a + Math.trunc(pct(stats[e.miscB]!, e.amount)), 0)
    + Math.trunc(pct(attackPower, sum(A.MOD_SPELL_DAMAGE_OF_ATTACK_POWER, (e) => (e.misc & ALL_MAGIC) !== 0))));
  const healingPower = Math.trunc(itemSpellPower + sum(A.MOD_HEALING_DONE)
    + of(A.MOD_SPELL_HEALING_OF_STAT_PERCENT).reduce((a, e) => a + Math.trunc(pct(stats[e.misc]!, e.amount)), 0)
    + Math.trunc(pct(attackPower, sum(A.MOD_SPELL_HEALING_OF_ATTACK_POWER))));

  // ---- crit (P l.5284, l.5354; SS l.658–725, l.840–863) ----
  const meleeCritFromAgi = (D.gt.meleeCritBase[klass.id]! + agi * D.gt.meleeCrit[klass.id]!) * 100;
  const weaponCrit = sum(A.MOD_WEAPON_CRIT_PERCENT) + sum(A.MOD_CRIT_PCT);
  const meleeCrit = Math.max(0, meleeCritFromAgi + weaponCrit + bonus(CR.CRIT_MELEE));
  // Without a ranged weapon the ranged weapon skill is 0 (Unit::GetWeaponSkillValue): 400 points short, −16 % (SS l.692).
  const RANGED_WEAPONS = new Set([15, 25, 26]); // INVTYPE_RANGED, _THROWN, _RANGEDRIGHT
  const rangedCrit = Math.max(0, meleeCritFromAgi + weaponCrit + bonus(CR.CRIT_RANGED) - (items.some((i) => RANGED_WEAPONS.has(i.inventoryType)) ? 0 : MAX_SKILL * 0.04));
  const spellCrit = (D.gt.spellCritBase[klass.id]! + intellect * D.gt.spellCrit[klass.id]!) * 100 + sum(A.MOD_SPELL_CRIT_CHANCE) + sum(A.MOD_CRIT_PCT)
    + sum(A.MOD_SPELL_CRIT_CHANCE_SCHOOL, (e) => (e.misc & 4) !== 0) /* fire, the school the sheet shows */ + bonus(CR.CRIT_SPELL);

  // ---- hit, haste, expertise (SS l.871–926) ----
  const meleeHit = sum(A.MOD_HIT_CHANCE) + bonus(CR.HIT_MELEE);
  const spellHit = sum(A.MOD_SPELL_HIT_CHANCE) + bonus(CR.HIT_SPELL);
  const meleeHaste = ((1 + bonus(CR.HASTE_MELEE) / 100) * product(A.MOD_MELEE_HASTE) * product(A.MOD_MELEE_RANGED_HASTE) - 1) * 100;
  const spellHaste = ((1 + bonus(CR.HASTE_SPELL) / 100) * product(A.HASTE_SPELLS) * product(A.MOD_CASTING_SPEED_NOT_STACK) - 1) * 100;
  const expertise = Math.max(0, Math.trunc(bonus(CR.EXPERTISE) + sum(A.MOD_EXPERTISE)));

  // ---- defence, dodge, parry, block (SS l.626–838) ----
  const defenseFromRating = Math.trunc(bonus(CR.DEFENSE));
  const defense = MAX_SKILL + sum(A.MOD_SKILL, (e) => e.misc === 95) + defenseFromRating;
  const skillDiff = (defense - defenseFromRating) - MAX_SKILL; // GetSkillValue(SKILL_DEFENSE) − max (the rating's part is "diminishing")
  const defenseDiminishing = defenseFromRating * 0.04;
  const k = DIMINISHING_K[classIndex]!;
  const missFromDefense = skillDiff * 0.04 + (defenseDiminishing * MISS_CAP / (defenseDiminishing + MISS_CAP * k));
  // Dodge from agility: the base agility's part does not diminish (P l.5299–5342).
  const ratio = D.gt.meleeCrit[klass.id]!;
  const baseAgi = baseStat(1);
  let dodgeDim = 100 * (agi - baseAgi) * ratio * CRIT_TO_DODGE[classIndex]!;
  let dodgeNon = 100 * (DODGE_BASE[classIndex]! + baseAgi * ratio * CRIT_TO_DODGE[classIndex]!);
  dodgeNon += skillDiff * 0.04 + sum(A.MOD_DODGE_PERCENT);
  dodgeDim += defenseDiminishing + bonus(CR.DODGE);
  const realDodge = Math.max(0, dodgeNon + dodgeDim * DODGE_CAP[classIndex]! / (dodgeDim + DODGE_CAP[classIndex]! * k));
  const dodge = Math.max(0, dodgeDim + dodgeNon);
  // [I] Who can parry (Player::CanParry: the Parry skill): the classes with a parry cap; a shaman only as
  // enhancement, to be checked against the reference server.
  const canParry = PARRY_CAP[classIndex]! > 0 && !(cls === "shaman" && role !== "melee");
  let realParry = 0, parry = 0;
  if (canParry) {
    const parryNon = 5 + skillDiff * 0.04 + sum(A.MOD_PARRY_PERCENT);
    const parryDim = bonus(CR.PARRY) + defenseDiminishing;
    realParry = Math.max(0, parryNon + parryDim * PARRY_CAP[classIndex]! / (parryDim + PARRY_CAP[classIndex]! * k));
    parry = Math.max(0, parryDim + parryNon);
  }
  // Blocking needs a shield (CanBlock): an off-hand of item class 4 (armour), subclass 6.
  const shield = items.find((i) => i.cls === 4 && i.subclass === 6);
  // UpdateBlockPercentage (SS l.633): the whole defence skill counts (GetDefenseSkillValue: skill and rating).
  const block = shield ? Math.max(0, 5 + (defense - MAX_SKILL) * 0.04 + sum(A.MOD_BLOCK_PERCENT) + bonus(CR.BLOCK)) : 0;
  let itemBlockValue = 0;
  for (const item of items) itemBlockValue += item.block;
  itemBlockValue += bonusOf(48);
  const blockValue = shield ? Math.trunc((itemBlockValue + sum(A.MOD_SHIELD_BLOCKVALUE) + str * 0.5 - 10) * product(A.MOD_SHIELD_BLOCKVALUE_PCT)) : 0;

  // ---- mana regeneration (SS l.939–971) ----
  const itemMp5 = bonusOf(43);
  const spiritRegen = Math.sqrt(intellect) * stats[4]! * D.gt.regenMPPerSpt[klass.id]! * product(A.MOD_POWER_REGEN_PERCENT, (e) => e.misc === 0);
  const flatMp5 = (sum(A.MOD_POWER_REGEN, (e) => e.misc === 0) + itemMp5) / 5
    + of(A.MOD_MANA_REGEN_FROM_STAT).reduce((a, e) => a + stats[e.misc]! * e.amount / 500, 0);
  const interrupt = Math.min(100, sum(A.MOD_MANA_REGEN_INTERRUPT));
  const mp5Casting = klass.mana > 0 ? (flatMp5 + pct(spiritRegen, interrupt)) * 5 : 0;
  const mp5Resting = klass.mana > 0 ? (flatMp5 + spiritRegen) * 5 : 0;

  return {
    cls, race, spec: def.spec, level, form, stats, maxHealth, maxMana, armor, attackPower, rangedAttackPower, attackPowerFields, rangedAttackPowerFields, spellPower, healingPower,
    meleeCrit, rangedCrit, spellCrit, meleeHit, spellHit, meleeHaste, spellHaste, expertise, defense, dodge, parry, block,
    realDodge, realParry, missFromDefense, blockValue, mp5Casting, mp5Resting, ratings, auras,
    auraEffects: effects.map(({ spell, i, aura, amount, misc, miscB }) => ({ spell, i, aura, amount, misc, miscB })), baseMana: klass.mana,
    resilience: bonus(15),
    attackerMeleeHit: sum(184),
    physicalTaken: product(A.MOD_DAMAGE_PERCENT_TAKEN, (e) => (e.misc & 1) !== 0),
    magicTaken: product(A.MOD_DAMAGE_PERCENT_TAKEN, (e) => (e.misc & 126) !== 0),
  };
}

export { CLASS_IDS };
