// Auras the spell runner puts on units (stage S1b): Spell::DoSpellHitOnUnit's aura part (S l.3191–3332) with
// Aura::TryRefreshStackOrCreate (SA l.270–293) and Unit::_TryStackingOrRefreshingExistingAura (U l.4418–4472);
// an aura's charges (Aura::CalcMaxCharges SA l.1014–1024, ModCharges l.1026–1046); a cast's applied mods taken
// at its end (Player::RemoveSpellMods P l.10226–10262). Removal is combat.ts removeAuraEntry.

import type { Aura, Periodic, Unit, World } from "../types.ts";
import { emit } from "../world.ts";
import type { Rng } from "../rng.ts";
import { removeAuraEntry } from "../combat.ts";
import { ATTR, AURA_EFFECTS, EFFECT, hasAttr, procOf, recordOf, scriptNamesOf, type EffectData, type SpellInfo } from "./data.ts";
import { applyModF, auraEffectsOf, auraKey, AURA, isAffected, OP, type AuraEffectView, type CastContext } from "./mods.ts";
import { critDoneChance } from "./rolls.ts";
import { castSpeedOf, damageDone, effectValue } from "./damage.ts";
import { auraHooks, auraScripts, inScript, type RemoveMode } from "./hooks.ts";
import { casterState } from "./state.ts";
import { convertRunesByAura } from "./runes.ts";

const f = Math.fround;

/** AuraType SPELL_AURA_PERIODIC_HASTE (SpellAuraDefines.h l.379). */
export const PERIODIC_HASTE = 316;
/** AttributesEx1 SPELL_ATTR1_AURA_UNIQUE, AttributesEx5 SPELL_ATTR5_EXTRA_INITIAL_PERIOD (SharedDefines.h l.418, l.564). */
const AURA_UNIQUE = { ex: 1, bit: 0x00000800 }, EXTRA_INITIAL_PERIOD = { ex: 5, bit: 0x00000200 };
/** AuraType PERIODIC_HEAL, PERIODIC_LEECH, PERIODIC_TRIGGER_SPELL_FROM_CLIENT (SpellAuraDefines.h). */
const PERIODIC_HEAL = 8, PERIODIC_LEECH = 53, PERIODIC_TRIGGER_SPELL_FROM_CLIENT = 227;

export interface ApplyOptions {
  /** The cast that applies it (its spell modifiers register there). */
  ctx?: CastContext;
  /** The cast's own amounts by effect index (CastCustomSpell's SPELLVALUE_BASE_POINT0…). */
  amounts?: Record<number, number>;
}

/**
 * SpellInfo::GetMaxTicks (SI l.2794–2820): the duration (at most 30 s; 0 is one tick) over the amplitude of the
 * first periodic damage, heal, leech or trigger-from-client effect with one; 6 when there is none. An infinite
 * duration (-1) gives 0, as the int32 division does.
 */
/**
 * Aura::RefreshDuration(false) (SA l.931–960; the header's default, SpellAuras.h l.137): nothing without its caster (l.935–936); the
 * duration back to its maximum (l.951); each effect's ResetTicks (l.956–959: the tick count 0; the periodic timer runs on). No mana
 * per second here. No event: our stream logs no refresh (applyAura's refresh emits none either).
 */
export function refreshDuration(world: World, holder: Unit, held: Aura, at: number): void {
  if (!world.units[held.source]) return;
  if (held.max === undefined) throw new Error(`aura ${held.spell} on ${holder.name}: not a runner aura (no maximum duration)`);
  held.until = at + held.max;
  for (const p of held.periodic ? [held.periodic, ...(held.periodicAlso ?? [])] : held.periodicAlso ?? []) p.tick = 0;
}

export function maxTicks(spell: SpellInfo): number {
  const duration = Math.min(spell.cast.duration, 30_000);
  if (duration === 0) return 1;
  for (const e of spell.effects) {
    if (e.effect !== EFFECT.APPLY_AURA || e.amplitude === 0) continue;
    if (e.aura === AURA.PERIODIC_DAMAGE || e.aura === PERIODIC_HEAL || e.aura === PERIODIC_LEECH || e.aura === PERIODIC_TRIGGER_SPELL_FROM_CLIENT)
      return Math.max(0, Math.trunc(duration / e.amplitude));
  }
  return 6;
}

/**
 * Aura::CalcMaxCharges (SA l.1014–1024): the proc entry's charges (SpellMgr::GetSpellProcEntry, defaults and generated
 * entries included), else the DBC's, with the caster's CHARGES spell mod (ApplySpellMod with the cast as the spell mod
 * taking spell, P l.10098–10100), truncated to the uint32.
 */
