// The rogue's AzerothCore scripts, from .pb-build/src/server/scripts/Spells/spell_rogue.cpp (ROG), registered by their spell_script_names
// names into hooks.ts: those the raid's model rogues reach (stage S5a4: the boss debuffs from the composition, raidBuffs.ts) and the Combat
// Rogue's on the runner (11 Dec 2026, character/specs.ts KITS). Combo points are spells/combo.ts.

import { touchAuras } from "../auraDue.ts";
import type { Unit, World } from "../../types.ts";
import { auraScripts, spellScripts } from "../hooks.ts";
import { casterState } from "../state.ts";
import { removeStalked } from "../stealth.ts";
import { hasMechanic, MECHANIC_ROOT, MECHANIC_SNARE } from "./common.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { castTriggered } from "../cast.ts";
import { isEnemyOf } from "../friendly.ts";
import { comboPointsOf } from "../combo.ts";
import { DISPEL, plainValue, recordOf, spellInfo } from "../data.ts";
import { totalAttackPower } from "../../character/sheet.ts";
import { inWorld } from "../../world.ts";
import { dist3 } from "../../geometry.ts";
import { removeAuraEntry } from "../../combat.ts";
import { pick, range, unitRng } from "../../rng.ts";
import { AURA_INTERRUPT, removeAurasWithInterruptFlags } from "../auras.ts";
import { applyModF, AURA, auraEffectsOfType, OP } from "../mods.ts";
import { HIT, isPositiveSpell } from "../procs.ts";
import { unregisterRedirect } from "./common.ts";

const f = Math.fround;
/** SPELL_ROGUE_BLADE_FLURRY_EXTRA_ATTACK 22482, SPELL_ROGUE_PREY_ON_THE_WEAK 58670 (ROG enum l.30–60). */
const BLADE_FLURRY_EXTRA_ATTACK = 22482, PREY_ON_THE_WEAK = 58670;
/** NOMINAL_MELEE_RANGE (ObjectDefines.h): SelectNearbyNoTotemTarget's default distance. */
const NOMINAL_MELEE_RANGE = 5;

/** Within `d` of each other, both combat reaches added (AnyUnfriendlyNoTotemUnitInObjectRangeCheck's IsWithinDistInMap, as charmAi.ts). */
const withinDist = (a: Unit, b: Unit, d: number): boolean => dist3(a.pos, a.z, b.pos, b.z) <= d + a.combatReach + b.combatReach;

/** The holder's melee victim (Unit::GetVictim: the white swing's target), else a player's selection; null without one. */
function victimOf(world: World, unit: Unit): Unit | null {
  const id = unit.target;
  if (id === undefined || id === null) return null;
  return world.units.find((u) => u.id === id) ?? null;
}

// -1943 Rupture (spell_rog_rupture, ROG l.552–590): DoEffectCalcAmount of effect 0 (PERIODIC_DAMAGE), for a player caster (Load): amount +
// int32(attack power × the combo points' share: 0, 0.015, 0.024, 0.03, 0.03428571, 0.0375), the points capped at 5.
const RUPTURE_AP = [0, 0.015, 0.024, 0.03, 0.03428571, 0.0375];
auraScripts["spell_rog_rupture"] = {
  casts: SCRIPT_CASTS.spell_rog_rupture,
  calcAmount: {
    0: (c) => {
      if (c.caster.kind !== "player") return c.amount;
      const cp = Math.min(comboPointsOf(c.caster), 5);
      return c.amount + Math.trunc(f(f(totalAttackPower(c.caster.sheet!)) * f(RUPTURE_AP[cp]!)));
    },
  },
};

// -35541 Combat Potency (spell_rog_combat_potency, ROG l.96–109): DoCheckProc: the event's type mask holds PROC_FLAG_DONE_MELEE_AUTO_ATTACK
// 0x4 (a white swing; spell_proc narrows it to the off hand).
auraScripts["spell_rog_combat_potency"] = {
  casts: SCRIPT_CASTS.spell_rog_combat_potency,
  checkProc: (c) => (c.ev.typeMask & 0x4) !== 0,
};

