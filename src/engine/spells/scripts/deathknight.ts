// The Death Knight's AzerothCore scripts (stage S2a2), from .pb-build/src/server/scripts/Spells/spell_dk.cpp (DK), registered
// by their spell_script_names names into hooks.ts. Each cites its class and lines.

import type { Aura, Unit, World } from "../../types.ts";
import { range, unitRng } from "../../rng.ts";
import { aoeDamageReduction, castTriggered, entryAreaUnitsOf } from "../cast.ts";
import { chainOf, rankOf, recordOf, spellInfo, type SpellInfo } from "../data.ts";
import { summonCreatureOf } from "../summonData.ts";
import { noReagentCast } from "../selfRes.ts";
import { itemCount } from "../items.ts";
import { calcValue, diseasesByCaster } from "../damage.ts";
import { pctOfMaxHealth } from "../heal.ts";
import { addPct, AURA, auraEffectsOf, isControlled, passiveKey } from "../mods.ts";
import { auraScripts, spellScripts } from "../hooks.ts";
import { creatureOf, isCasting, playerCritPercentage } from "../melee.ts";
import { avoidanceSheet } from "../avoidance.ts";
import { rollChance } from "../rolls.ts";
import { auraEffectAmountByIcon, holds, pctOf } from "./common.ts";
import { removeAuraEntry } from "../../combat.ts";
import { refreshDuration } from "../auras.ts";
import { convertRune, removeRunesByAura, RUNE, runeJustUsed } from "../runes.ts";
import { casterState } from "../state.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { shadowmourneSoulFragment } from "./items.ts";

/** SPELLFAMILY_DEATHKNIGHT; DK_ICON_ID_IMPROVED_DEATH_STRIKE (DK l.114); SPELL_DK_DEATH_STRIKE_HEAL (DK l.52). */
const FAMILY_DK = 15, ICON_IMPROVED_DEATH_STRIKE = 2751, DEATH_STRIKE_HEAL = 45470;

// -49998 Death Strike (DK l.1638–1665): OnEffectHitTarget on effect 2, SPELL_EFFECT_DUMMY (l.1663).
spellScripts["spell_dk_death_strike"] = {
  casts: SCRIPT_CASTS.spell_dk_death_strike,
  effectHitTarget: {
    2: (world, caster: Unit, target: Unit, spell, _value, at) => {
      // count × CountPctFromMaxHealth(int32(Effects[EFFECT_0].DamageMultiplier)), int32 (l.1652–1653).
      const count = diseasesByCaster(target, caster);
      let bp = Math.trunc(count * pctOfMaxHealth(caster, Math.trunc(spell.effects.find((e) => e.i === 0)!.damageMultiplier ?? 1)));
      // Improved Death Strike: GetAuraEffect(SPELL_AURA_ADD_PCT_MODIFIER, SPELLFAMILY_DEATHKNIGHT, 2751, 0), AddPct of
      // CalculateSpellDamage(caster, its spell, 2): its empty effect 2 with the caster (l.1654–1656).
      const ids = auraEffectAmountByIcon(caster, AURA.ADD_PCT_MODIFIER, FAMILY_DK, ICON_IMPROVED_DEATH_STRIKE, 0);
      if (ids) bp = addPct(bp, calcValue(caster, { ...recordOf(ids.spell)!, id: ids.spell }, 2, unitRng(world, caster)), true);
      // CastCustomSpell(caster, 45470, &bp, …, false): at itself, not triggered (l.1657).
      castTriggered(world, caster, caster, DEATH_STRIKE_HEAL, at, { amounts: { 0: bp }, notTriggered: true });
    },
  },
};

/** SPELL_DK_BLOOD_BOIL_TRIGGERED, SPELL_DK_DEATH_AND_DECAY_TRIGGER (DK enum l.34–110); the T10 tank 2P 70650; the Glyph of Death and Decay 58629. */
const BLOOD_BOIL_TRIGGERED = 65658, DEATH_AND_DECAY_TRIGGER = 52212, T10_TANK_2P = 70650, GLYPH_OF_DEATH_AND_DECAY = 58629;
// -48721 Blood Boil (DK l.1181–1211): Load (a player Death Knight, l.1192–1196); AfterHit once per cast, at the first unit it
// hit (l.1198–1205; AfterHit runs for hit targets only, inside DoAllEffectOnTarget's spellHitTarget block S l.3064–3088).
spellScripts["spell_dk_blood_boil"] = {
  casts: SCRIPT_CASTS.spell_dk_blood_boil,
  afterHit: (world, caster, _target, _spell, ctx, at) => {
    // SpellScript::_executed: one script object per cast (a Spell), its member a flag on the cast's context (mods.ts).
    if (caster.kind !== "player" || caster.cls !== "deathknight" || ctx.bloodBoilExecuted) return;
    ctx.bloodBoilExecuted = true;
    // CastSpell(caster, 65658, true): 10 runic power (ENERGIZE 100 of power 6).
    castTriggered(world, caster, caster, BLOOD_BOIL_TRIGGERED, at);
  },
};

