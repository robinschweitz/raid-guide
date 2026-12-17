// The shaman's totem scripts (spell_shaman.cpp, "SHA" below; 17 Dec 2026, src/engine/totems.ts): Fire Nova from the fire totem, Totem of
// Wrath's and its glyph's spell power, Mana Tide Totem's mana and Healing Stream Totem's heal.
import { auraScripts, spellScripts } from "../hooks.ts";
import { castTriggered } from "../cast.ts";
import { chainOf, POWER, rankOf, recordOf, spellInfo, type SpellInfo } from "../data.ts";
import { calcValue } from "../damage.ts";
import { healingDone, healingTaken, restorativeTotemsOf, GLYPH_OF_HEALING_STREAM_TOTEM } from "../heal.ts";
import { AURA, auraEffectsOf, heldAmount } from "../mods.ts";
import { maxRangeFor } from "../friendly.ts";
import { pointDistSq } from "../area.ts";
import { casterState } from "../state.ts";
import { registeredOwner } from "../../petOwners.ts";
import { summonCreatureOf, summonInSlot, summonStateOf, SUMMON_SLOT } from "../summonData.ts";
import { unitRng } from "../../rng.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { pctOf } from "./common.ts";
import type { Unit, World } from "../../types.ts";

const f = Math.fround;
/** SPELL_SHAMAN_FIRE_NOVA_TRIGGERED_R1 (SHA l.45), SPELL_SHAMAN_GLYPH_OF_MANA_TIDE (l.48), SPELL_SHAMAN_MANA_TIDE_TOTEM (l.57), the Glyph of Totem of
 * Wrath 63280 and its SPELL_SHAMAN_TOTEM_OF_WRATH_SPELL_POWER (l.88), SPELL_SHAMAN_TOTEM_HEALING_STREAM_HEAL (l.66), SHAMAN_ICON_ID_TOTEM_OF_WRATH (l.95). */
const FIRE_NOVA_TRIGGERED_R1 = 8349, GLYPH_OF_MANA_TIDE = 55441, MANA_TIDE_ENERGIZE = 39609, GLYPH_OF_TOTEM_OF_WRATH = 63280, TOTEM_OF_WRATH_SPELL_POWER = 63283,
  HEALING_STREAM_HEAL = 52042, ICON_TOTEM_OF_WRATH = 2019;

/** The fire totem slot's totem (GetMap()->GetCreature(m_SummonSlot[1])), or undefined. */
const fireTotemOf = (world: World, caster: Unit): Unit | undefined => summonInSlot(world, caster, SUMMON_SLOT.TOTEM_FIRE);

/** IsWithinDistInMap (O l.1261–1293, l.1386–1389): 3D, both combat reaches, strictly below. */
function withinDistInMap(a: Unit, b: Unit, range: number): boolean {
  const max = f(f(f(range) + f(a.combatReach)) + f(b.combatReach));
  return pointDistSq({ x: a.pos.x, y: a.pos.y, ...(a.z !== undefined ? { z: a.z } : {}) }, b.pos, b.z, `${a.name} and ${b.name}`) < f(max * max);
}

// -1535 Fire Nova (spell_sha_fire_nova SHA l.755–806): CheckFireTotem (l.775–789): the fire totem within GetSpellMaxRangeForTarget (the friendly
// range at the owner's totem, friendly.ts maxRangeFor: 30 yd for rank 9) else SPELL_FAILED_OUT_OF_RANGE; none: SPELL_FAILED_CUSTOM_ERROR with
// SPELL_CUSTOM_ERROR_MUST_HAVE_FIRE_TOTEM 83 (SharedDefines.h l.1214; the client's text is GlobalStrings' SPELL_FAILED_CUSTOM_ERROR_83).
// HandleDummy at effect 0 (l.791–799): the caster casts the triggered rank of the same rank at the totem, triggered (its TARGET_DEST_DEST
// area centres on the totem: InitExplicitTargets S l.810–822, cast.ts castTriggered's destination at the unit).
spellScripts.spell_sha_fire_nova = {
  casts: SCRIPT_CASTS.spell_sha_fire_nova,
  checkCast: (world, caster, _explicit, spell) => {
    const totem = fireTotemOf(world, caster);
    if (!totem) return { refusal: "aura", result: "SPELL_FAILED_CUSTOM_ERROR_83" };
    return withinDistInMap(caster, totem, maxRangeFor(caster, totem, spell)) ? null : "range";
  },
  effectHitTarget: {
    0: (world, caster, _target, spell, _value, at) => {
      const totem = fireTotemOf(world, caster);
      if (!totem || summonStateOf(totem)?.kind !== "totem") return;
      const triggered = chainOf(FIRE_NOVA_TRIGGERED_R1)[rankOf(spell.id) - 1];
      if (triggered === undefined) throw new Error(`spell ${spell.id}: Fire Nova's triggered rank ${rankOf(spell.id)} is not exported`);
      castTriggered(world, caster, totem, triggered, at);
    },
  },
};

