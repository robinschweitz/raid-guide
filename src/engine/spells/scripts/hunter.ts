// The hunter's AzerothCore scripts, from .pb-build/src/server/scripts/Spells/spell_hunter.cpp (HUN), registered by their spell_script_names
// names into hooks.ts: the Marksmanship Hunter's on the runner (stage S8a1, docs/superpowers/plans/2026-12-07-hunter-s8a1.md; spec
// docs/superpowers/specs/2026-12-07-hunter-s8-design.md "The kit").

import type { Aura, Unit, World } from "../../types.ts";
import { auraScripts, spellScripts } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { holds, pctOf } from "./common.ts";
import { EFFECT, recordOf, spellInfo, type SpellInfo } from "../data.ts";
import { casterState } from "../state.ts";
import { addPct, auraEffectsOf } from "../mods.ts";
import { castTriggered, maxManaOf } from "../cast.ts";
import { ownerAttacked } from "../../petAI.ts";
import { calcValue, damageTaken } from "../damage.ts";
import { isImmuneToSpell } from "../immunity.ts";
import { rollChance } from "../rolls.ts";
import { unitRng } from "../../rng.ts";
import { isMoving } from "../reach.ts";
import { getAttackTime } from "../swing.ts";
import { maxTicks, recalculateEffect, refreshDuration } from "../auras.ts";
import { castDelayedWithPeriodicAmount } from "./delayedPeriodic.ts";
import { inCombatAt } from "../runes.ts";

const f = Math.fround;

/** SPELL_HUNTER_ASPECT_OF_THE_VIPER_ENERGIZE, SPELL_HUNTER_GLYPH_OF_ASPECT_OF_THE_VIPER, SPELL_HUNTER_VIPER_ATTACK_SPEED (HUN enum l.44–65). */
const VIPER_ENERGIZE = 34075, GLYPH_OF_ASPECT_OF_THE_VIPER = 56851, VIPER_ATTACK_SPEED = 60144;

/**
 * T7 4P's parts of spell_hun_ascpect_of_the_viper (HUN l.429–443): with SPELL_HUNTER_VIPER_ATTACK_SPEED 60144 held, applying Viper casts
 * Vicious Viper 61609 and removing it takes 61609 away. Not in the premade: an error where 60144 is held.
 */
function checkViperT7(holder: Unit): void {
  if (holds(holder, VIPER_ATTACK_SPEED)) throw new Error(`${holder.name}: the T7 4P bonus of Aspect of the Viper (60144 → 61609, HUN l.429–443) is not built`);
}

// 34074 Aspect of the Viper (spell_hun_ascpect_of_the_viper, HUN l.388–447; the effect 2 DUMMY is SIC l.1338–1343's correction):
// - CheckProc (l.404–411): not from Volley's damage (the event's spell with family flags [0] 0x2000 whose effect 0 is SCHOOL_DAMAGE);
// - HandleProc of effect 2 (DUMMY), PreventDefaultAction (l.413–424): mana = CalculatePct(max mana, GetAttackTime(RANGED_ATTACK) / 1000.0f),
//   i.e. uint32(max mana × pct / 100) in floats, the attack time without haste (Unit.h l.923–927: swing.ts getAttackTime); + AddPct of the
//   Glyph of the Aspect of the Viper 56851's effect 0 where held; the holder casts 34075 at itself, triggered, with that base point;
// - AfterEffectApply and AfterEffectRemove of effect 0 (l.426–443): the T7 4P parts (checkViperT7).
auraScripts["spell_hun_ascpect_of_the_viper"] = {
  checkProc: (c) => {
    const s = c.ev.spell;
    return !(s && (s.familyFlags[0] & 0x2000) && s.effects.find((e) => e.i === 0)?.effect === EFFECT.SCHOOL_DAMAGE);
  },
  effectProc: {
    2: (c) => {
      const maxMana = c.holder.maxPower ?? 0;
      let mana = Math.trunc(f(f(maxMana * f(getAttackTime(c.holder, 2) / 1000)) / 100));
      const glyph = auraEffectsOf(c.holder).find((e) => e.spell === GLYPH_OF_ASPECT_OF_THE_VIPER && e.i === 0);
      if (glyph) mana = addPct(mana, glyph.amount, true);
      castTriggered(c.world, c.holder, c.holder, VIPER_ENERGIZE, c.ev.at, { amounts: { 0: mana }, triggeredBy: c.spell });
      return "prevent";
    },
  },
  afterApply: { 0: (_world, holder) => checkViperT7(holder) },
  afterRemove: { 0: (_world, holder) => checkViperT7(holder) },
  casts: SCRIPT_CASTS.spell_hun_ascpect_of_the_viper,
};

