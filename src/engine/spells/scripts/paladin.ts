// The paladin's AzerothCore scripts, from .pb-build/src/server/scripts/Spells/spell_paladin.cpp (PAL), registered by their
// spell_script_names names into hooks.ts: those the raid's model paladins reach (stage S3c1: Khaonan's heals through the runner reach
// Durgur's passive Spiritual Attunement; S5's judgement debuffs and Sanctuary), and the Protection Paladin's on the runner (stage S6a,
// docs/superpowers/plans/2026-12-05-prot-paladin-s6a.md: the seal and the judgements from Task 4 on).

import type { Unit } from "../../types.ts";
import { inWorld } from "../../world.ts";
import { removeAuraEntry, victim } from "../../combat.ts";
import { isEnemyOf, isValidAssistTarget } from "../friendly.ts";
import { hasInArc } from "../meleeTable.ts";
import { range, unitRng } from "../../rng.ts";
import { calcValue, spellBaseDamageBonusDone } from "../damage.ts";
import { applyAura, maxTicks, refreshDuration } from "../auras.ts";
import { auraScripts, spellScripts } from "../hooks.ts";
import { HIT, isPositiveSpell, PROC } from "../procs.ts";
import { casterState } from "../state.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { auraEffectAmountByIcon, byHealthPct, holds, pctOf, scriptState } from "./common.ts";
import { castDelayedWithPeriodicAmount } from "./delayedPeriodic.ts";
import { chainOf, plainValue, POWER, rankOf, recordOf, spellInfo, type SpellInfo } from "../data.ts";
import { castTriggered } from "../cast.ts";
import { addPct, applyModF, AURA, auraEffectsOf, controlStateOf, OP } from "../mods.ts";
import { healingPowerOf, healingTaken, levelPenalty, pctOfMaxHealth } from "../heal.ts";
import { avoidanceSheet } from "../avoidance.ts";
import { SPELL_SPECIFIC, spellSpecificOf } from "../spellSpecific.ts";
import { attackSpeedOf } from "../swing.ts";
import { totalAttackPower } from "../../character/sheet.ts";

/** SPELL_PALADIN_SPIRITUAL_ATTUNEMENT_MANA (PAL l.136). */
const SPIRITUAL_ATTUNEMENT_MANA = 31786;

