// The bots' bodies: they walk to the director's order, step out of ground fire, react (Disengage), and
// fight through output models (damage, healing and threat per second). The models stand in for
// mod-playerbots' rotations; their figures are [I] until calibrated against AzerothCore runs and
// Rising Gods logs (docs/TRAINING-DESIGN.md §8, decision 10).

import type { Unit } from "./types.ts";
import { addThreat, dealDamage, hasAura, heal } from "./combat.ts";
import { MODELS, inReach } from "./models.ts";
import { angleTo, dist, offset, type Vec } from "./geometry.ts";
import { movePoint } from "./movement.ts";
import { emit, inWorld, type System } from "./world.ts";
import { MARROWGAR, stormCharges } from "./bosses/marrowgar/script.ts";
import { boss, charging } from "./director.ts";

export { MODELS } from "./models.ts";

/** Disengage (781): a leap of about 20 yd backwards. */
export const DISENGAGE = 781;
const RUN = 7;

/** A bot this close to a Coldflame patch's middle stands in it (the patch burns 3 yd around it). */
const FIRE = 3.5;

/**
 * The next point on the walk from `from` to `spot`: the spot itself, or beside the first burning
 * patch the straight line crosses when the ground there is free. A line of patches with no free
 * ground beside it is crossed straight, as a player would rather than walk its length.
 */
export function around(from: Vec, spot: Vec, patches: readonly Unit[]): Vec {
  const length = dist(from, spot);
  if (length < 0.01) return spot;
  const ux = (spot.x - from.x) / length, uy = (spot.y - from.y) / length;
  let first: { along: number; side: number; patch: Unit } | null = null;
  for (const patch of patches) {
    const rx = patch.pos.x - from.x, ry = patch.pos.y - from.y;
    const along = rx * ux + ry * uy, side = rx * -uy + ry * ux;
    if (along <= 0 || along >= length || Math.abs(side) >= FIRE || dist(patch.pos, spot) <= FIRE) continue;
    if (!first || along < first.along) first = { along, side, patch };
  }
  if (!first) return spot;
  // Pass on the side the line already leans to (the patch's middle on the other side of it).
  const sign = first.side >= 0 ? -1 : 1;
  const point = { x: first.patch.pos.x + -uy * sign * (FIRE + 1), y: first.patch.pos.y + ux * sign * (FIRE + 1) };
  return patches.some((p) => dist(p.pos, point) <= FIRE) ? spot : point;
}

/**
 * Where a bot standing in a burning patch steps out to. Like mod-playerbots' flee
 * (MovementActions.cpp BestPositionFor…ToFlee: left, right, ahead or away, radius + 1 from the
 * middle), with two differences, because our walk to the spot follows straight after:
 * - a point inside another patch is never taken, so a line of patches is left sideways rather than walked along;
 * - with a spot to reach, the point nearest the spot is taken, so the walk there does not lead back in
 *   (the module keeps its recent flee directions for 5 s for the same reason, CheckLastFlee).
 * Without a spot, the bot steps away from the middle. If every point burns, it crosses towards the spot.
 */
export function exit(from: Vec, fire: Unit, spot: Vec | null, patches: readonly Unit[]): Vec {
  const out = FIRE + 1.5;
  const away = angleTo(fire.pos, from) || fire.facing + Math.PI / 2;
  if (!spot) return offset(fire.pos, away, out);
  const ahead = angleTo(fire.pos, spot);
  const points = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2].map((turn) => offset(fire.pos, ahead + turn, out));
  points.push(offset(fire.pos, away, out));
  const clear = points.filter((p) => !patches.some((q) => dist(q.pos, p) <= FIRE));
  if (!clear.length) return points[0]!;
  return clear.reduce((best, p) => (dist(p, spot) < dist(best, spot) ? p : best));
}

export const bots: System = (world) => {
  const run = world.run, b = boss(world);
  if (!run || !b) return;
  const seconds = world.step / 1000;
  const fighting = world.combatStart !== null && !run.counting;
  const spikes = inWorld(world).filter((u) => u.kind === "spike" && u.alive);
  const charged = charging(world);
  // The burning patches: the same for every bot this step (bots only walk; none lights or ends a patch).
  const patches = inWorld(world).filter((u) => u.kind === "coldflame" && u.alive && u.ai.patch);
  for (const bot of inWorld(world)) {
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

    // The reflex the playbook allows ("avoid aoe"): out of a burning patch.
    const fire = patches.find((u) => dist(u.pos, bot.pos) <= FIRE);
    const walking = order && dist(bot.pos, order.spot) > order.leash;
    if (fire && (world.playbook?.allow ?? ["avoid aoe"]).includes("avoid aoe")) {
      if (bot.move.kind !== "point" || bot.move.id !== 2) movePoint(world, bot, exit(bot.pos, fire, walking ? order.spot : null, patches), RUN, 2);
    } else if (walking) {
      const to = around(bot.pos, order.spot, patches);
      const heading = bot.move.kind === "point" ? bot.move.to : null;
      if (!heading || dist(heading, to) > 0.5) movePoint(world, bot, to, RUN, 1);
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
    // Spikes first, the nearest in reach (mod-playerbots' "icc spike"), then the boss. A spike out of
    // reach is the playbook's to send someone to (its far-spike rule).
    const spike = bot.role === "tank" ? undefined : spikes.filter((u) => inReach(bot, u)).sort((x, y) => dist(x.pos, bot.pos) - dist(y.pos, bot.pos) || x.id - y.id)[0];
    const target: Unit = spike ?? b;
    if (!target.alive || !inReach(bot, target)) continue;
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