/** SPELL_HUNTER_READINESS, SPELL_HUNTER_BESTIAL_WRATH, SPELL_HUNTER_CHIMERA_SHOT_SCORPID, SPELL_DRAENEI_GIFT_OF_THE_NAARU (HUN enum l.46–66). */
const READINESS = 23989, BESTIAL_WRATH = 19574, CHIMERA_SHOT_SCORPID = 53359, GIFT_OF_THE_NAARU = 59543;
const FAMILY_HUNTER = 9;
/**
 * 23989 Readiness (HUN l.668–719; S8a1 Task 11): OnEffectHitTarget on effect 0, SPELL_EFFECT_DUMMY. Load: a player caster (l.674–677).
 * RemoveSpellCooldown(53359) first; then, over the caster's cooldowns, each hunter-family spell other than Readiness, Bestial Wrath and
 * the Gift of the Naaru: its own cooldown when RecoveryTime > 0, its category's when CategoryRecoveryTime > 0 (Player::RemoveCategoryCooldown
 * P l.3713–3719: every spell of the category). The runner keeps one cooldown per spell (CasterState.cooldowns, its recovery or category
 * recovery): a category's removal ends the entries of its spells there.
 */
spellScripts["spell_hun_readiness"] = {
  casts: [],
  effectHitTarget: {
    0: (_world, caster) => {
      if (caster.kind !== "player") throw new Error(`Readiness by ${caster.name}: its script loads for a player only (HUN l.674–677)`);
      const state = casterState(caster);
      if (!state) throw new Error(`Readiness by ${caster.name}: not a runner caster`);
      delete state.cooldowns[CHIMERA_SHOT_SCORPID];
      const castOf = (id: number) => {
        const cast = recordOf(id)?.cast;
        if (!cast) throw new Error(`Readiness: spell ${id} holds a cooldown but has no exported cast fields (tools/character-data.ts)`);
        return cast;
      };
      const spells: number[] = [], categories = new Set<number>();
      for (const key of Object.keys(state.cooldowns)) {
        const id = Number(key);
        if (recordOf(id)?.family !== FAMILY_HUNTER || id === READINESS || id === BESTIAL_WRATH || id === GIFT_OF_THE_NAARU) continue;
        const cast = castOf(id);
        if (cast.recovery > 0) spells.push(id);
        // RemoveCategoryCooldown(0) removes nothing: sSpellsByCategoryStore holds only spells with a Category (DBCStores.cpp l.436–438,
        // P l.3713–3719). Chimera Shot 53209 (category 0, CategoryRecoveryTime 6000) inserts 0; taken as a category, it ended every
        // category-0 cooldown, Readiness's own too (13 Dec 2026, the bot hunter's Readiness every 16 s).
        if (cast.categoryRecovery > 0 && cast.category !== 0) categories.add(cast.category);
      }
      for (const id of spells) delete state.cooldowns[id];
      for (const key of Object.keys(state.cooldowns)) if (categories.has(castOf(Number(key)).category)) delete state.cooldowns[Number(key)];
    },
  },
};

/** SPELL_HUNTER_GLYPH_OF_MEND_PET_HAPPINESS (HUN enum l.76). */
const GLYPH_OF_MEND_PET_HAPPINESS = 57894;
/**
 * 57870 Glyph of Mend Pet (spell_hun_glyph_of_mend_pet, HUN l.1475–1499; S8a2 Task 16, built with Mend Pet 17 Dec 2026) on its DUMMY effect 0:
 * OnEffectProc PreventDefaultAction (l.1484), then the action target casts 57894 at itself, triggered, with the glyph's holder as original
 * caster (l.1486–1493). Its spell_proc row meets PROC_FLAG_DONE_PERIODIC of Mend Pet's family mask (0x800000), a heal tick. 57894 is an
 * ENERGIZE_PCT of POWER_HAPPINESS (cast.ts energizeHappinessPct: the always happy wolf gains nothing).
 */
