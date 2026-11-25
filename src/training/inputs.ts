// The human's inputs for its character, each used in the step it falls in (main.ts beforeStep), so a run stays seed plus inputs
// (stage S2c2 Task 4). A bar press, Tab and Escape go through the client's own handling (src/engine/clientInput.ts, from
// Wow.exe), then to AzerothCore's handlers (spells/spellQueue.ts). Pure, without the page.

import type { Unit, World } from "../engine/types.ts";
import { inWorld } from "../engine/world.ts";
import { isAttackable } from "../engine/units.ts";
import { dist } from "../engine/geometry.ts";
import { clientEscape, clientPress, clientTarget } from "../engine/clientInput.ts";
import { ACTION_BAR, clientError } from "./actionBar.ts";

/** A bar button pressed (1-based: keys 1–12, the second row by click), Tab, or Escape. */
export type Input = { kind: "action"; n: number } | { kind: "tab" } | { kind: "escape" };

/**
 * The step's inputs of `me`, in the order they came; returns the GlobalStrings keys of the client's own refusals (the HUD's
 * error line; the server's come as castFailed events). Under a charm of the boss (`charms`, BossModule.charms: Dominate Mind)
 * the character is not the player's: every input is dropped (bots.ts fights with it).
 */
export function applyInputs(world: World, me: Unit, inputs: readonly Input[], charms: readonly number[]): string[] {
  if (charms.some((spell) => me.auras.some((a) => a.spell === spell))) return [];
  const errors: string[] = [];
  for (const input of inputs) {
    if (input.kind === "tab") {
      const next = nearestEnemy(world, me);
      if (next) clientTarget(world, me, next.id, world.time);
      continue;
    }
    if (input.kind === "escape") { clientEscape(world, me, world.time); continue; }
    const spell = ACTION_BAR[input.n - 1];
    if (spell === undefined) throw new Error(`the action bar has no button ${input.n}`);
    // The cast's target is the selection (CastSpellByID's default unit, the target); without one the server refuses a unit spell.
    const result = clientPress(world, me, { spell, target: me.target ?? -1 }, world.time);
    if (!result.sent && "refused" in result) errors.push(clientError(result.refused));
  }
  return errors;
}

/**
 * Tab (TARGETNEARESTENEMY, WTF\defaultbindings.wtf l.81): the nearest living enemy that is not the current target, else the
 * current one. Our own simplification of the client's (its cone and its cycle are not traced from Wow.exe).
 */
function nearestEnemy(world: World, me: Unit): Unit | undefined {
  const enemies = inWorld(world).filter((u) => u.alive && isAttackable(world, u)).sort((a, b) => dist(a.pos, me.pos) - dist(b.pos, me.pos) || a.id - b.id);
  return enemies.find((u) => u.id !== me.target) ?? enemies[0];
}
