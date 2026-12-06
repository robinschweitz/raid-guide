// The generic AzerothCore scripts the premades' items use (stage S3a2), from .pb-build/src/server/scripts/Spells/spell_generic.cpp (G),
// registered by their spell_script_names names into hooks.ts.

import { auraScripts } from "../hooks.ts";
import { EFFECT } from "../data.ts";
import { PROC } from "../procs.ts";
import { SCRIPT_CASTS } from "./casts.ts";

/** SPELL_SCHOOL_MASK_NORMAL 1; SPELLFAMILY_PRIEST 6, SPELLFAMILY_PALADIN 10 (SharedDefines.h). */
const SCHOOL_MASK_NORMAL = 1, FAMILY_PRIEST = 6, FAMILY_PALADIN = 10;

// spell_gen_allow_proc_from_spells_with_cost (G l.434–460; the Coliseum healer trinket 67698): CheckProc only.
// - no spell: false (l.441–442);
// - at DONE_SPELL_NONE_DMG_CLASS_NEG or _POS a spell of the physical school alone: false (l.444–446);
// - Holy Nova (a priest spell of icon 1874): whether it has a HEAL effect (l.448–450);
// - else a ManaCost or ManaCostPercentage above 0, or Holy Shock (a paladin spell of icon 156) (l.452–453).
auraScripts["spell_gen_allow_proc_from_spells_with_cost"] = {
  checkProc: (c) => {
    const spell = c.ev.spell;
    if (!spell) return false;
    if ((c.ev.typeMask & (PROC.DONE_SPELL_NONE_DMG_CLASS_NEG | PROC.DONE_SPELL_NONE_DMG_CLASS_POS)) && spell.school === SCHOOL_MASK_NORMAL) return false;
    if (spell.family === FAMILY_PRIEST && spell.icon === 1874) return spell.effects.some((e) => e.effect === EFFECT.HEAL);
    return spell.cast.manaCost > 0 || spell.cast.manaCostPct > 0 || (spell.family === FAMILY_PALADIN && spell.icon === 156);
  },
  casts: SCRIPT_CASTS.spell_gen_allow_proc_from_spells_with_cost,
};

// spell_gen_damage_reduction_aura (G l.2703–2746: Blessing of Sanctuary 20911, Greater Blessing of Sanctuary 25899, Renewed Hope 63944):
// OnEffectApply (l.2724–2728) the target casts Damage Reduction 68066 on itself; OnEffectRemove (l.2730–2740) removes it when none of the
// four is left. raidBuffs.ts gives 68066 with a received Sanctuary as the receiver's own (S5a3); no proc hook.
auraScripts["spell_gen_damage_reduction_aura"] = { casts: SCRIPT_CASTS.spell_gen_damage_reduction_aura };

// spell_gen_no_offhand_proc (G l.817–830; spell_script_names base l.78 -51123 Killing Machine, l.92 -49188 Rime): CheckProc refuses an
// event of the off hand's attack (PROC_FLAG_DONE_OFFHAND_ATTACK).
auraScripts["spell_gen_no_offhand_proc"] = {
  casts: SCRIPT_CASTS.spell_gen_no_offhand_proc,
  checkProc: (c) => !(c.ev.typeMask & PROC.DONE_OFFHAND_ATTACK),
};
