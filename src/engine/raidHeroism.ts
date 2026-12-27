// The raid's own Heroism (20 Dec 2026, the owner: "immer einen Schamanen für Heldentum"): a playbook without a heroism rule (heroism.ts) has one
// moment all the same, when a bot shaman of the raid casts Heroism 32182 through the runner, once per attempt (its mana, its GCD, its real
// cast). A playbook's own rule replaces it. A human shaman casts it herself, from her bar: the bots leave it to her.
//
// The moment is Rising Gods' raids' (the uwu-logs kills of tools/uwu-fetch.ts, when the raid's Heroism or Bloodlust came on, counted 20 Dec
// 2026; profile "rising-gods" only, so a run against AzerothCore's reference server keeps no rule of ours):
// - Lord Marrowgar and Deathbringer Saurfang: 3 s after the pull in the median (47 of 48 kills, 45 of them within 11 s);
// - Lady Deathwhisper: most of her 10-player and 25-player normal kills have none; of the 10 that do, 5 came 89 s or more after the pull. Here at the start
//   of phase 2, for which Wrath guides save the raid's cooldowns (her Mana Barrier is gone: Warcraft Tavern and Icy Veins, Lady Deathwhisper).

import type { Mechanic } from "./playbook.ts";
import type { World } from "./types.ts";
import { inWorld, bossUnit } from "./world.ts";
import { bossOf } from "./bosses/index.ts";
import { EXHAUSTION, HEROISM, SATED } from "./character/providers.ts";
import { KITS, specKeyOf } from "./character/specs.ts";
import { casterState } from "./spells/state.ts";
import { canCast } from "./spells/runner.ts";
import { askRuleCast, ruleSpent, type RuleKeys } from "./ruleCast.ts";

const KEYS: RuleKeys = { spent: "raidHeroism", asked: "raidHeroismAsked" };
/** ms after the pull (the logs' median). */
const AFTER_PULL = 3000;
/** The stage (PhasePlan.when) a boss's Heroism waits for; none: the pull. */
const STAGE: Readonly<Record<string, string>> = { deathwhisper: "phase-two" };

/** Whether it waits for a later stage at this boss. */
export const raidHeroismWaits = (boss: string): boolean => STAGE[boss] !== undefined;

export function raidHeroism(world: World): void {
  const run = world.run, book = world.playbook;
  if (!run || !book || world.profile !== "rising-gods" || world.combatStart === null || world.time < world.combatStart + AFTER_PULL) return;
  if (bossOf(world.boss!).lab || book.without?.includes("raid-heroism") || book.mechanics?.some((m) => m.kind === "heroism")) return;
  const stage = STAGE[book.boss];
  if (stage !== undefined && book.phases.find((p) => p.id === run.stage)?.when !== stage) return;
  const boss = bossUnit(world);
  if (!boss?.alive) return;
  const shamans = inWorld(world).filter((u) => u.kind === "player" && u.cls === "shaman" && casterState(u) !== undefined);
  if (shamans.some((u) => u.ai.controlled)) return;
  const rule: Mechanic = { id: "raid-heroism", kind: "heroism", slots: book.slots.map((s) => s.id) };
  if (ruleSpent(world, rule, HEROISM, KEYS)) return;
  const caster = shamans.find((u) => u.alive && KITS[specKeyOf(u)]!.includes(HEROISM) && !u.auras.some((a) => a.spell === EXHAUSTION || a.spell === SATED)
    && [null, "gcd"].includes(canCast(world, u, { spell: HEROISM, target: u.id }, world.time)));
  if (caster) askRuleCast(world, rule, caster, { spell: HEROISM, target: caster.id }, KEYS);
}