// 13877 Blade Flurry (spell_rog_blade_flurry, ROG l.112–162):
// - DoCheckProc: SelectNearbyNoTotemTarget(the proc target) from the actor (U l.13094–13127): an unfriendly living unit within 5 yd, not
//   the actor's victim nor the proc target, a valid attack target, picked at random (SelectRandomContainerElement: one draw from the
//   actor's stream, the list in unit id order [I], as charmAi.ts selectNearbyTarget); none refuses the proc. The pick is kept for the
//   proc (_procTargetGUID).
// - OnEffectProc of effect 0 (MOD_MELEE_HASTE): PreventDefaultAction; 22482 at that unit, triggered, with base point 0 the damage's
//   GetUnmitigatedDamage (damage + clean damage + absorb + resist, U l.290–293; procs.ts ProcEvent.unmitigated) and the forced crit result of
//   the hit mask's crit (only its flag, S l.2917–2921). An event without the figure (a creature's swing, a tick) is an error.
const bladeFlurryTargets = new WeakMap<Unit, Unit>();
auraScripts["spell_rog_blade_flurry"] = {
  casts: SCRIPT_CASTS.spell_rog_blade_flurry,
  prevents: [0],
  checkProc: (c) => {
    const actor = c.ev.actor, exclude = c.ev.target, vic = victimOf(c.world, actor);
    const list = inWorld(c.world).filter((u) => u !== actor && u !== vic && u !== exclude && u.alive && withinDist(actor, u, NOMINAL_MELEE_RANGE) && isEnemyOf(c.world, actor, u))
      .sort((a, b) => a.id - b.id);
    if (list.length === 0) { bladeFlurryTargets.delete(c.holder); return false; }
    bladeFlurryTargets.set(c.holder, pick(unitRng(c.world, actor), list));
    return true;
  },
  effectProc: {
    0: (c) => {
      const target = bladeFlurryTargets.get(c.holder);
      if (!target) return "prevent";
      const damage = c.ev.unmitigated;
      if (damage === undefined) throw new Error(`${c.holder.name}: Blade Flurry's second hit ${BLADE_FLURRY_EXTRA_ATTACK} needs the hit's unmitigated damage (DamageInfo::GetUnmitigatedDamage U l.290–293), which this proc event does not carry`);
      castTriggered(c.world, c.holder, target, BLADE_FLURRY_EXTRA_ATTACK, c.ev.at, { amounts: { 0: damage }, triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 },
        ...((c.ev.hitMask & HIT.CRITICAL) !== 0 ? { forcedCrit: true as const } : {}) });
      return "prevent";
    },
  },
};

// -51685 Prey on the Weak (spell_rog_prey_on_the_weak, ROG l.517–549): OnEffectPeriodic of effect 0 (PERIODIC_DUMMY): with a living victim
// (else the player's selection) of a lower health percentage than the holder's, 58670 at the holder with base point 0 the talent's effect 0
// CalcValue(), unless held; otherwise 58670 goes.
auraScripts["spell_rog_prey_on_the_weak"] = {
  casts: SCRIPT_CASTS.spell_rog_prey_on_the_weak,
  effectPeriodic: {
    0: (c) => {
      const holder = c.holder, vic = victimOf(c.world, holder);
      const pct = (u: Unit) => f(f(u.hp * 100) / u.maxHp);
      const held = holder.auras.find((a) => a.spell === PREY_ON_THE_WEAK);
      if (vic && vic.alive && pct(holder) > pct(vic)) {
        if (!held) castTriggered(c.world, holder, holder, PREY_ON_THE_WEAK, c.at, { amounts: { 0: plainValue(c.spell, 0) } });
      } else if (held) removeAuraEntry(c.world, holder, held, "default", c.at);
    },
  },
};

