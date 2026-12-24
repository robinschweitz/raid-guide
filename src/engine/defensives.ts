// The tanks' defensive cooldowns in use (the playbook's defensive-at-power rule; the human's Death
// Knight casts the same spells from his kit). The class order of spell ids: defensiveTable.ts. A runner
// unit casts them through the runner (cooldown, aura and GCD from the spell's data) [Fable, 23 Nov 2026];
// a unit on MODELS puts on the model's aura, whose numbers are defensiveModels.ts's (combat.ts reads them:
// takenModifier, healTakenModifier, and Aura.health).

import { addAura } from "./combat.ts";
import { emit } from "./world.ts";
import type { Unit, World } from "./types.ts";
import { incapacitated } from "./bosses/index.ts";
import { auraOf, DEFENSIVES, defensiveOfAura, type Defensive } from "./defensiveTable.ts";
import { modelDefensive } from "./defensiveModels.ts";
import { casterState } from "./spells/state.ts";
import { canCast, requestCast } from "./spells/runner.ts";
import { KITS, specKeyOf } from "./character/specs.ts";

export { DEFENSIVES, DEFENSIVE_SPELLS, type Defensive } from "./defensiveTable.ts";

/** Its own defensive still running, if any (the aura's spell): a runner aura or a model's. */
export function runningDefensive(unit: Unit): number | undefined {
  return unit.auras.find((a) => a.source === unit.id && defensiveOfAura(a.spell) !== undefined)?.spell;
}

/** Gives a model unit a defensive's aura and its maximum health, the model's numbers (defensiveModels.ts; its own use). */
export function applyDefensive(world: World, unit: Unit, defensive: Defensive): void {
  const model = modelDefensive(defensive.spell);
  const spell = auraOf(defensive);
  addAura(world, unit, spell, model.duration, unit);
  if (model.health) {
    const aura = unit.auras.find((a) => a.spell === spell)!;
    if (aura.health === undefined) {
      aura.health = Math.round((unit.maxHp * model.health) / 100);
      unit.maxHp += aura.health;
      unit.hp += aura.health;
    }
  }
}

/**
 * The unit uses the first of its class's defensives it can (the class order, defensiveTable.ts): a runner unit casts it through the
 * runner (requestCast at world.time, castable.ts deciding: cooldown, GCD, power and aura are the spell's) [Fable, 23 Nov 2026]; a model
 * unit puts on the model's aura (defensiveModels.ts). Its spell, or null when none can be used. A runner unit skips a feral talent's
 * defensive its kit (specs.ts KITS) lacks (defensiveTable.ts `feral`: Survival Instincts for the Restoration Druid, Fable's decision 6,
 * 25 Nov 2026); any other class defensive its kit lacks is an error.
 */
export function useDefensive(world: World, unit: Unit): number | null {
  if (incapacitated(world, unit)) return null;
  const order = DEFENSIVES[unit.cls ?? ""] ?? [];
  if (casterState(unit)) {
    const key = specKeyOf(unit);
    const kit = KITS[key] ?? [];
    const own = order.filter((d) => !d.feral || kit.includes(d.spell));
    const missing = own.find((d) => !kit.includes(d.spell));
    if (missing) throw new Error(`${unit.name} (${key}) is on the runner, but its kit (specs.ts KITS) lacks its class defensive ${missing.spell}`);
    for (const d of own) {
      const intent = { spell: d.spell, target: unit.id };
      if (canCast(world, unit, intent, world.time) !== null) continue;
      requestCast(unit, intent, world.time);
      return d.spell;
    }
    return null;
  }
  const ready = (unit.ai.defensiveReady ??= {}) as Record<number, number>;
  const defensive = order.find((d) => world.time >= (ready[d.spell] ?? 0));
  if (!defensive) return null;
  ready[defensive.spell] = world.time + modelDefensive(defensive.spell).cooldown;
  emit(world, { e: "spell", unit: unit.id, spell: defensive.spell, target: unit.id });
  applyDefensive(world, unit, defensive);
  return defensive.spell;
}
