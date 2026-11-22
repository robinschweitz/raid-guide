// The tanks' defensive cooldowns in use (the playbook's defensive-at-power rule; the human's Death
// Knight casts the same spells from his kit). The table and its effects: defensiveTable.ts; combat.ts
// reads the effects (takenModifier, healTakenModifier) and Aura.health.

import { addAura } from "./combat.ts";
import { emit } from "./world.ts";
import type { Unit, World } from "./types.ts";
import { auraOf, DEFENSIVES, defensiveOfAura, type Defensive } from "./defensiveTable.ts";

export { DEFENSIVES, DEFENSIVE_SPELLS, type Defensive } from "./defensiveTable.ts";

/** Its own defensive still running, if any (the aura's spell). */
export function runningDefensive(unit: Unit): number | undefined {
  return unit.auras.find((a) => a.source === unit.id && defensiveOfAura(a.spell) !== undefined)?.spell;
}

/** Gives a defensive's aura and its maximum health to the unit (its own cast, or the kit's). */
export function applyDefensive(world: World, unit: Unit, defensive: Defensive): void {
  const spell = auraOf(defensive);
  addAura(world, unit, spell, defensive.duration, unit);
  if (defensive.health) {
    const aura = unit.auras.find((a) => a.spell === spell)!;
    if (aura.health === undefined) {
      aura.health = Math.round((unit.maxHp * defensive.health) / 100);
      unit.maxHp += aura.health;
      unit.hp += aura.health;
    }
  }
}

/** The unit uses the first of its class's defensives that is ready: its spell, or null when none is. */
export function useDefensive(world: World, unit: Unit): number | null {
  const ready = (unit.ai.defensiveReady ??= {}) as Record<number, number>;
  const defensive = (DEFENSIVES[unit.cls ?? ""] ?? []).find((d) => world.time >= (ready[d.spell] ?? 0));
  if (!defensive) return null;
  ready[defensive.spell] = world.time + defensive.cooldown;
  emit(world, { e: "spell", unit: unit.id, spell: defensive.spell, target: unit.id });
  applyDefensive(world, unit, defensive);
  return defensive.spell;
}