function maxCharges(caster: Unit, spell: SpellInfo, ctx?: CastContext): number {
  const charges = procOf(spell.id)?.charges ?? spell.procCharges;
  return Math.trunc(applyModF(caster, spell, OP.CHARGES, charges, ctx));
}

/**
 * The spell's aura on the target (DoSpellHitOnUnit S l.3191–3332, Aura::TryRefreshStackOrCreate SA l.270–293,
 * Unit::_TryStackingOrRefreshingExistingAura U l.4418–4472); returns the aura held:
 * - its duration: CalcMaxDuration with the DURATION spell mod (int32);
 * - a new aura's `since` is `at`, its identity with holder, spell and source (mods.ts auraKey); a refresh keeps the
 *   entry and its `since`, as AzerothCore refreshes the same Aura object (Aura::ModStackAmount SA l.1083–1113);
 * - the cast's amounts become the base points (U l.4447–4454), and the charges are set (reset on a refresh, SA
 *   l.1104–1105);
 * - a periodic-damage effect: the amplitude (≤ 0 is 1000) with the ACTIVATION_TIME spell mod (SAE l.599–650),
 *   the amount after damage done as DOT (CalculateAmount SAE l.452–582), the crit chance (done only, with an
 *   ABILITY_PERIODIC_CRIT aura for the spell, SAE l.584–596 and l.1060–1075); the first tick one amplitude on;
 *   the ticks done, the total (AuraEffect::GetTotalTicks SAE l.7094–7108: max duration / amplitude) and the value
 *   before the done bonuses (SetOldAmount SAE l.553).
 * - A reapply of an aura that does not stack (StackAmount < 2) passes periodicReset (S l.3251): the
 *   amount is computed again (Aura::SetStackAmount SA l.1048–1078), the duration starts again and so does
 *   the tick timer (RefreshTimers SA l.962–982 → CalculatePeriodic with create = true, SAE l.659–664).
 * - Stacks (Aura::ModStackAmount SA l.1083–1113): a reapply of an aura with StackAmount 2 or more adds one, up to
 *   StackAmount; at the top too the timers and charges refresh (l.1101–1110), and the amounts are the base times
 *   the stacks (CalculateAmount SAE l.580; mods.ts auraEffectsOf). Each change of the stacks sends the aura event.
 * - The periodic kinds the runner ticks (cast.ts tick): PERIODIC_DAMAGE, OBS_MOD_HEALTH, OBS_MOD_POWER and
 *   PERIODIC_TRIGGER_SPELL. The first is `periodic`, any further one `periodicAlso`, each on its own timer
 *   (AuraEffect::Update SAE l.926–954). Only PERIODIC_DAMAGE takes the done bonuses (SAE l.556–575); the others'
 *   amount is the effect's value times the stacks (SAE l.580). A reapply resets the timer of every kind but
 *   PERIODIC_DAMAGE (CalculatePeriodic SAE l.656–664); with periodicReset, for an aura that does not stack, that one too.
 * - The Glyph of Fireball (Aura::HandleAuraSpecificMods SA l.1446–1451): Fireball's aura on a target of a
 *   caster with aura 56368 gets duration 0 (SetDuration; its max duration stays), so it goes at once and never ticks.
 * - SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC (Evocation): the max duration (S l.3307–3309, after CalcMaxDuration's
 *   DURATION mod; GetTotalTicks reads the hasted one, SAE l.7094–7108) and each amplitude (SAE l.645–653, after the
 *   ACTIVATION_TIME mod) times the aura caster's UNIT_MOD_CAST_SPEED, each as int32 of the float product.
 * Not built (an error): AURA_UNIQUE, EXTRA_INITIAL_PERIOD, the PERIODIC_HASTE aura, an endless aura with the haste
 * attribute (int32(-1 × speed) is 0 there), two
 * periodic-damage effects in one spell, a stacking periodic-damage aura (a reapply keeps its tick timer, SAE
 * l.656–664). Left out: diminishing returns and the target's duration mods (Unit::ModSpellDuration), which a boss
 * does not have against these spells.
 * `ctx` is the cast whose hit applies it (the spell mod taking spell through handle_delayed, S l.4320–4367).
 */
/**
 * What applyAura does not build for the spell alone: AURA_UNIQUE, EXTRA_INITIAL_PERIOD, an endless aura with the haste
 * attribute, two periodic-damage effects, a stacking periodic-damage aura. The caster's PERIODIC_HASTE aura is checked
 * at the apply. runner.ts enableCaster runs this before a fight (cast.ts checkCastable).
 */
