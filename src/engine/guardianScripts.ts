// The creature scripts of guardians (17 Dec 2026): a guardian whose template names a ScriptName runs that script's AI instead of PetAI
// (CreatureAISelector.cpp l.78–89 tries the script first). Only the scripts registered here are built (guardians.ts guardianData throws for
// any other ScriptName); mirrorImage.ts registers npc_pet_mage_mirror_image. A registry of its own, so that guardians.ts, petAI.ts and the
// scripts reach each other without an import cycle.

import type { Unit, World } from "./types.ts";
import type { SpellInfo } from "./spells/data.ts";
import type { Intent } from "./spells/castable.ts";

/** A guardian's creature script, its hooks as AzerothCore calls them. */
export interface GuardianScript {
  /** The creature_template ScriptName it builds. */
  name: string;
  /** false: the AI never starts a melee swing (its weapon is never read: guardians.ts). */
  melee?: false;
  /**
   * true: its AI is built for a stun (npc_pet_dk_ghoul reads UNIT_STATE_STUNNED, pet_dk.cpp l.289–291; AggressorAI reads none, its swing
   * stops: U l.2776–2779), so a stun or root on it lands: SetStunned
   * and SetRooted stop its move and its cast (spells/auras.ts applyAura, cast.ts stunOrRootHeld), its swing stops (swing.ts holdsControl), its
   * casts are refused (castable.ts), its moves wait (movement.ts immobilized).
   */
  asksControl?: true;
  /**
   * The AI's InitializeAI, inside Map::SummonCreature's AddToMap (Object.cpp l.2253–2360), after InitStatsForLevel and before the rest of
   * Spell::SummonGuardian (SpellEffects.cpp l.6413–6430): the follow angle it set (Minion::SetFollowAngle) and whether the unit is in
   * combat afterwards (SummonGuardian's MoveFollow only when not, l.6421–6426).
   */
  init(world: World, unit: Unit, owner: Unit, spell: SpellInfo, at: number): { followAngle: number; inCombat: boolean };
  /**
   * UpdateAI when the unit casts nothing (the runner asks a pet's decider only then: petAI.ts petDecider): the cast it starts, or null.
   */
  decide(world: World, unit: Unit, at: number): Intent | null;
  /** UpdateAI's part that runs while the unit casts too (the petAI system, each step, after the runner). */
  update(world: World, unit: Unit, at: number): void;
  /** CreatureAI::OwnerAttacked (CreatureAI.h l.213), from the owner's harmful casts and swings (petAI.ts ownerAttacked). */
  ownerAttacked(world: World, unit: Unit, target: Unit, at: number): void;
  /**
   * CreatureAI::OwnerAttackedBy (CreatureAI.h l.210), from Unit::DealDamage at the owner (U l.1014–1021; combat.ts applyDamage). Optional: a
   * script without it does not hear it (not built for npc_pet_mage_mirror_image, docs/GAPS.md).
   */
  ownerAttackedBy?(world: World, unit: Unit, attacker: Unit, at: number): void;
}

/** The built guardian scripts by creature entry. */
export const guardianScripts: Record<number, GuardianScript> = {};

/** The script of a guardian unit (Unit.ai.guardian's entry), if its entry has one. */
export function guardianScriptOf(unit: Unit): GuardianScript | undefined {
  const g = unit.ai.guardian as { entry: number } | undefined;
  return g ? guardianScripts[g.entry] : undefined;
}
