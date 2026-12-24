// Absorbs (stage S2a2): the absorb part of Unit::CalcAbsorbResist (U l.2414–2490), after the caller's resist, for a direct
// spell hit (CalculateSpellDamageTaken U l.1651: SPELL_DIRECT_DAMAGE), a melee swing (CalculateMeleeDamage U l.1983: the
// white swing's DIRECT_DAMAGE) and a DoT tick (HandlePeriodicDamageAurasTick SAE l.6425: DOT). SPELL_AURA_SCHOOL_ABSORB with
// its scripts' DoEffectCalcAmount, OnEffectAbsorb and AfterEffectAbsorb; SPLIT_DAMAGE_PCT (S6a Task 10, U l.2620–2690: Divine
// Sacrifice); for runner and model victims (S7a1 Task 2 [Fable, 6 Dec 2026, Q1]); the rest of the function (the mana shields,
// the flat split, the attacker's absorb-ignoring auras) is an error where met.

import type { Aura, Unit, World } from "../types.ts";
import { applyDamage, attacked, removeAuraEntry } from "../combat.ts";
import { ATTR, AURA_EFFECTS, hasAttr, recordOf, scriptNamesOf, type SpellInfo } from "./data.ts";
import { pctOf } from "./scripts/common.ts";
import { isValidAssistTarget } from "./friendly.ts";
import { isImmuneToSchoolMask } from "./immunity.ts";
import { rollSpellResist } from "./rolls.ts";
import { unitRng } from "../rng.ts";
import { AURA, auraEffectsOf, heldAmount, isAffected } from "./mods.ts";
import { auraScripts, inScript, type AbsorbCall } from "./hooks.ts";

/** SPELL_AURA_MOD_TARGET_ABSORB_SCHOOL 194, MOD_TARGET_ABILITY_ABSORB_SCHOOL 195, SPLIT_DAMAGE_PCT 81, SPLIT_DAMAGE_FLAT 153 (SAD). */
const TARGET_ABSORB = 194, TARGET_ABILITY_ABSORB = 195, SPLIT_PCT = 81, SPLIT_FLAT = 153;

/** The kind of damage, as DamageInfo's DamageEffectType: SPELL_DIRECT_DAMAGE, DOT, or the white swing's DIRECT_DAMAGE. */
export type DamageKind = "direct" | "dot" | "melee";

/**
 * AbsorbAuraOrderPred (SpellAuraEffects.h l.351–404; the sort at U l.2438), as a rank: the wards (a mage's or a warlock's category 56) 0,
 * Sacred Shield 58597 1, Fel Blossom 28527 2, Divine Aegis 47753 3, Ice Barrier (category 471) 4, Sacrifice (a warlock's icon 693) 5, every
 * other absorb 6. The sort keeps the holder's order among equal ranks (std::sort is not stable; our own choice, as before S6a).
 */
function orderRank(spell: number): number {
  const r = recordOf(spell)!;
  const category = r.cast?.category;
  if (category === undefined && (r.family === 3 || r.family === 5))
    throw new Error(`aura ${spell}: its category (AbsorbAuraOrderPred's wards, SpellAuraEffects.h l.360–367) is not in characters.json`);
  if ((r.family === 3 || r.family === 5) && category === 56) return 0;
  if (spell === 58597) return 1;
  if (spell === 28527) return 2;
  if (spell === 47753) return 3;
  if (category === 471) return 4;
  if (r.family === 5 && r.icon === 693) return 5;
  return 6;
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
  const rank = new Map(out.map((x) => [x, orderRank(x.spell)]));
  return out.map((x, k) => ({ x, k })).sort((a, b) => rank.get(a.x)! - rank.get(b.x)! || a.k - b.k).map(({ x }) => x);
}

/**
 * auraAbsorbMod (U l.2416–2433): the attacker's GetMaxPositiveAuraModifierByMiscMask(MOD_TARGET_ABSORB_SCHOOL, the school mask), then the
 * larger of it and GetMaxPositiveAuraModifier(MOD_TARGET_ABILITY_ABSORB_SCHOOL) over the effects whose misc meets the mask and that affect the
 * spell (IsAffectedOnSpell: none without a spell); within 0 and 100. A maximum positive modifier is the largest amount above 0, else 0.
 */