// -43265 and 52212 Death and Decay (DK l.338–390): a SpellScript for 52212 (OnHit, l.363–367) and an AuraScript for the
// others (its periodic dummy, l.383–387), registered as a pair under one name (l.3011).
spellScripts["spell_dk_death_and_decay"] = {
  casts: SCRIPT_CASTS.spell_dk_death_and_decay,
  // RecalculateDamage (l.343–361): SetHitDamage after the AddPcts and the AoE reduction.
  onHit: (_world, caster, target, spell, damage) => {
    if (spell.id !== DEATH_AND_DECAY_TRIGGER) return damage;
    // GetAuraEffectDummy(70650) (l.349–350) reads DUMMY effects only, and SIC l.904–908 made 70650 an ADD_PCT_MODIFIER:
    // never found (part 1's header, point 7).
    if (auraEffectsOf(caster).some((e) => e.spell === T10_TANK_2P && e.aura === AURA.DUMMY)) throw new Error("70650 as a DUMMY: SIC l.904–908 no longer holds");
    // GetAuraEffect(58629, EFFECT_0) (l.352–353): the glyph is a sheet's passive aura; held in the fight it is not built.
    if (caster.auras.some((a) => a.spell === GLYPH_OF_DEATH_AND_DECAY)) throw new Error(`spell ${spell.id}: the Glyph of Death and Decay held as a fight aura is not built`);
    const glyph = caster.sheet?.auraEffects.find((e) => e.spell === GLYPH_OF_DEATH_AND_DECAY && e.i === 0);
    if (glyph) damage = addPct(damage, glyph.amount, true);
    // CalculateAOEDamageReduction(damage, school, false) (l.356–357): not an NPC's AoE.
    return aoeDamageReduction(target, damage, spell.school);
  },
};
auraScripts["spell_dk_death_and_decay"] = {
  casts: SCRIPT_CASTS.spell_dk_death_and_decay,
  effectPeriodic: {
    0: (c) => {
      // Registered for every spell of the name but 52212 (l.385).
      if (c.spell === DEATH_AND_DECAY_TRIGGER) return;
      // HandlePeriodic (l.374–381): PreventDefaultAction; CastCustomSpell(GetTarget(), 52212, &amount, …, true, 0, aurEff)
      // by the aura's caster, with the aura effect's amount as base point 0.
      if (!c.area) throw new Error(`aura ${c.spell}: Death and Decay's tick without its area (area.ts)`);
      castTriggered(c.world, c.caster, c.holder, DEATH_AND_DECAY_TRIGGER, c.at, { amounts: { 0: c.area.amount }, triggeredBy: c.spell, byAura: { holder: c.holder, held: null, effect: c.i, area: c.area } });
      return "prevent";
    },
  },
};

// -49145 Spell Deflection (DK l.2308–2344).
auraScripts["spell_dk_spell_deflection"] = {
  casts: SCRIPT_CASTS.spell_dk_spell_deflection,
  // CalculateAmount (l.2320–2324): unlimited.
  calcAmount: { 0: () => -1 },
  absorb: {
    0: (c, absorb) => {
      // Load (l.2314–2318): absorbPct = Effects[EFFECT_0].CalcValue(GetCaster()); the holder is its caster (a passive talent).
      const absorbPct = calcValue(c.holder, { ...recordOf(c.spell)!, id: c.spell }, 0, unitRng(c.world, c.holder));
      // GetUnitParryChance of a player (U l.3564–3579): GetRealParry with a usable main-hand or off-hand weapon, else 0; 0 while
      // casting (IsNonMeleeSpellCast(false, false, true)) or controlled (l.2328–2330).
      if (c.holder.kind !== "player") throw new Error(`aura ${c.spell}: GetUnitParryChance of a creature holder is not built here`);
      const sheet = c.holder.sheet ? avoidanceSheet(c.holder) : undefined; // with its held ratings (spells/avoidance.ts)
      let chance = sheet && (sheet.mainHand || sheet.offHand) ? sheet.realParry : 0;
      if (isCasting(c.holder) || isControlled(c.holder)) chance = 0;
      // roll_chance_f only for SPELL_DIRECT_DAMAGE (l.2332: the && is evaluated left to right; no roll otherwise).
      if (c.kind === "direct" && rollChance(unitRng(c.world, c.holder), chance)) return pctOf(c.damage, absorbPct);
      return absorb;
    },
  },
};

/** SPELL_DK_FROST_FEVER (DK enum l.34–110). */
const CHAINS_FROST_FEVER = 55095;
// 45524 Chains of Ice (DK l.418–463): AfterCast gives the target it hit Frost Fever; each second its effect 1 gives 10 % of the speed back
// (SIC l.786–790 takes its effect 2 away).
spellScripts["spell_dk_chains_of_ice"] = {
  casts: SCRIPT_CASTS.spell_dk_chains_of_ice,
  afterHit: (world, caster, target, _spell, _ctx, at) => castTriggered(world, caster, target, CHAINS_FROST_FEVER, at),
};
auraScripts["spell_dk_chains_of_ice"] = {
  casts: SCRIPT_CASTS.spell_dk_chains_of_ice,
  effectPeriodic: {
    1: (c) => {
      const held = c.held;
      if (!held) throw new Error(`aura ${c.spell}: Chains of Ice's tick without its aura`);
      const record = recordOf(c.spell)!, points = (i: number) => held.amounts?.[i] ?? record.effects.find((e) => e.i === i)!.points;
      held.amounts = { ...held.amounts, 0: Math.min(0, points(0) + points(1)) };
      return "prevent";
    },
  },
};

/** SPELL_DK_RUNIC_POWER_ENERGIZE (DK enum l.34–110). */
const RUNIC_POWER_ENERGIZE = 49088;

// 48707 Anti-Magic Shell (DK l.1075–1131). Its effect 1 refuses harmful auras of every magic school (MOD_IMMUNE_AURA_APPLY_SCHOOL 267,
// immunity.ts). Not built: its immunity to Cyclone 33786 (HandleEffectApply l.1110–1114).
auraScripts["spell_dk_anti_magic_shell_self"] = {
  casts: SCRIPT_CASTS.spell_dk_anti_magic_shell_self,
  // CalculateAmount (l.1092–1095): effect 1's points in percent of the caster's maximum health, in all.
  calcAmount: { 0: (c) => pctOfMaxHealth(c.caster, calcValue(c.caster, { ...recordOf(c.spell)!, id: c.spell }, 1, unitRng(c.world, c.caster))) },
  absorb: {
    // Absorb (l.1097–1100): effect 0's percent of the damage, at most that share of the holder's maximum health in one hit. absorbDamage
    // keeps it within the damage, and not within what the aura has left, as the core does (U l.2464).
    0: (c) => {
      const record = { ...recordOf(c.spell)!, id: c.spell }, rng = unitRng(c.world, c.holder);
      return Math.min(pctOf(c.damage, calcValue(c.holder, record, 0, rng)), pctOfMaxHealth(c.holder, calcValue(c.holder, record, 1, rng)));
    },
  },
  // Trigger (l.1102–1108): 20 % of the absorbed as runic power (in tenths).
  afterAbsorb: {
    0: (c, absorbed) => {
      castTriggered(c.world, c.holder, c.holder, RUNIC_POWER_ENERGIZE, c.at, { amounts: { 0: pctOf(absorbed, 20) }, triggeredBy: c.spell });
    },
  },
};