auraScripts["spell_hun_glyph_of_mend_pet"] = {
  casts: SCRIPT_CASTS.spell_hun_glyph_of_mend_pet,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const target = c.ev.target;
      if (target) castTriggered(c.world, target, target, GLYPH_OF_MEND_PET_HAPPINESS, c.ev.at, { triggeredBy: c.spell, originalCaster: c.holder.id });
      return "prevent";
    },
  },
};

/**
 * Mend Pet 48990 (spell_hun_check_pet_los, HUN l.92–121; 17 Dec 2026): CheckCast refuses without a guardian pet (or a charm: none here),
 * SPELL_FAILED_NO_PET; a dead pet with SPELL_CUSTOM_ERROR_PET_IS_DEAD 63 (SharedDefines.h l.1194), which the client words by GlobalStrings'
 * SPELL_FAILED_CUSTOM_ERROR_63 [I: the key after the client's naming of its custom errors, not traced in Wow.exe]; its line of sight is the
 * flat model's (always in sight).
 */
spellScripts["spell_hun_check_pet_los"] = {
  casts: SCRIPT_CASTS.spell_hun_check_pet_los,
  checkCast: (world, caster) => {
    const pet = caster.pet !== undefined ? world.units[caster.pet] : undefined;
    if (!pet) return { refusal: "target", result: "SPELL_FAILED_NO_PET" };
    if (!pet.alive) return { refusal: "target", result: "SPELL_FAILED_CUSTOM_ERROR_63" };
    return null;
  },
};

/** SPELL_HUNTER_PIERCING_SHOTS (HUN enum): the bleed. */
const PIERCING_SHOTS_BLEED = 63468;
/**
 * -53234 Piercing Shots (HUN l.1621–1661; S8a1 Task 12) on its PROC_TRIGGER_SPELL effect 0. CheckProc (l.1630–1633): an action target.
 * HandleProc (l.1635–1652): PreventDefaultAction; no damage info or no damage → nothing; bp = CalculatePct(int32(damage), the effect's
 * amount) / 63468's GetMaxTicks (int32); the target's CastDelayedSpellWithPeriodicAmount(actor, 63468, PERIODIC_DAMAGE, bp) (U l.15935–15960,
 * scripts/delayedPeriodic.ts, as Ignite), without extra trigger flags.
 */
auraScripts["spell_hun_piercing_shots"] = {
  casts: SCRIPT_CASTS.spell_hun_piercing_shots,
  checkProc: (c) => c.ev.target !== null,
  effectProc: {
    0: (c) => {
      if (!c.ev.damage) return "prevent";
      const ticks = maxTicks(spellInfo(PIERCING_SHOTS_BLEED));
      if (ticks <= 0) throw new Error("Piercing Shots: 63468 has no ticks (HUN l.1647 ASSERT)");
      const bp = Math.trunc(pctOf(c.ev.damage, c.amount(0)) / ticks);
      castDelayedWithPeriodicAmount(c.world, c.ev.target!, c.ev.actor, PIERCING_SHOTS_BLEED, bp, c.ev.at);
      return "prevent";
    },
  },
};

/** SPELL_HUNTER_CHIMERA_SHOT_SERPENT (HUN enum). */
const CHIMERA_SHOT_SERPENT = 53353;
/** The first of the target's auras from the caster that is a sting (family flags [1] 0x80 or [0] 0xC000), in AuraApplicationMap order. */
function chimeraSting(target: Unit, caster: Unit): Aura | undefined {
  // AuraApplicationMap is a flat_multimap by spell id (Unit.h l.679): the runner's auras sorted by spell, stably.
  return [...target.auras].filter((a) => a.source === caster.id && a.since !== undefined).sort((a, b) => a.spell - b.spell).find((a) => {
    const r = recordOf(a.spell);
    return !!r && ((r.familyFlags[1]! & 0x80) !== 0 || (r.familyFlags[0]! & 0xC000) !== 0);
  });
}
/**
 * Serpent Sting's part of Chimera Shot (HUN l.477–486): basePoint = effect 0's GetAmount (the tick after the done bonus, CalculateAmount
 * SAE l.553–565: Periodic.amount); ApplyPct(basePoint, total ticks × 40) (CalculatePct in float, int32); SpellDamageBonusTaken(DOT) of the
 * sting on the target (damage.ts damageTaken).
 */
