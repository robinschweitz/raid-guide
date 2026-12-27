// What the fights' creatures hold: AzerothCore creature_equip_template, ID 1 (Creature::LoadEquipment puts it in UNIT_VIRTUAL_ITEM_SLOT_ID), by
// creature entry: main hand, off hand, ranged. They always have it drawn (Creature.cpp l.596, SetSheath(SHEATH_STATE_MELEE)). The deformed
// fanatic keeps the fanatic's own (its entry's row).

import type { WorldObject } from "../world/WorldState.ts";
import { UNIT_FIELDS as F } from "../generated/protocol.ts";

const WEAPONS: Readonly<Record<number, readonly [number, number, number]>> = {
  // Lady Deathwhisper's cultists.
  37890: [40384, 0, 0], 38135: [40384, 0, 0], 38009: [40384, 0, 0],
  37949: [22801, 0, 0], 38136: [22801, 0, 0], 38010: [22801, 0, 0],
  // The gunships' crews.
  36939: [49773, 0, 0], 36948: [49775, 49774, 0], 37117: [39746, 0, 0], 36968: [49691, 0, 49873], 36957: [49689, 0, 0], 36960: [34638, 0, 0],
  // Saurfang, the princes, Lana'thel.
  37813: [49886, 0, 0], 37970: [52062, 0, 0], 37972: [50225, 0, 0], 37973: [52042, 0, 0], 37955: [52037, 0, 0],
  // The Lich King's Frostmourne, Terenas, Tirion's Ashbringer.
  36597: [49706, 0, 0], 36823: [39659, 0, 0], 38995: [13262, 0, 0],
  // Saurfang's Alliance: Muradin and his marines; Terenas free of the sword.
  37200: [49775, 49774, 0], 37830: [21573, 0, 0], 38579: [39659, 0, 0],
  // Saurfang's ending: his father, Varian, Jaina.
  37187: [49773, 0, 0], 37879: [45899, 0, 0], 37188: [2177, 12869, 0],
  // The warlock's Felguard.
  17252: [22199, 0, 0],
};

/** UNIT_FIELD_BYTES_2 byte 0: drawn. */
const SHEATH_MELEE = 1;

/** Puts a creature's weapons in its hands. */
export function arm(object: WorldObject, entry: number): void {
  const weapons = WEAPONS[entry];
  if (!weapons) return;
  weapons.forEach((item, slot) => object.fields.set(F.UNIT_VIRTUAL_ITEM_SLOT_ID + slot, item));
  object.fields.set(F.UNIT_FIELD_BYTES_2, ((object.fields.get(F.UNIT_FIELD_BYTES_2) ?? 0) & ~0xff) | SHEATH_MELEE);
}

/** What the scenes put in their hands (Unit.shows): the glowing Ashbringer and the broken Frostmourne. */
const SCENE_ITEMS = [50442, 50840];

/** Every item they hold, for the item records' request. */
export const creatureWeaponEntries = (): number[] => [...new Set([...Object.values(WEAPONS).flat(), ...SCENE_ITEMS])].filter((entry) => entry > 0);
