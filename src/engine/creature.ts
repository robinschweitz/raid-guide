// What every scripted creature does the same way (AzerothCore's CreatureAI and Unit): its victim from
// its threat list, a cast with a cast time and its go, and melee (chase, swing on its timer). Boss
// scripts (src/engine/bosses/<id>/script.ts) build their fights on these.

import type { Unit, World } from "./types.ts";
import { emit } from "./world.ts";
import { meleeRange, victim } from "./combat.ts";
import { dist } from "./geometry.ts";
import { chase } from "./movement.ts";
import { moduleCastOf, PREVENTION } from "./spells/data.ts";

/**
 * A cast with a cast time (SMSG_SPELL_START): the unit casts until `ms` have passed; false when it cannot begin.
 * The creature's CheckCast (S l.5913): a non-triggered cast of a locked school fails (SPELL_FAILED_NOT_READY); a module's
 * cast-time cast is not triggered.
 */
export function startCast(world: World, unit: Unit, spell: number, ms: number, target: number | null): boolean {
  if (schoolLocked(world, unit, spell)) return false;
  unit.cast = { spell, until: world.time + ms, target, started: world.time };
  emit(world, { e: "cast", unit: unit.id, spell, target, ms });
  return true;
}

/**
 * A module's cast ends by an interrupt: Unit::InterruptSpell(CURRENT_GENERIC_SPELL, false) of a SPELL_STATE_PREPARING cast
 * (U l.4007–4034: Spell::cancel, SMSG_SPELL_FAILURE), and its log (Spell::ExecuteLogEffectInterruptCast). The one path of every
 * interrupt of a module cast: bots.ts's class interrupts and the runner's SPELL_EFFECT_INTERRUPT_CAST (spells/cast.ts), both
 * through interruptCastEffect. The boss scripts see `unit.cast` gone.
 */
export function interruptModuleCast(world: World, unit: Unit, by: Unit): void {
  const cast = unit.cast;
  if (!cast) throw new Error(`${unit.name} is not casting: nothing to interrupt`);
  unit.cast = null;
  emit(world, { e: "interrupt", unit: unit.id, by: by.id, spell: cast.spell });
}

/** Creature::ProhibitSpellSchool (CR l.2970–2979): each school of the mask locked until `at` + `ms`. */
export function prohibitSpellSchool(unit: Unit, schoolMask: number, at: number, ms: number): void {
  for (let i = 0; i < 7; i++) if (schoolMask & (1 << i)) (unit.prohibited ??= [])[i] = at + ms;
}

/** Creature::IsSpellProhibited (CR l.2981–2993): a school of the mask locked at `now` (m_ProhibitSchoolTime ≥ now). */
export function isSpellProhibited(unit: Unit, schoolMask: number, now: number): boolean {
  const locked = unit.prohibited;
  if (!locked) return false;
  for (let i = 0; i < 7; i++) if (schoolMask & (1 << i) && (locked[i] ?? -1) >= now) return true;
  return false;
}

/**
 * Whether a module's non-triggered cast of `spell` fails now for its locked school (CheckCast S l.5913) [Fable, 24 Nov 2026]:
 * startCast's check, and the instant casts of bosses/casts.ts MODULE_INSTANTS before they go off. A unit never interrupted
 * holds no `prohibited`, so nothing is looked up (a bot's own casts, the reference runs).
 */
export function schoolLocked(world: World, unit: Unit, spell: number): boolean {
  return unit.prohibited !== undefined && isSpellProhibited(unit, moduleCastOf(spell).school, world.time);
}

/** SPELL_INTERRUPT_FLAG_INTERRUPT (SpellDefines.h l.37). */
const INTERRUPT_FLAG_INTERRUPT = 0x8;

/**
 * Spell::EffectInterruptCast (SE l.3938–3971) at LAUNCH_TARGET on a module's cast: a living unit's cast under way
 * (CURRENT_GENERIC_SPELL in SPELL_STATE_PREPARING with a cast time: a module's startCast), whose spell has PreventionType
 * SILENCE and SPELL_INTERRUPT_FLAG_INTERRUPT (l.3953–3958), is ended (l.3966) after its school is locked for `lockMs`, the
 * interrupting spell's ModSpellDuration (l.3961–3964; the caller computes it). True when it ended a cast. Not built: a
 * module channel (CURRENT_CHANNELED_SPELL with CHANNEL_INTERRUPT_FLAG_INTERRUPT; no module channels) and a player's cast
 * (Player::ProhibitSpellSchool: no raid member is an enemy here).
 */
export function interruptCastEffect(world: World, target: Unit, by: Unit, lockMs: number, at: number): boolean {
  if (!target.alive) return false;
  if (target.kind === "player") throw new Error(`an interrupt of ${target.name}'s cast (a player's) is not built`);
  const cast = target.cast;
  if (!cast || (cast.started ?? at) > at || cast.until <= at) return false;
  const info = moduleCastOf(cast.spell);
  if (info.preventionType !== PREVENTION.SILENCE || !(info.interruptFlags & INTERRUPT_FLAG_INTERRUPT)) return false;
  prohibitSpellSchool(target, info.school, at, lockMs);
  interruptModuleCast(world, target, by);
  return true;
}

/** A cast whose time has come goes off (SMSG_SPELL_GO): it ends and is returned for its effect; else null. */
export function endCast(world: World, unit: Unit): { spell: number; target: number | null } | null {
  const cast = unit.cast;
  if (!cast || cast.until > world.time) return null;
  unit.cast = null;
  emit(world, { e: "spell", unit: unit.id, spell: cast.spell, target: cast.target });
  return { spell: cast.spell, target: cast.target };
}

/**
 * UpdateVictim (CreatureAI.cpp l.350–380): SelectVictim's victim (U l.11313–11322), its threat list's current one (combat.ts
 * victim, GetCurrentVictim: kept between the 1 s timer's reselections), none while passive; a change is a target event.
 */
export function updateVictim(world: World, unit: Unit, passive: boolean): number | null {
  const id = passive ? null : victim(world, unit);
  if (unit.target !== id) { unit.target = id; emit(world, { e: "target", unit: unit.id, target: id }); }
  return id;
}

/** Melee: it chases the target and swings when the swing is due and the target in reach (true), then waits `interval` ms. */
export function melee(world: World, unit: Unit, target: Unit, interval: number): boolean {
  // Its attack time (GetAttackTime), for parry haste (spells/melee.ts parryHaste).
  unit.attackTime = interval;
  chase(unit, target);
  if (world.time < unit.swingAt || dist(unit.pos, target.pos) > meleeRange(unit, target)) return false;
  unit.swingAt = world.time + interval;
  return true;
}
