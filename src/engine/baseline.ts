// The combo trainer's bot baseline (stage T2, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The review" 5): the scenario of
// the human's attempt without a human (the same seed, start, difficulty and playbook; recording.ts simulate's path without its frames), so
// the same named unit plays his slot as a bot with the same rotation, run to the attempt's end. Its output and kept-up auras, measured as
// his (review.ts), plain data for the Web Worker's message (training/baselineWorker.ts) [Fable, 7 Dec 2026, Q5]. The two runs part at his
// first different action: totals per attempt are compared, never moment by moment.
//
// The worker runs the same engine modules as the page, so the same generated data (src/generated/characters.json, imported by
// spells/data.ts and character/sheet.ts; the rotations by rotations.ts), and the playbook the page loaded comes in the request. The
// request carries the page's locale: unset or unknown is an error, never a fallback (AGENTS.md; [Fable, 7 Dec 2026]).

import { buildScenario, type Start } from "./scenario.ts";
import { fightOver, run } from "./world.ts";
import { requireWords, type Playbook } from "./playbook.ts";
import type { World } from "./types.ts";
import type { ResolvedRotation } from "./rotation.ts";
import { holdersOf, keptUpList, keptUpOf, outputOf, type KeptUpResult, type Output, type ReviewSpan } from "./review.ts";
import { requireClientLocale, type ClientLocale } from "../locale/ClientLocale.ts";
import { specKeyOf } from "./character/specs.ts";

export interface BaselineRequest {
  /** The page's locale (the review is drawn in it); required, never a fallback. */
  locale: ClientLocale;
  playbook: Playbook; seed: number; start: Start; difficulty: World["difficulty"]; profile: World["profile"]; /** The raid's consumables (scenario.ts), as the human's run. */ consumables?: boolean; unit: number; name: string; span: ReviewSpan;
}
export interface BotBaseline { name: string; output: Output; keptUp: KeptUpResult[] }
export type BaselineAnswer = { ok: true; baseline: BotBaseline } | { ok: false; error: string };

export function botBaseline(request: BaselineRequest): BotBaseline {
  const { world, systems } = buildScenario({ seed: request.seed, start: request.start, difficulty: request.difficulty, profile: request.profile, playbook: request.playbook, ...(request.consumables ? { consumables: true } : {}) });
  const bot = world.units[request.unit];
  if (!bot || bot.name !== request.name) throw new Error(`the bot baseline: unit ${request.unit} is ${bot?.name ?? "nobody"}, not ${request.name} (the same raid gives the same ids)`);
  const rotation = bot.ai.rotation as ResolvedRotation | undefined;
  if (!rotation || !bot.cls || !bot.role) throw new Error(`the bot baseline: ${bot.name} plays no rotation as a bot (casters.ts enableCasters)`);
  run(world, Math.max(0, request.span.to - world.time), systems);
  return {
    name: bot.name,
    output: outputOf(world.events, bot.id, specKeyOf(bot), request.span, fightOver(world)),
    keptUp: keptUpOf(world.events, bot.id, keptUpList(rotation), holdersOf(world.events, bot.id, world.run!.mainTank), request.span),
  };
}

/**
 * The worker's answer to one request: the page's locale required (requireClientLocale) and the playbook's words in both languages
 * (requireWords, as the page checks the playbook it loads), then the baseline; any error as its message. Pure apart from the run.
 */
export function answerBaseline(request: BaselineRequest): BaselineAnswer {
  try {
    requireClientLocale(request.locale, "The bot baseline's locale");
    requireWords(request.playbook);
    return { ok: true, baseline: botBaseline(request) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