// 58683 / 58684 Savage Combat (spell_rog_savage_combat, ROG l.69–93): CalcPeriodic makes effect 0 (MOD_DAMAGE_PERCENT_TAKEN) periodic at
// 1 s (auras.ts scriptedPeriodics); each update (OnEffectUpdatePeriodic) ends the aura (SetDuration(0): its expiry at this ms) when no aura
// of the same caster with Dispel DISPEL_POISON is on the holder (GetAppliedAuras: any of the holder's auras, the debuff's own Dispel 0).
// A runner rogue's debuff comes from her Deadly Poison's proc (Savage Combat 58413, 17 Dec 2026) and goes so. A model rogue's (raidBuffs.ts
// keepDebuff) has no poisons to read: it is kept up while she lives and lasts her last poison's 12 s at her death (raidBuffs.ts
// KEPT_BY_PROVIDER) [I]: the check is skipped for a caster off the runner (no CasterState), whose poisons are not modelled.
auraScripts["spell_rog_savage_combat"] = {
  casts: SCRIPT_CASTS.spell_rog_savage_combat,
  calcPeriodic: { 0: () => 1000 },
  updatePeriodic: {
    0: ({ caster, holder, held, at }) => {
      if (!casterState(caster)) return;
      if (holder.auras.some((a) => a.source === held.source && recordOf(a.spell)?.dispel === DISPEL.POISON)) return;
      if (held.until > at) { held.until = at; touchAuras(holder); }
    },
  },
};

/** SPELL_ROGUE_TRICKS_OF_THE_TRADE 57934, _DMG_BOOST 57933 and _PROC 59628 (ROG enum l.44–46). */
const TRICKS = 57934, TRICKS_DMG_BOOST = 57933, TRICKS_PROC = 59628;
/** The redirect target's unit id in the aura's members (Aura.scripts; ROG l.656 _redirectTarget); −1 is ObjectGuid::Empty. */
const TRICKS_SCRIPT = "spell_rog_tricks_of_the_trade";

/**
 * 57934 Tricks of the Trade, the SpellScript (spell_rog_tricks_of_the_trade, ROG l.661–682). Its effect 0 REDIRECT_THREAT 100 at the raid
 * member (TARGET_UNIT_TARGET_RAID 57) registers the rogue's redirect to it (cast.ts, EffectRedirectThreat SE l.6232–6243); effect 1 the DUMMY
 * aura on the rogue (30 s). AfterHit: on the hit that applied the aura (GetHitAura: the rogue's own), its script keeps the cast's explicit unit
 * (GetExplTargetUnit) as the redirect target, else Empty (l.666–676).
 */
spellScripts[TRICKS_SCRIPT] = {
  casts: SCRIPT_CASTS.spell_rog_tricks_of_the_trade,
  afterHit: (_world, caster, target, spell, _ctx, _at, _damage, explicit) => {
    const aura = target.auras.find((a) => a.spell === spell.id && a.source === caster.id);
    if (!aura) return;
    (aura.scripts ??= {})[TRICKS_SCRIPT] = { target: explicit ? explicit.id : -1 };
  },
};

/**
 * 57934 Tricks of the Trade, the AuraScript (spell_rog_tricks_of_the_trade_aura, ROG l.620–659). No spell_proc row: SpellMgr's generated
 * entry from the DBC's ProcFlags 0x154 (her white swings, melee and ranged spells and auto shots), chance 100, no charges (data.ts
 * generatedProcEntry, SM l.2208–2329).
 * - OnEffectProc of effect 1 (DUMMY): PreventDefaultAction; with the redirect target found (ObjectAccessor::GetUnit), 57933 at it and 59628 at
 *   the rogue, triggered, by this aura effect (l.636–646); then the aura goes, removed by default (l.647). A dead target refuses 57933 (its
 *   TARGET_UNIT_TARGET_RAID takes a living unit: SpellInfo::CheckTarget, SI l.1806–1807), as the server's triggered cast fails there.
 *   59628's cast also removes 57934 through spell_linked_spell (59628, −57934, type 0: Spell::_cast's cast links, cast.ts), by default, after
 *   59628 is held; the script's own Remove then finds nothing.
 * - AfterEffectRemove of effect 1: unless removed by default with 59628 held, the rogue's redirect of 57934 goes (l.630–634: the expiry at
 *   30 s without a hit, death, a cancel).
 */
