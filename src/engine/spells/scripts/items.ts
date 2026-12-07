// The item scripts the premades' trinkets use (stage S3a2), from .pb-build/src/server/scripts/Spells/spell_item.cpp (I), registered by
// their spell_script_names names into hooks.ts.

import { auraScripts, spellScripts } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { byHealthPct } from "./common.ts";
import { recordOf } from "../data.ts";
import { calcValue } from "../damage.ts";
import { castTriggered } from "../cast.ts";
import { removeAuraEntry } from "../../combat.ts";
import { pick, unitRng } from "../../rng.ts";
import { pctOfMaxHealth } from "../heal.ts";

// 71610, 71641 Echoes of Light (Althor's Abacus, I l.1897–1918): OnObjectAreaTargetSelect of effect 0 (TARGET_UNIT_DEST_AREA_ALLY):
// with two targets or more, the first by HealthPctOrderPred (ascending) alone.
spellScripts["spell_item_echoes_of_light"] = {
  areaTargets: { 0: (_world, _caster, targets) => (targets.length < 2 ? targets : [[...targets].sort(byHealthPct)[0]!]) },
  casts: SCRIPT_CASTS.spell_item_echoes_of_light,
};

/** SPELL_BLOOD_RESERVE (I l.1236): Blood Reserve's heal. */
const BLOOD_RESERVE_HEAL = 64569;
// 64568 Blood Reserve (spell_item_blood_draining_enchant, I l.1221–1250), the stacks the weapon enchant Blood Draining 3870's 64571 procs (S6a
// Task 11: Durgur's mace). OnEffectProc of effect 0 (PROC_TRIGGER_SPELL, no trigger spell): PreventDefaultAction; without an action target or
// damage, or when GetHealth() − the damage is at or above CountPctFromMaxHealth(35) (uint32 arithmetic: a hit above the health wraps around and
// is "above"), nothing (l.1228–1232). Else, twice as the script is written (l.1234–1245; the first block's GetSpellInfo is never null): the
// action target casts 64569 at itself, triggered, with BASE_POINT0 = Effects[EFFECT_0].CalcValue() (no caster: its roll, the target's stream)
// × the stacks, and loses every Blood Reserve (RemoveAurasDueToSpell, AURA_REMOVE_BY_DEFAULT). [I] Two heals per trigger, AzerothCore's
// as written: open against Rising Gods.
auraScripts["spell_item_blood_draining_enchant"] = {
  effectProc: {
    0: (c) => {
      const target = c.ev.target, damage = c.ev.damage;
      if (!target || !damage) return "prevent";
      const left = target.hp - damage;
      if (left < 0 || left >= pctOfMaxHealth(target, 35)) return "prevent";
      const stacks = c.held?.stacks ?? 1;
      for (let k = 0; k < 2; k++) {
        const bp = calcValue(null, { ...recordOf(BLOOD_RESERVE_HEAL)!, id: BLOOD_RESERVE_HEAL } as never, 0, unitRng(c.world, target)) * stacks;
        castTriggered(c.world, target, target, BLOOD_RESERVE_HEAL, c.ev.at, { amounts: { 0: bp } });
        for (const a of target.auras.filter((x) => x.spell === c.spell)) removeAuraEntry(c.world, target, a, "default", c.ev.at);
      }
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_item_blood_draining_enchant,
};

/** SPELL_DEATH_CHOICE_NORMAL_AURA, _NORMAL_STRENGTH, _NORMAL_AGILITY (I l.58–60). The heroic trinket 67771's pair is not in a premade. */
const DEATH_CHOICE_NORMAL = 67702, DEATH_CHOICE_STRENGTH = 67708, DEATH_CHOICE_AGILITY = 67703;
/**
 * spell_item_death_choice's choice (I l.4603–4608): strength when GetStat(STAT_STRENGTH) > GetStat(STAT_AGILITY), else agility; the heroic
 * aura's case (l.4609–4614) is not built.
 */
export function deathChoiceSpell(aura: number, strength: number, agility: number): number {
  if (aura !== DEATH_CHOICE_NORMAL) throw new Error(`aura ${aura}: spell_item_death_choice's heroic case (I l.4609–4614) is not built`);
  return strength > agility ? DEATH_CHOICE_STRENGTH : DEATH_CHOICE_AGILITY;
}
// 67702 Death's Verdict (spell_item_death_choice, I l.4580–4625; spell_script_names base l.2245, deleted SP 2026_02_18_01 l.1821, final
// l.1823; spell_proc 67702 base l.843, deleted SP 2026_02_18_01 l.503, final l.1018 and its UPDATE l.1660: SchoolMask 1, phase HIT,
// cooldown 45 s). OnEffectProc on effect 0 (PROC_TRIGGER_SPELL, no trigger spell): PreventDefaultAction; the actor casts the choice at
// itself, triggered, with this aura effect (l.4596–4608). GetStat is the sheet's stat (its held auras folded, character/held.ts). S12a2 Task 9.
auraScripts["spell_item_death_choice"] = {
  casts: SCRIPT_CASTS.spell_item_death_choice,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const actor = c.ev.actor, stats = actor.sheet?.stats;
      if (!stats) throw new Error(`aura ${c.spell}: spell_item_death_choice for an actor without a sheet (GetStat) is not built`);
      castTriggered(c.world, actor, actor, deathChoiceSpell(c.spell, stats[0]!, stats[1]!), c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
};

/**
 * The class lists of HandleProc (I l.5311–5323) that the runner's wearers need: CLASS_DEATH_KNIGHT's SPELL_STRENGTH_OF_THE_TAUNKA,
 * SPELL_AIM_OF_THE_IRON_DWARVES, SPELL_SPEED_OF_THE_VRYKUL (l.5319); CLASS_HUNTER's SPELL_AGILITY_OF_THE_VRYKUL, SPELL_AIM_OF_THE_IRON_DWARVES,
 * SPELL_POWER_OF_THE_TAUNKA (l.5316; S8a2 Task 16). The ids: the enum (I l.154–158).
 */
const DBW_LISTS: Readonly<Record<string, readonly number[]>> = { deathknight: [71484, 71491, 71492], hunter: [71485, 71491, 71486] };
// 71519 Deathbringer's Will (spell_item_deathbringers_will_normal, I l.5297–5341; spell_script_names base l.2516, final SP 2026_02_18_01
// l.490; spell_proc 71519 base l.893, deleted SP 2026_02_18_01 l.29, final l.252: phase HIT, cooldown 105 s). OnEffectProc on effect 0
// (DUMMY): PreventDefaultAction; SelectRandomContainerElement of the actor's class list (l.5333: urand, one draw from the actor's stream,
// after the proc's roll, as the server draws [Fable, 6 Dec 2026, Q7]); the actor casts it at itself, triggered, with this aura effect
// (l.5334). Another class's list is not built: the kit check refuses its holder (checkHolder), and the proc throws. S12a2 Task 10; the
// hunter's list S8a2 Task 16.
auraScripts["spell_item_deathbringers_will_normal"] = {
  casts: SCRIPT_CASTS.spell_item_deathbringers_will_normal,
  prevents: [0],
  checkHolder: (holder) => {
    if (!DBW_LISTS[holder.cls ?? ""]) throw new Error(`Deathbringer's Will's list for ${holder.cls} (I l.5311–5323) is not built`);
  },
  effectProc: {
    0: (c) => {
      const actor = c.ev.actor;
      const list = DBW_LISTS[actor.cls ?? ""];
      if (!list) throw new Error(`aura ${c.spell}: Deathbringer's Will's list for ${actor.cls} (I l.5311–5323) is not built`);
      castTriggered(c.world, actor, actor, pick(unitRng(c.world, actor), list), c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
};
