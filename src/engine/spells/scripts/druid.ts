// The Restoration Druid's AzerothCore scripts (stage S3a), from .pb-build/src/server/scripts/Spells/spell_druid.cpp (D; enum
// DruidSpells l.31–105), registered by their spell_script_names names into hooks.ts. Each cites its class and lines.

import { auraScripts, spellScripts } from "../hooks.ts";
import { castTriggered } from "../cast.ts";
import { removeAuraEntry } from "../../combat.ts";
import { ATTR, AURA_EFFECTS, EFFECT, hasAttr, recordOf, spellInfo } from "../data.ts";
import { directDamage, noInitialThreat } from "../threat.ts";
import { PROC } from "../procs.ts";
import { calcValue } from "../damage.ts";
import { range, unitRng } from "../../rng.ts";
import { healingDone, healingTaken } from "../heal.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { auraEffectByIcon, byHealthPct, holds, pctOf } from "./common.ts";
import { addPct, AURA, auraEffectsOf } from "../mods.ts";
import type { Aura } from "../../types.ts";
import { inGroup, isInRaidWith } from "../friendly.ts";
import { casterState } from "../state.ts";
import { POWER } from "../data.ts";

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

// 69366 Moonkin Form (Passive) (D l.764–795), a sheet passive of the Balance druid (a model member, Yegos): its SCHOOL_ABSORB effect 0 is
// unlimited (CalculateAmount l.778–782: amount = −1), and its OnEffectAbsorb (l.784–789) absorbs CalculatePct(damage, absorbPct) only while
// the holder is stunned (UNIT_FLAG_STUNNED and an aura of MECHANIC_STUN); otherwise nothing. S7c1: a runner priest's Power Word: Shield on
// the model makes absorb.ts read the model's passives (absorbersOf), and this one threw as "a passive absorb that counts its amount".
// A stun on a player is not built (auras.ts applyAura throws at a landing MOD_STUN), so a holder with a MOD_STUN effect is an error here.
auraScripts["spell_dru_moonkin_form_passive"] = {
  casts: SCRIPT_CASTS.spell_dru_moonkin_form_passive,
  calcAmount: { 0: () => -1 },
  absorb: {
    0: (c, absorb) => {
      if (auraEffectsOf(c.holder).some((e) => e.aura === AURA_MOD_STUN)) throw new Error(`aura ${c.spell}: ${c.holder.name} is stunned; Moonkin Form's stunned absorb (D l.784–789, HasAuraWithMechanic) is not built`);
      return absorb;
    },
  },
};
/** SPELL_DRUID_BALANCE_T10_BONUS, its proc (D l.90–91); SPELL_ICON_REVITALIZE (D l.108); SPELLFAMILY_DRUID 7; SPELL_EFFECT_CREATE_ITEM 24. */
const BALANCE_T10_BONUS = 70718, ICON_REVITALIZE = 2862, FAMILY_DRUID = 7, CREATE_ITEM = 24;
/** SPELL_ATTR0_ON_NEXT_SWING_NO_DAMAGE 0x4 and SPELL_ATTR0_ON_NEXT_SWING 0x400 (SharedDefines.h l.372, l.380). */
const ON_NEXT_SWING_NO_DAMAGE = { ex: 0, bit: 0x4 }, ON_NEXT_SWING = { ex: 0, bit: 0x400 };

// 16864 Omen of Clarity (D l.233–289):
// - CheckProc (l.243–275): no spell: true; a passive spell, one with CREATE_ITEM or ENERGIZE: false; at DONE_SPELL_MELEE_DMG_CLASS only a
//   next-swing spell; a spell with neither SPELL_ATTR0_CU_DIRECT_DAMAGE nor _NO_INITIAL_THREAT (HasAttribute of the two: either) only a
//   druid spell without MOD_SHAPESHIFT; else not Revitalize's icon.
// - HandleProc of effect 0 (l.277–282), without PreventDefaultAction: the default PROC_TRIGGER_SPELL casts Clearcasting 16870; with the
//   Balance T10 bonus 70718 also 70721 (the premade holds none: an error where held).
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
      if (holds(c.holder, BALANCE_T10_BONUS)) throw new Error(`${c.holder.name}: the Balance T10 bonus's 70721 (D l.280–281) is not built`);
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
// - Rage and energy: no runner unit has them (runner.ts checkKit's "Not in S3"): an error.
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
      if (id === 48541 || id === 48540) throw new Error(`${target.name}: Revitalize's ${id} (rage or energy) is not built (runner.ts checkKit's "Not in S3")`);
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
