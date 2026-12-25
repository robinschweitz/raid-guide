// A runner's held auras that move its sheet in the fight (stage S6a Task 2, docs/superpowers/specs/2026-12-05-prot-paladin-s6-design.md):
// AzerothCore's handlers recompute the very numbers the sheet computes, so the sheet is made again with the held effects as one more
// input (sheet.ts CharacterInput.held), by received.ts's path: the maximum health and mana moved, the swing timers rescaled.
// - MOD_STAT of strength, agility, intellect or spirit: HandleAuraModStat (SAE l.4225–4255) → UpdateStats (SS l.97–119) and its
//   updates (attack power SS l.335–420, block value SS l.539–542, spell power through MOD_SPELL_DAMAGE_OF_STAT_PERCENT U l.8865);
//   stamina stays stamina.ts's (its own maximum-health path, S2c1 Task 8); all stats at once (misc −1) is not built;
// - MOD_BLOCK_PERCENT 51 → UpdateBlockPercentage (SS l.633–656); MOD_DODGE_PERCENT 49 → UpdateDodgePercentage (SS l.799–837);
//   MOD_PARRY_PERCENT 47 → UpdateParryPercentage (SS l.753–797);
// - MOD_SHIELD_BLOCKVALUE 158 and _PCT 150 → UpdateShieldBlockValue (SS l.539–542);
// - MOD_INCREASE_ENERGY_PERCENT 132 of mana (misc POWER_MANA; Hymn of Hope's 64904, S7a2 Task 7): HandleAuraModIncreaseEnergyPercent
//   (SAE l.4554–4580) → the mana's TOTAL_PCT → UpdateMaxPower; the sheet's maxMana reads it, refreshHeld sets the maximum and cuts the
//   mana to a lower one (SetMaxPower U l.12183–12184; a raised maximum leaves the mana as it is);
// - MOD_RESISTANCE 22 of armour (misc SPELL_SCHOOL_MASK_NORMAL 1; Inner Fire 48168 held on a runner, S7a2 Task 10): HandleAuraModResistance
//   (SAE l.4127–4143) → UNIT_MOD_ARMOR's TOTAL_VALUE → UpdateArmor; the sheet's armour reads it. Another school is refused (cast.ts
//   checkEffects);
// - MOD_RESISTANCE_PCT 101 of armour (misc 1; Unbreakable Armor 51271, S12a2 Task 1): HandleModResistancePercent (SAE l.4166–4186) →
//   UNIT_MOD_ARMOR's TOTAL_PCT → UpdateArmor; the sheet's armour reads it (and the attack power from armour). Another school is refused
//   (cast.ts checkEffects);
// - MOD_TOTAL_STAT_PERCENTAGE 137 of one stat other than stamina (Unbreakable Armor, Unholy Strength 53365): HandleModTotalPercentStat
//   (SAE l.4366–4400) → the stat's TOTAL_PCT → UpdateStatBuffMod; stamina and all stats are refused (cast.ts checkEffects).
// melee.ts armorOf reads the folded armour from the sheet (S12a2 Task 1).
// - MOD_RANGED_ATTACK_POWER 124 (Aspect of the Dragonhawk 61847 held on a runner hunter, S8a1 Task 10): HandleAuraModRangedAttackPower
//   (SAE l.4932–4943) → UNIT_MOD_ATTACK_POWER_RANGED's TOTAL_VALUE → UpdateAttackPowerAndDamage(true) (SS l.335–420); the sheet's ranged
//   attack power and the ranged weapon's damage read it;
// - MOD_ATTACK_POWER 99, MOD_ATTACK_POWER_PCT 166, MOD_RANGED_ATTACK_POWER_PCT 167 (the wolf's Furious Howl 64495 and Call of the Wild 53434
//   on its owner, S8a2 Task 7): HandleAuraModAttackPower (SAE l.4922–4930), HandleAuraModAttackPowerPercent (l.4945–4960) and
//   HandleAuraModRangedAttackPowerPercent (l.4962–4977) → UNIT_MOD_ATTACK_POWER(_RANGED)'s TOTAL_VALUE / TOTAL_PCT →
//   UpdateAttackPowerAndDamage (SS l.335–420); the sheet's attack powers and the weapons' damage read them;
// - MOD_DAMAGE_PERCENT_DONE 79 with the physical school (Advantage 70657, S12a2 Task 7; Aspect of the Viper's −50, S8a1 Task 10):
//   HandleModDamagePercentDone (SAE l.5037–5061) → UpdateAllDamagePctDoneMods → each weapon's UNIT_MOD_DAMAGE_* TOTAL_PCT
//   (UpdateDamagePctDoneMods U l.11808–11844, the item filter as sheet.ts reads it) → UpdateDamagePhysical; the sheet's weapons' totalPct
//   (the hands' and the ranged one's) read it. Its other schools stay read at use, where every held aura is (damage.ts pctDone,
//   SpellPctDamageModsDone; melee.ts meleeDamageDone); MeleeDamageBonusDone skips the physical school (U l.10024), so the physical part
//   counts once, in the weapons.
// - MOD_RATING 189 of crit (misc bits 8–10) and haste (17–19) (Deathbringer's Will's 71491, 71492, S12a2 Task 10): HandleModRating
//   (SAE l.4887–4905) → Player::ApplyRatingMod (P l.5448–5477: the haste ratings move the attack and cast times) → UpdateRating
//   (the crit percentages); the sheet's ratings read them, its weapons' speed and its crit with them.
// - MOD_EXPERTISE 240 (Seal of Vengeance 31801's effect 1, the Retribution Paladin, 11 Dec 2026): HandleAuraModExpertise (SAE l.4428–4440) →
//   UpdateExpertise (SS l.895–925); the sheet's expertise of each hand reads it (its item class filter as for a passive).
// - MOD_DAMAGE_DONE 13 of the physical school alone (misc 1; Tiger's Fury 50213, the Feral Druid, 11 Dec 2026): HandleModDamageDone
//   (SAE l.4988–5035) → UpdateDamageDoneMods (U l.11772–11800) → each weapon's UNIT_MOD_DAMAGE_* TOTAL_VALUE → UpdateDamagePhysical; the
//   sheet's weapons' totalValue reads it. One with a magic school stays read at use (damage.ts spellPowerShare), never folded.
// - MOD_SHAPESHIFT 36 of FORM_GHOSTWOLF 16 (Ghost Wolf 2645, the shamans' charm fast-run slot, 17 Dec 2026; cast.ts checkEffects refuses
//   another form): HandleAuraModShapeshift (SAE l.2009–2290) → SetShapeshiftForm (l.2157; at the removal FORM_NONE without another shapeshift,
//   l.2175–2177), HandleShapeshiftBoosts (l.1368–1650: 67116, specs.ts FORM_PASSIVES; the stance-bound passives, sheet.ts `fits`) and
//   InitDataForForm (P l.10773–10818); the sheet's form reads it (sheet.ts), so CheckShapeshift (castable.ts) and the form passives follow.
//   At the removal, the holder's own auras that IsRemovedOnShapeLost (SA l.1158–1161) would take (SAE l.1641–1650) and a next-swing spell
//   CheckShapeshift would cancel (l.1652–1655) are not built (heldFormRemoved): no shaman holds one. FORM_SPIRITOFREDEMPTION 32 (27827,
//   spells/spiritOfRedemption.ts, 17 Dec 2026) the same way; its boosts 27792 and 27795 are runner auras that module casts and removes.
// - MOD_ATTACK_POWER_OF_STAT_PERCENT 268 and MOD_RANGED_ATTACK_POWER_OF_STAT_PERCENT 212 (Expose Weakness 34501, the Survival Hunter, 17 Dec
//   2026): HandleAuraModAttackPowerOfStatPercent (SAE l.4994–5009) and HandleAuraModRangedAttackPowerOfStatPercent (l.4982–4992) →
//   UpdateAttackPowerAndDamage (SS l.335–420: the percent of the misc stat); the sheet's attack powers and the weapons' damage read them.
// - MOD_BASE_RESISTANCE_PCT 142 of armour (misc 1; Metamorphosis 47241's +600 %, the Demonology Warlock, 17 Dec 2026):
//   HandleAuraModBaseResistancePCT (SAE l.4145–4164) → UNIT_MOD_ARMOR's BASE_PCT → UpdateArmor (SS l.269–295); the sheet's armour reads it
//   (sheet.ts armorMod.basePct). Another school is refused (cast.ts checkEffects).
// - MOD_INCREASE_HEALTH_PERCENT 133 (the ICC zone buff, src/engine/iccBuff.ts, 17 Dec 2026): HandleAuraModIncreaseHealthPercent
//   (SAE l.4583–4605) → UNIT_MOD_HEALTH's TOTAL_PCT → UpdateMaxHealth; the sheet's maximum health (healthParts.totalPct) reads it. Unlike
//   the other folds, its holder keeps its health percent (l.4590–4604: GetHealthPct before, then SetHealth(CalculatePct(the new maximum,
//   that percent)) when alive and the result is not 0): spells/stamina.ts keepHealthPct.
// The avoidance ratings (defence, dodge, parry, block) stay avoidance.ts's read-time fold (S2c1): its numbers are those of the same sheet.
// A spell's own crit or haste that a test changed on a sheet (tests/priest-helpers.ts alwaysCrit's spell crit) stays as it set it.

