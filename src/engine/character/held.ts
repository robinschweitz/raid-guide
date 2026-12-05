// A runner's held auras that move its sheet in the fight (stage S6a Task 2, docs/superpowers/specs/2026-12-05-prot-paladin-s6-design.md):
// AzerothCore's handlers recompute the very numbers the sheet computes, so the sheet is made again with the held effects as one more
// input (sheet.ts CharacterInput.held), by received.ts's path: the maximum health and mana moved, the swing timers rescaled.
// - MOD_STAT of strength, agility, intellect or spirit: HandleAuraModStat (SAE l.4225–4255) → UpdateStats (SS l.97–119) and its
//   updates (attack power SS l.335–420, block value SS l.539–542, spell power through MOD_SPELL_DAMAGE_OF_STAT_PERCENT U l.8865);
//   stamina stays stamina.ts's (its own maximum-health path, S2c1 Task 8); all stats at once (misc −1) is not built;
// - MOD_BLOCK_PERCENT 51 → UpdateBlockPercentage (SS l.633–656); MOD_DODGE_PERCENT 49 → UpdateDodgePercentage (SS l.799–837);
//   MOD_PARRY_PERCENT 47 → UpdateParryPercentage (SS l.753–797);
// - MOD_SHIELD_BLOCKVALUE 158 and _PCT 150 → UpdateShieldBlockValue (SS l.539–542).
// MOD_RATING stays avoidance.ts's read-time fold (S2c1): its numbers are those of the same sheet.

import type { Aura, Unit, World } from "../types.ts";
import { sheetMemo, type CharacterInput } from "./sheet.ts";
import { AURA_EFFECTS, recordOf } from "../spells/data.ts";
import { AURA, heldAmount } from "../spells/mods.ts";
import { auraHooks } from "../spells/hooks.ts";
import { casterState } from "../spells/state.ts";
import { maxHealthAfter } from "../spells/stamina.ts";
import { rescaleOnSheet } from "../spells/swing.ts";

/** STAT_STAMINA (SharedDefines.h). */
const STAT_STAMINA = 2;
/** The aura types held.ts folds. */
const HELD: ReadonlySet<number> = new Set([AURA.MOD_STAT, AURA.MOD_BLOCK_PERCENT, AURA.MOD_DODGE_PERCENT, AURA.MOD_PARRY_PERCENT, AURA.MOD_SHIELD_BLOCKVALUE, AURA.MOD_SHIELD_BLOCKVALUE_PCT]);

/** The sheet's numbers a held aura moves, which the sheet being replaced must hold as its input makes them. */
const SWAPPED = ["stats", "attackPower", "attackPowerFields", "spellPower", "healingPower", "block", "blockValue", "dodge", "parry", "realDodge", "realParry", "maxMana", "maxHealth"] as const;

/** The held effects of a runner aura (with `since`) that held.ts folds, as a bit mask by effect index. */
export function heldMask(aura: Aura): number {
  if (aura.since === undefined) return 0;
  let mask = 0;
  for (const e of recordOf(aura.spell)?.effects ?? []) {
    if (!AURA_EFFECTS.has(e.effect) || !HELD.has(e.aura)) continue;
    // Stamina is stamina.ts's; all stats (−1) is refused there.
    if (e.aura === AURA.MOD_STAT && (e.misc === STAT_STAMINA || e.misc === -1)) continue;
    mask |= 1 << e.i;
  }
  return mask;
}

/** The unit's held input now: each runner aura with held effects, by spell then source, with its held amounts. */
function heldInput(unit: Unit): NonNullable<CharacterInput["held"]> {
  return unit.auras.filter((a) => heldMask(a) !== 0).sort((a, b) => a.spell - b.spell || a.source - b.source).map((a) => {
    const mask = heldMask(a), amounts: Record<number, number> = {};
    for (const e of recordOf(a.spell)!.effects) if (mask & (1 << e.i)) amounts[e.i] = heldAmount(a, e);
    return { spell: a.spell, mask, amounts };
  });
}

/**
 * The sheet made again with the unit's held auras now, as received.ts's setReceived swaps it: the maximum health moved
 * (maxHealthAfter), the health cut to a lower maximum (SetMaxHealth U l.12103–12104); the swing timers rescaled (rescaleOnSheet); a
 * mana unit's maximum mana set, its mana cut to a lower one (SetMaxPower U l.12183–12184). Errors: a held aura the sheet holds as a
 * passive (it would count twice).
 */
export function refreshHeld(_world: World, unit: Unit, at: number): void {
  if (!unit.sheet || !casterState(unit)) return;
  const before = unit.sheet;
  for (const a of unit.auras) if (heldMask(a) && before.auras.includes(a.spell)) throw new Error(`${unit.name}: aura ${a.spell} is a sheet passive and a held aura at once: it would count twice`);
  const held = heldInput(unit);
  const { held: _h, ...base } = before.input;
  const made = sheetMemo(held.length ? { ...base, held } : base);
  // A sheet that is not its input's on the numbers held moves (a view's or a test's changed sheet) would be lost: an error. Its
  // candidate list (auras) stays, because held never changes it (a lab's `keep` filter, tests/paladin-helpers.ts palSheet).
  const own = sheetMemo(before.input);
  for (const k of SWAPPED) if (JSON.stringify(own[k]) !== JSON.stringify(before[k])) throw new Error(`${unit.name}: its sheet's ${k} is not its input's: a held aura cannot be folded into it`);
  const after = made.auras === before.auras ? made : Object.freeze({ ...made, auras: before.auras });
  if (after === before) return;
  unit.maxHp = maxHealthAfter(unit, before, after);
  if (unit.hp > unit.maxHp) unit.hp = unit.maxHp;
  rescaleOnSheet(unit, () => { unit.sheet = after; }, at);
  if (unit.cls !== "deathknight" && unit.maxPower !== undefined) {
    unit.maxPower = after.maxMana;
    if ((unit.power ?? 0) > unit.maxPower) unit.power = unit.maxPower;
  }
}

auraHooks.on((world, unit, aura, _applied, at) => { if (heldMask(aura)) refreshHeld(world, unit, at); });
auraHooks.onRestack((world, unit, aura, _before, at) => { if (heldMask(aura)) refreshHeld(world, unit, at); });
