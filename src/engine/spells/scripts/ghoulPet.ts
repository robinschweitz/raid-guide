// The Unholy Death Knight's pet ghoul (17 Dec 2026): Master of Ghouls 52143 and the Death Knight pet scaling on a Pet, from
// .pb-build/src/server/scripts/Spells/spell_dk.cpp (DK). The summon itself is petSummon.ts (Spell::EffectSummonPet), the cast that makes it
// spell_dk_raise_dead (scripts/deathknight.ts).

import { auraScripts } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { DK_PET_SCALING, recalculateScaling } from "../../character/petSheet.ts";

/**
 * spell_dk_master_of_ghouls (DK l.391–415; Master of Ghouls 52143): OnEffectApply and OnEffectRemove of effect 0 (ADD_FLAT_MODIFIER) call
 * Player::SetShowDKPet(true / false), the client's flag that shows the pet bar's ghoul. Nothing of the fight reads it: Raise Dead's choice of
 * the pet reads HasAura(52143) (spell_dk_raise_dead's GetGhoulSpellId, DK l.2172–2181; scripts/deathknight.ts), and the HUD shows a pet's
 * buttons for any pet (training/actionBar.ts). Its effect 0's −60 s on Raise Dead's cooldown is the sheet's spell mod.
 */
auraScripts["spell_dk_master_of_ghouls"] = { casts: SCRIPT_CASTS.spell_dk_master_of_ghouls };

/**
 * spell_dk_pet_scaling (DK l.785–928; 54566, 51996, 61697) on a Pet: CalcPeriodic (l.880–887) makes every effect tick every 2 s for IsPet
 * only, HandlePeriodic (l.889–913) prevents the default and recalculates the amount (a stamina or intellect MOD_STAT keeps the health or mana,
 * capped; any other RecalculateAmount): character/petSheet.ts recalculateScaling (dkPetScaling, the amounts' DoEffectCalcAmount). A guardian
 * (Raise Dead without Master of Ghouls, the Army of the Dead's ghouls) is no Pet: no period, its amounts stay as at the apply. The effects
 * share the amplitude and the apply, so the runner's one timer per aura (runner.ts passiveTimers) recalculates them together at the first.
 * OnEffectApply's immunities (l.858–878: for a Pet the positive MOD_CASTING_SPEED_NOT_STACK, MOD_MELEE_RANGED_HASTE and MELEE_SLOW) keep
 * the raid's haste off the pet: no held aura of those types reaches a pet in the engine (raidBuffs.ts gives the raid's pets none [I]).
 */
auraScripts["spell_dk_pet_scaling"] = {
  casts: SCRIPT_CASTS.spell_dk_pet_scaling,
  calcPeriodic: Object.fromEntries([0, 1, 2].map((i) => [i, (holder) => {
    if (holder.kind !== "pet") throw new Error(`${holder.name}: spell_dk_pet_scaling on a ${holder.kind} is not built`);
    return holder.ai.guardian !== undefined ? null : 2000;
  }])),
  effectPeriodic: Object.fromEntries([0, 1, 2].map((i) => [i, (c) => {
    if (!DK_PET_SCALING.has(c.spell)) throw new Error(`spell_dk_pet_scaling on spell ${c.spell}: not a Death Knight pet scaling aura`);
    recalculateScaling(c.world, c.holder, c.spell);
    return "prevent" as const;
  }])),
};