import type { Aura, Unit, World } from "../types.ts";
import { sheetMemo, type CharacterInput, type Sheet } from "./sheet.ts";
import { FORM_PASSIVES } from "./specs.ts";
import { AURA_EFFECTS, POWER, recordOf } from "../spells/data.ts";
import { AURA, heldAmount } from "../spells/mods.ts";
import { auraHooks } from "../spells/hooks.ts";
import { casterState } from "../spells/state.ts";
import { healthPct, keepHealthPct, maxHealthAfter } from "../spells/stamina.ts";
import { rescaleOnSheet } from "../spells/swing.ts";

/** STAT_STAMINA (SharedDefines.h). */
const STAT_STAMINA = 2;
/** The aura types held.ts folds. */
const HELD: ReadonlySet<number> = new Set([AURA.MOD_STAT, AURA.MOD_BLOCK_PERCENT, AURA.MOD_DODGE_PERCENT, AURA.MOD_PARRY_PERCENT, AURA.MOD_SHIELD_BLOCKVALUE, AURA.MOD_SHIELD_BLOCKVALUE_PCT,
  AURA.MOD_INCREASE_ENERGY_PERCENT, AURA.MOD_RESISTANCE, AURA.MOD_RESISTANCE_PCT, AURA.MOD_TOTAL_STAT_PERCENTAGE, AURA.MOD_RANGED_ATTACK_POWER,
  AURA.MOD_DAMAGE_PERCENT_DONE, AURA.MOD_RATING, AURA.MOD_ATTACK_POWER, AURA.MOD_ATTACK_POWER_PCT, AURA.MOD_RANGED_ATTACK_POWER_PCT, AURA.MOD_SPELL_DAMAGE_OF_STAT_PERCENT, AURA.MOD_SPELL_HEALING_OF_STAT_PERCENT,
  AURA.MOD_EXPERTISE, AURA.MOD_DAMAGE_DONE, AURA.MOD_SHAPESHIFT, AURA.MOD_INCREASE_HEALTH_PERCENT, AURA.MOD_ATTACK_POWER_OF_STAT_PERCENT,
  AURA.MOD_RANGED_ATTACK_POWER_OF_STAT_PERCENT, AURA.MOD_BASE_RESISTANCE_PCT]);
