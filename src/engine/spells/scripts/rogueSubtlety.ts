// The Subtlety Rogue's AzerothCore scripts (17 Dec 2026, specs.ts SPECS["rogue:melee:subtlety"]), from
// .pb-build/src/server/scripts/Spells/spell_rogue.cpp (ROG) and spell_item.cpp (IT), registered by their spell_script_names names into
// hooks.ts. A file of its own beside scripts/rogue.ts (the Combat Rogue's), so that each rogue spec adds its scripts without touching the
// others'.

import { auraHooks, auraScripts, spellScripts } from "../hooks.ts";
import { casterState } from "../state.ts";
import { plainValue, POWER, recordOf } from "../data.ts";
import { castTriggered } from "../cast.ts";
import { pctOfMaxHealth } from "../heal.ts";
import { range, unitRng } from "../../rng.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { auraEffectsOf } from "../mods.ts";
import { removeAuraEntry } from "../../combat.ts";
import type { Aura, Unit, World } from "../../types.ts";

/** SPELLFAMILY_ROGUE 8; SPELL_ROGUE_GLYPH_OF_PREPARATION 56819 (ROG enum l.35). */
const FAMILY_ROGUE = 8, GLYPH_OF_PREPARATION = 56819;
/** SpellMgr.h l.58–63: the family flags Preparation reads. */
const VAN_EVAS_SPRINT = 0x00000860, COLDB_SHADOWSTEP = 0x00000240, KICK = 0x00000010, DISMANTLE = 0x00100000, BLADE_FLURRY = 0x40000000, BLADE_FLURRY_1 = 0x00000800;

/**
 * 14185 Preparation (spell_rog_preparation, ROG l.456–514), for a player caster (Load): OnEffectHitTarget of effect 0 (DUMMY), over the
 * caster's spell map, each rogue spell's cooldown ends (RemoveSpellCooldown: the spell's own entry) when its family flags hold Cold Blood or
 * Shadowstep ([1] 0x240) or Vanish, Evasion or Sprint ([0] 0x860); with the Glyph of Preparation also Dismantle ([1] 0x100000), Kick ([0]
 * 0x10) and Blade Flurry ([0] 0x40000000 and [1] 0x800). A spell off cooldown has no entry to remove: the walk over the runner's cooldowns
 * (CasterState.cooldowns, each the cast spell's own) is the walk over the spell map's cooling spells.
 */
spellScripts["spell_rog_preparation"] = {
  casts: SCRIPT_CASTS.spell_rog_preparation,
  effectHitTarget: {
    0: (_world, caster) => {
      if (caster.kind !== "player") throw new Error(`Preparation by ${caster.name}: its script loads for a player only (ROG l.461–464)`);
      const state = casterState(caster);
      if (!state) throw new Error(`Preparation by ${caster.name}: not a runner caster`);
      const glyph = caster.sheet?.auras.includes(GLYPH_OF_PREPARATION) === true || caster.auras.some((a) => a.spell === GLYPH_OF_PREPARATION);
      for (const key of Object.keys(state.cooldowns)) {
        const r = recordOf(Number(key));
        if (!r || r.family !== FAMILY_ROGUE) continue;
        const [f0, f1] = r.familyFlags;
        if ((f1! & COLDB_SHADOWSTEP) || (f0! & VAN_EVAS_SPRINT)) delete state.cooldowns[Number(key)];
        else if (glyph && ((f1! & DISMANTLE) || (f0! & KICK) || ((f0! & BLADE_FLURRY) && (f1! & BLADE_FLURRY_1)))) delete state.cooldowns[Number(key)];
      }
    },
  },
};

/** SPELL_ROGUE_CHEAT_DEATH_COOLDOWN 31231, SPELL_ROGUE_CHEATING_DEATH 45182 (ROG enum l.33–34). */
const CHEAT_DEATH_COOLDOWN = 31231, CHEATING_DEATH = 45182;

/**
 * -31228 Cheat Death (spell_rog_cheat_death, ROG l.166–215), for a player holder (Load; its absorbChance effect 0's CalcValue() without a
 * caster, data.ts plainValue): effect 0 SCHOOL_ABSORB, unlimited (CalculateAmount: −1, l.183–187). OnEffectAbsorb (l.189–208): nothing when the
 * damage left is below the holder's health, or while the spell cooldown of 31231 runs (HasSpellCooldown: the runner's cooldowns), or when
 * roll_chance_i(absorbChance) fails (`chance > irand(0, 99)`, Random.h; drawn last, from the holder's stream); else 31231 and 45182 at herself,
 * triggered, the 31231 cooldown for a minute (AddSpellCooldown, l.199), and the absorb: down to 10 % of her maximum health (CountPctFromMaxHealth),
 * or the whole damage when she is at or below it (l.201–207).
 */
