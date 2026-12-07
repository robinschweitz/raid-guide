// What a caster can cast at a moment (stage S1c): the checks of Spell::prepare and Spell::CheckCast that the runner builds,
// as one pure function, so that the runner (runner.ts startCast) and the rotation's decide() (through view.ts, the caster's
// view) ask the same question. A refused intent no longer costs the decider a step: decide() never picks one.
//
// The order is AzerothCore's: first Spell::prepare's cast in progress (IsNonMeleeSpellCast, SPELL_FAILED_SPELL_IN_PROGRESS,
// S l.3636–3642, before CheckCast); then Spell::CheckCast(true) (S l.5873–6262): the caster's death (S l.5876–5878), the
// spell's cooldown (S l.5901), the GCD (S l.5924), the form (CheckShapeshift, S l.5943–5967), the caster aura spell (S l.6003–6004), the explicit target (CheckExplicitTarget and CheckTarget, S
// l.6097–6113), the range (S l.6252), the power (CheckPower, S l.6258), the dispel's target (S l.6289–6330); then Spell::prepare's moving check, after the cast
// time (S l.3688–3698). The minimum range (CheckRange S l.7413–7421, cast.ts tooClose) after the maximum (S8a1 Task 5).
// Not built, as in the runner: line of sight, facing.

import type { Unit, World } from "../types.ts";
import { isAttackable, unitDef } from "../units.ts";
import type { Point, Vec } from "../geometry.ts";
import { AURA_EFFECTS, AURA_STATE, formFlagsOf, hasAttr, POWER, PREVENTION, recordOf, scriptNameOf, spellInfo, type SpellInfo } from "./data.ts";
import { spellScripts } from "./hooks.ts";
import { applyModF, auraEffectsOf, isAffected, OP, type CastContext } from "./mods.ts";
import { castTimeOf, powerCostOf } from "./damage.ts";
import { casterState, type CasterState } from "./state.ts";
import { checkRuneCost } from "./runes.ts";
import { checkShapeshiftWith } from "./shapeshift.ts";
import { checkChannelCastTime, checkEffects, explicitTargetMask, hasHealthless20State, hasJudgementState, hasSwiftmendState, inRange, isChanneled, isMoving, takesUnitTarget, tooClose } from "./cast.ts";
import { isInRaidWith, isValidAssistTarget } from "./friendly.ts";
import { pointDistSq } from "./area.ts";
import { holds } from "./scripts/common.ts";
import { nothingToDispel } from "./dispel.ts";
import { bossOf } from "../bosses/index.ts";
import { isPacified } from "../creature.ts";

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
export type CastRefusal = "casting" | "dead" | "cooldown" | "gcd" | "shapeshift" | "aura" | "target" | "range" | "tooClose" | "runes" | "runicPower" | "power" | "health" | "dispel" | "moving";

/** The refusals that are SPELL_FAILED_NO_POWER on the server (AttackerStateUpdate swings white on it, U l.2828–2832). */
export const NO_POWER: ReadonlySet<CastRefusal> = new Set(["runes", "runicPower", "power"]);

/**
 * A cast that may begin: its spell, its target (the caster for a self spell), its context, cost, cast time, whether it
 * channels, and its destination with its height (a spell cast at a ground point).
 */
export interface CastPlan { spell: SpellInfo; target: Unit; ctx: CastContext; cost: number; time: number; channel: boolean; dest?: Point }

/** TARGET_FLAG_DEST_LOCATION (SpellInfo.h l.52). */
const DEST_LOCATION = 0x40;
/** TARGET_FLAG_UNIT_ENEMY 0x80, TARGET_FLAG_UNIT_ALLY 0x100 (SpellInfo.h l.54–55). */
const UNIT_ENEMY = 0x80, UNIT_ALLY = 0x100;
/** TARGET_FLAG_UNIT_RAID (SpellInfo.h l.48): TARGET_UNIT_TARGET_RAID 57's (S7a2 Task 2: Prayer of Mending). */
const UNIT_RAID = 0x4;
/** LEEWAY_BONUS_RANGE (ObjectDefines.h l.51). */
const LEEWAY_BONUS_RANGE = f(2.66);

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
 * maximum when the two differ: SpellInfo::GetMaxRange(true), the export's rangeFriendly since S8a1; Volley's range index 35 is 35 yd both,
 * S8a2 Task 13) with
 * SPELLMOD_RANGE; strict, as prepare's CheckCast is (no 10 % after a cast bar: a destination spell has no cast time here).
 * In 3D (IsInDist: GetExactDistSq) when the room has a floor (area.ts pointDistSq).
 */