// MOD_DAMAGE_DONE with a magic school is not folded: damage.ts spellPowerShare adds a held aura's own at read time (Fel Armor's 180 counts once).
/**
 * Held auras that move the sheet through another aura's script, not by their own type (bit 0 marks them): Enrage 5229, whose holding
 * makes spell_dru_bear_form_passive's CalculateAmount take 48 / 59 off the bear form's armour (DRU l.124–147; spell_dru_enrage's
 * RecalculateBaseArmor, l.507–520). sheet.ts reads it from the held input.
 */
export const SCRIPT_HELD: ReadonlySet<number> = new Set([5229]);
/** CR_CRIT_MELEE 8, _RANGED 9, _SPELL 10, CR_HASTE_MELEE 17, _RANGED 18, _SPELL 19 (Unit.h l.232–255) as MOD_RATING's misc bits. */
const FOLDED_RATINGS = (0b111 << 8) | (0b111 << 17);

/** The sheet's numbers a held aura moves, which the sheet being replaced must hold as its input makes them. */
const SWAPPED = ["stats", "attackPower", "attackPowerFields", "spellPower", "healingPower", "block", "blockValue", "dodge", "parry", "realDodge", "realParry", "maxMana", "maxHealth", "armor",
  "rangedAttackPower", "rangedAttackPowerFields", "mainHand", "offHand", "ranged", "meleeCrit", "meleeHaste", "ratings"] as const;

