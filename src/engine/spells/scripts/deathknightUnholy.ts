// The Unholy Death Knight's talent scripts (18 Dec 2026): Unholy Blight and Wandering Plague, from
// .pb-build/src/server/scripts/Spells/spell_dk.cpp (DK), registered by their spell_script_names names into hooks.ts. Each cites its lines.

import type { Unit, World } from "../../types.ts";
import { unitRng } from "../../rng.ts";
import { castTriggered } from "../cast.ts";
import { spellInfo } from "../data.ts";
import { addPct, AURA, auraEffectsOf, auraEffectsOfType } from "../mods.ts";
import { auraScripts, spellScripts } from "../hooks.ts";
import { meleeCritChance } from "../melee.ts";
import { rollChance } from "../rolls.ts";
import { casterState } from "../state.ts";
import { POSITIVITY_CHECKED } from "../procs.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { pctOf } from "./common.ts";
import { castDelayedWithPeriodicAmount } from "./delayedPeriodic.ts";
import { diseasesByCaster } from "../damage.ts";
import { shadowmourneSoulFragment } from "./items.ts";

/** SPELL_DK_UNHOLY_BLIGHT_DOT, SPELL_DK_GLYPH_OF_UNHOLY_BLIGHT, SPELL_DK_WANDERING_PLAGUE_TRIGGER (DK enum l.94–95, l.38). */
const UNHOLY_BLIGHT_DOT = 50536, GLYPH_OF_UNHOLY_BLIGHT = 63332, WANDERING_PLAGUE_TRIGGER = 50526;
/** Wandering Plague's cooldown on its trigger, AddSpellCooldown(50526, 0, 1000) (DK l.556). */
const WANDERING_PLAGUE_COOLDOWN = 1000;
/** SPELL_AURA_TRANSFORM 56 (SpellAuraDefines.h); the other control auras are mods.ts AURA's. */
const AURA_TRANSFORM = 56;

/**
 * The new cast spells' positivity (SpellInfo::_IsPositiveEffect SI l.3057–3262), checked against Spell.dbc (tools/spell-dump.ts, read 18 Dec
 * 2026), added from here as gargoyle.ts does:
 * - Unholy Blight's DoT 50536 (negative): one APPLY_AURA PERIODIC_DAMAGE 3 at TARGET_UNIT_TARGET_ENEMY (a damaging aura, l.3163–3170; a
 *   non-positive target);
 * - Wandering Plague's damage 50526 (negative): one SCHOOL_DAMAGE 2 at TARGET_UNIT_DEST_AREA_ENEMY (l.3090–3096: a damage effect).
 */
for (const id of [UNHOLY_BLIGHT_DOT, WANDERING_PLAGUE_TRIGGER]) POSITIVITY_CHECKED.add(id);

/**
 * 49194 Unholy Blight (spell_dk_unholy_blight, DK l.2529–2572; spell_script_names 49194; spell_proc 49194: family 15, SpellFamilyMask2 1
 * (Death Coil's damage), SpellTypeMask DAMAGE, phase HIT, read 18 Dec 2026):
 * - CheckProc (l.2539–2543): a damage info with damage;
 * - OnEffectProc on effect 0 (DUMMY, l.2545–2566): PreventDefaultAction; with a caster (Aura::GetCaster: the talent's holder) and an action
 *   target: bp = CalculatePct(int32 damage, amount) (l.2556), the caster's Glyph of Unholy Blight 63332 effect 0 adds AddPct (l.2559–2561;
 *   not in the premade), then bp / (50536's GetMaxDuration / its effect 0's Amplitude) in int32 (l.2563: 10000 / 1000 = 10 ticks), and the
 *   target's CastDelayedSpellWithPeriodicAmount(caster, 50536, PERIODIC_DAMAGE, bp) (l.2564; scripts/delayedPeriodic.ts: the unticked rest
 *   of the caster's running 50536 is added, MunchingBlizzlike's 400 ms queue slot on another unit).
 */
auraScripts["spell_dk_unholy_blight"] = {
  casts: SCRIPT_CASTS.spell_dk_unholy_blight,
  prevents: [0],
  checkProc: (c) => c.ev.damage !== null && c.ev.damage > 0,
  effectProc: {
    0: (c) => {
      const caster = c.caster, target = c.ev.target;
      if (!target) return "prevent";
      const dot = spellInfo(UNHOLY_BLIGHT_DOT);
      let bp = pctOf(c.ev.damage!, c.amount(0));
      const glyph = auraEffectsOf(caster).find((e) => e.spell === GLYPH_OF_UNHOLY_BLIGHT && e.i === 0);
      if (glyph) bp = addPct(bp, glyph.amount, true);
      const amplitude = dot.effects.find((e) => e.i === 0)?.amplitude ?? 0;
      if (dot.cast.duration <= 0 || amplitude <= 0) throw new Error(`spell ${UNHOLY_BLIGHT_DOT}: Unholy Blight's DoT without a duration or amplitude (DK l.2563)`);
      bp = Math.trunc(bp / Math.trunc(dot.cast.duration / amplitude));
      castDelayedWithPeriodicAmount(c.world, target, caster, UNHOLY_BLIGHT_DOT, bp, c.ev.at);
      return "prevent";
    },
  },
};

