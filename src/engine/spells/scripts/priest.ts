// The priest's AzerothCore scripts, from .pb-build/src/server/scripts/Spells/spell_priest.cpp (PRI), registered by their
// spell_script_names names into hooks.ts: the Discipline Priest's on the runner (stage S7a,
// docs/superpowers/plans/2026-12-06-disc-priest-s7a1.md; spec docs/superpowers/specs/2026-12-06-disc-priest-s7-design.md).

import type { Unit, World } from "../../types.ts";
import { auraScripts, spellScripts } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { auraEffectAmountByIcon, byHealthPct, holds, removeMovementImpairingAuras } from "./common.ts";
import { AURA_EFFECTS, chainOf, plainValue, POWER, rankOf, recordOf, spellInfo, type SpellInfo } from "../data.ts";
import { auraDurations, recalculateEffect, refreshDuration } from "../auras.ts";
import { casterState } from "../state.ts";
import { isEnemyOf, isInRaidWith } from "../friendly.ts";
import { hasInArc } from "../meleeTable.ts";
import { addPct, applyModF, AURA, auraEffectsOf, heldAmount, OP } from "../mods.ts";
import { healingPowerOf, healingTaken, levelPenalty, pctOfMaxHealth } from "../heal.ts";
import { calcValue, effectValue } from "../damage.ts";
import { castTriggered } from "../cast.ts";
import { removeAuraEntry } from "../../combat.ts";
import { range, unitRng } from "../../rng.ts";

const f = Math.fround;

/** PRIEST_ICON_ID_BORROWED_TIME (PRI enum): Borrowed Time 52800's icon, read through its effect 1 DUMMY. */
const ICON_BORROWED_TIME = 2899;
/** SPELL_PRIEST_REFLECTIVE_SHIELD_R1 (PRI enum) and its rank 2 (the talent's chain, Talent.dbc). */
const REFLECTIVE_SHIELD_RANKS = [33201, 33202] as const;
/** SPELLFAMILY_PRIEST (SharedDefines.h). */
const FAMILY_PRIEST = 6;
/** PRIEST_ICON_ID_EMPOWERED_RENEW_TALENT (PRI enum): Empowered Renew's icon, read through its effect 1 DUMMY. */
const ICON_EMPOWERED_RENEW = 3021;
/** SPELL_PRIEST_BLESSED_HEALING (PRI enum): the T10 2P's HoT; its GetMaxTicks, 9 s over 3 s (Spell.dbc read 6 Dec 2026). */
const BLESSED_HEALING = 70772, BLESSED_HEALING_TICKS = 3;
/** SPELL_PRIEST_DIVINE_AEGIS (PRI enum): the absorb; its cap is the target's level × 125 (PRI l.227). */
const DIVINE_AEGIS = 47753, DIVINE_AEGIS_CAP_PER_LEVEL = 125;
/** SPELL_AURA_MOD_HEALING_DONE_PERCENT 136 (SAD). */
const MOD_HEALING_DONE_PERCENT = 136;

/**
 * CalculateSpellAmount (PRI l.660–699), Power Word: Shield's amount from `amount` (its effect 0's CalcValue: the base already holds Improved
 * PW:S and the T10 4P through ApplyEffectModifiers, the comment at l.672–673), for the effect `i` (aurEff->GetEffIndex()):
 * - bonus = 0.8068f, + CalculatePct(1.0f, Borrowed Time's amount) from the caster's DUMMY of the priest family at icon 2899, effect 1
 *   (GetDummyAuraEffect, l.666–668: the talent 52800's own 40, so always on with the talent);
 * - × SpellBaseHealingBonusDone of the school (l.670: heal.ts healingPowerOf);
 * - ApplyEffectModifiers on the bonus only (l.674: ALL_EFFECTS, then EFFECT1 for effect 0; U l.11396–11414);
 * - × CalculateLevelPenalty (l.675);
 * - amount += int32(bonus) (l.677);
 * - AddPct of Twin Disciplines: the caster's own ADD_PCT_MODIFIER aura of the priest family whose family flags hold 0x400000 (GetAuraEffect by
 *   the aura spell's flags, l.680–681; 52803's own flags are [0x400000, 0, 0]);
 * - AddPct of the largest positive MOD_HEALING_DONE_PERCENT (GetMaxPositiveAuraModifier, l.683–685: Focused Power's 4);
 * - the arena and battleground dampening (l.687–696) are never held here.
 */
