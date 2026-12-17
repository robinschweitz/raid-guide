// The rogue's AzerothCore scripts, from .pb-build/src/server/scripts/Spells/spell_rogue.cpp (ROG), registered by their spell_script_names
// names into hooks.ts: those the raid's model rogues reach (stage S5a4: the boss debuffs from the composition, raidBuffs.ts) and the Combat
// Rogue's on the runner (11 Dec 2026, character/specs.ts KITS). Combo points are spells/combo.ts.

import type { Unit, World } from "../../types.ts";
import { auraScripts } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { castTriggered } from "../cast.ts";
import { isEnemyOf } from "../friendly.ts";
import { comboPointsOf } from "../combo.ts";
import { plainValue } from "../data.ts";
import { totalAttackPower } from "../../character/sheet.ts";
import { inWorld } from "../../world.ts";
import { dist3 } from "../../geometry.ts";
import { removeAuraEntry } from "../../combat.ts";
import { pick, unitRng } from "../../rng.ts";
import { HIT } from "../procs.ts";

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
// 1 s; each update ends the aura (SetDuration(0)) when its caster has no poison (Dispel DISPEL_POISON) on the holder. The rogue's poisons
// are not modelled: while she lives the debuff is kept up (raidBuffs.ts keepDebuff), and at her death it lasts her last poison's 12 s
// (raidBuffs.ts KEPT_BY_PROVIDER) [I]. No hook here: the check has nothing to read.
auraScripts["spell_rog_savage_combat"] = { casts: SCRIPT_CASTS.spell_rog_savage_combat };