auraScripts[TRICKS_SCRIPT] = {
  casts: SCRIPT_CASTS.spell_rog_tricks_of_the_trade,
  prevents: [1],
  effectProc: {
    1: (c) => {
      const id = c.held?.scripts?.[TRICKS_SCRIPT]?.["target"];
      const target = id === undefined || id < 0 ? undefined : c.world.units[id];
      const byAura = { holder: c.holder, held: c.held, effect: 1 };
      if (target) {
        if (target.alive) castTriggered(c.world, c.holder, target, TRICKS_DMG_BOOST, c.ev.at, { triggeredBy: c.spell, byAura });
        castTriggered(c.world, c.holder, c.holder, TRICKS_PROC, c.ev.at, { triggeredBy: c.spell, byAura });
      }
      const held = c.held && c.holder.auras.includes(c.held) ? c.held : undefined;
      if (held) removeAuraEntry(c.world, c.holder, held, "default", c.ev.at);
      return "prevent";
    },
  },
  afterRemove: {
    1: (_world, holder, _aura, mode) => {
      if (mode !== "default" || !holder.auras.some((a) => a.spell === TRICKS_PROC)) unregisterRedirect(holder, TRICKS);
    },
  },
};

/** 59628 Tricks of the Trade, the proc's aura (spell_rog_tricks_of_the_trade_proc, ROG l.684–698; 6 s): AfterEffectRemove of effect 0 (DUMMY) unregisters 57934's redirect. */
auraScripts["spell_rog_tricks_of_the_trade_proc"] = {
  casts: SCRIPT_CASTS.spell_rog_tricks_of_the_trade_proc,
  afterRemove: { 0: (_world, holder) => unregisterRedirect(holder, TRICKS) },
};

/**
 * SPELL_ROGUE_KILLING_SPREE 51690, _TELEPORT 57840, _WEAPON_DMG 57841, _DMG_BUFF 61851 (ROG enum l.38–41). The aura's target list
 * (_targets, a GuidList: ROG l.370) is kept in the aura's members (Aura.scripts) as unit ids by position "0", "1", … (numeric keys keep
 * their order).
 */
const KILLING_SPREE = 51690, KILLING_SPREE_TELEPORT = 57840, KILLING_SPREE_WEAPON_DMG = 57841, KILLING_SPREE_DMG_BUFF = 61851;
const KILLING_SPREE_SCRIPT = "spell_rog_killing_spree";
const spreeTargets = (aura: { scripts?: Record<string, Record<string, number>> }): number[] => Object.values(aura.scripts?.[KILLING_SPREE_SCRIPT] ?? {});
const setSpreeTargets = (aura: { scripts?: Record<string, Record<string, number>> }, list: readonly number[]): void => {
  (aura.scripts ??= {})[KILLING_SPREE_SCRIPT] = Object.fromEntries(list.map((id, k) => [String(k), id]));
};

/**
 * 51690 Killing Spree, the AuraScript (spell_rog_killing_spree_aura, ROG l.305–372), on the rogue for 2 s; effect 0 PERIODIC_DUMMY every
 * 500 ms with SPELL_ATTR5_EXTRA_INITIAL_PERIOD (a tick at the apply, five in all: auras.ts).
 * - AfterEffectApply of effect 0 (REAL): 61851 at the rogue, triggered (l.320–323): +20 % damage done.
 * - OnEffectPeriodic of effect 0 (l.325–350): while targets are left, one picked at random (SelectRandomContainerElement: urand(0, size − 1),
 *   Containers.h, one draw from the rogue's stream); a unit gone, no longer a valid attack target (alive and hostile: friendly.ts isEnemyOf) or
 *   stealthed or invisible (none of the trained creatures is) leaves the list and the loop picks again; else 57840 at it (the teleport behind
 *   it: cast.ts effectHit's TELEPORT_UNITS; UpdatePosition at once, l.340–342), then 57841 at it (the main hand's normalized weapon damage, its
 *   TRIGGER_SPELL the off hand's 57842), TRIGGERED_FULL_MASK & ~TRIGGERED_DONT_REPORT_CAST_ERROR (no other bit of it changes the cast here);
 *   neither cast names the aura effect as its trigger.
 * - AfterEffectRemove of effect 0 (REAL): RemoveAurasDueToSpell(61851), every caster's, by default (l.352–355).
 */
