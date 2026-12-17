// The Frost Mage's AzerothCore scripts (17 Dec 2026), from .pb-build/src/server/scripts/Spells/spell_mage.cpp (MAG), registered by their
// spell_script_names names into hooks.ts. A file of its own beside scripts/mage.ts (the Fire Mage's) so that the specs built in parallel
// (the Arcane Mage's) touch different files; each script cites its class and lines.

import type { Unit } from "../../types.ts";
import { auraHooks, auraScripts, spellScripts } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { auraEffectAmountByIcon, holds, pctOf } from "./common.ts";
import { chainOf, POWER, rankOf, recordOf, specKnownOf, specTalentsOf, spellInfo, type SpellInfo } from "../data.ts";
import { applyModF, AURA, auraEffectsOf, OP } from "../mods.ts";
import { rollChance } from "../rolls.ts";
import { effectValue, spellBaseDamageBonusDone } from "../damage.ts";
import { levelPenalty } from "../heal.ts";
import { castTriggered, isChanneled } from "../cast.ts";
import { applyAura, refreshDuration } from "../auras.ts";
import { PHASE } from "../procs.ts";
import { removeAuraEntry } from "../../combat.ts";
import { casterState } from "../state.ts";
import { unitRng } from "../../rng.ts";
import { specKeyOf } from "../../character/specs.ts";
import { powerTypeOfPlayer } from "./generic.ts";
import { templateOf } from "../immunity.ts";

const f = Math.fround;
/** SPELLFAMILY_MAGE (SharedDefines.h), SPELL_SCHOOL_MASK_FROST 16. */
const FAMILY_MAGE = 3, SCHOOL_MASK_FROST = 16;
/** SPELL_MAGE_COLD_SNAP 11958, SPELL_MAGE_MAGIC_ABSORPTION_MANA 29442, SPELL_MAGE_INCANTERS_ABSORBTION_R1 44394 (MAG enum l.31–80). */
const COLD_SNAP = 11958, MAGIC_ABSORPTION_MANA = 29442, INCANTERS_ABSORPTION_R1 = 44394;
/** MECHANIC_STUN 12 (SharedDefines.h). */
const MECHANIC_STUN = 12;

