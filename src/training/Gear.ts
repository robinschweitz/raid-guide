// The characters' gear: each class's ICC tier set (T10, item level 251, AzerothCore's item_template)
// with matching belt, boots, bracers, cloak and weapons of the same level, as a raid in the owner's
// video would wear it. Entries by visible slot (1 head, 3 shoulders, 5 chest, 6 waist, 7 legs, 8 feet,
// 9 wrists, 10 hands, 15 back, 16 main hand, 17 off hand, 18 ranged); their looks come from the
// locale's Item.dbc through the gateway (ItemRecords.ts).

const PLATE = { 6: 51000, 8: 50772, 9: 50796 };   // Etched Dragonbone Girdle, Ancient Skeletal Boots, Bracers of Pale Illumination
const MAIL = { 6: 50762, 8: 50812, 9: 50774 };    // Blood-Drinker's Girdle, Shuffling Shoes, Coldwraith Bracers
const LEATHER = { 6: 50778, 8: 50783, 9: 50985 }; // Cord of Dark Suffering, Boots of the Frozen Seed, Vambraces of the Frost Wyrm Queen
const CLOTH = { 6: 50773, 8: 50804, 9: 50785 };   // Cauterized Cord, Icecrown Spire Sandals, Bracers of Dark Blessings
const CLOAK = 50764;                              // Cloak of Many Skins
const STAFF = 50805;                              // Abracadaver

/** Head, shoulders, chest, legs, hands of a T10 set. */
const set = (head: number, shoulders: number, chest: number, legs: number, hands: number) => ({ 1: head, 3: shoulders, 5: chest, 7: legs, 10: hands });

export const GEAR: Record<string, Record<number, number>> = {
  // Scourgelord's Plate (tank), Citadel Enforcer's Claymore.
  Valdris: { ...set(50855, 50853, 50857, 50854, 50856), ...PLATE, 15: CLOAK, 16: 50048 },
  // Lightsworn Plate (protection), Bonebreaker Scepter and Neverending Winter.
  Durgur: { ...set(50862, 50860, 50864, 50861, 50863), ...PLATE, 15: CLOAK, 16: 50050, 17: 50794 },
  // Crimson Acolyte's Raiment (holy), Abracadaver.
  Stalorent: { ...set(50392, 50396, 50394, 50393, 50391), ...CLOTH, 15: CLOAK, 16: STAFF },
  // Lasherweave Garb (restoration), Abracadaver.
  Khaonan: { ...set(50108, 50113, 50106, 50109, 50107), ...LEATHER, 15: CLOAK, 16: STAFF },
  // Bloodmage's Regalia, Abracadaver and Lana'thel's Bloody Nail.
  Almaamanar: { ...set(50276, 50279, 50278, 50277, 50275), ...CLOTH, 15: CLOAK, 16: STAFF, 18: 51326 },
  // Ahn'Kahar Blood Hunter's Battlegear, Hersir's Greatspear and Njorndar Bone Bow.
  Ocnan: { ...set(50115, 50117, 50118, 50116, 50114), ...MAIL, 15: CLOAK, 16: 51022, 18: 50776 },
  // Shadowblade's Battlegear, two Bloodsippers.
  Teresa: { ...set(50089, 50105, 50087, 50090, 50088), ...LEATHER, 15: CLOAK, 16: 51011, 17: 51011 },
  // Dark Coven's Regalia, Abracadaver.
  Stellena: { ...set(50241, 50244, 50243, 50242, 50240), ...CLOTH, 15: CLOAK, 16: STAFF },
  // Scourgelord's Battlegear, two Quel'Delars.
  Kalexand: { ...set(50096, 50098, 50094, 50097, 50095), ...PLATE, 15: CLOAK, 16: 50046, 17: 50046 },
  // Lasherweave Regalia (balance), Abracadaver.
  Yegos: { ...set(50821, 50819, 50823, 50820, 50822), ...LEATHER, 15: CLOAK, 16: STAFF },
};

export const allGearEntries = (): number[] => [...new Set(Object.values(GEAR).flatMap((slots) => Object.values(slots)))];
