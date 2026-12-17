// Rage, a warrior's power (POWER_RAGE 1; the manual warriors, 11 Dec 2026): its maximum 1000, 0 at the start, the 2 s decay out of combat,
// the reward from melee damage dealt and from damage taken (Unit::RewardRage U l.15748–15779), and its callers in Unit::DealDamage
// (U l.1124–1153, l.1291–1297) and DealMeleeDamage (U l.2092–2106). The value goes through runes.ts setRunicPower / modifyRunicPower with
// the power type RAGE: Unit::SetPower and ModifyPower are the same for every power.

import type { Unit, World } from "../types.ts";
import { POWER } from "./data.ts";
import { auraSum } from "./mods.ts";
import { modifyRunicPower } from "./runes.ts";
import { casterState } from "./state.ts";
import { attackSpeedOf } from "./swing.ts";
import type { AttackType } from "./melee.ts";

const f = Math.fround;
/** RATE_POWER_RAGE_INCOME (Rate.Rage.Gain, worldserver.conf.dist: 1). */
const RAGE_INCOME = 1;
/** SPELL_AURA_MOD_RAGE_FROM_DAMAGE_DEALT (SpellAuraDefines.h l.276: 213; 223 is RAID_PROC_FROM_CHARGE, l.286). Fury holds none; Arms' Endless Rage 29623 does. */
const MOD_RAGE_FROM_DAMAGE_DEALT = 213;
/** Berserker Rage (U l.15771: HasAura(18499)). */
const BERSERKER_RAGE = 18499;

/** Whether the unit's active power is rage (Unit::HasActivePowerType(POWER_RAGE)): a runner whose state says so. */
export const usesRage = (unit: Unit): boolean => casterState(unit)?.powerType === POWER.RAGE;

/**
 * Unit::RewardRage (U l.15748–15779), in float: the rage conversion 0.0091107836 × L² + 3.225598133 × L + 4.2652911, + 13.27 × (L − 70)
 * above level 70; the attacker's (damage / conversion × 7.5 + the weapon speed hit factor) / 2, at most twice the first part, AddPct of
 * MOD_RAGE_FROM_DAMAGE_DEALT; the victim's damage / conversion × 2.5, × 3 with Berserker Rage; × the income rate; ModifyPower(RAGE,
 * uint32(rage × 10)) with its SMSG_POWER_UPDATE.
 */
export function rewardRage(world: World, unit: Unit, damage: number, weaponSpeedHitFactor: number, attacker: boolean): void {
  if (!usesRage(unit) || !unit.alive) return;
  const level = unit.level;
  let conversion = f(f(f(f(f(0.0091107836) * level) * level) + f(f(3.225598133) * level)) + f(4.2652911));
  if (level > 70) conversion = f(conversion + f(f(13.27) * (level - 70)));
  let add: number;
  if (attacker) {
    const fromDealt = f(f(damage / conversion) * f(7.5));
    add = f(f(fromDealt + weaponSpeedHitFactor) / f(2));
    add = Math.min(add, f(fromDealt * f(2)));
    const pct = auraSum(unit, MOD_RAGE_FROM_DAMAGE_DEALT);
    if (pct) add = f(add + f(f(add * pct) / 100));
  } else {
    add = f(f(damage / conversion) * f(2.5));
    if (unit.auras.some((a) => a.spell === BERSERKER_RAGE)) add = f(add * f(3));
  }
  add = f(add * RAGE_INCOME);
  modifyRunicPower(world, unit, Math.trunc(f(add * 10)), true, POWER.RAGE);
}

/**
 * Unit::GetRageWeaponSpeedHitFactor (Unit.h l.929–932): uint32(GetAttackTime / 1000 × 3.5) for the main hand, × 1.75 for the off hand.
 * GetAttackTime (Unit.h l.923–926) is UNIT_FIELD_BASEATTACKTIME / m_modAttackSpeedPct, a uint32: the weapon's time without the haste
 * (swing.ts attackSpeedOf scales both alike).
 */
export function rageWeaponSpeedHitFactor(unit: Unit, hand: AttackType): number {
  if (hand !== 0 && hand !== 1) throw new Error(`${unit.name}: rage from a ranged attack is not built`);
  const { field, pct } = attackSpeedOf(unit, hand);
  const time = Math.trunc(f(field / pct));
  return Math.trunc(f(f(time / f(1000)) * (hand === 0 ? f(3.5) : f(1.75))));
}

/**
 * The white swing's rage for a rage user (U l.1124–1141, l.1144–1154, l.2092–2106):
 * - a swing that lands (DealDamage with DIRECT_DAMAGE): the damage plus the absorbed part, with the hit factor, × 2 on a crit;
 * - fully absorbed (no damage): the absorbed part again with no hit factor (l.1152–1153);
 * - dodged, parried or fully blocked: the swing's clean damage (what it would have dealt) with the hit factor (l.2092–2106).
 */
export function swingRage(world: World, attacker: Unit, hand: AttackType, r: { outcome: string; damage: number; absorbed?: number; fullBlock: boolean; clean?: number }): void {
  if (!usesRage(attacker)) return;
  if (r.outcome === "miss") return;
  const factor = rageWeaponSpeedHitFactor(attacker, hand);
  if (r.outcome === "dodge" || r.outcome === "parry") { rewardRage(world, attacker, r.clean ?? 0, factor, true); return; }
  const absorbed = r.absorbed ?? 0;
  rewardRage(world, attacker, r.damage + absorbed, r.outcome === "crit" ? factor * 2 : factor, true);
  if (r.damage === 0 && absorbed > 0) rewardRage(world, attacker, absorbed, 0, true);
  if (r.fullBlock) rewardRage(world, attacker, r.clean ?? 0, factor, true);
}

/**
 * The victim's rage from damage taken (U l.1291–1297: the damage plus the absorbed part, from another unit) and from damage fully absorbed
 * (l.1146–1151), at DealDamage.
 */
export function takenRage(world: World, source: Unit, victim: Unit, damage: number, absorbed: number): void {
  if (source === victim || !usesRage(victim)) return;
  if (damage > 0) rewardRage(world, victim, damage + absorbed, 0, false);
  else if (absorbed > 0) rewardRage(world, victim, absorbed, 0, false);
}