/** The held effects of a runner aura (with `since`) that held.ts folds, as a bit mask by effect index. */
export function heldMask(aura: Aura): number {
  if (aura.since === undefined) return 0;
  if (SCRIPT_HELD.has(aura.spell)) return 1;
  let mask = 0;
  for (const e of recordOf(aura.spell)?.effects ?? []) {
    if (!AURA_EFFECTS.has(e.effect) || !HELD.has(e.aura)) continue;
    // Stamina is stamina.ts's; all stats (−1) is refused there. MOD_TOTAL_STAT_PERCENTAGE of stamina or all stats is refused
    // (cast.ts checkEffects) and never folded.
    if ((e.aura === AURA.MOD_STAT || e.aura === AURA.MOD_TOTAL_STAT_PERCENTAGE) && (e.misc === STAT_STAMINA || e.misc === -1)) continue;
    // MOD_DAMAGE_PERCENT_DONE: its physical part is the weapons' TOTAL_PCT (UpdateDamagePctDoneMods U l.11808–11844); without the physical
    // school it moves no weapon and stays the done mods' reading (damage.ts pctDone, melee.ts meleeDamageDone), which read held auras already.
    if (e.aura === AURA.MOD_DAMAGE_PERCENT_DONE && (e.misc & 1) === 0) continue;
    // MOD_DAMAGE_DONE: of the physical school alone (the weapons' TOTAL_VALUE); with a magic school it stays read at use.
    if (e.aura === AURA.MOD_DAMAGE_DONE && e.misc !== 1) continue;
    // MOD_BASE_RESISTANCE_PCT: of armour alone (misc 1; cast.ts checkEffects refuses another school).
    if (e.aura === AURA.MOD_BASE_RESISTANCE_PCT && e.misc !== 1) continue;
    // MOD_RATING: crit and haste only (the avoidance ratings stay avoidance.ts's read-time fold; cast.ts refuses a mix).
    if (e.aura === AURA.MOD_RATING && (e.misc & ~FOLDED_RATINGS) !== 0) continue;
    mask |= 1 << e.i;
  }
  return mask;
}

/** The unit's held input now: each runner aura with held effects, by spell then source, with its held amounts. Exported for S12b's
 *  view (tests/parity-dk-view.ts): the held fold of a capture's player at a packet. */
export function heldInput(unit: Unit): NonNullable<CharacterInput["held"]> {
  return unit.auras.filter((a) => heldMask(a) !== 0).sort((a, b) => a.spell - b.spell || a.source - b.source).map((a) => {
    const mask = heldMask(a), amounts: Record<number, number> = {};
    for (const e of recordOf(a.spell)!.effects) if (mask & (1 << e.i)) amounts[e.i] = heldAmount(a, e);
    return { spell: a.spell, mask, amounts };
  });
}

