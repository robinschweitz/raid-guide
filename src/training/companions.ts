// How the players' own creatures look (their pets, guardians and totems): AzerothCore's creature_template_model display by creature entry,
// and what they hold (creature_equip_template, creatureWeapons.ts). The auras of their creature_template_addon rows have no SpellVisual (Spell.dbc).
// The engine names a companion's entry (engine/companions.ts); the views draw it by this.
//
// - A totem's model is its shaman's race's (Totem::InitStats, Totem.cpp l.72: ObjectMgr::GetModelForTotem, table player_totem_model).
// - A Mirror Image wears its mage's look (Pet.cpp l.1359 SetDisplayId(owner), Clone Me! 45204).
// - Where creature_template_model has several models of one weight (the Risen Ghoul, the Ebon Gargoyle), the server draws one at random
//   (CreatureTemplate::GetRandomValidModel, Creature.cpp l.125–140); here the unit's id picks [I], so a run looks the same each time.

import type { UnitDef } from "../engine/boss.ts";
import { lookFor } from "./Looks.ts";

const DISPLAYS: Readonly<Record<number, readonly number[]>> = {
  // Pets.
  416: [4449], 417: [850], 17252: [14255], 37994: [525],
  26125: [24994, 24993, 24992, 24995],
  // The hunter's wolf (engine/companions.ts HUNTER_WOLF).
  31233: [24235],
  // Guardians.
  1964: [18922], 19668: [19110], 24207: [26079],
  27829: [7534, 7854, 7533], 29264: [21114],
};

/** player_totem_model by race: fire, earth, water, air (TotemID 1–4). */
const TOTEM_MODELS: Readonly<Record<number, readonly [number, number, number, number]>> = {
  2: [30758, 30757, 30759, 30756], 3: [30754, 30753, 30755, 30736], 6: [4589, 4588, 4587, 4590], 8: [30762, 30761, 30763, 30760], 11: [19074, 19073, 19075, 19071],
};
/** Each totem's element (its SummonProperties' slot, 1 fire to 4 air). */
const FIRE = 1, EARTH = 2, WATER = 3, AIR = 4;
export const TOTEMS: Readonly<Record<number, number>> = {
  30654: FIRE, 31133: FIRE, 31165: FIRE, 31167: FIRE, 5913: EARTH, 31129: EARTH, 31176: EARTH, 10467: WATER, 31185: WATER, 31190: WATER, 6112: AIR, 15447: AIR,
};
const MIRROR_IMAGE = 31216;

/** Whether the companion is drawn as its owner. */
export const wearsOwner = (entry: number): boolean => entry === MIRROR_IMAGE;

/** The companion as a creature to draw (none for one that wears its owner's look). */
export function companionDef(entry: number, id: number, owner: { name: string; cls?: string | undefined }): UnitDef | undefined {
  if (wearsOwner(entry)) return undefined;
  const element = TOTEMS[entry];
  if (element !== undefined) {
    if (!owner.cls) throw new Error(`${owner.name}: a totem's owner without a class`);
    const race = lookFor(owner.name, owner.cls).race, models = TOTEM_MODELS[race];
    if (!models) throw new Error(`player_totem_model has no totems of race ${race}`);
    return { entry, display: models[element - 1]!, attackable: false, staysDead: false };
  }
  const displays = DISPLAYS[entry];
  if (!displays) throw new Error(`creature ${entry}: a companion without a look (src/training/companions.ts)`);
  return { entry, display: displays[id % displays.length]!, attackable: false, staysDead: false };
}
