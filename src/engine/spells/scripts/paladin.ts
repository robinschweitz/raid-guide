// The paladin's AzerothCore scripts, from .pb-build/src/server/scripts/Spells/spell_paladin.cpp (PAL), registered by their
// spell_script_names names into hooks.ts: those the raid's model paladins reach (stage S3c1: Khaonan's heals through the runner reach
// Durgur's passive Spiritual Attunement; S5's judgement debuffs and Sanctuary), and the Protection Paladin's on the runner (stage S6a,
// docs/superpowers/plans/2026-12-05-prot-paladin-s6a.md: the seal and the judgements from Task 4 on).

import type { Unit } from "../../types.ts";
import { inWorld } from "../../world.ts";
import { victim } from "../../combat.ts";
import { isValidAssistTarget } from "../friendly.ts";
import { unitRng } from "../../rng.ts";
import { applyAura } from "../auras.ts";
import { auraScripts, spellScripts } from "../hooks.ts";
import { isPositiveSpell, PROC } from "../procs.ts";
import { casterState } from "../state.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { pctOf } from "./common.ts";
import { chainOf, POWER, rankOf, recordOf, spellInfo, type SpellInfo } from "../data.ts";
import { castTriggered } from "../cast.ts";
import { AURA, auraEffectsOf } from "../mods.ts";
import { SPELL_SPECIFIC, spellSpecificOf } from "../spellSpecific.ts";

/** SPELL_PALADIN_SPIRITUAL_ATTUNEMENT_MANA (PAL l.136). */
const SPIRITUAL_ATTUNEMENT_MANA = 31786;

// 31785 / 33776 Spiritual Attunement (PAL l.1401–1449):
// - CheckProc (l.1410–1426): healed by another unit (the actor not the holder), by a positive spell (SpellInfo::IsPositive), with an
//   effective heal (HealInfo::GetEffectiveHeal, the gain: procs.ts ProcEvent.gain) above 0.
// - HandleProc of effect 0 (l.1428–1442): PreventDefaultAction; the holder casts 31786 at itself with BASE_POINT0 = CalculatePct(the
//   effective heal, the effect's amount), triggered, with the aura effect, when that is not 0.
// - A model unit keeps no power (Fable's decision 5, 25 Nov 2026, as Revitalize's): nothing is given. A runner paladin's mana is not
//   built (no paladin kit): an error.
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
      const bp = pctOf(c.ev.gain!, c.amount(0));
      if (!bp || casterState(c.holder) === undefined) return "prevent";
      throw new Error(`${c.holder.name}: Spiritual Attunement's mana ${SPIRITUAL_ATTUNEMENT_MANA} on a runner paladin is not built (PAL l.1441)`);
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
          if (recordOf(e.amount)) { damageSpell = e.amount; break; }
        }
        castTriggered(world, caster, target, debuff, at);
        castTriggered(world, caster, target, damageSpell, at);
        if (auraEffectsOf(caster).some((e) => e.spell === IMPROVED_JUDGEMENT)) throw new Error(`${caster.name}: the T5 holy 2P ${IMPROVED_JUDGEMENT} (PAL l.984–988) is not built`);
        if (hasJudgementsOfTheJust(caster)) {
          castTriggered(world, caster, target, JUDGEMENTS_OF_THE_JUST, at);
          if (auraEffectsOf(caster).some((e) => e.spell === SEAL_OF_COMMAND && e.i === 0))
            throw new Error(`${caster.name}: Judgements of the Just's Seal of Command cleave (PAL l.996–1010) is not built: no Seal of Command is held in S6`);
        }
        return "prevent";
      },
    },
    casts: SCRIPT_CASTS[name],
  };
}
judgementScript("spell_pal_judgement_of_justice", 20184);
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

/** SPELL_PALADIN_RIGHTEOUS_DEFENSE_TAUNT (PAL enum). */
const RIGHTEOUS_DEFENSE_TAUNT = 31790;
// 31789 Righteous Defense (spell_pal_righteous_defense, PAL l.1127–1176; S6a Task 8):
// - CheckCast (l.1137–1150): a player caster (the runner's casters are); an explicit target friendly to the caster with attackers (getAttackers:
//   the creatures whose victim it is), else SPELL_FAILED_BAD_TARGETS ("target", actionBar.ts's BAD_TARGETS).
// - Effect 1's TRIGGER_SPELL (of the absent 31980, at TARGET_UNIT_CASTER): prevented at the launch (l.1153–1156; an absent trigger does
//   nothing there anyway, SE l.931–937) and at the hit cast as 31790 at the hit unit (l.1158–1163): the caster himself. 31790 at a friendly
//   player: EffectTaunt does nothing (CanHaveThreatList, SE l.3528–3532), and MOD_TAUNT's handler does nothing on a player (HandleModTaunt
//   SAE l.3604–3620): its aura is held 3 s and changes nothing.
// - Effect 0's DUMMY is EffectDummy's family case (SE l.738–766, cast.ts effectHit): 31790 at up to 3 attackers.
spellScripts["spell_pal_righteous_defense"] = {
  checkCast: (world, caster, explicit) => {
    if (caster.kind !== "player") throw new Error(`${caster.name}: Righteous Defense from a creature (SPELL_FAILED_DONT_REPORT, PAL l.1140–1141) is not built`);
    if (!explicit || !isValidAssistTarget(world, caster, explicit) || !inWorld(world).some((u) => u.alive && u.kind !== "player" && victim(world, u) === explicit.id)) return "target";
    return null;
  },
  effectHitTarget: {
    1: (world, caster, target, _spell, _value, at) => {
      if (target !== caster) throw new Error(`Righteous Defense's effect 1 at ${target.name}, not its caster: not built`);
      applyAura(world, caster, caster, spellInfo(RIGHTEOUS_DEFENSE_TAUNT), at, unitRng(world, caster));
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pal_righteous_defense,
};