auraScripts["spell_rog_cheat_death"] = {
  casts: SCRIPT_CASTS.spell_rog_cheat_death,
  calcAmount: { 0: () => -1 },
  absorb: {
    0: (c, absorb) => {
      const target = c.holder, state = casterState(target);
      if (target.kind !== "player" || !state) throw new Error(`aura ${c.spell} on ${target.name}: spell_rog_cheat_death loads for a player runner only (ROG l.178–182)`);
      const absorbChance = plainValue(c.spell, 0);
      if (c.damage < target.hp || (state.cooldowns[CHEAT_DEATH_COOLDOWN] ?? 0) > c.at || !(absorbChance > range(unitRng(c.world, target), 0, 99))) return absorb;
      castTriggered(c.world, target, target, CHEAT_DEATH_COOLDOWN, c.at);
      castTriggered(c.world, target, target, CHEATING_DEATH, c.at);
      state.cooldowns[CHEAT_DEATH_COOLDOWN] = c.at + 60_000;
      const health10 = pctOfMaxHealth(target, 10);
      return target.hp > health10 ? c.damage - target.hp + health10 : c.damage;
    },
  },
};

/** SPELL_ROGUE_HONOR_AMONG_THIEVES_TRIGGERED 51699 (ROG enum l.56–57; the talent's trigger 52916 is its effect's TriggerSpell). */
const HAT_TRIGGERED = 51699;

/**
 * 51698, 51700, 51701 Honor Among Thieves (spell_rog_honor_among_thieves, ROG l.957–993): the talent's APPLY_AREA_AURA_PARTY PROC_TRIGGER_SPELL
 * on the rogue's party (her own passive; the party members' through the provider table, providers.ts HAND_PROVIDERS), its procs by
 * spell_proc (TypeMask 3, PhaseMask FINISH, HitMask CRITICAL, Cooldown 1000 per holder).
 * - DoCheckProc: the aura's caster (the rogue) is there and does not hold 51699 (l.967–974).
 * - OnEffectProc of effect 0: PreventDefaultAction; the holder casts the effect's TriggerSpell (52916) at itself, triggered, by this aura
 *   effect, with the rogue as the original caster (l.976–986).
 */
auraScripts["spell_rog_honor_among_thieves"] = {
  casts: SCRIPT_CASTS.spell_rog_honor_among_thieves,
  prevents: [0],
  // GetCaster: the aura's caster in the world (a received party aura's provider, procs.ts candidatesOf), alive or not.
  checkProc: (c) => !c.caster.auras.some((a) => a.spell === HAT_TRIGGERED),
  effectProc: {
    0: (c) => {
      const trigger = recordOf(c.spell)!.effects.find((e) => e.i === 0)!.trigger;
      castTriggered(c.world, c.holder, c.holder, trigger, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 }, originalCaster: c.caster.id });
      return "prevent";
    },
  },
};

/**
 * 52916 Honor Among Thieves (Proc) (spell_rog_honor_among_thieves_proc, ROG l.995–1015): OnObjectAreaTargetSelect of effect 0
 * (TARGET_UNIT_CASTER_AREA_PARTY): the list is the original caster alone, or empty without one (l.1000–1008).
 */
spellScripts["spell_rog_honor_among_thieves_proc"] = {
  casts: SCRIPT_CASTS.spell_rog_honor_among_thieves_proc,
  areaTargets: { 0: (_world, _caster, _targets, _chosen, _explicit, _at, original) => (original ? [original] : []) },
};

/**
 * 52916 Honor Among Thieves (Proc Aura) (spell_rog_honor_among_thieves_proc_aura, ROG l.1017–1036): AfterEffectApply of effect 0 (DUMMY,
 * REAL_OR_REAPPLY): the aura's caster, a player (the rogue), casts 51699 without a target, triggered (l.1021–1028): its combo point at her
 * selection (a bot's: bots.ts, mod-playerbots' SetSelection).
 */
