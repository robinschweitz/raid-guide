// The rogue's stealth (the Combat Rogue's Stealth 1784 and Vanish 26889, 17 Dec 2026): the held form and stealth state CheckCast reads,
// the apply of SPELL_AURA_MOD_STEALTH (AuraEffect::HandleModStealth SAE l.1788–1834), its removal by a hostile spell's hit
// (Spell::DoSpellHitOnUnit S l.3223–3224) and Vanish's SPELL_EFFECT_SANCTUARY (Spell::EffectSanctuary SE l.4220–4278). The other break
// rules are their own paths: the interrupt flags at a cast's prepare (runner.ts, S l.3775–3788) and at a swing (swing.ts,
// AttackerStateUpdate U l.2791), the taken-hit proc of Stealth's charge (procs.ts, SA l.2294–2300).
// Not modelled: stealth detection and visibility (Unit::CanSeeOrDetect; the creatures' target choices read no visibility here), the
// stand flags and the client's byte flag (no reader).

import type { Aura, Unit, World } from "../types.ts";
import { inWorld } from "../world.ts";
import { removeAuraEntry } from "../combat.ts";
import { recordOf, type SpellRecord } from "./data.ts";
import { casterState } from "./state.ts";
import { stopAutoRepeat } from "./autoRepeat.ts";

/** SPELL_AURA_MOD_STEALTH 16, SPELL_AURA_MOD_SHAPESHIFT 36, SPELL_AURA_MOD_STALKED 68 (SpellAuraDefines.h). */
export const MOD_STEALTH = 16, MOD_SHAPESHIFT = 36, MOD_STALKED = 68;
/** ShapeshiftForm FORM_STEALTH (UnitDefines.h). */
export const FORM_STEALTH = 30;
/** AuraStateType AURA_STATE_FAERIE_FIRE (SharedDefines.h). */
export const AURA_STATE_FAERIE_FIRE = 12;
/** AURA_INTERRUPT_FLAG_IMMUNE_OR_LOST_SELECTION (SpellDefines.h l.71). */
const IMMUNE_OR_LOST_SELECTION = 0x00100000;
/** SPELLFAMILY_DRUID (SharedDefines.h). */
const FAMILY_DRUID = 7;

const recordHasAura = (r: SpellRecord | undefined, aura: number): boolean => !!r && r.effects.some((e) => e.aura === aura);
/** The runner auras (held, with `since`) a unit holds with an effect of this aura type. */
const heldOfType = (unit: Unit, aura: number): Aura[] => unit.auras.filter((a) => a.since !== undefined && recordHasAura(recordOf(a.spell), aura));

/** ShapeshiftForm FORM_SHADOW_DANCE (UnitDefines.h l.85): Shadow Dance 51713's effect 2 (the Subtlety Rogue, 17 Dec 2026). */
export const FORM_SHADOW_DANCE = 13;

/**
 * Unit::GetShapeshiftForm in the fight: a held MOD_SHAPESHIFT aura's form (UNIT_FIELD_BYTES_2 byte 3, set by HandleAuraModShapeshift
 * SAE l.2009 on; Stealth's FORM_STEALTH and Shadow Dance's FORM_SHADOW_DANCE, the held ones built: cast.ts checkEffects), else the sheet's form
 * (a spec's form buff). Of two held (Stealth, then Shadow Dance after Vanish), the last applied: SetShapeshiftForm at each apply (l.2155), and
 * a rogue's apply removes no other shapeshift (l.2098–2101). Not built: the form the server keeps after the last applied one went while
 * another is still held (the removal resets it only without any, l.2173–2176): docs/GAPS.md (the Subtlety Rogue).
 */
export function heldForm(unit: Unit): number {
  let form = 0, since = -Infinity;
  for (const a of unit.auras) {
    if (a.since === undefined || a.since < since) continue;
    const e = recordOf(a.spell)?.effects.find((x) => x.aura === MOD_SHAPESHIFT);
    if (e) { form = e.misc; since = a.since; }
  }
  return form || (unit.sheet?.form ?? 0);
}