auraScripts[KILLING_SPREE_SCRIPT] = {
  casts: SCRIPT_CASTS.spell_rog_killing_spree,
  afterApply: { 0: (world, holder, _aura, at) => castTriggered(world, holder, holder, KILLING_SPREE_DMG_BUFF, at) },
  effectPeriodic: {
    0: (c) => {
      if (!c.held) throw new Error(`${c.holder.name}: Killing Spree's tick without its held aura`);
      const list = spreeTargets(c.held);
      while (list.length > 0) {
        const k = range(unitRng(c.world, c.holder), 0, list.length - 1);
        const target = c.world.units[list[k]!];
        if (!target || !inWorld(c.world).includes(target) || !target.alive || !isEnemyOf(c.world, c.holder, target)) { list.splice(k, 1); continue; }
        // CastSpell(target, id, true) without the aura effect (l.339, l.345; Unit.h l.1692: triggeredByAura nullptr): no
        // m_triggeredByAuraSpell, so a failed cast does not end the aura (S l.3656–3666) and the hit breaks stealth (S l.3223).
        castTriggered(c.world, c.holder, target, KILLING_SPREE_TELEPORT, c.at);
        castTriggered(c.world, c.holder, target, KILLING_SPREE_WEAPON_DMG, c.at);
        break;
      }
      setSpreeTargets(c.held, list);
    },
  },
  afterRemove: {
    0: (world, holder, _aura, _mode, at) => {
      for (const a of holder.auras.filter((x) => x.spell === KILLING_SPREE_DMG_BUFF)) removeAuraEntry(world, holder, a, "default", at);
    },
  },
};

/**
 * 51690 Killing Spree, the SpellScript (spell_rog_killing_spree, ROG l.375–421):
 * - OnCheckCast: Kologarn's area in Ulduar refuses it (l.387–393): no trained boss is there.
 * - OnObjectAreaTargetSelect of effect 1 (TARGET_UNIT_DEST_AREA_ENEMY within 10 yd of the rogue): no target, a vehicle (none here) or the
 *   rogue rooted (UNIT_STATE_ROOT: a held MOD_ROOT, SetControlled U l.13996–13998; a stun sets UNIT_STATE_STUNNED and refuses the cast
 *   before) finishes the cast with SPELL_FAILED_OUT_OF_RANGE (FinishCast: cast.ts launch); else the rogue's auras with
 *   AURA_INTERRUPT_FLAG_CAST, then _SPELL_ATTACK go (l.401–410: the spell does not break stealth, SPELL_ATTR1_ALLOW_WHILE_STEALTHED).
 * - OnEffectHitTarget of effect 1 (DUMMY): the hit unit joins the target list of the rogue's Killing Spree aura (GetAura(51690): its own,
 *   applied by effects 0 and 2 at the rogue, the first unit of the cast; l.412–419).
 */
spellScripts[KILLING_SPREE_SCRIPT] = {
  casts: SCRIPT_CASTS.spell_rog_killing_spree,
  areaTargets: {
    1: (world, caster, targets, _chosen, _explicit, at) => {
      if (targets.length === 0 || auraEffectsOfType(caster, AURA.MOD_ROOT).length > 0) return "finish";
      if (at === undefined) throw new Error(`${caster.name}: Killing Spree's target selection without the cast's ms`);
      removeAurasWithInterruptFlags(world, caster, AURA_INTERRUPT.CAST, at);
      removeAurasWithInterruptFlags(world, caster, AURA_INTERRUPT.SPELL_ATTACK, at);
      return targets;
    },
  },
  effectHitTarget: {
    1: (_world, caster, target) => {
      const aura = caster.auras.find((a) => a.spell === KILLING_SPREE);
      if (aura) setSpreeTargets(aura, [...spreeTargets(aura), target.id]);
    },
  },
};

