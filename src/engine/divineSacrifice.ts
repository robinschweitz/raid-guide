// Divine Sacrifice as a playbook rule (stage S6c1, spec "S6c1": "Divine Sacrifice and Divine Guardian: a playbook rule shaped like
// Heroism's, set by the owner. With no rule there is no cast" [Fable, 5 Dec 2026, answer 5]): an engine-wide mechanic kind every boss
// module carries (raidMechanics.ts), fired by bots.ts each step. Its caster is a runner paladin (casters.ts) whose kit holds Divine
// Sacrifice 64205; the cast goes through the runner (runner.ts requestCast; castable.ts decides its cooldown, GCD and mana), and the spell
// does the rest: spell_pal_divine_sacrifice's split (PAL l.604–647) and Divine Guardian's 70940 on the raid (S6a Task 10). The model
// paladins have no Divine Sacrifice (no model numbers): a rule whose slots hold only models casts nothing. mod-playerbots' own trigger
// (TankPaladinStrategy.cpp's "divine sacrifice") is not followed: the owner sets the moment (as for Heroism). Its priority is the trigger's:
// ACTION_HIGH + 5 (l.155–161), above the rotation's defaults, so the request takes the caster's next GCD before his own decision
// (runner.ts requestCast `first`).

import type { Mechanic, Playbook } from "./playbook.ts";
import type { Unit, World } from "./types.ts";
import { incapacitated } from "./bosses/index.ts";
import { inWorld } from "./world.ts";
import { DIVINE_SACRIFICE } from "./character/providers.ts";
import { KITS, specKeyOf } from "./character/specs.ts";
import { casterState } from "./spells/state.ts";
import { canCast } from "./spells/runner.ts";
import { askRuleCast, ruleMomentHolds, ruleSpent, type RuleKeys } from "./ruleCast.ts";

const KEYS: RuleKeys = { spent: "divineSacrifice", asked: "divineSacrificeAsked" };

export const DIVINE_SACRIFICE_RULE = "divine-sacrifice";

/**
 * Throws on a divine-sacrifice rule that cannot fire as written (buildScenario): a stage the playbook lacks, a health outside 1–99. A fight
 * with magic damage was refused until 24 Dec 2026, for the split's partial resist on the paladin (CalcAbsorbResist(…, true) U l.2666, l.2357);
 * his part now ignores his resistances, as every boss's spell does at every player (absorb.ts splitDamage, docs/GAPS.md). Rising Gods' raids
 * cast it as Festergut's Pungent Blight comes.
 */
export function checkDivineSacrificeRules(book: Playbook): void {
  for (const rule of book.mechanics ?? []) {
    if (rule.kind !== DIVINE_SACRIFICE_RULE) continue;
    if (rule.stage !== undefined && !book.phases.some((p) => p.id === rule.stage)) throw new Error(`the playbook "${book.boss}": divine-sacrifice rule ${rule.id}: no stage "${rule.stage}"`);
    if (rule.health !== undefined && !(rule.health >= 1 && rule.health <= 99)) throw new Error(`the playbook "${book.boss}": divine-sacrifice rule ${rule.id}: health must be 1–99`);
  }
}

/**
 * The rule's caster: the first living runner paladin of its slots (raid order) whose kit holds Divine Sacrifice and who may cast it now or
 * once his global cooldown ends (castable.ts's "gcd": the request waits for his next decision).
 */
function casterOf(world: World, rule: Mechanic): Unit | undefined {
  const run = world.run!;
  return inWorld(world).find((u) => u.kind === "player" && u.cls === "paladin" && u.alive && !u.ai.controlled && casterState(u) !== undefined && !incapacitated(world, u)
    && rule.slots.includes(run.slotOf[u.id] ?? "") && KITS[specKeyOf(u)]?.includes(DIVINE_SACRIFICE)
    && [null, "gcd"].includes(canCast(world, u, { spell: DIVINE_SACRIFICE, target: u.id }, world.time)));
}

/**
 * The divine-sacrifice rules at this step: each fires once per attempt when the boss is engaged (world.combatStart) and its conditions
 * hold (its difficulty, its stage, the boss's health at or below its percent), as heroism.ts heroismRules. Its caster's request goes to the
 * runner at his next decision (CasterState.readyAt: the end of his GCD or cast), before that decision (requestCast `first`, the trigger's
 * priority above the rotation's); refused there it is dropped, and the rule asks again at a later step while none is pending, until the
 * caster's Divine Sacrifice has launched (its runner log, from the first ask on): only then is it spent. While no caster may cast it (a
 * cooldown, no runner paladin in its slots) it waits. The firing is ruleCast.ts's (S7c1: shared with the priest rules), in the same order:
 * spent, then the moment, then the caster, then the ask.
 */
export function divineSacrificeRules(world: World): void {
  const run = world.run;
  if (!run || world.combatStart === null) return;
  const boss = inWorld(world).find((u) => u.kind === "boss");
  if (!boss?.alive) return;
  for (const rule of world.playbook?.mechanics ?? []) {
    if (rule.kind !== DIVINE_SACRIFICE_RULE || ruleSpent(world, rule, DIVINE_SACRIFICE, KEYS) || !ruleMomentHolds(world, rule, boss)) continue;
    const caster = casterOf(world, rule);
    if (caster) askRuleCast(world, rule, caster, { spell: DIVINE_SACRIFICE, target: caster.id }, KEYS);
  }
}