export function chimeraSerpentBase(caster: Unit, target: Unit, sting: Aura): number {
  const p = [sting.periodic, ...(sting.periodicAlso ?? [])].find((x) => x?.effect === 0);
  if (!p || !p.total) throw new Error(`Chimera Shot: Serpent Sting ${sting.spell} on ${target.name} has no ticking effect 0`);
  return damageTaken(caster, target, spellInfo(sting.spell), pctOf(p.amount, p.total * 40), "dot");
}
/**
 * Viper Sting's part of Chimera Shot (HUN l.488–499; S8a2 Task 15): one tick's amount int32(CalculatePct(the target's GetMaxPower(POWER_MANA),
 * effect 0's GetAmount)), at most GetAmount × the caster's GetMaxPower(POWER_MANA) / 50 (integer arithmetic), then ApplyPct(it, total ticks ×
 * 60) (GetTotalTicks: the timer's total). The maxima: cast.ts maxManaOf (a module creature's exported mana).
 */
export function chimeraViperBase(world: World, caster: Unit, target: Unit, sting: Aura): number {
  const p = [sting.periodic, ...(sting.periodicAlso ?? [])].find((x) => x?.effect === 0);
  if (!p || !p.total) throw new Error(`Chimera Shot: Viper Sting ${sting.spell} on ${target.name} has no ticking effect 0`);
  let bp = pctOf(maxManaOf(world, target), p.amount);
  const casterBp = Math.trunc((p.amount * maxManaOf(world, caster)) / 50);
  if (bp > casterBp) bp = casterBp;
  return pctOf(bp, p.total * 60);
}
/** SPELL_HUNTER_CHIMERA_SHOT_VIPER (HUN enum). */
const CHIMERA_SHOT_VIPER = 53358;
/** Chimera Shot - Scorpid's cooldown, AddSpellCooldown(53359, 0, 60000) (HUN l.509). */
const CHIMERA_SCORPID_COOLDOWN = 60_000;
/**
 * 53209 Chimera Shot (HUN l.449–531; S8a1 Task 14, its Viper and Scorpid parts S8a2 Task 15): OnEffectHitTarget on effect 0,
 * SPELL_EFFECT_SCRIPT_EFFECT. The first sting from the caster on the target (chimeraSting), by its family flags:
 * - Serpent Sting ([0] 0x4000): 53353 with chimeraSerpentBase (l.477–486);
 * - Viper Sting ([1] 0x80): 53358 with chimeraViperBase (l.488–499), its ENERGIZE at the caster (TARGET_UNIT_CASTER);
 * - Scorpid Sting ([0] 0x8000, l.501–512): a player caster with 53359 on cooldown (HasSpellCooldown: the runner's cooldowns) breaks the loop:
 *   nothing refreshed, nothing cast; else its 60 s cooldown (AddSpellCooldown) and 53359 with base point 0 (the disarm; immune trained bosses
 *   take nothing, a landing one is auras.ts's error [Q 8]).
 * Then the sting's RefreshDuration and its effect 0's ChangeAmount(CalculateAmount(caster)) (l.519–520; auras.ts recalculateEffect), then
 * CastCustomSpell(target, spellId, bp, triggered) (l.525–526). No sting: nothing.
 */
spellScripts["spell_hun_chimera_shot"] = {
  casts: SCRIPT_CASTS.spell_hun_chimera_shot,
  effectHitTarget: {
    0: (world, caster, target, _spell, _value, at) => {
      const sting = chimeraSting(target, caster);
      if (!sting) return;
      const flags = recordOf(sting.spell)!.familyFlags;
      let spellId: number, bp = 0;
      if (flags[0]! & 0x4000) { spellId = CHIMERA_SHOT_SERPENT; bp = chimeraSerpentBase(caster, target, sting); }
      else if (flags[1]! & 0x80) { spellId = CHIMERA_SHOT_VIPER; bp = chimeraViperBase(world, caster, target, sting); }
      else if (flags[0]! & 0x8000) {
        if (caster.kind === "player") {
          const state = casterState(caster);
          if (!state) throw new Error(`Chimera Shot by ${caster.name}: not a runner caster`);
          if ((state.cooldowns[CHIMERA_SHOT_SCORPID] ?? 0) > at) return;
          state.cooldowns[CHIMERA_SHOT_SCORPID] = at + CHIMERA_SCORPID_COOLDOWN;
        }
        spellId = CHIMERA_SHOT_SCORPID;
      } else throw new Error(`Chimera Shot on ${target.name}'s sting ${sting.spell}: none of the three family flags (HUN l.474–515)`);
      refreshDuration(world, target, sting, at);
      recalculateEffect(world, target, sting, 0, at);
      castTriggered(world, caster, target, spellId, at, { amounts: { 0: bp } });
    },
  },
};

