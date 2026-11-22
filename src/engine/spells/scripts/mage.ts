// The Fire Mage's AzerothCore scripts (stage S1b), from .pb-build/src/server/scripts/Spells/spell_mage.cpp (MAGE),
// registered by their spell_script_names names into hooks.ts. Each cites its class and lines.

import type { Aura, Unit } from "../../types.ts";
import { emit } from "../../world.ts";
import { unitRng } from "../../rng.ts";
import { castTriggered, queueCast, queueTime } from "../cast.ts";
import { chainOf, rankOf, recordOf, spellInfo } from "../data.ts";
import { maxTicks } from "../auras.ts";
import { AURA, auraKey, heldAmount, passiveKey } from "../mods.ts";
import { powerCostOf } from "../damage.ts";
import { rollChance } from "../rolls.ts";
import { HIT, PROC } from "../procs.ts";
import { casterState } from "../state.ts";
import { auraScripts, spellScripts } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";

const f = Math.fround;
/** CalculatePct (Util.h l.52–55): T(base × float(pct) / 100.0f), here an integer T (truncated). */
const pctOf = (base: number, pct: number): number => Math.trunc(f(f(base * pct) / 100));

const MISSILE_BARRAGE_PROC = 44401, IGNITE = 12654, EMPOWERED_FIRE_PROC = 67545;
const HOT_STREAK_PROC = 48108, T8_4P = 64869, T10_2P = 70752, T10_2P_EFFECT = 70753;
const MOE_ENERGIZE = 29077, BURNOUT_TRIGGER = 44450, LIVING_BOMB_R1 = 44457, ICON_LIVING_BOMB = 3000;
/** SPELLFAMILY_MAGE, and Molten Shields' SpellIconID (MAGE l.176). */
const FAMILY_MAGE = 3, ICON_MOLTEN_SHIELDS = 16;
/** The munching delay of CastDelayedSpellWithPeriodicAmount (U l.15957–15959), MunchingBlizzlike.Enabled = 1 (worldserver.conf.dist l.4806). */
const MUNCHING_DELAY = 400;

/** Unit::HasAura over the sheet's passive auras and the auras held. */
const holds = (unit: Unit, spell: number): boolean => (unit.sheet?.auras ?? []).includes(spell) || unit.auras.some((a) => a.spell === spell);
/**
 * An AuraScript's own members (spell_mage_hot_streak's _critStreak): one script object per aura, kept as plain data on
 * the holder (unit.ai.scripts), keyed by the script's name and the aura's spell.
 */
const scriptState = (unit: Unit): Record<string, number> => ((unit.ai.scripts ??= {}) as Record<string, number>);
/**
 * Unit::GetAuraEffect(type, family, iconId, effIndex) (U l.5597–5609): the spell of the first aura effect of that type,
 * effect index, family and SpellIconID the unit has (its sheet's passive auras, then the auras it holds), if any.
 */
function auraEffectByIcon(unit: Unit, aura: number, family: number, icon: number, index: number): number | undefined {
  const matches = (spell: number): boolean => { const r = recordOf(spell); return !!r && r.family === family && r.icon === icon; };
  const passive = (unit.sheet?.auraEffects ?? []).find((e) => e.aura === aura && e.i === index && matches(e.spell));
  if (passive) return passive.spell;
  return unit.auras.find((a) => matches(a.spell) && recordOf(a.spell)!.effects.some((e) => e.i === index && e.aura === aura))?.spell;
}

// 12536 Clearcasting (MAGE l.1550–1573): Missile Barrage has priority for Arcane Missiles.
auraScripts["spell_mage_clearcasting"] = {
  casts: SCRIPT_CASTS.spell_mage_clearcasting,
  checkProc: (c) => !(c.ev.spell.family === FAMILY_MAGE && (c.ev.spell.familyFlags[0] & 0x800) && holds(c.holder, MISSILE_BARRAGE_PROC)),
};

