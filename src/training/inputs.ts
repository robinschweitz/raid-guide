// The human's inputs for its character, each used in the step it falls in (main.ts beforeStep), so a run stays seed plus inputs
// (stage S2c2 Task 4). A bar press, a raid frame's click, Tab and Escape go through the client's own handling
// (src/engine/clientInput.ts, from Wow.exe), then to AzerothCore's handlers (spells/spellQueue.ts). Pure, without the page.

import type { Unit, World } from "../engine/types.ts";
import { inWorld } from "../engine/world.ts";
import { isAttackable } from "../engine/units.ts";
import { dist } from "../engine/geometry.ts";
import { casterState } from "../engine/spells/state.ts";
import { clientEscape, clientPress, clientSpellTargetUnit, clientTarget, clientTargetUnit, type PressResult } from "../engine/clientInput.ts";
import { clientError, type ActionBar } from "./actionBar.ts";

/**
 * A bar button pressed (1-based: keys 1–12, the second row by click), a raid frame clicked (S3c2: its member's unit), Tab, or
 * Escape.
 */
export type Input = { kind: "action"; n: number } | { kind: "target"; unit: number } | { kind: "tab" } | { kind: "escape" };

/**
 * The step's inputs of `me` with the human's bar `bar` (actionBar.ts barOf), in the order they came; returns the GlobalStrings keys
 * of the client's own refusals (the HUD's error line; the server's come as castFailed events). Under a charm of the boss (`charms`,
 * BossModule.charms: Dominate Mind) the character is not the player's: every input is dropped (bots.ts fights with it).
 * - A bar press is UseAction without a unit (FrameXML's ActionButton passes none; the Alt self-cast modifier is later [Owner]): the
 *   client takes the selection (clientPress, S3c2 Task 1 (m)).
 * - A raid frame's click is SECURE_ACTIONS.target (Interface\FrameXML\SecureTemplates.lua l.402–415, read as data 30 Nov 2026): with a
 *   spell waiting for a unit (SpellIsTargeting, 0x7fdcd0) SpellTargetUnit (l.407–408, clientSpellTargetUnit), else TargetUnit (l.412,
 *   clientTargetUnit).
 * - Targeting mode (a press waiting for a unit) shows no error.
 */
export function applyInputs(world: World, me: Unit, bar: ActionBar, inputs: readonly Input[], charms: readonly number[]): string[] {
  if (charms.some((spell) => me.auras.some((a) => a.spell === spell))) return [];
  const errors: string[] = [];
  const shown = (result: PressResult | null) => { if (result && !result.sent && "refused" in result) errors.push(clientError(result.refused)); };
  for (const input of inputs) {
    if (input.kind === "tab") {
      const next = nearestEnemy(world, me);
      if (next) clientTarget(world, me, next.id, world.time);
      continue;
    }
    if (input.kind === "escape") { clientEscape(world, me, world.time); continue; }
    if (input.kind === "target") {
      if (casterState(me)?.client.targeting != null) shown(clientSpellTargetUnit(world, me, input.unit, world.time));
      else clientTargetUnit(world, me, input.unit, world.time);
      continue;
    }
    const spell = bar.spells[input.n - 1];
    if (spell === undefined) throw new Error(`the action bar has no button ${input.n}`);
    shown(clientPress(world, me, { spell }, world.time));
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
