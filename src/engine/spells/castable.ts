// What a caster can cast at a moment (stage S1c): the checks of Spell::prepare and Spell::CheckCast that the runner builds,
// as one pure function, so that the runner (runner.ts startCast) and the rotation's decide() (through view.ts, the caster's
// view) ask the same question. A refused intent no longer costs the decider a step: decide() never picks one.
//
// The order is AzerothCore's: first Spell::prepare's cast in progress (IsNonMeleeSpellCast, SPELL_FAILED_SPELL_IN_PROGRESS,
// S l.3636–3642, before CheckCast); then Spell::CheckCast(true) (S l.5873–6262): the caster's death (S l.5876–5878), the
// spell's cooldown (S l.5901), the GCD (S l.5924), the caster aura spell (S l.6003–6004), the explicit target (CheckExplicitTarget and CheckTarget, S
// l.6097–6113), the range (S l.6252), the power (CheckPower, S l.6258); then Spell::prepare's moving check, after the cast
// time (S l.3688–3698).
// Not built, as in the runner: line of sight, facing, minimum ranges.

import type { Unit, World } from "../types.ts";
import { isAttackable, unitDef } from "../units.ts";
import type { Point, Vec } from "../geometry.ts";
import { AURA_EFFECTS, hasAttr, POWER, recordOf, spellInfo, type SpellInfo } from "./data.ts";
import { applyModF, OP, type CastContext } from "./mods.ts";
import { castTimeOf, powerCostOf } from "./damage.ts";
import { casterState, type CasterState } from "./state.ts";
import { checkRuneCost } from "./runes.ts";
import { checkChannelCastTime, checkEffects, inRange, isChanneled, isMoving, takesUnitTarget } from "./cast.ts";
import { pointDistSq } from "./area.ts";
import { holds } from "./scripts/common.ts";
import { bossOf } from "../bosses/index.ts";

const f = Math.fround;

/**
 * What the caster wants to cast next. `dest`: a ground point in the plane for a spell cast at a destination (Targets
 * TARGET_FLAG_DEST_LOCATION 0x40: Death and Decay), whose height is the room's floor there (planCast); without it, the
 * target unit's position.
 */
export interface Intent { spell: number; target: number; dest?: Vec }

/**
 * Why a cast cannot begin now, in the order canCast asks. "runes", "runicPower" and "power" are one result on the server,
 * SPELL_FAILED_NO_POWER (CheckRuneCost S l.5658–5659, CheckPower S l.7486–7488); the client words it by the spell's power
 * type (ERR_OUT_OF_RUNES, ERR_OUT_OF_RUNIC_POWER, ERR_OUT_OF_MANA, GlobalStrings.lua), and our codes follow that split.
 */
export type CastRefusal = "casting" | "dead" | "cooldown" | "gcd" | "aura" | "target" | "range" | "runes" | "runicPower" | "power" | "health" | "moving";

/** The refusals that are SPELL_FAILED_NO_POWER on the server (AttackerStateUpdate swings white on it, U l.2828–2832). */
export const NO_POWER: ReadonlySet<CastRefusal> = new Set(["runes", "runicPower", "power"]);

/**
 * A cast that may begin: its spell, its target (the caster for a self spell), its context, cost, cast time, whether it
 * channels, and its destination with its height (a spell cast at a ground point).
 */
export interface CastPlan { spell: SpellInfo; target: Unit; ctx: CastContext; cost: number; time: number; channel: boolean; dest?: Point }

/** TARGET_FLAG_DEST_LOCATION (SpellInfo.h l.52). */
const DEST_LOCATION = 0x40;
/** LEEWAY_BONUS_RANGE (ObjectDefines.h l.51). */
const LEEWAY_BONUS_RANGE = f(2.66);
/** SpellRange.dbc 4 (Medium Range): 30 yd hostile and friendly, so GetSpellMaxRangeForTarget's choice does not matter. */
const DEST_RANGES_BUILT: ReadonlySet<number> = new Set([4]);

/**
 * WorldObject::GetLeewayBonusRadius (O l.1791–1812): for a player that jumps or falls, or whose speed (its jump's, else its
 * walk or run speed) is above LEEWAY_MIN_MOVE_SPEED 4.97, LEEWAY_BONUS_RANGE 2.66; else 0. AzerothCore asks no movement
 * flag: a running player standing still has it (run speed 7). A player slowed in the fight (a runner aura, or a boss
 * module's with `speed`) could fall below 4.97: not built (an error). A unit that is not a player has none.
 */
