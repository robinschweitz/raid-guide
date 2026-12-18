// The Beast Mastery Hunter's AzerothCore scripts (17 Dec 2026, the spec `hunter:hunter:beast-mastery`): from
// .pb-build/src/server/scripts/Spells/spell_hunter.cpp (HUN), registered by their spell_script_names names into hooks.ts. Kept apart from
// hunter.ts and hunterPet.ts (the Marksmanship premade's and the pet's) so that the hunter's specs can grow side by side.

import { auraHooks, auraScripts, spellScripts } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { isPositiveSpell } from "../procs.ts";
import { castTriggered } from "../cast.ts";
import { removeAuraEntry } from "../../combat.ts";
import { reduceStacks, setStackAmount } from "../auras.ts";
import { spellInfo } from "../data.ts";
import { AURA } from "../mods.ts";
import { auraEffectAmountByIcon } from "./common.ts";

/**
 * 19574 Bestial Wrath, spell_hun_bestial_wrath (HUN l.1305–1338): OnCheckCast. A caster that is no player fails
 * (SPELL_FAILED_NO_VALID_TARGETS, l.1312–1316): not built, an error (only a player's kit holds it). No pet (Player::GetPet) fails
 * SPELL_FAILED_NO_PET (l.1318–1322); a dead one SPELL_FAILED_CUSTOM_ERROR with SPELL_CUSTOM_ERROR_PET_IS_DEAD 63 (l.1324–1328), as Mend
 * Pet's spell_hun_check_pet_los (hunter.ts).
 */
spellScripts["spell_hun_bestial_wrath"] = {
  casts: SCRIPT_CASTS.spell_hun_bestial_wrath,
  checkCast: (world, caster) => {
    if (caster.kind !== "player") throw new Error(`${caster.name}: Bestial Wrath from a ${caster.kind} (SPELL_FAILED_NO_VALID_TARGETS, HUN l.1312–1316) is not built`);
    const pet = caster.pet !== undefined ? world.units[caster.pet] : undefined;
    if (!pet) return { refusal: "target", result: "SPELL_FAILED_NO_PET" };
    if (!pet.alive) return { refusal: "target", result: "SPELL_FAILED_CUSTOM_ERROR_63" };
    return null;
  },
};

/**
 * 19577 Intimidation, spell_hun_intimidation (HUN l.1284–1303): its aura on the pet (TARGET_UNIT_PET; effect 0 PROC_TRIGGER_SPELL of the
 * stun 24394 on the pet's melee, the DBC's ProcFlags 0x14: a white swing or a melee-class spell) procs unless the event's spell is positive
 * (DoCheckProc: `!spellInfo->IsPositive()`, a white swing without a spell passes). Its charge (ProcCharges 1) goes with the proc.
 */
auraScripts["spell_hun_intimidation"] = {
  casts: SCRIPT_CASTS.spell_hun_intimidation,
  checkProc: (c) => (c.ev.spell ? !isPositiveSpell(c.ev.spell) : true),
};

/** Bestial Wrath, The Beast Within (the talent) and its buff (SA l.1963–1978). */
const BESTIAL_WRATH = 19574, THE_BEAST_WITHIN_TALENT = 34692, THE_BEAST_WITHIN = 34471;
/**
 * The apply-or-remove part's SPELLFAMILY_HUNTER case for Bestial Wrath 19574 (Aura::HandleAuraSpecificMods SA l.1963–1978): on its holder's
 * owner (the pet's hunter, Unit::GetOwner) holding The Beast Within 34692 (HasAura: the sheet's talent), the apply makes the owner cast 34471
 * at himself, triggered, by the aura's effect 0 (CastSpell(owner, 34471, true, 0, GetEffect(0))); the removal takes every 34471 off him
 * (RemoveAurasDueToSpell, AURA_REMOVE_BY_DEFAULT). A reapply is an apply (the case does not read onReapply). scripts/casts.ts
 * SPECIFIC_MOD_CASTS declares 34471 for the kit check.
 */