function hatProcApplied(world: World, _holder: Unit, aura: Aura, at: number): void {
  const caster = world.units[aura.source];
  if (caster && caster.kind === "player") castTriggered(world, caster, null, HAT_TRIGGERED, at);
}
// REAL_OR_REAPPLY_MASK: the first apply and every refresh (the 8 s aura is the rogue's own, so a party member's next proc refreshes it).
auraScripts["spell_rog_honor_among_thieves_proc"] = {
  casts: SCRIPT_CASTS.spell_rog_honor_among_thieves_proc,
  afterApply: { 0: hatProcApplied },
  afterReapply: { 0: hatProcApplied },
};

/** Heartpierce's Invigoration by power type (IT enum Heartpierce l.180–190): mana 71881, energy 71882, rage 71883, runic power 71884. */
const INVIGORATION: Readonly<Record<number, number>> = { [POWER.MANA]: 71881, [POWER.ENERGY]: 71882, [POWER.RAGE]: 71883, [POWER.RUNIC_POWER]: 71884 };

/**
 * 71880 Heartpierce (Normal) (spell_item_heartpierce, IT l.5462–5507; the Subtlety Rogue's main hand 49982, Gear.ts): OnEffectProc of effect 0
 * (DUMMY): PreventDefaultAction; by the actor's power type its Invigoration (another type: nothing), cast by the actor without a target,
 * triggered, by this aura effect (l.5476–5500).
 */
auraScripts["spell_item_heartpierce"] = {
  casts: SCRIPT_CASTS.spell_item_heartpierce,
  prevents: [0],
  effectProc: {
    0: (c) => {
      const actor = c.ev.actor, state = casterState(actor);
      if (!state) throw new Error(`Heartpierce's proc by ${actor.name}: getPowerType of a unit off the runner is not built`);
      const id = INVIGORATION[state.powerType];
      if (id !== undefined) castTriggered(c.world, actor, null, id, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
};

/** Master of Subtlety's ranks (spell_ranks from 31221), its buff and its end trigger (SAU l.1933–1946). */
const MOS_RANKS: ReadonlySet<number> = new Set([31221, 31222, 31223]), MOS_BUFF = 31665, MOS_END = 31666;

/**
 * Aura::HandleAuraSpecificMods' SPELLFAMILY_ROGUE case for Stealth (SAU l.1928–1946; a held aura of the rogue family whose flags hold [0]
 * 0x00400000: Stealth 1784, which Vanish casts too), at the apply and at the removal, when the holder has Master of Subtlety's effect 0
 * (GetAuraEffectOfRankedSpell(31221, 0): the talent on the sheet):
 * - apply: RemoveAurasDueToSpell(31666), then CastCustomSpell(holder, 31665, the talent's amount, triggered);
 * - removal: CastSpell(holder, 31666, triggered), whose SCRIPT_EFFECT (SIC l.728–735) gives 31665 its 6 s (cast.ts effectHit).
 * Registered here, not in specificMods.ts, so that the rogue specs' additions stay apart (17 Dec 2026). Overkill's branch (58426, l.1947–1958)
 * is the Assassination Rogue's.
 */
auraHooks.onSpecificMods((world, _caster, holder, aura, apply, _onReapply, at) => {
  if (aura.since === undefined) return;
  const record = recordOf(aura.spell);
  if (!record || record.family !== 8 || !(record.familyFlags[0]! & 0x00400000)) return;
  const talent = auraEffectsOf(holder).find((e) => MOS_RANKS.has(e.spell) && e.i === 0);
  if (!talent) return;
  if (!apply) { castTriggered(world, holder, holder, MOS_END, at); return; }
  for (const held of holder.auras.filter((a) => a.spell === MOS_END)) removeAuraEntry(world, holder, held, "default", at);
  castTriggered(world, holder, holder, MOS_BUFF, at, { amounts: { 0: talent.amount } });
});

/**
 * 31666 Master of Subtlety (spell_rog_master_of_subtlety, spell_rog_stealth_buff_tracker<31665>, ROG l.825–857): its AfterEffectApply and
 * OnEffectPeriodic hooks on EFFECT_0 SPELL_AURA_PERIODIC_DUMMY pass the load check (EffectAuraNameCheck reads ApplyAuraName, which stays 226;
 * SpellScript.cpp l.144–151), but SpellInfoCorrections makes effect 0 a SPELL_EFFECT_SCRIPT_EFFECT (SIC l.728–735): the spell has no aura
 * effect, so no aura is made and the hooks never run. The behaviour is EffectScriptEffect's rogue case (SE l.4180–4192; cast.ts effectHit).
 */
auraScripts["spell_rog_master_of_subtlety"] = { casts: [] };
