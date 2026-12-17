// Power Infusion and Pain Suppression as playbook rules (stage S7c1, spec "Playbook-driven cooldowns" [Fable, 6 Dec 2026, Q3]): engine-wide
// mechanic kinds every boss module carries (raidMechanics.ts), fired by bots.ts each step through ruleCast.ts. Each names its target, a
// slot or the main tank [correction 7]; its caster is a runner priest of its slots whose kit holds the spell. The priority is mod-playerbots'
// trigger's, above the rotation: "power infusion" 41 (PB Ai/Class/Priest/Strategy/GenericPriestStrategy.cpp l.64), "pain suppression on
// party" ACTION_EMERGENCY (DiscPriestStrategy.cpp l.112–118): runner.ts requestCast `first`. Without a rule no bot casts Power Infusion;
// the rotation's emergency Pain Suppression entry stays (correction 6). Once per rule per attempt; a second moment is a second rule
// [Fable, 6 Dec 2026, answer 1].

import type { Mechanic, Playbook } from "./playbook.ts";
import type { Unit, World } from "./types.ts";
import { inWorld } from "./world.ts";
import { PAIN_SUPPRESSION, POWER_INFUSION } from "./character/providers.ts";
import { KITS, specKeyOf } from "./character/specs.ts";
import { casterState } from "./spells/state.ts";
import { canCast } from "./spells/runner.ts";
import { askRuleCast, ruleMomentHolds, ruleSpent, type RuleKeys } from "./ruleCast.ts";

/** The rule kinds and their spells. */
export const PRIEST_RULES: Readonly<Record<string, number>> = { "power-infusion": POWER_INFUSION, "pain-suppression": PAIN_SUPPRESSION };
const KEYS: RuleKeys = { spent: "priestRules", asked: "priestRulesAsked" };

/**
 * Throws on a priest rule that cannot fire as written (buildScenario): a stage the playbook lacks, a health outside 1–99, no target, a target
 * that is neither mainTank nor a slot.
 */
export function checkPriestRules(book: Playbook): void {
  for (const rule of book.mechanics ?? []) {
    if (PRIEST_RULES[rule.kind] === undefined) continue;
    const where = `the playbook "${book.boss}": ${rule.kind} rule ${rule.id}`;
    if (rule.stage !== undefined && !book.phases.some((p) => p.id === rule.stage)) throw new Error(`${where}: no stage "${rule.stage}"`);
    if (rule.health !== undefined && !(rule.health >= 1 && rule.health <= 99)) throw new Error(`${where}: health must be 1–99`);
    if (rule.target === undefined) throw new Error(`${where}: no target (a slot or mainTank)`);
    if (rule.target !== "mainTank" && !book.slots.some((s) => s.id === rule.target)) throw new Error(`${where}: target "${rule.target}" is neither mainTank nor a slot`);
  }
}

/**
 * The rule's target [Fable, 6 Dec 2026, answer 2]: the living main tank, or the slot's first living player in raid order (the raid order
 * ours). A dead member is passed over to the next living one; a living one that cannot be targeted (range, a charm: ruleCaster's canCast)
 * makes the rule wait, never passing to the next member.
 */
function ruleTarget(world: World, rule: Mechanic): Unit | undefined {
  const run = world.run!;
  if (rule.target === "mainTank") { const t = run.mainTank === null ? undefined : world.units[run.mainTank]; return t?.alive ? t : undefined; }
  return inWorld(world).find((u) => u.kind === "player" && u.alive && run.slotOf[u.id] === rule.target);
}

/** The first living runner priest of the rule's slots (raid order), not the human's, whose kit holds the spell and who may cast it at the target now or after his GCD. */
function ruleCaster(world: World, rule: Mechanic, spell: number, target: Unit): Unit | undefined {
  const run = world.run!;
  return inWorld(world).find((u) => u.kind === "player" && u.cls === "priest" && u.alive && !u.ai.controlled && casterState(u) !== undefined
    && rule.slots.includes(run.slotOf[u.id] ?? "") && KITS[specKeyOf(u)]?.includes(spell)
    && [null, "gcd"].includes(canCast(world, u, { spell, target: target.id }, world.time)));
}

/** The priest rules at this step: once per rule per attempt, at its moment, through ruleCast.ts. While no target or caster qualifies it waits. */
export function priestRules(world: World): void {
  const run = world.run;
  if (!run || world.combatStart === null) return;
  const boss = inWorld(world).find((u) => u.kind === "boss");
  if (!boss?.alive) return;
  for (const rule of world.playbook?.mechanics ?? []) {
    const spell = PRIEST_RULES[rule.kind];
    if (spell === undefined || ruleSpent(world, rule, spell, KEYS) || !ruleMomentHolds(world, rule, boss)) continue;
    const target = ruleTarget(world, rule);
    const caster = target && ruleCaster(world, rule, spell, target);
    if (target && caster) askRuleCast(world, rule, caster, { spell, target: target.id }, KEYS);
  }
}
