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
  // Festergut.
  36626,
  // Rotface, Little Ooze, Big Ooze.
  36627, 36897, 36899,
  // The Blood Prince Council: Valanar, Keleseth, Taldaram, Dark Nucleus, both balls of flame, Kinetic Bomb.
  37970, 37972, 37973, 38369, 38332, 38451, 38454,
  // Blood-Queen Lana'thel.
  37955,
  // Valithria Dreamwalker, Blazing Skeleton, Suppresser, Risen Archmage, Gluttonous Abomination, Rot Worm, Blistering Zombie, Dream Portal.
  36789, 36791, 37863, 37868, 37886, 37907, 37934, 37945,
  // Sindragosa, Ice Tomb.
  36853, 36980,
  // The Lich King, Shambling Horror, Drudge Ghoul, Raging Spirit, Ice Sphere, Val'kyr Shadowguard, Vile Spirit, Wicked Spirit, Spirit Warden, Terenas Menethil.
  36597, 37698, 37695, 36701, 36633, 36609, 37799, 39190, 36824, 36823,
  // Halion, his twilight self, Living Inferno, Living Ember.
  39863, 40142, 40681, 40683,
  // Orgrim's Hammer, The Skybreaker, High Overlord Saurfang, Muradin, the cannon, Battle-Mage, Axethrower, Rocketeer, Reaver, Sergeant (the pads as Valithria's portal).
  37215, 37540, 36939, 36948, 36838, 37117, 36968, 36982, 36957, 36960,
  // Professor Putricide, Volatile Ooze, Gas Cloud, Mutated Abomination.
  36678, 37697, 37562, 37672,
  // The rotation lab's Heroic Training Dummy.
  31146,
];

// The reference captures' creatures that no module spawns (the parity views make them units of the dummy module): the Unkillable
// Test Dummy 83 Warrior 32854 (the NPC and defense captures, S2b, S6b) and the Risen Reaver 28242 (S6b's undead capture). The export
// gives them the same immunity and combat rows; tests/engine-immunity.test.ts keeps MODULE_ENTRIES the modules' alone.
export const REFERENCE_ENTRIES: readonly number[] = [32854, 28242];
