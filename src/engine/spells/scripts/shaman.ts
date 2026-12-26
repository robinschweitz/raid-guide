// The Elemental Shaman's AzerothCore scripts (spell_shaman.cpp, "SHA" below), the manual starter's kit and its premade's talents.
import { touchAllAuras } from "../auraDue.ts";
import { auraScripts, spellScripts } from "../hooks.ts";
import { castTriggered } from "../cast.ts";
import { chainOf, rankOf, recordOf, spellInfo } from "../data.ts";
import { healingDone } from "../heal.ts";
import { addPct, auraEffectsOf } from "../mods.ts";
import { dropCharge, maxTicks, reduceStacks, totalTicksOf } from "../auras.ts";
import { castDelayedWithPeriodicAmount } from "./delayedPeriodic.ts";
import { casterState } from "../state.ts";
import { removeAuraEntry } from "../../combat.ts";
import { range, unitRng } from "../../rng.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { byHealthPct, pctOf } from "./common.ts";
import type { Unit } from "../../types.ts";
import { calcValue, spellBaseDamageBonusDone } from "../damage.ts";
import { attackSpeedOf } from "../swing.ts";
import { totalAttackPower } from "../../character/sheet.ts";
import { PROC } from "../procs.ts";
import { AURA, auraSum } from "../mods.ts";
import { recalculateScaling, FERAL_SPIRIT_SCALING } from "../../character/petSheet.ts";

/** SPELL_SHAMAN_* (SHA l.36–107). */
const GLYPH_OF_THUNDERSTORM = 62132, LAVA_FLOWS_R1 = 51480, LAVA_FLOWS_TRIGGERED_R1 = 64694, LIGHTNING_SHIELD_DAMAGE_R1 = 26364;
const LIGHTNING_OVERLOAD_LB = 45284, LIGHTNING_OVERLOAD_CL = 45297, RG_OVERLOAD_LB = 49240, RG_OVERLOAD_CL = 49269;
/** SHAMAN_ICON_ID_SHAMAN_LAVA_FLOW (SHA l.94); SPELLFAMILY_SHAMAN 11; SPELL_AURA_DUMMY 4. */
const f = Math.fround;
const AURA_PERIODIC_HEAL = 8, AURA_ADD_PCT_MODIFIER = 108;
const ICON_LAVA_FLOW = 3087, FAMILY_SHAMAN = 11, AURA_DUMMY = 4, AURA_PERIODIC_DAMAGE = 3;
/** PROC_EX_CRITICAL_HIT (the hit mask's critical bit, SpellMgr.h). */
const CRITICAL_HIT = 0x2;

/** The spells a unit holds: its sheet's passives and its runner auras. */
const held = (unit: Unit): number[] => [...(unit.sheet?.auras ?? []), ...unit.auras.map((a) => a.spell)];

/** SpellMgr::GetSpellWithRank(first, rank): the chain's rank, an error outside it. */
function withRank(first: number, rank: number): number {
  const id = chainOf(first)[rank - 1];
  if (id === undefined) throw new Error(`spell ${first}: no rank ${rank} exported (scripts/casts.ts SCRIPT_RANK_CHAINS)`);
  return id;
}

// -8050 Flame Shock (spell_sha_flame_shock SHA l.809–837): AfterDispel, the caster's Lava Flows (GetDummyAuraEffect(SHAMAN, 3087, 0)), a
// rank of 51480, casts its rank of 64694 at itself, triggered.
auraScripts.spell_sha_flame_shock = {
  casts: SCRIPT_CASTS.spell_sha_flame_shock,
  afterDispel(world, _holder, aura, _removed, at) {
    const caster = world.units[aura.source];
    if (!caster) return;
    const lavaFlows = held(caster).find((id) => { const r = recordOf(id); return r?.family === FAMILY_SHAMAN && r.icon === ICON_LAVA_FLOW && r.effects.some((e) => e.i === 0 && e.aura === AURA_DUMMY); });
    if (lavaFlows === undefined || !chainOf(LAVA_FLOWS_R1).includes(lavaFlows)) return;
    castTriggered(world, caster, caster, withRank(LAVA_FLOWS_TRIGGERED_R1, rankOf(lavaFlows)), at);
  },
};

// -51490 Thunderstorm (spell_sha_thunderstorm SHA l.1253–1268): OnEffectHitTarget on effect 2 (KNOCK_BACK), the Glyph of Thunderstorm
// prevents the knockback. Without the glyph the knockback is not built (an error).
spellScripts.spell_sha_thunderstorm = {
  casts: SCRIPT_CASTS.spell_sha_thunderstorm,
  effectHitTarget: {
    2: (_world, caster) => {
      if (!held(caster).includes(GLYPH_OF_THUNDERSTORM)) throw new Error(`${caster.name}: Thunderstorm's knockback without its glyph (SHA l.1257–1262) is not built`);
      return "prevent";
    },
  },
};

// -324 Lightning Shield (spell_sha_lightning_shield SHA l.1838–1866): CheckProc an action target; OnEffectProc 0 PreventDefaultAction, the
// holder (the action target) casts its rank of 26364 at the actor, by its aura (not triggered: CastSpell with the aura effect, triggered).
auraScripts.spell_sha_lightning_shield = {
  casts: SCRIPT_CASTS.spell_sha_lightning_shield,
  prevents: [0],
  checkProc: (c) => c.ev.target !== null,
  effectProc: {
    0: (c) => {
      castTriggered(c.world, c.ev.target!, c.ev.actor, withRank(LIGHTNING_SHIELD_DAMAGE_R1, rankOf(c.spell)), c.ev.at, { triggeredBy: c.spell });
      return "prevent";
    },
  },
};