/**
 * The sheet made from `input` in place of `before`, keeping what a view or a test changed on `before` (its fields that are not its own
 * input's: a lab's `keep` filter of the candidate list, tests/paladin-helpers.ts palSheet; tests/priest-helpers.ts alwaysCrit's spell crit):
 * - a change to a number held moves (SWAPPED) would be lost: an error;
 * - the candidate list is the new sheet's, filtered as `before`'s (held never adds a candidate; a runner's sheet drops its held self buffs,
 *   runner.ts enableCaster);
 * - the other changed fields stay as `before` has them (S7a2 Task 10: a runner priest's held Inner Fire refreshes a test's changed sheet).
 * An unchanged sheet (its input's own) gives the new one as it is.
 */
export function remadeSheet(name: string, before: Sheet, input: CharacterInput): Sheet {
  const made = sheetMemo(input), own = sheetMemo(before.input);
  if (before === own) return made;
  for (const k of SWAPPED) if (JSON.stringify(own[k]) !== JSON.stringify(before[k])) throw new Error(`${name}: its sheet's ${k} is not its input's: a held aura cannot be folded into it`);
  const kept: Record<string, unknown> = {};
  for (const k of Object.keys(before) as (keyof Sheet)[])
    if (k !== "auras" && before[k] !== own[k] && JSON.stringify(before[k]) !== JSON.stringify(own[k])) kept[k] = before[k];
  // A restored world's sheet is an equal copy (world.ts snapshot, restore): only a sheet with other passives than its input's keeps its filter.
  const same = JSON.stringify(before.auras) === JSON.stringify(own.auras);
  if (same && !Object.keys(kept).length) return made;
  return Object.freeze({ ...made, ...kept, auras: same ? made.auras : made.auras.filter((id) => before.auras.includes(id)) });
}

/**
 * The sheet made again with the unit's held auras now, as received.ts's setReceived swaps it: the maximum health moved
 * (maxHealthAfter), the health cut to a lower maximum (SetMaxHealth U l.12103–12104); the swing timers rescaled (rescaleOnSheet); a
 * mana unit's maximum mana set, its mana cut to a lower one (SetMaxPower U l.12183–12184). Errors: a held aura the sheet holds as a
 * passive (it would count twice).
 */
export function refreshHeld(_world: World, unit: Unit, at: number): void {
  // A pet's sheet folds its held auras itself (character/petSheet.ts refreshPetSheet, S8a2).
  if (!unit.sheet || !casterState(unit) || unit.kind === "pet") return;
  const before = unit.sheet;
  for (const a of unit.auras) if (heldMask(a) && before.auras.includes(a.spell)) throw new Error(`${unit.name}: aura ${a.spell} is a sheet passive and a held aura at once: it would count twice`);
  const held = heldInput(unit);
  const { held: _h, ...base } = before.input;
  const after = remadeSheet(unit.name, before, held.length ? { ...base, held } : base);
  if (after === before) return;
  // A held form's passives (specs.ts FORM_PASSIVES: Ghost Wolf's 67116) are candidates `before` lacked: a changed sheet's filter (remadeSheet)
  // would drop them, which is an error, not a form without its boosts.
  if (unit.auras.some(isHeldForm)) for (const id of FORM_PASSIVES[after.form]?.spells ?? [])
    if (!after.auras.includes(id)) throw new Error(`${unit.name}: the held form ${after.form}'s passive ${id} is not on its sheet (a changed sheet's candidate filter, remadeSheet)`);
  unit.maxHp = maxHealthAfter(unit, before, after);
  if (unit.hp > unit.maxHp) unit.hp = unit.maxHp;
  rescaleOnSheet(unit, () => { unit.sheet = after; }, at);
  // A mana user's maximum follows the sheet's mana; runic power and rage keep theirs (the warriors, 11 Dec 2026).
  if (casterState(unit)?.powerType === POWER.MANA && unit.maxPower !== undefined) {
    unit.maxPower = after.maxMana;
    if ((unit.power ?? 0) > unit.maxPower) unit.power = unit.maxPower;
  }
}

