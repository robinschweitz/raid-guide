// The channel guard [Fable, 7 Dec 2026, docs/GAPS.md, Discipline Priest]: whether a bot's plan move waits for its own channel's end
// or cuts it, by the move's kind, as mod-playerbots (PB, .pb-build/modules/mod-playerbots; line numbers of the patched checkout,
// upstream ecc4a53 reads 4 lower in MovementActions.cpp) decides: its formation moves refuse while
// GetCurrentSpell(CURRENT_CHANNELED_SPELL) holds one, its avoid-aoe and its run from a Vengeful Shade do not wait. That container holds a channel from
// Spell::prepare on, so our `preparing` state counts as well as `casting`. The cut itself is the runner's (spells/runner.ts: moving
// cancels a channel whose ChannelInterruptFlags hold AURA_INTERRUPT_FLAG_MOVE, e.g. 64901's 0x7C2C), not this module's.
// Bots only: the human's own movement is the client's. A pet's chase and follow (petAI.ts, AzerothCore's PetAI) are not plan moves:
// PB's check is on the channelling bot itself, and a pet does not wait for its owner's channel.

import type { Unit, World } from "./types.ts";
import type { StreamEvent } from "./stream.ts";
import type { Vec } from "./geometry.ts";
import { movePoint } from "./movement.ts";
import { casterState } from "./spells/state.ts";
import { emit } from "./world.ts";

/** A bot's point move, by what issues it (bots.ts). */
export type PlanMoveKind = "walk" | "avoid-aoe" | "flee" | "disengage" | "set-behind";
export const PLAN_MOVE_KINDS: readonly PlanMoveKind[] = ["walk", "avoid-aoe", "flee", "disengage", "set-behind"];

/** The table: what a channel under way does to each kind, with its PB source. */
export const CHANNEL_GUARD: Readonly<Record<PlanMoveKind, { channel: "waits" | "cuts"; source: string }>> = {
  // The walk to the director's order spot: every placement, the tank's hold walk-back, the reach and trap rules' walks. PB's
  // formation and follow moves refuse during a channel; so does its walk into reach.
  walk: { channel: "waits", source: "PB Ai/Base/Actions/MovementActions.cpp l.2263–2264 (CombatFormationMoveAction::isUseful); FollowActions.cpp l.245–246; ReachTargetActions.cpp l.24–27" },
  // The kite from a hunter (a placement's flee reaction): Lady Deathwhisper's Vengeful Shades alone use it. PB's own action for them stops the
  // bot's cast and channel before it moves (botAI->Reset: PB Bot/PlayerbotAI.cpp l.996 CastStop); until 22 Dec 2026 it waited, as PB's general
  // FleeAction does (MovementActions.cpp l.1809–1810), and a channelling bot stood until the blast killed four or five round it.
  flee: { channel: "cuts", source: "PB Ai/Raid/ICC/Action/ICCActions.cpp l.755 (IccShadeLadyDeathwhisperAction::Execute: botAI->Reset, then MoveTo)" },
  // Out of burning ground (the playbook's allowed "avoid aoe"): no channel check, so the move runs and cuts the channel.
  "avoid-aoe": { channel: "cuts", source: "PB Ai/Base/Actions/MovementActions.cpp l.1827–1835 (AvoidAoeAction::isUseful, no channel check)" },
  // Disengage is a cast: PB casts nothing new while a channel runs [Fable, 7 Dec 2026: wait, as PB]. It bites once the hunter
  // channels Volley 58434 (S8a2 Task 13): a Disengage asked for during a Volley waits for its end.
  // A melee damage dealer's step behind its target (the playbook's allowed "set behind"): SetBehindTargetAction is a
  // CombatFormationMoveAction, whose isUseful refuses during a channel.
  "set-behind": { channel: "waits", source: "PB Ai/Base/Actions/MovementActions.h l.242 (SetBehindTargetAction : CombatFormationMoveAction); MovementActions.cpp l.2263–2264" },
  disengage: { channel: "waits", source: "PB Bot/PlayerbotAI.cpp l.3448–3454 (PlayerbotAI::CanCastSpell)" },
};

/** The channel the unit has under way (preparing or casting), by spell; null without one or off the runner. */
export function channelling(unit: Unit): number | null {
  const casting = casterState(unit)?.casting;
  return casting?.channel ? casting.spell : null;
}

/**
 * Whether a move of `kind` waits for the bot's own channel now (one channelWait event per channel and kind). planMove's guard; a move
 * that is a cast (Disengage, bots.ts) asks it first, so its spell event still comes before its move.
 */
export function waitsForChannel(world: World, bot: Unit, kind: PlanMoveKind): boolean {
  const spell = channelling(bot);
  if (spell === null || CHANNEL_GUARD[kind].channel === "cuts") return false;
  const key = `${spell}:${casterState(bot)!.casting!.started}:${kind}`;
  if (bot.ai.channelWait !== key) {
    bot.ai.channelWait = key;
    emit(world, { e: "channelWait", unit: bot.id, move: kind, spell });
  }
  return true;
}

/**
 * A bot's point move through the guard (movement.ts movePoint's arguments, and its kind): false and no move while its kind waits for
 * the bot's channel (waitsForChannel), else the move, true.
 */
export function planMove(world: World, bot: Unit, kind: PlanMoveKind, to: Vec, speed: number, id: number): boolean {
  if (waitsForChannel(world, bot, kind)) return false;
  movePoint(world, bot, to, speed, id);
  return true;
}

/**
 * Every unit's waited moves of a run, from its stream (tools/healer-mana.ts): per unit name, the channelWait events by move kind
 * [Fable, 7 Dec 2026: all units, so a tank's walk-back or a positioning move held by a channel shows].
 */
export function waitedMoves(events: readonly StreamEvent[], nameOf: (unit: number) => string): Record<string, Partial<Record<PlanMoveKind, number>>> {
  const waited: Record<string, Partial<Record<PlanMoveKind, number>>> = {};
  for (const e of events) {
    if (e.e !== "channelWait") continue;
    const byKind = (waited[nameOf(e.unit)] ??= {});
    byKind[e.move] = (byKind[e.move] ?? 0) + 1;
  }
  return waited;
}

/**
 * The waited kites of a run, from its stream (tools/healer-mana.ts): per unit name, how many `flee` moves waited, and for each player
 * who died after at least one, the seconds from its last waited kite to its death. No threshold: the reader judges.
 */
export function waitedKites(events: readonly StreamEvent[], nameOf: (unit: number) => string): { waited: Record<string, number>; deathsAfter: { name: string; after: number; spell: number }[] } {
  const waited: Record<string, number> = {};
  const last = new Map<number, { t: number; spell: number }>();
  const deathsAfter: { name: string; after: number; spell: number }[] = [];
  for (const e of events) {
    if (e.e === "channelWait" && e.move === "flee") {
      waited[nameOf(e.unit)] = (waited[nameOf(e.unit)] ?? 0) + 1;
      last.set(e.unit, { t: e.t, spell: e.spell });
    } else if (e.e === "death" && last.has(e.unit)) {
      const w = last.get(e.unit)!;
      deathsAfter.push({ name: nameOf(e.unit), after: (e.t - w.t) / 1000, spell: w.spell });
    }
  }
  return { waited, deathsAfter };
}
