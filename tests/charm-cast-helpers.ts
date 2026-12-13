// A charmed runner's table spell cast through the runner at a raid player (charmed runners Task 11): Marrowgar 10N 20 s in, the module's
// charms set to Dominate Mind, the charm's start as bots.ts does it (CastStop, AttackStop, the decider held), then the run without the bots
// system (whose charmed stand-in would cancel the cast; Task 12 replaces it) and Marrowgar's hazards, so only the runner acts on the request.
import { charmWorld } from "./charm-helpers.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { cancelCast } from "../src/engine/spells/cast.ts";
import { stopAttack } from "../src/engine/spells/swing.ts";
import { setAim } from "../src/engine/casters.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { bots } from "../src/engine/bots.ts";
import { run } from "../src/engine/world.ts";
import { marrowgarHazards } from "../src/engine/bosses/marrowgar/script.ts";
import type { Unit, World } from "./charm-helpers.ts";

/** `quiet`: every other runner's decider held too, so no cure or plan move of theirs comes between (the bots system is off already). */
export function charmedCaster(name: string, victimName: string, gap = 10, opts: { quiet?: boolean } = {}) {
  const { world, systems, unit, boss } = charmWorld();
  const me = unit(name), victim = unit(victimName);
  applyDominateMind(world, boss, me);
  const state = casterState(me)!;
  if (state.casting) cancelCast(world, me, world.time);
  stopAttack(me);
  setAim(me, { hold: "charmed" });
  if (opts.quiet) for (const u of world.present.map((id) => world.units[id]!)) if (u !== me && u.kind === "player" && casterState(u)) setAim(u, { hold: "busy" });
  state.cooldowns = {};
  state.gcd = {};
  victim.pos = { x: me.pos.x + gap + me.combatReach + victim.combatReach, y: me.pos.y };
  if (me.z !== undefined) victim.z = me.z; else delete victim.z;
  // Nor Marrowgar's hazards: a Coldflame line or a spike on the moved victim would end the cast for a reason the test is not about (a
  // change of his random draws moves them; 12 Dec 2026, his weapon roll put a Coldflame on Stalorent here).
  const without = systems.filter((s) => s !== bots && s !== marrowgarHazards);
  const cast = (spell: number, target: Unit = victim, ms = 4000): number => {
    const from = world.events.length;
    requestCast(me, { spell, target: target.id }, world.time);
    run(world, ms, without);
    return from;
  };
  return { world, systems, me, victim, boss, state, cast, unit, run: (ms: number) => run(world, ms, without) };
}
export type { Unit, World };
