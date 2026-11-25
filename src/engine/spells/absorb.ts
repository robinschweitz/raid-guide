// Absorbs (stage S2a2): the absorb part of Unit::CalcAbsorbResist (U l.2414–2490), after the caller's resist, for a direct
// spell hit (CalculateSpellDamageTaken U l.1651: SPELL_DIRECT_DAMAGE), a melee swing (CalculateMeleeDamage U l.1983: the
// white swing's DIRECT_DAMAGE) and a DoT tick (HandlePeriodicDamageAurasTick SAE l.6425: DOT). SPELL_AURA_SCHOOL_ABSORB with
// its scripts' DoEffectCalcAmount, OnEffectAbsorb and AfterEffectAbsorb; the rest of the function (the mana shields, the
// split damage, the attacker's absorb-ignoring auras) is an error where met.

import type { Aura, Unit, World } from "../types.ts";
import { removeAuraEntry } from "../combat.ts";
import { AURA_EFFECTS, recordOf, scriptNamesOf, type SpellInfo } from "./data.ts";
import { AURA, auraEffectsOf, heldAmount } from "./mods.ts";
import { auraScripts, inScript, type AbsorbCall } from "./hooks.ts";

/** SPELL_AURA_MOD_TARGET_ABSORB_SCHOOL 194, MOD_TARGET_ABILITY_ABSORB_SCHOOL 195, SPLIT_DAMAGE_PCT 81, SPLIT_DAMAGE_FLAT 153 (SAD). */
const TARGET_ABSORB = 194, TARGET_ABILITY_ABSORB = 195, SPLIT_PCT = 81, SPLIT_FLAT = 153;

/** The kind of damage, as DamageInfo's DamageEffectType: SPELL_DIRECT_DAMAGE, DOT, or the white swing's DIRECT_DAMAGE. */
export type DamageKind = "direct" | "dot" | "melee";

/**
 * AbsorbAuraOrderPred's special auras (SpellAuraEffects.h l.351–404: the wards, Sacred Shield, Fel Blossom, Divine Aegis, Ice
 * Barrier, Sacrifice), which go first: not built. Every other absorb keeps the holder's order (std::sort is not stable; our
 * own choice).
 */
function checkOrder(spell: number): void {
  const r = recordOf(spell)!;
  const category = r.cast?.category;
  if (category === undefined && (r.family === 3 || r.family === 5))
    throw new Error(`aura ${spell}: its category (AbsorbAuraOrderPred's wards, SpellAuraEffects.h l.360–367) is not in characters.json`);
  if (((r.family === 3 || r.family === 5) && category === 56) || spell === 58597 || spell === 28527 || spell === 47753 || category === 471 || (r.family === 5 && r.icon === 693))
    throw new Error(`aura ${spell}: its place in AbsorbAuraOrderPred (SpellAuraEffects.h l.351–404) is not built`);
}

/** One SCHOOL_ABSORB effect on the victim: its aura (null for a sheet's passive), the spell, the effect index, its school mask and amount. */
interface Absorber { held: Aura | null; spell: number; i: number; misc: number; amount: number }

/**
 * The victim's SCHOOL_ABSORB effects in order (Unit::GetAuraEffectsByType: the order they were applied in):
 * - the sheet's passive ones (the spells of sheet.auras: a lab that leaves a passive out of it does not hold it), with the
 *   amount its scripts' DoEffectCalcAmount make of the sheet's (AuraEffect::CalculateAmount SAE l.578). A passive one that
 *   counts its amount (≥ 0 after its scripts) would need its own remaining amount, kept across hits: not built;
 * - then the held ones, with their amounts (applyAura's, its DoEffectCalcAmount included).
 */
function absorbersOf(world: World, victim: Unit): Absorber[] {
  const out: Absorber[] = [];
  const passives = victim.sheet?.auras ?? [];
  for (const e of victim.sheet?.auraEffects ?? []) {
    if (e.aura !== AURA.SCHOOL_ABSORB || !passives.includes(e.spell)) continue;
    let amount = e.amount;
    for (const name of scriptNamesOf(e.spell)) {
      const calc = auraScripts[name]?.calcAmount?.[e.i];
      if (calc) amount = inScript(name, () => calc({ world, caster: victim, holder: victim, spell: e.spell, i: e.i, amount, held: null }));
    }
    if (amount >= 0) throw new Error(`aura ${e.spell}: a passive absorb that counts its amount (${amount}) is not built`);
    out.push({ held: null, spell: e.spell, i: e.i, misc: e.misc, amount });
  }
  for (const a of victim.auras) {
    for (const e of recordOf(a.spell)?.effects ?? []) {
      if (AURA_EFFECTS.has(e.effect) && e.aura === AURA.SCHOOL_ABSORB) out.push({ held: a, spell: a.spell, i: e.i, misc: e.misc, amount: heldAmount(a, e) });
    }
  }
  for (const x of out) checkOrder(x.spell);
  return out;
}