/** SPELL_STEALTH 1784, SPELL_CLEAN_ESCAPE_AURA 23582 (ROG enum l.718–724). */
const STEALTH = 1784, CLEAN_ESCAPE_AURA = 23582;
// -1856 Vanish (spell_rog_vanish, ROG l.757–790; 17 Dec 2026), OnEffectHitTarget of effect 2 (SPELL_EFFECT_SANCTUARY), the default kept:
// RemoveAurasByType(SPELL_AURA_MOD_STALKED) (l.770; stealth.ts removeStalked); without Stealth held, Stealth's cooldown removed
// (RemoveSpellCooldown, l.775–776) and Stealth cast at the caster, triggered (l.778: CheckCast's combat and form rules not asked); the
// Clean Escape talent's heal (l.781–782) is not in the premade (a holder of 23582 is an error).
spellScripts["spell_rog_vanish"] = {
  casts: SCRIPT_CASTS.spell_rog_vanish,
  effectHitTarget: {
    2: (world, caster, _target, spell, _value, at) => {
      removeStalked(world, caster, at);
      if (!caster.auras.some((a) => a.spell === STEALTH)) {
        const state = casterState(caster);
        if (caster.kind === "player" && state) delete state.cooldowns[STEALTH];
        castTriggered(world, caster, caster, STEALTH, at, { triggeredBy: spell.id });
      }
      if (caster.auras.some((a) => a.spell === CLEAN_ESCAPE_AURA)) throw new Error(`${caster.name}: Clean Escape's heal at Vanish (ROG l.781–782) is not built`);
    },
  },
};

/** SPELL_PARALYZE (ROG enum): Tainted Core's root (SSC), never held in the trainer. */
const PARALYZE = 38132;
// 18461 Vanish Purge (spell_rog_vanish_purge, ROG l.727–754; 17 Dec 2026), OnEffectHitTarget, the defaults (MECHANIC_IMMUNITY) kept:
// effect 0 removes the caster's MECHANIC_ROOT auras unless it holds Paralyze (l.737–741), effect 1 its MECHANIC_SNARE auras (l.743–747)
// (RemoveAurasWithMechanic: the spell's Mechanic or an effect's, AURA_REMOVE_BY_DEFAULT; common.ts hasMechanic).
spellScripts["spell_rog_vanish_purge"] = {
  casts: SCRIPT_CASTS.spell_rog_vanish_purge,
  effectHitTarget: {
    0: (world, caster, _target, _spell, _value, at) => {
      if (caster.auras.some((a) => a.spell === PARALYZE)) return;
      for (const a of caster.auras.filter((x) => hasMechanic(x.spell, MECHANIC_ROOT))) removeAuraEntry(world, caster, a, "default", at);
    },
    1: (world, caster, _target, _spell, _value, at) => {
      for (const a of caster.auras.filter((x) => hasMechanic(x.spell, MECHANIC_SNARE))) removeAuraEntry(world, caster, a, "default", at);
    },
  },
};

