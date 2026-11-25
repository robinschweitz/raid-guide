// Every creature_template entry the boss modules spawn (each module's units), for tools/character-data.ts: the export gives each
// entry, and the entries of its other difficulties (creature_template.difficulty_entry_1–3), its creature_immunities row, which
// Creature::LoadTemplateImmunities applies at spawn (CR l.2271–2305) and the spell immunity checks read (spells/immunity.ts).
// This file imports nothing, so that the tool can read it before src/generated/characters.json exists (the modules need it).
// tests/engine-immunity.test.ts keeps it equal to the modules' units.

export const MODULE_ENTRIES: readonly number[] = [
  // Marrowgar: Lord Marrowgar, Bone Spike, Coldflame.
  36612, 36619, 36672,
  // Deathwhisper: Lady Deathwhisper, Cult Fanatic, Deformed Fanatic, Reanimated Fanatic, Cult Adherent, Empowered Adherent,
  // Reanimated Adherent, Vengeful Shade.
  36855, 37890, 38135, 38009, 37949, 38136, 38010, 38222,
  // Saurfang: Deathbringer Saurfang, Blood Beast.
  37813, 38508,
  // The rotation lab's Heroic Training Dummy.
  31146,
];