/** SPELL_DK_WILL_OF_THE_NECROPOLIS_TALENT_R1 (DK enum l.34–110). */
const WOTN_TALENT_R1 = 49189;

// -52284 Will of the Necropolis (DK l.2361–2416).
auraScripts["spell_dk_will_of_the_necropolis"] = {
  casts: SCRIPT_CASTS.spell_dk_will_of_the_necropolis,
  // CalculateAmount (l.2389–2393): unlimited.
  calcAmount: { 0: () => -1 },
  absorb: {
    0: (c, absorb) => {
      const rng = unitRng(c.world, c.holder);
      // Load (l.2383–2387): absorbPct = Effects[EFFECT_0].CalcValue(GetCaster()).
      const absorbPct = calcValue(c.holder, { ...recordOf(c.spell)!, id: c.spell }, 0, rng);
      // The talent of the same rank (GetSpellWithRank(49189, GetRank()), l.2398–2399) holds the threshold in its effect 0.
      const talent = chainOf(WOTN_TALENT_R1)[rankOf(c.spell) - 1];
      if (talent === undefined || !recordOf(talent)) throw new Error(`aura ${c.spell}: its talent of rank ${rankOf(c.spell)} (chain ${WOTN_TALENT_R1}) is not exported`);
      // int32(GetHealth() − damage) (uint32 arithmetic, then int32: a negative result stays negative) against
      // int32(CountPctFromMaxHealth(…)) (l.2401–2402).
      const remaining = c.holder.hp - c.damage;
      const minHp = pctOfMaxHealth(c.holder, calcValue(c.holder, { ...recordOf(talent)!, id: talent }, 0, rng));
      return remaining < minHp ? pctOf(c.damage, absorbPct) : absorb;
    },
  },
};

/** SPELL_DK_FROST_PRESENCE, _FROST_PRESENCE_TRIGGERED, SPELL_DK_GLYPH_OF_ICEBOUND_FORTITUDE (DK enum l.34–110). */
const FROST_PRESENCE = 48263, FROST_PRESENCE_TRIGGERED = 61261, GLYPH_OF_ICEBOUND_FORTITUDE = 58625;
/** The presences' triggered auras that spell_dk_presence's HandleEffectRemove takes away (DK l.2036–2043). */
const PRESENCE_TRIGGERED = [63611, 63622, 61261, 49772];
/** The Improved presence talents that spell_dk_presence's hooks read (GetAuraEffectOfRankedSpell, DK l.1996–2034), by name. */
const IMPROVED_PRESENCES: ReadonlySet<string> = new Set(["Improved Blood Presence", "Improved Frost Presence", "Improved Unholy Presence"]);

// 55233 Vampiric Blood (DK l.2345–2359): DoEffectCalcAmount on effect 1 (MOD_INCREASE_HEALTH): CountPctFromMaxHealth(amount) of
// the aura's owner.
auraScripts["spell_dk_vampiric_blood"] = { casts: SCRIPT_CASTS.spell_dk_vampiric_blood, calcAmount: { 1: (c) => pctOfMaxHealth(c.holder, c.amount) } };

// 48792 Icebound Fortitude (DK l.1749–1784): DoEffectCalcAmount on effect 2 (MOD_DAMAGE_PERCENT_TAKEN). Load (l.1755–1759): the
// script loads only for a player caster; else the default amount stays.
auraScripts["spell_dk_icebound_fortitude"] = {
  casts: SCRIPT_CASTS.spell_dk_icebound_fortitude,
  calcAmount: {
    2: (c) => {
      if (c.caster.kind !== "player") return c.amount;
      if (!c.caster.sheet) throw new Error(`aura ${c.spell}: a player caster without a sheet has no defense (DK l.1765)`);
      let value = c.amount;
      // uint32(GetSkillValue(SKILL_DEFENSE) + GetRatingBonusValue(CR_DEFENSE_SKILL)) (l.1765): the sheet's defense; the
      // double (defValue − 400) × 0.15 to int32 (l.1767–1768).
      const defense = Math.trunc(avoidanceSheet(c.caster).defense); // with its held ratings (spells/avoidance.ts)
      if (defense > 400) value -= Math.trunc((defense - 400) * 0.15);
      // The Glyph of Icebound Fortitude caps it (l.1770–1775): not in the premade (part 1's header, point 1).
      if (holds(c.caster, GLYPH_OF_ICEBOUND_FORTITUDE)) throw new Error("the Glyph of Icebound Fortitude (DK l.1770–1775) is not in the premade: not built");
      return value;
    },
  },
};

// 48266, 48263, 48265 the presences (DK l.1974–2053). Frost Presence is the sheet's self buff (SPECS.self): a cast of it while
// held refreshes that aura and runs no REAL hook (cast.ts hitTarget). These hooks run for a presence applied in the fight (S4's
// switches).
auraScripts["spell_dk_presence"] = {
  casts: SCRIPT_CASTS.spell_dk_presence,
  afterApply: {
    0: (_world, holder, aura) => {
      // The three AfterEffectApply hooks on effect 0 in their order (l.2047–2049). Blood and Unholy Presence and the Improved
      // presence talents (l.1996–2006, l.2019–2034) are not in S2: an error.
      if (aura.spell !== FROST_PRESENCE) throw new Error(`aura ${aura.spell}: spell_dk_presence for another presence than Frost Presence is not in S2`);
      const improved = [...(holder.sheet?.auras ?? []), ...holder.auras.map((a) => a.spell)].find((id) => IMPROVED_PRESENCES.has(recordOf(id)?.name ?? ""));
      if (improved !== undefined) throw new Error(`aura ${aura.spell}: the Improved presence talent ${improved} (DK l.1996–2034) is not in S2`);
      // HandleImprovedFrostPresence (l.2008–2017): CastSpell(target, 61261, true). 61261's MOD_TOTAL_STAT_PERCENTAGE 137 (+8 %
      // stamina, so the maximum health) applied in the fight is not built: the sheet holds 61261 with Frost Presence, and S2 never
      // applies the presence in the fight (its cast refreshes the sheet's, cast.ts hitTarget). S4's switches build it.
      throw new Error(`aura ${aura.spell}: Frost Presence applied in the fight casts ${FROST_PRESENCE_TRIGGERED}, whose MOD_TOTAL_STAT_PERCENTAGE (the stamina) is not built (S4)`);
    },
  },
  afterRemove: {
    // HandleEffectRemove (l.2036–2043): RemoveAura of each triggered presence aura (AURA_REMOVE_BY_DEFAULT), whoever cast it.
    0: (world, holder, _aura, _mode, at) => {
      for (const spell of PRESENCE_TRIGGERED) for (const held of holder.auras.filter((a) => a.spell === spell)) removeAuraEntry(world, holder, held, "default", at);
    },
  },
};