/** SPELLFAMILY_ROGUE 8; Deadly Poison's family flags (0x10000, 0x80000, 0) (ROG l.238, l.284). */
const FAMILY_ROGUE = 8, DEADLY_FLAGS = [0x10000, 0x80000, 0] as const;
/** The Deadly Poison stacks BeforeHit read on the hit unit (ROG l.235–238: _stackAmount, a member of the cast's script), by caster; AfterHit reads it. */
const deadlyStacks = new WeakMap<Unit, number>();
// -2818 Deadly Poison (spell_rog_deadly_poison, ROG l.217–304; 17 Dec 2026), loaded for a player caster with a cast item (l.222–227: the weapon of
// the enchant's combat spell, procs.ts castItemCombatSpell's castItem):
// - BeforeHit: on a hit (no miss), the stack amount of the caster's own rogue PERIODIC_DAMAGE aura with Deadly Poison's family flags on the
//   hit unit (GetAuraEffect(…, SPELLFAMILY_ROGUE, 0x10000, 0x80000, 0, caster): SpellFamilyFlags.HasFlag, any of the bits), before this hit's
//   own application;
// - AfterHit: at 5 or more, the other weapon (the main hand, or the off hand when the cast item is the main hand) casts each of its
//   ITEM_ENCHANTMENT_TYPE_COMBAT_SPELL spells that is a rogue poison (SPELLFAMILY_ROGUE, DISPEL_POISON) and not Deadly Poison itself
//   (SpellFamilyFlags.IsEqual(0x10000, 0x80000, 0)), triggered (CastSpell(…, true, item)), at the player for a positive spell, else the hit
//   unit, with no chance roll (l.262–295). The enchants of a weapon slot: the sheet's weaponEnchantProcs of that hand (both enchant slots).
spellScripts["spell_rog_deadly_poison"] = {
  casts: SCRIPT_CASTS.spell_rog_deadly_poison,
  beforeHit: (_world, caster, target, _spell, miss) => {
    deadlyStacks.set(caster, 0);
    if (miss !== null) return;
    const held = target.auras.find((a) => {
      if (a.source !== caster.id) return false;
      const r = recordOf(a.spell);
      return !!r && r.family === FAMILY_ROGUE && r.effects.some((e) => e.aura === AURA.PERIODIC_DAMAGE) && DEADLY_FLAGS.some((bit, k) => (r.familyFlags[k]! & bit) !== 0);
    });
    if (held) deadlyStacks.set(caster, held.stacks ?? 1);
  },
  afterHit: (world, caster, target, _spell, ctx, at) => {
    if (caster.kind !== "player" || ctx.castItem === undefined) return;
    const stacks = deadlyStacks.get(caster) ?? 0;
    deadlyStacks.delete(caster);
    if (stacks < 5) return;
    const sheet = caster.sheet!;
    const slot = ctx.castItem === 16 ? 17 : 16;
    if (!(slot === 16 ? sheet.mainHand : sheet.offHand)) return;
    for (const p of sheet.weaponEnchantProcs) {
      if (p.hand !== (slot === 16 ? 0 : 1)) continue;
      const r = recordOf(p.spell)!;
      if (r.family !== FAMILY_ROGUE || r.dispel !== DISPEL.POISON) continue;
      if (r.familyFlags.every((v, k) => v === DEADLY_FLAGS[k])) continue;
      const info = spellInfo(p.spell);
      castTriggered(world, caster, isPositiveSpell(info) ? caster : target, p.spell, at, { castItem: slot });
    }
  },
};

/** SPELL_ROGUE_SHIV_TRIGGERED 5940 (ROG enum). */
const SHIV_TRIGGERED = 5940;
// 5938 Shiv (spell_rog_shiv, ROG l.592–618; 17 Dec 2026), for a player caster (Load): OnEffectHitTarget of effect 0 (DUMMY) casts 5940 at the
// hit unit, triggered (its combo point and the off hand's normalized weapon damage); 5940's hit while Shiv 5938 is current applies the off hand's poison
// always (Player::CastItemCombatSpell P l.7584–7586, procs.ts castItemCombatSpell; 17 Dec 2026).
spellScripts["spell_rog_shiv"] = {
  casts: SCRIPT_CASTS.spell_rog_shiv,
  effectHitTarget: {
    0: (world, caster, target, spell, _value, at) => {
      if (caster.kind !== "player") throw new Error(`${caster.name}: spell_rog_shiv loads for a player caster only (ROG l.597–600)`);
      castTriggered(world, caster, target, SHIV_TRIGGERED, at, { triggeredBy: spell.id });
    },
  },
};

// The Assassination Rogue (17 Dec 2026).

/** SPELL_ROGUE_COLD_BLOOD 14177 (ROG enum); the script name its held aura keeps its member under (Aura.scripts). */
const COLD_BLOOD = 14177, COLD_BLOOD_SCRIPT = "spell_rog_cold_blood";
// 14177 Cold Blood (spell_rog_cold_blood, ROG l.1106–1141): DoCheckProc: an event of a rogue spell whose family flags [1] hold 0x6 (Mutilate's
// main and off hand strikes 48664/48665) refuses the proc (the charge stays, so both strikes take the +100% crit) and sets _usedByMutilate
// (the held aura's member); every other event, and one without a spell, procs.
auraScripts[COLD_BLOOD_SCRIPT] = {
  casts: SCRIPT_CASTS.spell_rog_cold_blood,
  checkProc: (c) => {
    const s = c.ev.spell;
    if (!s) return true;
    if (s.family === FAMILY_ROGUE && (s.familyFlags[1]! & 0x6) !== 0) {
      if (c.held) (c.held.scripts ??= {})[COLD_BLOOD_SCRIPT] = { usedByMutilate: 1 };
      return false;
    }
    return true;
  },
};