export function powerWordShieldAmount(caster: Unit, amount: number, spell: SpellInfo, i: number): number {
  let bonus = f(0.8068);
  const borrowed = auraEffectAmountByIcon(caster, AURA.DUMMY, FAMILY_PRIEST, ICON_BORROWED_TIME, 1);
  if (borrowed) bonus = f(bonus + f(f(1 * borrowed.amount) / 100));
  bonus = f(bonus * healingPowerOf(caster, spell));
  bonus = applyModF(caster, spell, [OP.EFFECT1, OP.EFFECT2, OP.EFFECT3][i]!, applyModF(caster, spell, OP.ALL_EFFECTS, bonus));
  bonus = f(bonus * levelPenalty(caster, spell));
  let out = amount + Math.trunc(bonus);
  const views = auraEffectsOf(caster);
  const twin = views.find((e) => e.aura === AURA.ADD_PCT_MODIFIER && e.family === FAMILY_PRIEST && e.source === caster.id && (recordOf(e.spell)!.familyFlags[0] & 0x400000) !== 0);
  if (twin) out = addPct(out, twin.amount, true);
  const healModifier = views.filter((e) => e.aura === MOD_HEALING_DONE_PERCENT && e.amount > 0).reduce((m, e) => Math.max(m, e.amount), 0);
  if (healModifier) out = addPct(out, healModifier, true);
  return out;
}

// -17 Power Word: Shield, the AuraScript (spell_pri_power_word_shield_aura, PRI l.701–738), registered under the spell script's name
// (RegisterSpellAndAuraScriptPair, PRI l.1444):
// - CalculateAmount, DoEffectCalcAmount of effect 0 (SCHOOL_ABSORB), with a caster: CalculateSpellAmount (above);
// - ReflectDamage, AfterEffectAbsorb of effect 0 (l.717–732): nothing for damage from the holder itself; else the holder's (GetUnitOwner)
//   Reflective Shield rank (GetAuraEffectOfRankedSpell 33201) reflects a share. No unit of the raid takes the talent (Stalorent's premade
//   lacks it): a holder with it is an error.
auraScripts["spell_pri_power_word_shield"] = {
  calcAmount: { 0: (c) => powerWordShieldAmount(c.caster, c.amount, spellInfo(c.spell), c.i) },
  afterAbsorb: {
    0: (c) => {
      if (c.attacker === c.holder) return;
      const rank = REFLECTIVE_SHIELD_RANKS.find((id) => holds(c.holder, id));
      if (rank !== undefined) throw new Error(`${c.holder.name}: Reflective Shield ${rank} (PRI l.722–731) is not built`);
    },
  },
  casts: SCRIPT_CASTS.spell_pri_power_word_shield,
};

// -17 Power Word: Shield, the SpellScript (spell_pri_power_word_shield, PRI l.740–768): CheckCast (l.744–760):
// - no explicit target: SPELL_FAILED_BAD_TARGETS ("target");
// - the target's SCHOOL_ABSORB effect 0 of an aura of PW:S's family and icon (GetAuraEffect by family and icon, any caster: the first in
//   the holder's order) whose amount (counted down as it absorbs: absorb.ts) is above the new one, CalculateSpellAmount of Effects[0]'s
//   CalcValue(caster) (effect 0's index): SPELL_FAILED_AURA_BOUNCED ("aura"; equal does not bounce).
spellScripts["spell_pri_power_word_shield"] = {
  checkCast: (world, caster, explicit, spell) => {
    if (!explicit) return "target";
    const icon = recordOf(spell.id)!.icon;
    for (const a of explicit.auras) {
      const r = recordOf(a.spell);
      if (!r || r.family !== spell.family || r.icon !== icon) continue;
      const e = r.effects.find((x) => x.i === 0 && x.aura === AURA.SCHOOL_ABSORB);
      if (!e) continue;
      const e0 = spell.effects.find((x) => x.i === 0)!;
      const fresh = powerWordShieldAmount(caster, effectValue(caster, spell, e0, unitRng(world, caster)), spell, 0);
      return heldAmount(a, e) > fresh ? "aura" : null;
    }
    return null;
  },
  checkCastResults: { aura: "SPELL_FAILED_AURA_BOUNCED" },
  casts: SCRIPT_CASTS.spell_pri_power_word_shield,
};

/** SPELL_PRIEST_EMPOWERED_RENEW (PRI enum l.34): the instant heal of the Empowered Renew branch. */
const EMPOWERED_RENEW_HEAL = 63544;

/**
 * spell_pri_renew's HandleApplyEffect (PRI l.833–846), OnEffectApply of effect 0 (PERIODIC_HEAL) with AURA_EFFECT_HANDLE_REAL_OR_REAPPLY_MASK,
 * so at the first apply and at every refresh (afterApply and afterReapply): Load wants a player caster (l.823–826). With the caster's Empowered
 * Renew (GetDummyAuraEffect(SPELLFAMILY_PRIEST, 3021, EFFECT_1): the talent 63543's 15 on the Holy premade):
 * - heal = GetEffect(EFFECT_0)->GetAmount(): the effect's amount after SpellHealingBonusDone at the apply (SAE l.565–568; held.periodic.amount);
 * - heal = the target's SpellHealingBonusTaken(caster, Renew, heal, DOT) (heal.ts healingTaken);
 * - basepoints0 = the talent's amount × GetTotalTicks() × int32(heal) / 100, in int32 (truncated);
 * - the caster casts 63544 at the target, triggered, with that base point and Renew's aura effect.
 */