function absorbIgnoreOf(attacker: Unit, school: number, source: SpellInfo | null): number {
  let mod = 0;
  for (const e of auraEffectsOf(attacker)) {
    if (e.amount <= 0 || !(e.misc & school)) continue;
    if (e.aura === TARGET_ABSORB || (e.aura === TARGET_ABILITY_ABSORB && source && isAffected(source, e.family, e.classMask))) mod = Math.max(mod, e.amount);
  }
  return Math.min(Math.max(Math.fround(mod), 0), 100);
}

/**
 * CalcAbsorbResist's absorb part (U l.2414–2490) for `damage` of school mask `school` on `victim` at `at`, after the resist:
 * returns the damage left and the absorbed. For each SCHOOL_ABSORB effect while damage is left (l.2437–2475):
 * - an aura removed meanwhile is skipped (l.2441–2443), and so is one of another school (l.2444–2445);
 * - the absorb starts at its amount, 0 for an unlimited one (below 0, l.2448–2451);
 * - its scripts' OnEffectAbsorb may set it or prevent the default (l.2457–2461);
 * - it is kept within 0 and the damage left (l.2464), then AddPct(−auraAbsorbMod) (l.2467: absorbIgnoreOf, the attacker's
 *   MOD_TARGET_ABSORB_SCHOOL and MOD_TARGET_ABILITY_ABSORB_SCHOOL; the Destruction Warlock's Chaos Bolt Passive, 17 Dec 2026);
 * - the damage less it, then AfterEffectAbsorb (l.2469–2472);
 * - an aura that counts its amount (≥ 0) loses it, and at 0 goes by AURA_REMOVE_BY_ENEMY_SPELL (l.2474–2482).
 * The mana shields (MANA_SHIELD, l.2492–2540) and the flat split (l.2551–2618) are errors; the percent split follows (splitDamage), unless
 * this is a split's own part (`split`, CalcAbsorbResist's Splited: not split again, l.2550).
 * The victim is a runner unit or a model unit, one function for both [Fable, 6 Dec 2026, Q1] (S7a1 Task 2; S6c1's splitModelDamage
 * retired into it). For a model the caller has applied its taken step (combat.ts takenModifier: dealDamage, melee.ts creatureSwing and
 * creatureSpellStrike) and calls it only while the model holds a runner's absorb or split (combat.ts holdsAbsorb); the model's resist part
 * and mana shields stay unbuilt. A model's sheet passives are read as for a runner (absorbersOf).
 */
export function absorbDamage(world: World, attacker: Unit | null, victim: Unit, damage: number, school: number, source: SpellInfo | null, kind: DamageKind, at: number, split = false): { damage: number; absorbed: number } {
  if (!victim.alive || damage <= 0) return { damage, absorbed: 0 };
  const victimAuras = auraEffectsOf(victim);
  const unbuilt = victimAuras.find((e) => e.aura === AURA.MANA_SHIELD || e.aura === SPLIT_FLAT);
  if (unbuilt) throw new Error(`${victim.name} holds aura ${unbuilt.spell}: mana shields and the flat split (CalcAbsorbResist U l.2492–2618) are not built`);
  const splits = !split && victimAuras.some((e) => e.aura === SPLIT_PCT);
  if (!victimAuras.some((e) => e.aura === AURA.SCHOOL_ABSORB)) return splits ? splitDamage(world, attacker, victim, damage, 0, school, source, kind, at) : { damage, absorbed: 0 };
  // auraAbsorbMod (U l.2417–2432) acts only on the victim's SCHOOL_ABSORB auras.
  const ignore = attacker ? absorbIgnoreOf(attacker, school, source) : 0;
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
    // AddPct(currentAbsorb, −auraAbsorbMod) after the rounding (l.2466–2467): int32 + int32(int32 × float / 100.0f).
    if (ignore) current += Math.trunc(Math.fround(Math.fround(current * Math.fround(-ignore)) / 100));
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
  return splits ? splitDamage(world, attacker, victim, left, absorbed, school, source, kind, at) : { damage: left, absorbed };
}