/** Unit::HasStealthAura (Unit.h: HasAuraType(SPELL_AURA_MOD_STEALTH)), the held auras only. */
export const hasStealthAura = (unit: Unit): boolean => heldOfType(unit, MOD_STEALTH).length > 0;

/**
 * Unit::HasAuraState(AURA_STATE_FAERIE_FIRE) (U l.7463–7487): a held aura whose spell SpellInfo::LoadAuraState gives the state (SI
 * l.2013–2019): a druid's Faerie Fire (family flags [0] & 0x400) or the hunter pet's Sting (category 1133). Stealth's
 * CasterAuraStateNot (S l.5999–6000: SPELL_FAILED_CASTER_AURASTATE). Sting is a wind serpent's: the trainer's one hunter pet is a wolf,
 * and nothing else could cast it at a rogue, so only Faerie Fire is read (the category is not exported).
 */
export function hasFaerieFireState(unit: Unit): boolean {
  return unit.auras.some((a) => {
    const r = recordOf(a.spell);
    return !!r && r.family === FAMILY_DRUID && (r.familyFlags[0]! & 0x400) !== 0;
  });
}

/**
 * HandleModStealth's apply (SAE l.1788–1834) on top of the held aura: the unit's auto-repeat spell finished (l.1805–1809:
 * autoRepeat.ts stopAutoRepeat) and RemoveAurasWithInterruptFlags(AURA_INTERRUPT_FLAG_IMMUNE_OR_LOST_SELECTION) (l.1830).
 */
export function stealthApplied(world: World, holder: Unit, at: number): void {
  const state = casterState(holder);
  if (state) stopAutoRepeat(state);
  for (const aura of [...holder.auras]) {
    if (aura.since === undefined) continue;
    if (((recordOf(aura.spell)?.auraInterruptFlags ?? 0) & IMMUNE_OR_LOST_SELECTION) !== 0) removeAuraEntry(world, holder, aura, "default", at);
  }
}

/** Unit::RemoveAurasByType(SPELL_AURA_MOD_STEALTH) (U l.4886–4905, AURA_REMOVE_BY_DEFAULT) of the held auras. */
export function removeStealth(world: World, unit: Unit, at: number): void {
  for (const aura of heldOfType(unit, MOD_STEALTH)) removeAuraEntry(world, unit, aura, "default", at);
}

/** Unit::RemoveAurasByType(SPELL_AURA_MOD_STALKED) (spell_rog_vanish ROG l.770): the held ones (none in the trainer: Hunter's Mark's provider debuff is a model's). */
export function removeStalked(world: World, unit: Unit, at: number): void {
  for (const aura of heldOfType(unit, MOD_STALKED)) removeAuraEntry(world, unit, aura, "default", at);
}

/**
 * Spell::EffectSanctuary (SE l.4220–4278) on its target (Vanish 26889's effect 2 at the caster):
 * - EvaluateSuppressed (l.4228): the suppression reads visibility and immunity, not built (the threat rows below decide);
 * - an ICC raid is a dungeon map (Map::IsDungeon: instanceable), so l.4236–4240: ScaleThreat(0) on every threat list holding him (his row
 *   stays at 0, as Feign Death's, feignDeath.ts);
 * - the unfriendly units casting a spell at him (l.4242–4272): a module's cast at him under way is an error (its spell's targets and
 *   SPELL_ATTR6_IGNORE_PHASE_SHIFT, which spare a boss's, are not exported for module spells);
 * - m_lastSanctuaryTime (l.4275): read by Unit::IsInCombatWith's sanctuary grace (no reader here).
 */
export function sanctuary(world: World, target: Unit, at: number): void {
  for (const u of inWorld(world)) {
    if (u === target || !u.alive || u.kind === "player" || u.kind === "pet") continue;
    const cast = u.cast;
    if (cast && cast.target === target.id && (cast.started ?? at) <= at && cast.until > at)
      throw new Error(`Vanish of ${target.name}: ${u.name}'s spell ${cast.spell} at him under way; EffectSanctuary's interrupt (SE l.4242–4272) is not built`);
  }
  for (const u of inWorld(world)) if (u.threat[target.id] !== undefined) u.threat[target.id] = 0;
}