/**
 * spell_hun_volley_trigger (HUN l.1165–1212; Volley's tick 58433, S8a2 Task 13): its OnObjectAreaTargetSelect of effect 0 keeps the list and
 * takes its first unit (l.1169–1177); AfterCast sends each living creature the hunter controls at it (PetAI::OwnerAttacked, l.1179–1202).
 * Nothing without a target or for a caster that is not a player.
 */
spellScripts["spell_hun_volley_trigger"] = {
  casts: SCRIPT_CASTS.spell_hun_volley_trigger,
  afterCast: (world, caster, _spell, targets, at) => {
    const first = targets[0];
    if (!first || caster.kind !== "player") return;
    // Each living unit of m_Controlled (petAI.ts ownerAttacked walks pet.ts controlledOf: his pet and guardians).
    ownerAttacked(world, caster, first, at);
  },
};

/**
 * 781 Disengage, spell_hun_disengage (HUN l.983–1000; S8a2 Task 14): CheckCast refuses a player out of combat with
 * SPELL_FAILED_CANT_DO_THAT_RIGHT_NOW. "In combat" is the fight's (runes.ts inCombatAt: the engine keeps one fight, an open point).
 */
spellScripts["spell_hun_disengage"] = {
  casts: SCRIPT_CASTS.spell_hun_disengage,
  checkCast: (world, caster) => (caster.kind === "player" && !inCombatAt(world, world.time) ? { refusal: "aura", result: "SPELL_FAILED_CANT_DO_THAT_RIGHT_NOW" } : null),
};

// ---- The Survival Hunter (17 Dec 2026, specs.ts SPECS["hunter:hunter:survival"]: mod-playerbots' "surv pve" premade) ----

/**
 * -53301 Explosive Shot, spell_hun_explosive_shot (HUN l.1502–1520): its only hook, AfterCast, takes the ammunition of a player caster
 * without Lock and Load's 56453 (Spell::TakeAmmo). A premade's ammunition is never consumed (Gear.ts AMMO [Fable, 6 Dec 2026, S8 Q14]), so
 * the script registers no hook here (a missile's AfterCast is not built in the runner, and this one would change nothing). The shot's
 * damage is its PERIODIC_DUMMY's tick (cast.ts tick: HandlePeriodicDummyAuraTick SAE l.5979–5986, 53352).
 */
spellScripts["spell_hun_explosive_shot"] = { casts: SCRIPT_CASTS.spell_hun_explosive_shot };

/** SPELL_LOCK_AND_LOAD_TRIGGER, SPELL_LOCK_AND_LOAD_MARKER, SPELL_FROST_TRAP_SLOW (HUN enum l.68–70). */
const LOCK_AND_LOAD_TRIGGER = 56453, LOCK_AND_LOAD_MARKER = 67544, FROST_TRAP_SLOW = 67035;
/** PROC_FLAG_DONE_TRAP_ACTIVATION 0x200000, PROC_FLAG_DONE_PERIODIC 0x40000 (SpellMgr.h); SPELL_SCHOOL_MASK_FROST 0x10. */
const DONE_TRAP_ACTIVATION = 0x200000, DONE_PERIODIC = 0x40000, SCHOOL_MASK_FROST = 0x10;
/**
 * -56342 Lock and Load (spell_hun_lock_and_load, HUN l.1215–1282):
 * - DoCheckProc (l.1228–1233): not while the actor holds the marker 67544;
 * - DoCheckEffectProc of effect 0 (PROC_TRIGGER_SPELL, l.1235–1254): a trap activation (PROC_FLAG_DONE_TRAP_ACTIVATION) of a spell with the
 *   frost school (since 3.3.3 not Explosive Trap's) whose original target is not immune to the Frost Trap slow 67035, then roll_chance_i of
 *   the effect's amount;
 * - DoCheckEffectProc of effect 1 (DUMMY, l.1256–1262): a periodic tick (PROC_FLAG_DONE_PERIODIC), then roll_chance_i of its amount; the
 *   spell_proc row's family masks hold Black Arrow and the Explosive and Immolation Traps' periodic parts (-56342: 24 / 0x8000000 / 0x24000);
 * - OnProc (l.1264–1271): PreventDefaultAction; the actor casts 56453 (the two free shots) and the marker 67544 at itself, triggered.
 * The trap effect's immunity test reads the trap spell's original target (Spell::GetOriginalTarget): a frost trap's own target here, the
 * unit the event names.
 */