/**
 * CalcAbsorbResist's SPLIT_DAMAGE_PCT part (U l.2620–2690), after the absorbs, while damage is left, for each effect in the holder's order:
 * - an application gone meanwhile, another school, or a caster who is the victim, not in the world or dead: skipped (l.2624–2637);
 * - CalculatePct(the damage, its amount) (l.2639), the scripts' OnEffectSplit (l.2642), kept within 0 and the damage (l.2645);
 * - the victim's damage less it, counted as absorbed (DamageInfo::AbsorbDamage, l.2649); Roar of Sacrifice 53480's exception (l.2648–2651)
 *   is not reached: an error;
 * - the caster's part: an immune caster (IsImmunedToDamageOrSchool, l.2659–2663: Divine Sacrifice under Divine Shield, 19 Dec 2026) absorbs it
 *   whole; else its partial resist and its own absorbs, not split again (CalcAbsorbResist(…, true), l.2666): the resist of a player attacker
 *   or a creature's (rolls.ts rollSpellResist, at a player attacker's stream, else the holder's; a module's spell too since 24 Dec 2026);
 * - ProcSkillsAndReactives on the caster (l.2679) updates skills and reactive states only: no aura procs;
 * - the attacker's log of the split spell at the caster (l.2683), AtTargetAttacked for a hostile attacker (l.2690–2691: the module's
 *   attack hook), DealDamage (l.2693): a damage event of the split spell from the attacker.
 * A split without an attacker is not built.
 */
function splitDamage(world: World, attacker: Unit | null, victim: Unit, damage: number, absorbed: number, school: number, source: SpellInfo | null, kind: DamageKind, at: number): { damage: number; absorbed: number } {
  let left = damage;
  const entries: { held: Aura; i: number; misc: number }[] = [];
  if ((victim.sheet?.auraEffects ?? []).some((e) => e.aura === SPLIT_PCT)) throw new Error(`${victim.name}: a passive SPLIT_DAMAGE_PCT (U l.2620) is not built`);
  for (const a of victim.auras) for (const e of recordOf(a.spell)?.effects ?? []) if (AURA_EFFECTS.has(e.effect) && e.aura === SPLIT_PCT) entries.push({ held: a, i: e.i, misc: e.misc });
  for (const { held, i, misc } of entries) {
    if (left <= 0) break;
    if (!victim.auras.includes(held) || !(misc & school)) continue;
    const caster = world.units[held.source];
    if (!caster || caster === victim || !caster.alive) continue;
    if (held.spell === 53480) throw new Error(`aura 53480: Roar of Sacrifice's split (U l.2648–2651) is not built`);
    if (!attacker) throw new Error(`aura ${held.spell} on ${victim.name}: a split without an attacker is not built`);
    const e = recordOf(held.spell)!.effects.find((x) => x.i === i)!;
    let split = pctOf(left, heldAmount(held, e));
    for (const name of scriptNamesOf(held.spell)) {
      const hook = auraScripts[name]?.split?.[i];
      if (hook) split = inScript(name, () => hook({ world, holder: victim, held, spell: held.spell, i, damage: left, school, source, kind, attacker, at, caster }, split));
    }
    split = Math.min(Math.max(Math.trunc(split), 0), left);
    left -= split;
    absorbed += split;
    const immune = isImmuneToSchoolMask(world, caster, school);
    const resisted = !immune && !(school & 1) ? rollSpellResist(unitRng(world, attacker.kind === "player" ? attacker : caster), split, attacker, caster, school, source ?? undefined, world.profile) : 0;
    const part = immune ? { damage: 0, absorbed: split } : absorbDamage(world, attacker, caster, split - resisted, school, source, kind, at, true);
    if (split && isValidAttackTarget(world, attacker, caster)) attacked(world, attacker, caster, !source || (!hasAttr(source, ATTR.NO_THREAT) && !hasAttr(source, ATTR.SUPPRESS_TARGET_PROCS)));
    applyDamage(world, attacker, caster, held.spell, part.damage, { ...(part.absorbed ? { absorbed: part.absorbed } : {}), ...(resisted ? { resisted } : {}) });
  }
  return { damage: left, absorbed };
}

/**
 * !attacker->IsFriendlyTo(caster) (U l.2690): not an assist target of the attacker (friendly.ts). HasInitialAggro (SI l.1333–1336): neither
 * SPELL_ATTR1_NO_THREAT nor SPELL_ATTR3_SUPPRESS_TARGET_PROCS; a white swing (no spell) has it.
 */
const isValidAttackTarget = (world: World, attacker: Unit, caster: Unit): boolean => !isValidAssistTarget(world, attacker, caster);
