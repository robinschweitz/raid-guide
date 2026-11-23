// What a character of the raid is beyond its name, class and role (stage S0 of the real characters,
// docs/superpowers/specs/2026-11-22-character-sheets-s0-design.md): its spec, talents and glyphs, the
// buffs it keeps on itself, its race's passives, and the raid's standard buffs. Data only; the sheet
// (sheet.ts) reads it together with src/generated/characters.json (tools/character-data.ts).

import type { Role } from "../types.ts";

/** Classes by the client's class id (ChrClasses.dbc). */
export const CLASS_IDS: Readonly<Record<string, number>> = {
  warrior: 1, paladin: 2, hunter: 3, rogue: 4, priest: 5, deathknight: 6, shaman: 7, mage: 8, warlock: 9, druid: 11,
};

export interface SpecDef {
  /** The spec's key (a rotation and a sheet are a spec's). */
  spec: string;
  /**
   * mod-playerbots' premade level-80 build (modules/mod-playerbots/conf/playerbots.conf.dist,
   * PremadeSpecName.<class>.<n>): its number for the class; the tool reads its talent link and glyphs.
   */
  premade: number;
  /** Buffs the character keeps on itself (presence, stance, form, armour spell), highest ranks. */
  self: readonly number[];
}

/** Each class and role's spec (raid.ts CLASS_ROLES has the pairs). */
export const SPECS: Readonly<Record<string, SpecDef>> = {
  "warrior:tank": { spec: "protection", premade: 2, self: [71] },          // Defensive Stance
  "warrior:melee": { spec: "fury", premade: 1, self: [2458] },             // Berserker Stance
  "paladin:tank": { spec: "protection", premade: 1, self: [25780] },       // Righteous Fury
  "paladin:healer": { spec: "holy", premade: 0, self: [] },
  "paladin:melee": { spec: "retribution", premade: 2, self: [] },
  "hunter:hunter": { spec: "marksmanship", premade: 1, self: [61847] },    // Aspect of the Dragonhawk
  "rogue:melee": { spec: "combat", premade: 1, self: [] },
  "priest:healer": { spec: "discipline", premade: 0, self: [48168] },      // Inner Fire
  "priest:ranged": { spec: "shadow", premade: 2, self: [48168, 15473] },   // Inner Fire, Shadowform
  "deathknight:tank": { spec: "blood", premade: 0, self: [48263] },        // Frost Presence (3.3.5's tank presence)
  "deathknight:melee": { spec: "frost", premade: 1, self: [48266] },       // Blood Presence
  "shaman:healer": { spec: "restoration", premade: 2, self: [57960] },     // Water Shield
  "shaman:melee": { spec: "enhancement", premade: 1, self: [49281] },      // Lightning Shield
  "shaman:ranged": { spec: "elemental", premade: 0, self: [57960] },       // Water Shield
  "mage:ranged": { spec: "fire", premade: 1, self: [43046] },              // Molten Armor
  "warlock:ranged": { spec: "affliction", premade: 0, self: [47893] },     // Fel Armor
  "druid:tank": { spec: "feral-bear", premade: 1, self: [9634] },          // Dire Bear Form
  "druid:healer": { spec: "restoration", premade: 2, self: [33891] },      // Tree of Life
  "druid:melee": { spec: "feral-cat", premade: 3, self: [768] },           // Cat Form
  "druid:ranged": { spec: "balance", premade: 0, self: [24858] },          // Moonkin Form
};

export const specOf = (cls: string, role: Role): SpecDef => {
  const def = SPECS[`${cls}:${role}`];
  if (!def) throw new Error(`no spec for a ${cls} playing ${role}`);
  return def;
};

/** The Alliance races' passive spells that change a sheet (the client's racial skill lines). */
export const RACIALS: Readonly<Record<number, readonly number[]>> = {
  1: [20598, 20597, 20864], // Human: The Human Spirit (+3 % spirit); Sword and Mace Specialization (+3 expertise with them)
  3: [59224, 20595],        // Dwarf: Mace Specialization (+5 expertise with maces), Gun Specialization (+1 % crit with guns)
  4: [20582],               // Night Elf: Quickness (attackers' melee and ranged hit −2 %, SPELL_AURA_MOD_ATTACKER_*_HIT_CHANCE)
  7: [20591],               // Gnome: Expansive Mind (+5 % intellect)
  11: [28878],              // Draenei: Heroic Presence (+1 % hit)
};

/**
 * [I] A standard 10-player raid's buffs on everyone (S0 cut: fixed, not from the raid's classes),
 * highest ranks; checked by name in Spell.dbc when the data is made.
 */
