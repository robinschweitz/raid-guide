// The Fire Mage's AzerothCore scripts (stage S1b), from .pb-build/src/server/scripts/Spells/spell_mage.cpp (MAGE),
// registered by their spell_script_names names into hooks.ts. Each cites its class and lines.

import type { Aura, Unit, World } from "../../types.ts";
import { emit } from "../../world.ts";
import { removeAuraEntry } from "../../combat.ts";
import { unitRng } from "../../rng.ts";
import { castTriggered, queueCast } from "../cast.ts";
import { chainOf, rankOf, recordOf, spellInfo } from "../data.ts";
import { maxTicks } from "../auras.ts";
import { AURA, auraKey, heldAmount, passiveKey } from "../mods.ts";
import { powerCostOf, spellBaseDamageBonusDone } from "../damage.ts";
import { levelPenalty } from "../heal.ts";
import { rollChance } from "../rolls.ts";
import { eventSpell, HIT, PROC } from "../procs.ts";
import { auraScripts, spellScripts } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { auraEffectByIcon, holds, pctOf, scriptState } from "./common.ts";
import { castDelayedWithPeriodicAmount } from "./delayedPeriodic.ts";

const f = Math.fround;
const MISSILE_BARRAGE_PROC = 44401, IGNITE = 12654, EMPOWERED_FIRE_PROC = 67545;
const HOT_STREAK_PROC = 48108, T8_4P = 64869, T10_2P = 70752, T10_2P_EFFECT = 70753;
const MOE_ENERGIZE = 29077, BURNOUT_TRIGGER = 44450, LIVING_BOMB_R1 = 44457, ICON_LIVING_BOMB = 3000;
/** SPELLFAMILY_MAGE, and Molten Shields' SpellIconID (MAGE l.176). */
const FAMILY_MAGE = 3, ICON_MOLTEN_SHIELDS = 16;


// 12536 Clearcasting (MAGE l.1550–1573): Missile Barrage has priority for Arcane Missiles.
auraScripts["spell_mage_clearcasting"] = {
  casts: SCRIPT_CASTS.spell_mage_clearcasting,
  // CheckProc (l.1554–1567): no spell (a white swing) procs it.
  checkProc: (c) => !c.ev.spell || !(c.ev.spell.family === FAMILY_MAGE && (c.ev.spell.familyFlags[0] & 0x800) && holds(c.holder, MISSILE_BARRAGE_PROC)),
};

// -11119 Ignite (MAGE l.709–763).
auraScripts["spell_mage_ignite"] = {
  casts: SCRIPT_CASTS.spell_mage_ignite,
  // CheckProc (l.719–741): an actor and a proc target, a damage info with a spell, not Molten Armor's damage.
  checkProc: (c) => c.ev.target !== null && c.ev.damage !== null && c.ev.spell !== null && !(c.ev.spell.familyFlags[1] & 0x8),
  effectProc: {
    0: (c) => {
      // HandleProc (l.743–756): 8 % per rank (SpellInfo::GetRank, 1 outside a chain, SI l.2927–2932) of the damage info's
      // damage (after the partial resist), over Ignite's ticks, in uint32.
      const target = c.ev.target!, actor = c.ev.actor;
      const amount = Math.trunc(pctOf(c.ev.damage!, 8 * (rankOf(c.spell) || 1)) / maxTicks(spellInfo(IGNITE)));
      // Unit::CastDelayedSpellWithPeriodicAmount (U l.15935–15960), on the proc target with the actor as caster (scripts/delayedPeriodic.ts).
      castDelayedWithPeriodicAmount(c.world, target, actor, IGNITE, amount, c.ev.at);
      return "prevent";
    },
  },
};

