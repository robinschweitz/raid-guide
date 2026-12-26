// The Restoration Druid's AzerothCore scripts (stage S3a), from .pb-build/src/server/scripts/Spells/spell_druid.cpp (D; enum
// DruidSpells l.31–105), registered by their spell_script_names names into hooks.ts. Each cites its class and lines.

import { auraScripts, spellScripts } from "../hooks.ts";
import { castTriggered, randomResize } from "../cast.ts";
import { removeAuraEntry } from "../../combat.ts";
import { ATTR, AURA_EFFECTS, EFFECT, firstRankOf, hasAttr, recordOf, spellInfo } from "../data.ts";
import { directDamage, noInitialThreat } from "../threat.ts";
import { PROC } from "../procs.ts";
import { calcValue, hasAuraWithMechanic } from "../damage.ts";
import { range, unitRng } from "../../rng.ts";
import { healingDone, healingTaken, pctOfMaxHealth } from "../heal.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { auraEffectByIcon, byHealthPct, holds, pctOf, scriptState } from "./common.ts";
import { rollChance } from "../rolls.ts";
import { isTargetingArea } from "../aoe.ts";
import { maxTicks } from "../auras.ts";
import { castDelayedWithPeriodicAmount } from "./delayedPeriodic.ts";
import { addPct, applyModF, AURA, auraEffectsOf, isControlled, OP } from "../mods.ts";
import type { Aura, Unit } from "../../types.ts";
import { inGroup, isInRaidWith } from "../friendly.ts";
import { casterState } from "../state.ts";
import { POWER } from "../data.ts";
import { comboPointsOf } from "../combo.ts";
import { totalAttackPower } from "../../character/sheet.ts";

/** SPELL_DRUID_MOONGLADE_2P_BONUS (D l.64): the Moonglade Regalia's 2P bonus, 35 dodge rating. */
const MOONGLADE_2P_BONUS = 37286;

// -774 Rejuvenation (D l.1290–1342): AfterEffectApply on effect 0 (PERIODIC_HEAL): a player caster with the Moonglade 2P bonus gives a
// player holder 35 dodge rating while it lasts (ApplyRatingMod l.1309–1318; its removal l.1321–1332). The premade holds no Moonglade
// item: its check only.
auraScripts["spell_dru_rejuvenation_moonglade_2_set"] = {
  afterApply: {
    0: (world, holder, aura) => {
      const caster = world.units[aura.source];
      if (caster?.kind === "player" && holder.kind === "player" && holds(caster, MOONGLADE_2P_BONUS))
        throw new Error(`${caster.name}: the Moonglade 2P bonus's dodge rating (D l.1305–1318) is not built`);
    },
  },
  casts: SCRIPT_CASTS.spell_dru_rejuvenation_moonglade_2_set,
};

/** SPELL_DRUID_LIFEBLOOM_FINAL_HEAL, SPELL_DRUID_LIFEBLOOM_ENERGIZE (D enum); the Aura of Despair ranks (D l.641–645). */
const LIFEBLOOM_FINAL_HEAL = 33778, LIFEBLOOM_ENERGIZE = 64372, AURA_OF_DESPAIR = [62692, 64848];

// -33763 Lifebloom (D l.637–711): AfterEffectRemove of effect 1 (DUMMY, AURA_EFFECT_HANDLE_REAL, l.706), on expiry only (l.656–657):
// - the bloom's amount: effect 1's amount (776 × the stacks, SAE l.580), SpellHealingBonusDone(…, HEAL, effect 1, TotalMod 0, stack) and
//   SpellHealingBonusTaken(…, HEAL, stack) of the caster (l.665–666);
// - with the caster: the mana back, int32 ManaCostPercentage × GetCreateMana × stack / 100 / 2 (l.669), halved under Aura of Despair
//   (an error where held, l.670–671), CastCustomSpell 64372 at the caster, triggered (l.674);
// - the bloom: CastCustomSpell 33778 by the holder at itself with that amount, triggered, the druid its original caster (l.679).
// AfterDispel (HandleDispel, l.681–702, afterDispel below): with effect 1 held, the heal Effects[EFFECT_1].CalcValue(caster, else holder) ×
// the removed charges; with the caster SpellHealingBonusDone(…, HEAL, effect 1, TotalMod 0, removed) and Taken (l.689–690), the mana
// CalculatePct(GetCreateMana, ManaCostPercentage) × removed / 2 in int32 (l.692; Aura of Despair an error, l.693–694), CastCustomSpell 64372
// at the caster (l.696); then 33778 by the holder at itself with the heal, the druid the original caster (l.698).
auraScripts["spell_dru_lifebloom"] = {
  afterDispel: (world, holder, aura, removed, at) => {
    const caster = world.units[aura.source];
    const by = caster ?? holder;
    let heal = calcValue(by, { ...recordOf(aura.spell)!, id: aura.spell }, 1, unitRng(world, by)) * removed;
    if (caster) {
      const bloom = spellInfo(LIFEBLOOM_FINAL_HEAL);
      heal = healingDone(caster, holder, bloom, 1, heal, undefined, { stack: removed });
      heal = healingTaken(caster, holder, bloom, heal);
      const mana = Math.trunc((pctOf(caster.sheet!.baseMana, spellInfo(aura.spell).cast.manaCostPct) * removed) / 2);
      if (AURA_OF_DESPAIR.some((id) => holds(caster, id))) throw new Error(`${caster.name}: Aura of Despair's halving (D l.693–694) is not built`);
      castTriggered(world, caster, caster, LIFEBLOOM_ENERGIZE, at, { amounts: { 0: mana } });
    }
    castTriggered(world, holder, holder, LIFEBLOOM_FINAL_HEAL, at, { amounts: { 0: heal }, ...(caster ? { originalCaster: caster.id } : {}) });
  },
  afterRemove: {
    1: (world, holder, aura, mode, at) => {
      if (mode !== "expire") return;
      const caster = world.units[aura.source];
      const stack = aura.stacks ?? 1;
      let heal = aura.amounts?.[1] ?? 0;
      if (caster) {
        const bloom = spellInfo(LIFEBLOOM_FINAL_HEAL);
        heal = healingDone(caster, holder, bloom, 1, heal, undefined, { stack });
        heal = healingTaken(caster, holder, bloom, heal);
        // int32 throughout: ManaCostPercentage × GetCreateMana × stack / 100, then / 2 (l.669).
        const mana = Math.trunc(Math.trunc((spellInfo(aura.spell).cast.manaCostPct * caster.sheet!.baseMana * stack) / 100) / 2);
        if (AURA_OF_DESPAIR.some((id) => holds(caster, id))) throw new Error(`${caster.name}: Aura of Despair's halving (D l.670–671) is not built`);
        castTriggered(world, caster, caster, LIFEBLOOM_ENERGIZE, at, { amounts: { 0: mana } });
      }
      castTriggered(world, holder, holder, LIFEBLOOM_FINAL_HEAL, at, { amounts: { 0: heal }, ...(caster ? { originalCaster: caster.id } : {}) });
    },
  },
  casts: SCRIPT_CASTS.spell_dru_lifebloom,
};