// 1329 Mutilate, every rank (spell_rog_mutilate, ROG l.1178–1212): AfterCast: the caster's Cold Blood (GetAura(14177)) goes (Aura::Remove,
// AURA_REMOVE_BY_DEFAULT) when its script recorded a Mutilate strike. Remorseless Attacks (l.1199–1205) is not in a premade: a caster holding
// a rank of it is an error.
spellScripts["spell_rog_mutilate"] = {
  casts: SCRIPT_CASTS.spell_rog_mutilate,
  afterCast: (world, caster, _spell, _targets, at) => {
    const cb = caster.auras.find((a) => a.spell === COLD_BLOOD);
    if (cb?.scripts?.[COLD_BLOOD_SCRIPT]?.usedByMutilate) removeAuraEntry(world, caster, cb, "default", at);
    if (caster.auras.some((a) => a.spell === 14143 || a.spell === 14149))
      throw new Error(`${caster.name}: Mutilate's Remorseless Attacks case (ROG l.1199–1205) is not built`);
  },
};

/** PROC_FLAG_DONE_OFFHAND_ATTACK (SpellMgr.h; procs.ts P). */
const PROC_FLAG_DONE_OFFHAND_ATTACK = 0x800000;
// -51634 Focused Attacks (spell_rog_focused_attacks, ROG l.1082–1104): DoCheckProc: Fan of Knives' off hand strike (a rogue spell with family
// flags [1] 0x40000, the event's type mask holding PROC_FLAG_DONE_OFFHAND_ATTACK 0x800000) refuses the proc.
auraScripts["spell_rog_focused_attacks"] = {
  casts: SCRIPT_CASTS.spell_rog_focused_attacks,
  checkProc: (c) => {
    const s = c.ev.spell;
    return !(s && s.family === FAMILY_ROGUE && (s.familyFlags[1]! & 0x40000) !== 0 && (c.ev.typeMask & PROC_FLAG_DONE_OFFHAND_ATTACK) !== 0);
  },
};

// 58428 Overkill (spell_rog_overkill = spell_rog_stealth_buff_tracker<58427>, ROG l.826–858): its handlers bind effect 0 as
// SPELL_AURA_PERIODIC_DUMMY, but SIC l.729–735 makes that effect a SPELL_EFFECT_SCRIPT_EFFECT: 58428 has no aura effect, so no aura is made and
// the AuraScript never runs (SpellScript.cpp _Validate logs the unmatched handlers). Its effect is cast.ts's EffectScriptEffect case (SE
// l.4194–4206).
auraScripts["spell_rog_overkill"] = { casts: SCRIPT_CASTS.spell_rog_overkill };

/** Slice and Dice's family flag [0] 0x40000 (ROG l.869). */
const SLICE_AND_DICE_FLAG = 0x40000;
// -51664 Cut to the Chase (spell_rog_cut_to_the_chase, ROG l.860–882; spell_proc -51664: Eviscerate [0] 0x20000 and Envenom [1] 0x8, a damage
// at its hit): OnEffectProc of effect 0 (DUMMY): PreventDefaultAction; the actor's own MOD_MELEE_HASTE aura of the rogue family with flag [0]
// 0x40000 (GetAuraEffect(…, caster GUID): Slice and Dice) gets SetDuration(its SpellInfo::GetMaxDuration, with the duration mods: Aura::
// SetDuration SA l.919–929, the caster's SPELLMOD_DURATION) and a maximum duration of that duration.
auraScripts["spell_rog_cut_to_the_chase"] = {
  casts: SCRIPT_CASTS.spell_rog_cut_to_the_chase,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const actor = c.ev.actor;
      const snd = actor.auras.find((a) => {
        if (a.source !== actor.id) return false;
        const r = recordOf(a.spell);
        return !!r && r.family === FAMILY_ROGUE && (r.familyFlags[0]! & SLICE_AND_DICE_FLAG) !== 0 && r.effects.some((e) => e.aura === AURA.MOD_MELEE_HASTE);
      });
      if (snd) {
        const info = spellInfo(snd.spell);
        const duration = Math.trunc(applyModF(actor, info, OP.DURATION, info.cast.maxDuration));
        snd.until = c.ev.at + duration;
        snd.max = duration;
      }
      return "prevent";
    },
  },
};