// -49182 Blade Barrier (DK l.2631–2650): CheckProc (l.2635–2643): the event has a spell, its actor is a player Death Knight, and
// IsBaseRuneSlotsOnCooldown(RUNE_BLOOD) (P l.13853–13860): no slot of base blood with a cooldown of 0.
auraScripts["spell_dk_blade_barrier"] = {
  casts: SCRIPT_CASTS.spell_dk_blade_barrier,
  checkProc: (c) => {
    const actor = c.ev.actor;
    if (!c.ev.spell || actor.kind !== "player" || actor.cls !== "deathknight") return false;
    const runes = casterState(actor)?.runes;
    if (!runes) throw new Error(`aura ${c.spell}: a Death Knight without the runner's runes (IsBaseRuneSlotsOnCooldown P l.13853–13860)`);
    return runes.runes.every((r) => r.base !== RUNE.BLOOD || r.readyAt > c.ev.at);
  },
};

/** Death Rune Mastery's SpellIconID (DK l.2685–2686). */
const ICON_DEATH_RUNE_MASTERY = 2622;
/** Load (DK l.2657–2660): the script loads for a player Death Knight owner only; another owner's aura would run without it. */
const deathRuneLoads = (holder: Unit): void => {
  if (holder.kind !== "player" || holder.cls !== "deathknight") throw new Error(`spell_dk_death_rune on ${holder.name}: an owner the script does not load for (DK l.2657–2660) is not built`);
};

// -49208 Reaping, -49467 Death Rune Mastery, -54639 Blood of the North (DK l.2652–2723). Held as a sheet's passive aura; its
// periodic timer is the runner's (CasterState.passiveTicks).
auraScripts["spell_dk_death_rune"] = {
  casts: SCRIPT_CASTS.spell_dk_death_rune,
  // CheckProc (l.2662–2673): a player Death Knight acts.
  checkProc: (c) => {
    deathRuneLoads(c.holder);
    return c.ev.actor.kind === "player" && c.ev.actor.cls === "deathknight";
  },
  // HandleProc (l.2675–2711), OnProc: the timer reset, then the runes that just went on cooldown.
  proc: (c) => {
    const state = casterState(c.ev.actor);
    if (!state?.runes) throw new Error(`aura ${c.spell}: its actor has no runes`);
    const timer = state.passiveTicks[c.spell];
    if (!timer || c.held) throw new Error(`aura ${c.spell}: only the sheet's passive death-rune aura is built (its periodic timer, runner.ts passiveTimers)`);
    // aurEff->ResetPeriodic(true) (l.2683; SpellAuraEffects.h l.89): the tick count 0, the timer at a full amplitude.
    timer.next = c.ev.at + timer.every;
    const mastery = c.record.icon === ICON_DEATH_RUNE_MASTERY;
    let left = mastery ? 2 : 1;
    for (let i = 0; i < 6 && left; i++) {
      const r = state.runes.runes[i]!;
      // Death Rune Mastery skips the base blood slots, the others take only them (l.2691–2702).
      if (mastery ? r.base === RUNE.BLOOD : r.base !== RUNE.BLOOD) continue;
      // GetRuneCooldown(i) == GetRuneBaseCooldown(i, false): it went on cooldown at this ms (l.2704–2707).
      if (!runeJustUsed(c.world, c.ev.actor, state.runes, i, c.ev.at)) continue;
      left--;
      // AddRuneByAuraEffect(i, RUNE_DEATH, aurEff) (l.2709): a passive aura, not SPELL_AURA_CONVERT_RUNE.
      convertRune(c.world, c.ev.actor, state.runes, i, RUNE.DEATH, { key: passiveKey(c.spell), passive: true, convertRune: false });
    }
  },
  // PeriodicTick (l.2713–2716): RemoveRunesByAuraEffect.
  effectPeriodic: {
    0: (c) => {
      deathRuneLoads(c.holder);
      const runes = casterState(c.holder)?.runes;
      if (!runes) throw new Error(`aura ${c.spell}: its holder has no runes`);
      removeRunesByAura(c.world, c.holder, runes, passiveKey(c.spell));
    },
  },
};

/** SPELL_DK_GLYPH_OF_DISEASE, _BLOOD_PLAGUE, _FROST_FEVER, _ICY_TALONS_TALENT_R1, _CRYPT_FEVER_R1, _EBON_PLAGUE_R1 (DK l.53–79). */
const GLYPH_OF_DISEASE = 63334, BLOOD_PLAGUE = 55078, FROST_FEVER = 55095, ICY_TALONS_R1 = 50880, CRYPT_FEVER_R1 = 50508, EBON_PLAGUE_R1 = 51726;

/** Unit::GetAura(spell, casterGUID): the aura of that spell the caster put on the unit. */
const auraBy = (unit: Unit, spell: number, caster: Unit): Aura | undefined => unit.auras.find((a) => a.spell === spell && a.source === caster.id);
/**
 * Unit::GetAuraOfRankedSpell: an aura of any rank of the chain (by the caster, when given), its spell id; without a caster also the
 * unit's sheet passives (its own talents, which the sheet holds).
 */
