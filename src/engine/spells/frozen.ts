// AURA_STATE_FROZEN (the Frost Mage, 17 Dec 2026): Unit::HasAuraState(AURA_STATE_FROZEN, spell, caster) (.pb-build/src/server/game/Entities/
// Unit/Unit.cpp "U" l.7463–7487), which Deep Freeze's TargetAuraState (CheckTarget SI l.1850–1851, CheckCast), Shatter's crit (U l.9014–9033)
// and Ice Lance's triple damage (U l.8409–8420) ask. A module of its own: cast.ts, castable.ts, rolls.ts and damage.ts read it, and it
// imports only data.ts and mods.ts.

import type { Unit } from "../types.ts";
import { AURA_EFFECTS, recordOf, type SpellInfo, type SpellRecord } from "./data.ts";
import { auraEffectsOfType, isAffected } from "./mods.ts";

/** SPELL_AURA_ABILITY_IGNORE_AURASTATE 262, SPELL_AURA_MOD_STUN 12, SPELL_AURA_MOD_ROOT 26 (SpellAuraDefines.h). */
const ABILITY_IGNORE_AURASTATE = 262, MOD_STUN = 12, MOD_ROOT = 26;
/** SPELL_SCHOOL_MASK_FROST 16; DISPEL_ENRAGE 9; MECHANIC_BLEED 15, MECHANIC_BANISH 18 (SharedDefines.h). */
const SCHOOL_MASK_FROST = 16, DISPEL_ENRAGE = 9, MECHANIC_BLEED = 15, MECHANIC_BANISH = 18;

/**
 * Whether SpellInfo::LoadAuraState (SpellInfo.cpp "SI" l.1999–2073) gives the spell AURA_STATE_FROZEN: a frost school bit and an aura
 * effect MOD_STUN or MOD_ROOT (l.2044–2049), after the earlier rules, which take the spell first: a seal (l.2001–2003; holy), the warlock's
 * Immolate and Shadowflame (l.2005–2011), the druid's Faerie Fire (l.2014–2015), category 1133 (l.2018–2019), Victorious (l.2022–2023), Regrowth
 * and Rejuvenation (l.2026–2027), Deadly Poison (l.2030–2031), DISPEL_ENRAGE (l.2034–2035), a bleed mechanic (l.2038–2039), the banish
 * mechanic (l.2042–2043). Those family rules name no frost stun or root; a frost one of their families is an error here.
 */
export function loadsFrozenState(r: SpellRecord): boolean {
  if (!(r.school & SCHOOL_MASK_FROST)) return false;
  if (!r.effects.some((e) => AURA_EFFECTS.has(e.effect) && (e.aura === MOD_STUN || e.aura === MOD_ROOT))) return false;
  if ([4, 5, 7, 8, 10].includes(r.family)) throw new Error(`a frost stun or root of family ${r.family}: SpellInfo::LoadAuraState's family rules before FROZEN (SI l.2001–2031) are not built`);
  if (r.dispel === DISPEL_ENRAGE) return false;
  if (r.mechanic === MECHANIC_BLEED || r.effects.some((e) => e.mechanic === MECHANIC_BLEED)) return false;
  if (r.mechanic === MECHANIC_BANISH) return false;
  return true;
}

/**
 * Unit::HasAuraState(AURA_STATE_FROZEN, spell, caster) of `target` (U l.7463–7487):
 * - a caster's SPELL_AURA_ABILITY_IGNORE_AURASTATE affecting the spell answers yes (l.7467–7472): Fingers of Frost's 44544 for its class
 *   mask (SpellInfoCorrections.cpp l.1150–1156);
 * - AURA_STATE_FROZEN is not per caster (PER_CASTER_AURA_STATE_MASK, SharedDefines.h l.1306–1307), so UNIT_FIELD_AURASTATE (l.7486): set
 *   while the target holds an applied aura whose spell's aura state is FROZEN (Unit::_ApplyAura's ModifyAuraState U l.4589; an aura
 *   the target is immune to is never applied). `spell` null: Unit::isFrozen (U l.12363–12366), no caster part.
 */
export function hasFrozenState(caster: Unit | null, target: Unit, spell: SpellInfo | null): boolean {
  if (caster && spell && auraEffectsOfType(caster, ABILITY_IGNORE_AURASTATE).some((e) => isAffected(spell, e.family, e.classMask))) return true;
  return target.auras.some((a) => { const r = recordOf(a.spell); return !!r && loadsFrozenState(r); });
}
