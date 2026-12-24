// A raid's consumables in a run (20 Dec 2026, the owner's "Fläschchen, Essen und Tränke"; which: character/consumables.ts): the flask and the
// Well Fed aura stand from the build on every runner player, the human too, as iccBuff.ts puts the zone buff; the potions are carried items
// (spells/items.ts; the runner gives them at enableCaster), which a bot drinks by the rule below and the human from his bar.
// World.consumables switches it on (ScenarioOptions.consumables): the product's runs have it, the parity runs and the golden runs do not.
//
// AzerothCore: a flask and Fish Feast's Well Fed last 3600 s, longer than a run; what a death takes is their attributes' matter (combat.ts
// kill). One potion per fight, its cooldown (category 4, 60 s, shared by every potion) from the fight's end: spells/items.ts.
//
// The bots' rule. mod-playerbots (UsePotionsStrategy.cpp l.10–37): at critical health (below Playerbots.CriticalHealth 25 %) the healthstone,
// else the healing potion; at medium mana (below Playerbots.MediumMana 40 %) the mana potion. It knows no flask and no damage potion: those
// follow Rising Gods' logs (character/consumables.ts): the first just before the pull, the second 123 s after it.

import type { Unit, World } from "./types.ts";
import { incapacitated } from "./bosses/index.ts";
import { inWorld, type System } from "./world.ts";
import { prePullLeftOf } from "./casters.ts";
import { specKeyOf } from "./character/specs.ts";
import { consumablesOf, FISH_FEAST, POTION_ITEM } from "./character/consumables.ts";
import { applyAura } from "./spells/auras.ts";
import { carriedItem, POWER, spellInfo } from "./spells/data.ts";
import { itemCount, potionHeld } from "./spells/items.ts";
import { casterState } from "./spells/state.ts";
import { requestCast } from "./spells/runner.ts";
import { unitRng } from "./rng.ts";

/** The first potion's ms before the pull, and the second's after it (the logs' medians, 0.9 s and 123 s; character/consumables.ts). */
const BEFORE_PULL = 1000, SECOND_POTION = 123000;
/** Playerbots.CriticalHealth and MediumMana (playerbots.conf.dist l.445, l.450), percent. */
const CRITICAL_HEALTH = 25, MEDIUM_MANA = 40;
/** The Fel Healthstone every player carries (specs.ts RAID_CARRY). */
const HEALTHSTONE = 36892;

/** The flask and the food on every runner player. */
export function applyConsumables(world: World, at: number): void {
  if (!world.consumables) return;
  for (const unit of world.units) {
    if (unit.kind !== "player" || !casterState(unit)) continue;
    for (const spell of [consumablesOf(specKeyOf(unit)).flask, FISH_FEAST]) applyAura(world, unit, unit, spellInfo(spell), at, unitRng(world, unit));
  }
}

/** Uses a carried item now, or at the end of the cast under way (an item is no GCD spell); false when it is spent, on cooldown or held. */
function use(world: World, unit: Unit, entry: number): boolean {
  const state = casterState(unit)!, spell = carriedItem(entry).use!.spell;
  if (itemCount(unit, entry) < 1 || (state.cooldowns[spell] ?? 0) > world.time || potionHeld(unit, spell)) return false;
  if (!state.requests.some((r) => r.kind === "cast" && r.intent.spell === spell))
    requestCast(unit, { spell, target: unit.id }, state.casting ? Math.max(world.time, state.readyAt) : world.time, { first: true });
  return true;
}

/** The bots' potions and healthstones at this step. */
export const drinkPotions: System = (world) => {
  if (!world.consumables) return;
  const before = prePullLeftOf(world, world.time), since = world.combatStart === null ? null : world.time - world.combatStart;
  if (before === undefined && since === null) return;
  for (const unit of inWorld(world)) {
    const state = unit.kind === "player" && unit.alive && !unit.ai.controlled && !incapacitated(world, unit) ? casterState(unit) : undefined;
    if (!state) continue;
    const c = consumablesOf(specKeyOf(unit));
    if (since === null) {
      if (c.before !== undefined && before! <= BEFORE_PULL) use(world, unit, c.before);
      continue;
    }
    if (unit.hp * 100 < CRITICAL_HEALTH * unit.maxHp) { if (use(world, unit, HEALTHSTONE) || use(world, unit, POTION_ITEM.runicHealing)) continue; }
    if (c.mana && state.powerType === POWER.MANA && (unit.power ?? 0) * 100 < MEDIUM_MANA * (unit.maxPower ?? 0)) use(world, unit, POTION_ITEM.runicMana);
    else if (c.fight !== undefined && since >= SECOND_POTION) use(world, unit, c.fight);
  }
};