function destInRange(caster: Unit, spell: SpellInfo, dest: Point, ctx: CastContext): boolean {
  // GetSpellMaxRangeForTarget(nullptr) (O l.3974–3986): the one maximum when both are equal, else the friendly one.
  const max = applyModF(caster, spell, OP.RANGE, spell.cast.range === spell.cast.rangeFriendly ? spell.cast.range : spell.cast.rangeFriendly, ctx);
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

/** SPELL_AURA_MOD_IGNORE_SHAPESHIFT 275 (SpellAuraDefines.h l.338). */
const MOD_IGNORE_SHAPESHIFT = 275;

/**
 * SpellInfo::CheckShapeshift (SI l.1468–1520) for the caster's form (Sheet.form, 0 for none): null, or "shapeshift" for both
 * SPELL_FAILED_NOT_SHAPESHIFT and SPELL_FAILED_ONLY_SHAPESHIFT (one refusal; the HUD's line words it as NOT_SHAPESHIFT, actionBar.ts):
 * StancesNot holding the form fails (l.1477–1478), Stances holding it passes (l.1480–1481); a form without SHAPESHIFT_FLAG_STANCE acts
 * as shifted (l.1489–1494): SPELL_ATTR0_NOT_SHAPESHIFTED or other Stances fail (l.1496–1502); a stance or no form fails on Stances without
 * SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED (l.1503–1508); a form with CAN_ONLY_CAST_SHAPESHIFT_SPELLS fails a spell whose Stances leave
 * it out (l.1514–1518). The talent-learned exception (l.1471–1473) is a talent with LEARN_SPELL, which nobody casts. Tree of Life's
 * flags1 2257 hold SHAPESHIFT_FLAG_STANCE: no kit spell is refused in it.
 */
export function checkShapeshift(spell: SpellInfo, form: number): "shapeshift" | null {
  // The body is spells/shapeshift.ts's (one check with tools/character-data.ts's provider table, stage S5a1). formFlagsOf throws for a
  // form no spec takes, so it is read only for a form the Stances masks leave undecided, as before.
  const mask = form ? 1 << (form - 1) : 0;
  if (mask & spell.stancesNot) return "shapeshift";
  if (mask & spell.stances) return null;
  return checkShapeshiftWith({ stances: spell.stances, stancesNot: spell.stancesNot, attributes: spell.attributes, attributesEx: spell.cast.attributesEx }, form, form ? formFlagsOf(form) : 0);
}

/**
 * The SpellCastResult behind a refusal word that stands for several (S7c2 Task 2), written by planCast at the check that refused:
 * CheckCast's ExcludeCasterAuraSpell (S l.6005–6006: SPELL_FAILED_CASTER_AURASTATE), CheckTarget's ExcludeTargetAuraSpell (SI
 * l.1860–1861: SPELL_FAILED_TARGET_AURASTATE), and a script's CheckCast: its ScriptRefusal's result (hooks.ts), or for a plain word the
 * result the script declares for it (SpellScript.checkCastResults: Power Word: Shield's AURA_BOUNCED, PRI l.757; Divine Protection's and
 * Lay on Hands' TARGET_AURASTATE). Only the client's request path asks for it (spellQueue.ts, castFailed's `result`); the word, which the
 * bots' decisions and golden read, does not change, and the HUD maps every other word (actionBar.ts SERVER_ERROR, [Fable, 30 Nov 2026,
 * decision 3]). Plain serialisable data [Fable, 6 Dec 2026, Q1].
 */
export interface RefusalDetail { result?: string }

/** A refusal with its named result (RefusalDetail). */
function said(detail: RefusalDetail | undefined, refusal: CastRefusal, result: string): CastRefusal {
  if (detail) detail.result = result;
  return refusal;
}

/**
 * The cast as Spell::prepare would begin it at `at` (S l.3564–3826), or why it cannot. The context is the cast's own: the
 * range, the cost (S l.3650) and the cast time (S l.3684) take their spell modifiers in it, in that order, as the runner
 * did. Nothing in the world changes. A spell with an effect the runner does not build, a channel with a cast time and a
 * target without a unit definition are errors, never refusals. `detail`, when given, receives the SpellCastResult of a refusal whose word
 * stands for several (RefusalDetail, S7c2).
 */
export function planCast(world: World, caster: Unit, intent: Intent, at: number, detail?: RefusalDetail): CastPlan | CastRefusal {
  const state = casterState(caster);
  if (!state) throw new Error(`${caster.name} asks to cast spell ${intent.spell} but is not a caster (enableCaster)`);
  const spell = spellInfo(intent.spell);
  checkEffects(spell);
  // InitExplicitTargets (S l.773–783): a spell without a unit in its explicit target mask (a self channel) drops the
  // unit target; its effects take the caster, and the target checks below do not run.
  const unitTarget = takesUnitTarget(spell);
  const target = unitTarget ? world.units[intent.target] : caster;
  // TARGET_FLAG_UNIT_ALLY (SpellInfo.h l.53): a friendly spell's target is a raid player (friendly.ts); a hostile one's needs a unit
  // definition (isAttackable). A spell that takes both an enemy and an ally is none of the kits'.
  const mask = explicitTargetMask(spell);
  const ally = unitTarget && (mask & UNIT_ALLY) !== 0;
  if (ally && mask & UNIT_ENEMY) throw new Error(`spell ${spell.id}: an explicit target of both TARGET_FLAG_UNIT_ENEMY and _ALLY (CheckExplicitTarget SI l.1884–1900) is not built`);
  // Without a unit definition isAttackable cannot answer, and the caster would retry for ever.
  // A spell of TARGET_FLAG_UNIT alone at a player (Wild Growth) is targetFits's: a player has no unit definition, and none is needed.
  // A raid spell (TARGET_FLAG_UNIT_RAID) takes a raid member, a player or a pet (S8a2 Task 11: Misdirection at the hunter's pet): no unit
  // definition is needed either.
  const raid = unitTarget && (mask & UNIT_RAID) !== 0 && (mask & UNIT_ENEMY) === 0;
  if (unitTarget && !ally && !raid && target?.alive && ((mask & UNIT_ENEMY) !== 0 || target.kind !== "player") && !unitDef(world, target)) throw new Error(`${caster.name} casts ${spell.id} at ${target.name} (kind "${target.kind}"), which has no unit definition: the world has no boss module (world.boss ${world.boss ?? "unset"}) or the target is a player`);
  if (state.casting) return "casting";
  if (!caster.alive) return "dead";
  if ((state.cooldowns[spell.id] ?? 0) > at) return "cooldown";
  if ((state.gcd[spell.cast.gcdCategory] ?? 0) > at) return "gcd";
  // CheckCast's form check (S l.5943–5967: strict, untriggered, after the cooldown and the GCD, before the caster aura spell), for a
  // player's form (its sheet's). A held SPELL_AURA_MOD_IGNORE_SHAPESHIFT affecting the spell would skip it (l.5948–5955): not built.
  if (caster.sheet) {
    const ignore = auraEffectsOf(caster).find((e) => e.aura === MOD_IGNORE_SHAPESHIFT && isAffected(spell, e.family, e.classMask));
    if (ignore) throw new Error(`${caster.name}: MOD_IGNORE_SHAPESHIFT of aura ${ignore.spell} (S l.5948–5955) is not built`);
    if (checkShapeshift(spell, caster.sheet.form)) return "shapeshift";
  }
  // CheckCast's caster aura state (S l.5994–5998: SPELL_FAILED_CASTER_AURASTATE), then its caster aura spell (S l.6003–6006), after the
  // cooldown and GCD checks of l.5901 and l.5924; the runner's casts here are not triggered (TRIGGERED_IGNORE_CASTER_AURASTATE, l.5993).
  // The judgements need a seal (AURA_STATE_JUDGEMENT, S6a Task 4).
  if (spell.cast.auraStates?.[0] === AURA_STATE.JUDGEMENT && !hasJudgementState(caster, spell)) return "aura";
  if (spell.cast.casterAuraSpell && !holds(caster, spell.cast.casterAuraSpell)) return "aura";
  // Its ExcludeCasterAuraSpell (S l.6005–6006: SPELL_FAILED_CASTER_AURASTATE; S7a1 Task 3): Divine Protection 498 under 61988. Both read
  // GetSpellIdForDifficulty's id, the id itself for these player spells (no spelldifficulty_dbc row, read 6 Dec 2026).
  if (spell.cast.excludeCasterAuraSpell && holds(caster, spell.cast.excludeCasterAuraSpell)) return said(detail, "aura", "SPELL_FAILED_CASTER_AURASTATE");
  // CheckExplicitTarget (SI l.1884–1900): an enemy for an enemy spell, an assist target for an ally spell; CheckTarget's death (SI l.1806).
  if (!target?.alive) return "target";
  if (unitTarget && !targetFits(world, caster, spell, target)) return "target";
  // CheckTarget's TargetAuraState (SI l.1850–1851: SPELL_FAILED_TARGET_AURASTATE), inside the target checks (S l.6109–6113) and
  // before the range (l.6252): Swiftmend needs a Rejuvenation or Regrowth on the target.
  if (unitTarget && spell.cast.auraStates?.[1] === AURA_STATE.SWIFTMEND && !hasSwiftmendState(caster, target, spell)) return "aura";
  // Hammer of Wrath needs the target at or below 20 % health (AURA_STATE_HEALTHLESS_20_PERCENT, S6a Task 7).
  if (unitTarget && spell.cast.auraStates?.[1] === AURA_STATE.HEALTHLESS_20_PERCENT && !hasHealthless20State(caster, target, spell)) return "aura";
  // CheckTarget's ExcludeTargetAuraSpell (SI l.1860–1861: SPELL_FAILED_TARGET_AURASTATE; S7a1 Task 3): Power Word: Shield at a holder of
  // Weakened Soul 6788, from any caster.
  if (unitTarget && spell.cast.excludeTargetAuraSpell && holds(target, spell.cast.excludeTargetAuraSpell)) return said(detail, "aura", "SPELL_FAILED_TARGET_AURASTATE");
  const ctx: CastContext = { spell: spell.id, applied: [] };
  if (unitTarget && !inRange(caster, target, spell, true, ctx)) return "range";
  // CheckRange's minimum after the maximum (S l.7413–7421: SPELL_FAILED_TOO_CLOSE; S8a1 Task 5).
  if (unitTarget && tooClose(caster, target, spell)) return "tooClose";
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
  // CheckCasterAuras after the power (S l.6269–6273), its prevention part (S l.7220–7225): a pacified caster's spell of PreventionType PACIFY
  // fails (SPELL_FAILED_PACIFIED; S8a2 Task 14: Deterrence's MOD_PACIFY holds the hunter's shots). A silenced runner is not built (creature.ts
  // silenceApplied refuses the silence).
  if (spell.cast.preventionType === PREVENTION.PACIFY && isPacified(caster)) return said(detail, "aura", "SPELL_FAILED_PACIFIED");
  // CheckCast's script hook (CallScriptCheckCastHandlers S l.6286, before the dispel part): Righteous Defense's (S6a Task 8).
  const scriptName = scriptNameOf(spell.id);
  const script = scriptName !== undefined ? spellScripts[scriptName] : undefined;
  if (script?.checkCast) {
    const refusal = script.checkCast(world, caster, unitTarget ? target : null, spell);
    if (refusal) {
      if (typeof refusal !== "string") return said(detail, refusal.refusal, refusal.result);
      const declared = script.checkCastResults?.[refusal];
      return declared !== undefined ? said(detail, refusal, declared) : refusal;
    }
  }
  // CheckCast's dispel part after the range and the power (S l.6289–6330: SPELL_FAILED_NOTHING_TO_DISPEL), for the untriggered cast at a unit.
  if (unitTarget && nothingToDispel(caster, target, spell)) return "dispel";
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
 * (S l.5901), its caster aura spell and exclude caster aura spell (S l.6003–6006: Rune Strike's 56817; a failure that is not SPELL_FAILED_NO_POWER, so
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
  if (spell.cast.excludeCasterAuraSpell && holds(caster, spell.cast.excludeCasterAuraSpell)) return "aura";
  if (!target?.alive || !isAttackable(world, target)) return "target";
  return powerRefusal(caster, state, spell, next.cost, at, next.ctx);
}

/**
 * CheckExplicitTarget's unit part (SI l.1884–1900) for a spell that keeps a unit target: an assist target for an ally spell
 * (TARGET_FLAG_UNIT_ALLY, friendly.ts), or for a raid spell one in the caster's raid (TARGET_FLAG_UNIT_RAID: IsInRaidWith, SI l.1889–1891;
 * S7a2 Task 2), else a unit the raid fights (isAttackable). planCast at the start, the runner at the cast's end
 * (CheckCast S l.3990–4000).
 */
export function targetFits(world: World, caster: Unit, spell: SpellInfo, target: Unit): boolean {
  const mask = explicitTargetMask(spell);
  if (mask & UNIT_ALLY) return isValidAssistTarget(world, caster, target);
  if (mask & UNIT_RAID) return isInRaidWith(caster, target) && isValidAssistTarget(world, caster, target);
  if (mask & UNIT_ENEMY) return isAttackable(world, target);
  // TARGET_FLAG_UNIT alone (TARGET_UNIT_TARGET_ANY 25, TARGET_DEST_TARGET_ANY 63): CheckExplicitTarget takes any unit (SI l.1884–1902):
  // a raid player or a creature the raid fights. The kits' such spells: Wild Growth (an ally area at it), Penance 53007 (S7a2 Task 1; its
  // script's CheckCast judges an enemy, PRI l.634–652), Dispel Magic 988 (S7a2 Task 8: a friend's harmful magic, an enemy's beneficial).
  // Death Coil's script refuses a friend that is not undead (spell_dk_death_coil's CheckCast, DK l.1422–1423, not built: no raid player is
  // undead): a creature the raid fights only.
  return isAttackable(world, target) || (spell.id !== DEATH_COIL && target.kind === "player" && isValidAssistTarget(world, caster, target));
}

/** Death Coil (rank 6), whose script refuses a friend that is not undead (targetFits). */
const DEATH_COIL = 49895;

/**
 * The held auto-repeat spell's CheckCast(true) at its shot (U l.3857; autoRepeat.ts, S8a1 Task 5): the caster alive (S l.5877), the target there,
 * alive and fitting (CheckExplicitTarget, CheckTarget), the strict range and the minimum range (CheckRange(true), S l.7347–7421). Auto Shot has no
 * cost, cooldown or GCD; moving does not stop it (U l.3838).
 */
export function checkAutoRepeat(world: World, caster: Unit, spellId: number, targetId: number, _at: number): CastRefusal | null {
  const spell = spellInfo(spellId);
  const target = world.units[targetId];
  if (!caster.alive) return "dead";
  if (!target?.alive || !targetFits(world, caster, spell, target)) return "target";
  if (!inRange(caster, target, spell, true)) return "range";
  if (tooClose(caster, target, spell)) return "tooClose";
  // CheckCasterAuras (S l.6269–6273, l.7220–7225): Auto Shot's PreventionType PACIFY fails while pacified (Deterrence; S8a2 Task 14); the held
  // spell stays and checks again (U l.3858–3866).
  if (spell.cast.preventionType === PREVENTION.PACIFY && isPacified(caster)) return "aura";
  return null;
}

/** Whether the caster may begin the intent at `at`: null, or the first reason it may not (planCast). */
export function canCast(world: World, caster: Unit, intent: Intent, at: number): CastRefusal | null {
  const plan = planCast(world, caster, intent, at);
  return typeof plan === "string" ? plan : null;
}