function leewayRadius(unit: Unit): number {
  if (unit.kind !== "player") return 0;
  if (unit.auras.some((a) => (a.speed ?? 0) < 0 || (a.since !== undefined && recordOf(a.spell)?.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === MOD_DECREASE_SPEED))))
    throw new Error(`${unit.name}: GetLeewayBonusRadius with a slowed run speed (O l.1801–1806) is not built`);
  return LEEWAY_BONUS_RANGE;
}
/** SPELL_AURA_MOD_DECREASE_SPEED (SAD). */
const MOD_DECREASE_SPEED = 33;

/**
 * CheckRange's destination part (S l.7433–7439): IsWithinDist3d(the point, the maximum range + GetLeewayBonusRadius), which
 * adds the caster's object size, its combat reach (O l.1359–1362, l.2904–2907): the exact distance² below that sum²,
 * strictly (Position::IsInDist). The maximum is GetSpellMaxRangeForTarget without a unit target (O l.3974–3986: the friendly
 * maximum when the two differ; the exported range is the hostile one, so a range index other than DEST_RANGES_BUILT's,
 * whose friendly maximum characters.json does not carry, is an error) with
 * SPELLMOD_RANGE; strict, as prepare's CheckCast is (no 10 % after a cast bar: a destination spell has no cast time here).
 * In 3D (IsInDist: GetExactDistSq) when the room has a floor (area.ts pointDistSq).
 */
function destInRange(caster: Unit, spell: SpellInfo, dest: Point, ctx: CastContext): boolean {
  if (!DEST_RANGES_BUILT.has(spell.cast.rangeIndex)) throw new Error(`spell ${spell.id}: the destination range of range index ${spell.cast.rangeIndex} (its friendly maximum, O l.3982–3983) is not built`);
  const max = applyModF(caster, spell, OP.RANGE, spell.cast.range, ctx);
  const reach = f(f(f(max) + leewayRadius(caster)) + f(caster.combatReach));
  return pointDistSq(dest, caster.pos, caster.z, `spell ${spell.id}'s destination and ${caster.name}`) < f(reach * reach);
}

/**
 * The destination's height, as a ground-targeted cast has it:
 * - at a unit (no point given): InitExplicitTargets' SetDst(*target) (S l.810–822), the unit's position with its height;
 * - at a point in the plane: the room's floor there (RoomDef.ground, searched down from its probe height, as
 *   scenario.ts places everyone: the client puts a ground target on the surface under the cursor); a flat room (no floor)
 *   gives none, as its units have none. A point off the room's floor has no surface here: an error.
 */
function destOf(world: World, spell: SpellInfo, point: Vec, unit: Unit | undefined): Point {
  if (unit) return { x: unit.pos.x, y: unit.pos.y, ...(unit.z !== undefined ? { z: unit.z } : {}) };
  const room = world.boss === undefined ? undefined : bossOf(world.boss).room;
  if (!room?.ground) return { x: point.x, y: point.y };
  const z = room.ground(point.x, point.y, room.probe);
  if (z === undefined) throw new Error(`spell ${spell.id}: the destination (${point.x}, ${point.y}) is off the room's floor; a ground point without a surface is not built`);
  return { x: point.x, y: point.y, z };
}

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
  // CheckCast's caster aura spell (S l.5992–6006, after the cooldown and GCD checks of l.5901 and l.5924); the runner's
  // casts here are not triggered (TRIGGERED_IGNORE_CASTER_AURASTATE, l.5993).
  if (spell.cast.casterAuraSpell && !holds(caster, spell.cast.casterAuraSpell)) return "aura";
  if (!target?.alive || (unitTarget && !isAttackable(world, target))) return "target";
  const ctx: CastContext = { spell: spell.id, applied: [] };
  if (unitTarget && !inRange(caster, target, spell, true, ctx)) return "range";
  // A spell cast at a destination (TARGET_FLAG_DEST_LOCATION): its point, or the target unit's position; none is
  // "target"; CheckRange's destination part (destInRange) after the unit's (S l.7433–7439).
  let dest: Point | undefined;
  if (spell.cast.targets & DEST_LOCATION) {
    if (spell.cast.castTime > 0) throw new Error(`spell ${spell.id}: a destination spell with a cast time is not built`);
    const at = intent.dest ? undefined : world.units[intent.target];
    if (!intent.dest && !at) return "target";
    dest = destOf(world, spell, intent.dest ?? at!.pos, at);
    if (!destInRange(caster, spell, dest, ctx)) return "range";
  } else if (intent.dest) throw new Error(`spell ${spell.id}: a destination given for a spell without TARGET_FLAG_DEST_LOCATION`);
  const cost = powerCostOf(caster, spell, ctx);
  // CheckPower of a health cost (S l.7463–7468): health at or below it fails (SPELL_FAILED_CASTER_AURASTATE; our label says why).
  if (spell.cast.powerType === POWER.HEALTH) { if (caster.hp <= cost) return "health"; }
  else { const short = powerRefusal(caster, state, spell, cost, at, ctx); if (short) return short; }
  const time = castTimeOf(caster, spell, ctx);
  ctx.castTime = time;
  const channel = isChanneled(spell);
  checkChannelCastTime(spell, time);
  // A channel or a cast with a cast time does not begin while the player moves when the spell has
  // SPELL_INTERRUPT_FLAG_MOVEMENT (S l.3690; the runner casts no triggered spell here); a channel without a cast time
  // still may when it allows actions during the channel (S l.3692–3693, IsActionAllowedChannel).
  if ((channel || time > 0) && isMoving(caster) && spell.cast.interruptFlags & INTERRUPT_MOVEMENT && (time > 0 || !hasAttr(spell, ALLOW_ACTION_DURING_CHANNEL))) return "moving";
  return { spell, target, ctx, cost, time, channel, ...(dest ? { dest } : {}) };
}