/** The runner's cooldown of 50526 on the actor (Player::AddSpellCooldown / HasSpellCooldown: CasterState.cooldowns, as Chimera Shot's). */
function wanderingPlagueReady(actor: Unit, at: number): boolean {
  const state = casterState(actor);
  if (!state) throw new Error(`Wandering Plague by ${actor.name}: its spell cooldown needs a runner caster`);
  return (state.cooldowns[WANDERING_PLAGUE_TRIGGER] ?? 0) <= at;
}

/**
 * -49217 Wandering Plague (spell_dk_wandering_plague_aura, DK l.530–567; spell_script_names −49217; spell_proc −49217: family 15,
 * SpellFamilyMask2 2 (the diseases), phase HIT, Cooldown 500 ms, read 18 Dec 2026):
 * - CheckProc (l.534–545): a spell, an action target, a damage info and an actor; roll_chance_f(the actor's GetUnitCriticalChance(BASE_ATTACK,
 *   target)) (melee.ts meleeCritChance, the main hand; one draw from the actor's stream, after the first three tests); and no cooldown of
 *   50526 on the actor;
 * - OnProc (l.548–560): PreventDefaultAction; with effect 0, the actor's 1 s cooldown of 50526 and its CastCustomSpell 50526 at the action
 *   target, base point 0 = CalculatePct<int32, int32>(damage, amount), TRIGGERED_FULL_MASK | TRIGGERED_DONT_ENTER_COMBAT (the latter spares
 *   combat only, S l.2693, l.3042, which the runner does not model; Living Bomb's explosion is the same, scripts/mage.ts).
 * 50526 itself: SpellInfoCorrections l.813–818 give it SPELL_ATTR3_IGNORE_CASTER_MODIFIERS and SUPPRESS_TARGET_PROCS
 * (tools/character-data.ts CORRECTIONS), spell_custom_attr SPELL_ATTR0_CU_NO_POSITIVE_TAKEN_BONUS (damage.ts NO_POSITIVE_TAKEN_BONUS).
 */
auraScripts["spell_dk_wandering_plague_aura"] = {
  casts: SCRIPT_CASTS.spell_dk_wandering_plague_aura,
  checkProc: (c) => {
    const target = c.ev.target;
    if (!c.ev.spell || !target || c.ev.damage === null) return false;
    if (!rollChance(unitRng(c.world, c.ev.actor), meleeCritChance(c.world, c.ev.actor, target, 0))) return false;
    return wanderingPlagueReady(c.ev.actor, c.ev.at);
  },
  proc: (c) => {
    const actor = c.ev.actor, target = c.ev.target!;
    casterState(actor)!.cooldowns[WANDERING_PLAGUE_TRIGGER] = c.ev.at + WANDERING_PLAGUE_COOLDOWN;
    castTriggered(c.world, actor, target, WANDERING_PLAGUE_TRIGGER, c.ev.at, { amounts: { 0: pctOf(c.ev.damage!, c.amount(0)) } });
    return "prevent";
  },
};

/** Whether `unit` holds an effect of a crowd-control aura type with a nonzero amount (DK l.135–163's ccAuras). */
function controlled(unit: Unit): boolean {
  for (const aura of [AURA.MOD_CONFUSE, AURA.MOD_FEAR, AURA.MOD_STUN, AURA.MOD_ROOT, AURA_TRANSFORM])
    if (auraEffectsOfType(unit, aura).some((e) => e.amount !== 0)) return true;
  return false;
}

/**
 * 50526 Wandering Plague (spell_dk_wandering_plague, DK l.129–178): OnObjectAreaTargetSelect of effect 0 at TARGET_UNIT_DEST_AREA_ENEMY drops
 * every target holding a MOD_CONFUSE, MOD_FEAR, MOD_STUN, MOD_ROOT or TRANSFORM effect whose amount is not 0 (l.133–171).
 */
spellScripts["spell_dk_wandering_plague"] = {
  casts: SCRIPT_CASTS.spell_dk_wandering_plague,
  areaTargets: { 0: (_world: World, _caster: Unit, targets: Unit[]) => targets.filter((u) => !controlled(u)) },
};

/** SPELL_DK_SCOURGE_STRIKE_TRIGGERED, SPELL_DK_GLYPH_OF_SCOURGE_STRIKE, SPELL_DK_ITEM_T8_MELEE_4P_BONUS, SPELL_DK_BUTCHERY_RUNIC_POWER (DK enum l.72, l.37, l.66, l.92). */
const SCOURGE_STRIKE_TRIGGERED = 70890, GLYPH_OF_SCOURGE_STRIKE = 58642, T8_MELEE_4P = 64736, BUTCHERY_RUNIC_POWER = 50163;

