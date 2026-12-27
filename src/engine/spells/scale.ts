// A player's object scale held in the fight (charmed runners Task 6): Dominate Mind's scale aura 73261 (+100 %, DW l.651–655).
// - HandleAuraModScale (SAE l.2921–2927) → Unit::RecalculateObjectScale (U l.12828–12834): the native scale (a player's 1, Unit.h l.1994;
//   a form's display scale is not built: the charm takes every form first, U l.14487–14488) + CalculatePct(1, the MOD_SCALE 61 and
//   MOD_SCALE_2 sums), at least 0.1 for a player;
// - Player::SetObjectScale (Player.h l.1100–1105): UNIT_FIELD_BOUNDINGRADIUS = scale × DEFAULT_WORLD_OBJECT_SIZE 0.389 and
//   UNIT_FIELD_COMBATREACH = scale × DEFAULT_COMBAT_REACH 1.5 (ObjectDefines.h l.44–45): the reaches every range reads (Unit.combatReach,
//   the object size) and the boundary radius of the swing's facing test (swing.ts withinBoundaryRadius).
// A hunter pet's (the Beast Mastery Hunter's Bestial Wrath 19574, MOD_SCALE +50; 17 Dec 2026): its native scale (Pet::GetNativeObjectScale
// PET l.2502–2551, characters.json pets' `scale`) + CalculatePct(1, the sums), at least 0.01 (U l.12832); Creature::SetObjectScale (CR
// l.3591–3606) makes a pet's UNIT_FIELD_COMBATREACH DEFAULT_COMBAT_REACH 1.5 times it and its UNIT_FIELD_BOUNDINGRADIUS 1.0 times it
// (ownBoundingRadius, 20 Dec 2026). Every other Pet and guardian the same (Heroism's 32182 on a Felhunter or the Spirit Wolves, 19 Dec 2026): its native scale
// is its model's DisplayScale (Creature::GetNativeObjectScale CR l.3586–3589, InitEntry l.539), its reach a Pet's 1.5 or a guardian's
// creature_model_info.CombatReach (DEFAULT_WORLD_OBJECT_SIZE without one) times the scale. Another creature's scale aura is an error.

import type { Aura, Unit, World } from "../types.ts";
import { AURA_EFFECTS, petDataOf, recordOf } from "./data.ts";
import { AURA } from "./mods.ts";
import { auraHooks } from "./hooks.ts";
import { summonCreatureOf, summonStateOf } from "./summonData.ts";

const f = Math.fround;
/** SPELL_AURA_MOD_SCALE_2 (SpellAuraDefines.h l.302). */
const MOD_SCALE_2 = 239;
/** DEFAULT_WORLD_OBJECT_SIZE, DEFAULT_COMBAT_REACH (ObjectDefines.h l.44–45). */
export const DEFAULT_WORLD_OBJECT_SIZE = f(0.388999998569489), DEFAULT_COMBAT_REACH = f(1.5);

const scaleEffects = (a: Aura) => (recordOf(a.spell)?.effects ?? []).filter((e) => AURA_EFFECTS.has(e.effect) && (e.aura === AURA.MOD_SCALE || e.aura === MOD_SCALE_2));

/** What a held aura of the spell runner adds to the size, in percent. */
export function scalePercent(a: Aura): number {
  let pct = 0;
  for (const e of scaleEffects(a)) pct += a.amounts?.[e.i] ?? 0;
  return pct;
}

/** RecalculateObjectScale's scale of a player (U l.12828–12834): 1 + the held MOD_SCALE amounts in percent, at least 0.1. */
export function playerScale(unit: Unit): number {
  let pct = 0;
  for (const a of unit.auras) pct += scalePercent(a);
  const scale = f(1 + f(pct / 100));
  return scale > f(0.1) ? scale : f(0.1);
}

/** RecalculateObjectScale's scale of a pet or guardian (U l.12828–12834): its native scale + the held MOD_SCALE amounts in percent, at least 0.01. */
export function petScale(unit: Unit, native: number): number {
  let pct = 0;
  for (const a of unit.auras) pct += scalePercent(a);
  const scale = f(native + f(pct / 100));
  return scale > f(0.01) ? scale : f(0.01);
}

/** A player's UNIT_FIELD_BOUNDINGRADIUS (Player::SetObjectScale, Player.h l.1103). */
export const playerBoundingRadius = (unit: Unit): number => f(playerScale(unit) * DEFAULT_WORLD_OBJECT_SIZE);

/**
 * UNIT_FIELD_BOUNDINGRADIUS of a player or a player's creature, null for a fight's own creature (melee.ts creatureOf): a player's as above; a
 * Pet's 1.0 × its scale, a guardian's and a totem's creature_model_info.BoundingRadius × theirs (Creature::SetObjectScale, Creature.cpp
 * l.3591–3608: `(IsPet() ? 1.0f : minfo->bounding_radius) * scale`). The Shadowfiend, the treants and the wolves stood in a boss's cone
 * (Deathwhisper's, 20 Dec 2026).
 */
export function ownBoundingRadius(unit: Unit): number | null {
  if (unit.kind === "player") return playerBoundingRadius(unit);
  if (unit.kind === "pet" && typeof unit.ai.petKind === "string") {
    const data = petDataOf(unit.ai.petKind);
    if (data.scale === undefined) throw new Error(`${unit.name}: ${unit.ai.petKind} without a native scale (run node tools/character-data.ts)`);
    return f((data.guardian ? f(summonCreatureOf(data.entry!).boundingRadius) : 1) * petScale(unit, data.scale));
  }
  const summon = summonStateOf(unit);
  if (!summon) return null;
  const creature = summonCreatureOf(summon.entry);
  return f(f(creature.boundingRadius) * f(creature.scale));
}

/** A runner aura with a scale effect came or went: the player's combat reach follows (Player::SetObjectScale, Player.h l.1104). */
function scaleChanged(_world: World, unit: Unit, aura: Aura): void {
  if (!scaleEffects(aura).length) return;
  if (unit.kind === "pet" && typeof unit.ai.petKind === "string") {
    const { scale: native, combatReach } = petDataOf(unit.ai.petKind);
    if (native === undefined) throw new Error(`${unit.name}: ${unit.ai.petKind} without a native scale (run node tools/character-data.ts)`);
    // The data's combat reach is the model's (a Pet's DEFAULT_COMBAT_REACH, else creature_model_info's) at the native scale.
    unit.combatReach = f(petScale(unit, native) * f(combatReach / native));
    return;
  }
  // [I] A boss the raid heals and buffs (Valithria under Heroism) keeps her size: nothing asks for her changed reach.
  if (unit.raidUnit) return;
  if (unit.kind !== "player") throw new Error(`${unit.name}: a scale aura ${aura.spell} on a ${unit.kind} (its model's size, Creature::GetNativeObjectScale) is not built`);
  unit.combatReach = f(playerScale(unit) * DEFAULT_COMBAT_REACH);
}

auraHooks.on(scaleChanged);