// -16164 Elemental Focus (spell_sha_elemental_focus SHA l.988–1008): CheckProc refuses Frostbrand and Flametongue Attack (family flags[0]
// 0x1200000).
auraScripts.spell_sha_elemental_focus = {
  casts: SCRIPT_CASTS.spell_sha_elemental_focus,
  checkProc: (c) => !(c.ev.spell && c.ev.spell.family === FAMILY_SHAMAN && (c.ev.spell.familyFlags[0]! & 0x1200000)),
};

// -30675 Lightning Overload (spell_sha_lightning_overload SHA l.1405–1460): CheckProc a spell, a player holder, an action target, Lightning
// Bolt or Chain Lightning (flags[0] & 0x3), Chain Lightning only at roll_chance_i(33); OnEffectProc 0 (DUMMY) PreventDefaultAction, then
// half the damage (half again for a critical hit) as basepoints 0 of 45297 (Chain Lightning) or 45284, cast at the target, triggered.
// Rising Gods (World.profile "rising-gods"), from the 22 Elemental Shaman kills on uwu-logs (Marrowgar, Deathwhisper, Saurfang in all modes,
// December 2026; tools/uwu-rotations.ts' cache): the rank's own copy 49240 or 49269 with its own points and coefficient (Spell.dbc), never 45284 or
// 45297; and an overloaded Lightning Bolt overloads again at the same chance: 736 overloads on 1625 bolts (45 %, AzerothCore's 33 % at most),
// and 1075, 410, 105, 26 and 9 bolts with 0, 1, 2, 3 and more (a chain at 1/3: 1083, 361, 120, 40, 20), the later ones as strong as the first
// (0.62 and 0.60 of a bolt). Not seen in the logs and left as AzerothCore's: whether an overloaded Chain Lightning overloads again.
auraScripts.spell_sha_lightning_overload = {
  casts: SCRIPT_CASTS.spell_sha_lightning_overload,
  prevents: [0],
  checkProc: (c) => {
    const spell = c.ev.spell;
    if (!spell || c.holder.kind !== "player" || !c.ev.target) return false;
    if ((spell.familyFlags[0]! & 0x3) === 0) return false;
    if (spell.familyFlags[0]! & 0x2) return range(unitRng(c.world, c.holder), 1, 100) <= 33;     // roll_chance_i: urand(1, 100) <= chance
    return true;
  },
  effectProc: {
    0: (c) => {
      const spell = c.ev.spell, target = c.ev.target;
      if (!spell || !target || c.ev.damage === null) return "prevent";
      if (c.world.profile === "rising-gods") {
        castTriggered(c.world, c.holder, target, spell.familyFlags[0]! & 0x2 ? RG_OVERLOAD_CL : RG_OVERLOAD_LB, c.ev.at, { triggeredBy: c.spell });
        return "prevent";
      }
      let damage = c.ev.damage;
      if (c.ev.hitMask & CRITICAL_HIT) damage = Math.trunc(damage / 2);
      damage = Math.trunc(damage / 2);
      castTriggered(c.world, c.holder, target, spell.familyFlags[0]! & 0x2 ? LIGHTNING_OVERLOAD_CL : LIGHTNING_OVERLOAD_LB, c.ev.at, { amounts: { 0: damage }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

// 63280 Glyph of Totem of Wrath (spell_sha_glyph_of_totem_of_wrath): scripts/totems.ts with the totems (17 Dec 2026).

// 70817 Item - Shaman T10 Elemental 4P Bonus (spell_sha_t10_elemental_4p_bonus SHA; spell_proc 70817: SpellFamilyMask1 0x1000, Lava
// Burst): OnEffectProc 0 PreventDefaultAction; the actor's Flame Shock on the action target (PERIODIC_DAMAGE, SHAMAN flags[0] 0x10000000,
// by the actor) gains the amount in seconds; a duration past the maximum becomes the maximum (SetMaxDuration), so its total ticks
// (AuraEffect::GetTotalTicks SAE l.7094: the maximum over the amplitude) grow with it.
// Rising Gods: every second gained ticks. AzerothCore's total ticks only grow when the new duration passes the maximum, so an extended Flame
// Shock stays on without ticking (30 s with 7 ticks); on uwu-logs it ticks up to 22–31 s after its cast with no pause (22 Elemental kills, December 2026).
auraScripts.spell_sha_t10_elemental_4p_bonus = {
  casts: SCRIPT_CASTS.spell_sha_t10_elemental_4p_bonus,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const target = c.ev.target;
      if (!target) return "prevent";
      const flameShock = target.auras.find((a) => {
        if (a.source !== c.ev.actor.id) return false;
        const r = recordOf(a.spell);
        return r?.family === FAMILY_SHAMAN && (r.familyFlags[0]! & 0x10000000) !== 0 && r.effects.some((e) => e.aura === AURA_PERIODIC_DAMAGE);
      });
      if (!flameShock || flameShock.max === undefined || flameShock.until === Infinity) return "prevent";
      const newUntil = flameShock.until + c.amount(0) * 1000;
      flameShock.until = newUntil;
      touchAllAuras();
      const newDuration = newUntil - c.ev.at;
      if (newDuration > flameShock.max) {
        flameShock.max = newDuration;
        for (const p of flameShock.periodic ? [flameShock.periodic, ...(flameShock.periodicAlso ?? [])] : flameShock.periodicAlso ?? []) {
          if (p.total !== undefined) p.total = totalTicksOf(newDuration, p.every);
        }
      }
      if (c.world.profile === "rising-gods") {
        for (const p of flameShock.periodic ? [flameShock.periodic, ...(flameShock.periodicAlso ?? [])] : flameShock.periodicAlso ?? []) {
          if (p.total !== undefined && p.next <= newUntil) p.total = Math.max(p.total, (p.tick ?? 0) + 1 + Math.floor((newUntil - p.next) / p.every));
        }
      }
      return "prevent";
    },
  },
};

/** SPELL_SHAMAN_ELEMENTAL_MASTERY (SHA enum). */
const ELEMENTAL_MASTERY = 16166;
// 70811 Item - Shaman T10 Elemental 2P Bonus (spell_sha_item_t10_elemental_2p_bonus SHA; spell_proc 70811: SpellFamilyMask0 0x3, Lightning
// Bolt and Chain Lightning): OnEffectProc 0 PreventDefaultAction; a player holder's Player::ModifySpellCooldown(16166, −amount) (P
// l.11294–11307): the cooldown's end moves by the amount when one is kept (an end in the past stays a ready spell).
auraScripts.spell_sha_item_t10_elemental_2p_bonus = {
  casts: SCRIPT_CASTS.spell_sha_item_t10_elemental_2p_bonus,
  prevents: [0],
  effectProc: {
    0: (c) => {
      if (c.holder.kind !== "player") return "prevent";
      const state = casterState(c.holder);
      const end = state?.cooldowns[ELEMENTAL_MASTERY];
      if (state && end !== undefined) state.cooldowns[ELEMENTAL_MASTERY] = end - c.amount(0);
      return "prevent";
    },
  },
};

/** SPELL_SHAMAN_ELEMENTAL_OATH (SHA enum), its first rank. */
const ELEMENTAL_OATH_R1 = 51466;
// 16246 Clearcasting (spell_sha_clearcasting SHA): DoEffectCalcAmount on effect 1 (MOD_DAMAGE_PERCENT_DONE), the holder's own Elemental Oath
// (GetAuraOfRankedSpell(51466, its own guid): the talent's passive) gives its effect 1's CalcValue (10 at rank 2), else the DBC's 0.
auraScripts.spell_sha_clearcasting = {
  casts: SCRIPT_CASTS.spell_sha_clearcasting,
  calcAmount: {
    1: (c) => {
      const oath = held(c.holder).find((id) => chainOf(ELEMENTAL_OATH_R1).includes(id));
      if (oath === undefined) return c.amount;
      const e = recordOf(oath)!.effects.find((x) => x.i === 1);
      if (!e) throw new Error(`Elemental Oath ${oath}: no effect 1`);
      return e.points;
    },
  },
};

/**
 * 55459 Chain Heal (spell_sha_chain_heal SHA): OnEffectHitTarget 0 (HEAL). The script's firstHeal and riptide live for one cast: at its first
 * hit target, the caster's PERIODIC_HEAL of the shaman family with flags[2] 0x10 (Riptide) on that unit is removed and sets riptide; every
 * hit after that (the first included) heals × 1.25 (SetHitHeal). The chain's hits land in one ms, in target order, so the cast is the caster's
 * hits at one ms (chainHealCast).
 */
const chainHealCast = new WeakMap<Unit, { at: number; riptide: boolean }>();
spellScripts.spell_sha_chain_heal = {
  casts: SCRIPT_CASTS.spell_sha_chain_heal,
  healHitTarget: {
    0: (world, caster, target, _spell, heal, at) => {
      let state = chainHealCast.get(caster);
      if (!state || state.at !== at) {
        state = { at, riptide: false };
        chainHealCast.set(caster, state);
        const riptide = target.auras.find((a) => a.source === caster.id && recordOf(a.spell)?.family === FAMILY_SHAMAN
          && (recordOf(a.spell)!.familyFlags[2]! & 0x10) !== 0 && recordOf(a.spell)!.effects.some((e) => e.aura === AURA_PERIODIC_HEAL));
        if (riptide) { state.riptide = true; removeAuraEntry(world, target, riptide, "default", at); }
      }
      return state.riptide ? Math.trunc(f(heal * f(1.25))) : heal;
    },
  },
};

/** SPELL_SHAMAN_EARTH_SHIELD_HEAL, SPELL_SHAMAN_GLYPH_OF_EARTH_SHIELD (SHA enum); Improved Shields' icon (the script's GetAuraEffect). */
const EARTH_SHIELD_HEAL = 379, GLYPH_OF_EARTH_SHIELD = 63279, ICON_IMPROVED_SHIELDS = 19;
/** The holder's cooldown of 379 (Unit::AddSpellCooldown(379, 0, 3500) and HasSpellCooldown): its end (Unit.ai: part of the world, so a restored run has it). */
const earthShieldCooldown = (holder: Unit): number => (holder.ai.earthShieldCooldown as number | undefined) ?? -Infinity;
/**
 * 974 Earth Shield and its ranks (spell_sha_earth_shield SHA):
 * - DoEffectCalcAmount 0 (DUMMY): with a caster, SpellHealingBonusDone(owner, spell, amount, HEAL, 0); the caster's Glyph of Earth Shield
 *   (63279 effect 0) adds its percent (AddPct); the part above the base amount takes Improved Shields' share (the caster's ADD_PCT_MODIFIER
 *   of the shaman family with icon 19, effect 1: ApplyPct of the difference, added again);
 * - DoCheckProc: the holder has no cooldown of 379;
 * - OnEffectProc 0: PreventDefaultAction; the holder casts 379 at itself, triggered, basepoints 0 the amount, the shaman as original
 *   caster (CastCustomSpell with GetCasterGUID); the holder's 379 cooldown of 3.5 s.
 */
auraScripts.spell_sha_earth_shield = {
  casts: SCRIPT_CASTS.spell_sha_earth_shield,
  prevents: [0],
  calcAmount: {
    0: (c) => {
      const base = c.amount;
      let amount = healingDone(c.caster, c.holder, spellInfo(c.spell), c.i, base, undefined, { kind: "direct" });
      const glyph = auraEffectsOf(c.caster).find((e) => e.spell === GLYPH_OF_EARTH_SHIELD && e.i === 0);
      if (glyph) amount = addPct(amount, glyph.amount, true);
      const extra = amount - base;
      if (extra) {
        const improved = auraEffectsOf(c.caster).find((e) => e.aura === AURA_ADD_PCT_MODIFIER && e.family === FAMILY_SHAMAN && e.i === 1 && recordOf(e.spell)?.icon === ICON_IMPROVED_SHIELDS);
        if (improved) amount += Math.trunc(f(f(extra * improved.amount) / 100));
      }
      return amount;
    },
  },
  checkProc: (c) => earthShieldCooldown(c.holder) <= c.ev.at,
  effectProc: {
    0: (c) => {
      castTriggered(c.world, c.holder, c.holder, EARTH_SHIELD_HEAL, c.ev.at, { amounts: { 0: c.amount(0) }, triggeredBy: c.spell, originalCaster: c.caster.id });
      c.holder.ai.earthShieldCooldown = c.ev.at + 3500;
      return "prevent";
    },
  },
};

/** SPELL_SHAMAN_TIDAL_FORCE_CRIT (SHA enum). */
const TIDAL_FORCE_CRIT = 55166;
// 55198 Tidal Force (spell_sha_tidal_force_dummy SHA; spell_proc 55198: Healing Wave, Lesser Healing Wave and Chain Heal (mask 0x1C0), a heal
// (SpellTypeMask 2) at its hit (phase 2) that crits (HitMask 2), 3 charges): OnEffectProc 0 PreventDefaultAction; the actor's 55166 loses a
// stack (RemoveAuraFromStack: any caster's, the first found).
auraScripts.spell_sha_tidal_force_dummy = {
  casts: SCRIPT_CASTS.spell_sha_tidal_force_dummy,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const crit = c.ev.actor.auras.find((a) => a.spell === TIDAL_FORCE_CRIT);
      if (crit) reduceStacks(c.world, c.ev.actor, crit, 1, c.ev.at, "default");
      return "prevent";
    },
  },
};

const AURA_PROC_TRIGGER_SPELL = 42;
// -16180 Improved Water Shield (spell_sha_imp_water_shield SHA; spell_proc -16180: Healing Wave, Lesser Healing Wave, Chain Heal (mask0
// 0x1C0) and Riptide (mask2 0x10), a heal at its hit that crits):
// - DoCheckProc: a spell; roll_chance_i of 100, 60 for Lesser Healing Wave (flags[0] 0x80), 30 for Chain Heal (flags[0] 0x100);
// - OnEffectProc 0: PreventDefaultAction; the actor's own PROC_TRIGGER_SPELL of the shaman family with flags[1] 0x20 (Water Shield) gives its
//   trigger spell, which the actor casts with no target, triggered, by this aura effect.
auraScripts.spell_sha_imp_water_shield = {
  casts: SCRIPT_CASTS.spell_sha_imp_water_shield,
  prevents: [0],
  checkProc: (c) => {
    const spell = c.ev.spell;
    if (!spell) return false;
    const chance = spell.familyFlags[0]! & 0x80 ? 60 : spell.familyFlags[0]! & 0x100 ? 30 : 100;
    return range(unitRng(c.world, c.holder), 1, 100) <= chance;
  },
  effectProc: {
    0: (c) => {
      const actor = c.ev.actor;
      for (const a of actor.auras) {
        if (a.source !== actor.id) continue;
        const r = recordOf(a.spell);
        if (r?.family !== FAMILY_SHAMAN || !(r.familyFlags[1]! & 0x20)) continue;
        const e = r.effects.find((x) => x.aura === AURA_PROC_TRIGGER_SPELL);
        if (!e) continue;
        castTriggered(c.world, actor, null, e.trigger, c.ev.at, { triggeredBy: c.spell });
        break;
      }
      return "prevent";
    },
  },
};

/** SPELL_SHAMAN_ANCESTRAL_AWAKENING_HEAL (the raid search 52759) and _PROC (the heal 52752), SHA enum. */
const ANCESTRAL_AWAKENING_SEARCH = 52759, ANCESTRAL_AWAKENING_HEAL = 52752;
// -51556 Ancestral Awakening (spell_sha_ancestral_awakening SHA; spell_proc -51556: Healing Wave, Lesser Healing Wave (mask0 0xC0) and Riptide
// (mask2 0x10), a heal at its hit that crits): OnEffectProc 0 PreventDefaultAction; with a heal, the holder casts 52759 at itself, triggered,
// by this aura effect, basepoints 0 CalculatePct(the heal, the amount).
auraScripts.spell_sha_ancestral_awakening = {
  casts: SCRIPT_CASTS.spell_sha_ancestral_awakening,
  prevents: [0],
  effectProc: {
    0: (c) => {
      if (!c.ev.heal) return "prevent";
      castTriggered(c.world, c.holder, c.holder, ANCESTRAL_AWAKENING_SEARCH, c.ev.at, { amounts: { 0: pctOf(c.ev.heal, c.amount(0)) }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};
// 52759 Ancestral Awakening's search (spell_sha_ancestral_awakening_proc SHA): OnObjectAreaTargetSelect 0 (TARGET_UNIT_CASTER_AREA_RAID): of two
// or more, the lowest health share alone (HealthPctOrderPred, a stable sort); OnEffectHitTarget 0 (DUMMY): the caster casts 52752 at the hit
// unit, triggered, basepoints 0 the effect value.
spellScripts.spell_sha_ancestral_awakening_proc = {
  casts: SCRIPT_CASTS.spell_sha_ancestral_awakening_proc,
  areaTargets: { 0: (_world, _caster, targets) => (targets.length < 2 ? targets : [[...targets].sort(byHealthPct)[0]!]) },
  effectHitTarget: {
    0: (world, caster, target, _spell, value, at) => {
      castTriggered(world, caster, target, ANCESTRAL_AWAKENING_HEAL, at, { amounts: { 0: value }, triggeredBy: ANCESTRAL_AWAKENING_SEARCH });
    },
  },
};

// 63279 Glyph of Earth Shield (spell_sha_glyph_of_earth_shield SHA; spell_proc 63279: Earth Shield (mask1 0x400), a spell without damage or
// heal (SpellTypeMask 4) at its hit, the DBC's ProcFlags 0x4000): OnEffectProc 0 PreventDefaultAction; the action target's Earth Shield
// effect 0 by the actor (GetAuraEffect(the proc spell, EFFECT_0, the actor)) takes AddPct of the glyph's amount (SetAmount). Earth Shield's
// own DoEffectCalcAmount added the glyph already (its WORKAROUND): AzerothCore applies both, so this does too [I; docs/GAPS.md].
auraScripts.spell_sha_glyph_of_earth_shield = {
  casts: SCRIPT_CASTS.spell_sha_glyph_of_earth_shield,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const spell = c.ev.spell, target = c.ev.target;
      if (!spell || !target) return "prevent";
      const es = target.auras.find((a) => a.spell === spell.id && a.source === c.ev.actor.id);
      if (!es?.amounts || es.amounts[0] === undefined) return "prevent";
      es.amounts[0] = addPct(es.amounts[0], c.amount(0), true);
      return "prevent";
    },
  },
};

/** The Shaman T10 Restoration 4P's HoT (the script's triggered_spell_id). */
const T10_RESTO_HOT = 70809;
// 70808 Item - Shaman T10 Restoration 4P Bonus (spell_sha_t10_restoration_4p_bonus SHA; spell_proc 70808: Chain Heal (mask0 0x100), a heal at
// its hit that crits): DoCheckProc an actor and a proc target; OnEffectProc 0 PreventDefaultAction; with a heal, CalculatePct(the heal, the
// amount) / 70809's GetMaxTicks, and the proc target's CastDelayedSpellWithPeriodicAmount(the holder, 70809, PERIODIC_HEAL, that) with effect
// 0 (scripts/delayedPeriodic.ts).
auraScripts.spell_sha_t10_restoration_4p_bonus = {
  casts: SCRIPT_CASTS.spell_sha_t10_restoration_4p_bonus,
  prevents: [0],
  checkProc: (c) => c.ev.target !== null,
  effectProc: {
    0: (c) => {
      if (!c.ev.heal || !c.ev.target) return "prevent";
      const ticks = maxTicks(spellInfo(T10_RESTO_HOT));
      if (ticks <= 0) throw new Error("Shaman T10 4P: 70809 has no ticks");
      castDelayedWithPeriodicAmount(c.world, c.ev.target, c.holder, T10_RESTO_HOT, Math.trunc(pctOf(c.ev.heal, c.amount(0)) / ticks), c.ev.at, AURA_PERIODIC_HEAL);
      return "prevent";
    },
  },
};

// ---- The Enhancement Shaman (manual starter, 11 Dec 2026) ----

/** SPELL_SHAMAN_WINDFURY_WEAPON_R1, _WINDFURY_ATTACK_MH, _OH, _FLAMETONGUE_ATTACK, _SHAMANISTIC_RAGE_PROC, _MAELSTROM_POWER, _T10_ENHANCEMENT_4P_BONUS (SHA l.77–86). */
const WINDFURY_WEAPON_R1 = 8232, WINDFURY_ATTACK_MH = 25504, WINDFURY_ATTACK_OH = 33750, FLAMETONGUE_ATTACK = 10444, SHAMANISTIC_RAGE_PROC = 30824,
  MAELSTROM_POWER = 70831, T10_ENHANCEMENT_4P = 70832;
/** SPELL_SHAMAN_STORMSTRIKE, SPELL_SHAMAN_LAVA_LASH (SHA l.68–69). */
const STORMSTRIKE = 17364, LAVA_LASH = 60103;
/** SPELL_SCHOOL_MASK_FIRE. */
const FIRE = 4;

/** Unit::GetTotalAttackPowerValue(BASE_ATTACK) of a runner (its sheet's). */
function attackPower(unit: Unit): number {
  if (!unit.sheet) throw new Error(`${unit.name}: attack power without a sheet`);
  return totalAttackPower(unit.sheet);
}
/** Unit::GetAttackTime (Unit.h l.923–927): uint32(UNIT_FIELD_BASEATTACKTIME / m_modAttackSpeedPct) of the hand. */
const attackTime = (unit: Unit, hand: 0 | 1): number => { const { field, pct } = attackSpeedOf(unit, hand); return Math.trunc(Math.fround(field / pct)); };

/**
 * A weapon imbue's hand (Player::GetAttackBySlot of the aura's cast item, SHA l.1545–1547, l.2131–2133): the held imbue aura's slot
 * (sheet.ts imbueSlots: 16 the main hand, 17 the off hand). An imbue aura without its slot is not built.
 */
function imbueHand(unit: Unit, spell: number): 0 | 1 {
  const slot = unit.sheet?.imbueSlots?.[spell];
  if (slot === undefined) throw new Error(`${unit.name}: the imbue aura ${spell} without its cast item (sheet.ts imbueSlots)`);
  if (slot !== 16 && slot !== 17) throw new Error(`${unit.name}: the imbue aura ${spell} on slot ${slot}, not a melee weapon`);
  return slot === 16 ? 0 : 1;
}
/** CheckProc of the weapon imbues (SHA l.1537–1556, l.2120–2141): a player; its hand's DONE_MAINHAND_ATTACK or DONE_OFFHAND_ATTACK. */
function imbueCheck(c: { holder: Unit; spell: number; ev: { typeMask: number } }): boolean {
  if (c.holder.kind !== "player") return false;
  const hand = imbueHand(c.holder, c.spell);
  return (c.ev.typeMask & (hand === 0 ? PROC.DONE_MAINHAND_ATTACK : PROC.DONE_OFFHAND_ATTACK)) !== 0;
}

// 33757 Windfury Weapon's aura (spell_sha_windfury_weapon, SHA l.2105–2167): CheckProc imbueCheck; OnEffectProc of effect 0 (DUMMY), the default
// prevented: an action target; the cast item's slot picks 25504 (main hand) or 33750; bonus = Windfury Weapon rank 1's effect 1 CalcValue (AzerothCore
// reads rank 1, 46, whatever rank enchanted: docs/GAPS.md), int32(bonus × GetAttackTime(the hand) / 1000.f); two casts of it at the target with
// base point 0 = bonus, triggered. spell_proc: a 3 s cooldown; the 20 % is the enchant's amount (SpellItemEnchantment 3787).
auraScripts.spell_sha_windfury_weapon = {
  casts: SCRIPT_CASTS.spell_sha_windfury_weapon,
  prevents: [0],
  checkProc: (c) => imbueCheck(c),
  effectProc: {
    0: (c) => {
      const target = c.ev.target;
      if (!target) return "prevent";
      const hand = imbueHand(c.holder, c.spell);
      const r1 = recordOf(WINDFURY_WEAPON_R1);
      if (!r1) throw new Error("Windfury Weapon rank 1 8232 is not exported (casts.ts SCRIPT_READS)");
      const value = calcValue(c.holder, { ...r1, id: WINDFURY_WEAPON_R1 }, 1, unitRng(c.world, c.holder));
      const bonus = Math.trunc(Math.fround(Math.fround(value * attackTime(c.holder, hand)) / 1000));
      const id = hand === 0 ? WINDFURY_ATTACK_MH : WINDFURY_ATTACK_OH;
      castTriggered(c.world, c.holder, target, id, c.ev.at, { amounts: { 0: bonus }, triggeredBy: c.spell });
      castTriggered(c.world, c.holder, target, id, c.ev.at, { amounts: { 0: bonus }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

// -10400 Flametongue Weapon's aura (spell_sha_flametongue_weapon, SHA l.1528–1598): CheckProc imbueCheck; OnEffectProc of effect 0 (DUMMY), the
// default prevented: the hand from the proc's type (OFFHAND, else the main hand); basePoints = float(CalcValue of the effect); fireDamage =
// basePoints / 100 × the attack time in seconds, clipped to [basePoints / 77, basePoints / 25]; the spell power bonus = SpellBaseDamageBonusDone(fire)
// + the target's MOD_DAMAGE_TAKEN of fire, × 0.03811 × the attack time; 10444 at the action target with base point 0 int32(fire + bonus), triggered.
auraScripts.spell_sha_flametongue_weapon = {
  casts: SCRIPT_CASTS.spell_sha_flametongue_weapon,
  prevents: [0],
  checkProc: (c) => imbueCheck(c),
  effectProc: {
    0: (c) => {
      const target = c.ev.target;
      if (!target) throw new Error(`${c.holder.name}: Flametongue's proc without an action target`);
      const hand: 0 | 1 = c.ev.typeMask & PROC.DONE_OFFHAND_ATTACK ? 1 : 0;
      const f = Math.fround;
      const basePoints = f(calcValue(c.holder, { ...recordOf(c.spell)!, id: c.spell }, 0, unitRng(c.world, c.holder)));
      const speed = f(attackTime(c.holder, hand) / f(1000));
      let fire = f(f(basePoints / 100) * speed);
      const lo = f(basePoints / 77), hi = f(basePoints / 25);
      fire = fire < lo ? lo : fire > hi ? hi : fire;
      let bonus = f(spellBaseDamageBonusDone(c.holder, FIRE));
      bonus = f(bonus + auraSum(target, AURA.MOD_DAMAGE_TAKEN, (e) => (e.misc & FIRE) !== 0));
      bonus = f(bonus * f(f(0.03811) * speed));
      castTriggered(c.world, c.holder, target, FLAMETONGUE_ATTACK, c.ev.at, { amounts: { 0: Math.trunc(f(fire + bonus)) }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

/** The Flametongue Weapon aura's DUMMY of the shaman family, flag [0] 0x200000 (SHA l.1046). */
const holdsFlametongue = (unit: Unit): boolean => auraEffectsOf(unit).some((e) => e.aura === AURA_DUMMY && e.family === FAMILY_SHAMAN && (e.classMask[0]! & 0x200000) !== 0);
// 60103 Lava Lash (spell_sha_lava_lash, SHA l.1034–1063): a player caster; OnEffectHitTarget of effect 1 (DUMMY): with an off hand item, the hit damage
// + CalculatePct(hit damage, the effect's value) when Flametongue's DUMMY is held, then SetHitDamage. The runner sets the hit damage in OnHit, the same
// place (the effects' HIT_TARGET handlers run before OnHit, S l.2820), as Concussion Blow.
spellScripts.spell_sha_lava_lash = {
  casts: SCRIPT_CASTS.spell_sha_lava_lash,
  effectHitTarget: { 1: () => {} },
  onHit: (world, caster, _target, spell, damage) => {
    if (caster.kind !== "player" || !caster.sheet?.offHand || !holdsFlametongue(caster)) return damage;
    const value = calcValue(caster, { ...recordOf(spell.id)!, id: spell.id }, 1, unitRng(world, caster));
    return damage + Math.trunc(Math.fround(Math.fround(damage * value) / 100));
  },
};

// 53817 Maelstrom Weapon (spell_sha_maelstrom_weapon, SHA l.1780–1810): OnEffectApply of effect 0 (ADD_PCT_MODIFIER, CHANGE_AMOUNT): at the full
// stack, the T10 Enhancement 4P 70832's effect 0 amount as roll_chance_i: the holder casts Maelstrom Power 70831 with no target, triggered.
auraScripts.spell_sha_maelstrom_weapon = {
  casts: SCRIPT_CASTS.spell_sha_maelstrom_weapon,
  changeAmount: {
    0: (world, holder, aura, at) => {
    if ((aura.stacks ?? 1) < spellInfo(aura.spell).cast.stackAmount) return;
    const bonus = auraEffectsOf(holder).find((e) => e.spell === T10_ENHANCEMENT_4P && e.i === 0);
    if (!bonus || !(bonus.amount > range(unitRng(world, holder), 0, 99))) return;
    castTriggered(world, holder, null, MAELSTROM_POWER, at, { triggeredBy: aura.spell });
    },
  },
};

// 30823 Shamanistic Rage (spell_sha_shamanistic_rage, SHA l.1813–1835): OnEffectProc of effect 0 (PROC_TRIGGER_SPELL), the default prevented: 30824
// at the holder with base point 0 = CalculatePct(int32(the holder's attack power), the effect's amount), triggered.
auraScripts.spell_sha_shamanistic_rage = {
  casts: SCRIPT_CASTS.spell_sha_shamanistic_rage,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const amount = Math.trunc(Math.fround(Math.fround(Math.trunc(attackPower(c.holder)) * c.amount(0)) / 100));
      castTriggered(c.world, c.holder, c.holder, SHAMANISTIC_RAGE_PROC, c.ev.at, { amounts: { 0: amount }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

// -51525 Static Shock (spell_sha_static_shock, SHA l.1869–1896): OnEffectProc of effect 0 (DUMMY), the default prevented: the actor's own Lightning
// Shield (PROC_TRIGGER_SPELL of the shaman family, flag [0] 0x400); none: nothing; else its rank of 26364 at the action target, triggered, and one of
// the shield's charges dropped.
auraScripts.spell_sha_static_shock = {
  casts: SCRIPT_CASTS.spell_sha_static_shock,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const actor = c.ev.actor;
      const shield = actor.auras.find((a) => a.source === actor.id && recordOf(a.spell)?.family === FAMILY_SHAMAN && (recordOf(a.spell)!.familyFlags[0]! & 0x400) !== 0
        && recordOf(a.spell)!.effects.some((e) => e.aura === AURA.PROC_TRIGGER_SPELL));
      if (!shield) return "prevent";
      if (!c.ev.target) throw new Error(`${actor.name}: Static Shock without an action target`);
      castTriggered(c.world, actor, c.ev.target, withRank(LIGHTNING_SHIELD_DAMAGE_R1, rankOf(shield.spell)), c.ev.at, { triggeredBy: c.spell });
      dropCharge(c.world, actor, shield, "default", c.ev.at);
      return "prevent";
    },
  },
};

// -16257 Flurry's proc (spell_sha_flurry_proc, SHA l.1271–1296): CheckProc: not Windfury Attack (the shaman family's flag [0] 0x00800000), Stormstrike
// or Lava Lash.
auraScripts.spell_sha_flurry_proc = {
  casts: SCRIPT_CASTS.spell_sha_flurry_proc,
  checkProc: (c) => {
    const s = c.ev.spell;
    if (!s) return true;
    return !((s.family === FAMILY_SHAMAN && (s.familyFlags[0]! & 0x00800000) !== 0) || s.id === STORMSTRIKE || s.id === LAVA_LASH);
  },
};

// ---- The shamans' full kits (17 Dec 2026: every spell a raider of the spec has on the bar) ----

/** SPELL_SHAMAN_EXHAUSTION and SPELL_SHAMAN_SATED (SHA l.43, l.60). */
const EXHAUSTION = 57723, SATED = 57724;
// 32182 Heroism (spell_sha_heroism SHA l.882–909): OnObjectAreaTargetSelect on effects 0, 1 and 2 (TARGET_UNIT_CASTER_AREA_RAID) removes every
// unit holding Exhaustion or Sated (UnitAuraCheck(true, …), l.891–895); AfterHit the hit unit casts Exhaustion at itself, triggered (l.897–901).
// The raid is Alliance (heroism.ts head): the shaman knows Heroism, not Bloodlust 2825 (characters.json specs[…].known).
const notExhausted = (_world: unknown, _caster: Unit, targets: Unit[]): Unit[] => targets.filter((u) => !u.auras.some((a) => a.spell === EXHAUSTION || a.spell === SATED));
spellScripts.spell_sha_heroism = {
  casts: SCRIPT_CASTS.spell_sha_heroism,
  areaTargets: { 0: notExhausted, 1: notExhausted, 2: notExhausted },
  afterHit(world, _caster, target, _spell, _ctx, at) {
    castTriggered(world, target, target, EXHAUSTION, at);
  },
};

/** SPELL_SHAMAN_BLESSING_OF_THE_ETERNALS_R1 (SHA enum). */
const BLESSING_OF_THE_ETERNALS_R1 = 51554;
// -51940 Earthliving Weapon (Passive) (spell_sha_earthliving_weapon SHA l.712–755; the imbue's equip aura 52008 on the Restoration Shaman's main
// hand, specs.ts SPECS imbues): DoCheckProc an actor and a proc target (l.726–729), not Earth Shield's heal 379 (l.731–737), then roll_chance_i
// of 20, plus Blessing of the Eternals' effect 1 (GetAuraEffectOfRankedSpell(51554, EFFECT_1, the actor): the talent's passive, its CalcValue)
// when the proc target is below 35 % health (AURA_STATE_HEALTHLESS_35_PERCENT: Unit::Update U l.639, HealthBelowPct Unit.h l.1130; read at the
// check, as cast.ts hasHealthless20State) (l.739–745). The roll draws from the holder's stream [I]. The proc itself is the default
// PROC_TRIGGER_SPELL of 52000 at the proc target.
auraScripts.spell_sha_earthliving_weapon = {
  casts: SCRIPT_CASTS.spell_sha_earthliving_weapon,
  checkProc: (c) => {
    const target = c.ev.target;
    if (!target) return false;
    if (c.ev.spell?.id === EARTH_SHIELD_HEAL) return false;
    let chance = 20;
    const blessing = held(c.ev.actor).find((id) => chainOf(BLESSING_OF_THE_ETERNALS_R1).includes(id));
    if (blessing !== undefined && target.alive && target.hp < Math.trunc(f(f(target.maxHp * 35) / 100))) {
      const e = recordOf(blessing)!.effects.find((x) => x.i === 1);
      if (!e) throw new Error(`Blessing of the Eternals ${blessing}: no effect 1`);
      chance += e.points;
    }
    return chance > range(unitRng(c.world, c.holder), 0, 99);
  },
};

/**
 * spell_sha_feral_spirit_scaling (SHA l.207–315; 35674–35676, the Feral Spirit's InitStatsForLevel auras, PET l.1338–1356): its DoEffectCalcAmount
 * hooks are character/petSheet.ts feralSpiritScaling; DoEffectCalcPeriodic makes every effect tick each 1 s (l.272–276, registered for every
 * effect and aura type, l.306–313) and HandlePeriodic prevents the default and recalculates the amount from the owner (l.278–292: a stamina or
 * intellect change keeps the health or mana, capped at the new maximum: refreshPetSheet). The effects share the amplitude and the apply, so the
 * runner's one timer per aura (runner.ts passiveTimers) recalculates the three together. OnEffectApply's immunities (l.262–270) keep the raid's
 * buffs of those types off the wolf: no buff reaches a guardian in the engine.
 */
auraScripts["spell_sha_feral_spirit_scaling"] = {
  casts: SCRIPT_CASTS.spell_sha_feral_spirit_scaling,
  calcPeriodic: Object.fromEntries([0, 1, 2].map((i) => [i, (holder: Unit) => {
    if (holder.kind !== "pet" || holder.ai.guardian === undefined) throw new Error(`${holder.name}: spell_sha_feral_spirit_scaling on a ${holder.kind} that is no guardian is not built`);
    return 1000;
  }])),
  effectPeriodic: Object.fromEntries([0, 1, 2].map((i) => [i, (c) => {
    if (!FERAL_SPIRIT_SCALING.has(c.spell)) throw new Error(`spell_sha_feral_spirit_scaling on spell ${c.spell}: not a Feral Spirit scaling aura`);
    recalculateScaling(c.world, c.holder, c.spell);
    return "prevent" as const;
  }])),
};

/**
 * spell_sha_spirit_hunt (SHA l.1333–1364; Spirit Hunt 58877, the Feral Spirit's InitStatsForLevel aura, passive): OnEffectProc of effect 0 (DUMMY):
 * PreventDefaultAction; with damage (DamageInfo::GetDamage above 0) and an owner, bp = CalculatePct(int32 damage, the effect's amount 150); the
 * wolf casts Spirit Hunt 58879 (HEAL at TARGET_UNIT_TARGET_ANY 25) with BASE_POINT0 bp at its owner, then at itself, triggered, by this aura
 * effect. Its spell_proc row is all zeros: the DBC's PROC_FLAG_DONE_MELEE_AUTO_ATTACK 4 and chance 100 hold (procs.ts), each white swing.
 */
const SPIRIT_HUNT_HEAL = 58879;
auraScripts["spell_sha_spirit_hunt"] = {
  casts: SCRIPT_CASTS.spell_sha_spirit_hunt,
  prevents: [0],
  effectProc: {
    0: (c) => {
      if (!c.ev.damage) return "prevent";
      const owner = c.holder.owner === undefined ? undefined : c.world.units[c.holder.owner];
      if (!owner) return "prevent";
      const bp = pctOf(c.ev.damage, c.amount(0));
      const opts = { amounts: { 0: bp }, triggeredBy: c.spell, ...(c.held ? { byAura: { holder: c.holder, held: c.held, effect: 0 } } : {}) };
      castTriggered(c.world, c.holder, owner, SPIRIT_HUNT_HEAL, c.ev.at, opts);
      castTriggered(c.world, c.holder, c.holder, SPIRIT_HUNT_HEAL, c.ev.at, opts);
      return "prevent";
    },
  },
};
