// The item scripts the premades' trinkets use (stage S3a2), from .pb-build/src/server/scripts/Spells/spell_item.cpp (I), registered by
// their spell_script_names names into hooks.ts.

import type { Aura, Unit, World } from "../../types.ts";
import { auraScripts, spellScripts } from "../hooks.ts";
import { rollChance } from "../rolls.ts";
import { POSITIVITY_CHECKED } from "../procs.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { byHealthPct, holds } from "./common.ts";
import { recordOf } from "../data.ts";
import { calcValue } from "../damage.ts";
import { castTriggered } from "../cast.ts";
import { removeAuraEntry } from "../../combat.ts";
import { pick, unitRng } from "../../rng.ts";
import { pctOfMaxHealth } from "../heal.ts";
import { heldAmount } from "../mods.ts";
import { refreshDuration } from "../auras.ts";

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

/** SPELL_DEATH_CHOICE_NORMAL_AURA, _NORMAL_STRENGTH, _NORMAL_AGILITY (I l.58–60), and the heroic trinket's (l.61–63; the 264 gear, 22 Dec 2026). */
const DEATH_CHOICE: Readonly<Record<number, { strength: number; agility: number }>> = { 67702: { strength: 67708, agility: 67703 }, 67771: { strength: 67773, agility: 67772 } };
/**
 * spell_item_death_choice's choice (I l.4603–4608): strength when GetStat(STAT_STRENGTH) > GetStat(STAT_AGILITY), else agility, of the
 * worn trinket's version (the heroic aura's case l.4609–4614).
 */
