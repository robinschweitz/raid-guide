// A stamina aura held in the fight (S2c1 Task 8): Invigorated 71575, the ICC 10 tank trinket 71576's proc (PROC_TRIGGER_SPELL on
// TAKEN_MELEE_AUTO_ATTACK | TAKEN_SPELL_MELEE_DMG_CLASS, chance 60; MOD_STAT of stamina +24, 10 s, 10 stacks).
// - HandleAuraModStat (SAE l.4225–4255): HandleStatFlatModifier(UNIT_MOD_STAT_STAMINA, TOTAL_VALUE, amount) (U l.11619–11642), then
//   UpdateStatBuffMod;
// - Player::UpdateStats(STAT_STAMINA) (SS l.97–119): SetStat(int32(GetTotalStatValue)), then UpdateMaxHealth (SS l.313–324) with
//   GetHealthBonusFromStamina (SS l.293–301);
// - Unit::SetMaxHealth (U l.12069–12105): the health stays, cut to a lower maximum (l.12103–12104).
// The sheet's parts are its doubles (sheet.ts staminaParts, healthParts); the parity replay checks them against the NPC capture's
// health (tests/parity-dk-view.ts DkView.maxHealthAt).

import type { Aura, Unit, World } from "../types.ts";
import type { Sheet } from "../character/sheet.ts";
import { AURA_EFFECTS, recordOf } from "./data.ts";
import { AURA } from "./mods.ts";
import { auraHooks } from "./hooks.ts";

/** STAT_STAMINA (SharedDefines.h): MOD_STAT's misc for stamina. */
const STAT_STAMINA = 2;

/**
 * The maximum health with `extra` stamina of TOTAL_VALUE held in the fight (HandleAuraModStat SAE l.4225 → UpdateMaxHealth SS l.313)
 * and `extraHealth` of UNIT_MOD_HEALTH TOTAL_VALUE (MOD_INCREASE_HEALTH, Vampiric Blood's, HandleAuraModIncreaseHealth SAE l.4484).
 * maxHealthWith(sheet, 0) is sheet.maxHealth.
 */
export function maxHealthWith(sheet: Sheet, extra: number, extraHealth = 0): number {
  const s = sheet.staminaParts, h = sheet.healthParts;
  const stamina = Math.trunc(((s.create + s.base) * s.basePct + s.total + extra) * s.totalPct);
  const fromStamina = Math.min(stamina, 20) + Math.max(0, stamina - 20) * 10; // GetHealthBonusFromStamina SS l.293–301
  return Math.trunc(((h.base + h.classHp) * h.basePct + h.total + extraHealth + fromStamina) * h.totalPct);
}

