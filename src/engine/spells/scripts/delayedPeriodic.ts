// Unit::CastDelayedSpellWithPeriodicAmount (U l.15935–15960) for the scripts that call it: Ignite (scripts/mage.ts, MAGE l.743–756) and
// Piercing Shots (scripts/hunter.ts, HUN l.1636–1652; S8a1 Task 12). Moved here from mage.ts's Ignite unchanged.

import type { Aura, Unit, World } from "../../types.ts";
import { castTriggered, queueCast, queueTime } from "../cast.ts";
import { AURA, auraKey } from "../mods.ts";
import { casterState } from "../state.ts";

/** The munching delay of CastDelayedSpellWithPeriodicAmount (U l.15957–15959), MunchingBlizzlike.Enabled = 1 (worldserver.conf.dist l.4806). */
const MUNCHING_DELAY = 400;

/**
 * `target`'s CastDelayedSpellWithPeriodicAmount(actor, spell, `auraType` (PERIODIC_DAMAGE, or PERIODIC_HEAL for the Shaman T10 4P), amount) with effect index 0, at the proc's exact
 * ms. Its loop over the target's PERIODIC_DAMAGE effects (in the order applied, U l.15938–15947) stops at the actor's `spell` effect 0 with
 * total ticks, which adds its unticked rest now: GetOldAmount × max(total − ticks done, 0) / total in int32 (l.15945; the old amount is
 * the base points times the stacks, SetOldAmount SAE l.553). Without one the loop ends on the last effect it saw, which becomes the cast's
 * triggering aura (l.15958). TRIGGERED_FULL_MASK without NO_PERIODIC_RESET (l.15949–15950): the refresh restarts the tick timer
 * (S l.3251). On the actor itself the cast is at once; on another unit, MunchingBlizzlike: an AuraMunchingQueue event on the actor's queue
 * at CalculateQueueTime(400), the next 400 ms slot of its event clock (U l.15957–15959, EventProcessor.cpp l.164–167): procs in one slot
 * all take the rest of the same old aura; the casts run in order, and the last one's amount is the one held. The queued cast looks for the
 * triggering aura entry again when it runs (runner.ts, U l.15907–15917). The extra trigger flags (Ignite's TRIGGERED_DONT_ENTER_COMBAT)
 * change nothing the runner builds.
 */
export function castDelayedWithPeriodicAmount(world: World, target: Unit, actor: Unit, spell: number, amount: number, at: number, auraType: number = AURA.PERIODIC_DAMAGE): void {
  let trigger: Aura | null = null, triggerEffect = 0;
  search: for (const a of target.auras)
    for (const p of [a.periodic, ...(a.periodicAlso ?? [])]) {
      if (!p || (p.kind ?? AURA.PERIODIC_DAMAGE) !== auraType) continue;
      trigger = a;
      triggerEffect = p.effect;
      if (a.spell !== spell || a.source !== actor.id || p.effect !== 0 || !p.total) continue;
      amount += Math.trunc((p.old! * Math.max(p.total - (p.tick ?? 0), 0)) / p.total);
      break search;
    }
  const triggeredBy = trigger ? { triggeredBy: trigger.spell } : {};
  if (target === actor) {
    castTriggered(world, actor, target, spell, at, { amounts: { 0: amount }, ...triggeredBy, ...(trigger ? { byAura: { holder: target, held: trigger, effect: triggerEffect } } : {}) });
    return;
  }
  const state = casterState(actor);
  if (!state) throw new Error(`${actor.name}'s delayed spell ${spell} needs its event queue (enableCaster)`);
  queueCast(actor, { at: queueTime(state, MUNCHING_DELAY, at), spell, target: target.id, amounts: { 0: amount }, ...triggeredBy,
    ...(trigger ? { trigger: { holder: target.id, key: auraKey(target.id, trigger), effect: triggerEffect } } : {}) });
}