export function deathChoiceSpell(aura: number, strength: number, agility: number): number {
  const choice = DEATH_CHOICE[aura];
  if (!choice) throw new Error(`aura ${aura} is not spell_item_death_choice's (I l.4601–4617)`);
  return strength > agility ? choice.strength : choice.agility;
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
 * The class lists of HandleProc (I l.5311–5323), every class's (the warriors, 11 Dec 2026): Strength of the Taunka 71484, Agility of the
 * Vrykul 71485, Power of the Taunka 71486, Aim of the Iron Dwarves 71491, Speed of the Vrykul 71492 (the enum, I l.154–158). The priest's,
 * mage's and warlock's are empty: the proc casts nothing (l.5330–5331).
 */
const DBW_LISTS: Readonly<Record<string, readonly number[]>> = {
  warrior: [71484, 71491, 71492], paladin: [71484, 71491, 71492], hunter: [71485, 71491, 71486], rogue: [71485, 71492, 71486], priest: [],
  deathknight: [71484, 71491, 71492], shaman: [71485, 71492, 71486], mage: [], warlock: [], druid: [71484, 71485, 71492],
};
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
      if (list.length === 0) return "prevent";
      castTriggered(c.world, actor, actor, pick(unitRng(c.world, actor), list), c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
};

// 71406 / 71545 Tiny Abomination in a Jar's Anger Capacitor (spell_item_tiny_abomination_in_a_jar, IT l.5860–5899; the Retribution Paladin,
// 11 Dec 2026): OnEffectProc of effect 0 (DUMMY; l.5869–5887): the actor casts Mote of Anger 71432 (no target, triggered by that aura
// effect); at 8 stacks they go and Manifest Anger, the main hand's 71433 at the action target, or with an off-hand weapon and roll_chance_i(50)
// the off hand's 71434 (not built: an error); PreventDefaultAction. AfterEffectRemove of effect 0 (l.5889–5892) removes the motes.
const MOTE_OF_ANGER = 71432, MANIFEST_ANGER_MAIN_HAND = 71433;
auraScripts["spell_item_tiny_abomination_in_a_jar"] = {
  effectProc: {
    0: (c) => {
      const actor = c.ev.actor;
      castTriggered(c.world, actor, null, MOTE_OF_ANGER, c.ev.at, { triggeredBy: c.spell });
      const motes = actor.auras.find((a) => a.spell === MOTE_OF_ANGER);
      if (!motes || (motes.stacks ?? 1) < 8) return "prevent";
      for (const a of actor.auras.filter((x) => x.spell === MOTE_OF_ANGER)) removeAuraEntry(c.world, actor, a, "default", c.ev.at);
      if (actor.sheet?.offHand) throw new Error(`${actor.name}: Manifest Anger's off-hand roll (IT l.5882–5884) is not built`);
      castTriggered(c.world, actor, c.ev.target, MANIFEST_ANGER_MAIN_HAND, c.ev.at, { triggeredBy: c.spell });
      return "prevent";
    },
  },
  afterRemove: { 0: (world, holder, _aura, _mode, at) => {
    for (const a of holder.auras.filter((x) => x.spell === MOTE_OF_ANGER)) removeAuraEntry(world, holder, a, "default", at);
  } },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_item_tiny_abomination_in_a_jar,
};

/** SPELL_TOC25_CASTER_TRINKET_NORMAL_STACK and _TRIGGER (I l.72–73): Reign of the Unliving's Mote of Flame and Pillar of Flame. */
const TOC25_CASTER_STACK = 67713, TOC25_CASTER_TRIGGER = 67714;
/** The heroic trinket's, Reign of the Unliving 47188's equip spell 67758 (the 264 gear, 22 Dec 2026): the same template over its own two spells. */
const TOC25_CASTER_HEROIC_STACK = 67759, TOC25_CASTER_HEROIC_TRIGGER = 67760;
// 67712 Item - Coliseum 25 Normal Caster Trinket, Reign of the Unliving 47182's equip spell (spell_item_toc25_caster_trinket_normal, the template
// spell_item_trinket_stack<67713, 67714>, I l.4628–4673; the Arcane Mage, 17 Dec 2026). Its spell_proc row (67712): a spell crit (hit mask 2) of
// DONE_SPELL_MAGIC_DMG_CLASS_NEG (0x10000) or DONE_SPELL_NONE_DMG_CLASS_NEG (0x1000) at HIT with a damage, cooldown 2 s.
// - OnEffectProc of effect 0 (PROC_TRIGGER_SPELL; l.4643–4656): PreventDefaultAction; the actor casts the stack 67713 at himself, triggered
//   (CastSpell(caster, StackSpell, aurEff) takes the aura effect pointer as the bool `triggered`, Unit.h l.1692: no triggering aura); with fewer stacks than effect 0's amount nothing more; else the stacks go
//   (RemoveAurasDueToSpell, AURA_REMOVE_BY_DEFAULT) and, with an action target, the actor casts 67714 at it, triggered, likewise.
// - AfterEffectRemove of effect 0 (REAL; l.4658–4661): the holder loses the stacks.
const trinketStack = (stackSpell: number, trigger: number, casts: readonly number[]): (typeof auraScripts)[string] => ({
  effectProc: {
    0: (c) => {
      const actor = c.ev.actor;
      castTriggered(c.world, actor, actor, stackSpell, c.ev.at);
      const stack = actor.auras.find((a) => a.spell === stackSpell);
      if (!stack || (stack.stacks ?? 1) < c.amount(0)) return "prevent";
      for (const a of actor.auras.filter((x) => x.spell === stackSpell)) removeAuraEntry(c.world, actor, a, "default", c.ev.at);
      if (c.ev.target) castTriggered(c.world, actor, c.ev.target, trigger, c.ev.at);
      return "prevent";
    },
  },
  afterRemove: { 0: (world, holder, _aura, _mode, at) => {
    for (const a of holder.auras.filter((x) => x.spell === stackSpell)) removeAuraEntry(world, holder, a, "default", at);
  } },
  prevents: [0],
  casts,
});
auraScripts["spell_item_toc25_caster_trinket_normal"] = trinketStack(TOC25_CASTER_STACK, TOC25_CASTER_TRIGGER, SCRIPT_CASTS.spell_item_toc25_caster_trinket_normal!);
auraScripts["spell_item_toc25_caster_trinket_heroic"] = trinketStack(TOC25_CASTER_HEROIC_STACK, TOC25_CASTER_HEROIC_TRIGGER, SCRIPT_CASTS.spell_item_toc25_caster_trinket_heroic!);

// 60510 Soul Preserver (spell_item_soul_preserver, spell_item.cpp l.4677–4721): OnEffectProc of effect 0 (PROC_TRIGGER_SPELL), the default
// prevented: the actor casts his class's at himself (druid 60512, paladin 60513, priest 60514, shaman 60515), triggered; another class none.
const SOUL_PRESERVER: Readonly<Record<string, number>> = { druid: 60512, paladin: 60513, priest: 60514, shaman: 60515 };
spellScripts["spell_item_soul_preserver"] = { casts: SCRIPT_CASTS.spell_item_soul_preserver };
auraScripts["spell_item_soul_preserver"] = {
  effectProc: {
    0: ({ world, ev }) => {
      const id = ev.actor.cls ? SOUL_PRESERVER[ev.actor.cls] : undefined;
      if (id !== undefined) castTriggered(world, ev.actor, ev.actor, id, ev.at);
      return "prevent";
    },
  },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_item_soul_preserver,
};

/** The Shadowmourne enum (I l.2586–2594). */
const SHADOWMOURNE_AURA = 71903, CHAOS_BANE_DAMAGE = 71904, SOUL_FRAGMENT = 71905, VISUAL_LOW = 72521, VISUAL_HIGH = 72523, CHAOS_BANE_BUFF = 73422;
const SPELL_BLOOD_PLAGUE = 55078;
/** SPELLFAMILY_DEATHKNIGHT (SharedDefines.h). */
const FAMILY_DEATHKNIGHT = 15;
/** Every held aura of `spell` on `unit` goes (Unit::RemoveAurasDueToSpell, AURA_REMOVE_BY_DEFAULT). */
function removeAurasDueToSpell(world: World, unit: Unit, spell: number, at: number): void {
  for (const a of unit.auras.filter((x) => x.spell === spell)) removeAuraEntry(world, unit, a, "default", at);
}
/** The holder's Soul Fragment stacks (GetAura(71905)->GetStackAmount), 0 without one. */
const fragmentStacks = (unit: Unit): number => { const a = unit.auras.find((x) => x.spell === SOUL_FRAGMENT); return a ? a.stacks ?? 1 : 0; };

// 71903 Item - Shadowmourne Legendary (spell_item_shadowmourne, I l.2596–2664; spell_script_names 71903; spell_proc 71903 (read 18 Dec 2026):
// ProcFlags 0, so the DBC's 20 (DONE_MELEE_AUTO_ATTACK | DONE_SPELL_MELEE_DMG_CLASS), SpellTypeMask DAMAGE, phase HIT, 12 procs per minute on
// the weapon's speed (procs.ts ppmChance)), the equip aura of Shadowmourne 49623's spellid_1 (the Unholy Death Knight, 18 Dec 2026).
// CheckProc (l.2610–2635): none while the holder has Chaos Bane's buff 73422; for an event with a spell: one whose damage info has 0 damage
// procs only with a family flag of 0x2 | 0x20 | 0x4000 in the first word (flag96::HasFlag), else a Death Knight spell only as Blood Plague
// 55078; an event without a spell (a white swing) procs. OnEffectProc on effect 0 (DUMMY, l.2637–2654): PreventDefaultAction; the holder
// casts Soul Fragment 71905 at itself, triggered, with this aura effect; with 10 or more fragments it casts Chaos Bane 71904 at the proc
// target (ProcEventInfo::GetProcTarget, the action target on the actor's side) and removes the fragments (Aura::Remove, BY_DEFAULT).
// AfterEffectRemove of effect 0 (REAL, l.2656–2659): the fragments go (an unequip; the engine's sheet aura is never removed in a fight).
auraScripts["spell_item_shadowmourne"] = {
  casts: SCRIPT_CASTS.spell_item_shadowmourne,
  prevents: [0],
  checkProc: (c) => {
    if (holds(c.holder, CHAOS_BANE_BUFF)) return false;
    const spell = c.ev.spell;
    if (!spell) return true;
    if (c.ev.damage !== null && c.ev.damage === 0) return (spell.familyFlags[0] & (0x2 | 0x20 | 0x4000)) !== 0;
    if (spell.family === FAMILY_DEATHKNIGHT && spell.id !== SPELL_BLOOD_PLAGUE) return false;
    return true;
  },
  effectProc: {
    0: (c) => {
      const holder = c.holder;
      castTriggered(c.world, holder, holder, SOUL_FRAGMENT, c.ev.at, { triggeredBy: c.spell, byAura: { holder, held: c.held, effect: 0 } });
      if (fragmentStacks(holder) >= 10) {
        castTriggered(c.world, holder, c.ev.target, CHAOS_BANE_DAMAGE, c.ev.at, { triggeredBy: c.spell, byAura: { holder, held: c.held, effect: 0 } });
        removeAurasDueToSpell(c.world, holder, SOUL_FRAGMENT, c.ev.at);
      }
      return "prevent";
    },
  },
  afterRemove: { 0: (world, holder, _aura, _mode, at) => removeAurasDueToSpell(world, holder, SOUL_FRAGMENT, at) },
};

/**
 * spell_item_shadowmourne_soul_fragment's OnStackChange (I l.2676–2695): by the new stack amount, 1: the holder casts Visual Low 72521 at
 * itself; 6: Visual Low goes and it casts Visual High 72523; 10: Visual High goes and it casts Chaos Bane's buff 73422; each triggered.
 */
function soulFragmentStackChange(world: World, holder: Unit, aura: Aura, at: number): void {
  switch (aura.stacks ?? 1) {
    case 1: castTriggered(world, holder, holder, VISUAL_LOW, at); break;
    case 6: removeAurasDueToSpell(world, holder, VISUAL_LOW, at); castTriggered(world, holder, holder, VISUAL_HIGH, at); break;
    case 10: removeAurasDueToSpell(world, holder, VISUAL_HIGH, at); castTriggered(world, holder, holder, CHAOS_BANE_BUFF, at); break;
    default: break;
  }
}
// 71905 Soul Fragment (spell_item_shadowmourne_soul_fragment, I l.2666–2710; spell_script_names 71905): AfterEffectApply of effect 0
// (MOD_STAT) with AURA_EFFECT_HANDLE_REAL | AURA_EFFECT_HANDLE_REAPPLY (l.2706): the stack change above on a new aura (afterApply) and on each
// added stack (Aura::ModStackAmount → SetStackAmount's REAPPLY, afterReapply); AfterEffectRemove of effect 0 (REAL, l.2697–2702, l.2707): the
// holder loses Visual Low and Visual High. The visuals are DUMMY auras (aura 4) without a HandleAuraDummy case: they change nothing in a fight (72521's
// TriggerSpell 31798 "Atiesh Visual" is not read for a DUMMY aura).
auraScripts["spell_item_shadowmourne_soul_fragment"] = {
  casts: SCRIPT_CASTS.spell_item_shadowmourne_soul_fragment,
  afterApply: { 0: soulFragmentStackChange },
  afterReapply: { 0: soulFragmentStackChange },
  afterRemove: { 0: (world, holder, _aura, _mode, at) => { removeAurasDueToSpell(world, holder, VISUAL_LOW, at); removeAurasDueToSpell(world, holder, VISUAL_HIGH, at); } },
};

/**
 * The Shadowmourne branch the Death Knight's strikes run after their own cast ("Xinef: Shadowmourne hack"): spell_dk_blood_caked_blade
 * (DK l.622–636) and spell_dk_scourge_strike's AfterHit (DK l.2283–2297), the same code: roll_chance_i(75) first, always one draw from the
 * actor's stream; then (a battleground is never the engine's map) the actor holds Shadowmourne's 71903 and not Chaos Bane's buff 73422: it
 * casts Soul Fragment 71905 at itself, triggered (no triggering aura); with 10 or more fragments it casts Chaos Bane 71904 at itself and
 * removes the fragments (Aura::Remove, BY_DEFAULT). The calling script declares 71905 and 71904 in its SCRIPT_CASTS.
 */
export function shadowmourneSoulFragment(world: World, actor: Unit, at: number): void {
  if (!rollChance(unitRng(world, actor), 75) || !holds(actor, SHADOWMOURNE_AURA) || holds(actor, CHAOS_BANE_BUFF)) return;
  castTriggered(world, actor, actor, SOUL_FRAGMENT, at);
  if (fragmentStacks(actor) >= 10) {
    castTriggered(world, actor, actor, CHAOS_BANE_DAMAGE, at);
    removeAurasDueToSpell(world, actor, SOUL_FRAGMENT, at);
  }
}

/**
 * Their positivity (SpellInfo::_IsPositiveEffect SI l.3057–3262 with _IsPositiveTarget l.3274–3292; none has SPELL_ATTR0_AURA_IS_DEBUFF or a
 * Mechanic; spell_custom_attr holds only 71904's SPELL_ATTR0_CU_SHARE_DAMAGE 8, which positivity does not read; Spell.dbc and acore_world
 * read 18 Dec 2026), as procs.ts isPositiveSpell answers it:
 * - Soul Fragment 71905 and Chaos Bane's buff 73422 (positive): MOD_STAT 29 of +30 and +270 (not below 0, l.3117–3128) at the caster;
 * - Visual Low 72521 and Visual High 72523 (positive): DUMMY 4 at the caster (no case of the aura switch; 72521's TriggerSpell 31798 is not
 *   read for an aura effect, l.3250–3255);
 * - Chaos Bane 71904 (negative): SCHOOL_DAMAGE alone (l.3091–3105) at TARGET_UNIT_DEST_AREA_ENEMY 16, a non-positive target.
 */
for (const id of [71905, 73422, 72521, 72523, 71904]) POSITIVITY_CHECKED.add(id);
// 64415 Val'anyr Hammer of Ancient Kings - Equip Effect (spell_item_valanyr_hammer_of_ancient_kings, I l.1638–1652; the Holy Priest's main
// hand, 17 Dec 2026; spell_proc 64415: ProcFlags 279552, SpellTypeMask 2 (heal), SpellPhaseMask 2 (hit), cooldown 45 s, base l.786):
// CheckProc: a heal info with a heal above 0 (l.1643–1646). The default PROC_TRIGGER_SPELL casts Blessing of Ancient Kings 64411.
auraScripts["spell_item_valanyr_hammer_of_ancient_kings"] = {
  checkProc: (c) => (c.ev.heal ?? 0) > 0,
  casts: SCRIPT_CASTS.spell_item_valanyr_hammer_of_ancient_kings,
};

/** SPELL_PROTECTION_OF_ANCIENT_KINGS (I l.1678): the absorb. */
const PROTECTION_OF_ANCIENT_KINGS = 64413;
// 64411 Blessing of Ancient Kings (spell_item_blessing_of_ancient_kings, I l.1675–1728; spell_proc 64411 base l.785: ProcFlags 279552,
// SpellTypeMask 2, SpellPhaseMask 2):
// - CheckProc: a proc target (GetProcTarget, l.1690–1693; procTargetOf as the priest's Divine Aegis);
// - HandleProc of effect 0 (DUMMY), PreventDefaultAction (l.1695–1722): without a heal info nothing; absorb = CalculatePct(GetHeal(), 15.0f)
//   (int32 of a float; GetHeal the whole heal, its overheal included); when the proc target holds 64413's effect 0 (GetAuraEffect by id, any
//   caster: "all heals contribute to one bubble"), absorb += its amount (counted down as it absorbs), above 20000 it is set to 200000 as the
//   script is written ("...but Blizz wrote this instead. See #23152", l.1708–1711: AzerothCore's, followed here), SetAmount and RefreshDuration
//   of that aura, and nothing is cast; else the holder (GetTarget) casts 64413 at the proc target, triggered, base point 0 = absorb, with the
//   aura effect.
auraScripts["spell_item_blessing_of_ancient_kings"] = {
  checkProc: (c) => procTargetOf(c.holder, c.ev) !== null,
  prevents: [0],
  effectProc: {
    0: (c) => {
      if (c.ev.heal === undefined) return "prevent";
      const target = procTargetOf(c.holder, c.ev)!;
      let absorb = Math.trunc(Math.fround(Math.fround(Math.trunc(c.ev.heal) * 15) / 100));
      const held = target.auras.find((a) => a.spell === PROTECTION_OF_ANCIENT_KINGS);
      if (held) {
        const e = recordOf(PROTECTION_OF_ANCIENT_KINGS)!.effects.find((x) => x.i === 0)!;
        absorb += heldAmount(held, e);
        if (absorb > 20000) absorb = 200000;
        held.amounts = { ...(held.amounts ?? {}), 0: absorb };
        refreshDuration(c.world, target, held, c.ev.at);
        return "prevent";
      }
      castTriggered(c.world, c.holder, target, PROTECTION_OF_ANCIENT_KINGS, c.ev.at, { amounts: { 0: absorb }, triggeredBy: c.spell, ...(c.held ? { byAura: { holder: c.holder, held: c.held, effect: 0 } } : {}) });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_item_blessing_of_ancient_kings,
};

/** ProcEventInfo::GetProcTarget: the action target in the actor's event (U l.12577), the actor in the action target's (l.12593). */
function procTargetOf(holder: Unit, ev: { actor: Unit; target: Unit | null }): Unit | null {
  return holder === ev.actor ? ev.target : ev.actor;
}