/**
 * The fire totem's m_spells[0] effects 0 and 1 as a percentage (CalculatePct, int32): Totem of Wrath IV's spell power 57663 for the glyph's
 * 63283. `caster` null: CalcValue() (SHA l.120–121), else CalcValue(caster) (l.1664–1665).
 */
function totemSpellShare(world: World, totem: Unit, caster: Unit | null, pct: number): Record<number, number> | null {
  const state = summonStateOf(totem);
  const id = state === undefined ? undefined : summonCreatureOf(state.entry).spells[0];
  const record = id === undefined ? undefined : recordOf(id);
  if (id === undefined || !record) return null;
  const rng = unitRng(world, caster ?? totem);
  const value = (i: number) => (record.effects.some((e) => e.i === i) ? calcValue(caster, { ...record, id }, i, rng) : 0);
  return { 0: pctOf(value(0), pct), 1: pctOf(value(1), pct) };
}
/** The caster's Glyph of Totem of Wrath effect 0 amount (GetAuraEffect(63280, EFFECT_0)), or undefined. */
const glyphOfTotemOfWrath = (caster: Unit): number | undefined => auraEffectsOf(caster).find((e) => e.spell === GLYPH_OF_TOTEM_OF_WRATH && e.i === 0)?.amount;

// -30706 Totem of Wrath (spell_sha_totem_of_wrath SHA l.111–131): AfterCast, with the Glyph of Totem of Wrath, the fire slot's totem's
// m_spells[0] effects 0 and 1 by CalcValue() as the glyph's percentage → CastCustomSpell(caster, 63283, bp0, bp1, triggered).
spellScripts.spell_sha_totem_of_wrath = {
  casts: SCRIPT_CASTS.spell_sha_totem_of_wrath,
  afterCast: (world, caster, _spell, _targets, at) => {
    const pct = glyphOfTotemOfWrath(caster);
    const totem = pct === undefined ? undefined : fireTotemOf(world, caster);
    if (pct === undefined || !totem) return;
    const amounts = totemSpellShare(world, totem, null, pct);
    if (amounts) castTriggered(world, caster, caster, TOTEM_OF_WRATH_SPELL_POWER, at, { amounts, triggeredBy: GLYPH_OF_TOTEM_OF_WRATH });
  },
};