// 29166 Innervate (D l.618–633): DoEffectCalcAmount of effect 0 (PERIODIC_ENERGIZE): with a caster, int32(CalculatePct(the caster's
// GetCreatePowers(POWER_MANA), amount) / GetTotalTicks) (l.623–625: CalculatePct<uint32> of the base mana, then the int32 division), else 0
// (l.627). 225 % of 3496 over 10 ticks: 786 a second.
auraScripts["spell_dru_innervate"] = {
  calcAmount: {
    0: ({ caster, spell, amount, totalTicks }) => {
      if (!caster.sheet) throw new Error(`${caster.name}: Innervate's amount needs the caster's base mana (sheet.baseMana)`);
      if (!totalTicks) throw new Error(`spell ${spell}: Innervate's GetTotalTicks is ${totalTicks}`);
      return Math.trunc(pctOf(caster.sheet.baseMana, amount) / totalTicks);
    },
  },
  casts: SCRIPT_CASTS.spell_dru_innervate,
};

/** SPELL_DRUID_GLYPH_OF_NOURISH (D l.101); SPELL_AURA_PERIODIC_HEAL 8 (SAD). */
const GLYPH_OF_NOURISH = 62971, PERIODIC_HEAL = 8;

// 50464 Nourish (D l.2034–2070): OnEffectHitTarget of effect 0 (HEAL): with the Glyph of Nourish (GetAuraEffect(62971, EFFECT_0)), the
// target's PERIODIC_HEAL effects whose caster is the druid (GetAuraEffectsByType: each effect of each aura, any spell; a Lifebloom of 3
// stacks is one effect), AddPct(heal, amount × that count) in int32 (Util.h AddPct), SetHitHeal.
spellScripts["spell_dru_nourish"] = {
  healHitTarget: {
    0: (_world, caster, target, _spell, heal) => {
      // Its one effect, EFFECT_0, a DUMMY (the view carries no index).
      const glyph = auraEffectsOf(caster).find((e) => e.spell === GLYPH_OF_NOURISH && e.aura === AURA.DUMMY);
      if (!glyph) return heal;
      const count = auraEffectsOf(target).filter((e) => e.aura === PERIODIC_HEAL && e.source === caster.id).length;
      return addPct(heal, glyph.amount * count, true);
    },
  },
  casts: SCRIPT_CASTS.spell_dru_nourish,
};

/** SPELL_DRUID_GLYPH_OF_WILD_GROWTH, SPELL_DRUID_RESTORATION_T10_2P_BONUS (D l.34, l.103). */
const GLYPH_OF_WILD_GROWTH = 62970, T10_2P = 70658;
const f = Math.fround;

// -48438 Wild Growth, the SpellScript (D l.1196–1236): OnObjectAreaTargetSelect of effect 0 (TARGET_UNIT_DEST_AREA_ALLY): those not in the
// caster's raid leave (RaidCheck(caster, false), GN l.1750–1762); above 5 (6 with the Glyph of Wild Growth 62970, HasAura) a sort by health
// percent ascending (HealthPctOrderPred UH l.2315–2327: float(health) / float(maxHealth), 0 for no maximum; std::list::sort is stable, as
// Array.prototype.sort) and the first ones kept; effect 1 takes that list (SetTargets, l.1222–1225). Validate (l.1201–1206) holds: effect 2
// holds no effect and its value is 5.
spellScripts["spell_dru_wild_growth"] = {
  areaTargets: {
    0: (_world, caster, targets) => {
      const raid = targets.filter((u) => isInRaidWith(u, caster));
      const max = holds(caster, GLYPH_OF_WILD_GROWTH) ? 6 : 5;
      if (raid.length <= max) return raid;
      return [...raid].sort(byHealthPct).slice(0, max);
    },
    1: (_world, _caster, _targets, chosen) => {
      if (!chosen[0]) throw new Error("spell_dru_wild_growth: effect 1's SetTargets without effect 0's list");
      return [...chosen[0]];
    },
  },
  casts: SCRIPT_CASTS.spell_dru_wild_growth,
};

/** spell_dru_wild_growth_aura's members (D l.2109–2110): _baseTick (float 0), _baseReduction (float 2), kept on the aura (Aura.scripts). */
export interface WildGrowthState { base: number; reduction: number }
const WILD_GROWTH_SCRIPT = "spell_dru_wild_growth";
/** The aura's script members, made at the aura's first CalculateAmount (an Aura's AuraScript object is made with it). */
function wildGrowthStateOf(held: Aura): WildGrowthState {
  const scripts = (held.scripts ??= {});
  return (scripts[WILD_GROWTH_SCRIPT] ??= { base: 0, reduction: f(2) }) as unknown as WildGrowthState;
}
/** The tests' reader of a held Wild Growth's members. */
export const wildGrowthState = (held: Aura): Readonly<WildGrowthState> => wildGrowthStateOf(held);

// -48438 Wild Growth, the AuraScript (D l.2072–2111), registered under the same name (RegisterSpellAndAuraScriptPair, D l.2145):
// - SetTickHeal, DoEffectCalcAmount of effect 0 (PERIODIC_HEAL), at every CalculateAmount: at the create and at each recast's refresh
//   (SetStackAmount SA l.1070–1072 → SAE l.578), after the done bonus (SAE l.566–569): _baseTick = the amount; with the caster's T10 2P
//   (GetAuraEffect(70658, EFFECT_0)) AddPct(_baseReduction, −amount) (float AddPct, Util.h), which the aura keeps: 2 → 1.4 → 0.98 …
// - HandleTickUpdate, OnEffectUpdatePeriodic of effect 0 (SAE l.1057, before the tick): SetAmount(int32(_baseTick + CalculatePct(_baseTick,
//   6 − _baseReduction × (tickNumber − 1)))), floats throughout.
auraScripts[WILD_GROWTH_SCRIPT] = {
  calcAmount: {
    0: ({ caster, held, amount, spell }) => {
      if (!held) throw new Error(`aura ${spell}: Wild Growth's SetTickHeal on a sheet's passive aura is not built`);
      const s = wildGrowthStateOf(held);
      s.base = f(amount);
      // The set bonus is the sheet's (an item set's passive); one held in the fight is not built.
      if (caster.auras.some((a) => a.spell === T10_2P)) throw new Error(`${caster.name}: a held T10 2P bonus 70658 is not built`);
      const bonus = (caster.sheet?.auraEffects ?? []).find((e) => e.spell === T10_2P && e.i === 0);
      if (bonus) s.reduction = addPct(s.reduction, -bonus.amount);
      return amount;
    },
  },
  updatePeriodic: {
    0: ({ held, p }) => {
      const s = wildGrowthStateOf(held);
      const reduction = f(s.reduction * ((p.tick ?? 0) - 1));
      const bonus = f(6 - reduction);
      p.amount = Math.trunc(f(s.base + f(f(s.base * bonus) / 100)));
    },
  },
  casts: SCRIPT_CASTS.spell_dru_wild_growth,
};

/** SPELL_DRUID_GLYPH_OF_BARKSKIN_TRIGGER (D l.43). */
const GLYPH_OF_BARKSKIN_TRIGGER = 63058;

