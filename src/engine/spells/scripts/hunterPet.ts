// The hunter pet's AzerothCore scripts (stage S8a2): from .pb-build/src/server/scripts/Spells/spell_hunter.cpp (HUN) and
// spell_generic.cpp (SG), registered by their spell_script_names names into hooks.ts.

import type { Unit, World } from "../../types.ts";
import { auraScripts, spellScripts } from "../hooks.ts";
import { reduceStacks } from "../auras.ts";
import { castTriggered } from "../cast.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { auraEffectAmountByIcon, unregisterRedirect } from "./common.ts";
import { rollChance } from "../rolls.ts";
import { unitRng } from "../../rng.ts";
import { AURA } from "../mods.ts";
import { recalculateScaling, PET_SCALING } from "../../character/petSheet.ts";

/**
 * The scaling auras' periodic recalculation: CalcPeriodic makes every effect tick (2 s for spell_hun_generic_scaling, HUN l.244–249;
 * 3 s for spell_pet_hit_expertise_scalling on a pet, SG l.571–578), HandlePeriodic prevents the default and recalculates the amount
 * (HUN l.251–280: a stamina change keeps the health, capped; SG l.580–584). The amounts' DoEffectCalcAmount hooks are character/petSheet.ts
 * scalingAmounts. The effects share the amplitude and the apply time, so the runner's one timer per aura (runner.ts passiveTimers)
 * recalculates the three together at effect 0.
 * spell_pet_hit_expertise_scalling's OnEffectApply immunity (SG l.566–569: ApplySpellImmune IMMUNITY_STATE of the three aura types to
 * positive spells) keeps others' hit and expertise auras off the pet: no held aura of those types reaches a pet in the engine.
 */
for (const name of ["spell_hun_generic_scaling", "spell_pet_hit_expertise_scalling"] as const) {
  auraScripts[name] = {
    casts: [],
    calcPeriodic: Object.fromEntries([0, 1, 2].map((i) => [i, (holder) => {
      if (holder.kind !== "pet") throw new Error(`${holder.name}: ${name} on a ${holder.kind} is not built`);
      // A guardian is no Pet (IsPet false): spell_pet_hit_expertise_scalling's CalcPeriodic returns without a period (SG l.577–578), so its
      // amounts stay as at the apply (guardians.ts, 17 Dec 2026). spell_hun_generic_scaling is on no guardian.
      if (holder.ai.guardian !== undefined) {
        if (name !== "spell_pet_hit_expertise_scalling") throw new Error(`${holder.name}: ${name} on a guardian is not built`);
        return null;
      }
      return name === "spell_hun_generic_scaling" ? 2000 : 3000;
    }])),
    effectPeriodic: Object.fromEntries([0, 1, 2].map((i) => [i, (c) => {
      if (PET_SCALING[c.spell] === undefined) throw new Error(`${name} on spell ${c.spell}: not a pet scaling aura`);
      recalculateScaling(c.world, c.holder, c.spell);
      return "prevent" as const;
    }])),
  };
}

/**
 * spell_hun_target_self_and_pet (HUN l.1341–1362; Call of the Wild 53434, Furious Howl -24604): Load only for a pet caster (l.1345–1348);
 * OnObjectAreaTargetSelect of every effect at TARGET_UNIT_CASTER_AREA_PARTY (l.1358–1361) keeps the caster and its owner (l.1350–1356).
 * A caster that is no pet: the script is not loaded, the party stays.
 */
const selfAndOwner = (_world: World, caster: Unit, targets: Unit[]): Unit[] =>
  caster.kind !== "pet" ? targets : targets.filter((u) => u.id === caster.id || u.id === caster.owner);
spellScripts["spell_hun_target_self_and_pet"] = {
  areaTargets: { 0: selfAndOwner, 1: selfAndOwner, 2: selfAndOwner },
  casts: SCRIPT_CASTS.spell_hun_target_self_and_pet,
};

/**
 * spell_hun_invigoration (HUN l.560–582; 53412, cast at TARGET_UNIT_MASTER by every hunter pet's family passive Invigoration 53397 on a
 * critical special attack, spell_proc HitMask 2): OnEffectHitTarget of effect 0 (SCRIPT_EFFECT) at the owner: with his Invigoration talent
 * (GetDummyAuraEffect(SPELLFAMILY_HUNTER, icon 3487, 0)), roll_chance_i(its amount) and he casts 53398 (ENERGIZE_PCT of his mana) at himself,
 * triggered. Without the talent (Ocnan's Marksmanship premade), nothing and no roll. The talent's branch: the Beast Mastery Hunter, 17 Dec 2026.
 */
spellScripts["spell_hun_invigoration"] = {
  casts: SCRIPT_CASTS.spell_hun_invigoration,
  effectHitTarget: {
    0: (world, _caster, target, _spell, _value, at) => {
      const talent = auraEffectAmountByIcon(target, AURA.DUMMY, 9, 3487, 0);
      if (!talent) return;
      if (rollChance(unitRng(world, target), talent.amount)) castTriggered(world, target, target, INVIGORATION_MANA, at);
    },
  },
};
/** SPELL_HUNTER_INVIGORATION_TRIGGERED (HUN enum): the owner's mana. */
const INVIGORATION_MANA = 53398;