// -29441 Magic Absorption (spell_mage_magic_absorption, MAG l.1398–1427): its spell_proc row (-29441: typemask 7, the taken hits; HitMask 8,
// PROC_HIT_FULL_RESIST; cooldown 1000) procs on a spell the mage fully resists.
// - CheckProc (l.1407–1410): the holder's active power is mana (HasActivePowerType: the player's power type).
// - HandleProc (l.1412–1418), effect 0 (DUMMY): PreventDefaultAction; CastCustomSpell 29442 (ENERGIZE) at itself, triggered, with base points
//   CalculatePct(int32(max mana), the effect's amount) (the int32 CalculatePct: amount × pct / 100 in float, truncated).
auraScripts["spell_mage_magic_absorption"] = {
  casts: SCRIPT_CASTS.spell_mage_magic_absorption,
  checkProc: (c) => powerTypeOfPlayer(c.holder) === POWER.MANA,
  effectProc: {
    0: (c) => {
      if (c.holder.maxPower === undefined) throw new Error(`${c.holder.name}: Magic Absorption without a mana pool`);
      const bp = pctOf(c.holder.maxPower, c.amount(0));
      castTriggered(c.world, c.holder, c.holder, MAGIC_ABSORPTION_MANA, c.ev.at, { amounts: { 0: bp }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

// 11958 Cold Snap (spell_mage_cold_snap, MAG l.486–520): Load wants a player caster (l.490–493); OnEffectHit of effect 0 (DUMMY, l.495–513):
// every spell of the caster's spell map of the mage family with a frost bit in its school mask, not Cold Snap itself, with a recovery
// (SpellInfo::GetRecoveryTime: the larger of RecoveryTime and CategoryRecoveryTime, SpellInfo.cpp l.2824–2827) loses its cooldown
// (RemoveSpellCooldown). The spell map is the premade's (characters.json specs[key].known, Player::HasSpell, and its talents); a category
// cooldown another spell set (cast.ts shareCategoryCooldown) is keyed by the spell, so it goes with the spell.
spellScripts["spell_mage_cold_snap"] = {
  casts: SCRIPT_CASTS.spell_mage_cold_snap,
  effectHit: {
    0: (_world, caster) => {
      if (caster.kind !== "player") throw new Error(`${caster.name}: Cold Snap's script loads for a player only (MAG l.490–493)`);
      const state = casterState(caster);
      if (!state) throw new Error(`${caster.name}: Cold Snap without a runner`);
      const key = specKeyOf(caster);
      for (const id of new Set([...specKnownOf(key), ...specTalentsOf(key)])) {
        if (id === COLD_SNAP || state.cooldowns[id] === undefined) continue;
        const r = recordOf(id);
        if (!r || r.family !== FAMILY_MAGE || !(r.school & SCHOOL_MASK_FROST)) continue;
        const cast = spellInfo(id).cast;
        if (!cast) throw new Error(`spell ${id}: Cold Snap reads its recovery, which is not exported (tools/character-data.ts castIds)`);
        if (Math.max(cast.recovery, cast.categoryRecovery) > 0) delete state.cooldowns[id];
      }
    },
  },
};

/**
 * spell_mage_ice_barrier's and spell_mage_ice_barrier_aura's CalculateSpellAmount (MAG l.631–648, l.674–689): amount + int32(0.8068f ×
 * SpellBaseDamageBonusDone(the spell's school mask), then Unit::ApplyEffectModifiers (ALL_EFFECTS, then the effect's own op, on the float),
 * × CalculateLevelPenalty), all in float.
 */
function iceBarrierAmount(caster: Unit, amount: number, spell: SpellInfo, i: number): number {
  let bonus = f(0.8068 * f(spellBaseDamageBonusDone(caster, spell.school)));
  bonus = applyModF(caster, spell, [OP.EFFECT1, OP.EFFECT2, OP.EFFECT3][i]!, applyModF(caster, spell, OP.ALL_EFFECTS, bonus));
  bonus = f(bonus * levelPenalty(caster, spell));
  return amount + Math.trunc(bonus);
}
/** spell_mage_incanters_absorbtion_base_AuraScript::Trigger (MAG l.444–461): acts only with Incanter's Absorption, which no premade here takes. */
const refuseIncanters = (holder: Unit): void => {
  const chain = chainOf(INCANTERS_ABSORPTION_R1);
  if ((chain.length ? chain : [INCANTERS_ABSORPTION_R1]).some((id) => holds(holder, id)))
    throw new Error(`${holder.name}: Incanter's Absorption on Ice Barrier (MAG l.444–461) is not built`);
};

// -11426 Ice Barrier, the AuraScript (spell_mage_ice_barrier_aura, MAG l.628–668): DoEffectCalcAmount of effect 0 (SCHOOL_ABSORB, l.650–655,
// not recalculated) with a caster: CalculateSpellAmount; AfterEffectAbsorb (the base class's Trigger, l.663): Incanter's Absorption only.
auraScripts["spell_mage_ice_barrier_aura"] = {
  casts: SCRIPT_CASTS.spell_mage_ice_barrier_aura,
  calcAmount: { 0: (c) => iceBarrierAmount(c.caster, c.amount, spellInfo(c.spell), c.i) },
  checkHolder: refuseIncanters,
  afterAbsorb: { 0: (c) => refuseIncanters(c.holder) },
};

// -11426 Ice Barrier, the SpellScript (spell_mage_ice_barrier, MAG l.670–707): CheckCast (l.691–702): the caster's SCHOOL_ABSORB effect 0 of an
// aura of the spell's family and SpellIconID (GetAuraEffect by family and icon: the first) whose amount (counted down as it absorbs) is above
// the new one, Effects[0].CalcValue(caster) through CalculateSpellAmount: SPELL_FAILED_AURA_BOUNCED ("aura"; equal does not bounce).
spellScripts["spell_mage_ice_barrier"] = {
  casts: SCRIPT_CASTS.spell_mage_ice_barrier,
  checkCast: (world, caster, _explicit, spell) => {
    const held = auraEffectAmountByIcon(caster, AURA.SCHOOL_ABSORB, spell.family, recordOf(spell.id)!.icon, 0);
    if (!held) return null;
    const e0 = spell.effects.find((x) => x.i === 0)!;
    const fresh = iceBarrierAmount(caster, effectValue(caster, spell, e0, unitRng(world, caster)), spell, 0);
    return held.amount > fresh ? "aura" : null;
  },
  checkCastResults: { aura: "SPELL_FAILED_AURA_BOUNCED" },
};

// 71761 Deep Freeze Immunity State (spell_mage_deep_freeze_immunity_state, MAG l.1620–1639): a mage's passive (CLASS_PASSIVES), whose
// spell_proc row (71761: SpellFamilyMask1 0x100000, Deep Freeze; typemask 5, PROC_FLAG_DONE_SPELL_MAGIC_DMG_CLASS_NEG and the melee's; phase
// HIT; HitMask 256 PROC_HIT_IMMUNE) procs PROC_TRIGGER_SPELL 71757 (Deep Freeze's damage) when Deep Freeze meets an immune target.
// DoCheckEffectProc of effect 0 (l.1627–1633): the proc target is a creature with the stun mechanic in its template immunities
// (Creature::HasMechanicTemplateImmunity: creature_template's CreatureImmunitiesId, characters.json creatureImmunities).
auraScripts["spell_mage_deep_freeze_immunity_state"] = {
  casts: SCRIPT_CASTS.spell_mage_deep_freeze_immunity_state,
  checkEffectProc: {
    0: (c) => {
      const target = c.ev.target;
      if (!target || target.kind !== "npc") return false;
      const t = templateOf(c.world, target);
      return !!t && Math.floor(t.mechanic / 2 ** MECHANIC_STUN) % 2 === 1;
    },
  },
};

/** Fingers of Frost's ABILITY_IGNORE_AURASTATE aura 44544 and its visual buff 74396 with the charges (SPELL_MAGE_FINGERS_OF_FROST_*, MAG enum). */
const FOF_AURASTATE = 44544, FOF_CHARGES = 74396;
/** SPELL_MAGE_IMPROVED_BLIZZARD_CHILLED 12486 (MAG enum). */
const IMPROVED_BLIZZARD_CHILLED = 12486;

// Aura::HandleAuraSpecificMods (SpellAuras.cpp "SAU"), the Fingers of Frost cases:
// - the apply part's SPELLFAMILY_MAGE case 44544 (SAU l.1479–1490), with a caster (l.1445–1446), at an apply and at a reapply (SetStackAmount
//   calls it with onReapply, SAU l.1070–1078; ModStackAmount's refresh, l.1101–1113): the holder's 74396 gets 2 charges and its duration
//   refreshed, or AddAura(74396, holder) creates it (with its 2 ProcCharges, SpellInfoCorrections.cpp l.1158–1163);
// - the removal part's SPELLFAMILY_MAGE case 74396 (SAU l.1703–1706): RemoveAurasDueToSpell(44544).
auraHooks.onSpecificMods((world, caster, holder, aura, apply, _onReapply, at) => {
  if (apply && aura.spell === FOF_AURASTATE) {
    if (!caster) return;
    const visual = holder.auras.find((a) => a.spell === FOF_CHARGES);
    if (visual) { visual.charges = 2; refreshDuration(world, holder, visual, at); return; }
    applyAura(world, holder, holder, spellInfo(FOF_CHARGES), at, unitRng(world, holder));
  } else if (!apply && aura.spell === FOF_CHARGES) {
    for (const a of holder.auras.filter((x) => x.spell === FOF_AURASTATE)) removeAuraEntry(world, holder, a, "default", at);
  }
});

// 74396 Fingers of Frost (spell_mage_fingers_of_frost, MAG l.966–1007):
// - DoPrepareProc (l.976–995): with a proc spell, a triggered one spends its charge; else a channeled one or an event outside the CAST phase
//   prevents the default (no charge, no proc cooldown: Aura::PrepareProcToTrigger SAU l.2243–2245). Without a proc spell (a periodic tick)
//   nothing is prevented.
// - AfterEffectRemove of effect 0 (DUMMY, REAL; l.997–1000): RemoveAurasDueToSpell(44544).
auraScripts["spell_mage_fingers_of_frost"] = {
  casts: SCRIPT_CASTS.spell_mage_fingers_of_frost,
  prepareProc: (c) => {
    const cast = c.ev.cast;
    if (!cast || !c.ev.spell) return true;
    if (cast.triggered) return true;
    if (isChanneled(c.ev.spell)) return false;
    return (c.ev.phase & PHASE.CAST) !== 0;
  },
  afterRemove: {
    0: (world, holder, _aura, _mode, at) => {
      for (const a of holder.auras.filter((x) => x.spell === FOF_AURASTATE)) removeAuraEntry(world, holder, a, "default", at);
    },
  },
};

// -44546 Brain Freeze (spell_mage_brain_freeze, MAG l.372–393): DoCheckProc: a spell; one with family flags [0] 0x100000 (a chill: Improved
// Blizzard's) only when it is 12486.
auraScripts["spell_mage_brain_freeze"] = {
  casts: SCRIPT_CASTS.spell_mage_brain_freeze,
  checkProc: (c) => {
    const spell = c.ev.spell;
    if (!spell) return false;
    if (spell.familyFlags[0] & 0x100000) return spell.id === IMPROVED_BLIZZARD_CHILLED;
    return true;
  },
};

/** SPELL_MAGE_CHILLED_R1–R3 12484–12486, SPELL_MAGE_FINGERS_OF_FROST 44543 (the talent's first rank) (MAG enum l.31–80). */
const CHILLED_BY_RANK: Readonly<Record<number, number>> = { 1: 12484, 2: 12485, 3: 12486 };
const FINGERS_OF_FROST_R1 = 44543;

// -11185 Improved Blizzard (spell_mage_imp_blizzard, MAG l.1304–1346): OnEffectProc of effect 0 (OVERRIDE_CLASS_SCRIPTS, l.1320–1340):
// PreventDefaultAction; the Chilled of its rank (GetRank: 1–3; another rank returns) cast by the holder at the proc target, triggered with
// the aura; then, with the Fingers of Frost talent (GetAuraEffectOfRankedSpell(44543, 0)), roll_chance_i of its amount casts 44544 at
// itself, triggered.
auraScripts["spell_mage_imp_blizzard"] = {
  casts: SCRIPT_CASTS.spell_mage_imp_blizzard,
  effectProc: {
    0: (c) => {
      const chilled = CHILLED_BY_RANK[rankOf(c.spell)];
      if (chilled === undefined) return "prevent";
      const target = c.ev.target;
      if (target) castTriggered(c.world, c.holder, target, chilled, c.ev.at, { triggeredBy: c.spell });
      const fof = new Set(chainOf(FINGERS_OF_FROST_R1).length ? chainOf(FINGERS_OF_FROST_R1) : [FINGERS_OF_FROST_R1]);
      const talent = (c.holder.sheet?.auraEffects ?? []).find((e) => fof.has(e.spell) && e.i === 0)
        ?? auraEffectsOf(c.holder).find((e) => fof.has(e.spell) && e.i === 0);
      if (talent && rollChance(unitRng(c.world, c.holder), talent.amount)) castTriggered(c.world, c.holder, c.holder, FOF_AURASTATE, c.ev.at);
      return "prevent";
    },
  },
};
