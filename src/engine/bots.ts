// The bots' bodies: they walk to the director's order, step out of ground fire, react (Disengage), and
// fight through output models (damage, healing and threat per second). The models stand in for
// mod-playerbots' rotations; their figures are [I] until calibrated against AzerothCore runs and
// Rising Gods logs (docs/TRAINING-DESIGN.md §8, decision 10).

import type { Role, Unit } from "./types.ts";
import { addThreat, dealDamage, hasAura, heal, meleeRange } from "./combat.ts";
import { angleTo, dist, offset } from "./geometry.ts";
import { movePoint } from "./movement.ts";
import { emit, type System } from "./world.ts";
import { MARROWGAR, stormCharges } from "./bosses/marrowgar.ts";
import { boss, charging } from "./director.ts";

/** [I] Per role: damage and healing per second, threat factor, attack range beyond the hitboxes. */
export const MODELS: Record<Role, { dps: number; hps: number; threat: number; range: number }> = {
  tank: { dps: 2500, hps: 0, threat: 5, range: 0 },
  healer: { dps: 0, hps: 8000, threat: 0.5, range: 40 },
  melee: { dps: 5000, hps: 0, threat: 1, range: 0 },
  ranged: { dps: 5000, hps: 0, threat: 1, range: 30 },
  hunter: { dps: 5000, hps: 0, threat: 1, range: 35 },
};

/** Disengage (781): a leap of about 20 yd backwards. */
export const DISENGAGE = 781;
const RUN = 7;

const inRange = (bot: Unit, target: Unit, model: { range: number }): boolean =>
  model.range === 0 ? dist(bot.pos, target.pos) <= meleeRange(bot, target) : dist(bot.pos, target.pos) <= model.range + bot.combatReach + target.combatReach;

export const bots: System = (world) => {
  const run = world.run, b = boss(world);
  if (!run || !b) return;
  const seconds = world.step / 1000;
  const fighting = world.combatStart !== null && !run.counting;
  const spike = world.units.find((u) => u.kind === "spike" && u.alive);
  const charged = charging(world);
  for (const bot of world.units) {
    if (bot.kind !== "player" || !bot.alive || !bot.role || bot.ai.controlled) continue;
    if (hasAura(bot, MARROWGAR.spells.impaled)) continue;
    const order = run.orders[bot.id];

    // Reaction: Disengage out of the charge at it (the module's ReactToCharge).
    if (order?.react === "disengage" && charged === bot.id && run.reacted[bot.id] !== stormCharges(b) && dist(b.pos, bot.pos) <= (order.reactDistance ?? 10)) {
      run.reacted[bot.id] = stormCharges(b);
      emit(world, { e: "spell", unit: bot.id, spell: DISENGAGE, target: null });
      movePoint(world, bot, offset(bot.pos, angleTo(b.pos, bot.pos), 20), 30, DISENGAGE);
      continue;
    }

    // The reflex the playbook allows ("avoid aoe"): out of a burning patch, away from its middle.
    const fire = world.units.find((u) => u.kind === "coldflame" && u.alive && u.ai.patch && dist(u.pos, bot.pos) <= 3.5);
    if (fire && (world.playbook?.allow ?? ["avoid aoe"]).includes("avoid aoe")) {
      if (bot.move.kind !== "point" || bot.move.id !== 2) movePoint(world, bot, offset(fire.pos, angleTo(fire.pos, bot.pos) || fire.facing + Math.PI / 2, 5), RUN, 2);
    } else if (order && dist(bot.pos, order.spot) > order.leash) {
      const heading = bot.move.kind === "point" ? bot.move.to : null;
      if (!heading || dist(heading, order.spot) > 0.5) movePoint(world, bot, order.spot, RUN, 1);
    }

    if (!fighting) continue;
    const model = MODELS[bot.role];
    if (model.hps > 0) {
      const hurt = world.units
        .filter((u) => u.kind === "player" && u.alive && u.hp < u.maxHp && dist(u.pos, bot.pos) <= model.range)
        .sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp || x.id - y.id)[0];
      if (hurt) heal(world, bot, hurt, 0, model.hps * seconds);
      continue;
    }
    // Spikes first (the playbook's spike rule as mod-playerbots' "icc spike" did), then the boss.
    const target: Unit = bot.role !== "tank" && spike && inRange(bot, spike, model) ? spike : b;
    if (!target.alive || !inRange(bot, target, model)) continue;
    const amount = model.dps * seconds;
    // Damage dealers watch their threat (mod-playerbots' threat strategy): never above 90 % of the
    // tank's who has him, so the tank keeps him and they wait a moment after the pull.
    if (target === b && bot.role !== "tank" && b.target !== null && world.units[b.target]?.role === "tank") {
      const tankThreat = b.threat[b.target] ?? 0;
      if ((b.threat[bot.id] ?? 0) + amount * model.threat > 0.9 * tankThreat) continue;
    }
    dealDamage(world, bot, target, 0, amount);
    // Only the main tank (the playbook's first tank slot, the raid's main-tank mark) plays for threat;
    // the off tank does not take him off it (the module's MEMBER_FLAG_MAINTANK fix).
    const threatFactor = bot.role === "tank" && bot.id !== run.puller ? 1 : model.threat;
    if (target === b) addThreat(b, bot, amount * threatFactor);
  }
};
