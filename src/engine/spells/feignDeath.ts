// SPELL_AURA_FEIGN_DEATH 66 (Feign Death 5384, stage S8a2 Task 14, docs/superpowers/plans/2026-12-07-hunter-s8a2.md): the apply of
// AuraEffect::HandleFeignDeath (SAE l.2957–3053). Its remove (l.3054–3073) clears the flags and UNIT_STATE_DIED only, which the engine
// does not keep: the feigned state's readers (Creature::CanCreatureAttack CR l.2632–2636, the victim checks CR l.2721, UNIT_STATE_NOT_MOVE)
// are not built (the branch report's Gaps).

import type { Aura, Unit, World } from "../types.ts";
import { inWorld } from "../world.ts";
import { removeAuraEntry, reselectVictim } from "../combat.ts";
import { recordOf } from "./data.ts";
import { casterState } from "./state.ts";
import { stopAutoRepeat } from "./autoRepeat.ts";

/** AURA_INTERRUPT_FLAG_IMMUNE_OR_LOST_SELECTION (SpellDefines.h l.71). */
const IMMUNE_OR_LOST_SELECTION = 0x00100000;

/**
 * Whether the fight is an encounter in progress (InstanceScript::IsEncounterInProgress): the boss modules' creatures are ICC bosses whose
 * instance scripts set their state IN_PROGRESS at the engage; the training dummy (npc_training_dummy, NS l.314–352) has none.
 */
const encounterInProgress = (world: World): boolean => world.boss !== undefined && world.boss !== "dummy" && world.combatStart !== null;

/**
 * HandleFeignDeath's apply (SAE l.2957–3053) on a player (another holder: nothing, l.2965–2966):
 * - the unfriendly units casting a unit-target spell at him (l.2979–3009): their interrupt is not built (an error where one is under way);
 * - ScaleThreat(0) on every threat list holding him (l.3011–3012): his row stays at 0;
 * - in an encounter AttackStop (l.3014–3019): the runner hunter has no melee victim of his own (MELEE_SPECS), nothing; else
 *   CombatStop(false, false) (U l.7302–7325): CombatManager::EndAllPvECombat (CM l.344–351) takes him off every threat list
 *   (RemoveMeFromThreatLists), a creature whose victim he was reselecting at once, as combat.ts kill does; RemoveAllAttackers follows the
 *   threat lists here. The per-unit combat state is the world's fight (runes.ts inCombatAt, an open point);
 * - RemoveAurasWithInterruptFlags(AURA_INTERRUPT_FLAG_IMMUNE_OR_LOST_SELECTION) (l.3021);
 * - cast by himself (l.3024–3037): his CURRENT_GENERIC_SPELL finished (an instant Feign Death leaves none under way) and Auto Shot finished
 *   (autoRepeat.ts stopAutoRepeat);
 * - InterruptNonMeleeSpells(true) (l.3039): a cast or channel under way is not built (an error; the runner refuses a cast while one is).
 */
export function feignDeathApplied(world: World, holder: Unit, caster: Unit, _held: Aura, at: number): void {
  if (holder.kind !== "player") return;
  for (const u of inWorld(world)) {
    if (u === holder || !u.alive || u.kind === "player" || u.kind === "pet") continue;
    const cast = u.cast;
    if (cast && cast.target === holder.id && (cast.started ?? at) <= at && cast.until > at)
      throw new Error(`Feign Death on ${holder.name}: ${u.name}'s spell ${cast.spell} at him under way; its interrupt (SAE l.2979–3009) is not built`);
  }
  const encounter = encounterInProgress(world);
  for (const u of inWorld(world)) {
    if (u.threat[holder.id] === undefined) continue;
    u.threat[holder.id] = 0;
    if (encounter) continue;
    delete u.threat[holder.id];
    if (u.threatVictim === holder.id && u.alive) reselectVictim(world, u);
  }
  for (const aura of [...holder.auras]) {
    if (aura.since === undefined) continue;
    if (((recordOf(aura.spell)?.auraInterruptFlags ?? 0) & IMMUNE_OR_LOST_SELECTION) !== 0) removeAuraEntry(world, holder, aura, "default", at);
  }
  const state = casterState(holder);
  if (caster === holder && state) stopAutoRepeat(state);
  if (state?.casting) throw new Error(`Feign Death on ${holder.name} with spell ${state.casting.spell} under way: InterruptNonMeleeSpells (SAE l.3039) is not built`);
}