export const RAID_BUFFS: readonly number[] = [
  25898, // Greater Blessing of Kings
  48934, // Greater Blessing of Might
  48938, // Greater Blessing of Wisdom
  48470, // Gift of the Wild
  48162, // Prayer of Fortitude
  43002, // Arcane Brilliance
  48074, // Prayer of Spirit
  48942, // Devotion Aura
  57623, // Horn of Winter
];

/** Chill of the Throne: ICC's −20 % dodge on players (spell_area: area 4812, autocast). */
export const CHILL_OF_THE_THRONE = 69127;

/**
 * The passive spells a shapeshift form or stance casts on its holder (AuraEffect::HandleShapeshiftBoosts,
 * SpellAuraEffects.cpp l.1368–1443), by the form (SPELL_AURA_MOD_SHAPESHIFT's misc value): spellId,
 * spellId2 and Heart of the Wild's spell for bear and cat.
 */
export const FORM_PASSIVES: Readonly<Record<number, { spells: readonly number[]; heartOfTheWild?: number }>> = {
  1: { spells: [3025], heartOfTheWild: 24900 },        // FORM_CAT
  2: { spells: [34123] },                              // FORM_TREE
  5: { spells: [1178, 21178], heartOfTheWild: 24899 }, // FORM_BEAR
  8: { spells: [9635, 21178], heartOfTheWild: 24899 }, // FORM_DIREBEAR
  17: { spells: [21156] },                             // FORM_BATTLESTANCE
  18: { spells: [7376] },                              // FORM_DEFENSIVESTANCE
  19: { spells: [7381] },                              // FORM_BERSERKERSTANCE
  28: { spells: [49868, 71167] },                      // FORM_SHADOW
  31: { spells: [24905, 69366] },                      // FORM_MOONKIN
};

/** Leader of the Pack: the talent (17007) makes a cat or bear cast 24932 (l.1492–1497). */
export const LEADER_OF_THE_PACK = { talent: 17007, aura: 24932 } as const;

/**
 * Spells a self buff casts through its script, by the buff (the triggered aura is on the holder while
 * the buff is): the Death Knight's presences (spell_dk_presence, spell_dk.cpp l.1974–2011): Blood
 * Presence 63611, Frost Presence 61261 (+8 % stamina), Unholy Presence 49772. [I] The Improved
 * presences' cross effects (in another presence) are not modelled yet.
 */
export const SCRIPT_TRIGGERS: Readonly<Record<number, readonly number[]>> = {
  48266: [63611],
  48263: [61261],
  48265: [49772],
};

/**
 * A class's own passive spells that change a sheet (learnt with the class, not talents), found by the
 * parity check against the reference server: the Death Knight's Forceful Deflection (49410: a quarter
 * of strength as parry rating). [I] Others are added as the check finds them.
 */
export const CLASS_PASSIVES: Readonly<Record<string, readonly number[]>> = {
  deathknight: [49410],
};

/**
 * Each spec's castable spells for the spell runner (stage S1, docs/superpowers/specs/
 * 2026-11-22-spell-runner-s1-design.md), at their level-80 ranks, plus the spells they trigger. The
 * Fire Mage: Fireball 42833, Pyroblast 42891, Scorch 42859, Fire Blast 42873, Living Bomb 55360 and its
 * explosion 55362 (the ranks spell_bonus_data names); Evocation 12051 (a self channel, the rotation's mana; S1b).
 * Other specs get theirs in S2–S4.
 */
export const KITS: Readonly<Record<string, readonly number[]>> = {
  "mage:ranged": [42833, 42891, 42859, 42873, 55360, 55362, 12051],
};

/**
 * The names a spec's rotation uses (server/rotations/*.json, src/engine/rotation.ts), by KITS key: its casts (each a
 * KITS spell) and the auras its conditions read. The names are ours, like a boss module's `spells`; the pages show the
 * spells' names from Spell.dbc. Hot Streak 48108 is the talent's buff (MAGE l.1292), Improved Scorch 22959 the talent's
 * debuff on the target (its proc row −11095, S1b), Ignite 12654 the DoT (MAGE l.753), Pushing the Limit 70753 the T10
 * 2P haste (MAGE l.1164), Molten Armor 43046 the self buff (SPECS). Clearcasting 12536 is Arcane Concentration
 * 12577's buff (a talent of the Fire Mage's build; its proc row, S1b; its script MAGE l.1550–1573): the next spell costs
 * no mana. The starting rotation reads none of it; it is named so that a rotation may (for example, a Pyroblast without
 * Hot Streak at no cost).
 */
export const ROTATION_SPELLS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  "mage:ranged": {
    fireball: 42833, pyroblast: 42891, scorch: 42859, fireBlast: 42873, livingBomb: 55360, evocation: 12051,
    hotStreak: 48108, improvedScorch: 22959, ignite: 12654, clearcasting: 12536, pushingTheLimit: 70753, moltenArmor: 43046,
  },
};
