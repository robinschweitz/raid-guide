// The hunter's AzerothCore scripts, from .pb-build/src/server/scripts/Spells/spell_hunter.cpp (HUN), registered by their spell_script_names
// names into hooks.ts: the Marksmanship Hunter's on the runner (stage S8a1, docs/superpowers/plans/2026-12-07-hunter-s8a1.md; spec
// docs/superpowers/specs/2026-12-07-hunter-s8-design.md "The kit").

import type { Aura, Unit } from "../../types.ts";
import { auraScripts, spellScripts } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { holds, pctOf } from "./common.ts";
import { EFFECT, recordOf, spellInfo } from "../data.ts";
import { casterState } from "../state.ts";
import { addPct, auraEffectsOf } from "../mods.ts";
import { castTriggered } from "../cast.ts";
import { ownerAttacked } from "../../petAI.ts";
import { damageTaken } from "../damage.ts";
import { getAttackTime } from "../swing.ts";
import { maxTicks, recalculateEffect, refreshDuration } from "../auras.ts";
import { castDelayedWithPeriodicAmount } from "./delayedPeriodic.ts";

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
        if (cast.categoryRecovery > 0) categories.add(cast.category);
      }
      for (const id of spells) delete state.cooldowns[id];
      for (const key of Object.keys(state.cooldowns)) if (categories.has(castOf(Number(key)).category)) delete state.cooldowns[Number(key)];
    },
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
 * 53209 Chimera Shot (HUN l.449–531; S8a1 Task 14): OnEffectHitTarget on effect 0, SPELL_EFFECT_SCRIPT_EFFECT. The first sting from the
 * caster on the target (chimeraSting): Serpent Sting ([0] 0x4000) gives 53353's base point (chimeraSerpentBase); then the sting's
 * RefreshDuration and its effect 0's ChangeAmount(CalculateAmount(caster)) (l.519–520); then CastCustomSpell(target, 53353, bp, triggered)
 * (l.525–526). Viper Sting ([1] 0x80, 53358) and Scorpid Sting ([0] 0x8000, 53359 with its 60 s cooldown) are not built (S8a2) [Q 6]:
 * an error. No sting: nothing.
 */
spellScripts["spell_hun_chimera_shot"] = {
  casts: SCRIPT_CASTS.spell_hun_chimera_shot,
  effectHitTarget: {
    0: (world, caster, target, _spell, _value, at) => {
      const sting = chimeraSting(target, caster);
      if (!sting) return;
      const flags = recordOf(sting.spell)!.familyFlags;
      if (!(flags[0]! & 0x4000)) throw new Error(`Chimera Shot on ${target.name}'s sting ${sting.spell}: the Viper and Scorpid Sting parts (HUN l.488–515) are not built (S8a2) [Q 6]`);
      const bp = chimeraSerpentBase(caster, target, sting);
      refreshDuration(world, target, sting, at);
      recalculateEffect(world, target, sting, 0, at);
      castTriggered(world, caster, target, CHIMERA_SHOT_SERPENT, at, { amounts: { 0: bp } });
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
    const pet = caster.pet !== undefined ? world.units[caster.pet] : undefined;
    if (pet?.alive) ownerAttacked(world, caster, first, at);
  },
};
