// The helpers the class scripts share (stage S2a2: moved from scripts/mage.ts as they were, for the Death Knight's
// scripts too). They read AzerothCore's Unit methods over the runner's units.

import type { Unit, World } from "../../types.ts";
import { removeAuraEntry } from "../../combat.ts";
import { AURA_EFFECTS, recordOf } from "../data.ts";
import { heldAmount } from "../mods.ts";

const f = Math.fround;
/** CalculatePct (Util.h l.52–55): T(base × float(pct) / 100.0f), here an integer T (truncated). */
export const pctOf = (base: number, pct: number): number => Math.trunc(f(f(base * pct) / 100));

/** Unit::HasAura over the sheet's passive auras and the auras held (also CheckCast's CasterAuraSpell, S l.6003: castable.ts). */
export const holds = (unit: Unit, spell: number): boolean => (unit.sheet?.auras ?? []).includes(spell) || unit.auras.some((a) => a.spell === spell);
/**
 * Acore::HealthPctOrderPred (UH l.2315–2327), ascending: float(health) / float(maxHealth), 0 for no maximum. std::list::sort is stable, as
 * Array.prototype.sort (Wild Growth, the T10 4P's Rejuvenation, Echoes of Light).
 */
export const healthPct = (u: Unit): number => (u.maxHp ? f(f(u.hp) / f(u.maxHp)) : 0);
export const byHealthPct = (a: Unit, b: Unit): number => healthPct(a) - healthPct(b);
/**
 * Unit::HasAuraEffect(spellId, effIndex) (U l.5745–5758): an application of that spell (a sheet's passive aura, a held entry, a module's
 * aura) whose effect mask holds the index: the record's effect of that index is an aura effect. A held spell whose record is not
 * exported is an error (a proc condition's aura: tools/character-data.ts exports them).
 */
export function hasAuraEffect(unit: Unit, spell: number, index: number): boolean {
  if (!holds(unit, spell)) return false;
  const record = recordOf(spell);
  if (!record) throw new Error(`aura ${spell} on ${unit.name}: its record is not exported (node tools/character-data.ts)`);
  return record.effects.some((e) => e.i === index && AURA_EFFECTS.has(e.effect) && e.aura !== 0);
}
/**
 * An AuraScript's own members (spell_mage_hot_streak's _critStreak): one script object per aura, kept as plain data on
 * the holder (unit.ai.scripts), keyed by the script's name and the aura's spell.
 */
export const scriptState = (unit: Unit): Record<string, number> => ((unit.ai.scripts ??= {}) as Record<string, number>);
/**
 * Unit::GetAuraEffect(type, family, iconId, effIndex) (U l.5597–5609): the spell of the first aura effect of that type,
 * effect index, family and SpellIconID the unit has (its sheet's passive auras, then the auras it holds), if any.
 */
export function auraEffectByIcon(unit: Unit, aura: number, family: number, icon: number, index: number): number | undefined {
  return auraEffectAmountByIcon(unit, aura, family, icon, index)?.spell;
}

/**
 * Unit::GetAuraEffect(type, family, iconId, effIndex) (U l.5597–5609) as its spell and AuraEffect::GetAmount: the first such
 * effect on the unit (its sheet's passive auras, then the held ones), or undefined.
 */
export function auraEffectAmountByIcon(unit: Unit, aura: number, family: number, icon: number, index: number): { spell: number; amount: number } | undefined {
  const matches = (spell: number): boolean => { const r = recordOf(spell); return !!r && r.family === family && r.icon === icon; };
  const passive = (unit.sheet?.auraEffects ?? []).find((e) => e.aura === aura && e.i === index && matches(e.spell));
  if (passive) return { spell: passive.spell, amount: passive.amount };
  for (const a of unit.auras) {
    const e = matches(a.spell) ? recordOf(a.spell)!.effects.find((x) => x.i === index && x.aura === aura && AURA_EFFECTS.has(x.effect)) : undefined;
    if (e) return { spell: a.spell, amount: heldAmount(a, e) };
  }
  return undefined;
}


/** Whether a spell's Mechanic or one of its effects' is `mechanic` (SpellInfo::GetAllEffectsMechanicMask). */
export function hasMechanic(id: number, mechanic: number): boolean {
  const r = recordOf(id);
  return !!r && (r.mechanic === mechanic || r.effects.some((e) => e.mechanic === mechanic));
}

/** MECHANIC_ROOT 7, MECHANIC_SNARE 11 (SharedDefines.h). */
export const MECHANIC_ROOT = 7, MECHANIC_SNARE = 11;

/**
 * Unit::RemoveMovementImpairingAuras (U l.5302–5319): with `withRoot` the auras of MECHANIC_ROOT (RemoveAurasWithMechanic, the default
 * mode), then every aura whose spell or an effect has MECHANIC_SNARE.
 */
export function removeMovementImpairingAuras(world: World, unit: Unit, withRoot: boolean, at: number): void {
  if (withRoot) for (const a of unit.auras.filter((x) => hasMechanic(x.spell, MECHANIC_ROOT))) removeAuraEntry(world, unit, a, "default", at);
  for (const a of unit.auras.filter((x) => hasMechanic(x.spell, MECHANIC_SNARE))) removeAuraEntry(world, unit, a, "default", at);
}

/**
 * ThreatManager::UnregisterRedirectThreat(spellId) (TM l.849–856): every redirect of the spell goes (combat.ts addThreat). Misdirection's
 * scripts (scripts/hunterPet.ts) and Tricks of the Trade's (scripts/rogue.ts).
 */
export function unregisterRedirect(unit: Unit, spell: number): void {
  const left = (unit.redirects ?? []).filter((r) => r.spell !== spell);
  if (left.length) unit.redirects = left; else delete unit.redirects;
}
