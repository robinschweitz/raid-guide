// The combo trainer's advisor (stage T1, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The advisor"): what the class's
// rotation would cast for the human's character, by the bots' own decision (casters.ts rotationDecision) over the same data
// (server/rotations, rotations.ts), with the human's aim. Pure: it reads the world and writes nothing; the coach (coach.ts) keeps
// its answer and the HUD draws it. One truth: no rule here that the bots do not follow, except the human's aim (ours, humanAim).

import type { Unit, World } from "./types.ts";
import { bossOf } from "./bosses/index.ts";
import { hasAura } from "./combat.ts";
import { isAttackable } from "./units.ts";
import { casterState } from "./spells/state.ts";
import { holdsControl } from "./spells/mods.ts";
import { entryFits, playbookJudgement, rotationDecision, type Aim } from "./casters.ts";
import type { Intent } from "./spells/castable.ts";
import type { AdvisedCast } from "./stream.ts";
import { withJudgement, type Decision, type Hold, type ResolvedRotation } from "./rotation.ts";
import { ROTATIONS } from "./rotations.ts";
import { specKeyOf } from "./character/specs.ts";

/** The human's own copy of his spec's rotation (unit.ai.advisor): never unit.ai.rotation, which the runner would cast (casters.ts decideFor). */
export interface Advisor { rotation: ResolvedRotation }
export const advisorOf = (unit: Unit): Advisor | undefined => unit.ai.advisor as Advisor | undefined;

/** Gives a controlled unit whose spec has a rotation its advisor, with the playbook's judgement for his name (as enableCasters does for bots). */
export function enableAdvisor(world: World, unit: Unit, rotations: Readonly<Record<string, ResolvedRotation>> = ROTATIONS): void {
  if (!unit.ai.controlled) return;
  const rotation = rotations[specKeyOf(unit)];
  if (!rotation) return;
  unit.ai.advisor = { rotation: structuredClone(withJudgement(rotation, playbookJudgement(world, unit))) } satisfies Advisor;
}

/**
 * The human's aim (ours; bots.ts's kill order is the bots', a human picks his own target):
 * - charmed, or incapacitated, by the tests bots.ts uses for its runner units: the fight module's charms (bots.ts charmed), a held
 *   control (mods.ts holdsControl: a stun, confuse or fear; charmed runners Task 8) or the module's incapacitating auras;
 * - before combat, only the puller opens [Fable, 7 Dec 2026, correction 1]: in a lab (BossModule.lab) whoever has an enemy selected,
 *   in a boss run the playbook's pulling slot (the puller's slot, scenario.ts run.puller); everyone else and every healer holds `pull`;
 * - a healer in combat heals (bots.ts's `{ heal: true }`); anyone else aims at his selection when it is a living enemy, else holds `target`.
 */
export function humanAim(world: World, unit: Unit): Aim {
  if (!world.boss) throw new Error(`${unit.name}: no advice without a fight module (world.boss unset)`);
  const module = bossOf(world.boss);
  if (module.charms.some((spell) => hasAura(unit, spell))) return { hold: "charmed" };
  if (holdsControl(unit) || module.incapacitating.some((spell) => hasAura(unit, spell))) return { hold: "incapacitated" };
  const selected = unit.target === null ? undefined : world.units[unit.target];
  const enemy = selected && selected.alive && isAttackable(world, selected) ? selected : undefined;
  if (world.combatStart === null) {
    const run = world.run;
    const slot = run?.slotOf[unit.id] ?? null;
    const pulls = module.lab === true || (run !== undefined && run.puller !== null && slot !== null && slot === (run.slotOf[run.puller] ?? null));
    if (!pulls || unit.role === "healer") return { hold: "pull" };
  } else if (unit.role === "healer") return { heal: true };
  return enemy ? { target: enemy.id } : { hold: "target" };
}

/** Whether a cast or a GCD holds the caster at `at`, and the moment he is free (the latest of the cast's end and every running GCD). */
export function lockOf(unit: Unit, at: number): { locked: boolean; free: number } {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} has no caster state: no advice without the runner`);
  let free = at;
  if (state.casting) free = Math.max(free, state.casting.ends);
  for (const end of Object.values(state.gcd)) free = Math.max(free, end);
  return { locked: free > at, free };
}

/**
 * The advice at `at`. `now`: the bots' decision now (free: their full ask; locked: their off-GCD ask, kept only when it casts). `next`
 * (locked only): the same rotation over the same views with the castability asked when he is free and his cast under way taken as
 * finished; its conditions are read at `at` [ours, I: near a threshold the choice may change by then; exact again once free].
 * `hold`: why there is none.
 */
export interface Advice { at: number; locked: boolean; hold?: Hold; now: Decision | null; next: Decision | null }

export function adviceFor(world: World, unit: Unit, at: number, rotation: ResolvedRotation | undefined = advisorOf(unit)?.rotation): Advice {
  if (!rotation) throw new Error(`${unit.name} has no advisor (advice.ts enableAdvisor)`);
  const aim = humanAim(world, unit);
  const { locked, free } = lockOf(unit, at);
  const now = rotationDecision(world, unit, rotation, aim, at, { duringGcd: locked });
  if ("hold" in now) return { at, locked, hold: now.hold, now: null, next: null };
  const ahead = locked ? rotationDecision(world, unit, rotation, aim, at, { duringGcd: false, askAt: free, ignoreOwnCast: true }) : null;
  return {
    at, locked,
    now: locked ? (now.decision?.intent ? now.decision : null) : now.decision,
    next: ahead && "decision" in ahead ? ahead.decision : null,
  };
}

/** The advice that goes into the stream with a client's cast (runner.ts spellRunner's advise, T2). */
export interface CastAdvice { advised: AdvisedCast; fit?: boolean }

/**
 * The advice at a client cast's exact ms, asked before the cast begins (combo trainer T2, spec "The review" 1): the bots' decision there,
 * the advice's `now` (free: their full ask; under the GCD: their off-GCD ask), never `next` [Fable, 7 Dec 2026, T2 plan Q4]; or its hold.
 * A healer's cast also gets `fit` [ours; Fable, 7 Dec 2026, Q3 and T2 plan Q5]: he cast the advised spell and its entry's conditions also
 * hold over the view of his target. Null for a unit without an advisor. Pure.
 */
export function clientCastAdvice(world: World, unit: Unit, intent: Intent, at: number): CastAdvice | null {
  const advisor = advisorOf(unit);
  if (!advisor) return null;
  const advice = adviceFor(world, unit, at, advisor.rotation);
  const now = advice.now;
  const advised: AdvisedCast = advice.hold ? { entry: null, hold: advice.hold }
    : now?.entry && now.intent ? { entry: now.entry, spell: now.intent.spell, target: now.intent.target } : { entry: null };
  if (unit.role !== "healer") return { advised };
  const fit = advised.entry !== null && advised.spell === intent.spell && entryFits(world, unit, advisor.rotation, advised.entry, intent.target, at);
  return { advised, fit };
}
