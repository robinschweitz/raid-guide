// The bots' output models (damage and healing per second, threat factor, attack range beyond the
// hitboxes) and the reach they give. They stand in for mod-playerbots' rotations; the figures are [I]
// until calibrated against AzerothCore runs and Rising Gods logs (docs/TRAINING-DESIGN.md §8, decision 10).

import type { Role, Unit } from "./types.ts";
import { meleeRange } from "./combat.ts";
import { dist3, type Vec } from "./geometry.ts";

/** [I] Per role: damage and healing per second, threat factor, attack range beyond the hitboxes. */
export const MODELS: Record<Role, { dps: number; hps: number; threat: number; range: number }> = {
  tank: { dps: 2500, hps: 0, threat: 5, range: 0 },
  healer: { dps: 0, hps: 8000, threat: 0.5, range: 40 },
  melee: { dps: 5000, hps: 0, threat: 1, range: 0 },
  ranged: { dps: 5000, hps: 0, threat: 1, range: 30 },
  hunter: { dps: 5000, hps: 0, threat: 1, range: 35 },
};

/**
 * [I] A charmed model's stand-in strike, damage per second by role (bots.ts; charmed runners [Fable, 6 Dec 2026, Q9]): the model's dps,
 * and for the healer an explicit figure, since a model healer deals 0 and must not strike for 0 silently. The server's charmed healer
 * casts its own damage spells (Player::UpdateCharmedAI, PlayerUpdates.cpp l.2077–2152); 1500 a second stands for that until the models
 * are calibrated.
 */
export const CHARMED_STRIKE: Record<Role, number> = { tank: 2500, healer: 1500, melee: 5000, ranged: 5000, hunter: 5000 };

/** How far from a target's middle a bot can hit it: melee range, or its range plus both hitboxes. */
export function reach(bot: Unit, target: Unit): number {
  const model = MODELS[bot.role ?? "melee"];
  return model.range === 0 ? meleeRange(bot, target) : model.range + bot.combatReach + target.combatReach;
}

/** Whether a bot standing at `from` (its own position by default, at its own height) can hit the target; 3D when both have heights. */
export const inReach = (bot: Unit, target: Unit, from: Vec = bot.pos): boolean => dist3(from, bot.z, target.pos, target.z) <= reach(bot, target);