function empoweredRenew(world: World, holder: Unit, aura: { source: number; spell: number; periodic?: { amount: number; effect: number; total?: number } }, at: number): void {
  const caster = world.units[aura.source];
  if (!caster || caster.kind !== "player") return;
  const empowered = auraEffectAmountByIcon(caster, AURA.DUMMY, FAMILY_PRIEST, ICON_EMPOWERED_RENEW, 1);
  if (!empowered) return;
  const p = aura.periodic;
  if (!p || p.effect !== 0 || p.total === undefined) throw new Error(`Renew ${aura.spell} on ${holder.name}: its effect 0's amount and total ticks (spell_pri_renew, PRI l.838–842) are not known`);
  const heal = healingTaken(caster, holder, spellInfo(aura.spell), p.amount, { kind: "dot" });
  const bp = Math.trunc((empowered.amount * p.total * heal) / 100);
  castTriggered(world, caster, holder, EMPOWERED_RENEW_HEAL, at, { amounts: { 0: bp }, triggeredBy: aura.spell });
}
// -139 Renew (spell_pri_renew, PRI l.819–854): Empowered Renew (the Holy Priest, 17 Dec 2026).
auraScripts["spell_pri_renew"] = {
  afterApply: { 0: (world, holder, aura, at) => empoweredRenew(world, holder, aura, at) },
  afterReapply: { 0: (world, holder, aura, at) => empoweredRenew(world, holder, aura, at) },
  casts: SCRIPT_CASTS.spell_pri_renew,
};

/** SPELL_PRIEST_GLYPH_OF_CIRCLE_OF_HEALING (PRI enum l.35). */
const GLYPH_OF_CIRCLE_OF_HEALING = 55675;
// -34861 Circle of Healing (spell_pri_circle_of_healing, PRI l.172–199; the Holy Priest, 17 Dec 2026): OnObjectAreaTargetSelect of effect 0
// (TARGET_UNIT_DEST_AREA_ALLY): RaidCheck(GetCaster(), false) removes those not in the caster's raid (GN l.1750–1762: IsInRaidWith); with
// more than 5 left (6 when the caster holds the Glyph of Circle of Healing 55675), HealthPctOrderPred ascending (std::list::sort, stable),
// then resize.
spellScripts["spell_pri_circle_of_healing"] = {
  casts: SCRIPT_CASTS.spell_pri_circle_of_healing,
  areaTargets: {
    0: (_world, caster, targets) => {
      const kept = targets.filter((u) => isInRaidWith(u, caster));
      const max = holds(caster, GLYPH_OF_CIRCLE_OF_HEALING) ? 6 : 5;
      return kept.length > max ? [...kept].sort(byHealthPct).slice(0, max) : kept;
    },
  },
};

/** SPELL_PRIEST_GUARDIAN_SPIRIT_HEAL (PRI enum l.38). */
const GUARDIAN_SPIRIT_HEAL = 48153;
// 47788 Guardian Spirit (spell_pri_guardian_spirit, PRI l.293–335; the Holy Priest, 17 Dec 2026):
// - Load (l.304–308): healPct = Effects[EFFECT_1].CalcValue() (no caster: the record's value, 50);
// - CalculateAmount of effect 1 (SCHOOL_ABSORB): −1, unlimited (l.310–314);
// - Absorb of effect 1 (l.316–327): a hit below the holder's health absorbs nothing more (the unlimited default, 0); a killing one: the aura
//   goes (Remove, AURA_REMOVE_BY_ENEMY_SPELL), the holder casts 48153 at itself, triggered, with CountPctFromMaxHealth(healPct), and the
//   whole damage is absorbed.
auraScripts["spell_pri_guardian_spirit"] = {
  calcAmount: { 1: () => -1 },
  absorb: {
    1: (c, absorb) => {
      const target = c.holder;
      if (c.damage < target.hp) return absorb;
      const heal = pctOfMaxHealth(target, plainValue(c.spell, 1));
      if (c.held) removeAuraEntry(c.world, target, c.held, "enemySpell", c.at);
      castTriggered(c.world, target, target, GUARDIAN_SPIRIT_HEAL, c.at, { amounts: { 0: heal } });
      return c.damage;
    },
  },
  casts: SCRIPT_CASTS.spell_pri_guardian_spirit,
};