export function checkAuraBuilt(spell: SpellInfo): void {
  if (hasAttr(spell, AURA_UNIQUE) || hasAttr(spell, EXTRA_INITIAL_PERIOD)) throw new Error(`spell ${spell.id}: AURA_UNIQUE and EXTRA_INITIAL_PERIOD are not built in the runner`);
  if (hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC) && spell.cast.duration === -1) throw new Error(`spell ${spell.id}: an endless aura with SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC is not built in the runner`);
  const dots = spell.effects.filter((e) => e.effect === EFFECT.APPLY_AURA && e.aura === AURA.PERIODIC_DAMAGE).length;
  if (dots > 1) throw new Error(`spell ${spell.id}: two periodic-damage effects are not built in the runner`);
  if (dots && spell.cast.stackAmount >= 2) throw new Error(`spell ${spell.id}: a stacking periodic-damage aura (its tick timer kept on a reapply, SAE l.656–664) is not built in the runner`);
}

/**
 * An aura's maximum duration and its duration at the apply: CalcMaxDuration with the DURATION spell mod (int32), Infinity
 * for an endless one; with SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC times UNIT_MOD_CAST_SPEED (S l.3307–3309); 0 for
 * Fireball's DoT with the Glyph of Fireball's aura 56368 on the caster (applyAura's head). view.ts reads it for a debuff
 * on its way.
 */
export function auraDurations(caster: Unit, spell: SpellInfo, ctx?: CastContext, casterAuras: readonly AuraEffectView[] = auraEffectsOf(caster)): { max: number; duration: number } {
  const speed = hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC) ? castSpeedOf(caster) : undefined;
  let max = spell.cast.duration === -1 ? Infinity : Math.trunc(applyModF(caster, spell, OP.DURATION, spell.cast.duration, ctx));
  if (speed !== undefined) max = Math.trunc(f(max * speed));
  const glyph = spell.family === 3 && (spell.familyFlags[0] & 0x00000001) !== 0 && (spell.familyFlags[2] & 0x00000008) !== 0 && casterAuras.some((x) => x.spell === 56368);
  return { max, duration: glyph ? 0 : max };
}

