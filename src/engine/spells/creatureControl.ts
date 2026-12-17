// Unit::SetControlled of a module creature whose AI asks its control state (UnitDef.controlled: Deathwhisper's cultists; the crowd control on
// the cultists, 17 Dec 2026), from the control auras' handlers: HandleAuraModStun, HandleAuraModRoot, HandleModConfuse, HandleModFear
// (SAE l.3635–3676) → SetControlled(apply, UNIT_STATE_STUNNED / _ROOT / _CONFUSED / _FLEEING) (U l.13983–14097):
// - a stun (not yet stunned, l.13987–13995): SetStunned(true) (l.14099–14120): SetRooted(true, true) → SendMoveRoot → StopMoving for a unit no
//   client controls (l.14163–14181), and CastStop (l.1371–1376: the module's cast under way is interrupted, creature.ts interruptModuleCast);
// - a root (l.13996–13998): SetRooted(true) unless stunned: StopMoving;
// - a confuse (l.13999–14008), unless stunned: SendMeleeAttackStop, SetConfused(true) (MoveConfused in MOTION_SLOT_CONTROLLED, MM l.295–311:
//   movement.ts startConfused), CastStop;
// - a fear (l.14009–14018), unless stunned or confused: SendMeleeAttackStop, SetFeared(true, caster, true) (MoveFleeing from the fear's caster,
//   time 0 for a fear, MM l.901–923: movement.ts startFleeing), CastStop;
// - a removal: nothing while another aura of the type holds (HasStunAura, HasRootAura, HasConfuseAura, HasFearAura, l.14031–14062); else the
//   state clears (SetConfused(false) / SetFeared(false): the controlled move expires and StopMoving when it is that move, l.14227–14290), then
//   the tail (l.14068–14096): still stunned, SetStunned(true) again (StopMoving, CastStop); else a root SetRooted(true), and a confuse
//   SetConfused(true) or else a fear SetFeared(true) from the first fear aura's caster (a new controlled move).
// A stop under the controlled move stops its leg only (its generator stays: FMG l.84–90, CMG l.115–119 stop the spline while UNIT_STATE_NOT_MOVE);
// a stop under another move ends it (the chase starts again from creature.ts melee, held by movement.ts while immobilized). SetTarget (the
// UNIT_FIELD_TARGET, l.14103, l.14229, l.14264) is not modelled [I], as the player's. ThreatManager::EvaluateSuppressed (SAE l.3642–3644,
// l.3665–3667) suppresses the threat of attackers held by a control on their victim: the cultists keep no reference to anyone who could be
// suppressed by it (they are no raider's victim with a threat list), so it does nothing here.
// A player's controls are cast.ts fearHeld, confuseHeld and stunOrRootHeld; they leave a controlled creature to this hook.

import type { Aura, Unit, World } from "../types.ts";
import { unitDef } from "../units.ts";
import { emit } from "../world.ts";
import { startConfused, startFleeing, stopMoving } from "../movement.ts";
import { interruptModuleCast } from "../creature.ts";
import { recordOf } from "./data.ts";
import { AURA, appliedEffects } from "./mods.ts";
import { auraHooks } from "./hooks.ts";

/** A module creature whose AI asks its control state (UnitDef.controlled). */
export const isControlledCreature = (world: World, unit: Unit): boolean => unitDef(world, unit)?.controlled === true;

/** Whether the aura's applied effects hold aura type `type`. */
function holds(unit: Unit, aura: Aura, type: number): boolean {
  const record = recordOf(aura.spell);
  return !!record && appliedEffects(unit, aura, record).some((e) => e.aura === type);
}
/** Another held aura of type `type` (Unit::HasStunAura and its kin: the type's aura list, without the one being removed). */
const heldBy = (unit: Unit, type: number, except?: Aura): boolean => unit.auras.some((a) => a !== except && holds(unit, a, type));

