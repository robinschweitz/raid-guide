// What a caster can cast at a moment (stage S1c): the checks of Spell::prepare and Spell::CheckCast that the runner builds,
// as one pure function, so that the runner (runner.ts startCast) and the rotation's decide() (through view.ts, the caster's
// view) ask the same question. A refused intent no longer costs the decider a step: decide() never picks one.
//
// The order is AzerothCore's: first Spell::prepare's cast in progress (IsNonMeleeSpellCast, SPELL_FAILED_SPELL_IN_PROGRESS,
// S l.3636–3642, before CheckCast); then Spell::CheckCast(true) (S l.5873–6262): the caster's death (S l.5876–5878), the
// spell's cooldown (S l.5901), the GCD (S l.5924), the explicit target (CheckExplicitTarget and CheckTarget, S
// l.6097–6113), the range (S l.6252), the power (CheckPower, S l.6258); then Spell::prepare's moving check, after the cast
// time (S l.3688–3698).
// Not built, as in the runner: line of sight, facing, minimum ranges.

import type { Unit, World } from "../types.ts";
import { isAttackable, unitDef } from "../units.ts";
import { hasAttr, spellInfo, type SpellInfo } from "./data.ts";
import type { CastContext } from "./mods.ts";
import { castTimeOf, powerCostOf } from "./damage.ts";
import { casterState } from "./state.ts";
import { checkChannelCastTime, checkEffects, inRange, isChanneled, isMoving, takesUnitTarget } from "./cast.ts";

/** What the caster wants to cast next. */
export interface Intent { spell: number; target: number }

/** Why a cast cannot begin now, in the order canCast asks. */
export type CastRefusal = "casting" | "dead" | "cooldown" | "gcd" | "target" | "range" | "power" | "moving";

/** A cast that may begin: its spell, its target (the caster for a self spell), its context, cost, cast time, and whether it channels. */
export interface CastPlan { spell: SpellInfo; target: Unit; ctx: CastContext; cost: number; time: number; channel: boolean }

/** SPELL_INTERRUPT_FLAG_MOVEMENT (SpellDefines.h l.34), SPELL_ATTR5_ALLOW_ACTION_DURING_CHANNEL (SD l.555). */
const INTERRUPT_MOVEMENT = 0x1, ALLOW_ACTION_DURING_CHANNEL = { ex: 5, bit: 0x00000001 };

/**
 * The cast as Spell::prepare would begin it at `at` (S l.3564–3826), or why it cannot. The context is the cast's own: the
 * range, the cost (S l.3650) and the cast time (S l.3684) take their spell modifiers in it, in that order, as the runner
 * did. Nothing in the world changes. A spell with an effect the runner does not build, a channel with a cast time and a
 * target without a unit definition are errors, never refusals.
 */
export function planCast(world: World, caster: Unit, intent: Intent, at: number): CastPlan | CastRefusal {
  const state = casterState(caster);
  if (!state) throw new Error(`${caster.name} asks to cast spell ${intent.spell} but is not a caster (enableCaster)`);
  const spell = spellInfo(intent.spell);
  checkEffects(spell);
  // InitExplicitTargets (S l.773–783): a spell without a unit in its explicit target mask (a self channel) drops the
  // unit target; its effects take the caster, and the target checks below do not run.
  const unitTarget = takesUnitTarget(spell);
  const target = unitTarget ? world.units[intent.target] : caster;
  // Without a unit definition isAttackable cannot answer, and the caster would retry for ever.
  if (unitTarget && target?.alive && !unitDef(world, target)) throw new Error(`${caster.name} casts ${spell.id} at ${target.name} (kind "${target.kind}"), which has no unit definition: the world has no boss module (world.boss ${world.boss ?? "unset"}) or the target is a player`);
  if (state.casting) return "casting";
  if (!caster.alive) return "dead";
  if ((state.cooldowns[spell.id] ?? 0) > at) return "cooldown";
  if ((state.gcd[spell.cast.gcdCategory] ?? 0) > at) return "gcd";
  if (!target?.alive || (unitTarget && !isAttackable(world, target))) return "target";
  const ctx: CastContext = { spell: spell.id, applied: [] };
  if (unitTarget && !inRange(caster, target, spell, true, ctx)) return "range";
  const cost = powerCostOf(caster, spell, ctx);
  if ((caster.power ?? 0) < cost) return "power";
  const time = castTimeOf(caster, spell, ctx);
  ctx.castTime = time;
  const channel = isChanneled(spell);
  checkChannelCastTime(spell, time);
  // A channel or a cast with a cast time does not begin while the player moves when the spell has
  // SPELL_INTERRUPT_FLAG_MOVEMENT (S l.3690; the runner casts no triggered spell here); a channel without a cast time
  // still may when it allows actions during the channel (S l.3692–3693, IsActionAllowedChannel).
  if ((channel || time > 0) && isMoving(caster) && spell.cast.interruptFlags & INTERRUPT_MOVEMENT && (time > 0 || !hasAttr(spell, ALLOW_ACTION_DURING_CHANNEL))) return "moving";
  return { spell, target, ctx, cost, time, channel };
}

/** Whether the caster may begin the intent at `at`: null, or the first reason it may not (planCast). */
export function canCast(world: World, caster: Unit, intent: Intent, at: number): CastRefusal | null {
  const plan = planCast(world, caster, intent, at);
  return typeof plan === "string" ? plan : null;
}
