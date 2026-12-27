// The playbook's cast rules (S6c1's Divine Sacrifice, S7c1's Power Infusion and Pain Suppression): the firing they share, taken from
// divineSacrifice.ts unchanged (S7c1 Task 7). A rule fires once per attempt when its moment holds (heroism.ts's: the difficulty, the stage,
// the boss's health at or below); its caster's request goes to the runner at his next decision, before it (requestCast `first`, the
// trigger's priority above the rotation's); refused there it is dropped, and the rule asks again at a later step while none is pending,
// until the caster's cast has launched (its runner log, from the first ask on): only then is it spent.

import type { Mechanic } from "./playbook.ts";
import type { RunState, Unit, World } from "./types.ts";
import { isHeroic } from "./types.ts";
import { inWorld } from "./world.ts";
import { casterState } from "./spells/state.ts";
import { requestCast } from "./spells/runner.ts";
import type { Intent } from "./spells/castable.ts";
import { mechanicHolds } from "./builtin.ts";

/** Where a rule kind keeps its spent and asked moments in RunState. */
export interface RuleKeys { spent: "divineSacrifice" | "priestRules" | "raidHeroism"; asked: "divineSacrificeAsked" | "priestRulesAsked" | "raidHeroismAsked" }

/** The rule's moment (heroism.ts heroismRules's conditions): its difficulty, its stage, the boss's health at or below its percent. */
export function ruleMomentHolds(world: World, rule: Mechanic, boss: Unit): boolean {
  const run = world.run!;
  if (rule.difficulty && (rule.difficulty === "heroic") !== isHeroic(world)) return false;
  if (rule.stage !== undefined && run.stage !== rule.stage) return false;
  if (rule.health !== undefined && boss.hp * 100 > rule.health * boss.maxHp) return false;
  return mechanicHolds(world, rule, boss, boss);
}

/**
 * Whether the rule is spent this attempt: recorded as spent, or a unit of its slots logged a launch of `spell` at or after the rule's
 * first ask (its runner log); that launch's ms is then recorded.
 */
export function ruleSpent(world: World, rule: Mechanic, spell: number, keys: RuleKeys): boolean {
  const run: RunState = world.run!;
  if (run[keys.spent]?.[rule.id] !== undefined) return true;
  const asked = run[keys.asked]?.[rule.id];
  if (asked === undefined) return false;
  const launch = inWorld(world).flatMap((u) => (rule.slots.includes(run.slotOf[u.id] ?? "") ? casterState(u)?.log ?? [] : []))
    .find((l) => l.spell === spell && l.launched >= asked);
  if (!launch) return false;
  (run[keys.spent] ??= {})[rule.id] = launch.launched;
  return true;
}

/**
 * The caster's request for the rule's cast at his next decision (CasterState.readyAt: the end of his GCD or cast), before it (requestCast
 * `first`): one pending request of the spell at most; the rule's first ask recorded once.
 */
export function askRuleCast(world: World, rule: Mechanic, caster: Unit, intent: Intent, keys: RuleKeys): void {
  const state = casterState(caster)!;
  if (!state.requests.some((r) => r.kind === "cast" && r.intent.spell === intent.spell))
    requestCast(caster, intent, Math.max(world.time, state.readyAt), { first: true });
  (world.run![keys.asked] ??= {})[rule.id] ??= world.time;
}