// 70770 Item - Priest T10 Healer 2P Bonus (spell_pri_t10_heal_2p_bonus, PRI l.1337–1374):
// - CheckProc: a heal info with a heal above 0 (l.1346–1350);
// - HandleProc of effect 0 (DUMMY), PreventDefaultAction: amount = CalculatePct(int32(GetHeal()), the effect's amount) (a float pct,
//   truncated), / 70772's GetMaxTicks (3), cast by the actor at the action target, triggered, with that base point (l.1352–1365).
auraScripts["spell_pri_t10_heal_2p_bonus"] = {
  checkProc: (c) => (c.ev.heal ?? 0) > 0,
  effectProc: {
    0: (c) => {
      const heal = c.ev.heal!;
      let amount = Math.trunc(f(f(heal * f(c.amount(0))) / 100));
      amount = Math.trunc(amount / BLESSED_HEALING_TICKS);
      castTriggered(c.world, c.ev.actor, c.ev.target, BLESSED_HEALING, c.ev.at, { amounts: { 0: amount }, triggeredBy: c.spell });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pri_t10_heal_2p_bonus,
};

// -47509 Divine Aegis (spell_pri_divine_aegis, PRI l.202–237) on the talent 47515. Its spell_proc row −47509: base l.128, rewritten by
// 2026_02_18_01 l.545 and again by l.1407, the final one: SpellTypeMask 2 (heal), SpellPhaseMask 2 (hit), HitMask 2 (critical); ProcFlags 0
// takes the DBC's.
// - CheckProc: a proc target (l.211–214);
// - HandleProc of effect 0 (DUMMY), PreventDefaultAction: absorb = CalculatePct(int32(GetHeal()), the effect's amount) (the full heal, the
//   overheal included: procs.ts carries healBySpell's heal); + the proc target's GetAuraEffect(47753, 0) amount, any caster's, the first
//   held (counted down as it absorbs); at most the proc target's level × 125; the holder casts 47753 at the proc target, triggered, with
//   that base point (l.216–231). absorb.ts orders 47753 before PW:S.
auraScripts["spell_pri_divine_aegis"] = {
  checkProc: (c) => procTargetOf(c.holder, c.ev) !== null,
  effectProc: {
    0: (c) => {
      const target = procTargetOf(c.holder, c.ev)!;
      let absorb = Math.trunc(f(f(Math.trunc(c.ev.heal ?? 0) * f(c.amount(0))) / 100));
      const held = target.auras.find((a) => a.spell === DIVINE_AEGIS);
      if (held) {
        const e = recordOf(DIVINE_AEGIS)!.effects.find((x) => x.i === 0)!;
        absorb += heldAmount(held, e);
      }
      absorb = Math.min(absorb, target.level * DIVINE_AEGIS_CAP_PER_LEVEL);
      castTriggered(c.world, c.holder, target, DIVINE_AEGIS, c.ev.at, { amounts: { 0: absorb }, triggeredBy: c.spell });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pri_divine_aegis,
};

/** SPELL_PRIEST_PENANCE_R1_HEAL, SPELL_PRIEST_PENANCE_R1_DAMAGE (PRI enum): the channels' first ranks (spell_ranks l.2609, l.2610). */
const PENANCE_HEAL_R1 = 47757, PENANCE_DAMAGE_R1 = 47758;

// -47540 Penance (spell_pri_penance, PRI l.588–656; spell_script_names −47540, the kit's rank 4 53007) [Fable, 6 Dec 2026, Q8]:
// - Load (l.593–596): a player caster; another is an error here (no creature casts it).
// - CheckCast (l.634–652): no explicit target is SPELL_FAILED_BAD_TARGETS; at a target the caster is not friendly to (IsFriendlyTo: in the
//   fights a player is the caster's friend, friendly.ts isInRaidWith; a creature its enemy), one that is not a valid attack target
//   (units.ts isAttackable) is BAD_TARGETS, and one not in front (isInFront, HasInArc(M_PI) O l.1557–1560, Position.cpp l.148–181) is
//   SPELL_FAILED_UNIT_NOT_INFRONT. Both are our refusal "target"; the second names SPELL_FAILED_UNIT_NOT_INFRONT (hooks.ts ScriptRefusal,
//   S7c2 Task 2), so the HUD shows the server's text.
// - HandleDummy, OnEffectHitTarget of effect 0 (l.617–632): at a living hit unit, the caster casts GetSpellWithRank(47757 or 47758, the
//   rank) at it, not triggered (CastSpell(…, false)): the heal channel at a friend, the damage channel else (cast.ts castTriggered's
//   channel, prepared until its first update).
spellScripts["spell_pri_penance"] = {
  checkCast: (world, caster, explicit) => {
    if (caster.kind !== "player") throw new Error(`${caster.name}: spell_pri_penance's Load wants a player caster (PRI l.593–596)`);
    if (!explicit) return "target";
    // IsFriendlyTo: a raid player, not one a charm made hostile (friendly.ts isEnemyOf; charmed runners Task 5).
    if (!isInRaidWith(caster, explicit) || isEnemyOf(world, caster, explicit)) {
      // isEnemyOf: a charmed player is an enemy (charmed runners Task 5)
      if (!isEnemyOf(world, caster, explicit)) return "target";
      if (!hasInArc(caster, explicit, Math.PI)) return { refusal: "target", result: "SPELL_FAILED_UNIT_NOT_INFRONT" };
    }
    return null;
  },
  checkCastResults: { target: "SPELL_FAILED_BAD_TARGETS" },
  effectHitTarget: {
    0: (world, caster, target, spell, _value, at) => {
      if (!target.alive) return;
      const first = isInRaidWith(caster, target) && !isEnemyOf(world, caster, target) ? PENANCE_HEAL_R1 : PENANCE_DAMAGE_R1;
      const id = chainOf(first)[rankOf(spell.id) - 1];
      if (id === undefined) throw new Error(`spell ${spell.id}: GetSpellWithRank(${first}, ${rankOf(spell.id)}) has no spell (spell_ranks)`);
      castTriggered(world, caster, target, id, at, { notTriggered: true });
    },
  },
  casts: SCRIPT_CASTS.spell_pri_penance,
};

/** SPELL_PRIEST_T9_HEALING_2P, _TWIN_DISCIPLINE_R1, _SPIRITUAL_HEALING_R1, _DIVINE_PROVIDENCE_R1 (PRI enum l.48–58). */
const T9_HEALING_2P = 67201, TWIN_DISCIPLINES_R1 = 47586, SPIRITUAL_HEALING_R1 = 14898, DIVINE_PROVIDENCE_R1 = 47562;

/**
 * Unit::GetAuraEffectOfRankedSpell(first, i) (U l.5652–5663 via GetAuraEffect per rank): the amount of effect `i` of the unit's aura of any
 * rank of the chain (data.ts chainOf: the export's chains, scripts/casts.ts SCRIPT_RANK_CHAINS), held or the sheet's; none: undefined. A
 * chain the export lacks is an error.
 */
function rankedEffectAmount(unit: Unit, first: number, i: number): number | undefined {
  const chain = chainOf(first);
  if (!chain.length) throw new Error(`the rank chain of ${first} is not exported (scripts/casts.ts SCRIPT_RANK_CHAINS)`);
  return auraEffectsOf(unit).find((e) => chain.includes(e.spell) && e.i === i)?.amount;
}

// 33110 Prayer of Mending's heal (PRI l.769–817): OnEffectLaunchTarget on effect 0 (HEAL), with the original caster (the priest whose aura
// jumped; procs.ts aura 225): AddPct of the T9 2P 67201's effect 0, Twin Disciplines', Spiritual Healing's and Divine Providence's (the
// ranked talents' effect 0), in that order (l.788–806); SetEffectValue. SpellInfoCorrections adds PoM to Twin Disciplines' and Spiritual
// Healing's masks (SIC l.1235–1246), so their SPELLMOD_DAMAGE counts again in the done bonus: AzerothCore applies them twice as written,
// and S7a follows it (spec, Prayer of Mending). No original caster: the value stays (l.786).
spellScripts["spell_pri_prayer_of_mending_heal"] = {
  casts: SCRIPT_CASTS.spell_pri_prayer_of_mending_heal,
  launchTarget: {
    0: (_world, _caster, original, _target, _spell, value) => {
      if (!original) return value;
      // The T9 2P is not worn by any premade: its aura is not exported (an error if held).
      if (holds(original, T9_HEALING_2P)) throw new Error(`${original.name}: the T9 2P bonus 67201 (PRI l.790–793) is not built`);
      let heal = value;
      for (const first of [TWIN_DISCIPLINES_R1, SPIRITUAL_HEALING_R1, DIVINE_PROVIDENCE_R1]) {
        const amount = rankedEffectAmount(original, first, 0);
        // AddPct on int32 (Util.h l.52–61): value + int32(value × float(pct) / 100).
        if (amount !== undefined) heal = addPct(heal, amount, true);
      }
      return heal;
    },
  },
};

/** Divine Hymn's target cap (PRI l.247: maxTargets). */
const DIVINE_HYMN_TARGETS = 3;

/**
 * 64844 Divine Hymn's tick (spell_pri_divine_hymn PRI l.239–261): OnObjectAreaTargetSelect on EFFECT_ALL at TARGET_UNIT_SRC_AREA_ALLY:
 * - RaidCheck(GetCaster(), false) removes those not in the caster's raid (GN l.1750–1762: IsInRaidWith);
 * - with more than 3 left, HealthPctOrderPred ascending (UH l.2315–2327; common.ts byHealthPct, float health over float maximum) with
 *   std::list::sort, stable, then resize(3).
 * The hook is one function at both effects (EFFECT_ALL), so the two effects share one selection and one call (cast.ts allyAreaLists,
 * S l.988–1007). The order before the sort is the area search's: unit id in the engine (the grid's order is not modelled [I]).
 */
const divineHymnTargets = (_world: unknown, caster: Unit, targets: Unit[]): Unit[] => {
  const kept = targets.filter((u) => isInRaidWith(u, caster));
  return kept.length > DIVINE_HYMN_TARGETS ? [...kept].sort(byHealthPct).slice(0, DIVINE_HYMN_TARGETS) : kept;
};
spellScripts["spell_pri_divine_hymn"] = {
  casts: SCRIPT_CASTS.spell_pri_divine_hymn,
  areaTargets: { 0: divineHymnTargets, 1: divineHymnTargets, 2: divineHymnTargets },
};

/** Hymn of Hope's target cap (PRI l.347: maxTargets). */
const HYMN_OF_HOPE_TARGETS = 3;
/**
 * Acore::PowerPctOrderPred(POWER_MANA) (UH l.2288–2300), ascending: float(power) / float(maximum), 0 for no maximum; with std::list::sort,
 * stable, as Array.prototype.sort.
 */
const manaPct = (u: Unit): number => (u.maxPower ? f(f(u.power ?? 0) / f(u.maxPower)) : 0);

/**
 * 64904 Hymn of Hope's tick (spell_pri_hymn_of_hope PRI l.338–368) [Fable, 6 Dec 2026, Q4]: OnObjectAreaTargetSelect on EFFECT_ALL at
 * TARGET_UNIT_SRC_AREA_ALLY, so for each of its two selections (effect 1 at 22/30, effect 2 at 30 after SIC l.1215–1226: different pairs,
 * S l.988–1007):
 * - PowerCheck(POWER_MANA, false) removes those whose power type is not mana (GN l.1736–1748): a runner by its caster state's power type;
 *   a model unit holds no mana [I] [Fable, 6 Dec 2026, Q4];
 * - RaidCheck(GetCaster(), false) removes those not in her raid (GN l.1750–1762);
 * - with more than 3 left, the 3 lowest by mana percent (manaPct), resize(3).
 */
const hymnOfHopeTargets = (_world: unknown, caster: Unit, targets: Unit[]): Unit[] => {
  const kept = targets.filter((u) => casterState(u)?.powerType === POWER.MANA).filter((u) => isInRaidWith(u, caster));
  return kept.length > HYMN_OF_HOPE_TARGETS ? [...kept].sort((a, b) => manaPct(a) - manaPct(b)).slice(0, HYMN_OF_HOPE_TARGETS) : kept;
};
spellScripts["spell_pri_hymn_of_hope"] = {
  casts: SCRIPT_CASTS.spell_pri_hymn_of_hope,
  areaTargets: { 0: hymnOfHopeTargets, 1: hymnOfHopeTargets, 2: hymnOfHopeTargets },
};

/** ProcEventInfo::GetProcTarget: the action target in the actor's event (U l.12577), the actor in the action target's (l.12593). */
function procTargetOf(holder: Unit, ev: { actor: Unit; target: Unit | null }): Unit | null {
  return holder === ev.actor ? ev.target : ev.actor;
}

/** Shadow Word: Death's backlash (SPELL_PRIEST_SHADOW_WORD_DEATH, PRI l.47) and Pain and Suffering's icon (PRIEST_ICON_ID_PAIN_AND_SUFFERING, l.65). */
const SHADOW_WORD_DEATH_BACKLASH = 32409, PAIN_AND_SUFFERING_ICON = 2874;

// -32379 Shadow Word: Death (spell_pri_shadow_word_death, PRI l.855–875; charmed runners Task 11): OnHit takes the hit damage (GetHitDamage:
// the launch's damage, before the crit and the taken steps of the hit, S l.2820), AddPct of Pain and Suffering's effect 1 (GetDummyAuraEffect:
// a DUMMY of the priest family with icon 2874 on the caster), and casts it back at the caster as 32409's basepoint 0, triggered
// (CastCustomSpell): a one-tick PERIODIC_DAMAGE at the caster. The hit damage itself is unchanged.
spellScripts["spell_pri_shadow_word_death"] = {
  casts: SCRIPT_CASTS.spell_pri_shadow_word_death,
  onHit: (world, caster, _target, _spell, damage, at) => {
    let backlash = damage;
    const pain = auraEffectAmountByIcon(caster, AURA.DUMMY, FAMILY_PRIEST, PAIN_AND_SUFFERING_ICON, 1);
    if (pain) backlash = addPct(backlash, pain.amount, true);
    castTriggered(world, caster, caster, SHADOW_WORD_DEATH_BACKLASH, at, { amounts: { 0: backlash } });
    return damage;
  },
};

// -34914 Vampiric Touch (spell_pri_vampiric_touch, PRI l.877–931; the Shadow Priest, 11 Dec 2026):
// - AfterDispel (l.887–899): the caster, when there, casts 64085 at the holder, triggered, base point 0 = effect 1's CalcValue from its base
//   amount (the record's points: the +1 of its die included, damage.ts calcValue) × 8.
// - CheckProc (l.901–911): the action target is the holder, and the spell is the priest's with flag [0] 0x00002000 (Mind Blast).
// - OnEffectProc of effect 0 (DUMMY), the default prevented (l.913–919): the actor casts Replenishment 57669 at himself, triggered.
const VAMPIRIC_TOUCH_DISPEL = 64085, REPLENISHMENT = 57669;
spellScripts["spell_pri_vampiric_touch"] = { casts: SCRIPT_CASTS.spell_pri_vampiric_touch };
auraScripts["spell_pri_vampiric_touch"] = {
  afterDispel: (world, holder, aura, _removed, at) => {
    const caster = aura.source !== undefined ? world.units[aura.source] : undefined;
    if (!caster) return;
    const damage = calcValue(caster, { ...recordOf(aura.spell)!, id: aura.spell }, 1, unitRng(world, caster)) * 8;
    castTriggered(world, caster, holder, VAMPIRIC_TOUCH_DISPEL, at, { amounts: { 0: damage } });
  },
  checkProc: ({ holder, ev }) => ev.target === holder && !!ev.spell && ev.spell.family === 6 && (ev.spell.familyFlags[0] & 0x00002000) !== 0,
  effectProc: {
    0: ({ world, ev }) => {
      castTriggered(world, ev.actor, ev.actor, REPLENISHMENT, ev.at);
      return "prevent";
    },
  },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_pri_vampiric_touch,
};

// -49821 Mind Sear's tick (spell_pri_mind_sear, PRI l.550–564): OnObjectAreaTargetSelect of effect 0 (TARGET_UNIT_DEST_AREA_ENEMY) removes
// the caster's channel object (UNIT_FIELD_CHANNEL_OBJECT: the channel's unit target while it channels, state.ts casting).
spellScripts["spell_pri_mind_sear"] = {
  areaTargets: {
    0: (_world, caster, targets) => {
      const casting = casterState(caster)?.casting;
      const channelObject = casting?.channel === "casting" ? casting.target : undefined;
      return targets.filter((u) => u.id !== channelObject);
    },
  },
  casts: SCRIPT_CASTS.spell_pri_mind_sear,
};

// 15286 Vampiric Embrace (spell_pri_vampiric_embrace, PRI l.1015–1052): CheckProc: a spell other than Mind Sear (flag [1] 0x80000);
// OnEffectProc of effect 0 (DUMMY), the default prevented: for damage above 0, selfHeal = CalculatePct(damage, amount), partyHeal =
// selfHeal / 5 (integer); the holder casts 15290 at himself, triggered, base points 0 = partyHeal and 1 = selfHeal.
const VAMPIRIC_EMBRACE_HEAL = 15290;
spellScripts["spell_pri_vampiric_embrace"] = { casts: SCRIPT_CASTS.spell_pri_vampiric_embrace };
auraScripts["spell_pri_vampiric_embrace"] = {
  checkProc: ({ ev }) => !!ev.spell && !(ev.spell.familyFlags[1]! & 0x80000),
  effectProc: {
    0: (c) => {
      const { world, holder, ev } = c;
      if (!ev.damage) return "prevent";
      const selfHeal = Math.trunc(Math.fround(Math.fround(ev.damage * c.amount(0)) / 100));
      const partyHeal = Math.trunc(selfHeal / 5);
      castTriggered(world, holder, holder, VAMPIRIC_EMBRACE_HEAL, ev.at, { amounts: { 0: partyHeal, 1: selfHeal } });
      return "prevent";
    },
  },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_pri_vampiric_embrace,
};

// -15337 Improved Spirit Tap (spell_pri_improved_spirit_tap, PRI l.1215–1247): CheckProc: a rank of Shadow Word: Death (32379) or Mind
// Blast (8092); Mind Flay's damage 58381 at roll_chance_i(50) (`50 > irand(0, 99)`, the holder's stream); else none.
spellScripts["spell_pri_improved_spirit_tap"] = { casts: SCRIPT_CASTS.spell_pri_improved_spirit_tap };
auraScripts["spell_pri_improved_spirit_tap"] = {
  checkProc: ({ world, holder, ev }) => {
    if (!ev.spell) return false;
    if (chainOf(32379).includes(ev.spell.id) || chainOf(8092).includes(ev.spell.id)) return true;
    if (ev.spell.id === 58381) return 50 > range(unitRng(world, holder), 0, 99);
    return false;
  },
  casts: SCRIPT_CASTS.spell_pri_improved_spirit_tap,
};

// Improved Shadowform, both of AzerothCore's scripts on the talent's ranks (spell_script_names: -47569 spell_pri_imp_shadowform, 47569 and
// 47570 spell_pri_improved_shadowform; spell_proc -47569: Fade's cast). Each roll is roll_chance_i(amount) on the holder's stream.
// - spell_pri_improved_shadowform (PRI l.1140–1161): CheckProc rolls effect 0's amount; OnEffectProc of effect 0, the default prevented,
//   RemoveMovementImpairingAuras(true).
// - spell_pri_imp_shadowform (PRI l.1197–1213): OnEffectProc of effect 0, the default prevented: rolls the amount, then the same removal.
const rollChanceI = (world: World, unit: Unit, chance: number): boolean => chance > range(unitRng(world, unit), 0, 99);
spellScripts["spell_pri_improved_shadowform"] = { casts: SCRIPT_CASTS.spell_pri_improved_shadowform };
auraScripts["spell_pri_improved_shadowform"] = {
  checkProc: (c) => rollChanceI(c.world, c.holder, c.amount(0)),
  effectProc: { 0: ({ world, holder, ev }) => { removeMovementImpairingAuras(world, holder, true, ev.at); return "prevent"; } },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_pri_improved_shadowform,
};
spellScripts["spell_pri_imp_shadowform"] = { casts: SCRIPT_CASTS.spell_pri_imp_shadowform };
auraScripts["spell_pri_imp_shadowform"] = {
  effectProc: { 0: (c) => { if (rollChanceI(c.world, c.holder, c.amount(0))) removeMovementImpairingAuras(c.world, c.holder, true, c.ev.at); return "prevent"; } },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_pri_imp_shadowform,
};

// 47948 Pain and Suffering's proc (spell_pri_pain_and_suffering_proc, PRI l.567–585): OnEffectHitTarget of effect 0 (SCRIPT_EFFECT): the
// hit unit's PERIODIC_DAMAGE of the priest's family with flag [0] 0x8000 (Shadow Word: Pain) from the caster: RefreshTimersWithMods (SA
// l.984–1003: the max duration again, RefreshDuration; a DoT's periodic timer is not reset, SAE l.660–664) and ChangeAmount of its
// CalculateAmount, as the warlock's Everlasting Affliction (warlock.ts).
spellScripts["spell_pri_pain_and_suffering_proc"] = {
  effectHitTarget: {
    0: (world, caster, target, _spell, _value, at) => {
      const aura = target.auras.find((a) => a.source === caster.id && recordOf(a.spell)?.family === 6 && (recordOf(a.spell)!.familyFlags[0] & 0x8000) !== 0
        && recordOf(a.spell)!.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.PERIODIC_DAMAGE));
      if (!aura) return;
      aura.max = auraDurations(caster, spellInfo(aura.spell)).max;
      refreshDuration(world, target, aura, at);
      const i = recordOf(aura.spell)!.effects.find((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.PERIODIC_DAMAGE)!.i;
      recalculateEffect(world, target, aura, i, at, true);
    },
  },
  casts: SCRIPT_CASTS.spell_pri_pain_and_suffering_proc,
};

/**
 * spell_pri_mana_leech (PRI l.511–545; Mana Leech 28305, the Shadowfiend's addon aura, creature_template_addon 19668): DoCheckProc keeps the
 * holder's owner (GetTarget()->GetOwner(): none, no proc); OnEffectProc of effect 0 (DUMMY): PreventDefaultAction, then the holder casts
 * 34650 (ENERGIZE_PCT 5 % of the target's maximum mana) at the owner, triggered, by this aura effect. Its spell_proc row is all zeros, so
 * the DBC's PROC_FLAG_DONE_MELEE_AUTO_ATTACK 4 and chance 100 hold (procs.ts): each white swing that lands.
 */
const MANA_LEECH_PROC = 34650;
auraScripts["spell_pri_mana_leech"] = {
  casts: SCRIPT_CASTS.spell_pri_mana_leech,
  prevents: [0],
  checkProc: (c) => c.holder.owner !== undefined && c.world.units[c.holder.owner] !== undefined,
  effectProc: {
    0: (c) => {
      const owner = c.world.units[c.holder.owner!]!;
      castTriggered(c.world, c.holder, owner, MANA_LEECH_PROC, c.ev.at, { triggeredBy: c.spell, ...(c.held ? { byAura: { holder: c.holder, held: c.held, effect: 0 } } : {}) });
      return "prevent";
    },
  },
};

/**
 * spell_pri_shadowfiend_death (PRI l.989–1011; Shadowfiend Death 57989, the Shadowfiend's addon aura): OnEffectProc of effect 0 (DUMMY):
 * PreventDefaultAction; an owner holding Glyph of Shadowfiend 58228 casts 58227 at himself, triggered (no aura effect passed). The proc's
 * flags are the DBC's (its spell_proc row sets SpellTypeMask DAMAGE only; procs.ts reads them).
 */
const GLYPH_OF_SHADOWFIEND = 58228, GLYPH_OF_SHADOWFIEND_MANA = 58227;
auraScripts["spell_pri_shadowfiend_death"] = {
  casts: SCRIPT_CASTS.spell_pri_shadowfiend_death,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const owner = c.holder.owner === undefined ? undefined : c.world.units[c.holder.owner];
      if (owner && holds(owner, GLYPH_OF_SHADOWFIEND)) castTriggered(c.world, owner, owner, GLYPH_OF_SHADOWFIEND_MANA, c.ev.at);
      return "prevent";
    },
  },
};

/**
 * spell_pri_shadowfiend_scaling (PRI l.96–170; 35661–35664, the Shadowfiend's InitStatsForLevel auras): its DoEffectCalcAmount hooks are
 * character/petSheet.ts shadowfiendScaling (the amounts from the owner at the apply; no CalcPeriodic: they never change while it lives).
 * Its OnEffectApply immunities (l.145–152) keep the raid's buffs of those types off it: none reaches a guardian in the engine.
 */
auraScripts["spell_pri_shadowfiend_scaling"] = { casts: SCRIPT_CASTS.spell_pri_shadowfiend_scaling };
