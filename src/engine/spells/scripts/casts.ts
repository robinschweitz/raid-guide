// The spells each AzerothCore script of scripts/ casts, by its spell_script_names name: every script registered in
// hooks.ts declares its list from here (AuraScript.casts, SpellScript.casts). runner.ts enableCaster checks each
// declared cast before a fight; castTriggered and queueCast refuse a cast that the running hook's script does not
// declare (hooks.ts checkScriptCast). This file imports nothing, so that tools/character-data.ts can give these spells
// cast fields before src/generated/characters.json exists (the scripts themselves need it).

/** The Fire Mage's scripts (spell_mage.cpp, MAGE; enum MageSpells l.31–80). */
export const SCRIPT_CASTS = {
  // MAGE l.1550–1573: a check only.
  spell_mage_clearcasting: [],
  // Ignite's DoT 12654 (l.753), queued (MunchingBlizzlike) or cast at once.
  spell_mage_ignite: [12654],
  // Empowered Fire's mana 67545 (l.1114).
  spell_mage_empowered_fire: [67545],
  // Hot Streak's buff 48108 (l.1292).
  spell_mage_hot_streak: [48108],
  // 48108's script: the T10 2P bonus's Pushing the Limit 70753 (l.1164).
  spell_mage_gen_extra_effects: [70753],
  // Master of Elements' mana 29077 (l.865).
  spell_mage_master_of_elements: [29077],
  // Burnout's drain 44450 (l.230).
  spell_mage_burnout: [44450],
  // 44450's own hook takes the mana; it casts nothing (l.240–258).
  spell_mage_burnout_trigger: [],
  // The explosion is Living Bomb's effect 1 amount (l.783–784): 55362 for the kit's rank 55360. Another rank's explosion
  // would be an undeclared cast, an error at it.
  spell_mage_living_bomb: [55362],
  // MAGE l.160–186: a check only.
  spell_mage_molten_armor: [],
} as const satisfies Record<string, readonly number[]>;
