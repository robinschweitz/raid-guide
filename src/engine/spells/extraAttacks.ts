// Extra attacks (17 Dec 2026: Hack and Slash 66923, the Combat Rogue's sword and axe talent 13964 since her premade wears two axes, Gear.ts):
// SPELL_EFFECT_ADD_EXTRA_ATTACKS 19 (Spell::EffectAddExtraAttacks SE l.4900–4915) at HIT_TARGET on a living unit: Unit::AddExtraAttacks
// (U l.2974–2988) owes `count` swings at the unit it last damaged in this update (_lastDamagedTargetGuid: a white swing, U l.2858, or a
// spell's hit with damage, S l.2883), else at its selection (GetTarget), else none. Spell::_handle_finish_phase (S l.4440–4443) records the
// spell as the last extra attack spell. The next Unit::Update (U l.568–587) runs them: per victim, when the last spell is Sword Specialization
// 16459 or Hack and Slash 66923, or the victim is within melee range, HandleProcExtraAttackFor (U l.2965–2972): `count` ×
// AttackerStateUpdate(victim, BASE_ATTACK, extra true) (swing.ts extraAttackerStateUpdate); then the last spell is forgotten. A swing that is
// not extra forgets it too (U l.2806–2809). While it is held, a PROC_TRIGGER_SPELL of an extra attack spell does not proc when the last
// spell is its trigger or either of the two (AuraEffect::CheckEffectProc SAE l.1278–1299; procs.ts).
// [I] The next Unit::Update: one world step on (as the pet's next AI update, swing.ts runPetSwing).

import type { Unit, World } from "../types.ts";
import { casterState, type ExtraAttacks } from "./state.ts";
import { withinMeleeRange } from "./melee.ts";
import { EFFECT } from "./data.ts";

/** SPELL_SWORD_SPECIALIZATION 16459, SPELL_HACK_AND_SLASH 66923 (Unit.h l.305–306). */
const SWORD_SPECIALIZATION = 16459, HACK_AND_SLASH = 66923;

function extraOf(unit: Unit): ExtraAttacks | null {
  const state = casterState(unit);
  if (!state) return null;
  return (state.extra ??= { last: 0, damaged: null, targets: [], at: null });
}

/** _lastDamagedTargetGuid = victim (U l.2858, S l.2883), for a runner. */
export function noteDamaged(unit: Unit, victim: Unit, at: number): void {
  const e = casterState(unit) ? extraOf(unit) : null;
  if (e) e.damaged = { unit: victim.id, at };
}

/** Unit::AddExtraAttacks (U l.2974–2988) of a runner; any other unit's is not built. */
export function addExtraAttacks(world: World, unit: Unit, count: number, at: number): void {
  const e = extraOf(unit);
  if (!e) throw new Error(`${unit.name}: extra attacks of a unit off the runner are not built`);
  const target = e.damaged && e.damaged.at === at ? e.damaged.unit : unit.target ?? null;
  if (target === null || target === undefined) return;
  const owed = e.targets.find((t) => t.unit === target);
  if (owed) owed.count += count; else e.targets.push({ unit: target, count });
  e.at ??= at + world.step;
}

/** Spell::_handle_finish_phase's SetLastExtraAttackSpell (S l.4440–4443): a spell with SPELL_EFFECT_ADD_EXTRA_ATTACKS. */
export function noteExtraAttackSpell(unit: Unit, spell: { id: number; effects: readonly { effect: number }[] }): void {
  if (!spell.effects.some((x) => x.effect === EFFECT.ADD_EXTRA_ATTACKS)) return;
  const e = extraOf(unit);
  if (e) e.last = spell.id;
}

/** AttackerStateUpdate's reset for a swing that is not extra (U l.2806–2809). */
export function forgetExtraAttackSpell(unit: Unit): void {
  const e = casterState(unit)?.extra;
  if (e) e.last = 0;
}

/** AuraEffect::CheckEffectProc's guard (SAE l.1278–1299) for a PROC_TRIGGER_SPELL whose trigger adds extra attacks: true refuses the proc. */
export function extraAttackProcRefused(actor: Unit, trigger: number): boolean {
  const last = casterState(actor)?.extra?.last ?? 0;
  return last === trigger || last === SWORD_SPECIALIZATION || last === HACK_AND_SLASH;
}

/** The update that runs the owed extra attacks, or null. */
export function extraAttacksDue(unit: Unit): number | null {
  const e = casterState(unit)?.extra;
  return e && e.at !== null && unit.alive ? e.at : null;
}

/** Unit::Update's extra attacks (U l.568–587): `swing` is AttackerStateUpdate(victim, BASE_ATTACK, true). */
export function runExtraAttacks(world: World, unit: Unit, swing: (victim: Unit) => void): void {
  const e = casterState(unit)!.extra!;
  e.at = null;
  e.damaged = null;
  if (!e.last) { e.targets = []; return; }
  while (e.targets.length) {
    const { unit: id, count } = e.targets.shift()!;
    const victim = world.units[id];
    if (!victim) continue;
    if (e.last === SWORD_SPECIALIZATION || e.last === HACK_AND_SLASH || withinMeleeRange(unit, victim)) for (let n = count; n > 0; n--) swing(victim);
  }
  e.last = 0;
}