const rankedOn = (unit: Unit, first: number, caster?: Unit): number | undefined => {
  const chain = chainOf(first);
  if (!chain.length) throw new Error(`spell ${first}: no rank chain exported (data.ts chainOf)`);
  return unit.auras.find((a) => chain.includes(a.spell) && (!caster || a.source === caster.id))?.spell
    ?? (caster ? undefined : (unit.sheet?.auras ?? []).find((id) => chain.includes(id)));
};

// 50842 Pestilence (DK l.1909–1969): OnEffectHitTarget on effect 2, SPELL_EFFECT_SCRIPT_EFFECT (l.1967), at each unit of the area
// around the explicit target, the explicit target among them (cast.ts selectTargets).
spellScripts["spell_dk_pestilence"] = {
  casts: SCRIPT_CASTS.spell_dk_pestilence,
  effectHitTarget: {
    2: (world, caster, hitUnit, _spell, _value, at, explicit) => {
      // GetExplTargetUnit (l.1928–1930).
      const target = explicit;
      if (!target) return;
      if (target !== hitUnit) {
        // Spread on others (l.1933–1942): CastSpell(hitUnit, disease, true) for each the caster put on the explicit target.
        if (auraBy(target, BLOOD_PLAGUE, caster)) castTriggered(world, caster, hitUnit, BLOOD_PLAGUE, at);
        if (auraBy(target, FROST_FEVER, caster)) castTriggered(world, caster, hitUnit, FROST_FEVER, at);
        return;
      }
      // Refresh on the target with the Glyph of Disease (l.1944–1962): caster->GetAura(63334), the sheet's glyph aura.
      if (!holds(caster, GLYPH_OF_DISEASE)) return;
      const plague = auraBy(target, BLOOD_PLAGUE, caster);
      if (plague) refreshDuration(world, target, plague, at);
      const fever = auraBy(target, FROST_FEVER, caster);
      if (fever) {
        refreshDuration(world, target, fever, at);
        // GetAuraOfRankedSpell(ICY_TALONS_R1) on the caster, then CastSpell(caster, its Effects[EFFECT_0].TriggerSpell, true) with that
        // spell's own base points (l.1954–1955): the premade's 50887 triggers 58578.
        const talons = rankedOn(caster, ICY_TALONS_R1);
        if (talons !== undefined) castTriggered(world, caster, caster, recordOf(talons)!.effects.find((e) => e.i === 0)!.trigger, at);
      }
      // The caster's Ebon Plague, else its Crypt Fever (l.1958–1961).
      const extra = rankedOn(target, EBON_PLAGUE_R1, caster) ?? rankedOn(target, CRYPT_FEVER_R1, caster), held = extra === undefined ? undefined : auraBy(target, extra, caster);
      if (held) refreshDuration(world, target, held, at);
    },
  },
};

/** SPELL_DK_DEATH_COIL_DAMAGE, SPELL_DK_ITEM_SIGIL_VENGEFUL_HEART (DK enum l.50, l.65). */
const DEATH_COIL_DAMAGE = 47632, SIGIL_OF_THE_VENGEFUL_HEART = 64962;
// -47541 Death Coil (DK l.1385–1436; spell_script_names −47541, the kit's rank 5 49895): OnEffectHitTarget on effect 0,
// SPELL_EFFECT_DUMMY (l.1434). Its CheckCast (l.1414–1429) asks that an enemy be in front (facing is not built in the runner,
// castable.ts; the bots face their target) and that a friendly target be undead.
spellScripts["spell_dk_death_coil"] = {
  casts: SCRIPT_CASTS.spell_dk_death_coil,
  effectHitTarget: {
    0: (world, caster, target, _spell, value, at) => {
      // int32 damage = GetEffectValue() (l.1396).
      let damage = value;
      // IsFriendlyTo (l.1400): in the fights a player is the caster's friend, a creature its enemy. The heal at a friendly undead,
      // CastCustomSpell(47633, damage × 1.5) (l.1402–1403), has no target in S2: not built.
      if (target.kind === "player") throw new Error(`Death Coil at ${target.name}: its heal 47633 at a friendly undead (DK l.1400–1404) is not built`);
      // The Sigil of the Vengeful Heart's effect 1 base amount (l.1407–1408): not the premade's relic (71228), not built.
      if (holds(caster, SIGIL_OF_THE_VENGEFUL_HEART)) throw new Error("Death Coil with the Sigil of the Vengeful Heart 64962 (DK l.1407–1408) is not built");
      // CastCustomSpell(target, 47632, &damage, nullptr, nullptr, true): triggered, the damage its base point 0 (l.1409).
      castTriggered(world, caster, target, DEATH_COIL_DAMAGE, at, { amounts: { 0: damage } });
    },
  },
};

/** SPELL_DK_*_OFF_HAND_R1 (DK l.103–108 of the enum): Plague, Death, Blood, Frost Strike, Obliterate, Rune Strike. */
const OH_PLAGUE_R1 = 66216, OH_DEATH_R1 = 66188, OH_BLOOD_R1 = 66215, OH_FROST_R1 = 66196, OH_OBLITERATE_R1 = 66198, OH_RUNE_STRIKE_R1 = 66217;

/**
 * SpellMgr::GetSpellWithRank (SM l.645–655), not strict: the chain's spell of that rank, the id itself outside a chain. Plague Strike's
 * off-hand R1 66216 is in no chain (spell_ranks has 59133 … 66992 for it instead), so every Plague Strike rank casts 66216 itself, rank
 * 1, as AzerothCore writes it [Fable, 6 Dec 2026, S12 Q4]; open against Rising Gods.
 */
function spellWithRank(id: number, rank: number): number {
  // The ids above are their chains' first ranks (spell_ranks base l.3512–3537), so the chain is the one they start (SCRIPT_RANK_CHAINS).
  const chain = chainOf(id);
  return chain.length && rank >= 1 && rank <= chain.length ? chain[rank - 1]! : id;
}