auraHooks.onSpecificMods((world, _caster, holder, aura, apply, _onReapply, at) => {
  if (aura.spell !== BESTIAL_WRATH) return;
  const owner = holder.owner === undefined ? undefined : world.units[holder.owner];
  if (!owner) return;
  if (!(owner.sheet?.auras.includes(THE_BEAST_WITHIN_TALENT) || owner.auras.some((a) => a.spell === THE_BEAST_WITHIN_TALENT))) return;
  if (apply) castTriggered(world, owner, owner, THE_BEAST_WITHIN, at, { triggeredBy: BESTIAL_WRATH });
  else for (const held of owner.auras.filter((a) => a.spell === THE_BEAST_WITHIN)) removeAuraEntry(world, owner, held, "default", at);
});

/** Cobra Strikes' buff (the talent's TriggerSpell). */
const COBRA_STRIKES_BUFF = 53257;
/**
 * -53256 Cobra Strikes (the talent; the premade's rank 3, 53260), spell_hun_cobra_strikes (HUN l.939–964): OnEffectProc of effect 0
 * (PROC_TRIGGER_SPELL; spell_proc: his Arcane Shot, Steady Shot and Kill Shot, family mask [0x800, 0x800001], hitting with a crit) prevents
 * the default, and the holder casts the effect's TriggerSpell 53257 at himself, triggered, with SPELLVALUE_AURA_STACK its StackAmount 2
 * (CastCustomSpell). Spell::DoSpellHitOnUnit (S l.3260–3268): a new aura SetStackAmount(2), a refreshed one ModStackAmount(2) (its
 * StackAmount caps it at 2): both end at 2 stacks, the refresh's duration from the apply (setStackAmount, as Tidal Force's).
 */
auraScripts["spell_hun_cobra_strikes"] = {
  casts: SCRIPT_CASTS.spell_hun_cobra_strikes,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const trigger = spellInfo(COBRA_STRIKES_BUFF);
      castTriggered(c.world, c.holder, c.holder, COBRA_STRIKES_BUFF, c.ev.at, { triggeredBy: c.spell });
      const buff = c.holder.auras.find((a) => a.spell === COBRA_STRIKES_BUFF && a.source === c.holder.id);
      if (buff && (buff.stacks ?? 1) !== trigger.cast.stackAmount) setStackAmount(c.world, c.holder, buff, trigger.cast.stackAmount, c.ev.at);
      return "prevent";
    },
  },
};

/**
 * 53257 Cobra Strikes (the buff on the hunter: ADD_FLAT_MODIFIER +100 % crit for his pet's basic attacks, family mask [1] 0x10000000; the
 * pet's casts take it as their spell-mod owner's, mods.ts), spell_hun_cobra_strikes_triggered (HUN l.966–980): OnEffectProc of effect 0
 * ModStackAmount(−1) (gone at 0, AURA_REMOVE_BY_DEFAULT). Its spell_proc (PROC_FLAG_DONE_SPELL_MELEE_DMG_CLASS, a damage spell's HIT with a
 * crit, PROC_ATTR_REQ_SPELLMOD) is met by the pet's attack through the spell-mod owner's part of TriggerAurasProcOnEvent (U l.12581–12595,
 * procs.ts modOwnerProcs). No PreventDefaultAction: the modifier's default proc does nothing.
 */
auraScripts["spell_hun_cobra_strikes_triggered"] = {
  casts: SCRIPT_CASTS.spell_hun_cobra_strikes_triggered,
  effectProc: {
    0: (c) => {
      if (!c.held) throw new Error(`aura ${c.spell}: ModStackAmount of a sheet's passive aura (HUN l.974) is not built`);
      reduceStacks(c.world, c.holder, c.held, 1, c.ev.at, "default");
    },
  },
};

/**
 * 68361 Animal Handler (the pet's aura of the talent 34454, spell_pet_auras), spell_hun_animal_handler (HUN l.155–171): DoEffectCalcAmount of
 * effect 0 (MOD_ATTACK_POWER_PCT): 0, or the owner's GetDummyAuraEffect(SPELLFAMILY_HUNTER 9, icon 2234, EFFECT_1) amount (the talent's
 * effect 1 DUMMY: 10 at rank 2).
 */
auraScripts["spell_hun_animal_handler"] = {
  casts: SCRIPT_CASTS.spell_hun_animal_handler,
  calcAmount: {
    0: (c) => {
      const owner = c.holder.owner !== undefined ? c.world.units[c.holder.owner] : undefined;
      return owner ? auraEffectAmountByIcon(owner, AURA.DUMMY, 9, 2234, 1)?.amount ?? 0 : 0;
    },
  },
};