// 22812 Barkskin (D l.327–346): AfterEffectRemove of effect 1 (MOD_DAMAGE_PERCENT_TAKEN, AURA_EFFECT_HANDLE_REAL): the holder's
// RemoveAurasDueToSpell(63058), the Glyph of Barkskin's trigger (AURA_REMOVE_BY_DEFAULT), whatever the mode.
auraScripts["spell_dru_barkskin"] = {
  afterRemove: {
    1: (world, holder, _aura, _mode, at) => {
      for (const a of [...holder.auras]) if (a.spell === GLYPH_OF_BARKSKIN_TRIGGER) removeAuraEntry(world, holder, a, "default", at);
    },
  },
  casts: SCRIPT_CASTS.spell_dru_barkskin,
};

/** SPELL_AURA_MOD_STUN 12 (SAD). */
const AURA_MOD_STUN = 12;
/** MECHANIC_STUN (SharedDefines.h). */
const MECHANIC_STUN = 12;

// 69366 Moonkin Form (Passive) (D l.764–795), a sheet passive of the Balance druid (a model member, Yegos): its SCHOOL_ABSORB effect 0 is
// unlimited (CalculateAmount l.778–782: amount = −1), and its OnEffectAbsorb (l.784–789) absorbs CalculatePct(damage, absorbPct) only while
// the holder is stunned (UNIT_FLAG_STUNNED and an aura of MECHANIC_STUN); otherwise nothing. S7c1: a runner priest's Power Word: Shield on
// the model makes absorb.ts read the model's passives (absorbersOf), and this one threw as "a passive absorb that counts its amount".
// Built 23 Dec 2026 (a mind-controlled player's stun on a moonkin ended the fight): MOD_STUN sets UNIT_FLAG_STUNNED (SetStunned).
auraScripts["spell_dru_moonkin_form_passive"] = {
  casts: SCRIPT_CASTS.spell_dru_moonkin_form_passive,
  calcAmount: { 0: () => -1 },
  absorb: {
    0: (c, absorb) => {
      if (!auraEffectsOf(c.holder).some((e) => e.aura === AURA_MOD_STUN) || !hasAuraWithMechanic(c.holder, 1 << MECHANIC_STUN)) return absorb;
      // absorbPct (Load): the effect's CalcValue; CalculatePct truncates to uint32.
      const absorbPct = calcValue(c.holder, { ...recordOf(c.spell)!, id: c.spell }, 0, unitRng(c.world, c.holder));
      return pctOf(c.damage, absorbPct);
    },
  },
};
/** SPELL_DRUID_BALANCE_T10_BONUS, its proc (D l.90–91); SPELL_ICON_REVITALIZE (D l.108); SPELLFAMILY_DRUID 7; SPELL_EFFECT_CREATE_ITEM 24. */
const BALANCE_T10_BONUS = 70718, BALANCE_T10_BONUS_PROC = 70721, ICON_REVITALIZE = 2862, FAMILY_DRUID = 7, CREATE_ITEM = 24;
/** SPELL_ATTR0_ON_NEXT_SWING_NO_DAMAGE 0x4 and SPELL_ATTR0_ON_NEXT_SWING 0x400 (SharedDefines.h l.372, l.380). */
const ON_NEXT_SWING_NO_DAMAGE = { ex: 0, bit: 0x4 }, ON_NEXT_SWING = { ex: 0, bit: 0x400 };

// 16864 Omen of Clarity (D l.233–289):
// - CheckProc (l.243–275): no spell: true; a passive spell, one with CREATE_ITEM or ENERGIZE: false; at DONE_SPELL_MELEE_DMG_CLASS only a
//   next-swing spell; a spell with neither SPELL_ATTR0_CU_DIRECT_DAMAGE nor _NO_INITIAL_THREAT (HasAttribute of the two: either) only a
//   druid spell without MOD_SHAPESHIFT; else not Revitalize's icon.
// - HandleProc of effect 0 (l.277–282), without PreventDefaultAction: the default PROC_TRIGGER_SPELL casts Clearcasting 16870; with the
//   Balance T10 bonus 70718 the holder also casts 70721 (Omen of Doom) with no target (its effects at the caster), triggered, with the aura effect.
auraScripts["spell_dru_omen_of_clarity"] = {
  checkProc: (c) => {
    const spell = c.ev.spell;
    if (!spell) return true;
    if (hasAttr(spell, ATTR.PASSIVE)) return false;
    if (spell.effects.some((e) => e.effect === CREATE_ITEM || e.effect === EFFECT.ENERGIZE)) return false;
    if (c.ev.typeMask & PROC.DONE_SPELL_MELEE_DMG_CLASS) return hasAttr(spell, ON_NEXT_SWING) || hasAttr(spell, ON_NEXT_SWING_NO_DAMAGE);
    if (!directDamage(spell) && !noInitialThreat(spell))
      return spell.family === FAMILY_DRUID && !spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_SHAPESHIFT);
    return spell.icon !== ICON_REVITALIZE;
  },
  effectProc: {
    0: (c) => {
      if (holds(c.holder, BALANCE_T10_BONUS)) castTriggered(c.world, c.holder, null, BALANCE_T10_BONUS_PROC, c.ev.at, { triggeredBy: c.spell });
    },
  },
  casts: SCRIPT_CASTS.spell_dru_omen_of_clarity,
};

/** SPELL_DRUID_LIVING_SEED_PROC, SPELL_DRUID_LIVING_SEED_HEAL (D enum). */
const LIVING_SEED_PROC = 48504, LIVING_SEED_HEAL = 48503;