auraScripts["spell_hun_lock_and_load"] = {
  casts: SCRIPT_CASTS.spell_hun_lock_and_load,
  prevents: [0, 1],
  checkProc: (c) => !holds(c.ev.actor, LOCK_AND_LOAD_MARKER),
  checkEffectProc: {
    0: (c) => {
      if (!(c.ev.typeMask & DONE_TRAP_ACTIVATION)) return false;
      if (!c.ev.spell || !(c.ev.spell.school & SCHOOL_MASK_FROST)) return false;
      const target = c.ev.target;
      if (target && isImmuneToSpell(c.world, target, spellInfo(FROST_TRAP_SLOW))) return false;
      return rollChance(unitRng(c.world, c.holder), c.amount(0));
    },
    1: (c) => (c.ev.typeMask & DONE_PERIODIC) !== 0 && rollChance(unitRng(c.world, c.holder), c.amount(1)),
  },
  proc: (c) => {
    castTriggered(c.world, c.ev.actor, c.ev.actor, LOCK_AND_LOAD_TRIGGER, c.ev.at);
    castTriggered(c.world, c.ev.actor, c.ev.actor, LOCK_AND_LOAD_MARKER, c.ev.at);
    return "prevent";
  },
};

/** SPELL_HUNTER_THRILL_OF_THE_HUNT_MANA (HUN enum l.75). */
const THRILL_OF_THE_HUNT_MANA = 34720;
/** SPELL_AURA_PERIODIC_DUMMY (SpellAuraDefines.h). */
const AURA_PERIODIC_DUMMY = 226;
/** A spell's mana cost before mods: ManaCost + CalculatePct(GetCreateMana(), ManaCostPercentage) (uint32 of the float, as CalculatePct's T). */
function baseManaCost(caster: Unit, spell: SpellInfo): number {
  return spell.cast.manaCost + Math.trunc(f(f((caster.sheet?.baseMana ?? 0) * spell.cast.manaCostPct) / 100));
}
/**
 * -34497 Thrill of the Hunt (spell_hun_thrill_of_the_hunt, HUN l.1365–1425) on its DUMMY effect 0, PreventDefaultAction; nothing without
 * the event's spell or for a holder that is not a player (l.1376–1384):
 * - Explosive Shot's damage (the event spell's family flags [2] 0x200, 53352): from the action target's first PERIODIC_DUMMY of the hunter's
 *   family with [1] 0x80000000 from the holder (Unit::GetAuraEffect, the Explosive Shot aura): (its ManaCost + CalculatePct(GetCreateMana,
 *   ManaCostPercentage)) × 4 / 10 / 3 (l.1393–1405);
 * - any other spell: (ManaCost + the percent) × 4 / 10 (l.1406–1407);
 * then, above 0, 34720 at the holder with base point 0 that mana, triggered (l.1412–1415). The spell-mod-taking-spell switch around it
 * (l.1388–1390, 1410) only keeps Lock and Load's charge from dropping in the middle; the engine drops spell-mod charges after the cast.
 */
