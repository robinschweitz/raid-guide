// The damage dealers' and healers' threat drops (20 Dec 2026): a runner bot that its threat hold stops (threatHold.ts overThreat), or that its
// target already attacks, uses its class's drop. Without it a bot sat at the hold's share with its swings, shots and damage over time still
// landing, until it passed the tank and died: Lady Deathwhisper's second phase in heroic, where the tank's threat falls by 20 % a Touch of
// Insignificance and she cannot be taunted.
//
// mod-playerbots has the same drops on its "medium threat" trigger, a bot under attack (MediumThreatTrigger, PB Ai/Base/Trigger/GenericTriggers.cpp
// l.170–176): the hunter's Feign Death (GenericHunterStrategy.cpp l.71), the rogue's Vanish (GenericRogueStrategy.cpp l.114–121), the warlock's
// Soulshatter (GenericWarlockStrategy.cpp l.33–37), the priest's Fade (GenericPriestStrategy.cpp l.20), the cat's Cower (CatDruidStrategy.cpp
// l.195–199). Ours differ in the moment [I]: also at the hold, before the boss turns, as a raider does; and the rogue's Feint 48659 comes before his
// Vanish, which is kept for a boss that is on him already. The mage's are left out: Mirror Image is its rotation's, Invisibility in no kit.

import type { Unit, World } from "./types.ts";
import { KITS, specKeyOf } from "./character/specs.ts";
import { casterState } from "./spells/state.ts";
import { canCast, requestCast } from "./spells/runner.ts";
import { needsThreatDrop } from "./threatHold.ts";

/**
 * `at`: cast at the enemy or at oneself; `attacked`: only once the enemy attacks the bot; `share`: at a boss no tank can taunt back, only from
 * this share of the top tank's threat on (Fade lasts 10 s: kept for the moment she would turn, 110-130 %) [I].
 */
const DROPS: Readonly<Record<string, readonly { spell: number; at: "enemy" | "self"; attacked?: true; share?: number }[]>> = {
  hunter: [{ spell: 5384, at: "self" }],
  rogue: [{ spell: 48659, at: "enemy" }, { spell: 26889, at: "self", attacked: true }],
  warlock: [{ spell: 29858, at: "self" }],
  priest: [{ spell: 586, at: "self", share: 1.1 }],
  druid: [{ spell: 48575, at: "enemy" }],
  // Hand of Salvation on himself (the retribution and holy paladins'): −2 % of his threat a second for 10 s.
  paladin: [{ spell: 1038, at: "self" }],
};

/** The bot's threat drop on `target`, its aim, when it needs one and may cast it: requested before its next decision (runner.ts `first`). */
export function dropThreat(world: World, bot: Unit, target: Unit): void {
  const state = casterState(bot);
  if (!state || bot.role === "tank" || target.kind === "player") return;
  const attacked = target.target === bot.id;
  if (!attacked && !needsThreatDrop(world, bot, target)) return;
  const kit = KITS[specKeyOf(bot)]!;
  for (const d of DROPS[bot.cls ?? ""] ?? []) {
    if ((d.attacked && !attacked) || !kit.includes(d.spell)) continue;
    if (!attacked && d.share !== undefined && target.tauntImmune && !needsThreatDrop(world, bot, target, d.share)) continue;
    const intent = { spell: d.spell, target: d.at === "self" ? bot.id : target.id };
    if (![null, "gcd"].includes(canCast(world, bot, intent, world.time))) continue;
    if (!state.requests.some((r) => r.kind === "cast" && r.intent.spell === d.spell)) requestCast(bot, intent, Math.max(world.time, state.readyAt), { first: true });
    return;
  }
}