/**
 * More positivity (SI l.3057–3262, Spell.dbc read 18 Dec 2026 with tools/spell-dump.ts; no spell_custom_attr row for any, none with
 * SPELL_ATTR0_AURA_IS_DEBUFF):
 * - Scourge Strike 55271 (negative): NORMALIZED_WEAPON_DMG 121, WEAPON_PERCENT_DAMAGE 31 and DUMMY at TARGET_UNIT_TARGET_ENEMY 6 (damage
 *   effects, l.3090–3096; a non-positive target); its shadow part 70890 (negative): SCHOOL_DAMAGE at 6;
 * - Bone Shield 49222 (positive): MOD_DAMAGE_PERCENT_TAKEN 87 −22 and MOD_DAMAGE_PERCENT_DONE 79 +2 (not below 0, l.3112–3120) at TARGET_UNIT_CASTER 1;
 * - Desolation's buff 66803 (positive): MOD_DAMAGE_PERCENT_DONE 79 +5 at 1;
 * - Dirge's 51206 and Butchery's 50163 (positive): ENERGIZE 30 of runic power at 1 (always positive, l.3080–3086);
 * - Blood-Caked Blade 49628 (rank 3, positive; read 22 Dec 2026): one APPLY_AURA of DUMMY 4 at TARGET_UNIT_CASTER 1 (no negative aura type,
 *   a positive target), Attributes 0x1D0 (no AURA_IS_DEBUFF). Asked when its proc's trigger 50463 is checked under a silence (cast.ts
 *   checkCast: a triggered cast is refused by a silence only if its triggering spell is positive), as in Lady Deathwhisper's 25-player waves.
 */
for (const id of [55271, SCOURGE_STRIKE_TRIGGERED, 49222, 66803, 51206, BUTCHERY_RUNIC_POWER, 49628]) POSITIVITY_CHECKED.add(id);

/** The multiplier HandleDummy saved for AfterHit, by caster and target (the SpellScript's members `multiplier` and `guid`, DK l.2243–2251). */
const scourgeMultiplier = new Map<string, number>();
/**
 * -55090 Scourge Strike (spell_dk_scourge_strike, DK l.2239–2306; spell_script_names −55090):
 * - OnEffectHitTarget of effect 2 (DUMMY, l.2258–2273): disease_amt = GetEffectValue() (rank 4: 12); the Glyph of Scourge Strike's mode 2
 *   (GetDiseasesByCaster with a refresh) is not in the premade: an error; the T8 melee 4P 64736's effect 0 AddPct (l.2266–2268); multiplier =
 *   disease_amt × GetDiseasesByCaster(caster, 0) / 100.0f, the target remembered (l.2270–2271).
 * - AfterHit (l.2275–2299): bp = int32(GetHitDamage() × multiplier); CastCustomSpell(target, 70890, bp, triggered) (l.2280–2281); then the
 *   Shadowmourne branch (l.2283–2297: items.ts shadowmourneSoulFragment).
 */
spellScripts["spell_dk_scourge_strike"] = {
  casts: SCRIPT_CASTS.spell_dk_scourge_strike,
  effectHitTarget: {
    2: (_world, caster: Unit, target: Unit, _spell, value) => {
      if (auraEffectsOf(caster).some((e) => e.spell === GLYPH_OF_SCOURGE_STRIKE)) throw new Error(`spell_dk_scourge_strike: the Glyph of Scourge Strike's disease refresh (GetDiseasesByCaster mode 2, DK l.2262) is not built`);
      let amount = Math.fround(value);
      const t8 = auraEffectsOf(caster).find((e) => e.spell === T8_MELEE_4P && e.i === 0);
      if (t8) amount = addPct(amount, t8.amount);
      scourgeMultiplier.set(`${caster.id}:${target.id}`, Math.fround(Math.fround(amount * diseasesByCaster(target, caster)) / 100));
    },
  },
  afterHit: (world, caster, target, _spell, _ctx, at, damage) => {
    const key = `${caster.id}:${target.id}`;
    const multiplier = scourgeMultiplier.get(key);
    if (multiplier === undefined) return;
    scourgeMultiplier.delete(key);
    castTriggered(world, caster, target, SCOURGE_STRIKE_TRIGGERED, at, { amounts: { 0: Math.trunc(Math.fround(damage * multiplier)) } });
    shadowmourneSoulFragment(world, caster, at);
  },
};

/**
 * -48979 Butchery (spell_dk_butchery, DK l.2484–2504; its proc the DBC's PROC_FLAG_KILL with spell_proc's PROC_ATTR_REQ_EXP_OR_HONOR):
 * OnEffectProc on effect 0 (DUMMY): PreventDefaultAction; the holder casts 50163 at itself, triggered, BASE_POINT0 = the effect's amount.
 */
auraScripts["spell_dk_butchery"] = {
  casts: SCRIPT_CASTS.spell_dk_butchery,
  prevents: [0],
  effectProc: {
    0: (c) => {
      castTriggered(c.world, c.holder, c.holder, BUTCHERY_RUNIC_POWER, c.ev.at, { amounts: { 0: c.amount(0) }, triggeredBy: c.spell, ...(c.held ? { byAura: { holder: c.holder, held: c.held, effect: 0 } } : {}) });
      return "prevent";
    },
  },
};
