// The generic AzerothCore scripts the premades' items use (stage S3a2), from .pb-build/src/server/scripts/Spells/spell_generic.cpp (G),
// registered by their spell_script_names names into hooks.ts.

import { auraScripts, spellScripts } from "../hooks.ts";
import { EFFECT, POWER, recordOf } from "../data.ts";
import { casterState } from "../state.ts";
import type { Unit } from "../../types.ts";
import { castTriggered, queueCast } from "../cast.ts";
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

// 70805 Item - Rogue T10 2P Bonus (spell_gen_proc_on_self, spell_generic.cpp l.834–846, its only user): DoCheckProc: the actor is the action
// target (Tricks of the Trade cast at herself gives 70804's energy).
auraScripts["spell_gen_proc_on_self"] = {
  casts: SCRIPT_CASTS.spell_gen_proc_on_self,
  checkProc: (c) => c.ev.actor === c.ev.target,
};

// 70803 Item - Rogue T10 4P Bonus (spell_gen_proc_not_self, spell_generic.cpp l.849–880, the only spell_script_names row; the Combat Rogue,
// 11 Dec 2026): DoCheckProc: the actor is not the action target. OnEffectProc of effect 0 (PROC_TRIGGER_SPELL): PreventDefaultAction; 100 ms
// later (m_Events.AddEventAtOffset) the caster casts the effect's trigger spell (70802 Mayhem: 3 combo points) at the action target,
// triggered, if it is still there (cast.ts queueCast: the runner's event queue).
auraScripts["spell_gen_proc_not_self"] = {
  casts: SCRIPT_CASTS.spell_gen_proc_not_self,
  prevents: [0],
  checkProc: (c) => c.ev.actor !== c.ev.target,
  effectProc: {
    0: (c) => {
      const target = c.ev.target;
      const trigger = recordOf(c.spell)!.effects.find((e) => e.i === 0)!.trigger;
      if (target) queueCast(c.caster, { at: c.ev.at + 100, spell: trigger, target: target.id });
      return "prevent";
    },
  },
};


/**
 * Unit::getPowerType of a raid player: a runner's own (casterState), else its class's display power (ChrClasses.dbc DisplayPower: warrior
 * rage, rogue energy, Death Knight runic power, the others mana); a model druid's form is not modelled [I]: mana (a runner's is her form's).
 */
export function powerTypeOfPlayer(u: Unit): number {
  const own = casterState(u)?.powerType;
  if (own !== undefined) return own;
  if (u.kind !== "player") throw new Error(`${u.name}: the power type of a ${u.kind} is not built`);
  return u.cls === "warrior" ? POWER.RAGE : u.cls === "rogue" ? POWER.ENERGY : u.cls === "deathknight" ? POWER.RUNIC_POWER : POWER.MANA;
}

/** Mana percent (Acore::PowerPctOrderPred, GN l.~1780: GetPowerPct(POWER_MANA), 0 for no maximum), for the stable ascending sort. */
const manaPct = (u: Unit): number => (u.maxPower ? f(f(u.power ?? 0) / f(u.maxPower)) : 0);
const f = Math.fround;

// 57669 Replenishment (spell_gen_replenishment, GEN l.4389–4425, a pair with the aura below, l.6361; the Retribution Paladin's Judgements of
// the Wise, 11 Dec 2026): OnObjectAreaTargetSelect of every effect at TARGET_UNIT_CASTER_AREA_RAID (l.4398–4419): those whose power is not mana
// leave (Acore::PowerCheck(POWER_MANA, false)); above 10 a sort by mana percent ascending (std::list::sort is stable) and the first 10. The
// arena case is not reached.
spellScripts["spell_gen_replenishment"] = {
  areaTargets: {
    0: (_world, _caster, targets) => {
      const mana = targets.filter((u) => !u.raidUnit && powerTypeOfPlayer(u) === POWER.MANA);
      return mana.length <= 10 ? mana : [...mana].sort((a, b) => manaPct(a) - manaPct(b)).slice(0, 10);
    },
  },
  casts: SCRIPT_CASTS.spell_gen_replenishment,
};
// 71941 Twisted Nightmares (spell_dreamwalker_twisted_nightmares, boss_valithria_dreamwalker.cpp l.1124–1142): its FORCE_CAST has the bearer cast 71940
// on himself, which the boss's module does itself (bosses/valithria/script.ts invigorate); the aura has no script of its own.
auraScripts["spell_dreamwalker_twisted_nightmares"] = { casts: [] };

// The aura half (spell_gen_replenishment_aura, l.4427–4456): Load (l.4431–4434) keeps the script only for an owner with mana, its
// DoEffectCalcAmount of effect 0 (PERIODIC_ENERGIZE) GetMaxPower(POWER_MANA) × 0.002f as int32 (Replenishment 57669; Infinite
// Replenishment 61782's 0.0025f is not reached). A pet or guardian whose class has no mana (the Spirit Wolves: creature_classlevelstats' warrior
// row has 0) is reached as its owner's raid is, and has nothing to restore: Load refuses. A player without a known pool (a model) is an error.
auraScripts["spell_gen_replenishment"] = {
  calcAmount: {
    0: (c) => {
      if (c.holder.kind !== "player" && !c.holder.maxPower) return c.amount;
      if (!c.holder.maxPower || casterState(c.holder)?.powerType !== POWER.MANA) throw new Error(`${c.holder.name}: Replenishment on a unit without a runner's mana pool is not built`);
      if (!c.holder.power) return c.amount;
      if (c.spell !== 57669) throw new Error(`spell ${c.spell}: spell_gen_replenishment_aura's other amounts are not built`);
      return Math.trunc(f(c.holder.maxPower * f(0.002)));
    },
  },
  casts: SCRIPT_CASTS.spell_gen_replenishment,
};

// 70769 Divine Storm! (spell_gen_divine_storm_cd_reset, GEN l.2197–2223; the Retribution T10 2P 70765's DUMMY proc, 11 Dec 2026): Load keeps
// it for a player caster only; OnEffectHitTarget of effect 0 (DUMMY) RemoveSpellCooldown(53385, true) (P l.3705–3711: the spell's entry only).
spellScripts["spell_gen_divine_storm_cd_reset"] = {
  effectHitTarget: {
    0: (_world, caster) => {
      if (caster.kind !== "player") return;
      const state = casterState(caster);
      if (state) delete state.cooldowns[53385];
    },
  },
  casts: SCRIPT_CASTS.spell_gen_divine_storm_cd_reset,
};

// spell_gen_proc_on_victim (SG l.5613–5629; Misery 33193 among its spells): OnEffectProc of effect 0 (PROC_TRIGGER_SPELL), the default
// prevented: the owner casts effect 0's trigger spell at the action target, triggered.
spellScripts["spell_gen_proc_on_victim"] = { casts: SCRIPT_CASTS.spell_gen_proc_on_victim };
auraScripts["spell_gen_proc_on_victim"] = {
  effectProc: {
    0: (c) => {
      const target = c.ev.target;
      const trigger = recordOf(c.spell)!.effects.find((e) => e.i === 0)!.trigger;
      if (target) castTriggered(c.world, c.holder, target, trigger, c.ev.at);
      return "prevent";
    },
  },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_gen_proc_on_victim,
};
