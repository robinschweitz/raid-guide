// The bots' bodies: they walk to the director's order, step out of burning ground, react to a unit
// running at them, and fight through output models (damage, healing and threat per second). The models
// stand in for mod-playerbots' rotations; their figures are [I] until calibrated against AzerothCore
// runs and Rising Gods logs (docs/TRAINING-DESIGN.md §8, decision 10). What the fight holds (its
// burning ground, its pursuits, who cannot act, what to hit before the boss, the reactions a placement
// may name) comes from the boss module (src/engine/boss.ts).

import type { Unit, World } from "./types.ts";
import type { Zone } from "./boss.ts";
import { addThreat, dealDamage, hasAura, heal, taunt } from "./combat.ts";
import { MODELS, inReach } from "./models.ts";
import { angleTo, dist, offset, type Vec } from "./geometry.ts";
import { movePoint } from "./movement.ts";
import { emit, inWorld, type System } from "./world.ts";
import { bossOf } from "./bosses/index.ts";
import { boss } from "./director.ts";
import { isAttackable } from "./units.ts";

export { MODELS } from "./models.ts";

/** The class's taunt: Taunt, Hand of Reckoning, Dark Command, Growl (30 yd, 8 s cooldown each). */
export const TAUNT: Record<string, number> = { warrior: 355, paladin: 62124, deathknight: 56222, druid: 6795 };
const TAUNT_RANGE = 30, TAUNT_COOLDOWN = 8000;

/** Disengage (781): a leap of about 20 yd backwards. */
export const DISENGAGE = 781;
const RUN = 7;

/** A bot this close to a zone's middle stands in it: half a yard beyond where it hurts. */
const inside = (zone: Zone): number => zone.radius + 0.5;

/**
 * The next point on the walk from `from` to `spot`: the spot itself, or beside the first burning
 * zone the straight line crosses when the ground there is free. A line of zones with no free
 * ground beside it is crossed straight, as a player would rather than walk its length.
 */
export function around(from: Vec, spot: Vec, zones: readonly Zone[]): Vec {
  const length = dist(from, spot);
  if (length < 0.01) return spot;
  const ux = (spot.x - from.x) / length, uy = (spot.y - from.y) / length;
  let first: { along: number; side: number; zone: Zone } | null = null;
  for (const zone of zones) {
    const rx = zone.pos.x - from.x, ry = zone.pos.y - from.y;
    const along = rx * ux + ry * uy, side = rx * -uy + ry * ux;
    if (along <= 0 || along >= length || Math.abs(side) >= inside(zone) || dist(zone.pos, spot) <= inside(zone)) continue;
    if (!first || along < first.along) first = { along, side, zone };
  }
  if (!first) return spot;
  // Pass on the side the line already leans to (the zone's middle on the other side of it).
  const sign = first.side >= 0 ? -1 : 1;
  const pass = inside(first.zone) + 1;
  const point = { x: first.zone.pos.x + -uy * sign * pass, y: first.zone.pos.y + ux * sign * pass };
  return zones.some((z) => dist(z.pos, point) <= inside(z)) ? spot : point;
}

/**
 * Where a bot standing in a burning zone steps out to. Like mod-playerbots' flee
 * (MovementActions.cpp BestPositionFor…ToFlee: left, right, ahead or away, radius + 1 from the
 * middle), with two differences, because our walk to the spot follows straight after:
 * - a point inside another zone is never taken, so a line of zones is left sideways rather than walked along;
 * - with a spot to reach, the point nearest the spot is taken, so the walk there does not lead back in
 *   (the module keeps its recent flee directions for 5 s for the same reason, CheckLastFlee).
 * Without a spot, the bot steps away from the middle. If every point burns, it crosses towards the spot.
 */
export function exit(from: Vec, fire: Zone, spot: Vec | null, zones: readonly Zone[]): Vec {
  const out = inside(fire) + 1.5;
  const away = angleTo(fire.pos, from) || fire.facing + Math.PI / 2;
  if (!spot) return offset(fire.pos, away, out);
  const ahead = angleTo(fire.pos, spot);
  const points = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2].map((turn) => offset(fire.pos, ahead + turn, out));
  points.push(offset(fire.pos, away, out));
  const clear = points.filter((p) => !zones.some((z) => dist(z.pos, p) <= inside(z)));
  if (!clear.length) return points[0]!;
  return clear.reduce((best, p) => (dist(p, spot) < dist(best, spot) ? p : best));
}

/** Disengage away from `from`: the leap backwards (its spell, then a 20 yd move at 30 yd/s). */
function disengage(world: World, bot: Unit, from: Unit): void {
  emit(world, { e: "spell", unit: bot.id, spell: DISENGAGE, target: null });
  movePoint(world, bot, offset(bot.pos, angleTo(from.pos, bot.pos), 20), 30, DISENGAGE);
}

