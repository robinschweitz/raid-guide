// The combo trainer's coach (stage T1, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The advisor"): at the end of each
// step, for every controlled unit with an advisor, the advice (advice.ts adviceFor) kept in unit.ai.advice for the HUD, and the stream's
// `advice` event when it changed. A world without a human has none: the golden runs are unchanged by construction.

import { emit, inWorld, type System } from "./world.ts";
import { adviceFor, advisorOf } from "./advice.ts";
import type { Decision } from "./rotation.ts";
import type { AdviceCast } from "./stream.ts";

const castOf = (d: Decision | null): AdviceCast | undefined =>
  d?.entry && d.intent ? { entry: d.entry, spell: d.intent.spell, target: d.intent.target } : undefined;

export const coach: System = (world) => {
  for (const unit of inWorld(world)) {
    if (!unit.ai.controlled || !advisorOf(unit)) continue;
    if (!unit.alive) { unit.ai.advice = null; continue; }
    const advice = adviceFor(world, unit, world.time);
    unit.ai.advice = advice;
    const now = castOf(advice.now), next = castOf(advice.next);
    const key = JSON.stringify([advice.locked, now ?? null, next ?? null, advice.hold ?? null]);
    if (unit.ai.adviceKey === key) continue;
    unit.ai.adviceKey = key;
    emit(world, { e: "advice", unit: unit.id, at: advice.at, locked: advice.locked, ...(now ? { now } : {}), ...(next ? { next } : {}), ...(advice.hold ? { hold: advice.hold } : {}) });
  }
};
