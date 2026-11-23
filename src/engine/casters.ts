// The bots that cast through the spell runner (stage S1c, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md
// "In the fight"): a player of the raid whose class and role have a kit (character/specs.ts KITS) and a rotation
// (rotations.ts) is enabled at the scenario's start; S1's is the Fire Mage (mage:ranged). Its decider is the rotation's
// decide() over its view (spells/view.ts). Where it stands and what it attacks stay the director's and bots.ts's (the
// playbook's spots, the kill order): bots.ts writes its aim every step (setAim), the target or why it holds. The human's
// character (unit.ai.controlled) is never enabled; every other bot fights by MODELS.
//
// Not built (S2 on): bots.ts's interrupts and crowd controls stay outside the runner (no GCD, no cost); they end the
// runner's cast under way, as a new cast does (Unit::SetCurrentCastedSpell U l.3911–3912). Facing and line of sight are
// not checked, as in the runner.

import type { Unit, World } from "./types.ts";
import { emit, inWorld } from "./world.ts";
import { enableCaster, type Decider } from "./spells/runner.ts";
import { casterView } from "./spells/view.ts";
import { decide, type Decision, type Hold, type ResolvedRotation } from "./rotation.ts";
import { ROTATIONS } from "./rotations.ts";

/** What a caster bot aims at this step, or why it holds (written by bots.ts). */
export type Aim = { target: number } | { hold: Hold };
export const setAim = (unit: Unit, aim: Aim): void => { unit.ai.aim = aim; };
export const aimOf = (unit: Unit): Aim => (unit.ai.aim as Aim | undefined) ?? { hold: "fight" };

/** Enables every bot whose class and role have a rotation (runner.ts enableCaster checks its kit) and gives it its own copy. */
export function enableCasters(world: World, rotations: Readonly<Record<string, ResolvedRotation>> = ROTATIONS): void {
  for (const unit of inWorld(world)) {
    if (unit.kind !== "player" || unit.ai.controlled || !unit.cls || !unit.role) continue;
    const rotation = rotations[`${unit.cls}:${unit.role}`];
    if (!rotation) continue;
    enableCaster(unit, world.time);
    unit.ai.rotation = structuredClone(rotation);
    setAim(unit, { hold: "fight" });
  }
}

/**
 * bots.ts's threat share for damage dealers (MODELS, "mod-playerbots' threat strategy"), kept for parity with the other
 * bots; an open point for the owner. mod-playerbots' own is 80 % (PB Ai/Base/Strategy/ThreatStrategy.cpp l.32–34; PB
 * Ai/Base/Value/ThreatValues.cpp l.35–82: botThreat × 100 / maxThreat).
 */
const THREAT_SHARE = 0.9;
/** Its threat on the target is above the share of the tank's who holds it. */
function overThreat(world: World, unit: Unit, target: Unit): boolean {
  const holder = target.target === null ? undefined : world.units[target.target];
  if (holder?.role !== "tank" || holder === unit) return false;
  return (target.threat[unit.id] ?? 0) > THREAT_SHARE * (target.threat[holder.id] ?? 0);
}

/** The runner's decider for an enabled bot: its hold, else its rotation's decision over its view; each noted in the stream. */
export const casterDecider: Decider = (world, unit, at) => {
  const rotation = unit.ai.rotation as ResolvedRotation | undefined;
  if (!rotation) return null;
  const aim = aimOf(unit);
  const target = "target" in aim ? world.units[aim.target] : undefined;
  const hold: Hold | undefined = "hold" in aim ? aim.hold : target && overThreat(world, unit, target) ? "threat" : undefined;
  if (hold) { note(world, unit, at, { entry: null, intent: null, above: [] }, hold); return null; }
  const decision = decide(casterView(world, unit, target ? target.id : null, at, rotation.spells), rotation);
  note(world, unit, at, decision);
  return decision.intent;
};

/** One decision event per cast; while it waits, one when the entries' reasons (not their values) change. */
function note(world: World, unit: Unit, at: number, d: Decision, hold?: Hold): void {
  const key = JSON.stringify([d.entry, hold ?? null, d.above.map((a) => [a.entry, "off" in a ? "off" : "refused" in a ? a.refused : a.cond])]);
  if (!d.intent && unit.ai.lastDecision === key) return;
  unit.ai.lastDecision = d.intent ? null : key;
  emit(world, { e: "decision", unit: unit.id, at, entry: d.entry, ...(d.intent ? { spell: d.intent.spell, target: d.intent.target } : {}), ...(hold ? { hold } : {}), above: d.above });
}