export const bots: System = (world) => {
  const run = world.run, b = boss(world);
  if (!run || !b || !world.boss) return;
  const module = bossOf(world.boss);
  const seconds = world.step / 1000;
  const fighting = world.combatStart !== null && !run.counting;
  // The same for every bot this step (bots only walk and hit; a unit they kill stays in its pool and
  // is skipped below, as before): the kill order's candidates, the pursuits, the burning ground.
  // The kill order: the playbook's (by slot) when it names one, else the module's (by role).
  const order = world.playbook?.targets?.map((t) => ({ unit: t.unit, applies: (bot: Unit) => t.slots.includes(run.slotOf[bot.id] ?? "") }))
    ?? module.targets.map((t) => ({ unit: t.unit, applies: (bot: Unit) => bot.role !== undefined && t.roles.includes(bot.role) }));
  const pools = order.map((rule) => ({ rule, units: inWorld(world).filter((u) => u.kind === rule.unit && u.alive) }));
  const pursuits = module.pursuits(world);
  const zones = module.zones(world);
  for (const bot of inWorld(world)) {
    if (bot.kind !== "player" || !bot.alive || !bot.role || bot.ai.controlled) continue;
    if (module.incapacitating.some((spell) => hasAura(bot, spell))) continue;
    const order = run.orders[bot.id];

    // The reaction the placement names, once per pursuit at this bot (the module's ReactToCharge).
    if (order?.react !== undefined) {
      const reaction = module.reactions[order.react];
      if (!reaction) throw new Error(`boss module "${module.id}" has no reaction "${order.react}"`);
      const pursuit = pursuits.find((p) => p.target === bot.id);
      const source = pursuit && world.units[pursuit.source]!;
      if (pursuit && source && run.reacted[bot.id] !== pursuit.key && dist(source.pos, bot.pos) <= (order.reactDistance ?? 10)) {
        run.reacted[bot.id] = pursuit.key;
        disengage(world, bot, source);
        continue;
      }
    }

    // The reflex the playbook allows ("avoid aoe"): out of burning ground.
    const fire = zones.find((z) => dist(z.pos, bot.pos) <= inside(z));
    const walking = order && dist(bot.pos, order.spot) > order.leash;
    if (fire && (world.playbook?.allow ?? ["avoid aoe"]).includes("avoid aoe")) {
      if (bot.move.kind !== "point" || bot.move.id !== 2) movePoint(world, bot, exit(bot.pos, fire, walking ? order.spot : null, zones), RUN, 2);
    } else if (walking) {
      const to = around(bot.pos, order.spot, zones);
      const heading = bot.move.kind === "point" ? bot.move.to : null;
      if (!heading || dist(heading, to) > 0.5) movePoint(world, bot, to, RUN, 1);
    }

    if (!fighting) continue;
    const model = MODELS[bot.role];
    if (model.hps > 0) {
      const hurt = inWorld(world)
        .filter((u) => u.kind === "player" && u.alive && u.hp < u.maxHp && dist(u.pos, bot.pos) <= model.range)
        .sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp || x.id - y.id)[0];
      if (hurt) heal(world, bot, hurt, 0, model.hps * seconds);
      continue;
    }
    // The module's kill order before the boss: the first rule for its role with a unit in reach, the
    // nearest of them (mod-playerbots' "icc spike"). One out of reach is the playbook's to send someone
    // to (a reach rule such as far-spike).
    // A tank takes a unit of its kill order that attacks someone who is not a tank: its class taunt
    // within 30 yd, every 8 s (mod-playerbots' tank strategy, "taunt"). The boss is not one of them:
    // the main tank holds him from the pull.
    if (bot.role === "tank" && world.time >= ((bot.ai.tauntReady as number | undefined) ?? 0)) {
      const loose = pools.filter(({ rule }) => rule.applies(bot)).flatMap(({ units }) => units)
        .filter((u) => u.alive && u.target !== null && world.units[u.target]?.role !== "tank" && dist(u.pos, bot.pos) <= TAUNT_RANGE + u.combatReach + bot.combatReach)
        .sort((x, y) => dist(x.pos, bot.pos) - dist(y.pos, bot.pos) || x.id - y.id)[0];
      if (loose) {
        const spell = TAUNT[bot.cls ?? ""] ?? 355;
        emit(world, { e: "spell", unit: bot.id, spell, target: loose.id });
        taunt(world, bot, loose, spell);
        bot.ai.tauntReady = world.time + TAUNT_COOLDOWN;
      }
    }
    let chosen: Unit | undefined;
    for (const { rule, units } of pools) {
      if (!rule.applies(bot)) continue;
      chosen = units.filter((u) => inReach(bot, u)).sort((x, y) => dist(x.pos, bot.pos) - dist(y.pos, bot.pos) || x.id - y.id)[0];
      if (chosen) break;
    }
    const target: Unit = chosen ?? b;
    if (!target.alive || !inReach(bot, target)) continue;
    const amount = model.dps * seconds;
    // Damage dealers watch their threat on their target (mod-playerbots' threat strategy): never above
    // 90 % of the tank's who holds it, so the tank keeps it and they wait a moment after the pull.
    const holder = target.target === null ? undefined : world.units[target.target];
    if (bot.role !== "tank" && holder?.role === "tank") {
      const tankThreat = target.threat[holder.id] ?? 0;
      if ((target.threat[bot.id] ?? 0) + amount * model.threat > 0.9 * tankThreat) continue;
    }
    dealDamage(world, bot, target, 0, amount);
    // Threat on whatever it hits that keeps a list (ThreatMgr: every creature in combat). On the boss
    // only the main tank (the playbook's first tank slot, the raid's main-tank mark) plays for threat;
    // the off tank does not take him off it (the module's MEMBER_FLAG_MAINTANK fix).
    if (!isAttackable(world, target)) continue;
    const threatFactor = target === b && bot.role === "tank" && bot.id !== run.puller ? 1 : model.threat;
    addThreat(target, bot, amount * threatFactor);
  }
};