// -65661 Threat of Thassarian (DK l.2816–2883; spell_proc −65661 final, SP 2026_02_25_03 l.3–5 then 2026_02_25_05 l.6–8: phase hit,
// HitMask 0x477, so a main-hand miss, dodge or parry procs it too). OnEffectProc on effect 0 (l.2881).
auraScripts["spell_dk_threat_of_thassarian"] = {
  casts: SCRIPT_CASTS.spell_dk_threat_of_thassarian,
  effectProc: {
    0: (c) => {
      // PreventDefaultAction (l.2835), then roll_chance_i(amount) first: it draws at 100 too (l.2837–2838).
      if (!rollChance(unitRng(c.world, c.holder), c.amount(0))) return "prevent";
      const spell = c.ev.spell;
      if (!spell) return "prevent";
      const caster = c.ev.actor;
      // haveOffhandWeapon (U l.648–654): a player's off-hand weapon usable for attack (the sheet's offHand: a weapon, item class 2).
      if (!caster.sheet?.offHand) return "prevent";
      const [f0, f1] = spell.familyFlags;
      const id = f0 & 0x1 ? OH_PLAGUE_R1 : f0 & 0x10 ? OH_DEATH_R1 : f0 & 0x400000 ? OH_BLOOD_R1 : f1 & 0x4 ? OH_FROST_R1 : f1 & 0x20000 ? OH_OBLITERATE_R1 : f1 & 0x20000000 ? OH_RUNE_STRIKE_R1 : 0;
      const target = c.ev.target;
      if (!id || !target) return "prevent";
      // CastSpell(target, GetSpellWithRank(id, GetRank()), true, nullptr, aurEff) (l.2875–2876).
      castTriggered(c.world, caster, target, spellWithRank(id, rankOf(spell.id)), c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
};

// 51124 Killing Machine (DK l.2758–2776; spell_script_names base l.1463): DoEffectCalcSpellMod on effect 0 (ADD_FLAT_MODIFIER) sets the mod's
// mask to flag96(2, 6, 0): Icy Touch (w0 2), Frost Strike (w1 4), Howling Blast (w1 2) (mods.ts spellModMask).
auraScripts["spell_dk_killing_machine"] = {
  casts: SCRIPT_CASTS.spell_dk_killing_machine,
  calcSpellMod: { 0: () => [2, 6, 0] },
};

/** SPELL_DK_HOWLING_BLAST_R1 (DK l.102). */
const HOWLING_BLAST_R1 = 49184;

// -49188 Rime (DK l.2726–2756; spell_script_names base l.92 beside spell_gen_no_offhand_proc): CheckProc GetTarget()->IsPlayer(); on
// effect 1's proc (PROC_TRIGGER_SPELL), Player::RemoveSpellCooldown(id, true) of every Howling Blast rank from 49184 (P l.3705–3711: the
// spell's entry only, no category); no PreventDefaultAction, so the default trigger of Freezing Fog 59052 follows.
auraScripts["spell_dk_rime"] = {
  casts: SCRIPT_CASTS.spell_dk_rime,
  checkProc: (c) => c.holder.kind === "player",
  effectProc: {
    1: (c) => {
      const state = casterState(c.holder);
      if (!state) return;
      for (const id of chainOf(HOWLING_BLAST_R1)) delete state.cooldowns[id];
    },
  },
};

/** SPELL_DK_IMPROVED_BLOOD_PRESENCE_HEAL (DK enum). */
const BLOOD_PRESENCE_HEAL = 50475;
// 63611 Blood Presence's heal aura (spell_dk_improved_blood_presence_triggered, DK l.499–528; spell_script_names base l.2033, renamed SP
// 2026_02_19_06 l.3; spell_proc 63611 base l.782, deleted SP 2026_02_18_01 l.503, final l.967: SpellTypeMask DAMAGE, phase HIT,
// PROC_ATTR_REQ_EXP_OR_HONOR, procs.ts canSpellTriggerProcOnEvent). CheckProc: the actor is a player (l.508–511). OnEffectProc on effect 1
// (PROC_TRIGGER_SPELL): PreventDefaultAction first (1206 is never cast); with a damage info, the actor casts 50475 at itself, triggered,
// BASE_POINT0 = CalculatePct(int32 damage, amount), with this aura effect (l.513–520). S12a2 Task 2.
auraScripts["spell_dk_improved_blood_presence_triggered"] = {
  casts: SCRIPT_CASTS.spell_dk_improved_blood_presence_triggered,
  prevents: [1],
  checkProc: (c) => c.ev.actor.kind === "player",
  effectProc: {
    1: (c) => {
      if (c.ev.damage === null) return "prevent";
      const actor = c.ev.actor;
      castTriggered(c.world, actor, actor, BLOOD_PRESENCE_HEAL, c.ev.at,
        { amounts: { 0: pctOf(c.ev.damage, c.amount(1)) }, triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 1 } });
      return "prevent";
    },
  },
};

/** SPELL_DK_NECROSIS_DAMAGE (DK enum). */
const NECROSIS_DAMAGE = 51460;
// -51459 Necrosis (DK l.2598–2629; spell_script_names base l.77, deleted and inserted again SP 2026_02_18_01 l.310 and l.1076; spell_proc
// −51459 base l.103, deleted SP 2026_02_18_01 l.29, final l.74: ProcFlags 4, every white swing of either hand). CheckProc: a damage info
// with damage (l.2608–2612). OnEffectProc on effect 0 (DUMMY): PreventDefaultAction first; the holder casts 51460 at the action target,
// triggered, BASE_POINT0 = CalculatePct(int32 damage, amount), with this aura effect (l.2614–2622). S12a2 Task 3.
auraScripts["spell_dk_necrosis"] = {
  casts: SCRIPT_CASTS.spell_dk_necrosis,
  prevents: [0],
  checkProc: (c) => c.ev.damage !== null && c.ev.damage > 0,
  effectProc: {
    0: (c) => {
      const target = c.ev.target;
      if (!target) throw new Error(`aura ${c.spell}: Necrosis without an action target (the server dereferences it, DK l.2617–2621)`);
      castTriggered(c.world, c.holder, target, NECROSIS_DAMAGE, c.ev.at,
        { amounts: { 0: pctOf(c.ev.damage!, c.amount(0)) }, triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
};

// -49219 Blood-Caked Blade (DK l.608–646; spell_script_names base l.87; spell_proc −49219 base l.107, deleted SP 2026_02_18_01 l.503, final
// l.534: ProcFlags 4, the DBC's chance 30). CheckProc: an action target, alive, and an actor (l.612–615). OnEffectProc on effect 0 (DUMMY):
// PreventDefaultAction; the actor casts Effects[0].TriggerSpell (50463) at the action target, triggered, with this aura effect (l.619–620);
// then the Shadowmourne branch (l.622–636; scripts/items.ts shadowmourneSoulFragment, 18 Dec 2026: the Unholy Death Knight's Shadowmourne),
// whose roll_chance_i(75) is drawn on every proc. No `prevents`: the script casts the trigger itself, so 50463 stays in the kit check.
// S12a2 Task 4.
auraScripts["spell_dk_blood_caked_blade"] = {
  casts: SCRIPT_CASTS.spell_dk_blood_caked_blade,
  checkProc: (c) => c.ev.target !== null && c.ev.target.alive,
  effectProc: {
    0: (c) => {
      const trigger = c.record.effects.find((e) => e.i === 0)!.trigger;
      castTriggered(c.world, c.ev.actor, c.ev.target!, trigger, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      shadowmourneSoulFragment(c.world, c.ev.actor, c.ev.at);
      return "prevent";
    },
  },
};

// 53365 Unholy Strength (spell_dk_rune_of_the_fallen_crusader, DK l.569–587; spell_script_names base l.1566): OnHit sets the caster's own
// TargetInfo crit to roll_chance_f(PLAYER_CRIT_PERCENTAGE), always one draw from its stream, after the launch's own crit draw (S l.8760); an
// entry whose target is not the caster keeps its crit and draws nothing [Fable, 6 Dec 2026, Q1]. S12a2 Task 6.
spellScripts["spell_dk_rune_of_the_fallen_crusader"] = {
  casts: SCRIPT_CASTS.spell_dk_rune_of_the_fallen_crusader,
  onHitCrit: (world, caster, target, _spell, crit) => (target === caster ? rollChance(unitRng(world, caster), playerCritPercentage(caster)) : crit),
};

// 70656 Item - Death Knight T10 Melee 4P Bonus (spell_dk_advantage_t10_4p, DK l.1009–1041; spell_script_names base l.2435, deleted SP
// 2026_02_18_04 l.25, final l.27; spell_proc 70656 base l.856, deleted SP 2026_02_18_01 l.1297, final l.1351: family 15, phase CAST).
// CheckProc (l.1019–1035): the actor is a player Death Knight and no rune has a cooldown of 0 (GetRuneCooldown, l.1027–1029); the
// default trigger casts Advantage 70657. S12a2 Task 7.
auraScripts["spell_dk_advantage_t10_4p"] = {
  casts: SCRIPT_CASTS.spell_dk_advantage_t10_4p,
  checkProc: (c) => {
    const actor = c.ev.actor;
    if (actor.kind !== "player" || actor.cls !== "deathknight") return false;
    const runes = casterState(actor)?.runes;
    if (!runes) throw new Error(`aura ${c.spell}: a Death Knight without the runner's runes (GetRuneCooldown, DK l.1028)`);
    return runes.runes.every((r) => r.readyAt > c.ev.at);
  },
};

/** SPELL_DK_RAISE_DEAD_USE_REAGENT 48289, SPELL_DK_MASTER_OF_GHOULS 52143 (DK enum l.69–70); Corpse Dust 37201, 48289's reagent (Spell.dbc). */
const RAISE_DEAD_USE_REAGENT = 48289, MASTER_OF_GHOULS = 52143;
/** CREATURE_TYPE_HUMANOID 7, CREATURE_TYPE_CRITTER 8 (SharedDefines.h); CREATURE_FLAG_EXTRA_NO_XP 0x40 (CreatureData.h l.52). */
const CREATURE_TYPE_HUMANOID = 7, CREATURE_TYPE_CRITTER = 8, FLAG_EXTRA_NO_XP = 0x40;
/** Acore::XP::GetGrayLevel (Formulas.h l.46–61). */
function grayLevel(level: number): number {
  if (level <= 5) return 0;
  if (level <= 39) return level - 5 - Math.trunc(level / 10);
  if (level <= 59) return level - 1 - Math.trunc(level / 5);
  return level - 9;
}
/**
 * RaiseDeadCheck (DK l.2055–2076): a corpse Raise Dead takes is a unit that is dead, Player::isHonorOrXPTarget of the caster (P l.13006–13020:
 * its level above the gray level; a creature no totem, critter, Pet or CREATURE_FLAG_EXTRA_NO_XP one), humanoid (GetCreatureType) and of its
 * native display. A dead player's form and transforms are gone (Unit::setDeathState's RemoveAllAurasOnDeath: none is death-persistent): his
 * race's humanoid type and native display. A module creature's display is its own (no transform held by a corpse) [I]. A dead hunter or warlock
 * pet is a Pet; a dead guardian (one step before its unsummon, TempSummon::Update TS l.70–74) of a humanoid entry is not built.
 */
function raiseDeadCorpse(world: World, caster: Unit, u: Unit): boolean {
  if (u.alive) return false;
  if (u.level <= grayLevel(caster.level)) return false;
  if (u.kind === "player") return true;
  if (u.kind === "totem") return false;
  if (u.kind === "pet") {
    const g = u.ai.guardian as { entry: number } | undefined;
    if (!g) return false;
    if (summonCreatureOf(g.entry).type === CREATURE_TYPE_HUMANOID) throw new Error(`${caster.name}: Raise Dead at the corpse of the guardian ${u.name} (its flags_extra) is not built`);
    return false;
  }
  const c = creatureOf(world, u);
  if (c.type === CREATURE_TYPE_CRITTER || (c.flagsExtra & FLAG_EXTRA_NO_XP) !== 0) return false;
  return c.type === CREATURE_TYPE_HUMANOID;
}
/** The corpses within effect 1's entry area (cast.ts selectTargets "entryArea" gives the units, this keeps the corpses). */
function raiseDeadCorpses(world: World, caster: Unit, found: readonly Unit[]): Unit[] {
  return found.filter((u) => raiseDeadCorpse(world, caster, u));
}
/** Raise Dead's cast context: whether a corpse was found (the script's _corpse, DK l.2192–2194), by caster for the cast under way. */
const raiseDeadCorpseFound = new WeakMap<Unit, boolean>();

// 46584 Raise Dead (spell_dk_raise_dead, DK l.2078–2196): the guardian ghoul for Frost and Blood; with Unholy's Master of Ghouls the pet (petSummon.ts).
spellScripts["spell_dk_raise_dead"] = {
  casts: SCRIPT_CASTS.spell_dk_raise_dead,
  // CheckCast (DK l.2098–2107): SelectSpellTargets, whose CheckTargets sets _result: without a corpse CheckReagents (l.2109–2131): unless
  // Player::CanNoReagentCast(48289) (the Glyph of Raise Dead 60200's NO_REAGENT_USE, class mask 0x1000 = 48289's family flags; both premades
  // carry it) the reagents of 48289 held, else SPELL_FAILED_REAGENTS for 48289 (the client's "Missing reagent") and DONT_REPORT. The check's own
  // random pick (thrown away by CleanupTargetList) is not drawn [I].
  checkCast(world, caster, _explicit, spell) {
    if (caster.kind !== "player") throw new Error(`${caster.name}: Raise Dead of a ${caster.kind} (Load, DK l.2093–2096) is not built`);
    // The same search as the cast's (cast.ts entryAreaUnitsOf), before the hooks.
    if (raiseDeadCorpses(world, caster, entryAreaUnitsOf(world, caster, spell, 1)).length > 0) return null;
    const reagent = spellInfo(RAISE_DEAD_USE_REAGENT);
    if (noReagentCast(caster, reagent)) return null;
    for (const [entry, count] of reagent.cast.reagents ?? []) if (itemCount(caster, entry) < count) return { refusal: "items", result: "SPELL_FAILED_REAGENTS" };
    return null;
  },
  // CheckTargets on effect 1's TARGET_UNIT_DEST_AREA_ENTRY (DK l.2133–2149): the corpses kept; one of them by SelectRandomContainerElement
  // (urand(0, size − 1); the caster's stream [I]).
  areaTargets: {
    1: (world, caster, targets) => {
      const corpses = raiseDeadCorpses(world, caster, targets);
      raiseDeadCorpseFound.set(caster, corpses.length > 0);
      if (corpses.length === 0) return [];
      return [corpses[range(unitRng(world, caster), 0, corpses.length - 1)]!];
    },
  },
  // CheckTarget on effect 2's TARGET_UNIT_CASTER (DK l.2151–2156): no caster when a corpse was found.
  objectTarget: { 2: (_world, caster, target) => (raiseDeadCorpseFound.get(caster) ? null : target) },
  // ConsumeReagents (DK l.2164–2170): without a corpse 48289 at himself, TRIGGERED_FULL_MASK but for IGNORE_POWER_AND_REAGENT_COST: it takes the
  // Corpse Dust unless CanNoReagentCast (Spell::TakeReagents S l.5737–5754). Its reagent take is not built (no premade lacks the glyph).
  onCast(world, caster, _spell, at) {
    if (raiseDeadCorpseFound.get(caster)) return;
    if (!noReagentCast(caster, spellInfo(RAISE_DEAD_USE_REAGENT))) throw new Error(`${caster.name}: Raise Dead's Corpse Dust taken by 48289 (DK l.2164–2170, S l.5737–5754) is not built`);
    castTriggered(world, caster, caster, RAISE_DEAD_USE_REAGENT, at);
  },
  // HandleRaiseDead on effect 1 (SCRIPT_EFFECT, the corpse) and effect 2 (DUMMY, the caster) (DK l.2183–2193): GetGhoulSpellId (Master of Ghouls
  // 52143: effect 2's value, the pet 52150, petSummon.ts; else effect 1's, the guardian 46585) cast at SetDst(*GetHitUnit()), TRIGGERED_FULL_MASK,
  // original caster the Death Knight; then RemoveSpellCooldown(46584): Raise Dead's own cooldown (set before the effects: SendSpellCooldown
  // S l.4082, handle_immediate l.4176) is erased, and 46585, triggered, adds none (SendSpellCooldown S l.4537–4542).
  effectHitTarget: {
    1: (world, caster, target, spell, _value, at) => raiseDead(world, caster, target, spell, at),
    2: (world, caster, target, spell, _value, at) => raiseDead(world, caster, target, spell, at),
  },
};
function raiseDead(world: World, caster: Unit, target: Unit, spell: SpellInfo, at: number): void {
  const ghoul = spell.effects.find((e) => e.i === (holds(caster, MASTER_OF_GHOULS) ? 2 : 1))!.points;
  castTriggered(world, caster, null, ghoul, at, { dest: { x: target.pos.x, y: target.pos.y, ...(target.z !== undefined ? { z: target.z } : {}) }, originalCaster: caster.id });
  const state = casterState(caster);
  if (state) delete state.cooldowns[spell.id];
}

// 43263 Ghoul Taunt (spell_dk_aotd_taunt DK l.311–336), the Army of the Dead ghoul's Periodic Taunt 43264's: OnObjectAreaTargetSelect on
// EFFECT_ALL at TARGET_UNIT_SRC_AREA_ENEMY drops every creature that is a world boss (Creature::isWorldBoss: its flags_extra, melee.ts creatureOf).
const dropWorldBosses = (world: World, _caster: Unit, targets: Unit[]): Unit[] => targets.filter((u) => u.kind === "player" || u.kind === "pet" || !creatureOf(world, u).worldBoss);
spellScripts["spell_dk_aotd_taunt"] = {
  casts: SCRIPT_CASTS.spell_dk_aotd_taunt,
  areaTargets: { 0: dropWorldBosses, 1: dropWorldBosses },
};
