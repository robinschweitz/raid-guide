// What the engine's units look like in the client's renderer: creature display ids from AzerothCore's
// creature_template_model, and for the ten characters a race, a gender and looks (the client's native
// player displays from ChrRaces.dbc). Gear comes with the preset characters.

/** creature_template_model: Lord Marrowgar 36612 → 31119, Bone Spike 36619 → 31124. */
export const CREATURE_DISPLAY = { boss: 31119, spike: 31124 } as const;

/** ChrRaces.dbc's native displays by race id, male and female. */
const NATIVE: Record<number, [number, number]> = {
  1: [49, 50],        // Human
  3: [53, 54],        // Dwarf
  4: [55, 56],        // Night Elf
  7: [1563, 1564],    // Gnome
  11: [16125, 16126], // Draenei
};

/** UNIT_FIELD_BYTES_0's class byte. */
export const CLASS_ID: Record<string, number> = { warrior: 1, paladin: 2, hunter: 3, rogue: 4, priest: 5, deathknight: 6, shaman: 7, mage: 8, warlock: 9, druid: 11 };

export interface CharacterLook { race: number; female: boolean; skin: number; face: number; hairStyle: number; hairColor: number; facialHair: number }

/** The roster's looks by name (src/engine/scenario.ts ROSTER). */
export const LOOKS: Record<string, CharacterLook> = {
  Valdris: { race: 1, female: false, skin: 2, face: 3, hairStyle: 5, hairColor: 2, facialHair: 3 },
  Durgur: { race: 3, female: false, skin: 1, face: 2, hairStyle: 3, hairColor: 4, facialHair: 6 },
  Stalorent: { race: 1, female: true, skin: 1, face: 4, hairStyle: 7, hairColor: 1, facialHair: 0 },
  Khaonan: { race: 4, female: true, skin: 3, face: 2, hairStyle: 4, hairColor: 5, facialHair: 0 },
  Almaamanar: { race: 7, female: false, skin: 2, face: 1, hairStyle: 3, hairColor: 6, facialHair: 2 },
  Ocnan: { race: 4, female: false, skin: 4, face: 3, hairStyle: 2, hairColor: 3, facialHair: 1 },
  Teresa: { race: 1, female: true, skin: 3, face: 6, hairStyle: 10, hairColor: 0, facialHair: 0 },
  Stellena: { race: 1, female: true, skin: 0, face: 2, hairStyle: 12, hairColor: 7, facialHair: 0 },
  Kalexand: { race: 11, female: false, skin: 5, face: 2, hairStyle: 4, hairColor: 2, facialHair: 3 },
  Yegos: { race: 4, female: false, skin: 1, face: 5, hairStyle: 6, hairColor: 1, facialHair: 2 },
};

export const nativeDisplay = (look: CharacterLook): number => NATIVE[look.race]![look.female ? 1 : 0];

/** RAID_CLASS_COLORS, for the HUD and the overlays. */
export const CLASS_COLOR: Record<string, string> = {
  warrior: "#c79c6e", paladin: "#f58cba", hunter: "#abd473", rogue: "#fff569", priest: "#ffffff",
  deathknight: "#c41f3b", shaman: "#0070de", mage: "#69ccf0", warlock: "#9482c9", druid: "#ff7d0a",
};
