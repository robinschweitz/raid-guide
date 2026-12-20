// The warrior's AzerothCore scripts, from .pb-build/src/server/scripts/Spells/spell_warrior.cpp (WAR), registered by their spell_script_names
// names into hooks.ts: the Fury and Protection Warriors' on the runner (the manual warriors, 11 Dec 2026). Rage is spells/rage.ts.

import type { Unit, World } from "../../types.ts";
import { emit, inWorld } from "../../world.ts";
import { dist3 } from "../../geometry.ts";
import { isEnemyOf } from "../friendly.ts";
import { auraScripts, spellScripts } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { hasMechanic as hasMechanicOf, holds } from "./common.ts";
import { ATTR, firstRankOf, hasAttr, POWER, rankOf, recordOf, spellInfo } from "../data.ts";
import { castTriggered } from "../cast.ts";
import { calcValue, damageDone, damageTaken, powerCostOf } from "../damage.ts";
import { setRunicPower } from "../runes.ts";
import { casterState } from "../state.ts";
import { avoidanceSheet } from "../avoidance.ts";
import { pctOfMaxHealth } from "../heal.ts";
import { addPct, applyModF, auraEffectsOf, auraEffectsOfType, controlStateOf, isAffected, OP } from "../mods.ts";
import { meleeDamageTaken } from "../melee.ts";
import { totalAttackPower } from "../../character/sheet.ts";
import { castDelayedWithPeriodicAmount } from "./delayedPeriodic.ts";
import { pick, range, unitRng, type Rng } from "../../rng.ts";
import { removeAuraEntry } from "../../combat.ts";
import { PROC } from "../procs.ts";
import { isImmuneToEffect } from "../immunity.ts";
import { hasInArc } from "../meleeTable.ts";

const f = Math.fround;
/** SPELL_WARRIOR_BLOODTHIRST, SPELL_WARRIOR_BLOODTHIRST_DAMAGE, SPELL_WARRIOR_DEEP_WOUNDS_RANK_PERIODIC, SPELL_WARRIOR_T10_MELEE_4P_BONUS (WAR enum l.35–75). */
const BLOODTHIRST = 23885, BLOODTHIRST_DAMAGE = 23881, DEEP_WOUNDS_PERIODIC = 12721, T10_MELEE_4P = 70847;

/** A stream for a CalcValue that draws nothing (an effect without die sides); a draw from it is an error. */
const NO_DRAW: Rng = { s: 0, script: [] };

/** Unit::GetTotalAttackPowerValue(BASE_ATTACK) of a runner (its sheet's). */
function attackPower(unit: Unit): number {
  if (!unit.sheet) throw new Error(`${unit.name}: attack power without a sheet`);
  return totalAttackPower(unit.sheet);
}

// 23881 Bloodthirst (spell_warr_bloodthirst, WAR l.462–495):
// - OnEffectHitTarget on effect 0, SCHOOL_DAMAGE (l.471–482): SetHitDamage of ApplyPct(the effect's value, the main hand's attack power), then
//   SpellDamageBonusDone and SpellDamageBonusTaken with SPELL_DIRECT_DAMAGE. It replaces m_damage after EffectSchoolDMG's (at LAUNCH_TARGET,
//   SE l.333–334); the runner's OnHit is the same place (the effect's HIT_TARGET handlers run before OnHit, S l.2820, and no other script
//   changes the damage between).
// - OnEffectHit on effect 1, DUMMY (l.484–488): the caster casts 23885 at itself, triggered, with base point 0 the effect's value.
spellScripts["spell_warr_bloodthirst"] = {
  casts: SCRIPT_CASTS.spell_warr_bloodthirst,
  onHit: (world, caster, target, spell) => {
    let damage = Math.trunc(f(f(f(calcValue(caster, { ...recordOf(spell.id)!, id: spell.id }, 0, unitRng(world, caster))) * attackPower(caster)) / 100));
    damage = damageDone(world, caster, target, spell, 0, damage, "direct");
    return damageTaken(caster, target, spell, damage, "direct", world.profile);
  },
  effectHit: {
    1: (world, caster, _spell, value, at) => { castTriggered(world, caster, caster, BLOODTHIRST, at, { amounts: { 0: value } }); },
  },
};

// 23880 Bloodthirst's heal (spell_warr_bloodthirst_heal, WAR l.498–515): OnEffectLaunchTarget on effect 0, HEAL: SetEffectValue of
// CountPctFromMaxHealth(23881's effect 1 CalcValue with the caster).
spellScripts["spell_warr_bloodthirst_heal"] = {
  casts: SCRIPT_CASTS.spell_warr_bloodthirst_heal,
  launchTarget: {
    0: (_world, caster) => pctOfMaxHealth(caster, calcValue(caster, { ...recordOf(BLOODTHIRST_DAMAGE)!, id: BLOODTHIRST_DAMAGE }, 1, NO_DRAW)),
  },
};

