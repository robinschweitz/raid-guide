// Dispels (stage S3a2 Task 15): Unit::GetDispellableAuraList (U l.5682–5742), Spell::EffectDispel (SE l.2720–2815) with
// Aura::CalcDispelChance (SA l.1255–1274), and Unit::RemoveAurasDueToSpellByDispel (U l.5002–5062) with the AfterDispel hook; CheckCast's
// SPELL_FAILED_NOTHING_TO_DISPEL (S l.6289–6330) is castable.ts's, through dispelRefusal here. The random pick and the roll come from the
// dispelling caster's unit stream (urand and roll_chance_i draw from the server's one generator; ours is per unit, as everywhere).

import type { Aura, Unit, World } from "../types.ts";
import { emit } from "../world.ts";
import { range, type Rng } from "../rng.ts";
import { removeAuraEntry } from "../combat.ts";
import { EFFECT, hasAttr, isModuleCast, isModuleSpell, moduleCastOf, moduleSpellInfo, recordHasAttr, recordOf, scriptNamesOf, spellInfo, type EffectData, type SpellInfo } from "./data.ts";
import { applyModF, auraSum, OP, type CastContext } from "./mods.ts";
import { isPositiveSpell } from "./procs.ts";
import { castTriggered, forwardAssistThreat, isAreaEffect } from "./cast.ts";
import { allEffectsMechanics, calcValue, effectValue } from "./damage.ts";
import { DISPEL_CASTS } from "./scripts/casts.ts";
import { isInRaidWith } from "./friendly.ts";
import { reduceStacks } from "./auras.ts";
import { auraScripts, inScript } from "./hooks.ts";
import { holds } from "./scripts/common.ts";
import { CROWD_CONTROL_CASTS } from "../bosses/casts.ts";

/** DispelType (SharedDefines.h l.1375–1390): MAGIC 1, DISEASE 3, ALL 7 and DISPEL_ALL_MASK; MECHANIC_BANISH 18 (SD). */
const DISPEL_MAGIC = 1, DISPEL_DISEASE = 3, DISPEL_ALL = 7, DISPEL_ALL_MASK = (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4), MECHANIC_BANISH = 18;
/** SPELL_AURA_MOD_DISPEL_RESIST 235 (SpellAuraDefines.h l.298); Unholy Blight's 50536 (U l.5685). */
const MOD_DISPEL_RESIST = 235, UNHOLY_BLIGHT = 50536;
/** SPELL_ATTR7_DISPEL_REMOVES_CHARGES (SD l.639), SPELL_ATTR0_NO_IMMUNITIES (SD l.399), SPELL_ATTR1_INITIATE_COMBAT (SD l.416). */
const DISPEL_REMOVES_CHARGES = { ex: 7, bit: 0x00000400 }, NO_IMMUNITIES = { ex: 0, bit: 0x20000000 }, INITIATE_COMBAT = { ex: 1, bit: 0x00000200 };

/**
 * The modules' magic auras (Dispel 1) whose positivity is built: a Cult Fanatic's Vampiric Might on himself; the slows of Lady Deathwhisper's
 * Frostbolt Volley and Frostbolt on the raid (23 Dec 2026); Prince Taldaram's Glittering Sparks (24 Dec 2026); the Spirit Warden's
 * Soul Rip and the Raging Spirits' Soul Shriek (25 Dec 2026).
 */
const MODULE_MAGIC_AURAS: readonly number[] = [70674, 72905, 71420, 71807, 70759, 69397, 69242, 74562, 74792];

/** SpellInfo::GetDispelMask(type) (SI l.1980–1987). */
export const dispelMaskOf = (type: number): number => (type === DISPEL_ALL ? DISPEL_ALL_MASK : (1 << type) >>> 0);

/**
 * An aura's Dispel (Spell.dbc field 2, SpellInfo::Dispel): a runner aura's record's; a boss module's aura (no `since`) its module cast's or,
 * for a module damage spell's aura, its record's (bosses/casts.ts MODULE_CASTS, MODULE_DAMAGE: Deathwhisper's Frost Fever 67767, a disease,
 * which an Abolish Disease removes; S7a2 Task 8); else none.
 */