// -11119 Ignite (MAGE l.709–763).
auraScripts["spell_mage_ignite"] = {
  casts: SCRIPT_CASTS.spell_mage_ignite,
  // CheckProc (l.719–741): an actor and a proc target, a damage info with a spell, not Molten Armor's damage.
  checkProc: (c) => c.ev.target !== null && c.ev.damage !== null && !(c.ev.spell.familyFlags[1] & 0x8),
  effectProc: {
    0: (c) => {
      // HandleProc (l.743–756): 8 % per rank (SpellInfo::GetRank, 1 outside a chain, SI l.2927–2932) of the damage info's
      // damage (after the partial resist), over Ignite's ticks, in uint32.
      const target = c.ev.target!, actor = c.ev.actor;
      let amount = Math.trunc(pctOf(c.ev.damage!, 8 * (rankOf(c.spell) || 1)) / maxTicks(spellInfo(IGNITE)));
      // Unit::CastDelayedSpellWithPeriodicAmount (U l.15935–15960), on the proc target with the actor as caster. Its loop
      // over the target's PERIODIC_DAMAGE effects (in the order applied, U l.15938–15947) stops at the actor's Ignite
      // effect 0 with total ticks, which adds its unticked rest now, at the proc: GetOldAmount × max(total − ticks done,
      // 0) / total in int32 (l.15945; the old amount is the base points times the stacks, SetOldAmount SAE l.553).
      // Without one the loop ends on the last effect it saw, which becomes the cast's triggering aura (l.15958).
      let trigger: Aura | null = null, triggerEffect = 0;
      search: for (const a of target.auras)
        for (const p of [a.periodic, ...(a.periodicAlso ?? [])]) {
          if (!p || (p.kind ?? AURA.PERIODIC_DAMAGE) !== AURA.PERIODIC_DAMAGE) continue;
          trigger = a;
          triggerEffect = p.effect;
          if (a.spell !== IGNITE || a.source !== actor.id || p.effect !== 0 || !p.total) continue;
          amount += Math.trunc((p.old! * Math.max(p.total - (p.tick ?? 0), 0)) / p.total);
          break search;
        }
      // TRIGGERED_FULL_MASK without NO_PERIODIC_RESET (l.15949–15950): the refresh restarts the tick timer (S l.3251).
      // The queued cast looks for the triggering aura entry again when it runs (runner.ts, U l.15907–15917).
      const triggeredBy = trigger ? { triggeredBy: trigger.spell } : {};
      if (target === actor) castTriggered(c.world, actor, target, IGNITE, c.ev.at, { amounts: { 0: amount }, ...triggeredBy, ...(trigger ? { byAura: { holder: target, held: trigger, effect: triggerEffect } } : {}) });
      else {
        // MunchingBlizzlike: an AuraMunchingQueue event on the actor's queue at CalculateQueueTime(400), the next 400 ms
        // slot of its event clock (U l.15957–15959, EventProcessor.cpp l.164–167). Crits in one slot all take the rest
        // of the same old Ignite; the casts run in order, and the last one's amount is the one held.
        const state = casterState(actor);
        if (!state) throw new Error(`${actor.name}'s Ignite needs its event queue (enableCaster)`);
        queueCast(actor, { at: queueTime(state, MUNCHING_DELAY, c.ev.at), spell: IGNITE, target: target.id, amounts: { 0: amount }, ...triggeredBy,
          ...(trigger ? { trigger: { holder: target.id, key: auraKey(target.id, trigger), effect: triggerEffect } } : {}) });
      }
      return "prevent";
    },
  },
};

// -31656 Empowered Fire (MAGE l.1086–1122): on Ignite's ticks, 2 % of base mana (67545 effect 0's value) through 67545.
auraScripts["spell_mage_empowered_fire"] = {
  casts: SCRIPT_CASTS.spell_mage_empowered_fire,
  // CheckProc (l.1096–1104): only Ignite.
  checkProc: (c) => c.ev.spell.id === IGNITE,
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
  // CheckProc (l.831–838): a damage info with a spell (none at CAST and FINISH).
  checkProc: (c) => c.ev.damage !== null,
  effectProc: {
    0: (c) => {
      let spell = c.ev.spell;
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
  // CheckProc (l.218–221): a spell info, which every event here has.
  checkProc: () => true,
  effectProc: {
    1: (c) => {
      // HandleProc (l.223–231): int32(CalcPowerCost(GetTarget(), the event's school mask)) now, without a Spell, so
      // ApplySpellMod takes m_spellModTakingSpell (P l.10098–10100): the cast whose event this is (none for a tick);
      // CalculatePct with effect 1's amount (an int32 base), drained through 44450 with this aura as the trigger.
      // eventInfo.GetSchoolMask() is the proc spell's school mask, else the damage info's (U l.315–327), and both are
      // the event spell's here, which is the mask powerCostOf reads (spell.school): the same school.
      const mana = pctOf(Math.trunc(powerCostOf(c.holder, c.ev.spell, c.ev.cast ?? undefined)), c.amount(1));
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
