// The boss modules' hooks into the engine's own rules, by boss id (World.boss). The registry
// (bosses/index.ts) fills the table and combat.ts reads it. It is a table rather than an import of
// the registry, because the registry imports the scripts and they import combat.ts.

import type { Unit, World } from "./types.ts";
import type { DamageExtra } from "./combat.ts";
import type { BossModule } from "./boss.ts";

/**
 * CreatureAI::DamageTaken (Unit::DealDamage, after mitigation): the damage that lands on `unit`
 * from `source`. The module may lower it or act on it (Deathwhisper's Mana Barrier breaks). `extra` is the damage event's
 * (`tick` marks a DoT, DamageEffectType DOT; `absorbed`, `blocked`, `resisted`), `spell` its spell (6603 a white swing).
 */
export type DamageHook = (world: World, source: Unit, unit: Unit, amount: number, extra: DamageExtra, spell: number) => number;

export const damageHooks: Record<string, DamageHook> = {};

/**
 * Unit::AtTargetAttacked and Spell's SetInCombatWith on `unit` by `attacker` (a white swing at any outcome, U l.2790; a
 * negative spell at a hostile target, hit or missed, S l.2692–2697): the module's engage of that attacker
 * (CreatureAI::JustEnteredCombat for a new combat reference). `initialAggro`: the spell's HasInitialAggro (SI l.1333–1336), true
 * for a swing; without it only an engaged unit takes the new reference.
 */
export type AttackHook = (world: World, attacker: Unit, unit: Unit, initialAggro: boolean) => void;

export const attackHooks: Record<string, AttackHook> = {};

/**
 * CreatureAI::JustDied (Unit::Kill, U l.13892–13896, after setDeathState): `unit` has just died (combat.ts kill, after its
 * death event). The module acts for its own units only, BossAI::_JustDied's SummonList::DespawnAll among them
 * (ScriptedCreature.cpp l.668–679).
 */
export type DeathHook = (world: World, unit: Unit) => void;

export const deathHooks: Record<string, DeathHook> = {};

/**
 * The modules' charms and unit definitions by boss id, for combat.ts's threat references to a charmed player (its `offline`,
 * ThreatReference::ShouldBeOffline): what the registry holds, read without importing it.
 */
export const charmTables: Record<string, Pick<BossModule, "charms" | "units">> = {};

/** BossModule.inSight by boss id, for the cast check (spells/castable.ts) and the healers' choice (healTarget.ts). */
export const sightHooks: Record<string, (world: World, a: Unit, b: Unit) => boolean> = {};

/** BossModule.bossFor by boss id, for world.ts bossFor. */
export const bossHooks: Record<string, (world: World, unit: Unit) => Unit | undefined> = {};

/** BossModule.over by boss id, for world.ts fightOver. */
export const overHooks: Record<string, (world: World) => "boss" | "raid" | null> = {};

/**
 * By boss module: the factor on a player's own damage from an aura the module put on him (Festergut's Gastric Bloat 72219, MOD_DAMAGE_PERCENT_DONE
 * 79 of 10 a stack on every school). The module's auras have no record in the runner's store, so its aura readers do not see them; spells/cast.ts
 * strike and spells/melee.ts's swing multiply by it, before the threat.
 */
export type DoneHook = (unit: Unit) => number;
export const doneHooks: Record<string, DoneHook> = {};