// -48496 Living Seed (D l.713–740): OnEffectProc of effect 0 (DUMMY): PreventDefaultAction; with heal info and a proc target, the holder
// (GetTarget, the druid) casts 48504 at the proc target with BASE_POINT0 = CalculatePct(GetHeal, the effect's amount 30), triggered, with
// the aura effect (l.733). GetHeal: the heal after absorbs, before the overheal (procs.ts ProcEvent.heal).
auraScripts["spell_dru_living_seed"] = {
  effectProc: {
    0: (c) => {
      if (c.ev.heal === undefined || !c.ev.target) return "prevent";
      castTriggered(c.world, c.holder, c.ev.target, LIVING_SEED_PROC, c.ev.at, { amounts: { 0: pctOf(c.ev.heal, c.amount(0)) }, triggeredBy: c.spell });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_dru_living_seed,
};

// 48504 Living Seed (D l.742–762): OnEffectProc of effect 0 (DUMMY): PreventDefaultAction; the holder (GetTarget: the seeded unit) casts
// 48503 at itself with the aura's amount, triggered, with the aura effect (l.755). Unit::CastSpell takes the triggering aura's caster as the
// original caster when none is given (U l.1387–1390): the druid, whose healing done the bloom takes. Its one charge goes (prepare).
auraScripts["spell_dru_living_seed_proc"] = {
  effectProc: {
    0: (c) => {
      castTriggered(c.world, c.holder, c.holder, LIVING_SEED_HEAL, c.ev.at,
        { amounts: { 0: c.amount(0) }, triggeredBy: c.spell, ...(c.held ? { originalCaster: c.held.source } : {}) });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_dru_living_seed_proc,
};

/** SPELL_DRUID_REVITALIZE_ENERGIZE_MANA, _RAGE, _ENERGY, _RP (D enum); POWER_RAGE 1, POWER_ENERGY 3 (SharedDefines.h). */
const REVITALIZE: Readonly<Record<number, number>> = { [POWER.MANA]: 48542, 1: 48541, 3: 48540, [POWER.RUNIC_POWER]: 48543 };

// -48539 Revitalize (D l.1562–1611): OnEffectProc of effect 0 (OVERRIDE_CLASS_SCRIPTS): PreventDefaultAction; roll_chance_i(the amount,
// 15) first (l.1579–1580: `chance > irand(0, 99)`, from the holder's stream here, the druid's); then by the action target's power type
// the actor casts 48542 (mana), 48541 (rage), 48540 (energy) or 48543 (runic power) at it, triggered, with the aura effect (l.1583–1604);
// another power type nothing (l.1600–1601).
// - A model unit keeps no power (Fable's decision 5, 25 Nov 2026): the roll is drawn, then nothing is given ([I]).
// - Rage and energy (17 Dec 2026, the warriors', rogue's and feral druid's runners): 48541 and 48540 have no case in EffectEnergize's
//   switch (SE l.2010–2037), so their amount is the record's (cast.ts ENERGIZE).
auraScripts["spell_dru_revitalize"] = {
  effectProc: {
    0: (c) => {
      if (!(c.amount(0) > range(unitRng(c.world, c.holder), 0, 99))) return "prevent";
      const target = c.ev.target;
      if (!target) throw new Error(`aura ${c.spell}: Revitalize's proc without an action target`);
      const power = casterState(target)?.powerType;
      if (power === undefined) return "prevent";
      const id = REVITALIZE[power];
      if (id === undefined) return "prevent";
      castTriggered(c.world, c.ev.actor, target, id, c.ev.at, { triggeredBy: c.spell });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_dru_revitalize,
};

/** SPELL_DRUID_REJUVENATION_T10_PROC (D enum); Rejuvenation's SpellIconID 64 (Spell.dbc field 133, read 25 Nov 2026). */
const T10_REJUVENATION = 70691, REJUVENATION_ICON = 64;

// 70664 Item - Druid T10 Restoration 4P Bonus (Rejuvenation) (D l.1859–1899):
// - CheckProc (l.1869–1884): an event spell other than 70691; heal info with a heal above 0; a player actor; in a group, or the action
//   target not the actor (Player::GetGroup: friendly.ts inGroup).
// - HandleProc (l.1886–1892): PreventDefaultAction; the actor casts 70691 with BASE_POINT0 = GetHeal at no target, triggered, with the
//   aura effect.
auraScripts["spell_dru_t10_restoration_4p_bonus_dummy"] = {
  checkProc: (c) => {
    if (!c.ev.spell || c.ev.spell.id === T10_REJUVENATION) return false;
    if (!c.ev.heal) return false;
    if (c.ev.actor.kind !== "player") return false;
    return inGroup(c.world, c.ev.actor) || c.ev.actor !== c.ev.target;
  },
  effectProc: {
    0: (c) => {
      castTriggered(c.world, c.ev.actor, null, T10_REJUVENATION, c.ev.at, { amounts: { 0: c.ev.heal! }, triggeredBy: c.spell });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_dru_t10_restoration_4p_bonus_dummy,
};

// 70691 Rejuvenation (D l.1152–1194): OnObjectAreaTargetSelect of effect 0 (TARGET_UNIT_DEST_AREA_ALLY), its FilterTargets (l.1162–1188):
// - a caster without a group: the caster alone;
// - else, without the explicit target (none: cast at no target), the units in the caster's raid without GetAuraEffect(PERIODIC_HEAL,
//   SPELLFAMILY_DRUID, icon 64, EFFECT_0) (any caster's Rejuvenation, the 4-argument overload UH l.1451), sorted by HealthPctOrderPred,
//   the first; none: FinishCast(SPELL_FAILED_DONT_REPORT) (l.1176–1181).
// Load (l.1157–1160): a player caster (the actor of 70664's CheckProc).
spellScripts["spell_dru_t10_restoration_4p_bonus"] = {
  areaTargets: {
    0: (world, caster, targets) => {
      if (caster.kind !== "player") throw new Error(`${caster.name}: spell_dru_t10_restoration_4p_bonus's Load refuses a caster that is no player`);
      if (!inGroup(world, caster)) return [caster];
      const left = targets.filter((u) => isInRaidWith(caster, u) && auraEffectByIcon(u, PERIODIC_HEAL, FAMILY_DRUID, REJUVENATION_ICON, 0) === undefined);
      if (!left.length) return "finish";
      return [[...left].sort(byHealthPct)[0]!];
    },
  },
  casts: SCRIPT_CASTS.spell_dru_t10_restoration_4p_bonus,
};

// ---- The Balance Druid (manual starter, 11 Dec 2026) ----

/** Eclipse (Lunar) 48518 after Wrath, (Solar) 48517 after Starfire (DRU l.72–73). */
const ECLIPSE_LUNAR = 48518, ECLIPSE_SOLAR = 48517;
/**
 * -48516 Eclipse, the talent (spell_dru_eclipse, DRU l.1490–1560):
 * - CheckProc: a spell of flag [0] 0x1 (Wrath) or 0x4 (Starfire); a player holder; the script's own 30 s cooldown per side (the aura's
 *   members, here the holder's script state) not running; neither Eclipse held; roll_chance_f(the talent's ProcChance × 0.6 for Wrath, × 1 for
 *   Starfire) on the holder's stream;
 * - OnEffectProc of effect 0 (DUMMY), the default prevented: that side's cooldown set to now + 30000, the holder casts the Eclipse at
 *   himself, triggered.
 */
auraScripts["spell_dru_eclipse"] = {
  checkProc: ({ world, holder, spell, ev }) => {
    const s = ev.spell;
    if (!s || holder.kind !== "player") return false;
    const wrath = (s.familyFlags[0] & 1) !== 0, starfire = (s.familyFlags[0] & 4) !== 0;
    if (!wrath && !starfire) return false;
    const state = scriptState(holder);
    if (wrath && (state["eclipse:lunar"] ?? 0) > world.time) return false;
    if (starfire && (state["eclipse:solar"] ?? 0) > world.time) return false;
    if (holder.auras.some((a) => a.spell === ECLIPSE_LUNAR || a.spell === ECLIPSE_SOLAR)) return false;
    const chance = Math.fround(recordOf(spell)!.procChance * (wrath ? Math.fround(0.6) : 1));
    return rollChance(unitRng(world, holder), chance);
  },
  effectProc: {
    0: ({ world, holder, spell, ev }) => {
      const wrath = (ev.spell!.familyFlags[0] & 1) !== 0;
      scriptState(holder)[wrath ? "eclipse:lunar" : "eclipse:solar"] = world.time + 30_000;
      castTriggered(world, holder, holder, wrath ? ECLIPSE_LUNAR : ECLIPSE_SOLAR, ev.at, { triggeredBy: spell });
      return "prevent";
    },
  },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_dru_eclipse,
};

/** The Glyph of Starfire's Moonfire extension 54846 (DRU l.67); T8's Increased Moonfire Duration 38414 and Nature's Splendor 57865 (l.48, l.54). */
const GLYPH_OF_STARFIRE_PROC = 54846, INCREASED_MOONFIRE_DURATION = 38414, NATURES_SPLENDOR = 57865;
// 54845 the Glyph of Starfire (spell_dru_glyph_of_starfire_dummy, DRU l.1838–1857): OnEffectProc of effect 0 (DUMMY), the default prevented: the
// actor casts 54846 at the action target, triggered.
auraScripts["spell_dru_glyph_of_starfire_dummy"] = {
  effectProc: {
    0: ({ world, spell, ev }) => {
      if (ev.target) castTriggered(world, ev.actor, ev.target, GLYPH_OF_STARFIRE_PROC, ev.at, { triggeredBy: spell });
      return "prevent";
    },
  },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_dru_glyph_of_starfire_dummy,
};
// 54846 (spell_dru_glyph_of_starfire, DRU l.555–591): OnEffectHitTarget of effect 0 (SCRIPT_EFFECT): the hit unit's PERIODIC_DAMAGE of the
// druid family with flag [0] 0x2 (Moonfire) from the caster: countMin its max duration, countMax the spell's max duration + 9000 (+ 3000 for
// 38414, + 3000 for Nature's Splendor 57865 held); below it, the duration + 3000 and the max duration countMin + 3000.
spellScripts["spell_dru_glyph_of_starfire"] = {
  effectHitTarget: {
    0: (_world, caster, target) => {
      const aura = target.auras.find((a) => a.source === caster.id && recordOf(a.spell)?.family === 7 && (recordOf(a.spell)!.familyFlags[0] & 0x2) !== 0
        && recordOf(a.spell)!.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.PERIODIC_DAMAGE));
      if (!aura) return;
      if (aura.max === undefined) throw new Error(`aura ${aura.spell} on ${target.name}: not a runner aura (no maximum duration)`);
      const countMin = aura.max;
      let countMax = spellInfo(aura.spell).cast.duration + 9000;
      if (holds(caster, INCREASED_MOONFIRE_DURATION)) countMax += 3000;
      if (holds(caster, NATURES_SPLENDOR)) countMax += 3000;
      if (countMin < countMax) {
        aura.until += 3000;
        aura.max = countMin + 3000;
      }
    },
  },
  casts: SCRIPT_CASTS.spell_dru_glyph_of_starfire,
};

/** The T8 Balance relic (DRU l.99). */
const T8_BALANCE_RELIC = 64950;
// -5570 Insect Swarm (spell_dru_insect_swarm, DRU l.2017–2032): DoEffectCalcAmount of effect 0 (PERIODIC_DAMAGE): + the caster's 64950 effect 0
// amount / GetTotalTicks (integer).
auraScripts["spell_dru_insect_swarm"] = {
  calcAmount: {
    0: (c) => {
      const relic = auraEffectsOf(c.caster).find((e) => e.spell === T8_BALANCE_RELIC && e.i === 0);
      if (!relic) return c.amount;
      if (!c.totalTicks) throw new Error(`aura ${c.spell}: Insect Swarm's relic share without its total ticks`);
      return c.amount + Math.trunc(relic.amount / c.totalTicks);
    },
  },
  casts: SCRIPT_CASTS.spell_dru_insect_swarm,
};
spellScripts["spell_dru_insect_swarm"] = { casts: SCRIPT_CASTS.spell_dru_insect_swarm };

// 48391 Owlkin Frenzy (spell_dru_owlkin_frenzy, DRU l.798–811): DoEffectCalcAmount of effect 2 (PERIODIC_ENERGIZE): CalculatePct(the owner's
// GetCreatePowers(POWER_MANA), amount): the class's base mana (sheet.baseMana), uint32(base × float(amount) / 100).
auraScripts["spell_dru_owlkin_frenzy"] = {
  calcAmount: {
    2: (c) => {
      const base = c.holder.sheet?.baseMana;
      if (base === undefined) throw new Error(`${c.holder.name}: Owlkin Frenzy without the sheet's base mana`);
      return Math.trunc(Math.fround(Math.fround(base * c.amount) / 100));
    },
  },
  casts: SCRIPT_CASTS.spell_dru_owlkin_frenzy,
};
spellScripts["spell_dru_owlkin_frenzy"] = { casts: SCRIPT_CASTS.spell_dru_owlkin_frenzy };

/** CREATURE_TYPE_BEAST's shapeshift forms (FORM_CAT 1, FORM_BEAR 5, FORM_DIREBEAR 8; SpellShapeshiftForm.dbc creature type 1). */
const BEAST_FORMS: ReadonlySet<number> = new Set([1, 5, 8]);
// -50286 Starfall's star selection (spell_dru_starfall_dummy, DRU l.997–1044):
// - OnObjectAreaTargetSelect of effect 0 (TARGET_UNIT_SRC_AREA_ENEMY): the targets out of the caster's line of sight go (the training arena
//   holds nothing between units: none), then RandomResize to 2 (the caster's stream, cast.ts randomResize);
// - OnEffectHitTarget of effect 0 (DUMMY): a caster in an animal form (a beast's creature type) or mounted removes the triggering aura
//   (Starfall's), else, unless UNIT_STATE_CONTROLLED (mods.ts isControlled), casts the effect value (the star) at the hit unit, triggered.
spellScripts["spell_dru_starfall_dummy"] = {
  areaTargets: { 0: (world, caster, targets) => randomResize(world, caster, targets, 2) },
  effectHitTarget: {
    0: (world, caster, target, spell, value, at) => {
      const form = auraEffectsOf(caster).find((e) => e.aura === AURA.MOD_SHAPESHIFT);
      // RemoveAurasDueToSpell(GetTriggeringSpell()->Id) (DRU l.1027–1032): the Starfall aura whose tick cast this.
      if (form && BEAST_FORMS.has(form.misc)) {
        for (const a of caster.auras.filter((x) => recordOf(x.spell)?.effects.some((e) => e.trigger === spell.id))) removeAuraEntry(world, caster, a, "default", at);
        return;
      }
      if (isControlled(caster)) return;
      castTriggered(world, caster, target, value, at);
    },
  },
  casts: SCRIPT_CASTS.spell_dru_starfall_dummy,
};
// -50294 Starfall's splash (spell_dru_starfall_aoe, DRU l.981–994): OnObjectAreaTargetSelect of effect 0 (TARGET_UNIT_DEST_AREA_ENEMY) removes the
// explicit target (the star's).
spellScripts["spell_dru_starfall_aoe"] = {
  areaTargets: { 0: (_world, _caster, targets, _chosen, explicit) => targets.filter((u) => u !== explicit) },
  casts: SCRIPT_CASTS.spell_dru_starfall_aoe,
};

/** The area aura effects (SpellEffectInfo::IsAreaAuraEffect SI l.410–419) and PERSISTENT_AREA_AURA 27. */
const AREA_AURA_EFFECTS: ReadonlySet<number> = new Set([35, 65, 119, 128, 129, 143]);
// 24905 Moonkin Form's passive proc (spell_dru_moonkin_form_passive_proc, DRU l.1270–1288): CheckProc: a spell that is not IsAffectingArea
// (SI l.1015–1023: an effect targeting an area, a PERSISTENT_AREA_AURA or an area aura).
auraScripts["spell_dru_moonkin_form_passive_proc"] = {
  checkProc: ({ ev }) => !!ev.spell && !recordOf(ev.spell.id)!.effects.some((e) => e.effect !== 0 && (isTargetingArea(e) || e.effect === 27 || AREA_AURA_EFFECTS.has(e.effect))),
  casts: SCRIPT_CASTS.spell_dru_moonkin_form_passive_proc,
};

/** Languish 71023 (DRU l.92). */
const LANGUISH = 71023;
// 70723 Item - Druid T10 Balance 4P Bonus (spell_dru_t10_balance_4p_bonus, DRU l.154–181): OnEffectProc of effect 0 (DUMMY), the default
// prevented: no damage → nothing; amount = CalculatePct(int32(damage), the effect's amount) / 71023's GetMaxTicks (int32); the proc target's
// CastDelayedSpellWithPeriodicAmount(the holder, 71023, PERIODIC_DAMAGE, amount) (scripts/delayedPeriodic.ts, as Piercing Shots).
auraScripts["spell_dru_t10_balance_4p_bonus"] = {
  effectProc: {
    0: (c) => {
      if (!c.ev.damage || !c.ev.target) return "prevent";
      const ticks = maxTicks(spellInfo(LANGUISH));
      if (ticks <= 0) throw new Error("Languish 71023 has no ticks");
      const amount = Math.trunc(pctOf(c.ev.damage, c.amount(0)) / ticks);
      castDelayedWithPeriodicAmount(c.world, c.ev.target, c.holder, LANGUISH, amount, c.ev.at);
      return "prevent";
    },
  },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_dru_t10_balance_4p_bonus,
};

// -1079 Rip (spell_dru_rip, DRU l.865–899): DoEffectCalcAmount of effect 0 (PERIODIC_DAMAGE), for a player caster (Load), not recalculated:
// + the combo points × the Idol of Feral Shadows 34241's effect 0, else the Idol of Worship 60774's (GetAuraEffect), + int32(CalculatePct(the
// melee attack power, the combo points)) (the Feral Druid, 11 Dec 2026).
const IDOLS_OF_RIP = [34241, 60774];
auraScripts["spell_dru_rip"] = {
  casts: SCRIPT_CASTS.spell_dru_rip,
  calcAmount: {
    0: (c) => {
      if (c.caster.kind !== "player") return c.amount;
      const cp = comboPointsOf(c.caster);
      let amount = c.amount;
      for (const idol of IDOLS_OF_RIP) {
        const e = auraEffectsOf(c.caster).find((x) => x.spell === idol && x.i === 0);
        if (e) { amount += cp * e.amount; break; }
      }
      return amount + Math.trunc(Math.fround(Math.fround(totalAttackPower(c.caster.sheet!) * cp) / 100));
    },
  },
};

// 52610 Savage Roar (spell_dru_savage_roar and spell_dru_savage_roar_aura, DRU l.934–978; RegisterSpellAndAuraScriptPair l.2137: both under
// the spell script's name):
// - OnCheckCast: SPELL_FAILED_ONLY_SHAPESHIFT outside cat form (the sheet's form 1);
// - AfterEffectApply of effect 1 (DUMMY, HANDLE_REAL): the holder casts 62071 (+damage done) at itself, triggered, by this aura's caster;
// - AfterEffectRemove of effect 1: RemoveAurasDueToSpell(62071) (every caster's).
const SAVAGE_ROAR_BUFF = 62071;
spellScripts.spell_dru_savage_roar = {
  casts: SCRIPT_CASTS.spell_dru_savage_roar,
  checkCast: (_world, caster) => caster.sheet?.form === 1 ? null : { refusal: "shapeshift", result: "SPELL_FAILED_ONLY_SHAPESHIFT" },
};
auraScripts.spell_dru_savage_roar = {
  casts: SCRIPT_CASTS.spell_dru_savage_roar,
  afterApply: { 1: (world, holder, aura, at) => { castTriggered(world, holder, holder, SAVAGE_ROAR_BUFF, at, { triggeredBy: aura.spell, originalCaster: aura.source }); } },
  afterRemove: { 1: (world, holder, _aura, _mode, at) => {
    for (const held of holder.auras.filter((a) => a.spell === SAVAGE_ROAR_BUFF)) removeAuraEntry(world, holder, held, "default", at);
  } },
};

// -5217 Tiger's Fury (spell_dru_tiger_s_fury, DRU l.1118–1132): AfterHit: with King of the Jungle (GetAuraEffectOfRankedSpell 48492, effect 1)
// the hit unit casts 51178 at itself with that amount as base point 0, triggered.
const KING_OF_THE_JUNGLE = 48492, TIGERS_FURY_ENERGIZE = 51178;
spellScripts.spell_dru_tiger_s_fury = {
  casts: SCRIPT_CASTS.spell_dru_tiger_s_fury,
  afterHit: (world, _caster, target, _spell, _ctx, at) => {
    const king = auraEffectsOf(target).find((e) => e.i === 1 && firstRankOf(e.spell) === KING_OF_THE_JUNGLE);
    if (king) castTriggered(world, target, target, TIGERS_FURY_ENERGIZE, at, { amounts: { 0: king.amount } });
  },
};

// 5229 Enrage (spell_dru_enrage, DRU l.498–553): AfterEffectApply of effect 0 (PERIODIC_ENERGIZE, HANDLE_REAL): with King of the Jungle
// (GetAuraEffectOfRankedSpell 48492, effect 0) the holder casts 51185 at itself with that amount as base point 0, triggered; with the T10
// Feral 4P bonus 70726 it casts 70725. Then RecalculateBaseArmor: the bear form passive's armour (spell_dru_bear_form_passive's −48 / −59
// while Enrage is held) is the sheet's, made again by held.ts (SCRIPT_HELD). AfterEffectRemove: 51185 and 70725 go.
const ENRAGE_MOD_DAMAGE = 51185, ENRAGED_DEFENSE = 70725, T10_FERAL_4P = 70726;
auraScripts.spell_dru_enrage = {
  casts: SCRIPT_CASTS.spell_dru_enrage,
  afterApply: {
    0: (world, holder, _aura, at) => {
      const king = auraEffectsOf(holder).find((e) => e.i === 0 && firstRankOf(e.spell) === KING_OF_THE_JUNGLE);
      if (king) castTriggered(world, holder, holder, ENRAGE_MOD_DAMAGE, at, { amounts: { 0: king.amount } });
      if (holds(holder, T10_FERAL_4P)) castTriggered(world, holder, holder, ENRAGED_DEFENSE, at);
    },
  },
  afterRemove: {
    0: (world, holder, _aura, _mode, at) => {
      for (const held of holder.auras.filter((a) => a.spell === ENRAGE_MOD_DAMAGE || a.spell === ENRAGED_DEFENSE)) removeAuraEntry(world, holder, held, "default", at);
    },
  },
};

// 22842 Frenzied Regeneration (spell_dru_frenzied_regeneration, DRU l.1984–2014): OnEffectPeriodic of effect 0 (PERIODIC_DUMMY): a holder
// whose power is rage and who has some: mod = min(rage, 100) (rage ×10); regen = CalculatePct(GetMaxHealth(), points × mod / 100.f) with
// points = Effects[EFFECT_1].CalcValue(target): uint32(max health × that / 100) in float; she casts 22845 at herself with it as base point
// 0, triggered, by this aura; then SetPower(POWER_RAGE, rage − mod).
const FRENZIED_REGENERATION_HEAL = 22845;
auraScripts.spell_dru_frenzied_regeneration = {
  casts: SCRIPT_CASTS.spell_dru_frenzied_regeneration,
  effectPeriodic: {
    0: (c) => {
      const target = c.holder;
      if (casterState(target)?.powerType !== POWER.RAGE) return;
      const rage = target.power ?? 0;
      if (!rage) return;
      const mod = Math.min(rage, 100);
      const points = calcValue(target, { ...recordOf(c.spell)!, id: c.spell }, 1, unitRng(c.world, target));
      const regen = Math.trunc(Math.fround(Math.fround(target.maxHp * Math.fround(Math.fround(points * mod) / 100)) / 100));
      castTriggered(c.world, target, target, FRENZIED_REGENERATION_HEAL, c.at, { amounts: { 0: regen }, triggeredBy: c.spell });
      target.power = rage - mod;
    },
  },
};

// 61336 Survival Instincts (spell_dru_survival_instincts and its aura, a pair, DRU l.1047–1092): CheckCast: out of a feral form (IsInFeralForm:
// cat, bear, dire bear) SPELL_FAILED_ONLY_SHAPESHIFT. AfterEffectApply of effect 0 (DUMMY): the holder casts 50322 at herself with
// CountPctFromMaxHealth(the effect's amount) as base point 0, triggered; AfterEffectRemove: 50322 goes.
const SURVIVAL_INSTINCTS_HEALTH = 50322;
const inFeralForm = (unit: Unit) => { const form = unit.sheet?.form ?? 0; return form === 1 || form === 5 || form === 8; };
spellScripts.spell_dru_survival_instincts = {
  casts: SCRIPT_CASTS.spell_dru_survival_instincts,
  checkCast: (_world, caster) => inFeralForm(caster) ? null : { refusal: "shapeshift", result: "SPELL_FAILED_ONLY_SHAPESHIFT" },
};
auraScripts.spell_dru_survival_instincts = {
  casts: SCRIPT_CASTS.spell_dru_survival_instincts,
  afterApply: {
    0: (world, holder, aura, at) => {
      const amount = aura.amounts?.[0];
      if (amount === undefined) throw new Error(`aura ${aura.spell}: no amount of effect 0`);
      castTriggered(world, holder, holder, SURVIVAL_INSTINCTS_HEALTH, at, { amounts: { 0: pctOfMaxHealth(holder, amount) } });
    },
  },
  afterRemove: {
    0: (world, holder, _aura, _mode, at) => {
      for (const held of holder.auras.filter((a) => a.spell === SURVIVAL_INSTINCTS_HEALTH)) removeAuraEntry(world, holder, held, "default", at);
    },
  },
};

// 62606 Savage Defense (spell_dru_savage_defense, DRU l.902–931): Load: absorbPct = Effects[EFFECT_0].CalcValue(GetCaster()) (the holder,
// its own proc); CalculateAmount of effect 0 (SCHOOL_ABSORB): unlimited (−1); OnEffectAbsorb: CalculatePct(GetTotalAttackPowerValue(BASE),
// absorbPct), a uint32, and SetAmount(0): the aura counts its amount from then on, so one absorb ends it (CalcAbsorbResist U l.2474–2482).
auraScripts.spell_dru_savage_defense = {
  casts: SCRIPT_CASTS.spell_dru_savage_defense,
  calcAmount: { 0: () => -1 },
  absorb: {
    0: (c) => {
      const absorbPct = calcValue(c.holder, { ...recordOf(c.spell)!, id: c.spell }, 0, unitRng(c.world, c.holder));
      if (!c.holder.sheet) throw new Error(`aura ${c.spell}: its holder has no sheet`);
      const absorb = Math.trunc(Math.fround(Math.fround(Math.fround(totalAttackPower(c.holder.sheet)) * absorbPct) / 100));
      if (c.held) c.held.amounts = { ...(c.held.amounts ?? {}), 0: 0 };
      return absorb;
    },
  },
};

// 50334 Berserk (spell_dru_berserk, DRU l.1239–1267): AfterCast, a player caster: Tiger's Fury's every rank goes from her
// (RemoveAurasDueToSpell), and Mangle (Bear)'s cooldowns end (RemoveSpellCooldown; the list's sixth entry is 0).
const TIGERS_FURY_RANKS = [5217, 6793, 9845, 9846, 50212, 50213], MANGLE_BEAR_RANKS = [33878, 33986, 33987, 48563, 48564];
spellScripts.spell_dru_berserk = {
  casts: SCRIPT_CASTS.spell_dru_berserk,
  afterCast: (world, caster, _spell, _targets, at) => {
    if (caster.kind !== "player") return;
    for (const held of caster.auras.filter((a) => TIGERS_FURY_RANKS.includes(a.spell))) removeAuraEntry(world, caster, held, "default", at);
    const state = casterState(caster);
    if (state) for (const id of MANGLE_BEAR_RANKS) delete state.cooldowns[id];
  },
};

// -17002 Feral Swiftness, and Cat Form 5487 … (spell_dru_feral_swiftness, DRU l.209–231; on -17002, 5487 and 9634): AfterEffectApply of effect 0
// (any aura, HANDLE_REAL): a player holder with the talent's rank 1 17002 casts 24867 at itself, with rank 2 24866 casts 24864, triggered, by
// the aura's caster; AfterEffectRemove: both passives go. On the talent itself and the bear forms; a sheet's passive auras are applied whole by
// the sheet: the cast passive is the sheet's (specs.ts SCRIPT_TRIGGERS), and this hook a check only.
const FERAL_SWIFTNESS = [[17002, 24867], [24866, 24864]] as const;
auraScripts.spell_dru_feral_swiftness = {
  casts: SCRIPT_CASTS.spell_dru_feral_swiftness,
  afterApply: { 0: (world, holder, aura, at) => {
    if (holder.kind !== "player") return;
    const rank = FERAL_SWIFTNESS.find(([talent]) => holds(holder, talent));
    if (rank) castTriggered(world, holder, holder, rank[1], at, { triggeredBy: aura.spell, originalCaster: aura.source });
  } },
  afterRemove: { 0: (world, holder, _aura, _mode, at) => {
    for (const held of holder.auras.filter((a) => a.spell === 24867 || a.spell === 24864)) removeAuraEntry(world, holder, held, "default", at);
  } },
};

// -16972 Predatory Strikes (spell_dru_predatory_strikes, DRU l.814–829): After apply and remove, UpdateAttackPowerAndDamage; the sheet reads
// its dummy effects in the attack power (sheet.ts: SpellIconID 1563), so no hook.
auraScripts.spell_dru_predatory_strikes = { casts: SCRIPT_CASTS.spell_dru_predatory_strikes };

// 1178 Bear Form (Passive), 9635 Dire Bear Form (Passive) (spell_dru_bear_form_passive, DRU l.112–151): DoEffectCalcAmount of effect 0
// (MOD_BASE_RESISTANCE_PCT): −48 / −59 while Enrage 5229 is held without the T10 Feral 4P bonus. A sheet passive: sheet.ts takes it off with
// Enrage in the held input (held.ts SCRIPT_HELD), so no hook.
auraScripts.spell_dru_bear_form_passive = { casts: SCRIPT_CASTS.spell_dru_bear_form_passive };

// 54815 Glyph of Shred (spell_dru_glyph_of_shred, DRU l.1791–1835): OnEffectProc of effect 0 (DUMMY), PreventDefaultAction: the action
// target's PERIODIC_DAMAGE of the druid family with flag [0] 0x00800000 (Rip) from the actor: countMin its max duration, countMax the spell's
// max duration + 3 × the glyph's amount s (+ 4 s with the Glyph of Rip 54818, + 4 s with the T7 bonus 60141); below it the duration + the
// amount s and the max duration countMin + the amount s.
const GLYPH_OF_RIP = 54818, RIP_T7_BONUS = 60141;
auraScripts.spell_dru_glyph_of_shred = {
  casts: SCRIPT_CASTS.spell_dru_glyph_of_shred,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const caster = c.ev.actor, target = c.ev.target;
      if (!target) return;
      const rip = target.auras.find((a) => a.source === caster.id && recordOf(a.spell)?.family === 7 && (recordOf(a.spell)!.familyFlags[0] & 0x00800000) !== 0
        && recordOf(a.spell)!.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.PERIODIC_DAMAGE));
      if (!rip) return;
      if (rip.max === undefined) throw new Error(`aura ${rip.spell} on ${target.name}: not a runner aura (no maximum duration)`);
      const amount = c.amount(0);
      const countMin = rip.max;
      let countMax = spellInfo(rip.spell).cast.duration + 3 * amount * 1000;
      if (holds(caster, GLYPH_OF_RIP)) countMax += 4000;
      if (holds(caster, RIP_T7_BONUS)) countMax += 4000;
      if (countMin < countMax) {
        rip.until += amount * 1000;
        rip.max = countMin + amount * 1000;
      }
    },
  },
};

// 24932 Leader of the Pack (spell_dru_leader_of_the_pack, DRU l.1414–1453): OnEffectProc of effect 1 (DUMMY), PreventDefaultAction: with an
// amount above 0 (Improved Leader of the Pack's) and no cooldown of 34299 on a player holder (HasSpellCooldown), the holder casts 34299 at
// itself with CountPctFromMaxHealth(the amount) as base point 0, triggered; a player's 6 s cooldown of 34299 (AddSpellCooldown); for its
// own aura (the caster the holder) also 68285 with CalculatePct(its maximum mana, 2 × the amount): EffectEnergize gives a cat nothing (her
// power type is energy, HasActivePowerType P l.2780–2786).
const LOTP_HEAL = 34299, LOTP_MANA = 68285;
/** The holder's cooldown of 34299, its end (Unit.ai: part of the world, so a restored run has it, 26 Dec 2026). */
const lotpCooldown = (holder: Unit): number => (holder.ai.lotpCooldown as number | undefined) ?? -Infinity;
auraScripts.spell_dru_leader_of_the_pack = {
  casts: SCRIPT_CASTS.spell_dru_leader_of_the_pack,
  prevents: [1],
  effectProc: {
    1: (c) => {
      const holder = c.holder, amount = c.amount(1), at = c.ev.at;
      if (amount <= 0) return;
      if (holder.kind === "player" && lotpCooldown(holder) > at) return;
      castTriggered(c.world, holder, holder, LOTP_HEAL, at, { amounts: { 0: pctOfMaxHealth(holder, amount) }, triggeredBy: c.spell });
      if (holder.kind === "player") holder.ai.lotpCooldown = at + 6000;
      if ((c.held?.source ?? holder.id) === holder.id)
        castTriggered(c.world, holder, holder, LOTP_MANA, at, { amounts: { 0: pctOf(holder.sheet?.maxMana ?? 0, amount * 2) }, triggeredBy: c.spell });
    },
  },
};

/**
 * spell_dru_treant_scaling (DRU l.374–449; 35669–35672, the treant's InitStatsForLevel auras, PET l.1309–1324): its DoEffectCalcAmount hooks
 * are character/petSheet.ts treantScaling (the sheet's passive amounts); no CalcPeriodic.
 */
auraScripts["spell_dru_treant_scaling"] = { casts: SCRIPT_CASTS.spell_dru_treant_scaling };

/**
 * spell_dru_brambles_treant (DRU l.292–325; Brambles 50419, the treant's creature_template_addon aura):
 * - DoEffectCalcAmount of effect 0 (MOD_DAMAGE_PERCENT_DONE, l.310–318): the summoner's ApplySpellMod(Barkskin 22812, SPELLMOD_CHANCE_OF_SUCCESS)
 *   on the DBC amount (0);
 * - DoCheckProc (l.296–308): with the owner's own Barkskin up, roll_chance_i of the same mod on 0; else no proc (effect 1's PROC_TRIGGER_SPELL
 *   50411, the daze).
 * Without the Brambles talent (no premade has it) the mod is 0: no bonus and no proc (roll_chance_i(0) never passes; the roll is not drawn
 * [I]). A mod above 0 (the talent's daze and damage) is not built: an error.
 */
const BARKSKIN = 22812;
const barkskinChance = (owner: Unit): number => {
  const amount = Math.trunc(applyModF(owner, spellInfo(BARKSKIN), OP.CHANCE_OF_SUCCESS, 0));
  if (amount !== 0) throw new Error(`${owner.name}: Brambles' treant part (DRU l.292–325: the damage bonus and the daze 50411) is not built`);
  return amount;
};
auraScripts["spell_dru_brambles_treant"] = {
  casts: SCRIPT_CASTS.spell_dru_brambles_treant,
  calcAmount: {
    0: (c) => {
      const owner = c.holder.owner === undefined ? undefined : c.world.units[c.holder.owner];
      return owner ? c.amount + barkskinChance(owner) : c.amount;
    },
  },
  checkProc: (c) => {
    const owner = c.holder.owner === undefined ? undefined : c.world.units[c.holder.owner];
    if (!owner || owner.kind !== "player") return false;
    if (!owner.auras.some((a) => a.spell === BARKSKIN && a.source === owner.id)) return false;
    return barkskinChance(owner) > 0;
  },
};

// -61391 Typhoon (spell_dru_typhoon DRU l.1134–1150): OnEffectHitTarget on effect 0 (KNOCK_BACK): the Glyph of Typhoon 62135 prevents the
// knockback; without it the default effect runs (cast.ts KNOCK_BACK).
const GLYPH_OF_TYPHOON = 62135;
spellScripts["spell_dru_typhoon"] = {
  casts: SCRIPT_CASTS.spell_dru_typhoon,
  effectHitTarget: { 0: (_world, caster) => (holds(caster, GLYPH_OF_TYPHOON) ? "prevent" : undefined) },
};
