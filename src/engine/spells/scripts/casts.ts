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

  // The Death Knight's scripts (spell_dk.cpp, DK; enum DeathKnightSpells l.34–110).
  // Death Strike's heal 45470 (DK l.1660), cast not triggered.
  spell_dk_death_strike: [45470],
  // Blood Boil's runic power 65658 (DK l.1203).
  spell_dk_blood_boil: [65658],
  // Death and Decay's damage 52212, cast by the aura's tick (DK l.379); the SpellScript part on 52212 casts nothing.
  spell_dk_death_and_decay: [52212],
  // Spell Deflection and Will of the Necropolis only absorb (DK l.2308–2344, l.2361–2416).
  spell_dk_spell_deflection: [],
  spell_dk_will_of_the_necropolis: [],
  // Vampiric Blood's and Icebound Fortitude's scripts only set amounts (DK l.2345–2359, l.1749–1784).
  spell_dk_vampiric_blood: [],
  spell_dk_icebound_fortitude: [],
  // Frost Presence's 61261 (DK l.2013) is not declared: its MOD_TOTAL_STAT_PERCENTAGE 137 (the stamina) applied in the fight is
  // not built, and the sheet holds 61261 (the presence's AfterEffectApply throws before it, scripts/deathknight.ts). The other
  // presences' casts (63611, 49772 and the Improved talents') are not in S2 either.
  spell_dk_presence: [],
  // Blade Barrier only checks its proc (DK l.2631–2650).
  spell_dk_blade_barrier: [],
  // Death Rune Mastery, Reaping and Blood of the North only convert runes (DK l.2652–2723).
  spell_dk_death_rune: [],
  // Pestilence's spreads (DK l.1933–1941) and, with the Glyph of Disease and Frost Fever refreshed, the held Icy Talons rank's buff
  // (l.1954–1955): the premade's 50887 triggers 58578.
  spell_dk_pestilence: [55078, 55095, 58578],
  // Death Coil's damage 47632 at an enemy (DK l.1409). Its heal 47633 at a friendly undead (l.1403) is not built (the script throws
  // there), so it is not declared.
  spell_dk_death_coil: [47632],
} as const satisfies Record<string, readonly number[]>;

/**
 * The rank chains a script asks Unit::GetAuraOfRankedSpell for whose spells no export holds (spell_ranks by its first rank): the
 * export gives their chains (data.ts chainOf), so that the script can see an aura of one. Pestilence's Ebon Plague R1 51726 and
 * Crypt Fever R1 50508 (DK l.1958–1961; spell_ranks: 51726, 51734, 51735 and 50508, 50509, 50510, read 24 Nov 2026).
 */
export const SCRIPT_RANK_CHAINS: readonly number[] = [51726, 50508];

/**
 * The spells AzerothCore's effect handlers cast by id, by the effect (SpellEffects): EffectActivateRune casts 47804 "Rune Test
 * Spell" at its end (SE l.6162). runner.ts checkKit adds them for a spell with that effect; the export gives them cast fields.
 */
export const EFFECT_CASTS: Readonly<Record<number, readonly number[]>> = { 146: [47804] };