/**
 * Spell::CheckPower (S l.7444–7490) after the cost: a rune spell's runes (CheckRuneCost, runes.ts; a caster without runes
 * is not a Death Knight, which AzerothCore lets through, S l.5626–5627), then the power of the spell's type (for a rune
 * spell its cost is 0), which a caster of another power type has none of. Short: "runes" for the runes, "runicPower" for a
 * POWER_RUNIC_POWER cost, else "power" (all SPELL_FAILED_NO_POWER, S l.5659 and l.7488; the split is the client's message by
 * type); null when the cost is met.
 */
export function powerRefusal(caster: Unit, state: CasterState, spell: SpellInfo, cost: number, at: number, ctx?: CastContext): "runes" | "runicPower" | "power" | null {
  if (spell.cast.powerType === POWER.HEALTH) throw new Error(`spell ${spell.id}: a health cost is planCast's check (CheckPower S l.7463–7468), not powerRefusal's`);
  if (spell.cast.powerType === POWER.RUNE) return state.runes !== null && !checkRuneCost(caster, state.runes, spell, at, ctx) ? "runes" : null;
  if ((spell.cast.powerType === state.powerType ? caster.power ?? 0 : 0) >= cost) return null;
  return spell.cast.powerType === POWER.RUNIC_POWER ? "runicPower" : "power";
}

/** Whether the cost is not met (powerRefusal). */
export function lacksPower(caster: Unit, state: CasterState, spell: SpellInfo, cost: number, at: number, ctx?: CastContext): boolean {
  return powerRefusal(caster, state, spell, cost, at, ctx) !== null;
}

/**
 * Spell::CheckCast(false) of the slot's spell when the swing comes (U l.2819): the caster alive (S l.5877), its cooldown
 * (S l.5901), its caster aura spell (S l.6003–6004: Rune Strike's 56817; a failure that is not SPELL_FAILED_NO_POWER, so
 * the swing is lost, U l.2821–2836), the target alive and attackable, the power against the cost taken at its prepare (CheckPower S l.7444–7490).
 * The GCD is checked only when strict (S l.5924), the range not for an instant when not strict (CheckRange S l.7350–7352).
 */
export function checkNextMelee(world: World, caster: Unit, next: { spell: number; target: number; cost: number; ctx: CastContext }, at: number): CastRefusal | null {
  const state = casterState(caster)!;
  const spell = spellInfo(next.spell);
  const target = world.units[next.target];
  if (!caster.alive) return "dead";
  if ((state.cooldowns[spell.id] ?? 0) > at) return "cooldown";
  if (spell.cast.casterAuraSpell && !holds(caster, spell.cast.casterAuraSpell)) return "aura";
  if (!target?.alive || !isAttackable(world, target)) return "target";
  return powerRefusal(caster, state, spell, next.cost, at, next.ctx);
}

/** Whether the caster may begin the intent at `at`: null, or the first reason it may not (planCast). */
export function canCast(world: World, caster: Unit, intent: Intent, at: number): CastRefusal | null {
  const plan = planCast(world, caster, intent, at);
  return typeof plan === "string" ? plan : null;
}