/**
 * spell_hun_kill_command (HUN l.1523–1544; Kill Command 34026): OnCheckCast. A caster that is no player fails (SPELL_FAILED_NO_VALID_TARGETS,
 * l.1530–1531): not built, an error (only a player's kit holds it). No pet (Player::GetPet, a dead one included) fails SPELL_FAILED_NO_PET
 * (l.1533–1535): our "aura" refusal with that result for the HUD (checkCastResults). A dead pet passes (GetPet holds the corpse until it is
 * revived or dismissed): auraDummy.ts killCommand casts 34027 on the hunter, and its 58914 at TARGET_UNIT_PET finds no target (AddUnitTarget's
 * SpellInfo::CheckTarget refuses a dead unit, SI l.1806–1807; cast.ts TARGET_UNIT_PET takes a live pet only) (13 Dec 2026, the bot hunter
 * at Deathwhisper).
 */
spellScripts["spell_hun_kill_command"] = {
  casts: SCRIPT_CASTS.spell_hun_kill_command,
  checkCast: (world, caster) => {
    if (caster.kind !== "player") throw new Error(`${caster.name}: Kill Command from a ${caster.kind} (SPELL_FAILED_NO_VALID_TARGETS, HUN l.1530–1531) is not built`);
    const pet = caster.pet === undefined ? undefined : world.units[caster.pet];
    if (!pet) return "aura";
    return null;
  },
  checkCastResults: { aura: "SPELL_FAILED_NO_PET" },
};

/**
 * spell_hun_kill_command_pet (HUN l.1546–1570; Kill Command's pet aura 58914): OnEffectProc of effect 0 (DUMMY): PreventDefaultAction (the
 * charge drop is the aura's, and its charges are 0 since the apply, auraDummy.ts); the actor's owner (GetOwner) takes one stack off his
 * first 34027 of any caster (Unit::RemoveAuraFromStack U l.4985–4999: ModStackAmount(−1), AURA_REMOVE_BY_DEFAULT); then this aura
 * ModStackAmount(−1) (SA l.1083–1113: gone at 0, else the stacks fall without a refresh).
 */
const KILL_COMMAND_HUNTER = 34027;
auraScripts["spell_hun_kill_command_pet"] = {
  casts: SCRIPT_CASTS.spell_hun_kill_command_pet,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const actor = c.ev.actor;
      const owner = actor.owner === undefined ? undefined : c.world.units[actor.owner];
      const buff = owner?.auras.find((a) => a.spell === KILL_COMMAND_HUNTER);
      if (owner && buff) reduceStacks(c.world, owner, buff, 1, c.ev.at, "default");
      if (!c.held) throw new Error(`aura ${c.spell}: ModStackAmount of a sheet's passive aura (HUN l.1561) is not built`);
      reduceStacks(c.world, c.holder, c.held, 1, c.ev.at, "default");
      return "prevent";
    },
  },
};

/** SPELL_HUNTER_MISDIRECTION 34477 and its proc 35079 (spell_hunter.cpp enum HunterSpells). */
const MISDIRECTION = 34477, MISDIRECTION_PROC = 35079;

/**
 * spell_hun_misdirection (HUN l.884–920; Misdirection 34477, held by the hunter: effect 1 DUMMY at TARGET_UNIT_CASTER; its effect 0
 * REDIRECT_THREAT registered the target, cast.ts). spell_proc 34477 (SpellTypeMask DAMAGE | NO_DMG_HEAL, phase HIT, Charges 1; the DBC's
 * ProcFlags 0x211154: his white swings, ranged auto shots, melee, ranged, none- and magic-negative spells, traps).
 * - DoCheckProc: not from Mend Pet (the proc spell's or the heal's SpellFamilyFlags[0] & 0x800000), and while he has redirects (HasRedirects).
 * - OnEffectProc of effect 1: PreventDefaultAction; he casts 35079 at himself, triggered, by this aura effect. The charge then goes and the
 *   aura with it (ConsumeProcCharges SA l.2458–2470: AURA_REMOVE_BY_DEFAULT).
 * - AfterEffectRemove of effect 1: unless removed by default with 35079 held, his redirect of 34477 goes (expiry at 30 s, death, cancel).
 */
auraScripts["spell_hun_misdirection"] = {
  casts: SCRIPT_CASTS.spell_hun_misdirection,
  prevents: [1],
  checkProc: (c) => {
    const mendPet = (flags: readonly number[] | undefined) => ((flags?.[0] ?? 0) & 0x800000) !== 0;
    if (c.ev.spell && (c.ev.cast !== null || c.ev.heal !== undefined) && mendPet(c.ev.spell.familyFlags)) return false;
    return (c.holder.redirects?.length ?? 0) > 0;
  },
  effectProc: {
    1: (c) => {
      castTriggered(c.world, c.holder, c.holder, MISDIRECTION_PROC, c.ev.at, { triggeredBy: c.spell, ...(c.held ? { byAura: { holder: c.holder, held: c.held, effect: 1 } } : {}) });
      return "prevent";
    },
  },
  afterRemove: {
    1: (_world, holder, _aura, mode) => {
      if (mode !== "default" || !holder.auras.some((a) => a.spell === MISDIRECTION_PROC)) unregisterRedirect(holder, MISDIRECTION);
    },
  },
};

/** spell_hun_misdirection_proc (HUN l.922–937; 35079, 4 s): AfterEffectRemove of effect 0 (DUMMY) unregisters 34477's redirect. */
auraScripts["spell_hun_misdirection_proc"] = {
  casts: SCRIPT_CASTS.spell_hun_misdirection_proc,
  afterRemove: { 0: (_world, holder) => unregisterRedirect(holder, MISDIRECTION) },
};