export function dispelOf(aura: Aura): number {
  if (aura.since !== undefined) return recordOf(aura.spell)?.dispel ?? 0;
  if (isModuleCast(aura.spell)) return moduleCastOf(aura.spell).dispel;
  return isModuleSpell(aura.spell) ? moduleSpellInfo(aura.spell).dispel ?? 0 : 0;
}

/**
 * SpellInfo::IsPositive of a held aura's spell, where it is built: a runner aura's (procs.ts isPositiveSpell on its SpellInfo); a bot's crowd
 * control (bots.ts CROWD_CONTROL, a module aura) by its Spell.dbc fields (the module casts' export, bosses/casts.ts CROWD_CONTROL_CASTS):
 * it lands on a charmed player and outlasts the charm (Fable, 7 Dec 2026), so a friend's cure asks it; a module's magic aura
 * the same way (MODULE_MAGIC_AURAS; 22 Dec 2026), which an enemy's dispel or a friend's asks. Any other module aura: null.
 */
export function positiveAura(aura: Aura): boolean | null {
  if (aura.since !== undefined) return isPositiveSpell(spellInfo(aura.spell));
  if (CROWD_CONTROL_CASTS.includes(aura.spell) || MODULE_MAGIC_AURAS.includes(aura.spell)) return isPositiveSpell({ id: aura.spell, ...moduleCastOf(aura.spell) });
  return null;
}

/**
 * GetDispellableAuraList (U l.5682–5742): the target's visible auras (a sheet's passive is not one: no passive, l.5715) the mask meets
 * (the aura's GetDispelMask, l.5718), each with its count (its charges with SPELL_ATTR7_DISPEL_REMOVES_CHARGES, else its stacks, l.5736–5739):
 * - the target's reaction to the caster: friendly for a raid player at a raid player (friendly.ts isInRaidWith), else hostile (l.5688–5689;
 *   no neutral unit here);
 * - a magic aura only when its positivity differs (l.5720–5726): a friend removes no positive magic, an enemy no negative magic; a boss
 *   module's magic aura other than a bot's crowd control or MODULE_MAGIC_AURAS is an error (its positivity is not built, positiveAura);
 * - a banish only for a dispel with SPELL_ATTR0_NO_IMMUNITIES (l.5729–5732);
 * - no disease under Unholy Blight 50536 (l.5685–5686).
 */
export function dispellableList(caster: Unit, target: Unit, mask: number, dispel: SpellInfo): { aura: Aura; count: number }[] {
  if (mask & (1 << DISPEL_DISEASE) && holds(target, UNHOLY_BLIGHT)) mask &= ~(1 << DISPEL_DISEASE);
  const positive = isInRaidWith(caster, target);
  const out: { aura: Aura; count: number }[] = [];
  for (const aura of target.auras) {
    if (!(dispelMaskOf(dispelOf(aura)) & mask)) continue;
    const record = recordOf(aura.spell);
    if (dispelOf(aura) === DISPEL_MAGIC) {
      const auraPositive = positiveAura(aura);
      if (auraPositive === null) throw new Error(`${target.name}'s module aura ${aura.spell}: a magic dispel needs its positivity, not built`);
      if (auraPositive === positive) continue;
    }
    if (record?.mechanic === MECHANIC_BANISH && !hasAttr(dispel, NO_IMMUNITIES)) continue;
    const count = record && recordHasAttr(record, DISPEL_REMOVES_CHARGES) ? aura.charges ?? 0 : aura.stacks ?? 1;
    if (count > 0) out.push({ aura, count });
  }
  return out;
}

/**
 * CheckCast's dispel part (S l.6289–6330), for an untriggered cast at a unit: a spell whose effects are all dispels (another effect ends
 * it), none at an area and without SPELL_ATTR1_INITIATE_COMBAT, with a dispel mask: true (SPELL_FAILED_NOTHING_TO_DISPEL) when the
 * target's GetDispellableAuraList is empty. The sanctuary case (l.6312–6323) needs PvP: not reached.
 */
