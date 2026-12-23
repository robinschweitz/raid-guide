// A resurrection by another player: SPELL_EFFECT_RESURRECT_NEW 113 (the druid's Rebirth 48477; 23 Dec 2026).
// - The cast's target is a dead raid member whose spirit was not released: Spell.dbc Targets 0x8000 TARGET_FLAG_CORPSE_ALLY and no implicit
//   target; the player himself is the hit unit (Spell::SelectEffectTypeImplicitTargets S l.2091–2096), and SpellInfo::IsAllowingDeadTarget
//   (SI l.1272–1275) lets him be dead. No player here releases his spirit, so there is no corpse object.
// - The hit (Spell::EffectResurrectNew SE l.249–277): nothing at a living player or one with a request already; else the request with the
//   caster's place, `damage` health and MiscValue mana (SendResurrectRequest).
// - The answer (WorldSession::HandleResurrectResponseOpcode, MiscHandler.cpp l.668–689): no resurrection under a PREVENT_RESURRECTION aura;
//   declined, the request goes; accepted, Player::ResurectUsingRequestData (P l.13161–13189): to the caster's place at the cast's end, alive
//   (ResurrectPlayer(0.0f, false): no sickness), the health and mana of the request up to the maxima, rage 0, energy full.
// - Not built: the orientation is the dead player's own (l.13164), as there; line of sight (S l.8349–8366), as for every target.

import type { Unit, World } from "../types.ts";
import { emit } from "../world.ts";
import type { SpellInfo } from "./data.ts";
import { preventsResurrection, reviveUnit } from "./selfRes.ts";

/** SPELL_EFFECT_RESURRECT_NEW (SharedDefines.h). */
export const RESURRECT_NEW = 113;

/** Whether the spell offers a dead player his life. */
export const isResurrection = (spell: SpellInfo): boolean => spell.effects.some((e) => e.effect === RESURRECT_NEW);

/** A dead player nobody has offered his life yet. */
export const raisable = (unit: Unit): boolean => unit.kind === "player" && !unit.alive && !unit.resRequest;

/** Spell::EffectResurrectNew at `target`: the request; false where nothing happens. */
export function requestResurrect(caster: Unit, target: Unit, spell: SpellInfo, health: number, mana: number): boolean {
  if (target.alive || target.kind !== "player" || target.resRequest) return false;
  target.resRequest = { by: caster.id, spell: spell.id, pos: { ...caster.pos }, ...(caster.z !== undefined ? { z: caster.z } : {}), health, mana };
  return true;
}

/** HandleResurrectResponseOpcode: the dead player's answer. True: he lives again. */
export function answerResurrect(world: World, unit: Unit, accept: boolean): boolean {
  const request = unit.resRequest;
  if (!request || unit.alive || preventsResurrection(unit)) return false;
  delete unit.resRequest;
  if (!accept) return false;
  unit.pos = { ...request.pos };
  if (request.z !== undefined) unit.z = request.z; else delete unit.z;
  reviveUnit(unit, request.health, request.mana);
  emit(world, { e: "resurrect", unit: unit.id, spell: request.spell, source: request.by });
  return true;
}
