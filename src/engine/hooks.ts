// The boss modules' hooks into the engine's own rules, by boss id (World.boss). The registry
// (bosses/index.ts) fills the table and combat.ts reads it. It is a table rather than an import of
// the registry, because the registry imports the scripts and they import combat.ts.

import type { Unit, World } from "./types.ts";

/**
 * CreatureAI::DamageTaken (Unit::DealDamage, after mitigation): the damage that lands on `unit`
 * from `source`. The module may lower it or act on it (Deathwhisper's Mana Barrier breaks).
 */
export type DamageHook = (world: World, source: Unit, unit: Unit, amount: number) => number;

export const damageHooks: Record<string, DamageHook> = {};