/** SPELL_ATTR0_NOT_SHAPESHIFTED 0x10000 (SD l.386), SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED 0x80000 (SD l.463). */
const NOT_SHAPESHIFTED = 0x00010000, ALLOW_WHILE_NOT_SHAPESHIFTED = 0x00080000;
/** SPELL_ATTR0_PASSIVE 0x40 (SD l.376); the stance mask of no form, 1 << −1 masked to 31 (SAE l.1641). */
const PASSIVE = 0x40, NO_STANCE = 0x80000000;
/** Whether the runner aura holds a MOD_SHAPESHIFT effect that held.ts folds (heldMask). */
const isHeldForm = (aura: Aura): boolean => {
  const mask = heldMask(aura);
  return mask !== 0 && (recordOf(aura.spell)?.effects ?? []).some((e) => (mask & (1 << e.i)) !== 0 && e.aura === AURA.MOD_SHAPESHIFT);
};
/**
 * HandleShapeshiftBoosts at a held form's removal (SAE l.1611–1656), past its boosts (the sheet's form passives, refreshHeld): every aura on the
 * holder that Aura::IsRemovedOnShapeLost (SA l.1158–1161: its caster the holder, Stances set, neither SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED
 * nor SPELL_ATTR0_NOT_SHAPESHIFTED) goes when its Stances miss the new stance or it is passive (l.1641–1650); the melee slot's spell that
 * CheckShapeshift refuses in the new form is cancelled (l.1652–1655). The new stance is none (sheet.ts refuses a held form beside another),
 * 1 << (0 − 1), which x86's SHL masks to bit 31 (stance.ts shapeLost): an aura whose Stances hold form 32 stays (Spirit of Redemption's heals,
 * 17 Dec 2026). A runner aura that would go, or a next-swing spell queued, is not built.
 */
function heldFormRemoved(unit: Unit): void {
  for (const a of unit.auras) {
    const r = recordOf(a.spell);
    if (a.source === unit.id && r && r.stances && !((r.attributesEx[1] ?? 0) & ALLOW_WHILE_NOT_SHAPESHIFTED) && !(r.attributes & NOT_SHAPESHIFTED)
      && ((r.stances & NO_STANCE) === 0 || r.attributes & PASSIVE))
      throw new Error(`${unit.name}: aura ${a.spell} would go with the held form (IsRemovedOnShapeLost SA l.1158–1161, SAE l.1641–1650): not built`);
  }
  if (casterState(unit)?.melee.next) throw new Error(`${unit.name}: a next-swing spell at a held form's end (SAE l.1652–1655) is not built`);
}

/** Whether the held aura's folded effects hold a MOD_INCREASE_HEALTH_PERCENT (HandleAuraModIncreaseHealthPercent keeps the health percent). */
const movesHealthPct = (aura: Aura): boolean => {
  const mask = heldMask(aura);
  return mask !== 0 && (recordOf(aura.spell)?.effects ?? []).some((e) => (mask & (1 << e.i)) !== 0 && e.aura === AURA.MOD_INCREASE_HEALTH_PERCENT);
};

auraHooks.on((world, unit, aura, applied, at) => {
  if (!heldMask(aura)) return;
  if (!applied && isHeldForm(aura)) heldFormRemoved(unit);
  // HandleAuraModIncreaseHealthPercent keeps a runner's health percent (a pet's: character/petSheet.ts's listener).
  const percent = movesHealthPct(aura) && unit.kind !== "pet" && unit.sheet && casterState(unit) ? healthPct(unit) : null;
  refreshHeld(world, unit, at);
  if (percent !== null) keepHealthPct(unit, percent);
});
auraHooks.onRestack((world, unit, aura, _before, at) => { if (heldMask(aura)) refreshHeld(world, unit, at); });
