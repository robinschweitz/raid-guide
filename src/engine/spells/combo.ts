/**
 * Combo points (the rogues, 11 Dec 2026). AzerothCore keeps them on the attacker: m_comboTarget and m_comboPoints (Unit.h), set by
 * Unit::AddComboPoints (U l.12913–12937: a new target starts over at the gain, the same target adds up to at most 5) and dropped by
 * Unit::ClearComboPoints (U l.12939–12952). A spell gains them at its hit (Spell::EffectAddComboPoints SE l.4280–4293 →
 * Spell::AddComboPointGain Spell.h l.545–556) and takes them in its finish phase (Spell::_handle_finish_phase S l.4415–4438): a
 * finishing move (SpellInfo::NeedsComboPoints SI l.1311–1314) clears them, unless its explicit target dodged or the attack missed
 * (S l.2761–2764) or the cast is triggered or from an item (TRIGGERED_IGNORE_COMBO_POINTS, S l.3651–3653), then the gain is added.
 * S = Spells/Spell.cpp, SE = Spells/SpellEffects.cpp, SI = Spells/SpellInfo.cpp, U = Entities/Unit/Unit.cpp under .pb-build/src/server/game/.
 *
 * A warrior's dodged melee-based hit adds one on the target for REACTIVE_OVERPOWER's 5 s (U l.12506–12517; procs.ts attackerReactives,
 * runner.ts's clear at its end), for Overpower (the Arms Warrior, 17 Dec 2026).
 * SPELL_AURA_RETAIN_COMBO_POINTS 148 (Premeditation 14183; the Subtlety Rogue, 17 Dec 2026): ClearComboPoints removes the held ones (U
 * l.12945), the finish phase's gain removes them unless the spell has one (S l.4430–4434), and an expiry by time takes its amount back
 * (HandleAuraRetainComboPoints SAE l.5171–5185: retainRemoved, an effect handler on hooks.ts auraHooks).
 * Not built: the combo points of a hunter pet's Wolverine
 * Bite (U l.12519–12523), the clear at the combo target's death (Unit::setDeathState's
 * ClearComboPointHolders) and a missile finisher (Deadly Throw; launch throws).
 */
import type { Aura, Unit, World } from "../types.ts";
import { ATTR, hasAttr, recordOf, type SpellInfo } from "./data.ts";
import type { CastContext } from "./mods.ts";
import { casterState } from "./state.ts";
import { removeAuraEntry } from "../combat.ts";
import { auraHooks } from "./hooks.ts";

/** SPELL_AURA_RETAIN_COMBO_POINTS (SpellAuraDefines.h). */
export const RETAIN_COMBO_POINTS = 148;
/** The held RETAIN_COMBO_POINTS effect of an aura, or undefined. */
const retainEffect = (aura: Aura) => (aura.since === undefined ? undefined : recordOf(aura.spell)?.effects.find((e) => e.effect === 6 && e.aura === RETAIN_COMBO_POINTS));
/** Unit::RemoveAurasByType(SPELL_AURA_RETAIN_COMBO_POINTS) (AURA_REMOVE_BY_DEFAULT). */
function removeRetain(world: World, unit: Unit, at: number): void {
  for (const aura of unit.auras.filter((a) => retainEffect(a))) removeAuraEntry(world, unit, aura, "default", at);
}

/** SPELL_ATTR1_FINISHING_MOVE_DAMAGE 0x00100000 or SPELL_ATTR1_FINISHING_MOVE_DURATION 0x00400000 (SharedDefines.h l.427, l.429). */
export const needsComboPoints = (spell: SpellInfo): boolean => hasAttr(spell, ATTR.FINISHING_MOVE_DAMAGE) || hasAttr(spell, ATTR.FINISHING_MOVE_DURATION);

/** Unit::GetComboPoints: the points, on `target` only when one is named (GetComboPoints(Unit const*), Unit.h); 0 without any. */
export function comboPointsOf(unit: Unit, target?: Unit): number {
  const combo = casterState(unit)?.combo;
  if (!combo) return 0;
  return target === undefined || combo.target === target.id ? combo.points : 0;
}

/** Unit::AddComboPoints (U l.12913–12937). */
export function addComboPoints(unit: Unit, target: Unit, count: number): void {
  const state = casterState(unit);
  if (!state || !count) return;
  if (!state.combo || state.combo.target !== target.id) state.combo = { target: target.id, points: count };
  else state.combo.points = Math.max(Math.min(state.combo.points + count, 5), 0);
}

/** Unit::ClearComboPoints (U l.12939–12952): without a combo target nothing; else the RETAIN_COMBO_POINTS auras go first (l.12945). */
export function clearComboPoints(world: World, unit: Unit, at: number): void {
  const state = casterState(unit);
  if (!state?.combo) return;
  removeRetain(world, unit, at);
  delete state.combo;
}

/**
 * HandleAuraRetainComboPoints's removal (SAE l.5171–5185) for a player holder: an aura gone by time (GetDuration() == 0: its end at or before
 * `at`) takes its amount back, AddComboPoints(nullptr, −amount) (U l.12913–12937: the else branch, the points clamped to 0–5 on the target kept).
 */
export function retainRemoved(unit: Unit, aura: Aura, at: number): void {
  const e = retainEffect(aura);
  if (!e || unit.kind !== "player" || aura.until > at) return;
  const combo = casterState(unit)?.combo, amount = aura.amounts?.[e.i] ?? 0;
  if (combo && amount) combo.points = Math.max(Math.min(combo.points - amount, 5), 0);
}

// The effect's handler at the aura's removal (_UnapplyAura's effect handlers, combat.ts removeAuraEntry → auraHooks.changed).
auraHooks.on((_world, unit, aura, applied, at) => { if (!applied) retainRemoved(unit, aura, at); });

/** Spell::AddComboPointGain (Spell.h l.545–556): another target starts the gain over. */
export function addComboPointGain(ctx: CastContext, target: Unit, amount: number): void {
  if (!ctx.comboGain || ctx.comboGain.target !== target.id) ctx.comboGain = { target: target.id, gain: amount };
  else ctx.comboGain.gain += amount;
}

/**
 * The combo point part of Spell::_handle_finish_phase (S l.4421–4438), before its FINISH procs: a finishing move's clear unless its
 * explicit target was missed (S l.2761–2764: `explicitMissed`) or the cast is triggered (m_needComboPoints false, S l.3651–3653) or a held
 * ABILITY_IGNORE_AURASTATE lifted the need (`noComboPoints`, S l.5978–5990), then the gain.
 */
export function comboFinish(world: World, caster: Unit, spell: SpellInfo, ctx: CastContext, explicitMissed: boolean, at: number): void {
  if (needsComboPoints(spell) && !ctx.triggered && !ctx.noComboPoints && !explicitMissed) clearComboPoints(world, caster, at);
  const gain = ctx.comboGain;
  if (gain && gain.gain) {
    const unit = world.units.find((u) => u.id === gain.target);
    // The RETAIN_COMBO_POINTS auras go unless the spell has one (S l.4430–4434: Premeditation keeps its own).
    if (unit && !spell.effects.some((e) => e.aura === RETAIN_COMBO_POINTS)) removeRetain(world, caster, at);
    if (unit) addComboPoints(caster, unit, gain.gain);
  }
}
