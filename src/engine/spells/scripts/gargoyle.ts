// The Ebon Gargoyle's spell scripts (17 Dec 2026): Summon Gargoyle 49206's spell_dk_summon_gargoyle (spell_dk.cpp "DK" l.480–496) and Gargoyle
// Strike 51963's spell_pet_dk_gargoyle_strike (pet_dk.cpp "PD" l.404–422), registered by their spell_script_names names (acore_world read
// 17 Dec 2026). The gargoyle's creature script is src/engine/gargoyle.ts.

import { spellScripts } from "../hooks.ts";
import { POSITIVITY_CHECKED } from "../procs.ts";
import { SCRIPT_CASTS } from "./casts.ts";

// 49206 Summon Gargoyle (DK l.480–496): OnDestinationTargetSelect of effect 0 at TARGET_DEST_CASTER_FRONT_LEFT moves the destination 15 yd up
// when that point is in the caster's line of sight. The engine's places are in the plane (a summon's height is its room's, guardians.ts), so
// the hook has nothing to move; the descent it causes is the gargoyle's InitializeAI's (gargoyle.ts: 15 yd at speed 7).
spellScripts["spell_dk_summon_gargoyle"] = { casts: SCRIPT_CASTS.spell_dk_summon_gargoyle };

// 51963 Gargoyle Strike (PD l.404–422): OnEffectLaunchTarget of effect 0 (SCHOOL_DAMAGE): GetEffectValue + (caster level − 60) × 3 from level
// 60 on, SetEffectValue (cast.ts launchDamage).
spellScripts["spell_pet_dk_gargoyle_strike"] = {
  casts: SCRIPT_CASTS.spell_pet_dk_gargoyle_strike,
  launchTarget: { 0: (_world, caster, _original, _target, _spell, value) => (caster.level >= 60 ? value + (caster.level - 60) * 3 : value) },
};

/**
 * Their positivity (SpellInfo::_IsPositiveEffect SI l.3057–3262 with _IsPositiveTarget l.3274–3292; no spell_custom_attr row for any, none
 * with SPELL_ATTR0_AURA_IS_DEBUFF or Mechanic MECHANIC_IMMUNE_SHIELD 29; Spell.dbc and spell_dbc read 17 Dec 2026), as procs.ts
 * isPositiveSpell answers it:
 * - Summon Gargoyle 49206 (negative): effect 1's PERIODIC_DUMMY 226 at TARGET_UNIT_TARGET_ENEMY 6, a non-positive target;
 * - its trigger 61777 (positive): one APPLY_AURA DUMMY 4 at the caster (no case of the aura switch; its TriggerSpell 50514 is not read for an
 *   aura effect, l.3250–3255);
 * - Gargoyle Strike 51963 (negative): SCHOOL_DAMAGE alone (SI l.3091–3105) at 6;
 * - Sanctuary 54661 (positive): SANCTUARY 79 at the caster;
 * - Summon Heal 36492 (positive, serverside): PERIODIC_TRIGGER_SPELL 23 at the caster whose trigger 36491 (positive: DUMMY at the caster) the
 *   aura case of l.3141–3159 reads.
 */
for (const id of [49206, 61777, 51963, 54661, 36492, 36491]) POSITIVITY_CHECKED.add(id);