// -12834 Deep Wounds, the talent (spell_warr_deep_wounds_aura, WAR l.1054–1081): OnEffectProc on effect 0, PROC_TRIGGER_SPELL,
// PreventDefaultAction; a player holder casts its effect 0's trigger (12162, 12850 or 12868) at the action target, triggered, with base
// point int32((UNIT_FIELD_MAXDAMAGE + MINDAMAGE) / 2): the off hand's for an off-hand attack's event (PROC_FLAG_DONE_OFFHAND_ATTACK).
auraScripts["spell_warr_deep_wounds_aura"] = {
  casts: SCRIPT_CASTS.spell_warr_deep_wounds_aura,
  effectProc: {
    0: (c) => {
      if (c.holder.kind !== "player") return "prevent";
      const sheet = c.holder.sheet;
      if (!sheet) throw new Error(`${c.holder.name}: Deep Wounds without a sheet`);
      const w = c.ev.typeMask & PROC.DONE_OFFHAND_ATTACK ? sheet.offHand : sheet.mainHand;
      if (!w) throw new Error(`${c.holder.name}: Deep Wounds from a hand without a weapon`);
      const bp = Math.trunc(f(f(w.maxDamage + w.minDamage) / 2));
      const trigger = c.record.effects.find((e) => e.i === 0)!.trigger;
      if (c.ev.target) castTriggered(c.world, c.holder, c.ev.target, trigger, c.ev.at, { amounts: { 0: bp }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

// -12162 Deep Wounds' dummy (spell_warr_deep_wounds, WAR l.256–282): OnEffectHitTarget on effect 0, DUMMY: max(the value, 0), the hit unit's
// MeleeDamageBonusTaken (BASE_ATTACK, the spell), ApplyPct of 16 × the rank / 6, then the target's CastDelayedSpellWithPeriodicAmount(the
// caster, 12721, PERIODIC_DAMAGE, that, effect 0).
spellScripts["spell_warr_deep_wounds"] = {
  casts: SCRIPT_CASTS.spell_warr_deep_wounds,
  effectHitTarget: {
    0: (world, caster, target, spell, value, at) => {
      let damage = Math.max(value, 0);
      damage = meleeDamageTaken(world, caster, target, damage, 0, spell, spell.school);
      damage = Math.trunc(f(f(f(damage) * f(f(16 * rankOf(spell.id)) / f(6))) / 100));
      castDelayedWithPeriodicAmount(world, target, caster, DEEP_WOUNDS_PERIODIC, damage, at);
    },
  },
};

/** SPELL_WARRIOR_T10_MELEE_4P_EXTRA_CHARGE, SPELL_WARRIOR_SLAM_GCD_REDUCED, SPELL_WARRIOR_EXECUTE_GCD_REDUCED; Slam! (WAR enum l.72–75, l.1101). */
const T10_EXTRA_CHARGE = 70849, SLAM_GCD_REDUCED = 71072, EXECUTE_GCD_REDUCED = 71069, SLAM_PROC = 46916;
/** Unit::RemoveAurasDueToSpell(id) with AURA_REMOVE_BY_DEFAULT. */
function removeAurasOf(world: World, unit: Unit, id: number, at: number): void {
  for (const a of [...unit.auras]) if (a.spell === id) removeAuraEntry(world, unit, a, "default", at);
}
// -46913 Bloodsurge and -29723 Sudden Death (spell_warr_extra_proc, WAR l.1084–1141): OnEffectProc on effect 0 (PROC_TRIGGER_SPELL: Slam!
// 46916 or Sudden Death 52437). Without the T10 melee 4P bonus 70847's effect 0 the default trigger casts. With it, roll_chance_i(its amount)
// (`amount > irand(0, 99)`, from the holder's stream):
// - failed: with the GCD-reduced aura of this proc (71072 for Slam!, 71069 for Sudden Death) held, PreventDefaultAction; else 70849 is
//   removed and the default trigger casts;
// - passed: PreventDefaultAction; 70849, 71072 and 71069 removed; the holder casts 70849, the trigger and the GCD-reduced aura at itself,
//   triggered, with this aura effect.
auraScripts["spell_warr_extra_proc"] = {
  casts: SCRIPT_CASTS.spell_warr_extra_proc,
  effectProc: {
    0: (c) => {
      const t10 = auraEffectsOf(c.holder).find((e) => e.spell === T10_MELEE_4P && e.i === 0);
      if (!t10) return;
      const trigger = c.record.effects.find((e) => e.i === 0)!.trigger;
      const reduced = trigger === SLAM_PROC ? SLAM_GCD_REDUCED : EXECUTE_GCD_REDUCED;
      const at = c.ev.at;
      if (!(t10.amount > range(unitRng(c.world, c.holder), 0, 99))) {
        if (holds(c.holder, reduced)) return "prevent";
        removeAurasOf(c.world, c.holder, T10_EXTRA_CHARGE, at);
        return;
      }
      // Sudden Death's passed branch (the Arms Warrior, 17 Dec 2026) as Bloodsurge's: 70849, 52437 and 71069.
      for (const id of [T10_EXTRA_CHARGE, SLAM_GCD_REDUCED, EXECUTE_GCD_REDUCED]) removeAurasOf(c.world, c.holder, id, at);
      const opts = { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } };
      for (const id of [T10_EXTRA_CHARGE, trigger, reduced]) castTriggered(c.world, c.holder, c.holder, id, at, opts);
      return "prevent";
    },
  },
};

/**
 * SendMiss (WAR l.330–343, l.396–409): a missed hit also logs the triggered spell's miss (Unit::SendSpellMiss, SMSG_SPELLLOGMISS): the
 * stream's miss event of that spell with the same result.
 */
function sendMiss(world: World, caster: Unit, target: Unit, id: number, miss: "miss" | "dodge" | "parry" | "block" | "immune" | null): void {
  if (miss) emit(world, { e: "miss", source: caster.id, unit: target.id, spell: id, ...(miss !== "miss" ? { outcome: miss } : {}) });
}

/** SPELL_WARRIOR_SLAM (WAR enum l.53). */
const SLAM = 50783;
// -1464 Slam (spell_warr_slam, WAR l.320–355): BeforeHit's SendMiss; OnEffectHitTarget on effect 0, DUMMY: the caster casts 50783 at the hit
// unit with base point 0 the effect's value, TRIGGERED_FULL_MASK.
spellScripts["spell_warr_slam"] = {
  casts: SCRIPT_CASTS.spell_warr_slam,
  beforeHit: (world, caster, target, _spell, miss) => sendMiss(world, caster, target, SLAM, miss),
  effectHitTarget: {
    0: (world, caster, target, _spell, value, at) => { castTriggered(world, caster, target, SLAM, at, { amounts: { 0: value } }); },
  },
};

/** SPELL_AURA_MOD_DECREASE_SPEED (SAD l.40); ICON_GENERIC_DAZE, SPELL_GENERIC_AFTERMATH (WAR l.936–937); MECHANIC_SNARE 11, MECHANIC_DAZE 27. */
const MOD_DECREASE_SPEED = 33, ICON_GENERIC_DAZE = 15, GENERIC_AFTERMATH = 18118, MECHANIC_SNARE = 11, MECHANIC_DAZE = 27;
const FAMILY_MAGE = 3, FAMILY_WARRIOR = 4, FAMILY_PALADIN = 10;
/** Whether a spell's own mechanic or one of its effects' is `m` (SpellInfo::HasEffectMechanic). */
const hasMechanic = (r: { mechanic?: number; effects: readonly { mechanic?: number }[] }, m: number): boolean => r.mechanic === m || r.effects.some((e) => e.mechanic === m);
// 47450 Heroic Strike and its ranks (spell_warr_heroic_strike, WAR l.940–995): OnHit, +35 % (AddPct) where the hit unit holds a
// MOD_DECREASE_SPEED effect of Piercing Howl or Dazed (warrior flags [1] 0x20 or 0x200000), of a generic daze (icon 15 with a daze or snare
// mechanic), of Aftermath 18118, Blast Wave (mage flags [1] 0x40) or Avenger's Shield (paladin flags [2] 0x4000).
spellScripts["spell_warr_heroic_strike"] = {
  casts: SCRIPT_CASTS.spell_warr_heroic_strike,
  onHit: (_world, _caster, target, _spell, damage) => {
    const dazed = auraEffectsOf(target).some((e) => {
      if (e.aura !== MOD_DECREASE_SPEED) return false;
      const r = recordOf(e.spell);
      if (!r) return false;
      if (r.family === FAMILY_WARRIOR && (r.familyFlags[1]! & (0x20 | 0x200000))) return true;
      if (r.icon === ICON_GENERIC_DAZE && (hasMechanic(r, MECHANIC_DAZE) || hasMechanic(r, MECHANIC_SNARE))) return true;
      return e.spell === GENERIC_AFTERMATH || (r.family === FAMILY_MAGE && (r.familyFlags[1]! & 0x40) !== 0) || (r.family === FAMILY_PALADIN && (r.familyFlags[2]! & 0x4000) !== 0);
    });
    return dazed ? addPct(damage, 35, true) : damage;
  },
};

/** SPELL_WARRIOR_EXECUTE, SPELL_WARRIOR_GLYPH_OF_EXECUTION, SPELL_WARRIOR_SUDDEN_DEATH (WAR enum l.43–55). */
const EXECUTE = 20647, GLYPH_OF_EXECUTION = 58367, SUDDEN_DEATH = 52437, SUDDEN_DEATH_R1 = 29723;
// -5308 Execute (spell_warr_execute, WAR l.382–437): BeforeHit's SendMiss; OnEffectHitTarget on effect 0, DUMMY, at a hit unit:
// - rageUsed = min(300 − CalcPowerCost, the rage now) (the cost already taken at the cast), the rage left max(0, rage − rageUsed);
// - while the Sudden Death buff 52437 is held and the talent of rank chain 29723 is the caster's (GetAuraOfRankedSpell: the sheet's passive),
//   the rage left is at least the talent's effect 1 CalcValue() (no caster: its base points) × 10 (l.418–424; the Arms Warrior, 17 Dec 2026);
// - SetPower(RAGE, the rage left);
// - with the Glyph of Execution 58367 effect 0, rageUsed + its amount × 10;
// - bp = the value + int32(rageUsed × the effect's DamageMultiplier + the main hand's attack power × 0.2), cast 20647 at the target,
//   triggered, with the original caster.
spellScripts["spell_warr_execute"] = {
  casts: SCRIPT_CASTS.spell_warr_execute,
  beforeHit: (world, caster, target, _spell, miss) => sendMiss(world, caster, target, EXECUTE, miss),
  effectHitTarget: {
    0: (world, caster, target, spell, value, at) => {
      const rage = caster.power ?? 0;
      let rageUsed = Math.min(300 - powerCostOf(caster, spell), rage);
      const newRage = Math.max(0, rage - rageUsed);
      let keep = newRage;
      const talent = holds(caster, SUDDEN_DEATH) ? (caster.sheet?.auras ?? []).find((id) => firstRankOf(id) === SUDDEN_DEATH_R1) : undefined;
      if (talent !== undefined) keep = Math.max(keep, calcValue(null, { ...recordOf(talent)!, id: talent }, 1, NO_DRAW) * 10);
      setRunicPower(world, caster, keep, true, false, POWER.RAGE);
      const glyph = auraEffectsOf(caster).find((e) => e.spell === GLYPH_OF_EXECUTION && e.i === 0);
      if (glyph) rageUsed += glyph.amount * 10;
      const mult = spell.effects.find((e) => e.i === 0)!.damageMultiplier ?? 1;
      const bp = value + Math.trunc(f(f(rageUsed * f(mult)) + f(attackPower(caster) * f(0.2))));
      castTriggered(world, caster, target, EXECUTE, at, { amounts: { 0: bp } });
    },
  },
};

// 12809 Concussion Blow (spell_warr_concussion_blow, WAR l.446–460): OnEffectHitTarget on effect 2, DUMMY: SetHitDamage(CalculatePct(the main
// hand's attack power, the effect's value)), no done or taken bonus. The runner sets the hit damage in OnHit, the same place (the effects'
// HIT_TARGET handlers run before OnHit, S l.2820); the DUMMY hook only marks the effect handled. The value is CalcValue's, as GetEffectValue.
spellScripts["spell_warr_concussion_blow"] = {
  casts: SCRIPT_CASTS.spell_warr_concussion_blow,
  effectHitTarget: { 2: () => {} },
  onHit: (world, caster, _target, spell) => {
    const value = calcValue(caster, { ...recordOf(spell.id)!, id: spell.id }, 2, unitRng(world, caster));
    return Math.trunc(f(f(attackPower(caster) * value) / 100));
  },
};

/** SPELL_WARRIOR_LAST_STAND_TRIGGERED (WAR enum l.46). */
const LAST_STAND_TRIGGERED = 12976;
// 12975 Last Stand (spell_warr_last_stand, WAR l.233–253): OnEffectHit on effect 0, DUMMY: the caster casts 12976 at itself, triggered, with
// base point 0 int32(CountPctFromMaxHealth(the effect's value)).
spellScripts["spell_warr_last_stand"] = {
  casts: SCRIPT_CASTS.spell_warr_last_stand,
  effectHit: {
    0: (world, caster, _spell, value, at) => { castTriggered(world, caster, caster, LAST_STAND_TRIGGERED, at, { amounts: { 0: pctOfMaxHealth(caster, value) } }); },
  },
};

/** Shield Slam's category (WAR l.1172). */
const SHIELD_SLAM_CATEGORY = 1209;
// -46951 Sword and Board (spell_warr_sword_and_board, WAR l.1164–1180): OnEffectProc on effect 0 (PROC_TRIGGER_SPELL, the default trigger
// 50227 still cast): a player holder's RemoveCategoryCooldown(1209) (Player::RemoveCategoryCooldown P l.3713–3719: every spell of the
// category), the runner's cooldown entries of the spells in that category.
auraScripts["spell_warr_sword_and_board"] = {
  casts: SCRIPT_CASTS.spell_warr_sword_and_board,
  effectProc: {
    0: (c) => {
      if (c.holder.kind !== "player") return;
      const state = casterState(c.holder);
      if (!state) throw new Error(`${c.holder.name}: Sword and Board on a unit off the runner`);
      for (const key of Object.keys(state.cooldowns)) if (recordOf(Number(key))?.cast?.category === SHIELD_SLAM_CATEGORY) delete state.cooldowns[Number(key)];
    },
  },
};

/** SPELL_WARRIOR_DAMAGE_SHIELD_DAMAGE (WAR enum l.38). */
const DAMAGE_SHIELD_DAMAGE = 59653;
// -58872 Damage Shield (spell_warr_damage_shield, WAR l.357–373): OnEffectProc on effect 0, DUMMY, PreventDefaultAction: damage
// CalculatePct(int32(GetShieldBlockValue()), the amount) (Player::GetShieldBlockValue P l.5275–5282: avoidance.ts's held sheet's blockValue);
// the holder casts 59653 at the proc target with that base point, triggered, with this aura effect.
auraScripts["spell_warr_damage_shield"] = {
  casts: SCRIPT_CASTS.spell_warr_damage_shield,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const target = c.ev.target;
      if (!target) return "prevent";
      const damage = Math.trunc(f(f(avoidanceSheet(c.holder).blockValue * c.amount(0)) / 100));
      castTriggered(c.world, c.holder, target, DAMAGE_SHIELD_DAMAGE, c.ev.at, { amounts: { 0: damage }, triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
};

/** SPELL_WARRIOR_GLYPH_OF_BLOCKING_BUFF (WAR enum). */
const GLYPH_OF_BLOCKING_BUFF = 58374;
// 58375 Glyph of Blocking (spell_warr_glyph_of_blocking, WAR l.1182–1198): OnEffectProc on effect 0, DUMMY, PreventDefaultAction: the holder
// casts 58374 (+10 % block value) at itself, triggered, with this aura effect.
auraScripts["spell_warr_glyph_of_blocking"] = {
  casts: SCRIPT_CASTS.spell_warr_glyph_of_blocking,
  prevents: [0],
  effectProc: {
    0: (c) => {
      castTriggered(c.world, c.holder, c.holder, GLYPH_OF_BLOCKING_BUFF, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
};

/** SPELL_WARRIOR_T10_PROT_4P_ABSORB (WAR enum l.69). */
const T10_PROT_4P_ABSORB = 70845;
// 70844 Item - Warrior T10 Protection 4P Bonus (spell_warr_item_t10_prot_4p_bonus, WAR l.1204–1222): OnProc, PreventDefaultAction: the
// holder casts 70845 at itself, triggered, with base point 0 CalculatePct(max health, effect 1's CalcValue) and effect 0 as triggering aura.
auraScripts["spell_warr_item_t10_prot_4p_bonus"] = {
  casts: SCRIPT_CASTS.spell_warr_item_t10_prot_4p_bonus,
  proc: (c) => {
    const pct = calcValue(c.holder, { ...c.record, id: c.spell }, 1, NO_DRAW);
    castTriggered(c.world, c.holder, c.holder, T10_PROT_4P_ABSORB, c.ev.at, { amounts: { 0: pctOfMaxHealth(c.holder, pct) }, triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
    return "prevent";
  },
};

// ---- The warriors' full kits (17 Dec 2026): Charge, Mocking Blow, Retaliation, Vigilance. ----

/** SPELL_WARRIOR_CHARGE, SPELL_WARRIOR_JUGGERNAUT_CRIT_BONUS_TALENT (WAR enum). */
const CHARGE_RAGE = 34846, JUGGERNAUT_TALENT = 64976, JUGGERNAUT_BUFF = 65156;
// -100 Charge (spell_warr_charge, WAR l.288–312): OnEffectHitTarget on effect 1, DUMMY (TARGET_UNIT_CASTER): the caster casts 34846 at
// itself, triggered, with base point 0 the effect's value; with Juggernaut 64976 held (the Arms Warrior's talent, 17 Dec 2026) also 65156 at
// itself, triggered (l.303–305).
spellScripts["spell_warr_charge"] = {
  casts: SCRIPT_CASTS.spell_warr_charge,
  effectHitTarget: {
    1: (world, caster, _target, _spell, value, at) => {
      castTriggered(world, caster, caster, CHARGE_RAGE, at, { amounts: { 0: value } });
      if (holds(caster, JUGGERNAUT_TALENT)) castTriggered(world, caster, caster, JUGGERNAUT_BUFF, at);
    },
  },
};

// 694 Mocking Blow (spell_warr_mocking_blow, WAR l.91–105): OnHit, SetHitDamage(0) where the hit unit is immune to effect 1 (the taunt aura,
// IsImmunedToSpellEffect; immunity.ts isImmuneToEffect).
spellScripts["spell_warr_mocking_blow"] = {
  casts: SCRIPT_CASTS.spell_warr_mocking_blow,
  onHit: (world, _caster, target, spell, damage) => (isImmuneToEffect(world, target, spell, spell.effects.find((e) => e.i === 1)!) ? 0 : damage),
};

/** SPELL_WARRIOR_RETALIATION_DAMAGE (WAR enum). */
const RETALIATION_DAMAGE = 20240;
// 20230 Retaliation (spell_warr_retaliation, WAR l.898–925):
// - CheckProc (l.906–914): not the warrior's own action (actor = action target); the actor in front of the action target (isInFront(actor,
//   π): meleeTable.ts hasInArc) and the holder not stunned (UNIT_STATE_STUNNED: mods.ts controlStateOf "stun").
// - OnEffectProc on effect 0, DUMMY: PreventDefaultAction; the action target casts 20240 at the actor, triggered, with the aura effect.
auraScripts["spell_warr_retaliation"] = {
  casts: SCRIPT_CASTS.spell_warr_retaliation,
  checkProc: (c) => {
    const target = c.ev.target;
    if (!target || c.ev.actor === target) return false;
    return hasInArc(target, c.ev.actor, Math.PI) && controlStateOf(c.holder) !== "stun";
  },
  prevents: [0],
  effectProc: {
    0: (c) => {
      castTriggered(c.world, c.ev.target!, c.ev.actor, RETALIATION_DAMAGE, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
};

/** SPELL_WARRIOR_VIGILANCE_PROC, _VIGILANCE_REDIRECT_THREAT, _GLYPH_OF_VIGILANCE, _TAUNT, SPELL_GEN_DAMAGE_REDUCTION_AURA (WAR enum). */
const VIGILANCE_PROC = 50725, VIGILANCE_REDIRECT = 59665, GLYPH_OF_VIGILANCE = 63326, TAUNT = 355, DAMAGE_REDUCTION = 68066;
/** Blessing of Sanctuary, Greater Blessing of Sanctuary, Renewed Hope (WAR enum l.85–87). */
const SANCTUARY = 20911, GREATER_SANCTUARY = 25899, RENEWED_HOPE = 63944;
// 50720 Vigilance (spell_warr_vigilance, WAR l.719–800), on effect 0 (PROC_TRIGGER_SPELL):
// - OnEffectApply (REAL_OR_REAPPLY, l.744–751): the holder casts 68066 (3 % less damage taken) at itself and, with a caster, 59665 at the
//   caster (the holder's threat redirect to the warrior), both triggered. The runner's AfterEffectApply is the place (no hook of the aura's
//   own apply is between).
// - OnEffectRemove (l.753–765): 68066 removed unless the holder has Blessing of Sanctuary, its greater form or Renewed Hope (which give the
//   same aura); the holder's redirect of 59665 to the caster unregistered (ThreatManager::UnregisterRedirectThreat: Unit.redirects).
// - CheckProc (l.767–775): a caster (Aura::GetCaster) is there. OnEffectProc (l.777–785): PreventDefaultAction; the holder casts 50725 at the
//   caster, triggered, with the aura effect.
auraScripts["spell_warr_vigilance"] = {
  casts: SCRIPT_CASTS.spell_warr_vigilance,
  afterApply: {
    0: (world, holder, aura, at) => {
      castTriggered(world, holder, holder, DAMAGE_REDUCTION, at);
      const caster = world.units[aura.source];
      if (caster?.alive) castTriggered(world, holder, caster, VIGILANCE_REDIRECT, at);
    },
  },
  afterRemove: {
    0: (world, holder, aura, _mode, at) => {
      if (holds(holder, DAMAGE_REDUCTION) && ![SANCTUARY, GREATER_SANCTUARY, RENEWED_HOPE].some((id) => holds(holder, id))) removeAurasOf(world, holder, DAMAGE_REDUCTION, at);
      if (holder.redirects) {
        const left = holder.redirects.filter((r) => !(r.spell === VIGILANCE_REDIRECT && r.target === aura.source));
        if (left.length) holder.redirects = left; else delete holder.redirects;
      }
    },
  },
  checkProc: (c) => !!c.world.units[c.held?.source ?? c.holder.id],
  prevents: [0],
  effectProc: {
    0: (c) => {
      const caster = c.world.units[c.held?.source ?? c.holder.id]!;
      castTriggered(c.world, c.holder, caster, VIGILANCE_PROC, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
};
// 59665 Vigilance (Redirect Threat) (spell_warr_vigilance_redirect_threat, WAR l.802–820): OnEffectHitTarget on effect 0, REDIRECT_THREAT:
// with the Glyph of Vigilance 63326 effect 0 on the hit warrior, SetEffectValue(+ its amount). No premade has the glyph: an error if held.
spellScripts["spell_warr_vigilance_redirect_threat"] = {
  casts: SCRIPT_CASTS.spell_warr_vigilance_redirect_threat,
  launchTarget: {
    0: (_world, _caster, _original, target, _spell, value) => {
      if (holds(target, GLYPH_OF_VIGILANCE)) throw new Error(`${target.name}: the Glyph of Vigilance's redirect (WAR l.811–815) is not built`);
      return value;
    },
  },
};
// 50725 Vigilance (spell_warr_vigilance_trigger, WAR l.822–843): OnEffectHitTarget on effect 0, SCRIPT_EFFECT: PreventHitDefaultEffect; a
// hit player's Taunt 355 cooldown removed (Player::RemoveSpellCooldown(355, true): the runner's cooldown entry).
spellScripts["spell_warr_vigilance_trigger"] = {
  casts: SCRIPT_CASTS.spell_warr_vigilance_trigger,
  effectHitTarget: {
    0: (_world, _caster, target) => {
      if (target.kind === "player") { const state = casterState(target); if (state) delete state.cooldowns[TAUNT]; }
      return "prevent";
    },
  },
};

/** MECHANIC_IMMUNE_SHIELD (SharedDefines.h Mechanics). */
const MECHANIC_IMMUNE_SHIELD = 29;
// 64380 Shattering Throw, cast with 64382 (spell_linked_spell 64382 → 64380) (spell_warr_shattering_throw, WAR l.613–630): OnEffectHitTarget on
// effect 0, SCRIPT_EFFECT: PreventHitDefaultEffect; the hit unit's auras of MECHANIC_IMMUNE_SHIELD removed (RemoveAurasWithMechanic, the
// spell's own mechanic or an effect's: common.ts hasMechanic) with AURA_REMOVE_BY_ENEMY_SPELL.
spellScripts["spell_warr_shattering_throw"] = {
  casts: SCRIPT_CASTS.spell_warr_shattering_throw,
  effectHitTarget: {
    0: (world, _caster, target, _spell, _value, at) => {
      for (const a of target.auras.filter((x) => hasMechanicOf(x.spell, MECHANIC_IMMUNE_SHIELD))) removeAuraEntry(world, target, a, "enemySpell", at);
      return "prevent";
    },
  },
};

// ---- The Arms Warrior (17 Dec 2026): Rend, Overpower, Sweeping Strikes, Sudden Death, Juggernaut. ----

/** SPELL_AURA_ABILITY_IGNORE_AURASTATE (SpellAuraDefines.h). */
const ABILITY_IGNORE_AURASTATE = 262;
/**
 * Unit::HasAuraState(AURA_STATE_HEALTH_ABOVE_75_PERCENT, spell, caster) (U l.7463–7487): a caster's held ABILITY_IGNORE_AURASTATE affecting
 * the spell answers yes (l.7469–7472); else the holder's state, which Unit::SetHealth keeps (U l.640): alive and HealthAbovePct(75), the
 * health above CountPctFromMaxHealth(75) (uint32 of maxHp × 75.0f / 100.0f, Unit.h).
 */
function healthAbove75State(caster: Unit, target: Unit, spell: { family: number; familyFlags: [number, number, number] }): boolean {
  if (auraEffectsOfType(caster, ABILITY_IGNORE_AURASTATE).some((e) => isAffected(spell, e.family, e.classMask))) return true;
  return target.alive && target.hp > Math.trunc(f(f(target.maxHp * 75) / 100));
}

// -772 Rend (spell_warr_rend, WAR l.572–611): DoEffectCalcAmount of effect 0 (PERIODIC_DAMAGE), with a caster (canBeRecalculated false):
// amount += int32(ApplyEffectModifiers(the spell, effect 0, mwb)), mwb = ((the main hand's summed item damage min + max) / 2 + attack power ×
// GetAttackTime(BASE_ATTACK) / 14000) × 0.2f, in float (GetWeaponDamageRange: the item's damage indexes 0 and 1, Weapon min/max and second;
// GetAttackTime: Weapon.attackTime). For rank 9 and above, a holder with AURA_STATE_HEALTH_ABOVE_75_PERCENT for this spell and caster:
// AddPct(amount, effect 2's CalcValue with the caster) (the 35 %).
auraScripts["spell_warr_rend"] = {
  casts: SCRIPT_CASTS.spell_warr_rend,
  calcAmount: {
    0: (c) => {
      const sheet = c.caster.sheet;
      if (!sheet) throw new Error(`${c.caster.name}: Rend's amount without a sheet`);
      const w = sheet.mainHand;
      if (!w) throw new Error(`${c.caster.name}: Rend's amount without a main-hand weapon`);
      const ap = f(attackPower(c.caster)), mws = w.attackTime;
      const mwbMin = f(f(0 + w.min) + w.second[0]), mwbMax = f(f(0 + w.max) + w.second[1]);
      const mwb = f(f(f(f(mwbMin + mwbMax) / 2) + f(f(ap * mws) / 14000)) * f(0.2));
      const info = spellInfo(c.spell);
      let amount = c.amount + Math.trunc(applyModF(c.caster, info, OP.EFFECT1, applyModF(c.caster, info, OP.ALL_EFFECTS, mwb)));
      if (rankOf(c.spell) >= 9 && healthAbove75State(c.caster, c.holder, info))
        amount = addPct(amount, calcValue(c.caster, { ...recordOf(c.spell)!, id: c.spell }, 2, NO_DRAW), true);
      return amount;
    },
  },
};

/** SPELL_WARRIOR_UNRELENTING_ASSAULT_RANK_1/_2 and _TRIGGER_1/_2 (WAR enum l.60–63). */
const UNRELENTING_ASSAULT_1 = 46859, UNRELENTING_ASSAULT_2 = 46860, UNRELENTING_ASSAULT_TRIGGER_1 = 64849, UNRELENTING_ASSAULT_TRIGGER_2 = 64850;
// 7384 Overpower (spell_warr_overpower, WAR l.515–549): OnEffectHitTarget on effect 0 (SPELL_EFFECT_ANY): with Unrelenting Assault rank 1
// (46859) 64849, else with rank 2 (46860) 64850; a hit player that is casting (UNIT_STATE_CASTING: a cast under way, CasterState.casting)
// casts it at itself, triggered, with the warrior as the original caster. The default effect runs on.
spellScripts["spell_warr_overpower"] = {
  casts: SCRIPT_CASTS.spell_warr_overpower,
  effectHitTarget: {
    0: (world, caster, target, _spell, _value, at) => {
      const id = holds(caster, UNRELENTING_ASSAULT_1) ? UNRELENTING_ASSAULT_TRIGGER_1 : holds(caster, UNRELENTING_ASSAULT_2) ? UNRELENTING_ASSAULT_TRIGGER_2 : 0;
      if (!id || target.kind !== "player" || !casterState(target)?.casting) return;
      castTriggered(world, target, target, id, at, { originalCaster: caster.id });
    },
  },
};

/** NOMINAL_MELEE_RANGE (ObjectDefines.h): SelectNearbyNoTotemTarget's default distance. */
const NOMINAL_MELEE_RANGE = 5;
/**
 * Unit::SelectNearbyNoTotemTarget(exclude) (U l.13094–13127) from `actor`, as scripts/rogue.ts's Blade Flurry builds it: an unfriendly living
 * unit within 5 yd (both combat reaches added), not the actor's victim (its target) nor `exclude`, picked at random by one draw from the
 * actor's stream over the list in unit id order [I]; null for none.
 */
function selectNearbyNoTotemTarget(world: World, actor: Unit, exclude: Unit | null): Unit | null {
  const vicId = actor.target;
  const vic = vicId === undefined || vicId === null ? null : world.units.find((u) => u.id === vicId) ?? null;
  const list = inWorld(world).filter((u) => u !== actor && u !== vic && u !== exclude && u.alive
    && dist3(actor.pos, actor.z, u.pos, u.z) <= NOMINAL_MELEE_RANGE + actor.combatReach + u.combatReach && isEnemyOf(world, actor, u)).sort((a, b) => a.id - b.id);
  return list.length ? pick(unitRng(world, actor), list) : null;
}

/** SPELL_WARRIOR_SWEEPING_STRIKES_EXTRA_ATTACK_1/_2, SPELL_WARRIOR_WHIRLWIND_MAIN/_OFF (WAR enum l.56–67). */
const SWEEPING_EXTRA_1 = 12723, SWEEPING_EXTRA_2 = 26654, WHIRLWIND_MAIN = 50622, WHIRLWIND_OFF = 44949;
/** The proc target each holder's CheckProc chose (_procTargetGUID), for its HandleProc. */
const sweepingTargets = new WeakMap<Unit, Unit>();
// 12328 Sweeping Strikes (spell_warr_sweeping_strikes, WAR l.633–717):
// - DoCheckProc: no actor refuses; the event's spell 12723, 26654 or Whirlwind's off-hand 44949 refuses; Whirlwind's main hand 50622 (also
//   Bladestorm's) refuses while the actor's 12723 cooldown runs (HasSpellCooldown: CasterState.cooldowns); then SelectNearbyNoTotemTarget(the
//   proc target) from the actor, kept for the proc; none refuses.
// - OnEffectProc of effect 0 (DUMMY): PreventDefaultAction; without that unit nothing. With the event's damage: Execute's 20647 at a unit
//   without AURA_STATE_HEALTHLESS_20_PERCENT (U l.638: alive and health below CountPctFromMaxHealth(20)) casts 26654 (normalized weapon
//   damage) at it, triggered, with this aura effect; otherwise, for Whirlwind's 50622, the actor's 12723 cooldown of 500 ms
//   (AddSpellCooldown(12723, 0, 500)), then 12723 at it, triggered, base point 0 the damage's GetUnmitigatedDamage (procs.ts
//   ProcEvent.unmitigated), with this aura effect. An event without the figure is an error, as Blade Flurry's.
auraScripts["spell_warr_sweeping_strikes"] = {
  casts: SCRIPT_CASTS.spell_warr_sweeping_strikes,
  prevents: [0],
  checkProc: (c) => {
    const actor = c.ev.actor;
    const id = c.ev.spell?.id;
    if (id === SWEEPING_EXTRA_1 || id === SWEEPING_EXTRA_2 || id === WHIRLWIND_OFF) return false;
    if (id === WHIRLWIND_MAIN && (casterState(actor)?.cooldowns[SWEEPING_EXTRA_1] ?? -1) > c.ev.at) return false;
    const target = selectNearbyNoTotemTarget(c.world, actor, c.ev.target ?? null);
    if (!target) { sweepingTargets.delete(c.holder); return false; }
    sweepingTargets.set(c.holder, target);
    return true;
  },
  effectProc: {
    0: (c) => {
      const target = sweepingTargets.get(c.holder);
      if (!target) return "prevent";
      const id = c.ev.spell?.id;
      const byAura = { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } };
      const healthless20 = target.alive && target.hp < Math.trunc(f(f(target.maxHp * 20) / 100));
      if (id === EXECUTE && !healthless20) {
        castTriggered(c.world, c.holder, target, SWEEPING_EXTRA_2, c.ev.at, byAura);
        return "prevent";
      }
      if (id === WHIRLWIND_MAIN) {
        const state = casterState(c.ev.actor);
        if (!state) throw new Error(`${c.ev.actor.name}: Sweeping Strikes' cooldown on a unit off the runner`);
        state.cooldowns[SWEEPING_EXTRA_1] = c.ev.at + 500;
      }
      const damage = c.ev.unmitigated;
      if (damage === undefined) throw new Error(`${c.holder.name}: Sweeping Strikes' hit ${SWEEPING_EXTRA_1} needs the hit's unmitigated damage (DamageInfo::GetUnmitigatedDamage U l.290–293), which this proc event does not carry`);
      castTriggered(c.world, c.holder, target, SWEEPING_EXTRA_1, c.ev.at, { amounts: { 0: damage }, ...byAura });
      return "prevent";
    },
  },
};

// -29723 Sudden Death (and -12281 Sword Specialization) (spell_warr_weapon_required_proc, WAR l.1144–1162): DoCheckProc: an event without a
// spell (a white swing) passes; a spell's needs SPELL_ATTR3_REQUIRES_MAIN_HAND_WEAPON. Sudden Death's other script is spell_warr_extra_proc.
auraScripts["spell_warr_weapon_required_proc"] = {
  casts: SCRIPT_CASTS.spell_warr_weapon_required_proc,
  checkProc: (c) => !c.ev.spell || hasAttr(c.ev.spell, ATTR.REQUIRES_MAIN_HAND_WEAPON),
};