auraScripts["spell_hun_thrill_of_the_hunt"] = {
  casts: SCRIPT_CASTS.spell_hun_thrill_of_the_hunt,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const procSpell = c.ev.spell;
      if (!procSpell || c.holder.kind !== "player") return "prevent";
      let mana = 0;
      if (procSpell.familyFlags[2]! & 0x200) {
        const victim = c.ev.target;
        if (!victim) return "prevent";
        const shot = auraEffectsOf(victim).find((e) => e.aura === AURA_PERIODIC_DUMMY && e.family === FAMILY_HUNTER && (recordOf(e.spell)!.familyFlags[1]! & 0x80000000) !== 0 && e.source === c.holder.id);
        if (shot) mana = Math.trunc(Math.trunc((baseManaCost(c.holder, spellInfo(shot.spell)) * 4) / 10) / 3);
      } else mana = Math.trunc((baseManaCost(c.holder, procSpell) * 4) / 10);
      if (mana <= 0) return "prevent";
      castTriggered(c.world, c.holder, c.holder, THRILL_OF_THE_HUNT_MANA, c.ev.at, { amounts: { 0: mana }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

/** SPELL_HUNTER_REPLENISHMENT (HUN enum l.76). */
const REPLENISHMENT = 57669;
/**
 * -53290 Hunting Party (spell_hun_hunting_party, HUN l.1428–1447) on its DUMMY effect 0: PreventDefaultAction, then the actor casts
 * Replenishment 57669, triggered by the aura (CastSpell(nullptr, …): its targets are its own area, scripts/generic.ts spell_gen_replenishment).
 */
auraScripts["spell_hun_hunting_party"] = {
  casts: SCRIPT_CASTS.spell_hun_hunting_party,
  prevents: [0],
  effectProc: {
    0: (c) => {
      castTriggered(c.world, c.ev.actor, c.ev.actor, REPLENISHMENT, c.ev.at, { triggeredBy: c.spell });
      return "prevent";
    },
  },
};

/** SPELL_HUNTER_SNIPER_TRAINING_R1, SPELL_HUNTER_SNIPER_TRAINING_BUFF_R1 (HUN enum l.62–63). */
const SNIPER_TRAINING_R1 = 53302, SNIPER_TRAINING_BUFF_R1 = 64418;
/**
 * -53302 Sniper Training (spell_hun_sniper_training, HUN l.747–791), a talent's passive PERIODIC_TRIGGER_SPELL of 1 s on effect 0 whose
 * amount counts the still seconds:
 * - OnEffectUpdatePeriodic (l.773–782), each tick before the tick itself (AuraEffect::Update SAE l.937–943): a moving player
 *   (Player::isMoving: reach.ts isMoving) sets the amount back to CalculateSpellDamage (the effect's value), a still one takes 1 off it;
 * - OnEffectPeriodic (l.756–771), PreventDefaultAction: at 0 or below, the holder casts the buff of its rank (64418 + id − 53302) at
 *   itself, triggered, and the amount goes back to the effect's value.
 * The passive's amount lives in the holder's ai (`sniperTraining`), from the effect's value at the first tick (the aura's apply amount).
 * Ours [I]: the passive's ticks start at enable (runner.ts passiveTimers), as the talent's aura from login does.
 */
auraScripts["spell_hun_sniper_training"] = {
  casts: SCRIPT_CASTS.spell_hun_sniper_training,
  effectPeriodic: {
    0: (c) => {
      const record = { ...recordOf(c.spell)!, id: c.spell };
      const value = (): number => calcValue(c.holder, record, 0, unitRng(c.world, c.holder));
      const state = c.holder.ai as { sniperTraining?: number };
      let amount = state.sniperTraining ?? value();
      amount = c.holder.kind === "player" && isMoving(c.holder) ? value() : amount - 1;
      if (amount <= 0) {
        castTriggered(c.world, c.holder, c.holder, SNIPER_TRAINING_BUFF_R1 + c.spell - SNIPER_TRAINING_R1, c.at, { triggeredBy: c.spell });
        if (c.holder.kind === "player") amount = value();
      }
      state.sniperTraining = amount;
      return "prevent";
    },
  },
};

/** SPELL_HUNTER_WYVERN_STING_DOT 24131 (HUN enum l.41) at rank 6: GetSpellWithRank(24131, 6) (spell_ranks: 24131, 24134, 24135, 27069, 49009, 49010). */
const WYVERN_STING_DOT_R6 = 49010;
/**
 * -19386 Wyvern Sting (spell_hun_wyvern_sting, HUN l.139–153): AfterEffectRemove of effect 0 (MOD_STUN) casts the DoT of the sting's rank
 * (GetSpellWithRank(24131, rank): spell_ranks 24131 → 49010 at rank 6) at the holder, by the sting's caster, triggered. Rank 6 49012 only
 * (the premade's): another rank is an error.
 */
auraScripts["spell_hun_wyvern_sting"] = {
  casts: SCRIPT_CASTS.spell_hun_wyvern_sting,
  afterRemove: {
    0: (world, holder, aura, _mode, at) => {
      const caster = aura.source !== undefined ? world.units[aura.source] : undefined;
      if (!caster) return;
      if (aura.spell !== 49012) throw new Error(`Wyvern Sting ${aura.spell}: only rank 6 49012's DoT (49010) is built`);
      castTriggered(world, caster, holder, WYVERN_STING_DOT_R6, at);
    },
  },
};
