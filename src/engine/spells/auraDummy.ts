// AuraEffect::HandleAuraDummy (.pb-build/src/server/game/Spells/Auras/SpellAuraEffects.cpp, SAE l.5192–5420): the cases the runner builds,
// as a hooks.ts auraHooks.onDummyApply listener registered at import (runner.ts imports this module). Each case casts only the spells
// scripts/casts.ts DUMMY_CASTS declares for its aura (runner.ts checkKit).
// Built:
// - the apply part's Kill Command 34026 (SAE l.5229–5246; S8a2 Task 9) and Tidal Force 55198 (l.5265–5270; the manual Resto Shaman).
// Not built: the pet auras of a held DUMMY aura (spell_pet_auras, SAE l.5199–5207: AddPetAura and RemovePetAura; an error: runner.ts
// castPetAuras builds the talents' at the summon) and every other case; the auras the runners apply reach none of them (the cases name their
// spells).
// A DUMMY effect's removal and reapply parts are not called: no built case has one.

import type { Aura, Unit, World } from "../types.ts";
import { auraHooks } from "./hooks.ts";
import { castTriggered } from "./cast.ts";
import { petAurasOf, spellInfo } from "./data.ts";
import { setStackAmount } from "./auras.ts";

/** Kill Command, the hunter's buff and the pet's aura (spell_hunter.cpp enum HunterSpells: SPELL_HUNTER_KILL_COMMAND_HUNTER 34027, pet 58914). */
const KILL_COMMAND = 34026, KILL_COMMAND_HUNTER = 34027, KILL_COMMAND_PET = 58914;

/**
 * Kill Command 34026's apply (SAE l.5229–5246), on its holder (the hunter: TARGET_UNIT_CASTER): without a pet (GetGuardianPet, a dead one
 * included: the corpse stays the guardian pet until revived or dismissed) nothing. Else the holder casts 34027 at himself, triggered, with this aura effect as the triggering aura (its effect 2's
 * TRIGGER_SPELL brings the pet 58914); then his 34027 of this aura's caster (GetAura(34027, GetCasterGUID())) gets charges 0 and the stacks of
 * its record's StackAmount (3), and the pet's 58914 of that caster too (SetCharges(0), SetStackAmount(the owner aura's StackAmount)).
 */
function killCommand(world: World, caster: Unit, holder: Unit, aura: Aura, effect: number, at: number): void {
  if (aura.spell !== KILL_COMMAND) return;
  const pet = holder.pet === undefined ? undefined : world.units[holder.pet];
  if (!pet) return;
  castTriggered(world, holder, holder, KILL_COMMAND_HUNTER, at, { triggeredBy: KILL_COMMAND, byAura: { holder, held: aura, effect } });
  const ownerAura = holder.auras.find((a) => a.spell === KILL_COMMAND_HUNTER && a.source === caster.id);
  if (!ownerAura) return;
  const stacks = spellInfo(KILL_COMMAND_HUNTER).cast.stackAmount;
  delete ownerAura.charges;
  setStackAmount(world, holder, ownerAura, stacks, at);
  const petAura = pet.auras.find((a) => a.spell === KILL_COMMAND_PET && a.source === caster.id);
  if (!petAura) return;
  delete petAura.charges;
  setStackAmount(world, pet, petAura, stacks, at);
}

/** Tidal Force and its crit buff (SAE l.5265–5270). */
const TIDAL_FORCE = 55198, TIDAL_FORCE_CRIT = 55166;
/**
 * Tidal Force 55198's apply (SAE l.5265–5270): the holder casts 55166 at itself, triggered (no triggering aura), then its 55166 (GetAura, any
 * caster) gets its record's StackAmount (3). spell_sha_tidal_force_dummy takes a stack off at each crit heal.
 */
function tidalForce(world: World, holder: Unit, aura: Aura, at: number): void {
  if (aura.spell !== TIDAL_FORCE) return;
  castTriggered(world, holder, holder, TIDAL_FORCE_CRIT, at);
  const crit = holder.auras.find((a) => a.spell === TIDAL_FORCE_CRIT);
  if (crit) setStackAmount(world, holder, crit, spellInfo(TIDAL_FORCE_CRIT).cast.stackAmount, at);
}

auraHooks.onDummyApply((world, caster, holder, aura, effect, at) => {
  tidalForce(world, holder, aura, at);
  if (petAurasOf(aura.spell).some((r) => r.effect === effect)) throw new Error(`spell ${aura.spell} effect ${effect}: a held aura's pet aura (AddPetAura, SAE l.5199–5207) is not built`);
  killCommand(world, caster, holder, aura, effect, at);
});