/** A runner aura's MOD_STAT effects (with `since`; a sheet's passive is in the sheet). */
const modStats = (aura: Aura) => aura.since === undefined ? [] : (recordOf(aura.spell)?.effects ?? []).filter((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_STAT);

/** The stamina the unit's runner auras hold (their MOD_STAT of stamina, each effect's amount: its base times the stacks, SAE l.580). */
export function heldStamina(unit: Unit, amountsOf: (a: Aura) => Readonly<Record<number, number>> | undefined = (a) => a.amounts): number {
  let sum = 0;
  for (const a of unit.auras) for (const e of modStats(a)) if (e.misc === STAT_STAMINA) sum += amountsOf(a)?.[e.i] ?? 0;
  return sum;
}

/**
 * The maximum health's other fight parts on the unit: its runner auras' MOD_INCREASE_HEALTH amounts (UNIT_MOD_HEALTH TOTAL_VALUE)
 * and a boss module's modelled `health` (combat.ts removeAuraEntry takes it back).
 */
function heldHealth(unit: Unit): number {
  let sum = 0;
  for (const a of unit.auras) {
    if (a.since === undefined) { sum += a.health ?? 0; continue; }
    for (const e of recordOf(a.spell)?.effects ?? []) if (AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_INCREASE_HEALTH) sum += a.amounts?.[e.i] ?? 0;
  }
  return sum;
}

/** GetHealthPct (Unit.h l.1124): 100.f × health / maximum, a float; 0 without a maximum. */
export const healthPct = (unit: Unit): number => (unit.maxHp ? Math.fround(Math.fround(100 * unit.hp) / unit.maxHp) : 0);

/**
 * HandleAuraModIncreaseHealthPercent's health (SAE l.4590–4604), after the maximum moved: a living holder's health becomes
 * CalculatePct(the new maximum, `percent`) (Util.h l.52–55: uint32(maximum × float(percent) / 100.0f)) unless that is 0; `percent` is
 * healthPct before the change (l.4591). character/held.ts (a runner) and character/petSheet.ts (a pet) call it.
 */
export function keepHealthPct(unit: Unit, percent: number): void {
  if (!unit.alive) return;
  const health = Math.trunc(Math.fround(Math.fround(unit.maxHp * percent) / 100));
  if (health) unit.hp = health;
}

/**
 * The maximum health a MOD_INCREASE_HEALTH effect of `amount` moves now (HandleAuraModIncreaseHealth SAE l.4484–4509: UNIT_MOD_HEALTH's
 * TOTAL_VALUE, then UpdateMaxHealth SS l.313–324, which multiplies the TOTAL_VALUE part by TOTAL_PCT): on a runner with a sheet, the
 * difference maxHealthWith gives with and without it (a held MOD_INCREASE_HEALTH_PERCENT, the ICC zone buff, is in the sheet's
 * healthParts.totalPct, character/held.ts); `held`: whether the aura is in the unit's list now (at the apply; at the removal it has left).
 * Elsewhere, and at a TOTAL_PCT of 1, the amount itself. Vampiric Blood with the ICC buff (17 Dec 2026).
 */
export function increaseHealthMax(unit: Unit, amount: number, held: boolean): number {
  if (!unit.sheet || unit.kind === "pet") return amount;
  const stamina = heldStamina(unit), other = heldHealth(unit);
  const withIt = held ? other : other + amount;
  return maxHealthWith(unit.sheet, stamina, withIt) - maxHealthWith(unit.sheet, stamina, withIt - amount);
}

/**
 * The checks of a MOD_STAT aura that comes, goes or restacks on `unit`: a sheet unit, stamina. Another single stat is
 * character/held.ts's (S6a Task 2: the sheet made again with it); all stats at once (misc −1) is not built, an error. So is a
 * stamina aura the sheet already holds as a passive (it would count twice).
 */
function staminaAura(unit: Unit, aura: Aura): boolean {
  // A pet's sheet folds its held stamina (character/petSheet.ts, S8a2).
  if (unit.kind === "pet") return false;
  const effects = modStats(aura);
  if (!effects.length) return false;
  for (const e of effects)
    if (e.misc === -1) throw new Error(`${unit.name}: aura ${aura.spell}: a held MOD_STAT of all stats is not built (spells/stamina.ts, character/held.ts)`);
  if (!effects.some((e) => e.misc === STAT_STAMINA)) return false;
  if (!unit.sheet) throw new Error(`${unit.name}: aura ${aura.spell}'s MOD_STAT of stamina on a unit without a sheet is not built`);
  if (unit.sheet.auras.includes(aura.spell)) throw new Error(`${unit.name}: aura ${aura.spell} is a sheet passive and a fight aura at once: its stamina would count twice`);
  return true;
}

/**
 * The maximum health from `before` to `stamina` held (UpdateMaxHealth SS l.313–324 with the sheet's parts and the other fight
 * parts, heldHealth): the unit's maximum moves by the difference the two give, so what else holds it (a boss module's modelled
 * health, a test's or the parity replay's server maximum) stays; the health is cut to it when above (SetMaxHealth
 * U l.12103–12104), and stays otherwise.
 */
function setMaxHealth(unit: Unit, before: number, stamina: number): void {
  const sheet = unit.sheet!, other = heldHealth(unit);
  unit.maxHp = Math.max(1, unit.maxHp + maxHealthWith(sheet, stamina, other) - maxHealthWith(sheet, before, other));
  if (unit.hp > unit.maxHp) unit.hp = unit.maxHp;
}

/**
 * The unit's maximum after its sheet changes from `before` to `after` (a received buff came or went, character/received.ts): the
 * difference the two sheets give with the unit's held stamina and other fight parts (heldStamina, heldHealth), so a module's modelled
 * health stays (as setMaxHealth does).
 */
export function maxHealthAfter(unit: Unit, before: Sheet, after: Sheet): number {
  const stamina = heldStamina(unit), other = heldHealth(unit);
  return Math.max(1, unit.maxHp + maxHealthWith(after, stamina, other) - maxHealthWith(before, stamina, other));
}

/**
 * A runner aura with MOD_STAT of stamina applied or removed on a sheet unit (auraHooks.changed, after the aura joined or left the
 * unit's list): the maximum from the sum of every held one; the health stays, cut to a lower maximum (U l.12069).
 */
export function updateHeldStamina(_world: World, unit: Unit, aura: Aura, applied: boolean): void {
  if (!staminaAura(unit, aura)) return;
  const now = heldStamina(unit);
  const own = modStats(aura).reduce((a, e) => a + (aura.amounts?.[e.i] ?? 0), 0);
  setMaxHealth(unit, applied ? now - own : now + own, now);
}

/**
 * Its stacks changed on a reapply (auraHooks.restacked): AuraEffect::ChangeAmount (SAE l.713–745) unapplies the effect with the old
 * amount (the maximum without it for that moment, the health cut to it) and applies it with the new one.
 */
export function restackHeldStamina(_world: World, unit: Unit, aura: Aura, before: Readonly<Record<number, number>>): void {
  if (!staminaAura(unit, aura)) return;
  const held = heldStamina(unit);
  const own = (amounts: Readonly<Record<number, number>> | undefined) => modStats(aura).reduce((a, e) => a + (amounts?.[e.i] ?? 0), 0);
  const without = held - own(aura.amounts);
  setMaxHealth(unit, without + own(before), without);
  setMaxHealth(unit, without, held);
}

auraHooks.on(updateHeldStamina);
auraHooks.onRestack(restackHeldStamina);