// 63280 Glyph of Totem of Wrath (spell_sha_glyph_of_totem_of_wrath SHA l.1628–1674): CheckProc a spell with Totem of Wrath's icon (l.1641–1648);
// OnEffectProc 0 PreventDefaultAction, then the actor's fire slot totem's m_spells[0] effects 0 and 1 by CalcValue(actor) as the glyph's amount
// → CastCustomSpell(actor, 63283, bp0, bp1, triggered) (l.1650–1667). The proc comes at the cast's CAST phase, before the new totem stands
// (S l.4106–4145 before handle_immediate): the slot's older fire totem, or none (nothing); the AfterCast above gives the new one's.
auraScripts.spell_sha_glyph_of_totem_of_wrath = {
  casts: SCRIPT_CASTS.spell_sha_glyph_of_totem_of_wrath,
  prevents: [0],
  checkProc: (c) => c.ev.spell?.icon === ICON_TOTEM_OF_WRATH,
  effectProc: {
    0: (c) => {
      const actor = c.ev.actor;
      const totem = fireTotemOf(c.world, actor);
      if (!totem) return "prevent";
      const amounts = totemSpellShare(c.world, totem, actor, c.amount(0));
      if (amounts) castTriggered(c.world, actor, actor, TOTEM_OF_WRATH_SPELL_POWER, c.ev.at, { amounts, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

// 16191 Mana Tide (spell_sha_mana_tide SHA l.1091–1111): OnEffectPeriodic 0 PreventDefaultAction, the holder casts the trigger 39610 with its
// base point 0 the aura effect's amount, triggered by the aura (its caster the original caster, Unit::CastSpell U l.1387–1389).
auraScripts.spell_sha_mana_tide = {
  casts: SCRIPT_CASTS.spell_sha_mana_tide,
  effectPeriodic: {
    0: (c) => {
      const record = recordOf(c.spell)!;
      const e = record.effects.find((x) => x.i === c.i)!;
      const amount = c.held ? heldAmount(c.held, e) : e.points;
      castTriggered(c.world, c.holder, null, e.trigger, c.at, { amounts: { 0: amount }, triggeredBy: c.spell, originalCaster: c.caster.id });
      return "prevent";
    },
  },
};

// 39610 Mana Tide Totem (spell_sha_mana_tide_totem SHA l.1113–1145): at each hit unit with mana as its active power, the effect's value plus the
// owner's Glyph of Mana Tide 55441 effect 0, as a percentage of the unit's maximum mana → the caster casts 39609 at it with that base point 0,
// triggered, with the original caster. [I] A model member (no runner state) keeps no mana (Unit.power): it gets nothing here.
spellScripts.spell_sha_mana_tide_totem = {
  casts: SCRIPT_CASTS.spell_sha_mana_tide_totem,
  effectHitTarget: {
    0: (world, caster, target, _spell, value, at) => {
      const state = casterState(target);
      if (!state || state.powerType !== POWER.MANA || !target.maxPower) return;
      let pct = value;
      const owner = caster.kind === "totem" ? registeredOwner(caster) : undefined;
      const glyph = owner ? auraEffectsOf(owner).find((e) => e.spell === GLYPH_OF_MANA_TIDE && e.i === 0) : undefined;
      if (glyph) pct += glyph.amount;
      castTriggered(world, caster, target, MANA_TIDE_ENERGIZE, at, { amounts: { 0: pctOf(target.maxPower, pct) }, originalCaster: caster.id });
    },
  },
};

/** The totem's periodic aura that triggers `spell` (GetTriggeringSpell of a periodic trigger's cast): Healing Stream's 58765 for 58761. */
function triggeringAuraOf(caster: Unit, spell: number): SpellInfo | undefined {
  for (const a of caster.auras) {
    const r = recordOf(a.spell);
    if (r?.effects.some((e) => e.aura === AURA.PERIODIC_TRIGGER_SPELL && e.trigger === spell)) return spellInfo(a.spell);
  }
  return undefined;
}

// 58761 Healing Stream Totem (spell_sha_healing_stream_totem SHA l.836–878): at each hit unit, from the totem's owner: the effect's value with
// the owner's SpellHealingBonusDone of the triggering spell (the totem's 58765), Restorative Totems' DUMMY effect 1 (AddPct), the Glyph of
// Healing Stream Totem 55456 (AddPct), the unit's SpellHealingBonusTaken from the owner; then the totem casts 52042 at it with that base
// point 0, triggered, with the original caster (whose heal takes the owner's done bonus again, heal.ts: U l.9341–9352, l.9366–9370).
spellScripts.spell_sha_healing_stream_totem = {
  casts: SCRIPT_CASTS.spell_sha_healing_stream_totem,
  effectHitTarget: {
    0: (world, caster, target, spell, value, at) => {
      let damage = value;
      if (caster.kind === "totem") {
        const owner = registeredOwner(caster);
        const triggering = triggeringAuraOf(caster, spell.id);
        if (triggering) damage = healingDone(owner, target, triggering, 0, damage);
        const restorative = restorativeTotemsOf(owner);
        if (restorative !== undefined) damage += pctOf(damage, restorative);
        const glyph = auraEffectsOf(owner).find((e) => e.spell === GLYPH_OF_HEALING_STREAM_TOTEM && e.i === 0);
        if (glyph) damage += pctOf(damage, glyph.amount);
        if (triggering) damage = healingTaken(owner, target, triggering, damage);
      }
      castTriggered(world, caster, target, HEALING_STREAM_HEAL, at, { amounts: { 0: damage }, originalCaster: caster.id });
    },
  },
};