export function nothingToDispel(caster: Unit, target: Unit, spell: SpellInfo): boolean {
  let mask = 0;
  for (const e of spell.effects) {
    if (e.effect !== EFFECT.DISPEL) return false;
    if (isAreaEffect(e) || hasAttr(spell, INITIATE_COMBAT)) return false;
    mask |= dispelMaskOf(e.misc);
  }
  return mask !== 0 && dispellableList(caster, target, mask, spell).length === 0;
}

/**
 * Aura::CalcDispelChance (SA l.1255–1274): 100 − the aura caster's SPELLMOD_RESIST_DISPEL_CHANCE on the aura's spell (from 0; a runner caster
 * with a sheet) − for an offensive dispel the target's SPELL_AURA_MOD_DISPEL_RESIST (GetTotalAuraModifier), the resist within 0–100.
 */
function dispelChance(world: World, aura: Aura, target: Unit, offensive: boolean): number {
  let resist = 0;
  const auraCaster = world.units[aura.source];
  if (auraCaster?.sheet && aura.since !== undefined) resist = Math.trunc(applyModF(auraCaster, spellInfo(aura.spell), OP.RESIST_DISPEL_CHANCE, 0));
  if (offensive) resist += auraSum(target, MOD_DISPEL_RESIST);
  return 100 - Math.min(100, Math.max(0, resist));
}

/**
 * Spell::EffectDispel (SE l.2720–2815) at HIT_TARGET:
 * - its dispel mask from the effect's misc (GetDispelMask, l.2733–2734), the list (l.2736–2739);
 * - `damage` attempts while the list lasts (l.2746): a random entry (urand, l.2749), its chance (l.2752); a chance of 0 leaves the list
 *   without an attempt (l.2754–2757); roll_chance_i (`chance > irand(0, 99)`, Random.h): a success counts one charge for that aura, merged per
 *   aura, and the entry's count falls (gone at 0, l.2762–2775); a failure counts too (SMSG_DISPEL_FAILED, l.2776–2786, not on our stream);
 * - at a friend the assist threat 0 (ForwardThreatForAssistingMe, l.2792–2794);
 * - each success: the dispel event (SMSG_SPELLDISPELLOG, l.2799–2811) and RemoveAurasDueToSpellByDispel (U l.5002–5062): OnDispel (none
 *   built), ModCharges or ModStackAmount(−removed, AURA_REMOVE_BY_ENEMY_SPELL) (auras.ts reduceStacks; a module aura, one application, goes
 *   whole), then AfterDispel (hooks.ts AuraScript.afterDispel); the family cases (Noxious Stings, Icy Clutch, l.5024–5051) are none of ours.
 * A charges-based aura (DISPEL_REMOVES_CHARGES) is ModCharges: not built (an error).
 */
export function effectDispel(world: World, caster: Unit, target: Unit, spell: SpellInfo, e: EffectData, rng: Rng, at: number, ctx?: CastContext): void {
  const list = dispellableList(caster, target, dispelMaskOf(e.misc), spell);
  if (!list.length) return;
  const friendly = isInRaidWith(caster, target);
  const damage = effectValue(caster, spell, e, rng, ctx);
  const success: { aura: Aura; removed: number }[] = [];
  for (let count = 0; count < damage && list.length;) {
    const i = range(rng, 0, list.length - 1);
    const entry = list[i]!;
    const chance = dispelChance(world, entry.aura, target, !friendly);
    if (!chance) { list.splice(i, 1); continue; }
    if (chance > range(rng, 0, 99)) {
      const known = success.find((s) => s.aura === entry.aura);
      if (known) known.removed++; else success.push({ aura: entry.aura, removed: 1 });
      if (--entry.count <= 0) list.splice(i, 1);
    }
    count++;
  }
  if (friendly) forwardAssistThreat(world, caster, target, 0, spell);
  for (const { aura, removed } of success) {
    emit(world, { e: "dispel", source: caster.id, unit: target.id, spell: spell.id, aura: aura.spell });
    const record = recordOf(aura.spell);
    if (aura.since === undefined) { removeAuraEntry(world, target, aura, "enemySpell", at); continue; }
    if (record && recordHasAttr(record, DISPEL_REMOVES_CHARGES)) throw new Error(`aura ${aura.spell}: a dispel's ModCharges (SPELL_ATTR7_DISPEL_REMOVES_CHARGES, U l.5013–5014) is not built`);
    reduceStacks(world, target, aura, removed, at);
    for (const name of scriptNamesOf(aura.spell)) {
      const hook = auraScripts[name]?.afterDispel;
      if (hook) inScript(name, () => hook(world, target, aura, removed, at, caster));
    }
  }
  if (success.length) devourMagicHeal(world, caster, spell, rng, at);
}

