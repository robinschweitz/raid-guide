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
import { isHeroic } from "./types.ts";
import { inWorld } from "./world.ts";
import { DIVINE_SACRIFICE } from "./character/providers.ts";
import { KITS } from "./character/specs.ts";
import { casterState } from "./spells/state.ts";
import { canCast, requestCast } from "./spells/runner.ts";

export const DIVINE_SACRIFICE_RULE = "divine-sacrifice";

/**
 * Throws on a divine-sacrifice rule that cannot fire as written (buildScenario): a stage the playbook lacks, a health outside 1–99; and a
 * fight whose module deals a magic school (`schools`, combat.ts moduleDamageSchools): the split's part on the paladin takes his partial
 * resist of a non-physical school (CalcAbsorbResist(…, true) U l.2666, the resist U l.2357), which needs a player's resistances: not
 * built (absorb.ts splitDamage), refused here rather than at a hit [Fable, 6 Dec 2026, Q2's fallback].
 */
export function checkDivineSacrificeRules(book: Playbook, schools: ReadonlyMap<number, number> = new Map()): void {
  for (const rule of book.mechanics ?? []) {
    if (rule.kind !== DIVINE_SACRIFICE_RULE) continue;
    if (rule.stage !== undefined && !book.phases.some((p) => p.id === rule.stage)) throw new Error(`the playbook "${book.boss}": divine-sacrifice rule ${rule.id}: no stage "${rule.stage}"`);
    if (rule.health !== undefined && !(rule.health >= 1 && rule.health <= 99)) throw new Error(`the playbook "${book.boss}": divine-sacrifice rule ${rule.id}: health must be 1–99`);
    for (const [spell, school] of schools)
      if (school & ~1) throw new Error(`the playbook "${book.boss}": divine-sacrifice rule ${rule.id}: the fight deals spell ${spell} of school ${school}; the split's partial resist of a magic school on the paladin (CalcAbsorbResist U l.2357) is not built`);
  }
}

/**
 * The rule's caster: the first living runner paladin of its slots (raid order) whose kit holds Divine Sacrifice and who may cast it now or
 * once his global cooldown ends (castable.ts's "gcd": the request waits for his next decision).
 */
function casterOf(world: World, rule: Mechanic): Unit | undefined {
  const run = world.run!;
  return inWorld(world).find((u) => u.kind === "player" && u.cls === "paladin" && u.alive && !u.ai.controlled && casterState(u) !== undefined
    && rule.slots.includes(run.slotOf[u.id] ?? "") && KITS[`${u.cls}:${u.role}`]?.includes(DIVINE_SACRIFICE)
    && [null, "gcd"].includes(canCast(world, u, { spell: DIVINE_SACRIFICE, target: u.id }, world.time)));
}

/**
 * The divine-sacrifice rules at this step: each fires once per attempt when the boss is engaged (world.combatStart) and its conditions
 * hold (its difficulty, its stage, the boss's health at or below its percent), as heroism.ts heroismRules. Its caster's request goes to the
 * runner at his next decision (CasterState.readyAt: the end of his GCD or cast), before that decision (requestCast `first`, the trigger's
 * priority above the rotation's); refused there it is dropped, and the rule asks again at a later step while none is pending, until the
 * caster's Divine Sacrifice has launched (its runner log, from the first ask on): only then is it spent. While no caster may cast it (a
 * cooldown, no runner paladin in its slots) it waits.
 */
export function divineSacrificeRules(world: World): void {
  const run = world.run;
  if (!run || world.combatStart === null) return;
  const boss = inWorld(world).find((u) => u.kind === "boss");
  if (!boss?.alive) return;
  const heroic = isHeroic(world);
  for (const rule of world.playbook?.mechanics ?? []) {
    if (rule.kind !== DIVINE_SACRIFICE_RULE || run.divineSacrifice?.[rule.id] !== undefined) continue;
    const asked = run.divineSacrificeAsked?.[rule.id];
    if (asked !== undefined) {
      const launch = inWorld(world).flatMap((u) => (rule.slots.includes(run.slotOf[u.id] ?? "") ? casterState(u)?.log ?? [] : []))
        .find((l) => l.spell === DIVINE_SACRIFICE && l.launched >= asked);
      if (launch) { (run.divineSacrifice ??= {})[rule.id] = launch.launched; continue; }
    }
    if (rule.difficulty && (rule.difficulty === "heroic") !== heroic) continue;
    if (rule.stage !== undefined && run.stage !== rule.stage) continue;
    if (rule.health !== undefined && boss.hp * 100 > rule.health * boss.maxHp) continue;
    const caster = casterOf(world, rule);
    if (!caster) continue;
    const state = casterState(caster)!;
    if (!state.requests.some((r) => r.kind === "cast" && r.intent.spell === DIVINE_SACRIFICE))
      requestCast(caster, { spell: DIVINE_SACRIFICE, target: caster.id }, Math.max(world.time, state.readyAt), { first: true });
    (run.divineSacrificeAsked ??= {})[rule.id] ??= world.time;
  }
}