export function applyAura(world: World, caster: Unit, target: Unit, spell: SpellInfo, at: number, rng: Rng, opts: ApplyOptions = {}): Aura {
  const { ctx, amounts } = opts;
  const casterAuras = auraEffectsOf(caster);
  const stackMax = spell.cast.stackAmount;
  checkAuraBuilt(spell);
  if (casterAuras.some((x) => x.aura === PERIODIC_HASTE && isAffected(spell, x.family, x.classMask)))
    throw new Error(`spell ${spell.id}: the PERIODIC_HASTE aura (S l.3308, SAE l.650) is not built in the runner`);
  // SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC: the duration (S l.3307–3309) and each amplitude (SAE l.645–653) times
  // UNIT_MOD_CAST_SPEED, as int32.
  const speed = hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC) ? castSpeedOf(caster) : undefined;
  const periodic = spell.effects.filter((e) => e.effect === EFFECT.APPLY_AURA && PERIODIC_KINDS.has(e.aura));

  const { max: maxDuration, duration } = auraDurations(caster, spell, ctx, casterAuras);

  let index = target.auras.findIndex((a) => a.spell === spell.id && a.source === caster.id);
  if (index >= 0 && target.auras[index]!.until <= at) {
    // Ran out at or before this ms: gone in AzerothCore (runner.ts removes it at its exact ms; this covers a reapply in the same ms).
    removeAuraEntry(world, target, target.auras[index]!, "expire", at);
    index = -1;
  }
  const held: Aura = index >= 0 ? target.auras[index]! : { spell: spell.id, until: at + duration, source: caster.id, since: at };
  held.until = at + duration;
  held.max = maxDuration;
  // The cast's amounts become the aura's base points, on a refresh too (U l.4447–4454: a refresh without them takes the DBC's).
  if (amounts) held.base = { ...amounts }; else delete held.base;
  // Charges, reset on a refresh (SA l.1104–1105); an aura without them does not use them (Aura::SetCharges SA l.1004–1011).
  const charges = maxCharges(caster, spell, ctx);
  if (charges > 0) held.charges = charges; else delete held.charges;
  const stacksBefore = held.stacks;
  if (stackMax >= 2) held.stacks = Math.min(stackMax, index >= 0 ? (held.stacks ?? 1) + 1 : 1);
  const stacks = held.stacks ?? 1;
  // AuraEffect::CalculateAmount for each aura effect, in effect order, at create and at every reapply (ModStackAmount
  // → SetStackAmount SA l.1070–1072): CalcValue (SI l.409–522: per level, the roll, the caster's ALL_EFFECTS and
  // EFFECTn spell mods, ApplyEffectModifiers U l.11396–11415; the cast as the spell mod taking spell), times the stacks
  // (SAE l.580).
  const values: Record<number, number> = {};
  for (const e of spell.effects) if (AURA_EFFECTS.has(e.effect) && e.aura) values[e.i] = effectValue(caster, spell, e, rng, ctx, amounts?.[e.i]);
  // DoEffectCalcAmount (SAE l.578) of each script the aura loaded, after the default amount (a DoT's done bonus is applied in
  // periodicOf, so a hook on a periodic effect is not built), before the stacks (l.580).
  for (const name of scriptNamesOf(spell.id)) {
    const calc = auraScripts[name]?.calcAmount;
    if (!calc) continue;
    for (const [k, hook] of Object.entries(calc)) {
      const i = Number(k);
      if (values[i] === undefined) throw new Error(`${name}: a DoEffectCalcAmount hook on effect ${i}, which spell ${spell.id} has no aura on`);
      if (periodic.some((e) => e.i === i)) throw new Error(`${name}: DoEffectCalcAmount on a periodic effect is not built`);
      values[i] = inScript(name, () => hook({ world, caster, holder: target, spell: spell.id, i, amount: values[i]! }));
    }
  }
  const amountsBefore = held.amounts;
  held.amounts = Object.fromEntries(Object.entries(values).map(([i, v]) => [i, v * stacks]));
  const timers = periodic.map((e) => periodicOf(caster, target, spell, e, at, maxDuration, stacks, values[e.i]!, casterAuras, speed, ctx));
  if (timers[0]) held.periodic = timers[0]; else delete held.periodic;
  if (timers.length > 1) held.periodicAlso = timers.slice(1); else delete held.periodicAlso;
  if (index < 0) {
    target.auras.push(held);
    emit(world, { e: "aura", unit: target.id, spell: spell.id, on: true, source: caster.id, ...(stackMax >= 2 ? { stacks } : {}) });
    // The unit's numbers its effects change at the apply (the haste's swing timer, hooks.ts auraHooks). A refresh changes no
    // haste amount (58578 does not stack).
    auraHooks.changed(world, target, held, true, at);
    // AfterEffectApply (AURA_EFFECT_HANDLE_REAL) of a new aura, effect by effect (AuraEffect::HandleEffect SAE l.799–801,
    // Aura::CallScriptAfterEffectApplyHandlers SA l.2580–2592); a refresh runs none.
    // Effect by effect (AuraEffect::HandleEffect SAE l.786–801): the handler, then the AfterEffectApply hooks.
    for (const e of spell.effects) {
      if (AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_INCREASE_HEALTH) applyIncreaseHealth(target, held.amounts![e.i]!);
      // HandleAuraConvertRune's apply (SAE l.5798–5827): a player Death Knight's runes; another holder nothing (l.5805–5811).
      if (AURA_EFFECTS.has(e.effect) && e.aura === AURA.CONVERT_RUNE) {
        const runes = casterState(target)?.runes;
        if (target.kind === "player" && target.cls === "deathknight" && runes) convertRunesByAura(world, target, runes, auraKey(target.id, held), false, e, held.amounts![e.i]!, at);
      }
      for (const name of scriptNamesOf(spell.id)) {
        const hook = auraScripts[name]?.afterApply?.[e.i];
        if (hook) inScript(name, () => hook(world, target, held, at));
      }
    }
  } else if (spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_INCREASE_HEALTH)) {
    // A reapply changes the amount through AURA_EFFECT_HANDLE_CHANGE_AMOUNT (the handler unapplies the old amount and applies the
    // new one, SAE l.4484–4509 with SetAmount → ChangeAmount): not built.
    throw new Error(`spell ${spell.id}: the refresh of a held MOD_INCREASE_HEALTH aura (AURA_EFFECT_HANDLE_CHANGE_AMOUNT) is not built`);
  } else if (stackMax >= 2 && held.stacks !== stacksBefore) {
    emit(world, { e: "aura", unit: target.id, spell: spell.id, on: true, source: caster.id, stacks });
    // Aura::SetStackAmount (SA l.1048–1076) → AuraEffect::ChangeAmount (SAE l.713–745): each effect's handler unapplied with the
    // old amount, then applied with the new one (the stamina's maximum health, stamina.ts).
    auraHooks.restacked(world, target, held, amountsBefore ?? {}, at);
  }
  return held;
}