/**
 * Spell::EffectDispelMechanic (SE l.5433–5481) at HIT_TARGET (24 Dec 2026: Tremor Totem's 8146 on charm, fear and sleep): every aura the target owns
 * whose spell or effect has the effect's mechanic (its misc; GetAllEffectsMechanicMask), each with its dispel chance, goes with
 * AURA_REMOVE_BY_ENEMY_SPELL; at a friend the assist threat 0. A base value of 1 stops after the first ("only removes 1 bleed effect"): the
 * field BasePoints as SpellInfo holds it (Spell.dbc's, before the die), 0 for Tremor Totem.
 */
export function effectDispelMechanic(world: World, caster: Unit, target: Unit, spell: SpellInfo, e: EffectData, rng: Rng, at: number): void {
  const friendly = isInRaidWith(caster, target);
  const out: Aura[] = [];
  for (const aura of target.auras) {
    const record = recordOf(aura.spell);
    if (dispelChance(world, aura, target, !friendly) <= range(rng, 0, 99) || !record || !allEffectsMechanics(record).has(e.misc)) continue;
    out.push(aura);
    if (e.points === 1) break;
  }
  for (const aura of out) {
    emit(world, { e: "dispel", source: caster.id, unit: target.id, spell: spell.id, aura: aura.spell });
    removeAuraEntry(world, target, aura, "enemySpell", at);
  }
  if (friendly) forwardAssistThreat(world, caster, target, 0, spell);
}

// ---- Devour Magic's heal (17 Dec 2026, the warlock's full kit) ----
/** SPELLCATEGORY_DEVOUR_MAGIC (SpellMgr.h l.43) and SPELLFAMILY_WARLOCK 5. */
const SPELLCATEGORY_DEVOUR_MAGIC = 12, SPELLFAMILY_WARLOCK = 5;
/** The Glyph of Felhunter (SE l.2830). */
const GLYPH_OF_FELHUNTER = 56249;
/**
 * EffectDispel's "On success dispel" (SE l.2822–2832), after the removals: a warlock spell of SPELLCATEGORY_DEVOUR_MAGIC casts 19658 at its
 * caster, triggered, with effect 1's CalcValue() as base point 0 (no caster given: no level part; Devour Magic 48011's 1150), and at the
 * caster's owner too when he holds the Glyph of Felhunter (DISPEL_CASTS).
 */
function devourMagicHeal(world: World, caster: Unit, spell: SpellInfo, rng: Rng, at: number): void {
  if (spell.family !== SPELLFAMILY_WARLOCK || spell.cast.category !== SPELLCATEGORY_DEVOUR_MAGIC) return;
  const [heal] = DISPEL_CASTS[spell.id] ?? [];
  if (heal === undefined) throw new Error(`spell ${spell.id}: a Devour Magic without its heal in scripts/casts.ts DISPEL_CASTS`);
  const amount = calcValue(null, spell, 1, rng);
  castTriggered(world, caster, caster, heal, at, { amounts: { 0: amount } });
  const owner = caster.owner === undefined ? undefined : world.units[caster.owner];
  if (owner && (owner.auras.some((a) => a.spell === GLYPH_OF_FELHUNTER) || owner.sheet?.auras.includes(GLYPH_OF_FELHUNTER))) castTriggered(world, owner, owner, heal, at, { amounts: { 0: amount } });
}