/**
 * CalcAbsorbResist's absorb part (U l.2414–2490) for `damage` of school mask `school` on `victim` at `at`, after the resist:
 * returns the damage left and the absorbed. For each SCHOOL_ABSORB effect while damage is left (l.2437–2475):
 * - an aura removed meanwhile is skipped (l.2441–2443), and so is one of another school (l.2444–2445);
 * - the absorb starts at its amount, 0 for an unlimited one (below 0, l.2448–2451);
 * - its scripts' OnEffectAbsorb may set it or prevent the default (l.2457–2461);
 * - it is kept within 0 and the damage left (l.2464); the attacker's AddPct(−auraAbsorbMod) is 0 here (l.2414–2428 and l.2467:
 *   an attacker holding MOD_TARGET_ABSORB_SCHOOL or MOD_TARGET_ABILITY_ABSORB_SCHOOL is an error);
 * - the damage less it, then AfterEffectAbsorb (l.2469–2472);
 * - an aura that counts its amount (≥ 0) loses it, and at 0 goes by AURA_REMOVE_BY_ENEMY_SPELL (l.2474–2482).
 * The mana shields (MANA_SHIELD, l.2492–2540) and the split damage (l.2542–2690) are errors.
 */
export function absorbDamage(world: World, attacker: Unit | null, victim: Unit, damage: number, school: number, source: SpellInfo | null, kind: DamageKind, at: number): { damage: number; absorbed: number } {
  if (!victim.alive || damage <= 0) return { damage, absorbed: 0 };
  const victimAuras = auraEffectsOf(victim);
  const unbuilt = victimAuras.find((e) => e.aura === AURA.MANA_SHIELD || e.aura === SPLIT_PCT || e.aura === SPLIT_FLAT);
  if (unbuilt) throw new Error(`${victim.name} holds aura ${unbuilt.spell}: mana shields and split damage (CalcAbsorbResist U l.2492–2690) are not built`);
  const ignoring = attacker ? auraEffectsOf(attacker).find((e) => e.aura === TARGET_ABSORB || e.aura === TARGET_ABILITY_ABSORB) : undefined;
  if (ignoring) throw new Error(`${attacker!.name} holds aura ${ignoring.spell}: ignoring absorbs (U l.2414–2428) is not built`);
  if (!victimAuras.some((e) => e.aura === AURA.SCHOOL_ABSORB)) return { damage, absorbed: 0 };
  let left = damage, absorbed = 0;
  for (const x of absorbersOf(world, victim)) {
    if (left <= 0) break;
    if (x.held && !victim.auras.includes(x.held)) continue;
    if (!(x.misc & school)) continue;
    let current = x.amount < 0 ? 0 : x.amount;
    const call: AbsorbCall = { world, holder: victim, held: x.held, spell: x.spell, i: x.i, damage: left, school, source, kind, attacker, at };
    let prevented = false;
    for (const name of scriptNamesOf(x.spell)) {
      const hook = auraScripts[name]?.absorb?.[x.i];
      if (!hook) continue;
      const r = inScript(name, () => hook(call, current));
      if (r === "prevent") prevented = true; else current = r;
    }
    if (prevented) continue;
    current = Math.min(Math.max(Math.trunc(current), 0), left);
    left -= current;
    absorbed += current;
    for (const name of scriptNamesOf(x.spell)) {
      const hook = auraScripts[name]?.afterAbsorb?.[x.i];
      if (hook) inScript(name, () => hook({ ...call, damage: left }, current));
    }
    if (x.held) {
      const e = recordOf(x.spell)!.effects.find((y) => y.i === x.i)!;
      const amount = heldAmount(x.held, e);
      if (amount >= 0) {
        x.held.amounts = { ...(x.held.amounts ?? {}), [x.i]: amount - current };
        if (amount - current <= 0) removeAuraEntry(world, victim, x.held, "enemySpell", at);
      }
    }
  }
  return { damage: left, absorbed };
}