// -31656 Empowered Fire (MAGE l.1086–1122): on Ignite's ticks, 2 % of base mana (67545 effect 0's value) through 67545.
auraScripts["spell_mage_empowered_fire"] = {
  casts: SCRIPT_CASTS.spell_mage_empowered_fire,
  // CheckProc (l.1096–1104): a spell, and only Ignite.
  checkProc: (c) => c.ev.spell?.id === IGNITE,
  effectProc: {
    0: (c) => {
      // HandleProc (l.1106–1115): CalcValue of 67545 effect 0 without a caster (its base points with the roll of DieSides 1),
      // CalculatePct of GetCreateMana in uint32, cast by the holder at itself with the aura as the trigger.
      const percent = spellInfo(EMPOWERED_FIRE_PROC).effects[0]!.points;
      const mana = pctOf(c.holder.sheet!.baseMana, percent);
      castTriggered(c.world, c.holder, c.holder, EMPOWERED_FIRE_PROC, c.ev.at, { amounts: { 0: mana }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

// -44445 Hot Streak (MAGE l.1263–1303). Its spell_proc row takes the HIT events (phase 2) of DONE_SPELL_MAGIC_DMG_CLASS_NEG
// of its spells (masks 19 / 69632: Fireball, Fire Blast, Scorch, Frostfire Bolt, Living Bomb's explosion), of the DAMAGE
// type with the default hit mask (NORMAL, CRITICAL, ABSORB; SM l.947–954). A miss is neither: no damage (U l.6613–6617)
// and PROC_HIT_MISS, so it neither counts nor resets.
auraScripts["spell_mage_hot_streak"] = {
  casts: SCRIPT_CASTS.spell_mage_hot_streak,
  effectProc: {
    0: (c) => {
      // HandleProc (l.1273–1294): PreventDefaultAction; a non-crit resets _critStreak (a uint8, per aura); a second
      // crit in a row resets it and, at effect 0's amount (roll_chance_i), casts 48108 triggered with this aura.
      // One script object per Aura (its _critStreak starts at 0): keyed by the aura entry (mods.ts auraKey, with the ms
      // it was applied), so a removed and re-applied aura starts again at 0; a sheet's passive talent is one aura.
      const state = scriptState(c.holder);
      const key = `spell_mage_hot_streak:${c.held ? auraKey(c.holder.id, c.held) : passiveKey(c.spell)}`;
      if (!(c.ev.hitMask & HIT.CRITICAL)) { state[key] = 0; return "prevent"; }
      state[key] = (state[key] ?? 0) + 1;
      if (state[key]! >= 2) {
        state[key] = 0;
        // roll_chance_i(chance): chance > irand(0, 99); for an integer chance the same draw gives the same outcome as rollChance.
        if (rollChance(unitRng(c.world, c.holder), c.amount(0))) castTriggered(c.world, c.holder, c.holder, HOT_STREAK_PROC, c.ev.at, { triggeredBy: c.spell });
      }
      return "prevent";
    },
  },
};

// 48108 Hot Streak, 57761 Fireball! (MAGE l.1124–1172). 48108's spell_proc row: Pyroblast's CAST phase (phase 1), with
// REQ_SPELLMOD (only a cast that took its CASTING_TIME −100 % mod, SA l.2315–2321) and one charge (SIC l.261–277): the
// Pyroblast begun with it is instant and uses it up at its cast; one begun before keeps it. 48108 has no COST mod
// (Spell.dbc: effect 0 only), so that Pyroblast costs its mana.
auraScripts["spell_mage_gen_extra_effects"] = {
  casts: SCRIPT_CASTS.spell_mage_gen_extra_effects,
  // CheckProc (l.1139–1157): the T8 4P bonus keeps the proc at its chance, and stops Hot Streak's on Arcane Missiles.
  checkProc: (c) => {
    if (holds(c.ev.actor, T8_4P)) throw new Error("the T8 4P bonus 64869 (MAGE l.1142–1154) is not built: no S1 kit wears it");
    return true;
  },
  // HandleProc (l.1159–1165, OnProc, no PreventDefaultAction): with the T10 2P bonus, Pushing the Limit on the actor,
  // triggered without a triggering aura (CastSpell(caster, 70753, true)).
  proc: (c) => { if (holds(c.ev.actor, T10_2P)) castTriggered(c.world, c.ev.actor, c.ev.actor, T10_2P_EFFECT, c.ev.at); },
};

// -29074 Master of Elements (MAGE l.821–880): its spell_proc row takes fire and frost crits (SchoolMask 20, HitMask
// CRITICAL), cooldown 8 ms.
auraScripts["spell_mage_master_of_elements"] = {
  casts: SCRIPT_CASTS.spell_mage_master_of_elements,
  // CheckProc (l.831–838): a damage info with a spell (none at CAST and FINISH, no spell for a white swing).
  checkProc: (c) => c.ev.damage !== null && c.ev.spell !== null,
  effectProc: {
    0: (c) => {
      let spell = eventSpell(c);
      // Living Bomb's explosion costs nothing: Living Bomb's own cost of the same rank (l.846–856).
      if (spell.family === FAMILY_MAGE && spell.icon === ICON_LIVING_BOMB && !spell.cast.manaCost && !spell.cast.manaCostPct) {
        const chain = chainOf(LIVING_BOMB_R1);
        if (!chain.length) throw new Error(`Living Bomb's rank chain (${LIVING_BOMB_R1}) is not in characters.json (node tools/character-data.ts)`);
        const id = chain[rankOf(spell.id) - 1];
        if (id === undefined) return "prevent";
        spell = spellInfo(id);
      }
      // The base cost without spell mods (l.858–861): ManaCost + int32(CalculatePct(GetCreateMana(), ManaCostPercentage))
      // (a uint32 base), then CalculatePct(mana, amount) (an int32 base): both truncate.
      let mana = spell.cast.manaCost + pctOf(c.holder.sheet!.baseMana, spell.cast.manaCostPct);
      mana = pctOf(mana, c.amount(0));
      // CastCustomSpell(29077, BASE_POINT0 mana, self, triggered, aurEff) (l.863–866).
      if (mana > 0) castTriggered(c.world, c.holder, c.holder, MOE_ENERGIZE, c.ev.at, { amounts: { 0: mana }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

// -44449 Burnout (MAGE l.209–238): its spell_proc row takes the crits of its spells, direct and periodic, cooldown 8 ms.
auraScripts["spell_mage_burnout"] = {
  casts: SCRIPT_CASTS.spell_mage_burnout,
  // CheckProc (l.218–221): a spell info (a white swing has none).
  checkProc: (c) => c.ev.spell !== null,
  effectProc: {
    1: (c) => {
      // HandleProc (l.223–231): int32(CalcPowerCost(GetTarget(), the event's school mask)) now, without a Spell, so
      // ApplySpellMod takes m_spellModTakingSpell (P l.10098–10100): the cast whose event this is (none for a tick);
      // CalculatePct with effect 1's amount (an int32 base), drained through 44450 with this aura as the trigger.
      // eventInfo.GetSchoolMask() is the proc spell's school mask, else the damage info's (U l.315–327), and both are
      // the event spell's here, which is the mask powerCostOf reads (spell.school): the same school.
      const mana = pctOf(Math.trunc(powerCostOf(c.holder, eventSpell(c), c.ev.cast ?? undefined)), c.amount(1));
      castTriggered(c.world, c.holder, c.holder, BURNOUT_TRIGGER, c.ev.at, { amounts: { 0: mana }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

// 44450 Burnout's trigger (MAGE l.240–258): its POWER_BURN takes the mana off, no damage: PreventHitDefaultEffect, then
// -(ModifyPower(POWER_MANA, -value)) (Unit::ModifyPower: at least 0 left).
spellScripts["spell_mage_burnout_trigger"] = {
  casts: SCRIPT_CASTS.spell_mage_burnout_trigger,
  effectHitTarget: {
    0: (world, caster, target, spell, value) => {
      const before = target.power ?? 0;
      target.power = Math.max(0, before - value);
      if (target.power !== before) emit(world, { e: "power", source: caster.id, unit: target.id, spell: spell.id, amount: target.power - before });
      return "prevent";
    },
  },
};

// -44457 Living Bomb (MAGE l.765–792): AfterEffectRemove of effect 1 (DUMMY, AURA_EFFECT_HANDLE_REAL), so not on a
// refresh (Aura::ModStackAmount SA l.1083–1113 changes amounts with AURA_EFFECT_HANDLE_CHANGE_AMOUNT, SAE l.713–733,
// which a REAL handler does not take, SpellScript.cpp l.865–869).
auraScripts["spell_mage_living_bomb"] = {
  casts: SCRIPT_CASTS.spell_mage_living_bomb,
  afterRemove: {
    1: (world, holder, aura, mode, at) => {
      // Only by expiry or dispel (l.778–780): not by death, cancel or default.
      if (mode !== "enemySpell" && mode !== "expire") return;
      // GetCaster (l.782): the aura's caster, in the world.
      const caster = world.units[aura.source];
      if (!caster) return;
      // CastSpell(GetTarget(), aurEff->GetAmount(), TRIGGERED_FULL_MASK | TRIGGERED_DONT_ENTER_COMBAT, aurEff)
      // (l.783–784): effect 1's amount names the explosion.
      // castTriggered runs Spell::prepare's CheckCast (S l.3655): no explosion out of its 100 yd + both combat reaches
      // of the holder (S l.6252); a dead caster's goes off, 55362 having SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD (S l.5877).
      // TRIGGERED_DONT_ENTER_COMBAT spares combat only (S l.2693, l.3042), which the runner does not model.
      const amount = heldAmount(aura, recordOf(aura.spell)!.effects.find((e) => e.i === 1)!);
      castTriggered(world, caster, holder, amount, at, { triggeredBy: aura.spell, byAura: { holder, held: aura, effect: 1 } });
    },
  },
};

// -30482 Molten Armor (MAGE l.160–186): CheckProc. Its spell_proc row takes only TAKEN_* events.
auraScripts["spell_mage_molten_armor"] = {
  casts: SCRIPT_CASTS.spell_mage_molten_armor,
  checkProc: (c) => {
    // A melee auto attack always (l.166–168); every event here has a spell info.
    if (c.ev.typeMask & PROC.TAKEN_MELEE_AUTO_ATTACK) return true;
    if (!c.ev.target) return false;
    // Molten Shields (l.175–177): the action target's ADD_FLAT_MODIFIER effect 0 of the mage family with icon 16, at
    // its rank × 50 % (roll_chance_i); without it, no proc on spells.
    const shields = auraEffectByIcon(c.ev.target, AURA.ADD_FLAT_MODIFIER, FAMILY_MAGE, ICON_MOLTEN_SHIELDS, 0);
    if (shields === undefined) return false;
    // SpellInfo::GetRank: 1 outside a chain (SI l.2927–2932).
    return rollChance(unitRng(c.world, c.holder), (rankOf(shields) || 1) * 50);
  },
};

/** SPELL_MAGE_FOCUS_MAGIC_PROC (MAGE enum): Focus Magic's return on the mage. */
const FOCUS_MAGIC_PROC = 54648;
// 54646 Focus Magic on its target (spell_mage_focus_magic MAG l.581–622; S5b Task 27). spell_proc (update 2026_02_18_01 l.871, l.1582):
// SpellTypeMask DAMAGE, phase HIT, hit mask CRITICAL on the DBC's procFlags 0x15400 (DONE_SPELL_NONE_DMG_CLASS_POS, DONE_SPELL_MAGIC_DMG_
// CLASS_POS and _NEG): a magic spell's critical damage, never a heal.
// - CheckProc (l.597–606): its caster (the mage, the received buff's provider: procs.ts candidatesOf) is alive;
// - HandleProc (l.608–616): PreventDefaultAction; the target casts 54648 at the mage, triggered, with the aura effect.
auraScripts["spell_mage_focus_magic"] = {
  checkProc: (c) => c.caster !== c.holder && c.caster.alive,
  effectProc: {
    0: (c) => {
      castTriggered(c.world, c.holder, c.caster, FOCUS_MAGIC_PROC, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_mage_focus_magic,
};

// 45438 Ice Block (spell_mage_ice_block, MAGE l.1529–1549; charmed runners Task 11 [Fable, 7 Dec 2026, Checkpoint A Q3]): AfterHit casts
// its ExcludeCasterAuraSpell, Hypothermia 41425, at the caster, triggered (l.1539–1542; Validate l.1534–1537 needs it). The precast of the
// same negative exclude aura (PrepareTriggersExecutedOnHit S l.9172–9177, cast.ts doTriggersOnSpellHit) put it on before (AddAura, S
// l.3363–3376); this cast refreshes it. It blocks the next Ice Block for 30 s (CheckCast's exclude caster aura, castable.ts).
// 42897 Arcane Blast (spell_mage_arcane_blast, MAGE l.85–111; charmed runners Task 11): OnEffectLaunch and OnEffectLaunchTarget of effect 1
// keep its TriggerSpell and prevent the default effect (l.91–95), so EffectTriggerSpell casts nothing at the launch; AfterCast casts it at the
// caster, triggered (TRIGGERED_FULL_MASK, l.97–100), after the cast's hits: the 36032 stack this cast adds raises the next Arcane Blast only.
spellScripts["spell_mage_arcane_blast"] = {
  casts: SCRIPT_CASTS.spell_mage_arcane_blast,
  effectLaunch: { 1: () => "prevent" },
  afterCast: (world, caster, spell, _targets, at) => castTriggered(world, caster, caster, spell.effects[1]!.trigger, at),
};

/** SPELL_MAGE_PERMAFROST_AURA, SPELL_MAGE_COMBUSTION, SPELL_MAGE_COMBUSTION_PROC (MAGE enum l.38–48). */
const PERMAFROST_AURA = 68391, COMBUSTION = 11129, COMBUSTION_PROC = 28682;
/** SPELL_MAGE_FROST_WARDING_R1 and SPELL_MAGE_INCANTERS_ABSORBTION_R1 (MAGE enum l.42–44): the talents' first ranks. */
const FROST_WARDING_R1 = 11189, INCANTERS_ABSORPTION_R1 = 44394;

// -44614 Frostfire Bolt (spell_mage_frostfire_bolt, MAGE l.1501–1527; the Fire Mage's full bar, 17 Dec 2026):
// - AfterEffectApply of effect 0 (MOD_DECREASE_SPEED, AURA_EFFECT_HANDLE_REAL_OR_REAPPLY_MASK): the caster, when there, casts Permafrost 68391
//   at the holder, triggered, with the aura effect (l.1511–1515). Both a new aura (afterApply) and a refresh (afterReapply: SetStackAmount's
//   ChangeAmount with AURA_EFFECT_HANDLE_REAPPLY, SA l.1069–1076, SAE l.713–733).
// - AfterEffectRemove of effect 0 (REAL): the holder's RemoveAurasDueToSpell(68391), every caster's, AURA_REMOVE_BY_DEFAULT (l.1517–1520).
// 68391's MOD_HEALING_PCT is 0 without the Permafrost talent's spell mod (Spell.dbc: base points −1, DieSides 1); the Fire premade lacks it.
const permafrost = (world: World, holder: Unit, aura: Aura, at: number): void => {
  const caster = world.units[aura.source];
  if (caster) castTriggered(world, caster, holder, PERMAFROST_AURA, at, { triggeredBy: aura.spell, byAura: { holder, held: aura, effect: 0 } });
};
auraScripts["spell_mage_frostfire_bolt"] = {
  casts: SCRIPT_CASTS.spell_mage_frostfire_bolt,
  afterApply: { 0: permafrost },
  afterReapply: { 0: permafrost },
  afterRemove: { 0: (world, holder, _aura, _mode, at) => { for (const a of [...holder.auras]) if (a.spell === PERMAFROST_AURA) removeAuraEntry(world, holder, a, "default", at); } },
};

// 11129 Combustion (spell_mage_combustion, MAGE l.1050–1083; spell_proc 2026_02_18_01 l.99 with Charges 3 from 2026_02_19_03 l.5): DoCheckProc
// on every event its spell_proc row lets through (a fire spell of the masks' hit, DONE_SPELL_MAGIC_DMG_CLASS_NEG):
// - every hit adds a stack of 28682: an event 1 ms on (m_Events.AddEventAtOffset) in which a player actor still holding Combustion casts 28682
//   at himself, triggered (l.1064–1072; cast.ts queueCast with `ifHolds`);
// - only a critical hit takes a charge: the check is PROC_HIT_CRITICAL (l.1075). Its third charge ends Combustion, and spell_linked_spell's
//   remove link (−11129 → −28682, spell_linked_spell base l.189) takes the stacks.
auraScripts["spell_mage_combustion"] = {
  casts: SCRIPT_CASTS.spell_mage_combustion,
  checkProc: (c) => {
    const actor = c.ev.actor;
    if (actor.kind === "player") queueCast(actor, { at: c.ev.at + 1, spell: COMBUSTION_PROC, target: actor.id, ifHolds: COMBUSTION });
    return (c.ev.hitMask & HIT.CRITICAL) !== 0;
  },
};

// 28682 Combustion's stack (spell_mage_combustion_proc, MAGE l.414–434): AfterEffectRemove of effect 0 (ADD_FLAT_MODIFIER, REAL): the holder's
// RemoveAurasDueToSpell(11129), AURA_REMOVE_BY_DEFAULT, whatever the mode.
auraScripts["spell_mage_combustion_proc"] = {
  casts: SCRIPT_CASTS.spell_mage_combustion_proc,
  afterRemove: { 0: (world, holder, _aura, _mode, at) => { for (const a of [...holder.auras]) if (a.spell === COMBUSTION) removeAuraEntry(world, holder, a, "default", at); } },
};

/** SPELL_MAGE_ARCANE_MISSILES_R1 (MAGE enum l.33). */
const ARCANE_MISSILES_R1 = 5143;
/** spell_mage_arcane_missiles' _canProcT10, one per Arcane Missiles aura (a script object per Aura): keyed by the aura entry (mods.ts auraKey). */
const t10Key = (holder: Unit, aura: Aura): string => `spell_mage_arcane_missiles:${auraKey(holder.id, aura)}`;
// -5143 Arcane Missiles (spell_mage_arcane_missiles, MAGE l.1451–1478): AfterEffectRemove of effect 1 (PERIODIC_TRIGGER_SPELL, REAL): with the
// T10 2P bonus 70752 and the script's _canProcT10, the holder casts 70753 at himself, triggered, with the aura effect (l.1460–1464).
// _canProcT10 is set only by AllowT10Proc, which spell_mage_missile_barrage_proc calls when Missile Barrage 44401 is spent (below).
auraScripts["spell_mage_arcane_missiles"] = {
  casts: SCRIPT_CASTS.spell_mage_arcane_missiles,
  afterRemove: {
    1: (world, holder, aura, _mode, at) => {
      const state = scriptState(holder), key = t10Key(holder, aura), canProc = state[key] === 1;
      delete state[key];
      if (holds(holder, T10_2P) && canProc) castTriggered(world, holder, holder, T10_2P_EFFECT, at, { triggeredBy: aura.spell, byAura: { holder, held: aura, effect: 1 } });
    },
  },
};

/** SPELL_MAGE_ARCANE_POTENCY_RANK_1 / _RANK_2 and the icons MAGE_ICON_CLEARCASTING, MAGE_ICON_PRESENCE_OF_MIND (MAGE enums l.61–62, l.80–81). */
const ARCANE_POTENCY_R1 = 57529, ARCANE_POTENCY_R2 = 57531, ICON_CLEARCASTING = 212, ICON_PRESENCE_OF_MIND = 139;
// -31571 Arcane Potency (spell_mage_arcane_potency, MAGE l.1009–1046; the Arcane Mage, 17 Dec 2026). Its spell_proc row (-31571): FINISH phase
// of DONE_SPELL_MAGIC_DMG_CLASS_POS (procFlags 0x4000), family mask [0, 0x22] (Clearcasting 12536's and Presence of Mind 12043's flags), with
// PROC_ATTR_TRIGGERED_CAN_PROC: the triggered Clearcasting's own cast and the Presence of Mind cast.
auraScripts["spell_mage_arcane_potency"] = {
  casts: SCRIPT_CASTS.spell_mage_arcane_potency,
  // CheckProc (l.1023–1033): a spell info whose SpellIconID is Clearcasting's 212 or Presence of Mind's 139.
  checkProc: (c) => c.ev.spell !== null && (c.ev.spell.icon === ICON_CLEARCASTING || c.ev.spell.icon === ICON_PRESENCE_OF_MIND),
  effectProc: {
    0: (c) => {
      // HandleProc (l.1035–1040): PreventDefaultAction; rank 1 casts 57529, any other rank 57531, at the holder, triggered, with the aura effect.
      const id = (rankOf(c.spell) || 1) === 1 ? ARCANE_POTENCY_R1 : ARCANE_POTENCY_R2;
      castTriggered(c.world, c.holder, c.holder, id, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
};

/** Arcane Blast's SpellFamilyFlags[0] (MAGE l.1384–1385). */
const ARCANE_BLAST_FLAG = 0x20000000;
// -44404 Missile Barrage (spell_mage_missile_barrage, MAGE l.1372–1395; the Arcane Mage, 17 Dec 2026): DoCheckProc on the talent's spell_proc
// row (-44404: HIT phase of a damage, the family mask of Arcane Blast, Fireball, Frostbolt, Arcane Barrage and Frostfire Bolt; the DBC's
// procFlags DONE_SPELL_MAGIC_DMG_CLASS_NEG and its 40 % chance at rank 5, rolled before the check, U l.10287–10302): Arcane Blast always,
// any other spell roll_chance_i(50) (one more draw from the holder's stream), so 20 % in all.
auraScripts["spell_mage_missile_barrage"] = {
  casts: SCRIPT_CASTS.spell_mage_missile_barrage,
  checkProc: (c) => {
    const spell = c.ev.spell;
    if (!spell) return false;
    if (spell.familyFlags[0] & ARCANE_BLAST_FLAG) return true;
    return rollChance(unitRng(c.world, c.holder), 50);
  },
};

// 44401 Missile Barrage, the buff (spell_mage_missile_barrage_proc, MAGE l.1575–1621; the Arcane Mage, 17 Dec 2026). Its spell_proc row (44401):
// FINISH phase of DONE_SPELL_MAGIC_DMG_CLASS_NEG or DONE_SPELL_NONE_DMG_CLASS_NEG (0x11000), REQ_SPELLMOD, one charge: the Arcane Missiles that
// took its mods (cost −100 %, duration −2.5 s, tick period −0.5 s) spends it.
auraScripts["spell_mage_missile_barrage_proc"] = {
  casts: SCRIPT_CASTS.spell_mage_missile_barrage_proc,
  checkProc: (c) => {
    // CheckProc (l.1586–1600): not when the actor is the action target ("Prevent double proc for Arcane Missiles"); the T8 4P bonus keeps the
    // buff at its chance (not built: no premade wears T8).
    if (c.ev.target === c.ev.actor) return false;
    if (holds(c.ev.actor, T8_4P)) throw new Error("the T8 4P bonus 64869 on Missile Barrage (MAGE l.1594–1597) is not built: no premade wears it");
    return true;
  },
  afterRemove: {
    // OnRemove, AfterEffectRemove of effect 0 (ADD_FLAT_MODIFIER, REAL; l.1602–1614): with the T10 2P bonus, the holder's Arcane Missiles aura
    // (GetAuraOfRankedSpell(5143): any rank, any caster; the channel is on the mage himself) has AllowT10Proc called on its script.
    0: (_world, holder) => {
      if (!holds(holder, T10_2P)) return;
      const chain = chainOf(ARCANE_MISSILES_R1);
      if (!chain.length) throw new Error(`Arcane Missiles' rank chain (${ARCANE_MISSILES_R1}) is not in characters.json (node tools/character-data.ts)`);
      const missiles = holder.auras.find((a) => chain.includes(a.spell));
      if (missiles) scriptState(holder)[t10Key(holder, missiles)] = 1;
    },
  },
};

/**
 * The wards' and Mana Shield's DoEffectCalcAmount (spell_mage_fire_frost_ward MAGE l.530–543, spell_mage_mana_shield l.799–811): with a caster,
 * amount += int32(bonus × SpellBaseDamageBonusDone(the spell's school mask) × CalculateLevelPenalty), bonus 0.8068f or 0.8053f, in float.
 */
const wardAmount = (bonus: number) => (c: { caster: Unit; spell: number; amount: number }): number => {
  const spell = spellInfo(c.spell);
  let b = f(bonus * f(spellBaseDamageBonusDone(c.caster, spell.school)));
  b = f(b * levelPenalty(c.caster, spell));
  return c.amount + Math.trunc(b);
};
/** The talents spell_mage_incanters_absorbtion_base_AuraScript and the wards' Absorb read (MAGE l.444–461, l.545–571): not built. */
const refuseWardTalents = (holder: Unit): void => {
  for (const first of [FROST_WARDING_R1, INCANTERS_ABSORPTION_R1]) {
    const chain = chainOf(first);
    if ((chain.length ? chain : [first]).some((id) => holds(holder, id))) throw new Error(`${holder.name}: talent ${first} on the mage's wards (MAGE l.444–461, l.545–571) is not built`);
  }
};

// -543 Fire Ward, -6143 Frost Ward (spell_mage_fire_frost_ward, MAGE l.522–579): DoEffectCalcAmount of effect 0 (SCHOOL_ABSORB): the spell power
// share (wardAmount, +80.68 %); OnEffectAbsorb (Frost Warding's reflect roll, l.545–571) and AfterEffectAbsorb (Incanter's Absorption, the base
// script's Trigger l.444–461) act only for a holder with those talents, which the Fire premade lacks: such a holder is refused (checkHolder).
auraScripts["spell_mage_fire_frost_ward"] = {
  casts: SCRIPT_CASTS.spell_mage_fire_frost_ward,
  calcAmount: { 0: wardAmount(0.8068) },
  checkHolder: refuseWardTalents,
  absorb: { 0: (c, absorb) => { refuseWardTalents(c.holder); return absorb; } },
  afterAbsorb: { 0: (c) => refuseWardTalents(c.holder) },
};

spellScripts["spell_mage_ice_block"] = {
  casts: SCRIPT_CASTS.spell_mage_ice_block,
  afterHit: (world, caster, _target, spell, _ctx, at) => {
    const hypothermia = spell.cast.excludeCasterAuraSpell;
    if (!hypothermia) throw new Error(`spell ${spell.id}: spell_mage_ice_block without an ExcludeCasterAuraSpell (Validate, l.1534–1537)`);
    castTriggered(world, caster, caster, hypothermia, at);
  },
};

// 55342 Mirror Image (spell_mage_mirror_image, MAGE l.188–207): effect 2's PERIODIC_DUMMY is no periodic aura (DoEffectCalcPeriodic sets
// isPeriodic false, l.197–200); its OnEffectApply (REAL, l.192–195) has the holder cast the effect's TriggerSpell, Initialize Images 58836,
// with no target, triggered (CastSpell(nullptr, id, true)).
auraScripts["spell_mage_mirror_image"] = {
  casts: SCRIPT_CASTS.spell_mage_mirror_image,
  calcPeriodic: { 2: () => null },
  afterApply: {
    2: (world, holder, aura, at) => {
      const trigger = recordOf(aura.spell)!.effects.find((e) => e.i === 2)!.trigger;
      castTriggered(world, holder, null, trigger, at, { triggeredBy: aura.spell, byAura: { holder, held: aura, effect: 2 } });
    },
  },
};

// 35657–35660 the Mirror Image's scaling (spell_mage_pet_scaling, MAGE l.260–368): its DoEffectCalcAmount hooks are character/petSheet.ts
// mirrorImageScaling (the amounts from the owner at the apply; CalcPeriodic makes them periodic only on a Pet, which the image is not).
// Its OnEffectApply immunities (l.304–314) keep the raid's buffs of those types off it: none reaches a guardian in the engine.
auraScripts["spell_mage_pet_scaling"] = { casts: SCRIPT_CASTS.spell_mage_pet_scaling };