/** StopMoving: under the controlled move its current leg only; any other move ends. */
function stop(world: World, unit: Unit): void {
  const move = unit.move;
  if (move.kind === "flee" || move.kind === "confused") {
    if (move.to !== undefined) {
      delete move.to;
      emit(world, { e: "stop", unit: unit.id, pos: { ...unit.pos }, ...(unit.z !== undefined ? { z: unit.z } : {}) });
    }
  } else stopMoving(world, unit);
}

/** CastStop (U l.1371–1376) of a module's cast under way (CURRENT_GENERIC_SPELL in SPELL_STATE_PREPARING, as silenceApplied asks it). */
function castStop(world: World, unit: Unit, by: Unit, at: number): void {
  const cast = unit.cast;
  if (cast && (cast.started ?? at) <= at && cast.until > at) interruptModuleCast(world, unit, by);
}

/** The caster of an aura, which a fear flees from and a CastStop names. */
function casterOf(world: World, unit: Unit, aura: Aura): Unit {
  const caster = aura.source === undefined ? undefined : world.units[aura.source];
  if (!caster) throw new Error(`${unit.name}: control ${aura.spell} without a caster (MoveFleeing needs its enemy, MM l.903–904) is not built`);
  return caster;
}

/** SetControlled's removal tail (U l.14068–14096). */
function reapply(world: World, unit: Unit, at: number): void {
  const stun = unit.auras.find((a) => holds(unit, a, AURA.MOD_STUN));
  if (stun) {
    // SetStunned(true) again: StopMoving, CastStop (a SPELL_ATTR5_ALLOW_WHILE_STUNNED cast begun under the stun ends here).
    stop(world, unit);
    castStop(world, unit, casterOf(world, unit, stun), at);
    return;
  }
  if (heldBy(unit, AURA.MOD_ROOT)) stop(world, unit);
  if (heldBy(unit, AURA.MOD_CONFUSE)) startConfused(world, unit);
  else {
    // GetAuraEffectsByType(SPELL_AURA_MOD_FEAR).front()'s caster (l.14082–14086): the first held fear aura.
    const fear = unit.auras.find((a) => holds(unit, a, AURA.MOD_FEAR));
    if (fear) startFleeing(world, unit, casterOf(world, unit, fear), at);
  }
}

function controlHeld(world: World, unit: Unit, aura: Aura, applied: boolean, at: number): void {
  if (!unit.alive || !isControlledCreature(world, unit)) return;
  const record = recordOf(aura.spell);
  if (!record) return;
  // AuraEffect::HandleEffect effect by effect, in the record's order (SAE l.786–801).
  for (const e of appliedEffects(unit, aura, record)) {
    if (e.aura === AURA.MOD_STUN) {
      if (heldBy(unit, AURA.MOD_STUN, aura)) continue;
      if (applied) { stop(world, unit); castStop(world, unit, casterOf(world, unit, aura), at); } else reapply(world, unit, at);
    } else if (e.aura === AURA.MOD_ROOT) {
      if (heldBy(unit, AURA.MOD_ROOT, aura)) continue;
      if (applied) { if (!heldBy(unit, AURA.MOD_STUN)) stop(world, unit); } else reapply(world, unit, at);
    } else if (e.aura === AURA.MOD_CONFUSE) {
      if (heldBy(unit, AURA.MOD_CONFUSE, aura)) continue;
      if (applied) {
        if (heldBy(unit, AURA.MOD_STUN)) continue;
        startConfused(world, unit);
        castStop(world, unit, casterOf(world, unit, aura), at);
      } else {
        if (unit.move.kind === "confused") stopMoving(world, unit);
        reapply(world, unit, at);
      }
    } else if (e.aura === AURA.MOD_FEAR) {
      if (heldBy(unit, AURA.MOD_FEAR, aura)) continue;
      if (applied) {
        if (heldBy(unit, AURA.MOD_STUN) || heldBy(unit, AURA.MOD_CONFUSE)) continue;
        startFleeing(world, unit, casterOf(world, unit, aura), at);
        castStop(world, unit, casterOf(world, unit, aura), at);
      } else {
        if (unit.move.kind === "flee") stopMoving(world, unit);
        reapply(world, unit, at);
      }
    }
  }
}
auraHooks.on(controlHeld);