/**
 * HandleAuraModIncreaseHealth's apply (SAE l.4484–4497): the maximum health + the amount (HandleStatFlatModifier of UNIT_MOD_HEALTH
 * TOTAL_VALUE; a holder with MOD_INCREASE_HEALTH_PERCENT would scale it by TOTAL_PCT: not built), and the health + the amount when
 * alive.
 */
function applyIncreaseHealth(target: Unit, amount: number): void {
  if (auraEffectsOf(target).some((x) => x.aura === AURA.MOD_INCREASE_HEALTH_PERCENT)) throw new Error(`${target.name}: MOD_INCREASE_HEALTH with MOD_INCREASE_HEALTH_PERCENT (UNIT_MOD_HEALTH TOTAL_PCT) is not built`);
  target.maxHp += amount;
  if (target.alive) target.hp += amount;
}

/** The aura types whose periodic effects the runner ticks (cast.ts tick). */
const PERIODIC_KINDS: ReadonlySet<number> = new Set([AURA.PERIODIC_DAMAGE, AURA.OBS_MOD_HEALTH, AURA.OBS_MOD_POWER, AURA.PERIODIC_TRIGGER_SPELL]);

/**
 * One periodic effect at apply (AuraEffect::CalculatePeriodic SAE l.598–664, CalculateAmount l.452–582), from the
 * effect's value (CalcValue, computed once in applyAura): the amplitude (0 or less is 1000, l.605–609 and l.633–635) with the ACTIVATION_TIME spell mod,
 * then times `speed` for the haste attribute (l.645–653); a DoT's amount after
 * damage done (l.556–575) and its crit chance; any other kind's amount is the effect's value times the stacks
 * (l.580). The first tick one amplitude on.
 */
function periodicOf(caster: Unit, target: Unit, spell: SpellInfo, e: EffectData, at: number, maxDuration: number, stacks: number, value: number,
  casterAuras: readonly AuraEffectView[], speed: number | undefined, ctx?: CastContext): Periodic {
  let every = Math.trunc(applyModF(caster, spell, OP.ACTIVATION_TIME, e.amplitude > 0 ? e.amplitude : 1000, ctx));
  if (speed !== undefined) every = Math.trunc(f(every * speed));
  if (!(every > 0)) throw new Error(`spell ${spell.id}: its periodic interval after spell mods is ${every} ms; the runner needs one above 0`);
  // GetTotalTicks: GetMaxDuration() / m_amplitude in int32; an infinite aura's -1 gives 0.
  const total = maxDuration === Infinity ? 0 : Math.trunc(maxDuration / every);
  if (e.aura !== AURA.PERIODIC_DAMAGE) return { amount: value * stacks, every, next: at + every, effect: e.i, crit: 0, tick: 0, total, old: value * stacks, kind: e.aura };
  const amount = damageDone(caster, target, spell, e.i, value, "dot", 1, ctx);
  const crit = casterAuras.some((x) => x.aura === AURA.ABILITY_PERIODIC_CRIT && isAffected(spell, x.family, x.classMask)) ? critDoneChance(caster, spell, ctx) : 0;
  return { amount, every, next: at + every, effect: e.i, crit, tick: 0, total, old: value };
}

/** Aura::DropCharge → ModCharges(-1, mode) (SA l.1026–1046): its last charge takes it away. */
export function dropCharge(world: World, holder: Unit, aura: Aura, mode: RemoveMode, at: number): void {
  if (aura.charges === undefined) return;
  aura.charges = Math.max(0, aura.charges - 1);
  if (aura.charges === 0) removeAuraEntry(world, holder, aura, mode, at);
}

/**
 * Player::RemoveSpellMods (P l.10226–10262): each charged spell-mod aura the cast took loses a charge
 * (DropCharge(AURA_REMOVE_BY_EXPIRE)), unless its spell has a proc entry. Those are the proc system's (l.10240–10245):
 * Hot Streak's and Clearcasting's charges go at the cast's CAST phase (procs.ts). The cast forgets them.
 */
export function removeSpellMods(world: World, caster: Unit, ctx: CastContext, at: number): void {
  for (const key of [...ctx.applied]) {
    const aura = caster.auras.find((a) => auraKey(caster.id, a) === key);
    const record = aura && recordOf(aura.spell);
    if (!aura || !record || aura.charges === undefined || procOf(aura.spell)) continue;
    if (!record.effects.some((x) => x.aura === AURA.ADD_FLAT_MODIFIER || x.aura === AURA.ADD_PCT_MODIFIER)) continue;
    ctx.applied.splice(ctx.applied.indexOf(key), 1);
    dropCharge(world, caster, aura, "expire", at);
  }
}
