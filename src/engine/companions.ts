// The players' own creatures for the views: which creature a pet, guardian or totem is. The engine fights with their data alone; the views
// look their model up by the entry (training/companions.ts).

import type { Unit } from "./types.ts";
import { petDataOf } from "./spells/data.ts";
import { summonStateOf } from "./spells/summonData.ts";
import { PETS } from "./pet.ts";

/**
 * The creature a hunter's wolf was tamed from [I]: the Sinewy Wolf 31233 (creature_template: family wolf, tameable, level 78, spawned in
 * Northrend). The pet's stats do not depend on it (pet_levelstats is one row for every hunter pet, Pet.cpp l.1117).
 */
export const HUNTER_WOLF = 31233;

export const isCompanion = (unit: Unit): boolean => unit.kind === "pet" || unit.kind === "totem";

/** A companion's creature_template entry. */
export function companionEntry(unit: Unit): number {
  const summon = summonStateOf(unit);
  if (summon) return summon.entry;
  const kind = unit.ai.petKind as string | undefined, def = kind === undefined ? undefined : PETS[kind];
  if (!def) throw new Error(`${unit.name}: a companion of no known kind`);
  return petDataOf(def.data).entry ?? HUNTER_WOLF;
}
