// A runner caster's powers beside its active one (CasterState.kept; all classes goal, 17 Dec 2026, the druid's forms in the fight).
// AzerothCore keeps every power of a unit in a field of its own (UNIT_FIELD_POWER1 + power: Unit::SetPower U l.12107);
// the active power (UNIT_FIELD_BYTES_0 byte 3, Unit::setPowerType U l.6809–6854) is only which one the unit spends and shows. The runner
// keeps the active one in Unit.power and Unit.maxPower as before; a druid's other two (mana, energy) live here. U = Entities/Unit/Unit.cpp,
// P = Entities/Player/Player.cpp under .pb-build/src/server/game/.

import type { Unit } from "../types.ts";
import { POWER } from "./data.ts";
import { casterState, type CasterState } from "./state.ts";

/** GetCreatePowers(POWER_ENERGY) 100 and (POWER_RAGE) 1000 (U l.12187–12212): a player's maximum energy and rage. */
export const MAX_ENERGY = 100, MAX_RAGE = 1000;

/**
 * The kept powers a druid starts an attempt with (runner.ts enableCaster): every power full but her active one, as Player::InitStatsForLevel
 * leaves them (SetPower(POWER_MANA, max) and SetPower(POWER_ENERGY, max), P l.2547–2549); rage is not kept, since a form that makes rage
 * active sets it to 0 (setPowerType U l.6835–6837: only when the active power changes, which entering bear always does).
 */
export function initialKept(unit: Unit, powerType: number): NonNullable<CasterState["kept"]> {
  if (unit.cls !== "druid") throw new Error(`${unit.name}: kept powers beside the active one are a druid's only`);
  return {
    ...(powerType !== POWER.MANA ? { mana: { value: unit.sheet!.maxMana, fraction: 0 } } : {}),
    ...(powerType !== POWER.ENERGY ? { energy: { value: MAX_ENERGY, fraction: 0 } } : {}),
  };
}

/** Unit::GetPower(power) of a runner caster: the active power's value, a kept one's, else 0. */
export function powerOf(unit: Unit, power: number): number {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name}: its power ${power} off the runner is not built`);
  if (state.powerType === power) return unit.power ?? 0;
  return keptOf(state, power)?.value ?? 0;
}

/** Unit::GetMaxPower(power) of a runner caster: the active power's maximum; a kept power's (the sheet's mana, energy's 100); else 0. */
export function maxPowerOf(unit: Unit, power: number): number {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name}: its maximum power ${power} off the runner is not built`);
  if (state.powerType === power) return unit.maxPower ?? 0;
  if (!keptOf(state, power)) return 0;
  return power === POWER.MANA ? unit.sheet!.maxMana : MAX_ENERGY;
}

/** A kept power's slot, or undefined. */
export function keptOf(state: CasterState, power: number): { value: number; fraction: number } | undefined {
  if (power === POWER.MANA) return state.kept?.mana;
  if (power === POWER.ENERGY) return state.kept?.energy;
  return undefined;
}

/**
 * Unit::ModifyPower(power, delta) of a kept power (U l.10841): the value moved within 0 and the maximum; the gain returned. No
 * SMSG_POWER_UPDATE matters here: the client shows the active power only.
 */
export function modifyKept(unit: Unit, power: number, delta: number): number {
  const state = casterState(unit)!;
  const kept = keptOf(state, power);
  if (!kept) throw new Error(`${unit.name}: power ${power} is neither its active power nor a kept one`);
  const before = kept.value;
  kept.value = Math.max(0, Math.min(maxPowerOf(unit, power), before + delta));
  return kept.value - before;
}

/**
 * Unit::setPowerType(power) of a druid's form (U l.6809–6854; HandleAuraModShapeshift SAE l.2108–2113, l.2180, InitDataForForm P
 * l.10786–10806): the active power goes to the kept ones and `power` comes from them; rage's maximum is 1000 and its value 0 (l.6835–6837),
 * energy's maximum 100 with the value it had (l.6842–6844), mana's maximum the sheet's with the value it had (l.6832–6834: no change). The
 * regeneration fractions travel with their powers. Nothing for the active power.
 */
export function setPowerType(unit: Unit, state: CasterState, power: number): void {
  if (state.powerType === power) return;
  if (unit.cls !== "druid") throw new Error(`${unit.name}: a change of power type outside a druid's forms is not built`);
  const kept = (state.kept ??= {});
  // The active power to its slot (rage is not kept: entering bear sets it to 0, so its value out of the form is never read).
  if (state.powerType === POWER.MANA) kept.mana = { value: unit.power ?? 0, fraction: state.regenFraction };
  else if (state.powerType === POWER.ENERGY) kept.energy = { value: unit.power ?? 0, fraction: state.regenFraction };
  else if (state.powerType !== POWER.RAGE) throw new Error(`${unit.name}: a druid's power type ${state.powerType} is not built`);
  state.powerType = power;
  if (power === POWER.RAGE) { unit.maxPower = MAX_RAGE; unit.power = 0; state.regenFraction = 0; return; }
  const slot = power === POWER.MANA ? kept.mana : power === POWER.ENERGY ? kept.energy : undefined;
  if (!slot) throw new Error(`${unit.name}: power type ${power} without its kept value`);
  unit.maxPower = power === POWER.MANA ? unit.sheet!.maxMana : MAX_ENERGY;
  unit.power = Math.min(slot.value, unit.maxPower);
  state.regenFraction = slot.fraction;
  if (power === POWER.MANA) delete kept.mana; else delete kept.energy;
}