// 31785 / 33776 Spiritual Attunement (PAL l.1401–1449):
// - CheckProc (l.1410–1426): healed by another unit (the actor not the holder), by a positive spell (SpellInfo::IsPositive), with an
//   effective heal (HealInfo::GetEffectiveHeal, the gain: procs.ts ProcEvent.gain) above 0.
// - HandleProc of effect 0 (l.1428–1442): PreventDefaultAction; the holder casts 31786 at itself with BASE_POINT0 = CalculatePct(the
//   effective heal, the effect's amount), triggered, with the aura effect, when that is not 0.
// - A model unit keeps no power (Fable's decision 5, 25 Nov 2026, as Revitalize's): nothing is given. A runner paladin gets the mana
//   (S6a Task 9; the throw went [Fable, 5 Dec 2026]).
auraScripts["spell_pal_spiritual_attunement"] = {
  checkProc: (c) => {
    if (c.ev.actor === c.holder) return false;
    if (!c.ev.spell || !isPositiveSpell(c.ev.spell)) return false;
    if (c.ev.heal === undefined) return false;
    if (c.ev.gain === undefined) throw new Error(`aura ${c.spell}: Spiritual Attunement's proc without the effective heal (procs.ts ProcEvent.gain)`);
    return c.ev.gain > 0;
  },
  effectProc: {
    0: (c) => {
      // int32(CalculatePct(effectiveHeal, aurEff->GetAmount())) (l.1438); not 0: CastCustomSpell(31786, BASE_POINT0 bp, the holder,
      // triggered, the aura effect) (l.1439–1440).
      const bp = pctOf(c.ev.gain!, c.amount(0));
      if (bp && casterState(c.holder) !== undefined)
        castTriggered(c.world, c.holder, c.holder, SPIRITUAL_ATTUNEMENT_MANA, c.ev.at, { amounts: { 0: bp }, triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pal_spiritual_attunement,
};

// 20911 Blessing of Sanctuary, 25899 Greater Blessing of Sanctuary (spell_pal_blessing_of_sanctuary, PAL l.562–602; S5a3):
// - AfterEffectApply / AfterEffectRemove (l.573–578, l.580–584): the caster casts 67480 (strength and stamina +10 %) on the target, removed with it:
//   raidBuffs.ts gives it with the blessing as a received buff from the same provider (a sheet input, no aura hooks run on it);
// - CheckProc (l.586–589): the target's active power type is mana (Unit::HasActivePowerType). A Death Knight's is runic power: it never
//   fires for Valdris. A model unit's: its class's (no mana for a Death Knight, a rogue or a warrior);
// - HandleProc (l.591–595): PreventDefaultAction; the target casts the energize 57319 at itself, triggered, with the aura effect (S5b
//   Task 26: 57319 is one ENERGIZE_PCT of mana, 2 %, Spell.dbc read 5 Dec 2026). A model unit keeps no power (Fable's decision 5, 25 Nov
//   2026): nothing. The proc: spell_proc's hit mask 112 (dodge, parry, block; SP l.305, l.336) on the DBC's procFlags 0x28 (TAKEN_MELEE_AUTO_
//   ATTACK, TAKEN_SPELL_MELEE_DMG_CLASS), chance 100.
const SANCTUARY_ENERGIZE = 57319;
const NO_MANA: ReadonlySet<string> = new Set(["deathknight", "rogue", "warrior"]);
auraScripts["spell_pal_blessing_of_sanctuary"] = {
  checkProc: (c) => {
    const state = casterState(c.holder);
    return state ? state.powerType === POWER.MANA : !NO_MANA.has(c.holder.cls ?? "");
  },
  effectProc: {
    0: (c) => {
      if (casterState(c.holder) !== undefined) castTriggered(c.world, c.holder, c.holder, SANCTUARY_ENERGIZE, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pal_blessing_of_sanctuary,
};

/** SPELL_PALADIN_JUDGEMENT_OF_WISDOM_MANA, SPELL_PALADIN_JUDGEMENT_OF_LIGHT_HEAL (PAL enum): Wisdom's energize, Light's heal. */
const JOW_MANA = 20268, JOL_HEAL = 20267;

// 20186 Judgement of Wisdom on its target (spell_pal_judgement_of_wisdom_mana, PAL l.1365–1398; S5b Task 23). Spell.dbc (read 5 Dec
// 2026, tools/spell-dump.ts): 20186 one DUMMY of amount 1, 20 s; 20268 one ENERGIZE of mana, 2 (%); procFlags 0x222A8 (the TAKEN
// melee and ranged auto attacks, melee and ranged spells, NONE and MAGIC negative spells); spell_proc PPM 15 (update 2026_02_18_01 l.107).
// - CheckProc (l.1375–1378): the actor's power type is mana. A model actor raises no proc event (combat.ts dealDamage); a model keeps no
//   power (Fable's decision 5, 25 Nov 2026) and gets nothing (modelProcs.ts);
// - HandleProc (l.1380–1391): PreventDefaultAction; the actor casts 20268 at itself with BASE_POINT0 = CalculatePct(GetCreateMana, 20268's
//   effect 0), triggered, the aura's caster its original caster (l.1390).
auraScripts["spell_pal_judgement_of_wisdom_mana"] = {
  checkProc: (c) => casterState(c.ev.actor)?.powerType === POWER.MANA,
  effectProc: {
    0: (c) => {
      const pct = recordOf(JOW_MANA)!.effects[0]!.points;
      castTriggered(c.world, c.ev.actor, c.ev.actor, JOW_MANA, c.ev.at,
        { amounts: { 0: pctOf(c.ev.actor.sheet!.baseMana, pct) }, triggeredBy: c.spell, ...(c.held ? { originalCaster: c.held.source } : {}) });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pal_judgement_of_wisdom_mana,
};
// 20185 Judgement of Light on its target (spell_pal_judgement_of_light_heal, PAL l.1337–1363; S5b Task 23): 20185 one DUMMY of amount 2,
// 20 s; 20267 one HEAL. HandleProc (l.1347–1357): PreventDefaultAction; the actor casts 20267 at itself with CountPctFromMaxHealth(the aura
// effect's amount), triggered, the aura's caster its original caster.
// [I] A runner actor only: AzerothCore's script has no CheckProc, but a model's hit raises the boss's taken procs once per step
// (procs.ts procModelVictim), where a 15 PPM roll at the paladin's 2.6 s swing would heal every few steps. A model attacker's heal is
// modelProcs.ts modelHit's continuous rate instead [Fable, 5 Dec 2026, question 1]; this check runs before the roll, so a model's hit
// draws nothing here.
auraScripts["spell_pal_judgement_of_light_heal"] = {
  checkProc: (c) => casterState(c.ev.actor) !== undefined,
  effectProc: {
    0: (c) => {
      castTriggered(c.world, c.ev.actor, c.ev.actor, JOL_HEAL, c.ev.at,
        { amounts: { 0: pctOf(c.ev.actor.maxHp, c.amount(0)) }, triggeredBy: c.spell, ...(c.held ? { originalCaster: c.held.source } : {}) });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pal_judgement_of_light_heal,
};

// 63514 Improved Devotion Aura's healing aura (spell_pal_improved_aura_effect as spell_pal_improved_devotion_aura_effect, PAL l.2144–2170,
// l.2335): its only hook, CheckAreaTarget (l.2158–2161), is the provision's `requires` (raidBuffs.ts resolveReceived, S5a3): registered
// without hooks so that a runner holding it as a received buff passes the kit check.
auraScripts["spell_pal_improved_devotion_aura_effect"] = { casts: SCRIPT_CASTS.spell_pal_improved_devotion_aura_effect };
// 63531 Sanctified Retribution's aura (spell_pal_sanctified_retribution_effect, PAL l.2173–2209): its only hook, CheckAreaTarget (any of
// the caster's auras on the target), is the provision's `requires` of any of them (raidBuffs.ts): registered without hooks, as 63514.
auraScripts["spell_pal_sanctified_retribution_effect"] = { casts: SCRIPT_CASTS.spell_pal_sanctified_retribution_effect };
// -20138 Improved Devotion Aura, the talent (spell_pal_improved_aura as spell_pal_improved_devotion_aura, PAL l.2100–2143, l.2331; S6a Task
// 11): its AfterEffectApply and AfterEffectRemove of the first ADD_FLAT_MODIFIER (REAL) cast 63514 at the holder and remove it. The talent
// is the sheet's passive, applied before any fight, and 63514 is the provider table's owned area aura of the paladin (S5a3, raidBuffs.ts):
// the build gives it to him and his raid, as the apply would. Registered without hooks, so that the runner paladin passes the kit check;
// his own 63514 as a runner is S6c1's (the spec: "a runner paladin now reaches them as the provider").
auraScripts["spell_pal_improved_devotion_aura"] = { casts: SCRIPT_CASTS.spell_pal_improved_devotion_aura };
// 31869 Sanctified Retribution, the talent (spell_pal_improved_aura as spell_pal_sanctified_retribution, l.2332; the Retribution Paladin,
// 11 Dec 2026): as Improved Devotion Aura, its 63531 is the provider table's (providers.ts HAND_PROVIDERS, requires any of the owner's auras).
auraScripts["spell_pal_sanctified_retribution"] = { casts: SCRIPT_CASTS.spell_pal_sanctified_retribution };
// -53379 Swift Retribution (the same script as spell_pal_swift_retribution, l.2333) casts the same 63531: the provider entry is Sanctified
// Retribution's (a paladin with Swift Retribution alone would not provide it: not reached, the premade holds both).
auraScripts["spell_pal_swift_retribution"] = { casts: SCRIPT_CASTS.spell_pal_swift_retribution };
// -20254 Improved Concentration Aura (spell_pal_improved_aura as spell_pal_improved_concentraction_aura, l.2330; the Holy Paladin, 11 Dec
// 2026) casts 63510, whose area auras (MECHANIC_DURATION_MOD 234 of silences and interrupts) its CheckAreaTarget gives only to holders of
// the caster's Concentration Aura 19746 (spell_pal_improved_aura_effect, l.2334). No paladin's Concentration Aura is a provision of the
// raid (providers.ts), so 63510 reaches no one: registered without hooks.
auraScripts["spell_pal_improved_concentraction_aura"] = { casts: SCRIPT_CASTS.spell_pal_improved_concentraction_aura };

/** SPELLFAMILY_PALADIN (SharedDefines.h). */
const FAMILY_PALADIN = 10;
/** IsJudgementDamageSpell (PAL l.163–168): SPELLFAMILY_PALADIN with family flags[0] 0x800000. */
export const isJudgementDamage = (s: SpellInfo | null | undefined): boolean => !!s && s.family === FAMILY_PALADIN && (s.familyFlags[0]! & 0x800000) !== 0;
/**
 * HasJudgementsOfTheJust (PAL l.170–176): GetAuraEffect(SPELL_AURA_ADD_FLAT_MODIFIER, SPELLFAMILY_PALADIN, PALADIN_ICON_JUDGEMENTS_OF_THE_JUST
 * 3015, EFFECT_0) on the unit (the talent 53696, a sheet passive, or a held one alike: auraEffectsOf).
 */
export const hasJudgementsOfTheJust = (u: Unit): boolean => auraEffectsOf(u).some((e) => e.aura === AURA.ADD_FLAT_MODIFIER && e.i === 0 && e.family === FAMILY_PALADIN && recordOf(e.spell)?.icon === 3015);

/** SPELL_PALADIN_HOLY_VENGEANCE, _SEAL_OF_VENGEANCE_EFFECT, PALADIN_ICON_HAMMER_OF_THE_RIGHTEOUS (PAL enum). */
const HOLY_VENGEANCE = 31803, SEAL_OF_VENGEANCE_EFFECT = 42463, HAMMER_OF_THE_RIGHTEOUS_ICON = 3023;

// 31801 Seal of Vengeance (spell_pal_seal_of_vengeance_aura as spell_pal_seal_of_vengeance, PAL l.1908–2001; Load l.1923–1927: 31801 is
// _isVengeance). The Horde's Seal of Corruption 53736 is not reached (Durgur is a Dwarf, training/Looks.ts). Its spell_proc row 31801:
// SpellTypeMask 1 (damage), SpellPhaseMask 2 (hit), AttributesMask 2 (triggered can proc); the DBC's procFlags.
// - CheckProc (l.1929–1944): a paladin spell with family flags[1] 0x800 and without flags[0] 0x800000 (the seal's own damage: 42463,
//   31803) is refused; a judgement (flags[0] 0x800000) procs only with Judgements of the Just.
// - OnEffectProc of effect 0 twice, in register order (l.1995–1997): HandleSeal (l.1966–1990) reads the caster's Holy Vengeance on the
//   action target BEFORE HandleApplyDoT (l.1946–1960) stacks it, so a hit does not profit from its own stack. Both PreventDefaultAction.
auraScripts["spell_pal_seal_of_vengeance"] = {
  checkProc: (c) => {
    const s = c.ev.spell;
    if (s && s.family === FAMILY_PALADIN) {
      if ((s.familyFlags[1]! & 0x800) && !(s.familyFlags[0]! & 0x800000)) return false;
      if (s.familyFlags[0]! & 0x800000) return hasJudgementsOfTheJust(c.ev.actor);
    }
    return true;
  },
  effectProc: {
    0: (c) => {
      const caster = c.ev.actor, target = c.ev.target;
      if (!target) throw new Error(`aura ${c.spell}: Seal of Vengeance's proc without an action target`);
      const byAura = { holder: c.holder, held: c.held, effect: 0 };
      // HandleSeal: GetAuraEffect(SPELL_AURA_PERIODIC_DAMAGE, SPELLFAMILY_PALADIN, 0, 0x800, 0, the caster) on the target; none: nothing.
      const dot = target.auras.find((a) => a.source === caster.id && recordOf(a.spell)?.family === FAMILY_PALADIN && (recordOf(a.spell)!.familyFlags[1]! & 0x800) !== 0
        && recordOf(a.spell)!.effects.some((e) => e.aura === AURA.PERIODIC_DAMAGE));
      if (dot) {
        // amount = Effects[EFFECT_0].CalcValue() (no caster: no spell mods; DieSides 1, so no roll) × stacks / StackAmount, int32 (l.1983–1986);
        // CastCustomSpell with BASE_POINT0 = amount (l.1988).
        const record = spellInfo(SEAL_OF_VENGEANCE_EFFECT), dotRecord = spellInfo(dot.spell);
        const e0 = record.effects.find((e) => e.i === 0)!;
        if (e0.dieSides > 1) throw new Error(`spell ${SEAL_OF_VENGEANCE_EFFECT}: a rolled CalcValue in HandleSeal is not built`);
        const amount = Math.trunc((e0.points * (dot.stacks ?? 1)) / dotRecord.cast.stackAmount);
        castTriggered(c.world, caster, target, SEAL_OF_VENGEANCE_EFFECT, c.ev.at, { amounts: { 0: amount }, triggeredBy: c.spell, byAura });
      }
      // HandleApplyDoT: a white swing (PROC_FLAG_DONE_MELEE_AUTO_ATTACK) or Hammer of the Righteous (SpellIconID 3023) only.
      if ((c.ev.typeMask & PROC.DONE_MELEE_AUTO_ATTACK) || c.ev.spell?.icon === HAMMER_OF_THE_RIGHTEOUS_ICON)
        castTriggered(c.world, caster, target, HOLY_VENGEANCE, c.ev.at, { triggeredBy: c.spell, byAura });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pal_seal_of_vengeance,
};

/** SPELL_PALADIN_JUDGEMENT_DAMAGE, SPELL_JUDGEMENTS_OF_THE_JUST, SPELL_PALADIN_SEAL_OF_COMMAND, SPELL_IMPROVED_JUDGEMENT (PAL enum). */
const JUDGEMENT_DAMAGE = 54158, JUDGEMENTS_OF_THE_JUST = 68055, SEAL_OF_COMMAND = 20375, IMPROVED_JUDGEMENT = 37188;

// 53407 Judgement of Justice, 20271 Judgement of Light, 53408 Judgement of Wisdom (spell_pal_judgement with its debuff, PAL l.954–1022,
// registered l.2304–2306): OnEffectHitTarget of effect 0 (SCRIPT_EFFECT), HandleScriptEffect:
// - the seal's damage spell (l.967–979): the first of the caster's SPELL_AURA_DUMMY effects whose spell is a seal (SPELL_SPECIFIC_SEAL) at
//   EFFECT_2 and whose amount names a spell (Seal of Vengeance 31801's 31804); else 54158;
// - the caster casts the debuff, then that spell, at the hit unit, triggered (l.981–982), with no aura context;
// - the T5 holy 2P 37188 (l.984–988): not in the premade, an error if held;
// - with Judgements of the Just (l.991–1010): 68055 at the hit unit; Seal of Command's cleave from an active Seal of Command (its
//   EFFECT_0 held, l.996–1001): Durgur wears Seal of Vengeance, so it is not reached (the talent 20375 teaches the seal, which is not
//   passive and is not in the sheet); an error if held.
function judgementScript(name: "spell_pal_judgement_of_justice" | "spell_pal_judgement_of_light" | "spell_pal_judgement_of_wisdom", debuff: number): void {
  spellScripts[name] = {
    effectHitTarget: {
      0: (world, caster, target, _spell, _value, at) => {
        let damageSpell = JUDGEMENT_DAMAGE;
        for (const e of auraEffectsOf(caster)) {
          const record = recordOf(e.spell);
          // LoadSpellSpecific gives SEAL in its paladin branch only (SI l.2187–2207).
          if (e.aura !== AURA.DUMMY || e.i !== 2 || !record || record.family !== FAMILY_PALADIN || spellSpecificOf({ id: e.spell, ...record }) !== SPELL_SPECIFIC.SEAL) continue;
          // sSpellMgr->GetSpellInfo(amount): every seal's judgement exists in AzerothCore; one not exported here (SCRIPT_CASTS) would fall
          // back to 54158 where the server does not, so it is an error (18 Dec 2026: Seal of Command's 20425 had fallen back silently).
          if (!e.amount) continue;
          if (!recordOf(e.amount)) throw new Error(`${caster.name}: the judgement ${e.amount} of seal ${e.spell} is not exported (scripts/casts.ts SCRIPT_CASTS)`);
          damageSpell = e.amount; break;
        }
        castTriggered(world, caster, target, debuff, at);
        castTriggered(world, caster, target, damageSpell, at);
        if (auraEffectsOf(caster).some((e) => e.spell === IMPROVED_JUDGEMENT)) throw new Error(`${caster.name}: the T5 holy 2P ${IMPROVED_JUDGEMENT} (PAL l.984–988) is not built`);
        if (hasJudgementsOfTheJust(caster)) {
          castTriggered(world, caster, target, JUDGEMENTS_OF_THE_JUST, at);
          // JotJ makes a judgement trigger Seal of Command's cleave (l.996–1010): the held Seal of Command's EFFECT_0 trigger with
          // SPELLVALUE_MAX_TARGETS 3 at a living hit unit, triggered, with the aura effect.
          const soc = caster.auras.find((a) => a.spell === SEAL_OF_COMMAND && a.source === caster.id);
          if (soc && target.alive)
            castTriggered(world, caster, target, spellInfo(SEAL_OF_COMMAND).effects.find((e) => e.i === 0)!.trigger, at, { maxTargets: 3, triggeredBy: SEAL_OF_COMMAND, byAura: { holder: caster, held: soc, effect: 0 } });
        }
        return "prevent";
      },
    },
    casts: SCRIPT_CASTS[name],
  };
}
judgementScript("spell_pal_judgement_of_justice", 20184);

// 20375 Seal of Command (spell_pal_seal_of_command_aura, PAL l.178–229; its spell_proc row: family 10, mask1 0x168000, SpellTypeMask 1,
// SpellPhaseMask 2, no PPM and chance 0, so the DBC's procChance and procFlags apply):
// - CheckProc (l.182–197): an actor and an action target; Righteous Vengeance (SpellIconID 3025) does not proc it;
// - OnEffectProc of effect 0 (l.199–218): PreventDefaultAction; 3 targets, 1 for Hammer of the Righteous and Divine Storm (paladin flags[1]
//   0x60000); a living action target: the actor casts the trigger 20424 with SPELLVALUE_MAX_TARGETS, not triggered (CastCustomSpell's `false`:
//   TRIGGERED_NONE, with the aura effect as triggeredByAura, Unit.cpp l.1461–1478, Spell::prepare l.3609–3611); 20424 has no cost, cooldown,
//   GCD or cast time, so the runner's notTriggered path takes it.
auraScripts["spell_pal_seal_of_command"] = {
  checkProc: (c) => {
    if (!c.ev.actor || !c.ev.target) return false;
    if (c.ev.spell?.icon === 3025) return false;
    return true;
  },
  effectProc: {
    0: (c) => {
      let targets = 3;
      const s = c.ev.spell;
      if (s && s.family === FAMILY_PALADIN && (s.familyFlags[1]! & 0x60000)) targets = 1;
      const target = c.ev.target!;
      if (target.alive) castTriggered(c.world, c.ev.actor, target, spellInfo(SEAL_OF_COMMAND).effects.find((e) => e.i === 0)!.trigger, c.ev.at,
        { notTriggered: true, maxTargets: targets, triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pal_seal_of_command,
};
// 20424 (spell_pal_seal_of_command, PAL l.231–246): OnObjectAreaTargetSelect of effect 0 (TARGET_UNIT_TARGET_ENEMY, the chain's jumps):
// MaxAffectedTargets 1 clears them, so the cleave hits the action target only.
spellScripts["spell_pal_seal_of_command"] = {
  areaTargets: { 0: (_world, _caster, targets, _chosen, _explicit, _at, _original, ctx) => (ctx?.maxAffectedTargets === 1 ? [] : targets) },
  casts: SCRIPT_CASTS.spell_pal_seal_of_command,
};
// 20425 Judgement of Command (spell_pal_judgement_of_command, PAL l.1023–1040): OnEffectHitTarget of effect 0 (DUMMY): the caster casts the
// effect's value (20467) at the hit unit, triggered.
spellScripts["spell_pal_judgement_of_command"] = {
  effectHitTarget: {
    0: (world, caster, target, _spell, value, at) => { castTriggered(world, caster, target, value, at); },
  },
  casts: SCRIPT_CASTS.spell_pal_judgement_of_command,
};
judgementScript("spell_pal_judgement_of_light", 20185);
judgementScript("spell_pal_judgement_of_wisdom", 20186);

// -53695 Judgements of the Just (PAL l.1844–1865): OnEffectProc of effect 0 (ADD_FLAT_MODIFIER): PreventDefaultAction; the holder casts
// 68055 at the action target, triggered, with the aura effect. spell_proc −53695: family 10, mask0 0x800000, mask2 8, procFlags 16
// (DONE_SPELL_MELEE_DMG_CLASS), SpellTypeMask 5, SpellPhaseMask 2, AttributesMask 2.
auraScripts["spell_pal_judgements_of_the_just"] = {
  effectProc: {
    0: (c) => {
      if (!c.ev.target) throw new Error(`aura ${c.spell}: Judgements of the Just's proc without an action target`);
      castTriggered(c.world, c.holder, c.ev.target, JUDGEMENTS_OF_THE_JUST, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pal_judgements_of_the_just,
};

/** SPELL_PALADIN_HEART_OF_THE_CRUSADER_EFF_R1 (PAL enum). */
const HEART_OF_THE_CRUSADER_EFF_R1 = 21183;
// -20335 Heart of the Crusader (PAL l.1797–1820): OnEffectProc of effect 0 (DUMMY): PreventDefaultAction; the actor casts
// GetSpellWithRank(21183, the talent's rank) at the action target, triggered, with the aura effect (54499 at rank 3). spell_proc −20335:
// family 10, mask0 0x800000, procFlags 16, SpellTypeMask 5, SpellPhaseMask 2, chance 100.
auraScripts["spell_pal_heart_of_the_crusader"] = {
  effectProc: {
    0: (c) => {
      if (!c.ev.target) throw new Error(`aura ${c.spell}: Heart of the Crusader's proc without an action target`);
      const id = chainOf(HEART_OF_THE_CRUSADER_EFF_R1)[rankOf(c.spell) - 1];
      if (id === undefined) throw new Error(`aura ${c.spell}: no Heart of the Crusader effect of rank ${rankOf(c.spell)} (spell_ranks of ${HEART_OF_THE_CRUSADER_EFF_R1})`);
      castTriggered(c.world, c.ev.actor, c.ev.target, id, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pal_heart_of_the_crusader,
};

// 31789 Righteous Defense (spell_pal_righteous_defense, PAL l.1127–1176; S6a Task 8):
// - CheckCast (l.1137–1150): a player caster (the runner's casters are); an explicit target friendly to the caster with attackers (getAttackers:
//   the creatures whose victim it is), else SPELL_FAILED_BAD_TARGETS ("target", actionBar.ts's BAD_TARGETS).
// - Effect 1's TRIGGER_SPELL (of the absent 31980, at TARGET_UNIT_CASTER): prevented at the launch (l.1153–1156; an absent trigger does
//   nothing there anyway, SE l.931–937) and at the hit cast as 31790 at the hit unit (l.1158–1163): the caster himself. That cast fails:
//   it is not triggered by an aura, so Spell::CheckCast checks its explicit target (S l.6097–6106), and 31790's TARGET_UNIT_TARGET_ENEMY
//   needs a valid attack target (SpellInfo::CheckExplicitTarget, SpellInfo.cpp l.1884–1900: SPELL_FAILED_BAD_TARGETS, reported as
//   DONT_REPORT under TRIGGERED_DONT_REPORT_CAST_ERROR, S l.4857–4858). The reference capture shows it so (S6b, paritypal-defense.json:
//   SMSG_CAST_FAILED 31790 result 27 after each Righteous Defense, and no 31790 on him). Nothing happens.
// - Effect 0's DUMMY is EffectDummy's family case (SE l.738–766, cast.ts effectHit): 31790 at up to 3 attackers.
spellScripts["spell_pal_righteous_defense"] = {
  checkCast: (world, caster, explicit) => {
    if (caster.kind !== "player") throw new Error(`${caster.name}: Righteous Defense from a creature (SPELL_FAILED_DONT_REPORT, PAL l.1140–1141) is not built`);
    if (!explicit || !isValidAssistTarget(world, caster, explicit) || !inWorld(world).some((u) => u.alive && u.kind !== "player" && victim(world, u) === explicit.id)) return "target";
    return null;
  },
  effectHitTarget: {
    1: (_world, caster, target) => {
      if (target !== caster) throw new Error(`Righteous Defense's effect 1 at ${target.name}, not its caster: not built`);
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pal_righteous_defense,
};

/** SPELL_PALADIN_DIVINE_PLEA (PAL enum). */
const DIVINE_PLEA = 54428;
// 63521 Guarded by the Light (spell_pal_guarded_by_the_light, PAL l.793–815; S6a Task 9): the talent 53585's PROC_TRIGGER_SPELL (its effect
// 2; spell_proc 53585: SpellTypeMask 1, SpellPhaseMask 2, the DBC's procFlags) casts it on his melee hits. OnEffectHitTarget of effect 0
// (SCRIPT_EFFECT), HandleScriptEffect (l.802–807): the caster's Divine Plea, if held (GetAura by id, any caster: his own), has
// Aura::RefreshDuration (auras.ts refreshDuration: back to its maximum, the tick timer running on). It prevents nothing; EffectScriptEffect
// has no case for 63521 (SE l.4024 on). Divine Plea thus runs permanently on a tank who keeps hitting [Fable, 5 Dec 2026, answer 8].
spellScripts["spell_pal_guarded_by_the_light"] = {
  effectHitTarget: {
    0: (world, caster, _target, _spell, _value, at) => {
      const plea = caster.auras.find((a) => a.spell === DIVINE_PLEA);
      if (plea) refreshDuration(world, caster, plea, at);
    },
  },
  casts: SCRIPT_CASTS.spell_pal_guarded_by_the_light,
};

/** PAL_SPELL_ARDENT_DEFENDER_DEBUFF, _HEAL (PAL l.335–339). */
const ARDENT_DEFENDER_DEBUFF = 66233, ARDENT_DEFENDER_HEAL = 66235;

// -31850 Ardent Defender (spell_pal_ardent_defender, PAL l.320–397; Durgur's rank 3 is 31852; S6a Task 10). [Fable's reading, 5 Dec 2026]
// - Load (l.357–362): healPct = Effects[EFFECT_1].CalcValue(), absorbPct = Effects[EFFECT_0].CalcValue() (no caster: no spell mods); a
//   player owner only.
// - CalculateAmount (l.364–368): unlimited (−1).
// - Absorb (l.370–389): remainingHealth = int32(GetHealth() − damage); allowedHealth = CountPctFromMaxHealth(35). A killing hit without
//   66233 is absorbed whole and 66235 heals CountPctFromMaxHealth(uint32(healPct × pctFromDefense)), pctFromDefense = 1 at or above
//   level × 5 + 140 defense (GetDefenseSkillValue: the skill with the rating's, avoidance.ts), else float(defense) / float(required), cast
//   with the aura effect (l.374–381); its 66233 is spell_linked_spell's cast link of 66235 (type 0, S l.4204–4215; cast.ts castLinks).
//   Else below 35 %: CalculatePct(the part under 35 %, all of it when already under, absorbPct) (l.382–388).
auraScripts["spell_pal_ardent_defender"] = {
  calcAmount: { 0: () => -1 },
  absorb: {
    0: (c, absorb) => {
      const victim = c.holder;
      if (victim.kind !== "player") return absorb; // Load returns false for a creature owner: no script.
      const healPct = plainValue(c.spell, 1), absorbPct = plainValue(c.spell, 0);
      const remaining = victim.hp - c.damage;
      const allowed = pctOfMaxHealth(victim, 35);
      if (remaining <= 0 && !holds(victim, ARDENT_DEFENDER_DEBUFF)) {
        const defense = Math.trunc(avoidanceSheet(victim).defense);
        const required = victim.level * 5 + 140;
        const share = defense >= required ? 1 : Math.fround(defense / required);
        const heal = pctOfMaxHealth(victim, Math.trunc(Math.fround(healPct * share)));
        castTriggered(c.world, victim, victim, ARDENT_DEFENDER_HEAL, c.at, { amounts: { 0: heal }, triggeredBy: c.spell, ...(c.held ? { byAura: { holder: victim, held: c.held, effect: 0 } } : {}) });
        return c.damage;
      }
      if (remaining < allowed) return pctOf(victim.hp < allowed ? c.damage : allowed - remaining, absorbPct);
      return absorb;
    },
  },
  casts: SCRIPT_CASTS.spell_pal_ardent_defender,
};

/** SPELL_PALADIN_SACRED_SHIELD_TRIGGER, SPELL_PALADIN_T8_HOLY_4P_BONUS (PAL l.160–161); the ICC buffs' icons (PAL enum). */
const SACRED_SHIELD_TRIGGER = 58597, T8_HOLY_4P = 64895, ICON_STRENGTH_OF_WRYNN = 1704, ICON_HELLSCREAMS_WARSONG = 937;
// 53601 Sacred Shield on its target (spell_pal_sacred_shield_dummy, PAL l.1866–1906; S6a Task 10): OnEffectProc of effect 0 (DUMMY; spell_proc
// 53601: TAKEN_DAMAGE): PreventDefaultAction; no caster in the world: nothing; while its cooldown runs: nothing; else the cooldown is the
// effect's amount in seconds (Divine Guardian's EFFECT1 +20 % makes 7), the T8 holy 4P's instead (not held: an error), and the caster casts
// 58597 at the target with the aura effect. The cooldown is the aura's own member (std::chrono::steady_clock in AzerothCore; world time
// here [Fable, 5 Dec 2026]), in Aura.scripts.
auraScripts["spell_pal_sacred_shield_dummy"] = {
  effectProc: {
    0: (c) => {
      if (!c.world.units[c.held?.source ?? c.holder.id]) return "prevent";
      const caster = c.caster;
      const state = c.held ? ((c.held.scripts ??= {})["spell_pal_sacred_shield_dummy"] ??= {}) : scriptState(c.holder);
      if ((state["cooldownEnd"] ?? -1) > c.ev.at) return "prevent";
      if (auraEffectsOf(caster).some((e) => e.spell === T8_HOLY_4P && e.i === 0 && e.source === caster.id)) throw new Error(`${caster.name}: the T8 holy 4P's Sacred Shield cooldown (PAL l.1892–1893) is not built`);
      state["cooldownEnd"] = c.ev.at + c.amount(0) * 1000;
      castTriggered(c.world, caster, c.holder, SACRED_SHIELD_TRIGGER, c.ev.at, { triggeredBy: c.spell, ...(c.held ? { byAura: { holder: c.holder, held: c.held, effect: 0 } } : {}) });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pal_sacred_shield_dummy,
};
// 58597 Sacred Shield's absorb (spell_pal_sacred_shield, PAL l.281–318): DoEffectCalcAmount of effect 0 (SCHOOL_ABSORB), with a caster:
// bonus = CalculatePct(SpellBaseHealingBonusDone(school), 75.0f) in float (l.289); ApplyEffectModifiers (ALL_EFFECTS, then EFFECT1:
// Divine Guardian's +20 %, U l.11396–11414) on it (l.292); × CalculateLevelPenalty (l.293); amount += int32(bonus) (l.295). Arena and
// battleground dampening are not reached (l.297–302). The ICC buff's percent (Strength of Wrynn or Hellscream's Warsong, MOD_HEALING_DONE_PERCENT
// of family 0 at its icon, effect 2): AddPct on the integer amount (l.305–308).
auraScripts["spell_pal_sacred_shield"] = {
  calcAmount: {
    0: (c) => {
      const spell = spellInfo(c.spell);
      let bonus = Math.fround(Math.fround(healingPowerOf(c.caster, spell) * 75) / 100);
      bonus = applyModF(c.caster, spell, OP.EFFECT1, applyModF(c.caster, spell, OP.ALL_EFFECTS, bonus));
      bonus = Math.fround(bonus * levelPenalty(c.caster, spell));
      let amount = c.amount + Math.trunc(bonus);
      const icc = auraEffectAmountByIcon(c.caster, AURA_MOD_HEALING_DONE_PERCENT, 0, ICON_STRENGTH_OF_WRYNN, 2) ?? auraEffectAmountByIcon(c.caster, AURA_MOD_HEALING_DONE_PERCENT, 0, ICON_HELLSCREAMS_WARSONG, 2);
      if (icc) amount = addPct(amount, icc.amount, true);
      return amount;
    },
  },
  casts: SCRIPT_CASTS.spell_pal_sacred_shield,
};
/** SPELL_AURA_MOD_HEALING_DONE_PERCENT 136 (SAD). */
const AURA_MOD_HEALING_DONE_PERCENT = 136;

// 64205 Divine Sacrifice (spell_pal_divine_sacrifice, PAL l.604–647; S6a Task 10). Its SPLIT_DAMAGE_PCT 30 % is absorb.ts splitDamage.
// - Load (l.611–627): a player caster; groupSize = the group's GetMembersCount, 1 without a group; remainingAmount =
//   CountPctFromMaxHealth(Effects[EFFECT_2].CalcValue(caster)) × groupSize; minHpPct = Effects[EFFECT_1].CalcValue(caster). Here at the
//   owner's apply (AfterEffectApply of effect 0), kept on its aura (Aura.scripts). [I] GetMembersCount is the raid group's whole membership:
//   the players in the world that are in a group (Unit.group); the default raid's ten.
// - Split (l.629–637): remainingAmount −= splitAmount; at or below 0, or the caster's health percent (100 × health / maximum, float) below
//   minHpPct, the caster's 64205 goes (RemoveAura by id, AURA_REMOVE_BY_DEFAULT). The split itself stays as it was.
auraScripts["spell_pal_divine_sacrifice"] = {
  afterApply: {
    0: (world, holder, aura) => {
      if (aura.source !== holder.id || aura.area !== undefined) return;
      if (holder.kind !== "player") throw new Error(`aura ${aura.spell}: Divine Sacrifice from a creature (Load returns false, PAL l.613–622) is not built`);
      const group = holder.group === undefined ? 1 : inWorld(world).filter((u) => u.kind === "player" && u.group !== undefined).length;
      (aura.scripts ??= {})["spell_pal_divine_sacrifice"] = { remaining: pctOfMaxHealth(holder, plainValue(aura.spell, 2)) * group, minHpPct: plainValue(aura.spell, 1) };
    },
  },
  split: {
    0: (c, split) => {
      const own = c.caster.auras.find((a) => a.spell === c.spell && a.source === c.caster.id && a.area === undefined);
      const state = own?.scripts?.["spell_pal_divine_sacrifice"];
      if (!own || !state) throw new Error(`aura ${c.spell}: Divine Sacrifice's split without its caster's own aura and its Load`);
      state["remaining"] = state["remaining"]! - split;
      const pct = Math.fround(Math.fround(100 * c.caster.hp) / c.caster.maxHp);
      if (state["remaining"]! <= 0 || pct < state["minHpPct"]!) removeAuraEntry(c.world, c.caster, own, "default", c.at);
      return split;
    },
  },
  casts: SCRIPT_CASTS.spell_pal_divine_sacrifice,
};

/** SPELL_PALADIN_FORBEARANCE, _AVENGING_WRATH_MARKER, _IMMUNE_SHIELD_MARKER, _GLYPH_OF_DIVINITY, _LAY_ON_HANDS_R1 (PAL enum). */
const FORBEARANCE = 25771, AVENGING_WRATH_MARKER = 61987, IMMUNE_SHIELD_MARKER = 61988, GLYPH_OF_DIVINITY = 54939, LAY_ON_HANDS_R1 = 633;
// -633 Lay on Hands (spell_pal_lay_on_hands, PAL l.1041–1125; Durgur's 48788; S6a Task 10):
// - CheckCast (l.1081–1095): at himself under Forbearance, the Avenging Wrath marker or the immune shield marker: SPELL_FAILED_TARGET_AURASTATE
//   ("aura"). Glyph of Divinity's mana reading (l.1091–1093) is for the branch below.
// - OnEffectHitTarget of effect 0 (HEAL_MAX_HEALTH, l.1063–1079): SetHitHeal(SpellHealingBonusTaken(caster's maximum health) − that maximum)
//   before EffectHealMaxHealth adds the maximum (SE l.3929–3935, cast.ts hitTarget): the heal is the maximum after the healing taken, and
//   Divine Plea's −50 % (a done modifier) does not act on it [Fable, 5 Dec 2026].
// - AfterHit (l.1097–1114): at himself, Forbearance and the two markers cast at himself, triggered; at another with Glyph of Divinity (not
//   held: an error), its 54986.
spellScripts["spell_pal_lay_on_hands"] = {
  checkCast: (_world, caster, explicit) => {
    if (explicit === caster && [FORBEARANCE, AVENGING_WRATH_MARKER, IMMUNE_SHIELD_MARKER].some((id) => holds(caster, id))) return "aura";
    return null;
  },
  checkCastResults: { aura: "SPELL_FAILED_TARGET_AURASTATE" },
  healHitTarget: {
    0: (_world, caster, target, spell) => healingTaken(caster, target, spell, caster.maxHp) - caster.maxHp,
  },
  afterHit: (world, caster, target, spell, _ctx, at) => {
    if (caster === target) {
      for (const id of [FORBEARANCE, AVENGING_WRATH_MARKER, IMMUNE_SHIELD_MARKER]) castTriggered(world, caster, caster, id, at);
    } else if (holds(caster, GLYPH_OF_DIVINITY) && spell.id !== LAY_ON_HANDS_R1) throw new Error(`${caster.name}: Glyph of Divinity's mana (PAL l.1106–1113) is not built`);
  },
  casts: SCRIPT_CASTS.spell_pal_lay_on_hands,
};

// -1022 Hand of Protection (spell_pal_hand_of_protection, PAL l.1452–1479; charmed runners Task 11, beside spell_pal_immunities below):
// CheckCast (l.1456–1473): a caster whose selection (Unit::GetTarget, UNIT_FIELD_TARGET) is none or himself passes; else a stunned caster
// (HasStunAura) fails with SPELL_FAILED_STUNNED, a confused one (HasConfuseAura) with SPELL_FAILED_CONFUSED, a fleeing one
// (UNIT_FLAG_FLEEING) with SPELL_FAILED_FLEEING. The selection is the unit he attacks (Unit::Attack's SetTarget, U l.7200: the charm AI's
// victim), else the cast's explicit target [I: a player's client selection is not modelled].
spellScripts["spell_pal_hand_of_protection"] = {
  checkCast: (_world, caster, explicit) => {
    const attacked = casterState(caster)?.melee.target ?? null;
    const selection = attacked ?? explicit?.id ?? null;
    if (selection === null || selection === caster.id) return null;
    const control = controlStateOf(caster);
    if (control === "stun") return { refusal: "aura", result: "SPELL_FAILED_STUNNED" };
    if (control === "confuse") return { refusal: "aura", result: "SPELL_FAILED_CONFUSED" };
    if (control === "flee") return { refusal: "aura", result: "SPELL_FAILED_FLEEING" };
    return null;
  },
  casts: [],
};

// 498 Divine Protection (spell_pal_immunities, PAL l.2047–2094; also Divine Shield and the Hand of Protection, not in S6):
// - CheckCast (l.2062–2076): its target (the explicit one, else the caster) under Forbearance or the Avenging Wrath marker:
//   SPELL_FAILED_TARGET_AURASTATE ("aura").
// - AfterHit (l.2078–2087): the caster adds Forbearance and the two markers to the hit unit (Unit::AddAura, not a cast).
spellScripts["spell_pal_immunities"] = {
  checkCast: (_world, caster, explicit) => {
    const target = explicit ?? caster;
    return holds(target, FORBEARANCE) || holds(target, AVENGING_WRATH_MARKER) ? "aura" : null;
  },
  checkCastResults: { aura: "SPELL_FAILED_TARGET_AURASTATE" },
  afterHit: (world, caster, target, _spell, _ctx, at) => {
    for (const id of [FORBEARANCE, AVENGING_WRATH_MARKER, IMMUNE_SHIELD_MARKER]) applyAura(world, caster, target, spellInfo(id), at, unitRng(world, caster));
  },
  casts: SCRIPT_CASTS.spell_pal_immunities,
};

// 53385 Divine Storm (spell_pal_divine_storm, PAL l.649–677; the Retribution Paladin, 11 Dec 2026): Load's healPct is Effects[EFFECT_1].CalcValue
// (GetCaster()) (l.660–664: with the caster's spell mods, damage.ts calcValue); AfterHit (l.666–671) at each hit unit but the caster casts 54171
// at himself, triggered, its base point 0 (GetHitDamage() × healPct) / 100 in integers.
spellScripts["spell_pal_divine_storm"] = {
  afterHit: (world, caster, target, spell, _ctx, at, damage) => {
    if (target === caster) return;
    const healPct = calcValue(caster, { ...recordOf(spell.id)!, id: spell.id }, 1, unitRng(world, caster));
    castTriggered(world, caster, caster, DIVINE_STORM_DUMMY, at, { amounts: { 0: Math.trunc((damage * healPct) / 100) } });
  },
  casts: SCRIPT_CASTS.spell_pal_divine_storm,
};

// 54171 Divine Storm (Dummy) (spell_pal_divine_storm_dummy, PAL l.679–711): OnObjectAreaTargetSelect of effect 0 at TARGET_UNIT_CASTER_AREA_RAID
// (l.689–693) RandomResize(list, MaxAffectedTargets) (Containers.h l.79–109: one urand(1, left) a candidate, from the caster's source) and
// keeps the count; OnEffectHitTarget of the DUMMY (l.694–701) casts 54172 at the hit unit, triggered, its base point 0 the effect's value
// / the count (int32).
const DIVINE_STORM_DUMMY = 54171, DIVINE_STORM_HEAL = 54172;
const divineStormCount = new WeakMap<Unit, number>();
spellScripts["spell_pal_divine_storm_dummy"] = {
  areaTargets: {
    0: (world, caster, targets) => {
      const max = spellInfo(DIVINE_STORM_DUMMY).cast.maxTargets;
      let kept = targets;
      if (targets.length > max) {
        const rng = unitRng(world, caster);
        kept = [];
        let keep = max, left = targets.length;
        for (const u of targets) { if (range(rng, 1, left) <= keep) { kept.push(u); keep--; } left--; }
      }
      divineStormCount.set(caster, kept.length);
      return kept;
    },
  },
  effectHitTarget: {
    0: (world, caster, target, _spell, value, at) => {
      const count = divineStormCount.get(caster) ?? 0;
      if (!count) return;
      castTriggered(world, caster, target, DIVINE_STORM_HEAL, at, { amounts: { 0: Math.trunc(value / count) } });
    },
  },
  casts: SCRIPT_CASTS.spell_pal_divine_storm_dummy,
};

// 31884 Avenging Wrath (spell_pal_avenging_wrath, PAL l.473–509): AfterEffectApply of effect 0 (MOD_DAMAGE_PERCENT_DONE, HANDLE_REAL;
// l.488–497): with a rank of Sanctified Wrath (first rank 53375), its effect 2's amount as both base points of 57318, cast at the holder,
// triggered by that aura effect; AfterEffectRemove (l.499–502) removes 57318.
const SANCTIFIED_WRATH = 57318, SANCTIFIED_WRATH_R1 = 53375;
auraScripts["spell_pal_avenging_wrath"] = {
  afterApply: { 0: (world, holder, _aura, at) => {
    const ranks = chainOf(SANCTIFIED_WRATH_R1);
    const talent = auraEffectsOf(holder).find((e) => ranks.includes(e.spell) && e.i === 2);
    if (!talent) return;
    castTriggered(world, holder, holder, SANCTIFIED_WRATH, at, { amounts: { 0: talent.amount, 1: talent.amount }, triggeredBy: talent.spell });
  } },
  afterRemove: { 0: (world, holder, _aura, _mode, at) => {
    for (const a of holder.auras.filter((x) => x.spell === SANCTIFIED_WRATH)) removeAuraEntry(world, holder, a, "default", at);
  } },
  casts: SCRIPT_CASTS.spell_pal_avenging_wrath,
};

// -31876 Judgements of the Wise (spell_pal_judgements_of_the_wise, PAL l.1243–1264; spell_proc -31876: a paladin spell with flags[0] 0x800000,
// the judgements' damage, damage type, hit phase): OnEffectProc of effect 0 (DUMMY) casts 31930 (its mana) and Replenishment 57669 at the
// holder, triggered by that aura effect; PreventDefaultAction.
auraScripts["spell_pal_judgements_of_the_wise"] = {
  effectProc: {
    0: (c) => {
      castTriggered(c.world, c.holder, c.holder, 31930, c.ev.at, { triggeredBy: c.spell });
      castTriggered(c.world, c.holder, c.holder, 57669, c.ev.at, { triggeredBy: c.spell });
      return "prevent";
    },
  },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_pal_judgements_of_the_wise,
};

// -53501 Sheath of Light (spell_pal_sheath_of_light, PAL l.1299–1335): CheckProc (l.1308–1312) a heal above 0; OnEffectProc of effect 1
// (DUMMY; l.1314–1328): CalculatePct(int32 heal, the effect's amount) / 54203's GetMaxTicks, cast by the actor at the action target as
// 54203's base point 0, triggered by that aura effect; PreventDefaultAction.
const SHEATH_OF_LIGHT_HOT = 54203;
auraScripts["spell_pal_sheath_of_light"] = {
  checkProc: (c) => !!c.ev.heal,
  effectProc: {
    1: (c) => {
      if (!c.ev.target) return "prevent";
      const amount = Math.trunc(pctOf(c.ev.heal!, c.amount(1)) / maxTicks(spellInfo(SHEATH_OF_LIGHT_HOT)));
      castTriggered(c.world, c.ev.actor, c.ev.target, SHEATH_OF_LIGHT_HOT, c.ev.at, { amounts: { 0: amount }, triggeredBy: c.spell });
      return "prevent";
    },
  },
  prevents: [1],
  casts: SCRIPT_CASTS.spell_pal_sheath_of_light,
};

// -53380 Righteous Vengeance (spell_pal_righteous_vengeance, PAL l.1266–1297): OnEffectProc of effect 0 (DUMMY): without an action target or
// damage nothing; CalculatePct(int32 damage, the effect's amount) / 4, then the action target's CastDelayedSpellWithPeriodicAmount(the holder,
// 61840, PERIODIC_DAMAGE, that amount) (scripts/delayedPeriodic.ts); PreventDefaultAction.
const RIGHTEOUS_VENGEANCE_DOT = 61840;
auraScripts["spell_pal_righteous_vengeance"] = {
  effectProc: {
    0: (c) => {
      if (!c.ev.target || !c.ev.damage) return "prevent";
      castDelayedWithPeriodicAmount(c.world, c.ev.target, c.holder, RIGHTEOUS_VENGEANCE_DOT, Math.trunc(pctOf(c.ev.damage, c.amount(0)) / 4), c.ev.at);
      return "prevent";
    },
  },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_pal_righteous_vengeance,
};

// -20473 Holy Shock (spell_pal_holy_shock, PAL l.891–949; the Holy Paladin, 11 Dec 2026):
// - CheckCast (l.925–942): no explicit unit is SPELL_FAILED_BAD_TARGETS; a target the caster is not friendly to must be a valid attack target
//   (BAD_TARGETS) and in front of him (isInFront, π: SPELL_FAILED_UNIT_NOT_INFRONT). IsFriendlyTo [I]: not an enemy (friendly.ts isEnemyOf).
// - OnEffectHitTarget of effect 0 (DUMMY; l.912–923): at a friend the healing of the same rank (first rank 25914), else the damage (25912),
//   cast at the hit unit, triggered.
const HOLY_SHOCK_R1 = 20473, HOLY_SHOCK_DAMAGE_R1 = 25912, HOLY_SHOCK_HEAL_R1 = 25914;
const holyShockOf = (first: number, spell: number): number => {
  const rank = chainOf(HOLY_SHOCK_R1).indexOf(spell);
  const id = chainOf(first)[rank];
  if (rank < 0 || id === undefined) throw new Error(`spell ${spell}: Holy Shock's rank in ${first}'s chain (GetSpellWithRank) is not exported`);
  return id;
};
spellScripts["spell_pal_holy_shock"] = {
  checkCast: (world, caster, explicit) => {
    if (!explicit) return "target";
    if (isEnemyOf(world, caster, explicit) && !hasInArc(caster, explicit, Math.PI)) return "facing";
    return null;
  },
  checkCastResults: { target: "SPELL_FAILED_BAD_TARGETS", facing: "SPELL_FAILED_UNIT_NOT_INFRONT" },
  effectHitTarget: {
    0: (world, caster, target, spell, _value, at) => {
      castTriggered(world, caster, target, holyShockOf(isEnemyOf(world, caster, target) ? HOLY_SHOCK_DAMAGE_R1 : HOLY_SHOCK_HEAL_R1, spell.id), at);
    },
  },
  casts: SCRIPT_CASTS.spell_pal_holy_shock,
};

// 53563 Beacon of Light (spell_pal_beacon_of_light, PAL l.447–470): its PERIODIC_TRIGGER_SPELL tick (effect 0) is the aura's owner's: the
// holder casts the trigger (Light's Beacon 53651) at itself, triggered, with itself as the original caster (l.456–464); prevent the default.
spellScripts["spell_pal_beacon_of_light"] = { casts: SCRIPT_CASTS.spell_pal_beacon_of_light };
auraScripts["spell_pal_beacon_of_light"] = {
  effectPeriodic: {
    0: ({ world, holder, at }) => {
      castTriggered(world, holder, holder, spellInfo(BEACON_OF_LIGHT).effects[0]!.trigger, at, { originalCaster: holder.id });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pal_beacon_of_light,
};

// 53651 Light's Beacon (spell_pal_light_s_beacon, PAL l.~1160–1225), held by the raid around the beacon (its caster):
// - CheckProc: not when the healed holder is itself the actor's beacon (HasAura(53563, actor)).
// - OnEffectProc of effect 0 (DUMMY), the default prevented: a heal above 0 of a spell; the copy by the source's chain (Holy Light 635's
//   53652, Flash of Light 19750's 53653, else Holy Shock's 53654); of the actor's maximum health for Lay on Hands 633's chain, else of
//   GetHealBeforeTakenMods; CalculatePct by the effect's amount; cast by the actor at the beacon (GetCaster) while it still holds the actor's
//   53563, triggered, base point 0 the heal, with the actor as the original caster.
const BEACON_OF_LIGHT = 53563, HOLY_LIGHT_R1 = 635, FLASH_OF_LIGHT_R1 = 19750;
const BEACON_HL = 53652, BEACON_FOL = 53653, BEACON_HS = 53654;
const holdsBeaconOf = (unit: Unit, actor: Unit): boolean => unit.auras.some((a) => a.spell === BEACON_OF_LIGHT && a.source === actor.id);
spellScripts["spell_pal_light_s_beacon"] = { casts: SCRIPT_CASTS.spell_pal_light_s_beacon };
auraScripts["spell_pal_light_s_beacon"] = {
  checkProc: ({ holder, ev }) => !holdsBeaconOf(holder, ev.actor),
  effectProc: {
    0: (c) => {
      const { world, ev } = c;
      if (!ev.spell || !ev.heal) return "prevent";
      const healSpell = chainOf(HOLY_LIGHT_R1).includes(ev.spell.id) ? BEACON_HL : chainOf(FLASH_OF_LIGHT_R1).includes(ev.spell.id) ? BEACON_FOL : BEACON_HS;
      let amount: number;
      if (chainOf(LAY_ON_HANDS_R1).includes(ev.spell.id)) amount = ev.actor.maxHp;
      else {
        if (ev.healBeforeTaken === undefined) throw new Error(`spell ${ev.spell.id}: Light's Beacon without the heal before the taken modifiers`);
        amount = ev.healBeforeTaken;
      }
      const heal = Math.trunc(pctOf(amount, c.amount(0)));
      const beacon = c.caster;
      if (!holdsBeaconOf(beacon, ev.actor)) return "prevent";
      castTriggered(world, ev.actor, beacon, healSpell, ev.at, { amounts: { 0: heal }, originalCaster: ev.actor.id });
      return "prevent";
    },
  },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_pal_light_s_beacon,
};

// 20165 Seal of Light, 20166 Seal of Wisdom (spell_pal_seal_of_light, PAL l.265–279): CheckProc: not on the actor himself (Divine Storm's
// self hit) and not for a spell of family flag [0] 0x20000000 (flag96::HasFlag reads part 0; Righteous Vengeance).
spellScripts["spell_pal_seal_of_light"] = { casts: SCRIPT_CASTS.spell_pal_seal_of_light };
auraScripts["spell_pal_seal_of_light"] = {
  checkProc: ({ ev }) => ev.actor !== ev.target && !(ev.spell && (ev.spell.familyFlags[0]! & 0x20000000)),
  casts: SCRIPT_CASTS.spell_pal_seal_of_light,
};

// 6940 Hand of Sacrifice (spell_pal_hand_of_sacrifice, PAL l.849–865): CheckCast: no explicit unit, or one holding Divine Sacrifice
// 64205, is SPELL_FAILED_TARGET_AURASTATE.
spellScripts["spell_pal_hand_of_sacrifice"] = {
  checkCast: (_world, _caster, explicit) => (!explicit || explicit.auras.some((a) => a.spell === 64205) ? "aura" : null),
  checkCastResults: { aura: "SPELL_FAILED_TARGET_AURASTATE" },
  casts: SCRIPT_CASTS.spell_pal_hand_of_sacrifice,
};

// -20210 Illumination (spell_pal_illumination, PAL l.2003–2041): OnEffectProc of effect 0 (PROC_TRIGGER_SPELL), the default prevented:
// for a heal of a spell, the original spell (Holy Shock's heal, family flag [1] 0x00010000: the Holy Shock of its rank; else the heal's own);
// its base cost ManaCost + int32(CalculatePct(GetCreateMana, ManaCostPercentage)); CalculatePct of it by the talent's effect 1 CalcValue;
// cast by the actor at himself (Illumination 20272, triggered, base point 0 that amount).
const ILLUMINATION_ENERGIZE = 20272;
spellScripts["spell_pal_illumination"] = { casts: SCRIPT_CASTS.spell_pal_illumination };
auraScripts["spell_pal_illumination"] = {
  effectProc: {
    0: ({ world, spell, ev }) => {
      if (ev.heal === undefined || !ev.spell) return "prevent";
      const healRank = chainOf(HOLY_SHOCK_HEAL_R1).indexOf(ev.spell.id);
      if ((ev.spell.familyFlags[1]! & 0x00010000) && healRank < 0) throw new Error(`spell ${ev.spell.id}: a Holy Shock heal outside 25914's chain`);
      const original = ev.spell.familyFlags[1]! & 0x00010000 ? spellInfo(chainOf(HOLY_SHOCK_R1)[healRank]!) : ev.spell;
      const actor = ev.actor;
      if (!actor.sheet) throw new Error(`${actor.name}: Illumination's GetCreateMana needs a sheet`);
      const baseCost = original.cast.manaCost + Math.trunc(pctOf(actor.sheet.baseMana, original.cast.manaCostPct));
      const bp = Math.trunc(pctOf(baseCost, plainValue(spell, 1)));
      castTriggered(world, actor, actor, ILLUMINATION_ENERGIZE, ev.at, { amounts: { 0: bp } });
      return "prevent";
    },
  },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_pal_illumination,
};

// -20234 Improved Lay on Hands (spell_pal_improved_lay_of_hands, PAL l.1822–1841): OnEffectProc of effect 0 (PROC_TRIGGER_SPELL), the
// default prevented: the action target casts the effect's trigger (Lay on Hands' armour 20236 at rank 2) at itself, triggered, with the
// talent's holder as the original caster.
spellScripts["spell_pal_improved_lay_of_hands"] = { casts: SCRIPT_CASTS.spell_pal_improved_lay_of_hands };
auraScripts["spell_pal_improved_lay_of_hands"] = {
  effectProc: {
    0: ({ world, holder, spell, ev }) => {
      if (!ev.target) throw new Error(`aura ${spell}: Improved Lay on Hands without an action target`);
      // The talent is a passive aura: its record has no cast (spellInfo is for castable spells), only the effect's trigger is read.
      const talent = recordOf(spell);
      if (!talent) throw new Error(`aura ${spell}: Improved Lay on Hands has no record`);
      castTriggered(world, ev.target, ev.target, talent.effects.find((e) => e.i === 0)!.trigger, ev.at, { originalCaster: holder.id });
      return "prevent";
    },
  },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_pal_improved_lay_of_hands,
};

// -53569 Infusion of Light (spell_pal_infusion_of_light, PAL l.1509–1561), OnEffectProc of effect 0 (PROC_TRIGGER_SPELL):
// - Flash of Light (family flag [0] 0x40000000, icon 242): the default prevented; for a heal above 0 at an action target holding Sacred
//   Shield 53601 (any caster's), bp0 = CalculatePct(GetHeal / duration (66922's maximum, in seconds), the talent's effect 2 CalcValue), with
//   the T9 Holy 4P bonus 67191's AddPct, cast by the holder at the target (66922, triggered, base point 0).
// - a heal of Flash of Light's flag [0] 0x200000 or Holy Shock's [1] 0x10000 that is not a crit: the default prevented.
// - else the default trigger (Infusion of Light's 54149).
const FLASH_OF_LIGHT_PROC = 66922, T9_HOLY_4P = 67191, SACRED_SHIELD = 53601;
spellScripts["spell_pal_infusion_of_light"] = { casts: SCRIPT_CASTS.spell_pal_infusion_of_light };
auraScripts["spell_pal_infusion_of_light"] = {
  effectProc: {
    0: (c) => {
      const { world, holder, ev } = c;
      const s = ev.spell;
      if (!s) return;
      if ((s.familyFlags[0]! & 0x40000000) && s.icon === 242) {
        if (!ev.heal) return "prevent";
        const target = ev.target;
        if (target && holds(target, SACRED_SHIELD)) {
          const duration = Math.trunc(spellInfo(FLASH_OF_LIGHT_PROC).cast.maxDuration / 1000);
          if (duration <= 0) return "prevent";
          let bp0 = pctOf(Math.trunc(ev.heal / duration), plainValue(c.spell, 2));
          const bonus = auraEffectsOf(holder).find((e) => e.spell === T9_HOLY_4P && e.i === 0);
          if (bonus) bp0 = addPct(bp0, bonus.amount, true);
          castTriggered(world, holder, target, FLASH_OF_LIGHT_PROC, ev.at, { amounts: { 0: bp0 } });
        }
        return "prevent";
      }
      if (((s.familyFlags[0]! & 0x200000) || (s.familyFlags[1]! & 0x10000)) && !(ev.hitMask & HIT.CRITICAL)) return "prevent";
      return;
    },
  },
  casts: SCRIPT_CASTS.spell_pal_infusion_of_light,
};

// -54936 Glyph of Holy Light's dummy aura (spell_pal_glyph_of_holy_light_dummy, PAL l.1758–1793): CheckProc a heal above 0; OnEffectProc
// of effect 0, the default prevented: the heal spell's effect 0 BasePoints + DieSides; the effective heal when at least that, else the heal;
// CalculatePct by the aura's amount; cast by the actor at the action target (54968, triggered, base point 0).
const GLYPH_OF_HOLY_LIGHT_HEAL = 54968;
spellScripts["spell_pal_glyph_of_holy_light_dummy"] = { casts: SCRIPT_CASTS.spell_pal_glyph_of_holy_light_dummy };
auraScripts["spell_pal_glyph_of_holy_light_dummy"] = {
  checkProc: ({ ev }) => !!ev.heal,
  effectProc: {
    0: (c) => {
      const { world, ev } = c;
      if (!ev.spell || !ev.target) throw new Error(`aura ${c.spell}: Glyph of Holy Light without a heal spell or an action target`);
      if (ev.gain === undefined) throw new Error(`spell ${ev.spell.id}: Glyph of Holy Light without the effective heal`);
      const e0 = recordOf(ev.spell.id)!.effects.find((e) => e.i === 0)!;
      // BasePoints + DieSides: the exported `points` holds the +1 of a die (damage.ts effectValue).
      const basePoints = e0.points - (e0.dieSides > 0 ? 1 : 0) + e0.dieSides;
      const amount = ev.gain >= basePoints ? ev.gain : ev.heal!;
      castTriggered(world, ev.actor, ev.target, GLYPH_OF_HOLY_LIGHT_HEAL, ev.at, { amounts: { 0: pctOf(amount, c.amount(0)) } });
      return "prevent";
    },
  },
  prevents: [0],
  casts: SCRIPT_CASTS.spell_pal_glyph_of_holy_light_dummy,
};

// 54968 Glyph of Holy Light's heal (spell_pal_glyph_of_holy_light, PAL l.771–791): OnObjectAreaTargetSelect of effect 0
// (TARGET_UNIT_DEST_AREA_ALLY): the explicit target removed; above MaxAffectedTargets, sorted by health percent (ascending) and cut.
spellScripts["spell_pal_glyph_of_holy_light"] = {
  areaTargets: {
    0: (_world, _caster, targets, _chosen, explicit) => {
      const kept = targets.filter((u) => u !== explicit);
      const max = spellInfo(GLYPH_OF_HOLY_LIGHT_HEAL).cast.maxTargets;
      return kept.length > max ? [...kept].sort(byHealthPct).slice(0, max) : kept;
    },
  },
  casts: SCRIPT_CASTS.spell_pal_glyph_of_holy_light,
};

// ---- The paladins' full kits (17 Dec 2026): Hand of Salvation, Seal of Righteousness. ----

/** SPELL_PALADIN_GLYPH_OF_SALVATION (PAL l.65). */
const GLYPH_OF_SALVATION = 63225;
// 1038 Hand of Salvation (spell_pal_hand_of_salvation, PAL l.868–888): DoEffectCalcAmount of effect 1 (MOD_DAMAGE_PERCENT_TAKEN): cast on
// himself, the Glyph of Salvation 63225's effect 0 amount subtracted. No premade has the glyph: an error if held there.
auraScripts["spell_pal_hand_of_salvation"] = {
  casts: SCRIPT_CASTS.spell_pal_hand_of_salvation,
  calcAmount: {
    1: (c) => {
      if (c.caster === c.holder && holds(c.caster, GLYPH_OF_SALVATION)) throw new Error(`${c.caster.name}: the Glyph of Salvation (PAL l.877–880) is not built`);
      return c.amount;
    },
  },
};

/** SPELL_PALADIN_SEAL_OF_RIGHTEOUSNESS (PAL l.72): the seal's holy damage. */
const SEAL_OF_RIGHTEOUSNESS_DAMAGE = 25742;
/** SPELL_AURA_MOD_DAMAGE_TAKEN 14 (SAD): SpellBaseDamageBonusTaken's flat part (U l.8764). Libram of Divine Purpose's icon 2025 (PAL l.1213). */
const MOD_DAMAGE_TAKEN = 14, LIBRAM_OF_DIVINE_PURPOSE_ICON = 2025;
/** SPELL_SCHOOL_MASK_HOLY (SharedDefines.h). */
const HOLY_MASK = 2;
// 20154, 21084 Seal of Righteousness (spell_pal_seal_of_righteousness, PAL l.1177–1240):
// - CheckProc (l.1187–1202): a proc target and a damage above 0; a judgement's damage (IsJudgementDamageSpell) procs while the target lives;
//   else the target alive, no triggering aura (GetTriggerAuraSpell: the event's spell cast by an aura) and the damage (or an absorb).
// - OnEffectProc of effect 0 (DUMMY, l.1204–1230): PreventDefaultAction; bp = max(0, int32((AP × 0.022 + 0.044 × holy) × GetAttackTime(BASE_ATTACK)
//   / 1000)), AP GetTotalAttackPowerValue(BASE_ATTACK), holy SpellBaseDamageBonusDone(HOLY) + the target's SpellBaseDamageBonusTaken(HOLY)
//   (its MOD_DAMAGE_TAKEN of holy: none on the bosses, an error if held) + Libram of Divine Purpose's (not worn: an error if held); the
//   holder casts 25742 at the proc target with base point 0 bp, triggered, with the aura effect; a judgement with Judgements of the Just
//   casts it a second time (l.1222–1229).
auraScripts["spell_pal_seal_of_righteousness"] = {
  casts: SCRIPT_CASTS.spell_pal_seal_of_righteousness,
  checkProc: (c) => {
    const target = c.ev.target;
    if (!target || !c.ev.damage) return false;
    if (isJudgementDamage(c.ev.spell)) return target.alive;
    if (c.ev.cast?.triggeredBy !== undefined) return false;
    return target.alive;
  },
  prevents: [0],
  effectProc: {
    0: (c) => {
      const holder = c.holder, target = c.ev.target!;
      if (!holder.sheet) throw new Error(`${holder.name}: Seal of Righteousness without a sheet`);
      if (auraEffectsOf(holder).some((e) => e.aura === AURA.DUMMY && e.i === 0 && e.family === FAMILY_PALADIN && recordOf(e.spell)?.icon === LIBRAM_OF_DIVINE_PURPOSE_ICON))
        throw new Error(`${holder.name}: Libram of Divine Purpose's holy power (PAL l.1212–1216) is not built`);
      if (auraEffectsOf(target).some((e) => e.aura === MOD_DAMAGE_TAKEN && (e.misc & HOLY_MASK)))
        throw new Error(`${target.name}: SpellBaseDamageBonusTaken of holy (U l.8764) in Seal of Righteousness is not built`);
      const f = Math.fround;
      const ap = f(totalAttackPower(holder.sheet));
      const holy = spellBaseDamageBonusDone(holder, HOLY_MASK);
      const { field, pct } = attackSpeedOf(holder, 0);
      const attackTime = Math.trunc(f(field / pct));
      const bp = Math.max(0, Math.trunc(f(f(f(f(ap * f(0.022)) + f(f(0.044) * holy)) * attackTime) / 1000)));
      const opts = { amounts: { 0: bp }, triggeredBy: c.spell, byAura: { holder, held: c.held, effect: 0 } };
      castTriggered(c.world, holder, target, SEAL_OF_RIGHTEOUSNESS_DAMAGE, c.ev.at, opts);
      if (isJudgementDamage(c.ev.spell) && hasJudgementsOfTheJust(holder)) castTriggered(c.world, holder, target, SEAL_OF_RIGHTEOUSNESS_DAMAGE, c.ev.at, opts);
      return "prevent";
    },
  },
};
