import type { BossModule } from "./boss.ts";
import type { Unit, World } from "./types.ts";
import { dist } from "./geometry.ts";
import { inWorld } from "./world.ts";

/** In turn he counts those a caster's range reaches [I]: 30 yd and the hitboxes. */
const TURN_RANGE = 31;

/**
 * Units of a kind that all have to die in time (TargetRule.shared: the Lich King's Val'kyrs, each with a player in her hands), shared out
 * among the damage dealers of a role: the first of them takes the first unit, the second the next, and so on round [I]. Without it all of
 * them go at the nearest and the others fly off untouched. Melee count from the front and the ranged from the back, so that neither
 * role's odd one goes at the same unit. `u` is the bot's own share, or the kind is not shared.
 *
 * TargetRule.inTurn: the first team takes the unit that came first, the next team the second [I] (the Lich King's Vile Spirits, 25 Dec 2026:
 * each shot at the one nearest to him, and seven of ten came down with two thirds of their health).
 */
export function hisShare(world: World, module: BossModule, bot: Unit, u: Unit): boolean {
  // The playbook's kill order may say it itself (TargetOrder.share).
  const own = world.playbook?.targets?.find((t) => t.unit === u.kind && t.share !== undefined)?.share;
  if (own === "together") return true;
  const rule: { shared?: true; inTurn?: number } | undefined = own === "each" ? { shared: true } : module.targets.find((t) => t.unit === u.kind);
  if (!rule?.shared && !rule?.inTurn) return true;
  const there = inWorld(world).filter((o) => o.kind === u.kind && o.alive && !module.harmless?.(bot, o, world));
  if (there.length < 2) return true;
  const mates = inWorld(world).filter((p) => p.kind === "player" && p.alive && p.role === bot.role && !p.ai.controlled && !p.auras.some((a) => module.incapacitating.includes(a.spell)));
  const at = mates.indexOf(bot);
  if (at < 0) return true;
  if (rule.inTurn) {
    const near = there.filter((o) => dist(o.pos, bot.pos) <= TURN_RANGE);
    return near[Math.min(near.length - 1, Math.floor(at / rule.inTurn))] === u;
  }
  const turn = at % there.length;
  return there[bot.role === "melee" ? turn : there.length - 1 - turn] === u;
}
