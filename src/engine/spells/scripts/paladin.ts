// The paladin's AzerothCore scripts the raid's model paladins reach (stage S3c1: Khaonan's heals through the runner reach Durgur's
// passive Spiritual Attunement), from .pb-build/src/server/scripts/Spells/spell_paladin.cpp (PAL),
// registered by their spell_script_names names into hooks.ts. No paladin casts through the runner (character/specs.ts KITS).

import { auraScripts } from "../hooks.ts";
import { isPositiveSpell } from "../procs.ts";
import { casterState } from "../state.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { pctOf } from "./common.ts";
import { POWER, recordOf } from "../data.ts";
import { castTriggered } from "../cast.ts";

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
