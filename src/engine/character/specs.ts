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
  /** Glyphs of the premade's list left out for others, by glyph item (the tool swaps them): from → to. */
  glyphItems?: Readonly<Record<number, number>>;
  /** Buffs the character keeps on itself (presence, stance, form, armour spell), highest ranks. */
  self: readonly number[];
  /**
   * The self buffs a runner holds as an aura from the build (ours, S7a2 Task 10 [Fable, 6 Dec 2026, Q5]): a buff with charges or one the
   * fight takes away (Inner Fire 48168: charges spent by hits taken). A runner's sheet leaves them out (CharacterInput.runner) and
   * enableCaster applies each as her own cast aura; a model's sheet keeps them in `self` as before.
   */
  held?: readonly number[];
  /** Its pet's kind (PET_KINDS), summoned beside a runner (S8a2: the hunter's wolf); absent: none. */
  pet?: string;
  /**
   * The items a runner starts an attempt with, by item_template entry (spells/items.ts; ours [Fable, 10 Dec 2026]): the warlock's Soul
   * Shards, which the training has no other way to gain (Drain Soul's shard on a kill is a gap, docs/GAPS.md).
   */
  carry?: Readonly<Record<number, number>>;
  /**
   * The temporary weapon enchants the character put on before the pull (SPELL_EFFECT_ENCHANT_ITEM_TEMPORARY 54: Spell::EffectEnchantItemTmp
   * SE l.3144–3300 sets the item's TEMP_ENCHANTMENT_SLOT, ApplyEnchantment applies it), by equipment slot (16 main hand, 17 off hand): the
   * spell that enchants. Ours [I] (the Enhancement Shaman, 11 Dec 2026): the cast at an item, the enchant's 30 min and its loss are not built;
   * the enchant holds for the whole attempt (a rogue's poisons last 3600 s, SE l.3242–3282, and have no charges in SpellItemEnchantment.dbc).
   * Its ITEM_ENCHANTMENT_TYPE_EQUIP_SPELL (3) aura is held with the slot as its cast item (sheet.ts imbueSlots), which the weapon imbues'
   * scripts read (GetCastItemGUID); its ITEM_ENCHANTMENT_TYPE_COMBAT_SPELL (1) spell (a rogue's poison) joins the hand's weaponEnchantProcs
   * after the permanent enchant's (the TEMP_ENCHANTMENT_SLOT after PERM_ENCHANTMENT_SLOT, P l.7522), marked temporary (procs.ts
   * castItemCombatSpell: Shiv's 100 %).
   */
  imbues?: Readonly<Record<number, number>>;
}

/**
 * A pet kind's data (S8a2 Task 1), read by tools/character-data.ts into characters.json `pets`:
 * - `family`: its CreatureFamily.dbc row (CREATURE_FAMILY_WOLF 1): skill lines, talent type;
 * - `levelStats`: pet_levelstats' creature_entry (Guardian::InitStatsForLevel PET l.1117: 1 for every HUNTER_PET);
 * - `talentLink`: a hunter pet's: mod-playerbots' premade pet link (PlayerbotFactory::InitPetTalents; the 16 points of a level-80 pet,
 *   Pet::GetMaxTalentPointsForLevel PET l.2263–2273: (80 − 16) / 4) [Fable, 7 Dec 2026, Q1];
 * - `autocastOff`: the known non-passive spells it does not autocast (data beside the premade, so the owner can change it [Fable,
 *   7 Dec 2026, Q2]): PB's own list (Cower 1742, PB PetsAction.cpp l.41–47, which TogglePetSpellAutoCastAction l.342–400 switches off;
 *   PlayerbotFactory::InitPet l.1613–1627 switches every other non-passive spell on) and Growl 61676, ours [the guides: a raid pet does not
 *   taunt the boss; a deviation from PB].
 * - `summon`: a SUMMON_PET (a warlock's demon, Pet::InitStatsForLevel PET l.1092–1099): its own creature entry's pet_levelstats (l.1117)
 *   with mana and weapon damage (l.1166–1168, l.1213–1219), its template's attack time (l.1131–1133); no pet talents (none for a demon).
 * - `entryAuras`: a SUMMON_PET of family 0 (the glyphed Water Elemental 37994, 17 Dec 2026): no CreatureFamily row, so no level-up spells and
 *   no family passives (Pet::InitLevelupSpellsForLevel PET l.1948–1965 reads a family's list only, LearnPetPassives the family's); its spells
 *   are its default spells, creature_template_spell of an entry without PetSpellDataId that a SUMMON or SUMMON_PET effect names (SpellMgr::
 *   LoadPetDefaultSpells SM l.2810–2845, learnt by InitLevelupSpellsForLevel l.1967–1984); its passives are the AddAura list of its entry's
 *   case in InitStatsForLevel's SUMMON_PET branch (PET l.1228–1236), in that order. `levelStats` is then its creature entry.
 * - `summonSpell`: the spell whose SUMMON_PET effect makes it (Spell::EffectSummonPet SE l.3371 on): its record is exported, and a script
 *   that summons it reads its effect (scripts/mageWaterElemental.ts).
 */
export interface PetKind { family: number; levelStats: number; talentLink?: string; autocastOff: readonly number[]; summon?: true;
  entryAuras?: readonly number[]; summonSpell?: number }
export const PET_KINDS: Readonly<Record<string, PetKind>> = {
  wolf: { family: 1, levelStats: 1, talentLink: "PremadeHunterPetLink.0.16", autocastOff: [1742, 61676] },
  // The Beast Mastery Hunter's wolf (17 Dec 2026): his Beast Mastery talent 53270 (effect 1 SPELL_AURA_MOD_PET_TALENT_POINTS +4) makes the
  // level-80 pet's points 20 (Pet::GetMaxTalentPointsForLevel PET l.2263–2273: (80 − 16) / 4 + the owner's aura), so
  // PlayerbotFactory::InitPetTalents (PB l.1436–1460: the link for the pet's points) applies the Ferocity link for 20 points,
  // PremadeHunterPetLink.0.20 (playerbots.conf.dist l.1947). The family: a wolf, as mod-playerbots' option for raid hunters names it ("Only
  // set wolf pets for hunters for optimal raid performance", Playerbots.HunterWolfPet, playerbots.conf.dist l.1245–1247;
  // PlayerbotFactory::InitPet l.1527–1532), and for Furious Howl; Wowhead's Beast Mastery pet guide could not be read from here (17 Dec
  // 2026), so no exotic family (docs/GAPS.md). The 20-point link's Charge 61685 is off too [ours, a deviation from PB, which autocasts it,
  // PlayerbotFactory::InitPet l.1613–1627]: the root 53148 with its trigger 57627 at TargetA 0 and the +25 % attack power until the next
  // attack are not built (docs/GAPS.md).
  "wolf-beast-mastery": { family: 1, levelStats: 1, talentLink: "PremadeHunterPetLink.0.20", autocastOff: [1742, 61676, 61685] },
  // The warlock's Felhunter (creature 417, CREATURE_FAMILY_FELHUNTER 15) [Fable, 10 Dec 2026]: Shadow Bite autocast; Fel Intelligence stays the
  // hand provider (providers.ts), so its 57567 is off; Devour Magic (its heal 19658, SE l.2824–2831) is not built, off; Spell Lock is the
  // warlock's clicked button (training/actionBar.ts), off.
  felhunter: { family: 15, levelStats: 417, autocastOff: [57567, 48011, 19647], summon: true },
  // The Unholy Death Knight's Risen Ghoul (creature 26125, CREATURE_FAMILY_GHOUL 40), a SUMMON_PET with Master of Ghouls 52143 (Raise Dead's
  // 52150, spell_dk_raise_dead DK l.2172–2181; Guardian::InitStatsForLevel PET l.1097: a Death Knight's pet is a SUMMON_PET): mod-playerbots'
  // Unholy strategy toggles its spells at "has pet" (PB UnholyDKStrategy.cpp l.94, TogglePetSpellAutoCastAction PetsAction.cpp l.342–400):
  // every autocastable one on but disabledPetSpells' PET_LEAP 47482 (l.28, l.41–47).
  ghoul: { family: 40, levelStats: 26125, autocastOff: [47482], summon: true },
  // The Frost Mage's Water Elemental with the Glyph of Eternal Water (17 Dec 2026): Summon Water Elemental 31687's script casts 70908
  // (spell_mage_summon_water_elemental, spell_mage.cpp l.920–965), whose SUMMON effect AzerothCore makes SPELL_EFFECT_SUMMON_PET ("treat it as
  // pet", SpellInfoCorrections.cpp l.1104–1109): a Pet of creature 37994 (NPC_WATER_ELEMENTAL_PERM, PetDefines.h l.107), a SUMMON_PET for a
  // mage owner (PET l.1093–1098). Its InitStatsForLevel auras: SPELL_PET_AVOIDANCE 32233, SPELL_HUNTER_PET_SCALING_04 61017,
  // SPELL_MAGE_PET_SCALING_01–04 35657–35660 (PET l.1228–1236). Waterbolt 72898 autocast: mod-playerbots' "has pet" trigger toggles every
  // autocastable pet spell on (FrostMageStrategy.cpp l.41–47, TogglePetSpellAutoCastAction PetsAction.cpp l.342–398; 72898 is not in its
  // disabledPetSpells, l.41–47), over Pet::addSpell's ACT_DISABLED default (PET l.1838–1843).
  waterElemental: { family: 0, levelStats: 37994, autocastOff: [], summon: true, entryAuras: [32233, 61017, 35657, 35658, 35659, 35660], summonSpell: 70908 },
  // The Demonology warlock's Felguard (creature 17252, CREATURE_FAMILY_FELGUARD 29): every non-passive spell autocast, as PB's bot has it.
  // PlayerbotFactory::InitPet (l.1613–1627) switches every non-passive spell on; GenericWarlockNonCombatStrategy (l.82) runs "toggle pet spell",
  // whose TogglePetSpellAutoCastAction (PetsAction.cpp l.342–405) switches off only its disabledPetSpells (l.41–47: Prowl, Cower, Leap, Spell
  // Lock, Devour Magic, Spirit Wolf Leap), none of the Felguard's. So Cleave 47994, Intercept 47996 and Anguish 47993 stay on (Pet::addSpell's
  // ACT_DECIDE becomes the autocast state PB sets, Pet.cpp l.1838–1844). No guide we follow speaks of Intercept's autocast.
  // PetAI casts Intercept only at a victim 8–25 yd away (its range): the opening charge (charge.ts chargeTo, 19 Dec 2026).
  felguard: { family: 29, levelStats: 17252, autocastOff: [], summon: true },
  // The Destruction warlock's Imp (creature 416, CREATURE_FAMILY_IMP 23; PB's "imp" strategy for the Destruction tab, PB Bot/Factory/
  // AiFactory.cpp l.563–564, WarlockTriggers.cpp l.174 {"imp", 688, 416}; Warcraft Tavern's Destruction guide: "Destruction Warlocks already
  // run around with their Machinegun Imp out"; read 17 Dec 2026, https://www.warcrafttavern.com/wotlk/guides/pve-destruction-warlock/). Firebolt
  // 47964 autocasts, the guide's filler of the Imp; Blood Pact 47982 autocasts since 18 Dec 2026 (its APPLY_AREA_AURA_RAID of
  // SPELL_AURA_MOD_INCREASE_HEALTH_2 230 built, stamina.ts; Warcraft Tavern's Destruction guide lists it: "provide additional health with Blood
  // Pact"; not checked in a fight); Fire Shield 47983 and Phase Shift 4511 are off (ours [I], as the Felhunter's choice
  // [Fable, 10 Dec 2026]: a new pet's spells start ACT_DISABLED, Pet::addSpell PET l.1838–1842; Phase Shift would keep the Imp from attacking).
  imp: { family: 23, levelStats: 416, autocastOff: [47983, 4511], summon: true },
};

/**
 * The items every player runner starts an attempt with (spells/items.ts) [Fable, 10 Dec 2026]: a Fel Healthstone, as a raid that a
 * warlock's Ritual of Souls supplied before the pull (Ritual of Souls itself is not built: docs/GAPS.md). Its use spell is on every human
 * bar (training/actionBar.ts barOf).
 */
export const RAID_CARRY: Readonly<Record<number, number>> = { 36892: 1 };

/** Each class and role's spec (raid.ts CLASS_ROLES has the pairs). */
export const SPECS: Readonly<Record<string, SpecDef>> = {
  "warrior:tank": { spec: "protection", premade: 2, self: [71] },          // Defensive Stance
  "warrior:melee": { spec: "fury", premade: 1, self: [2458] },             // Berserker Stance
  // The Arms Warrior (17 Dec 2026): mod-playerbots' premade 0 "arms pve" (playerbots.conf.dist PremadeSpecName.1.0), in Battle Stance 2457:
  // its Arms strategy holds it (PB Ai/Class/Warrior/Strategy/ArmsWarriorStrategy.cpp l.100–107, the "battle stance" trigger at
  // ACTION_HIGH + 10), and Wowhead's Arms rotation (Overpower and Rend, Battle Stance spells in Spell.dbc Stances) needs it; the guide's
  // only stance dance is to Berserker Stance for Pummel and Recklessness ("a stance dance is required to use this interrupt"), which the
  // kit's stance buttons give the human. No imbue, pet or carried item.
  "warrior:melee:arms": { spec: "arms", premade: 0, self: [2457] },
  "paladin:tank": { spec: "protection", premade: 1, self: [25780, 31801, 5502] }, // Righteous Fury, Seal of Vengeance, Sense Undead [Fable, 5 Dec 2026]
  "paladin:healer": { spec: "holy", premade: 0, self: [] },
  "paladin:melee": { spec: "retribution", premade: 2, self: [] },
  // Aspect of the Dragonhawk, held on a runner (S8a1 Task 10, Inner Fire's pattern): Viper can replace it and it can come back. Track
  // Undead, held from the build too (S8a1 Task 15) [Fable, 6 Dec 2026, Q13]: every trained boss is undead (creature_template type 6).
  "hunter:hunter": { spec: "marksmanship", premade: 1, self: [61847, 19884], held: [61847, 19884], pet: "wolf" },
  // The Survival Hunter (17 Dec 2026): mod-playerbots' premade 2, "surv pve" (PremadeSpecName.3.2), the Marksmanship hunter's self buffs.
  // The wolf stays its pet: Wowhead's Survival rotation guide (Veramos, updated 2023-11-05, read 17 Dec 2026,
  // https://www.wowhead.com/wotlk/guide/classes/hunter/survival/dps-rotation-cooldowns-abilities-pve) lists "Furious Howl - (Wolf pet only)"
  // among its cooldowns.
  "hunter:hunter:survival": { spec: "survival", premade: 2, self: [61847, 19884], held: [61847, 19884], pet: "wolf" },
  // The Beast Mastery Hunter (17 Dec 2026): mod-playerbots' "bm pve" (PremadeSpecName.3.0, playerbots.conf.dist l.1916–1920), the
  // Marksmanship premade's self buffs (Aspect of the Dragonhawk and Track Undead, held), his 20-point wolf (PET_KINDS).
  "hunter:hunter:beast-mastery": { spec: "beast-mastery", premade: 0, self: [61847, 19884], held: [61847, 19884], pet: "wolf-beast-mastery" },
  // Instant Poison IX on the main hand, Deadly Poison IX on the off hand before the pull (17 Dec 2026): Warcraft Tavern's "PvE Combat Rogue
  // Gems, Enchants & Consumables - WotLK Classic" (Nevermore, read 17 Dec 2026, https://www.warcrafttavern.com/wotlk/guides/pve-combat-rogue-
  // gems-enchants-consumables/): "You should be using Instant Poison IX on your main hand, and Deadly Poison IX on your off-hand weapon".
  // Wowhead's Combat guide could not be read from here (rendered by script). The items' use spells (item_template 43231, 43233 spellid_1).
  "rogue:melee": { spec: "combat", premade: 1, self: [], imbues: { 16: 57968, 17: 57973 } },
  // Assassination (17 Dec 2026): Deadly Poison IX on the main hand's 1.4 s Lungbreaker, Instant Poison IX on the off hand's 1.8 s Heaven's
  // Fall, as Wowhead's "Assassination Rogue DPS Phase 4 Best in Slot Gear" (Simonize, updated 2024/01/05, read 17 Dec 2026,
  // https://www.wowhead.com/wotlk/guide/classes/rogue/assassination/dps-bis-gear-pve-phase-4) pairs them in its weapon table: [item=43233]
  // on the 1.4 s dagger, [item=43231] on the 1.8 s one, for that very pair (rank 1, the heroic versions 50621 and 50736).
  "rogue:melee:assassination": { spec: "assassination", premade: 0, self: [], imbues: { 16: 57973, 17: 57968 } },
  // The Subtlety Rogue (17 Dec 2026): mod-playerbots' "subtlety pve" premade (playerbots.conf.dist PremadeSpecName.4.2, its link and glyphs
  // l.1971–1974). Instant Poison IX on the main hand, Deadly Poison IX on the off hand, as the Combat Rogue's: Wowhead's "Subtlety Rogue DPS
  // Talent Builds and Glyphs" (WotLK Classic, updated 2023/09/22, read 17 Dec 2026, https://www.wowhead.com/wotlk/guide/classes/rogue/subtlety/
  // dps-talent-builds-glyphs-pve): "[the main hand] with [spell=57968] … The offhand … have [spell=57973] on it".
  "rogue:melee:subtlety": { spec: "subtlety", premade: 2, self: [], imbues: { 16: 57968, 17: 57973 } },
  "priest:healer": { spec: "discipline", premade: 0, self: [48168], held: [48168] }, // Inner Fire, held on a runner (S7a2 Task 10)
  // The Holy Priest (17 Dec 2026): mod-playerbots' "holy pve" premade (PremadeSpecName.5.1, playerbots.conf.dist l.2000–2003); Inner Fire
  // held on a runner as the Discipline Priest's (its charges). No form: Holy has none in 3.3.5 (Chakra came with Cataclysm).
  "priest:healer:holy": { spec: "holy", premade: 1, self: [48168], held: [48168] },
  // Inner Fire held on a runner as the Discipline Priest's (its charges; 13 Dec 2026: a passive Inner Fire threw at the boss's first hit), Shadowform.
  "priest:ranged": { spec: "shadow", premade: 2, self: [48168, 15473], held: [48168] },
  "deathknight:tank": { spec: "blood", premade: 0, self: [48263] },        // Frost Presence (3.3.5's tank presence)
  "deathknight:melee": { spec: "frost", premade: 1, self: [48266] },       // Blood Presence
  // The Unholy Death Knight (17 Dec 2026): mod-playerbots' "unholy pve" (PremadeSpecName.6.2), in Blood Presence: Wowhead's "Unholy Death
  // Knight DPS Rotation, Cooldowns, and Abilities" (Deance, updated 2023/01/19, read 17 Dec 2026, https://www.wowhead.com/wotlk/guide/classes/
  // death-knight/unholy/dps-rotation-cooldowns-abilities-pve): Blood Presence is "the presence you'll spend the vast majority of your time in",
  // Unholy Presence only "in your opener to empower the attack speed of your" Summon Gargoyle. Its ghoul is a pet (Master of Ghouls 52143).
  // Its ghoul is out at the pull (17 Dec 2026): a permanent pet (Pet::IsPermanentPetFor PET l.2324–2325: a Death Knight's undead SUMMON_PET),
  // which mod-playerbots' Unholy strategy raises whenever the bot has none ("no pet" → "raise dead", PB UnholyDKStrategy.cpp l.91–92), so a
  // raid's Unholy bot comes to the boss with the ghoul of the trash before it; Raise Dead with Master of Ghouls clears its own cooldown
  // (spell_dk_raise_dead's RemoveSpellCooldown, DK l.2182). Raised long before the pull: its 4.5 s self stun is over, its energy full
  // (pet.ts summonPet at enable; an in-fight Raise Dead is petSummon.ts).
  "deathknight:melee:unholy": { spec: "unholy", premade: 2, self: [48266], pet: "ghoul" },
  // Water Shield held as the runner's own cast aura (its charges, as Lightning Shield's; 13 Dec 2026: a passive one threw at a boss hit).
  // Earthliving Weapon on the main hand before the pull (the full kit, 17 Dec 2026: every Restoration raider's imbue; Wowhead's Restoration
  // Shaman guide, https://www.wowhead.com/wotlk/guide/classes/shaman/restoration/healer-abilities-pve).
  "shaman:healer": { spec: "restoration", premade: 2, self: [57960], held: [57960], imbues: { 16: 51994 } },
  // Lightning Shield; Windfury Weapon on the main hand, Flametongue Weapon on the off hand (the imbues before the pull).
  // Lightning Shield held as the runner's own cast aura (its charges: Static Shock spends them).
  "shaman:melee": { spec: "enhancement", premade: 1, self: [49281], held: [49281], imbues: { 16: 58804, 17: 58790 } },
  // Water Shield, held as the healer's; Flametongue Weapon on the main hand before the pull (the full kit, 17 Dec 2026: Wowhead's Elemental
  // Shaman guide, https://www.wowhead.com/wotlk/guide/classes/shaman/elemental/dps-abilities-pve).
  "shaman:ranged": { spec: "elemental", premade: 0, self: [57960], held: [57960], imbues: { 16: 58790 } },
  "mage:ranged": { spec: "fire", premade: 1, self: [43046], carry: { 33312: 1 } },              // Molten Armor
  // The Frost Mage (17 Dec 2026): mod-playerbots' "frost pve" premade (playerbots.conf.dist PremadeSpecName.8.2, glyphs 42742 Frostbolt,
  // 50045 Eternal Water, 42751 Molten Armor; minors Arcane Intellect, Slow Fall, the Penguin). Molten Armor as the Fire Mage's (its glyph is
  // the premade's; wowtbc.gg's Frost Mage PvE guide, read 17 Dec 2026: "Use Molten Armor").
  // Its Water Elemental (PET_KINDS waterElemental) is out at the start: the glyph makes it permanent (70908's duration −1, a Pet saved as
  // PET_SAVE_AS_CURRENT, Player::SummonPet P l.9288–9292; Pet::IsPermanentPetFor PET l.2326–2327), and mod-playerbots summons it whenever
  // the bot has none ("no pet" → "summon water elemental", FrostMageStrategy.cpp l.33–39), so after a first pull it stands beside the bot.
  "mage:ranged:frost": { spec: "frost", premade: 2, self: [43046], pet: "waterElemental" },
  // The Arcane Mage (17 Dec 2026): mod-playerbots' "arcane pve" premade (playerbots.conf.dist PremadeSpecName.8.0, l.2099–2102). Molten
  // Armor as the Fire Mage's: the premade's Glyph of Molten Armor (PremadeSpecGlyph.8.0's 42751) and wowtbc.gg's "Arcane Mage PvE Guide -
  // Wrath Classic (WOTLK)" (read 17 Dec 2026, https://wowtbc.gg/wotlk/class-guides/arcane-mage/): "Use Molten Armor." One Mana Sapphire 33312
  // (Conjure Mana Gem's item at 80; its use 42987 Replenish Mana, three charges, item_template spellcharges_2 -3), conjured before the pull as
  // the warlock's Soul Shards are carried: Conjure Mana Gem itself is not on the bar (docs/GAPS.md).
  "mage:ranged:arcane": { spec: "arcane", premade: 0, self: [43046], carry: { 33312: 1 } },
  "warlock:ranged": { spec: "affliction", premade: 0, self: [47893], held: [47893], carry: { 6265: 3 }, pet: "felhunter" }, // Fel Armor; three Soul Shards
  "warlock:ranged:demonology": { spec: "demonology", premade: 1, self: [47893], held: [47893], carry: { 6265: 3 }, pet: "felguard" },
  // The Destruction Warlock (17 Dec 2026): mod-playerbots' "destro pve" (PremadeSpecName.9.2, conf l.2146–2149); Fel Armor held as the
  // Affliction warlock's; three Soul Shards (Shadowburn and Soul Fire each take one, Spell.dbc Reagent 6265); the Imp.
  "warlock:ranged:destruction": { spec: "destruction", premade: 2, self: [47893], held: [47893], carry: { 6265: 3 }, pet: "imp" },
  "druid:tank": { spec: "feral-bear", premade: 1, self: [9634] },          // Dire Bear Form
  "druid:healer": { spec: "restoration", premade: 2, self: [33891] },      // Tree of Life
  "druid:melee": { spec: "feral-cat", premade: 3, self: [768] },           // Cat Form
  // Moonkin Form. Its premade's minor Glyph of Typhoon (item 44922) is out for the Glyph of Dash 43674, the minor of mod-playerbots' other druid
  // premades (PremadeSpecGlyph.11.2–6): with 62135 Typhoon knocks nobody back (spell_dru_typhoon DRU l.1134–1150), and the owner's Saurfang 25
  // Heroic tactic (24 Dec 2026) lives on the Balance druids' knockback. The choice of the minor in its place is [I].
  "druid:ranged": { spec: "balance", premade: 0, self: [24858], glyphItems: { 44922: 43674 } },
};

/**
 * The spec forms (a self buff with SPELL_AURA_MOD_SHAPESHIFT) a unit may cast to put its sheet's form back after a charm took it
 * (Unit::SetCharmedBy U l.14487–14488 removes every shapeshift; nothing re-applies it at the end): charmed runners Task 4 [Fable, 7 Dec
 * 2026, Checkpoint A Q1: Tree of Life only; the Death Knight presences carry no shapeshift aura and stay]. Not in KITS: no button and no
 * rotation entry for a sheet self buff (Fable, 7 Dec 2026, Q1); bots.ts's form rule asks for it, the cast's hit restores the sheet
 * (cast.ts, charmAi.ts restoreForm). Another runner form lost to a charm is an error at the rule.
 */
export const FORM_RECASTS: ReadonlySet<number> = new Set([33891,
  // Every other spec form of SPECS (17 Dec 2026: a charmed Balance Druid lost Moonkin Form 24858): Cat Form 768, Dire Bear Form 9634,
  // Shadowform 15473, Defensive Stance 71 and Berserker Stance 2458, each a self MOD_SHAPESHIFT the charm removes (U l.14487–14488).
  24858, 768, 9634, 15473, 71, 2458,
  // The Arms Warrior's Battle Stance 2457 (17 Dec 2026), its sheet's MOD_SHAPESHIFT form 17 as the other stances.
  2457]);

/**
 * The stance self buffs a runner casts in the fight in place of its sheet's (stance.ts setStance, sheet.ts CharacterInput.stance): the
 * druid's forms, each an APPLY_AURA SPELL_AURA_MOD_SHAPESHIFT at the caster whose apply removes any other shapeshift (HandleAuraModShapeshift
 * SAE l.2099–2102) and whose removal leaves the caster form (l.2171–2184): Cat Form 768, Dire Bear Form 9634, Moonkin Form 24858, Tree of
 * Life 33891; and the Death Knight's presences, SPELL_SPECIFIC_PRESENCE (SI l.2222–2223), each exclusive with the others (SI l.1405–1445):
 * Frost Presence 48263, Unholy Presence 48265, Blood Presence 48266; and the warrior's stances, the MOD_SHAPESHIFT forms 17–19
 * (FORM_BATTLESTANCE … FORM_BERSERKERSTANCE): Battle Stance 2457, Defensive Stance 71, Berserker Stance 2458 (their rage kept, stance.ts
 * keptRage, SAE l.2205–2245); and the Shadow Priest's Shadowform 15473, FORM_SHADOW 28, whose removal leaves no form (l.2171–2174;
 * the toggles, 17 Dec 2026: the Shadow Priest leaves it with its button or by autoUnshift, clientInput.ts). Ours [I] (all classes goal,
 * 17 Dec 2026): a spell is here once its sheet in the stance is built (FORM_PASSIVES, SCRIPT_TRIGGERS); the others (Travel, Aquatic and
 * Flight Form) have no training use.
 */
export const STANCE_SPELLS: ReadonlySet<number> = new Set([768, 9634, 24858, 33891, 48263, 48265, 48266, 2457, 71, 2458, 15473]);

/**
 * The key of a class and role's spec in every per-spec table (SPECS, KITS, HUMAN_SPECS, MELEE_SPECS, ROTATION_SPELLS, Gear.ts GEAR, the
 * rotations' `spec`, characters.json `specs` and `enhancements`, …). The pair's default spec is keyed `class:role` (`mage:ranged`, whose
 * SpecDef.spec "fire" is its name); a further spec of the pair is keyed `class:role:spec` (`mage:ranged:arcane`). `spec` absent or the
 * default's name gives the short key; any other name gives the long key, which SPECS must hold. An unknown pair or spec is an error, never
 * the default.
 */
export function specKey(cls: string, role: string, spec?: string): string {
  const short = `${cls}:${role}`;
  const def = SPECS[short];
  if (!def) throw new Error(`no spec for a ${cls} playing ${role}`);
  if (spec === undefined || spec === def.spec) return short;
  const long = `${short}:${spec}`;
  if (!SPECS[long]) throw new Error(`no spec "${spec}" for a ${cls} playing ${role}`);
  return long;
}

/** specKey of a unit or raid member (its cls, role and spec); one without a class or a role is an error. */
export function specKeyOf(x: { readonly cls?: string | undefined; readonly role?: string | undefined; readonly spec?: string | undefined }): string {
  if (x.cls === undefined || x.role === undefined) throw new Error(`no spec key without a class and a role (cls ${x.cls}, role ${x.role})`);
  return specKey(x.cls, x.role, x.spec);
}

/** The spec names a class and role can play (SpecDef.spec), the default first; an unknown pair is an error. */
export function specsOf(cls: string, role: string): string[] {
  const short = specKey(cls, role);
  return [SPECS[short]!.spec, ...Object.keys(SPECS).filter((k) => k.startsWith(`${short}:`)).map((k) => SPECS[k]!.spec)];
}

// The scheme's invariant: a long key `class:role:spec` names its own SpecDef.spec, its pair has a default, and no long key repeats the
// default's name (that spec is the short key's).
for (const [key, def] of Object.entries(SPECS)) {
  const parts = key.split(":");
  if (parts.length === 2) continue;
  const short = `${parts[0]}:${parts[1]}`;
  if (parts.length !== 3 || parts[2] !== def.spec) throw new Error(`specs.ts SPECS["${key}"]: a further spec is keyed class:role:<its spec "${def.spec}">`);
  if (!SPECS[short]) throw new Error(`specs.ts SPECS["${key}"]: no default spec ${short}`);
  if (SPECS[short]!.spec === def.spec) throw new Error(`specs.ts SPECS["${key}"]: the default spec of ${short} is keyed ${short}`);
}

export const specOf = (cls: string, role: Role, spec?: string): SpecDef => SPECS[specKey(cls, role, spec)]!;

/** The Alliance races' passive spells that change a sheet (the client's racial skill lines). */
export const RACIALS: Readonly<Record<number, readonly number[]>> = {
  1: [20598, 20597, 20864], // Human: The Human Spirit (+3 % spirit); Sword and Mace Specialization (+3 expertise with them)
  3: [59224, 20595],        // Dwarf: Mace Specialization (+5 expertise with maces), Gun Specialization (+1 % crit with guns)
  4: [20582],               // Night Elf: Quickness (attackers' melee and ranged hit −2 %, SPELL_AURA_MOD_ATTACKER_*_HIT_CHANCE)
  7: [20591],               // Gnome: Expansive Mind (+5 % intellect)
  11: [28878],              // Draenei: Heroic Presence (+1 % hit)
};

/**
 * [I] The S0 set: a standard 10-player raid's buffs, fixed, highest ranks; checked by name in Spell.dbc when the data is made. Since
 * S5a3 a run's buffs come from its raid's composition (raidBuffs.ts); this set is only sheetOf's default outside a raid (the tests and
 * the parity tools, whose reference characters were captured with it).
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
 * The ICC zone buff's ranks by percent (Spell.dbc, read 17 Dec 2026: each rank's effect 0 MOD_INCREASE_HEALTH_PERCENT 133, effect 1
 * MOD_DAMAGE_PERCENT_DONE 79 of all schools (misc 127), effect 2 MOD_HEALING_DONE_PERCENT 136 (misc 127), all at the percent):
 * Strength of Wrynn for the Alliance, Hellscream's Warsong for the Horde. AzerothCore's config ICC.Buff.Alliance / ICC.Buff.Horde name one
 * rank each (WorldConfig.cpp l.657–658). The engine's buff is src/engine/iccBuff.ts.
 */
export const STRENGTH_OF_WRYNN: Readonly<Record<number, number>> = { 5: 73762, 10: 73824, 15: 73825, 20: 73826, 25: 73827, 30: 73828 };
export const HELLSCREAMS_WARSONG: Readonly<Record<number, number>> = { 5: 73816, 10: 73818, 15: 73819, 20: 73820, 25: 73821, 30: 73822 };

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
  // FORM_GHOSTWOLF (SAE l.1433–1435): 67116's MOD_MINIMUM_SPEED 305 (movement.ts pace). The shamans' Ghost Wolf 2645, held in the fight
  // (character/held.ts folds its MOD_SHAPESHIFT into the sheet's form; 17 Dec 2026, the charm tables' fast-run slot).
  16: { spells: [67116] },
  17: { spells: [21156] },                             // FORM_BATTLESTANCE
  18: { spells: [7376] },                              // FORM_DEFENSIVESTANCE
  19: { spells: [7381] },                              // FORM_BERSERKERSTANCE
  28: { spells: [49868, 71167] },                      // FORM_SHADOW
  31: { spells: [24905, 69366] },                      // FORM_MOONKIN
  // FORM_METAMORPHOSIS 22 (UnitDefines.h l.94; the Demonology Warlock's Metamorphosis 47241, held in the fight, 17 Dec 2026): 54817 and
  // 54879 (SAE l.1421–1424, cast on apply l.1450–1462, removed on unapply l.1615–1654).
  22: { spells: [54817, 54879] },
};

/**
 * Master Shapeshifter's boosts (HandleShapeshiftBoosts SAE l.1575–1608): in a form, the talent's DUMMY of family 0 and SpellIconID 2851
 * at effect 0 (GetDummyAuraEffect(SPELLFAMILY_GENERIC, 2851, 0): 48411, 48412) casts the form's spell with the talent's amount as its base
 * point 0 (CastCustomSpell; SetSpellValue's CalcBaseValue takes the DieSides 1 back off, S l.8843–8845, SI l.525–531), by the form:
 * cat 48420 (MOD_CRIT_PERCENT, l.1570–1574), bear and dire bear 48418 (MOD_DAMAGE_PERCENT_DONE physical, l.1579–1583), moonkin 48421
 * (MOD_DAMAGE_PERCENT_DONE nature and arcane, l.1593–1597), Tree of Life 48422 (MOD_HEALING_DONE_PERCENT, l.1602–1607). Another form is an
 * error (sheet.ts). tools/character-data.ts exports the spells.
 */
export const MASTER_SHAPESHIFTER = { family: 0, icon: 2851, forms: { 1: 48420, 5: 48418, 8: 48418, 31: 48421, 2: 48422 } as Readonly<Record<number, number>> } as const;

/**
 * Survival of the Fittest in the bear forms (HandleShapeshiftBoosts SAE l.1585–1590; the kit comparison of 20 Dec 2026 found a bear's armour a
 * fifth short without it): the first MOD_TOTAL_STAT_PERCENTAGE effect 0 of SPELLFAMILY_DRUID 7 with SpellIconID 961 casts 62069 with its
 * spell's effect 2 (33 at rank 3) as base point 0.
 */
export const SURVIVAL_OF_THE_FITTEST = { family: 7, icon: 961, spell: 62069, forms: [5, 8] } as const;

/** Leader of the Pack: the talent (17007) makes a cat or bear cast 24932 (l.1492–1497). */
export const LEADER_OF_THE_PACK = { talent: 17007, aura: 24932 } as const;

/**
 * Spells a self buff casts through its script, by the buff (the triggered aura is on the holder while
 * the buff is): the Death Knight's presences (spell_dk_presence, spell_dk.cpp l.1974–2011): Blood
 * Presence 63611, Frost Presence 61261 (+8 % stamina), Unholy Presence 49772. [I] The Improved
 * presences' cross effects (in another presence) are not modelled yet. And by a talent (sheet.ts: when it fits): Feral Swiftness 17002 and
 * 24866 cast 24867 and 24864, the dodge in cat and bear (spell_dru_feral_swiftness, DRU l.209–231; the Feral Druid, 11 Dec 2026).
 */
export const SCRIPT_TRIGGERS: Readonly<Record<number, readonly number[]>> = {
  48266: [63611],
  48263: [61261],
  48265: [49772],
  17002: [24867],
  24866: [24864],
};

/**
 * A class's own passive spells that change a sheet (learnt with the class, not talents), found by the
 * parity check against the reference server: the Death Knight's Forceful Deflection (49410: a quarter
 * of strength as parry rating). Rune Strike's enabling aura 56816 (SkillLineAbility.dbc row 19641: skill
 * line 771, AcquireMethod 2, learned with the skill line as 49410's row 17035 is): it procs 56817 on a dodge
 * or a parry (spell_proc HitMask 48). Runic Focus 61455 (S2b, the spell parity at the dummies: an Icy Touch crit of 200 %):
 * ADD_PCT_MODIFIER SPELLMOD_CRIT_DAMAGE_BONUS +100 % for its class mask, "a Death Knight's spells cause double damage on
 * critical hits" (Unit::SpellCriticalDamageBonus U l.9199–9235 applies the mod to the 50 % bonus, l.9227–9229). The list is complete against
 * SkillLineAbility.dbc (19 Dec 2026, every passive row of AcquireMethod 1 or 2 of a class's skills, Player::learnSkillRewardedSpells
 * P l.12281–12326), but for the rows that change nothing here: the defence states (5301, 13358, 16092, 24949, 32215, 45903 and their
 * 5302, 24948, 32216, 45904, markers without an effect; the aura states themselves are the engine's), the rows of amount 0 (45471, 66530),
 * the dummies 59921 and 59879, and Improved Enslave Demon 18822 (no such spell in a kit).
 */
export const CLASS_PASSIVES: Readonly<Record<string, readonly number[]>> = {
  // Advantaged State 34082 (19 Dec 2026, found by the kit parity: every ranged attack time 15 % too long): SkillLineAbility.dbc row 15148
  // gives it to the hunter (ClassMask 4) with skill line 183, AcquireMethod 2: MOD_RANGED_HASTE +15 % (HandleAuraModRangedHaste SAE
  // l.4860–4868), and a proc of the marker 34084.
  hunter: [34082],
  // Judgement Anti-Parry/Dodge Passive 60091 (19 Dec 2026): skill line 184 (Retribution), AcquireMethod 2: IGNORE_COMBAT_RESULT, so a
  // judgement is neither dodged nor parried.
  paladin: [60091],
  // Flame Shock Passive 75461 (19 Dec 2026): skill line 375 (Elemental Combat), AcquireMethod 2: ABILITY_PERIODIC_CRIT, Flame Shock's ticks
  // can crit (CalcPeriodicCritChance SAE l.1060–1080).
  shaman: [75461],
  deathknight: [49410, 56816, 61455],
  // Savage Defense 62600 (learnt at 40 with the class; the Feral Druid as a bear, 11 Dec 2026): its stances hold it to the bear forms; on a
  // crit it procs the absorb 62606 (spell_dru_savage_defense).
  druid: [62600],
  // Deep Freeze Immunity State 71761 (the Frost Mage, 17 Dec 2026): SkillLineAbility.dbc row 21382 gives it to the mage (ClassMask 128) with
  // skill line 6 (SKILL_FROST), AcquireMethod 2 (LEARNED_ON_SKILL_LEARN), learnt with the skill as Rogue Passive is; its PROC_TRIGGER_SPELL
  // casts Deep Freeze's damage 71757 when Deep Freeze meets a stun-immune creature (spell_mage_deep_freeze_immunity_state, MAG l.1620–1639).
  mage: [71761],
  // Rogue Passive (DND) 21184 (17 Dec 2026, found by the storm start's charge test): SPELL_AURA_MOD_THREAT -29 % for every school
  // (Spell.dbc: effect 6, aura 10, BasePoints -30 with DieSides 1, misc 127). SkillLineAbility.dbc row 12039 gives it to the rogue
  // (ClassMask 8) with skill line 38 (SKILL_COMBAT, SharedDefines.h l.3102), AcquireMethod 2 (LEARNED_ON_SKILL_LEARN, DBCEnums.h
  // l.361); every rogue has that skill from creation (playercreateinfo_skills.sql l.55, "Rogue - Combat") and
  // Player::learnSkillRewardedSpells teaches it (Player.cpp l.12281–12326). Her threat is 0.71 of her damage (TM l.733–753).
  rogue: [21184],
  // Stance Mastery 12678 (a trainer spell of SpellIconID 139, family 4; 17 Dec 2026): the rage a warrior keeps at a stance change
  // (HandleAuraModShapeshift SAE l.2216–2226 reads it from the spell map; stance.ts setStance).
  warrior: [12678],
  // Chaos Bolt Passive 58284 (the Destruction Warlock, 17 Dec 2026): SkillLineAbility.dbc row 19982 gives it to the warlock (ClassMask 256)
  // with skill line 593 (Destruction), AcquireMethod 2 (LEARNED_ON_SKILL_LEARN), so every warlock holds it. Its effect 1 after SIC
  // l.4003–4012: MOD_ABILITY_IGNORE_TARGET_RESIST +100 % for Chaos Bolt (class mask [1] 0x20000), the partial resist undone (U l.2388–2401).
  // Demonic Immolate 75445 (19 Dec 2026): the same skill line and method: ABILITY_PERIODIC_CRIT for Immolate (family 5, mask 0x4).
  warlock: [58284, 75445],
};

/**
 * The class interrupts (Spell.dbc: range, and the cooldown from RecoveryTime or CategoryRecoveryTime). `lock`: the school
 * lock of its SPELL_EFFECT_INTERRUPT_CAST, the spell's duration (Spell.dbc DurationIndex, read 24 Nov 2026; EffectInterruptCast
 * SE l.3961–3964: ModSpellDuration changes it only by a mechanic or dispel duration aura on the target, which no module unit
 * holds). Silencing Shot has no INTERRUPT_CAST (effects 31, 6): its SPELL_AURA_MOD_SILENCE ends a cast with PreventionType
 * SILENCE (HandleAuraModSilence SAE l.3167–3184) and locks no school: `lock` null. bots.ts casts them (its table path, or the
 * runner for a kit that holds one); tools/character-data.ts exports their records for the immunity checks (spells/immunity.ts).
 * `talent`: the interrupt is a talent (the premade's link, characters.json specs[key].talents): a spec whose premade lacks it has no
 * interrupt (Silencing Shot 34490 is the Marksmanship Hunter's; the Survival Hunter's premade "surv pve" has none, 17 Dec 2026).
 */
export const INTERRUPT: Readonly<Record<string, { spell: number; range: number; cooldown: number; lock: number | null; talent?: true }>> = {
  deathknight: { spell: 47528, range: 5, cooldown: 10000, lock: 4000 },  // Mind Freeze (SpellDuration 35)
  rogue: { spell: 1766, range: 5, cooldown: 10000, lock: 5000 },         // Kick (28)
  warrior: { spell: 6552, range: 5, cooldown: 10000, lock: 4000 },       // Pummel (35)
  mage: { spell: 2139, range: 30, cooldown: 24000, lock: 8000 },         // Counterspell (31)
  hunter: { spell: 34490, range: 35, cooldown: 20000, lock: null, talent: true }, // Silencing Shot (its silence: 3 s, 27)
  warlock: { spell: 19647, range: 30, cooldown: 24000, lock: 6000 },     // Spell Lock (the felhunter's; 32)
  shaman: { spell: 57994, range: 25, cooldown: 6000, lock: 2000 },       // Wind Shear (39)
};

/**
 * Each spec's castable spells for the spell runner (stage S1, docs/superpowers/specs/
 * 2026-11-22-spell-runner-s1-design.md), at their level-80 ranks, plus the spells they trigger. The
 * Fire Mage: Fireball 42833, Pyroblast 42891, Scorch 42859, Fire Blast 42873, Living Bomb 55360 and its
 * explosion 55362 (the ranks spell_bonus_data names); Evocation 12051 (a self channel, the rotation's mana; S1b).
 * The Blood Death Knight (S2a1–S2a2): Blood Strike 49930, Rune Tap 48982, Plague Strike 49921, Icy Touch 49909, Heart
 * Strike 55262, Death Strike 49924, Blood Boil 49941, Death and Decay 49938, Rune Strike 56815, Dark Command 56222, Vampiric
 * Blood 55233, Icebound Fortitude 48792; S2a3 [Fable, 24 Nov 2026], for the guide's sustained rotation and the playbook's
 * interrupt rule: Mind Freeze 47528, Pestilence 50842, Blood Tap 45529, Empower Rune Weapon 47568; S2c1 Task 12 [Fable, 24 Nov 2026],
 * the guides' spender at full runic power without a Rune Strike: Death Coil 49895 (rank 5; its damage 47632 is its script's,
 * scripts/deathknight.ts spell_dk_death_coil). Frost Presence 48263 is
 * not castable in S2: the sheet holds it as its self buff
 * (SPECS.self), and a cast where the sheet does not hold it would apply it in the fight, whose AfterEffectApply casts 61261
 * (MOD_TOTAL_STAT_PERCENTAGE, not built: scripts/deathknight.ts spell_dk_presence). The kit check cannot see that throw (the
 * script declares no cast), so the spell stays out of the kit, and the human's HUD (S2c) does not offer it (runner.ts
 * "Not in S2").
 * The Restoration Druid (S3a, docs/superpowers/plans/2026-11-25-resto-druid-s3a1.md and -s3a2.md): Healing Touch 48378, Rejuvenation 48441,
 * Regrowth 48443, Lifebloom 48451, Swiftmend 18562, Innervate 29166, Nourish 50464, Wild Growth 53251, Tranquility 48447, Nature's Swiftness
 * 17116, Barkskin 22812, Remove Curse 2782: the spec's kit. Tree of Life 33891 stays the sheet's self buff (SPECS.self, Fable's decision 4,
 * 25 Nov 2026); Survival Instincts 61336 is feral (defensiveTable.ts, Fable's decision 6). The full premade enables (S3a2 Task 20).
 */
export const KITS: Readonly<Record<string, readonly number[]>> = {
  // The crowd control stage (17 Dec 2026: the controls raiders use on ICC's trash and adds; each spell is in the premade's known list, and
  // Wowhead's class guides quoted at each kit name it among the spec's utility): Sap 51724 (rogue), Fear 6215 (warlock), Polymorph 12826
  // (mage), Hex 51514 (every shaman), Hibernate 18658 (Restoration and Balance), Shackle Undead 10955 (both priests), each the last of its
  // kit. Their creature types (TargetCreatureType, clientTargets.ts clientCreatureType) and the creature_immunities decide who takes them;
  // a creature with an AI takes none but a stun or root on a Blood Beast (auras.ts; docs/GAPS.md "The crowd control stage"). Wyvern Sting is
  // a Survival talent (not the Marksmanship premade's); Frost Trap 13809 is the hunter's (below; the guide's "crowd control with either Frost
  // Trap or Freezing Trap").
  // The Elemental Shaman (manual starter): Lightning Bolt 49238, Chain Lightning 49271, Flame Shock 49233, Lava Burst 60043, Earth Shock
  // 49231, Frost Shock 49236, Elemental Mastery 16166, Wind Shear 57994, Purge 8012, Water Shield 57960, Lightning
  // Shield 49281 (the guides' ICC kit: Lava Burst on Flame Shock, Lightning Bolt filler, Chain Lightning on packs). Thunderstorm 59159 is
  // out: its caster area (22/15) beside an energize at the caster (1) is not built. Its totems (17 Dec 2026, src/engine/totems.ts): Stoneskin
  // 58753, Totem of Wrath 57722 (the talent's top rank), Mana Spring 58774 and Wrath of Air 3738 (mod-playerbots' Elemental totems, PB
  // Bot/Factory/AiFactory.cpp l.333–334; wowtbc.gg's Elemental guide keeps Totem of Wrath, Mana Spring and Wrath of Air), and Searing
  // Totem 58704 (the guide's fire totem when Totem of Wrath's buffs come from someone else).
  // The Restoration Shaman, a manual starter (11 Dec 2026, a stand-in for Khaonan, raid.ts standInOf): Riptide 61301, Chain Heal 55459,
  // Healing Wave 49273, Lesser Healing Wave 49276, Earth Shield 49284, Nature's Swiftness 16188, Tidal Force 55198, Cleanse Spirit 51886,
  // Water Shield 57960, Wind Shear 57994; Earthliving Weapon is the premade's enchant. Its totems (17 Dec 2026, src/engine/totems.ts):
  // Stoneskin 58753, Flametongue 58656, Healing Stream 58757 and Wrath of Air 3738 (wowtbc.gg's Restoration guide), Mana Spring 58774
  // (mod-playerbots' Restoration water totem, PB Bot/Factory/AiFactory.cpp l.335–336) and the talent's Mana Tide Totem 16190.
  // The Fury Warrior, a manual starter (11 Dec 2026, in Berserker Stance, SPECS self 2458): Bloodthirst 23881, Whirlwind 1680, Slam 47475,
  // Heroic Strike 47450, Cleave 47520, Execute 47471, Berserker Rage 18499, Recklessness 1719, Death Wish 12292, Battle Shout 47436, Pummel
  // 6552, Bloodrage 2687, Heroic Fury 60970, and Sunder Armor 7386: the warrior's provision 58567 (providers' `via`) comes from his own
  // casts, not a fixed share. Rage is spells/rage.ts.
  // The full kit (17 Dec 2026): Demoralizing Shout 47437, Heroic Throw 57755, Shattering Throw 64382 (spell_warr_shattering_throw), Intercept
  // 20252 (charge.ts), Enraged Regeneration 55694 (castable.ts hasEnrageState), Retaliation 20230 (spell_warr_retaliation), the stances
  // Battle 2457, Defensive 71 and Berserker 2458 (stance.ts setStance), Taunt 355, Challenging Shout 1161, Thunder Clap 47502. The list follows https://www.wowhead.com/wotlk/guide/classes/warrior/fury/rotation-cooldowns-pve-dps (its text did not come through the web tool, 17 Dec 2026)
  // and mod-playerbots' Ai/Class/Warrior/Strategy/FuryWarriorStrategy.cpp and GenericWarriorStrategy.cpp; only the premade's spells (characters.json specs known and talents).
  // Charge 11578 in Battle Stance before the fight (SPELL_ATTR0_NOT_IN_COMBAT_ONLY_PEACEFUL: the fight's combat, runes.ts inCombatAt).
  // Left out (docs/GAPS.md): Intervene 3411 (SPELL_AURA_ADD_CASTER_HIT_TRIGGER 111), Piercing
  // Howl, Intimidating Shout, Victory Rush, Disarm, Rend, Overpower.
  // Commanding Shout 47440 (18 Dec 2026, the kits' gaps): MOD_INCREASE_HEALTH_2 230 is built (stamina.ts updateMaxHealth2, HandleAuraModIncreaseMaxHealth
  // SAE l.4511–4532). Warcraft Tavern's warrior guides (Nevermore, read 18 Dec 2026; https://www.warcrafttavern.com/wotlk/guides/pve-fury-warrior-dps/,
  // /pve-arms-warrior-dps/, /pve-protection-warrior-tank/): with three paladins Battle Shout adds nothing and the warrior "should use Commanding
  // Shout instead"; the tank uses it when no warlock brings Blood Pact (the two do not stack). Clicked, after the kit.
  // Hamstring 1715 (25 Dec 2026, the Lich King's Val'kyrs), clicked, after the kit.
  "warrior:melee": [23881, 1680, 47475, 47450, 47520, 47471, 18499, 1719, 12292, 47436, 6552, 2687, 60970, 7386, 47437, 57755, 64382, 20252, 55694, 20230, 2457, 71, 2458, 355, 1161, 47502, 11578, 47440, 1715],
  // The Arms Warrior (17 Dec 2026), in Battle Stance (SPECS self 2457): Wowhead's "Arms Warrior DPS Rotation, Cooldowns, and Abilities"
  // (Babyhoof, modified 2022-09-26, read 17 Dec 2026, https://www.wowhead.com/wotlk/guide/classes/warrior/arms/dps-rotation-cooldowns-abilities-pve):
  // its rotation Rend 47465, Overpower 7384, Mortal Strike 47486, Execute 47471, Slam 47475, Heroic Strike 47450, Bladestorm 46924, Sunder
  // Armor 7386; its AoE Sweeping Strikes 12328, Thunder Clap 47502, Cleave 47520; its cooldowns Recklessness 1719 and Shattering Throw 64382;
  // its defensive Enraged Regeneration 55694; its utility Battle Shout 47436 and Pummel 6552 (Berserker Stance: "a stance dance is required").
  // The keyed row is the rotation's. Then the Fury Warrior's shared class utility that the premade knows: Bloodrage 2687, Berserker Rage
  // 18499, Retaliation 20230, Demoralizing Shout 47437, Heroic Throw 57755, Intercept 20252, Charge 11578 (Juggernaut 64976: in combat too,
  // spell_warr_charge), Taunt 355, Challenging Shout 1161, Whirlwind 1680, the stances 2457, 71 and 2458. Not Bloodthirst, Death Wish or
  // Heroic Fury (Fury talents the premade lacks). Left out (docs/GAPS.md):
  // Hamstring, Piercing Howl, Intimidating Shout, Victory Rush, Disarm, Intervene.
  // Commanding Shout 47440 (18 Dec 2026, the kits' gaps): MOD_INCREASE_HEALTH_2 230 is built (stamina.ts updateMaxHealth2, HandleAuraModIncreaseMaxHealth
  // SAE l.4511–4532). Warcraft Tavern's warrior guides (Nevermore, read 18 Dec 2026; https://www.warcrafttavern.com/wotlk/guides/pve-fury-warrior-dps/,
  // /pve-arms-warrior-dps/, /pve-protection-warrior-tank/): with three paladins Battle Shout adds nothing and the warrior "should use Commanding
  // Shout instead"; the tank uses it when no warlock brings Blood Pact (the two do not stack). Clicked, after the kit.
  "warrior:melee:arms": [47465, 7384, 47486, 47471, 47475, 47450, 46924, 12328, 47520, 7386, 47436, 6552, 47502, 1719, 64382, 55694, 2687,
    18499, 20230, 47437, 57755, 20252, 11578, 355, 1161, 1680, 2457, 71, 2458, 47440, 1715],
  // The Combat Rogue, a manual starter (11 Dec 2026): Sinister Strike 48638, Eviscerate 48668, Slice and Dice 6774, Rupture 48672, Expose
  // Armor 8647, Kick 1766, Adrenaline Rush 13750, Blade Flurry 13877, Feint 48659, Evasion 26669, Cloak of Shadows 31224, Sprint 11305,
  // Kidney Shot 8643. Energy and combo points are spells/runner.ts and spells/combo.ts. Killing Spree 51690 (spell_rog_killing_spree) and
  // Tricks of the Trade 57934 (spell_rog_tricks_of_the_trade) since 17 Dec 2026 (scripts/rogue.ts).
  // The full bar (17 Dec 2026; the list: Wowhead's Combat Rogue abilities guide,
  // https://www.wowhead.com/wotlk/guide/classes/rogue/combat/dps-rotation-cooldowns-abilities-pve, and mod-playerbots' rogue actions,
  // .pb-build/modules/mod-playerbots/src/Ai/Class/Rogue): + Gouge 1776 (the target must face the rogue, castable.ts), Blind 2094 (a confuse,
  // the inert dummy and a player: auras.ts), Vanish 26889 (spells/stealth.ts sanctuary, scripts/rogue.ts), Stealth 1784 (spells/stealth.ts:
  // the held form 30 and its break rules), Cheap Shot 1833, Ambush 48691, Garrote 48676 (from stealth; Ambush and Garrote from behind),
  // Backstab 48657 (from behind; a dagger, which the premade's axes are not since 17 Dec 2026, Gear.ts: CheckItems refuses it), Shiv 5938, Fan of Knives 51723; Sap 51724 since the crowd control stage
  // (TargetCreatureType 71: the dummy is mechanical, the cultists are immune to MECHANIC_SAPPED, and every trained target is in combat once
  // the fight is on, SPELL_ATTR1_ONLY_PEACEFUL_TARGETS: it lands only before a pull on a humanoid). Not built or left out (docs/GAPS.md): Dismantle 51722 (the disarm auras 67, 254, 278 on a creature), Deadly Throw (a thrown weapon; the premade carries a crossbow), Envenom (built for the Assassination Rogue below, 17 Dec 2026; it needs Deadly Poison on the target, TargetAuraState 16), Distract.
  "rogue:melee": [48638, 48668, 6774, 48672, 8647, 1766, 13750, 13877, 48659, 26669, 31224, 11305, 8643, 1776, 2094, 26889, 1784, 1833, 48691, 48676, 48657, 5938, 51723, 51690, 57934, 51724],
  // The Subtlety Rogue (17 Dec 2026): Wowhead's "Subtlety Rogue DPS Rotation, Cooldowns, and Abilities" (WotLK Classic, Simonize, updated
  // 2022/08/09, read 17 Dec 2026, https://www.wowhead.com/wotlk/guide/classes/rogue/subtlety/dps-rotation-cooldowns-abilities-pve; its text is
  // the page's embedded guide markup) and mod-playerbots' rogue actions (.pb-build/modules/mod-playerbots/src/Ai/Class/Rogue), only the
  // premade's spells (characters.json specs known and talents). The keyed row, the guide's rotation and cooldowns: Hemorrhage 48660 ("a very
  // cheap combo point builder"), Eviscerate 48668, Slice and Dice 6774, Rupture 48672, Expose Armor 8647 (its "highest priority debuff"), Shadow
  // Dance 51713, Ambush 48691 and Garrote 48676 (in the dance), Shadowstep 36554, Premeditation 14183, Preparation 14185, Vanish 26889 ("into
  // Master of Subtlety"); then Stealth 1784, Tricks of the Trade 57934, Kick 1766, and the class's shared spells of the Combat Rogue's bar:
  // Backstab 48657, Sinister Strike 48638, Fan of Knives 51723 (the guide's AoE at six enemies), Feint 48659, Evasion 26669, Cloak of Shadows
  // 31224, Sprint 11305, Kidney Shot 8643, Cheap Shot 1833, Gouge 1776, Blind 2094, Shiv 5938, Sap 51724. Not the premade's talents: Ghostly
  // Strike (the guide's), Adrenaline Rush, Blade Flurry, Killing Spree, Cold Blood. Left out (docs/GAPS.md): Dismantle, Deadly Throw, Envenom,
  // Distract, as the Combat Rogue's.
  "rogue:melee:subtlety": [48660, 48668, 6774, 48672, 8647, 51713, 48691, 48676, 36554, 14183, 14185, 26889, 1784, 57934, 1766, 48657, 48638, 51723,
    48659, 26669, 31224, 11305, 8643, 1833, 1776, 2094, 5938, 51724],
  // The Assassination Rogue (17 Dec 2026; mod-playerbots' "as pve" premade, PremadeSpecName.4.0): the list is Wowhead's "Assassination Rogue
  // DPS Rotation, Cooldowns, and Abilities" (Simonize, updated 2023/09/07, read 17 Dec 2026,
  // https://www.wowhead.com/wotlk/guide/classes/rogue/assassination/dps-rotation-cooldowns-abilities-pve): its rotation Mutilate 48666, Envenom
  // 57993, Slice and Dice 6774, Hunger for Blood 51662 and Rupture 48672 (the bleed Hunger for Blood needs), Expose Armor 8647 in a raid without
  // a warrior; its cooldowns Cold Blood 14177 and Vanish 26889 (into Overkill); Tricks of the Trade 57934 every 30 s; Fan of Knives 51723 from
  // six enemies; then the abilities it lists, the Combat Rogue's shared ones: Kick 1766, Feint 48659, Evasion 26669, Cloak of Shadows 31224,
  // Sprint 11305, Kidney Shot 8643, Eviscerate 48668, Sinister Strike 48638, Backstab 48657 (a dagger: the premade's), Gouge 1776, Blind 2094,
  // Stealth 1784, Cheap Shot 1833, Ambush 48691, Garrote 48676, Shiv 5938, Sap 51724. The talents' passives (Seal Fate, Focused Attacks, Master
  // Poisoner, Overkill, Cut to the Chase, Murder, …) are the sheet's (scripts/rogue.ts). Left out (docs/GAPS.md): as the Combat Rogue's,
  // Dismantle 51722, Deadly Throw and Distract.
  "rogue:melee:assassination": [48666, 57993, 6774, 51662, 48672, 8647, 14177, 57934, 26889, 1766, 51723, 48659, 26669, 31224, 11305, 8643, 48668,
    48638, 48657, 1776, 2094, 1784, 1833, 48691, 48676, 5938, 51724],
  // The Protection Warrior, a manual starter (11 Dec 2026, in Defensive Stance, SPECS self 71): Shield Slam 47488, Revenge 57823, Devastate
  // 47498, Thunder Clap 47502, Shockwave 46968, Concussion Blow 12809, Heroic Strike 47450, Cleave 47520, Shield Block 2565, Taunt 355,
  // Shield Wall 871, Last Stand 12975, Demoralizing Shout 47437, Shield Bash 72, Spell Reflection 23920, Bloodrage 2687, and his provisions'
  // casts: Battle Shout 47436 and Sunder Armor 7386 (providers' `via`).
  // The full kit (17 Dec 2026): Heroic Throw 57755, Charge 11578 and Intercept 20252 in any stance and in combat (Warbringer 57499; charge.ts,
  // spell_warr_charge), Challenging Shout 1161, Mocking Blow 694 (spell_warr_mocking_blow), Berserker Rage 18499, Enraged Regeneration 55694,
  // Vigilance 50720 (spell_warr_vigilance), the stances Battle 2457 and Berserker 2458, Retaliation 20230, Shattering Throw 64382,
  // Recklessness 1719, Pummel 6552. The list follows https://www.wowhead.com/wotlk/guide/classes/warrior/protection/rotation-cooldowns-pve-tank (its text did not come through the web tool, 17 Dec 2026)
  // and mod-playerbots' Ai/Class/Warrior/Strategy/TankWarriorStrategy.cpp and GenericWarriorStrategy.cpp; only the premade's spells (characters.json specs known and talents).
  // Left out (docs/GAPS.md): Intervene 3411 (as the Fury Warrior's), Disarm, Intimidating Shout, Victory Rush.
  // Commanding Shout 47440 (18 Dec 2026, the kits' gaps): MOD_INCREASE_HEALTH_2 230 is built (stamina.ts updateMaxHealth2, HandleAuraModIncreaseMaxHealth
  // SAE l.4511–4532). Warcraft Tavern's warrior guides (Nevermore, read 18 Dec 2026; https://www.warcrafttavern.com/wotlk/guides/pve-fury-warrior-dps/,
  // /pve-arms-warrior-dps/, /pve-protection-warrior-tank/): with three paladins Battle Shout adds nothing and the warrior "should use Commanding
  // Shout instead"; the tank uses it when no warlock brings Blood Pact (the two do not stack). Clicked, after the kit.
  "warrior:tank": [47488, 57823, 47498, 47502, 46968, 12809, 47450, 47520, 2565, 355, 871, 12975, 47437, 72, 23920, 2687, 47436, 7386, 57755, 11578, 20252, 1161, 694, 18499, 55694, 50720, 2457, 2458, 20230, 64382, 1719, 6552, 47440],
  // The full kits (17 Dec 2026, the owner's goal "all the spells for all the classes there, so that people can actually play the roles like they
  // know them"): each spec's starter, appended so the keyed row (actionBar.ts: the first 12) stays, with what an ICC 25 raider of the spec has
  // on the bars and the premade knows (characters.json specs[key].known and talents). Lists: Wowhead's WotLK Classic ability guides
  // (https://www.wowhead.com/wotlk/guide/classes/shaman/restoration/healer-abilities-pve,
  // https://www.wowhead.com/wotlk/guide/classes/shaman/elemental/dps-abilities-pve,
  // https://www.wowhead.com/wotlk/guide/classes/shaman/enhancement/dps-abilities-pve,
  // https://www.wowhead.com/wotlk/guide/classes/warlock/affliction/dps-abilities-pve); second source mod-playerbots' strategies
  // (.pb-build/modules/mod-playerbots/src/Ai/Class/Shaman, Warlock). The raid is Alliance (heroism.ts): Heroism 32182, not Bloodlust.
  // The totems and Mana Tide (17 Dec 2026, src/engine/totems.ts) are appended last, as the comments above the starters list them; Call of the
  // Elements is not built. The charm stage's spells (17 Dec 2026) join the
  // bars after its merge: Thunderstorm 59159 (Elemental), Ghost Wolf 2645 (every shaman), Curse of Doom 47867 and Shadowflame 61290 (the
  // warlock). Left out with reasons: docs/GAPS.md (the warlock's and shaman's sections).
  // + Restoration: Heroism 32182, Purge 8012, and the damage spells Lightning Bolt 49238, Chain Lightning 49271, Flame Shock 49233, Earth Shock
  // 49231, Frost Shock 49236 (clicked). Earthliving Weapon 51994 is SPECS' imbue; Reincarnation 21169 the death dialog's (spells/selfRes.ts).
  "shaman:healer": [61301, 55459, 49273, 49276, 49284, 16188, 55198, 51886, 57960, 57994, 32182, 8012, 49238, 49271, 49233, 49231, 49236, 2645,
    // 24 Dec 2026: Tremor Totem 8143 (src/engine/totems.ts), against the Blood-Queen's fear.
    58753, 58656, 58757, 3738, 58774, 16190, 51514, 8143],
  // + Elemental: Heroism 32182, Healing Wave 49273, Lesser Healing Wave 49276, Chain Heal 55459, Cure Toxins 526 (no Cleanse Spirit talent).
  // Flametongue Weapon 58790 is SPECS' imbue.
  "shaman:ranged": [49238, 49271, 49233, 60043, 49231, 49236, 16166, 57994, 8012, 57960, 49281, 32182, 49273, 49276, 55459, 526, 59159, 2645,
    58753, 57722, 58774, 3738, 58704, 51514, 8143],
  // The Affliction Warlock's full kit (17 Dec 2026, the lists above), after the starter: Drain Life 47857, Immolate 47811, Incinerate 47838,
  // Searing Pain 47815, Soul Fire 47825, Rain of Fire 47820, Hellfire 47823; the Felhunter's Devour Magic 48011 is a pet button (actionBar.ts).
  "warlock:ranged": [47809, 47813, 47864, 47843, 57946, 59164, 47855, 47836, 47865, 11719, 50511, 47891, 29858, 47893, 47878, 47875, 47884, 47883, 48018, 48020, 47857, 47811, 47838, 47815, 47825, 47820, 47823, 47867, 61290, 6215],
  // The Demonology Warlock's kit (18 Dec 2026): first the spells of Wowhead's "Demonology Warlock DPS Rotation, Cooldowns, and Abilities"
  // (Zephan, updated 2022/08/29, read 17 Dec 2026, https://www.wowhead.com/wotlk/guide/classes/warlock/demonology/dps-rotation-cooldowns-abilities-pve):
  // Shadow Bolt 47809, Immolate 47811, Corruption 47813, Curse of Doom 47867, Incinerate 47838, Soul Fire 47825, Metamorphosis 47241,
  // Immolation Aura 50589, Demonic Empowerment 47193, Life Tap 57946, Curse of the Elements 47865, Curse of Agony 47864; then the guide's AoE
  // (Seed of Corruption 47836, Shadowflame 61290) and the class's shared spells the Affliction kit has. Left out (docs/GAPS.md): Shadow Cleave
  // 50581 and Demon Charge 54785 (no white swing for the warlock), Soul Link 19028 (SPLIT_DAMAGE_PCT).
  "warlock:ranged:demonology": [47809, 47811, 47813, 47867, 47838, 47825, 47241, 50589, 47193, 57946, 47865, 47864,
    47836, 61290, 47855, 11719, 50511, 47891, 29858, 47893, 47878, 47875, 47884, 47883, 48018, 48020, 47857, 47815, 47820, 47823, 6215],
  // The Destruction Warlock's kit (17 Dec 2026). First the spells of Warcraft Tavern's "Destruction Warlock DPS Rotation & Cooldowns - WotLK
  // Classic" (Zephan, read 17 Dec 2026, https://www.warcrafttavern.com/wotlk/guides/pve-destruction-warlock-rotation-cooldowns/; Wowhead's page
  // by the same author renders by script): Immolate 47811, Conflagrate 17962, Chaos Bolt 59172, Incinerate 47838, Curse of the Elements 47865,
  // Curse of Doom 47867, Life Tap 57946; Shadowburn 47827 (mod-playerbots' DestructionWarlockStrategy.cpp, below 20 %); Soul Fire 47825 and
  // Shadowfury 47847 (premade-known: the talent and the trainer's spell); Corruption 47813 (the guide: on the move). Then every spell of the
  // Affliction kit the "destro pve" premade knows (the class's shared spells: curses, drains, fire area spells, armours, stones, Soulshatter,
  // Demonic Circle, Shadow Ward, Shadowflame, Seed of Corruption, Fear); Unstable Affliction and Haunt are Affliction talents it lacks. Left out
  // as on the Affliction bar: Death Coil 47860, Banish 18647, Health Funnel 47856 (known by the premade); Summon Infernal is not known
  // (docs/GAPS.md, the Destruction Warlock).
  "warlock:ranged:destruction": [47811, 17962, 59172, 47838, 47865, 47867, 57946, 47827, 47825, 47847, 47813, 47815, 47809, 47864, 47836, 61290, 47820, 47823, 47857, 47855,
    11719, 50511, 47891, 29858, 47893, 47878, 47875, 47884, 47883, 48018, 48020, 6215],
  // The Fire Mage's full bar (17 Dec 2026; Wowhead's "Fire Mage DPS Rotation, Cooldowns, and Abilities",
  // https://www.wowhead.com/wotlk/guide/classes/mage/fire/dps-rotation-cooldowns-abilities-pve, with mod-playerbots' FireMageStrategy and
  // GenericMageStrategy as the second source, .pb-build/modules/mod-playerbots/src/Ai/Class/Mage): beside Fireball 42833, Pyroblast 42891,
  // Scorch 42859, Fire Blast 42873, Living Bomb 55360 (its explosion 55362) and Evocation 12051: Frostfire Bolt 47610 (spell_mage_frostfire_bolt),
  // Flamestrike 42926, Combustion 11129 (spell_mage_combustion, _proc), Ice Block 45438, Counterspell 2139, Remove Curse 475, Frost Nova 42917,
  // Cone of Cold 42931, Arcane Explosion 42921, Fire Ward 43010 and Frost Ward 43012 (spell_mage_fire_frost_ward), Ice Lance
  // 42914, Frostbolt 42842, Arcane Missiles 42846 (spell_mage_arcane_missiles), Arcane Blast 42897; Mirror Image 55342 (17 Dec 2026, the guardians: src/engine/mirrorImage.ts; three images
  // that cast Frostbolt and Fire Blast); Blizzard 42940 (22 Dec 2026, its tick 42938, the Frost Mage's). Out (docs/GAPS.md): Blink 1953 (LEAP), Slow Fall 130 (its reagent, a Light Feather 17056,
  // is not carried: RAID_CARRY), Spellsteal 30449, Invisibility 66, Mana Shield 43020 (MANA_SHIELD),
  // Focus Magic 54646 (a playbook provision), the Mana Gem and its conjuring, Arcane Intellect (a fixed-share provision), and Dragon's Breath,
  // Blast Wave, Icy Veins and Presence of Mind (not the premade's talents).
  "mage:ranged": [42833, 42891, 42859, 42873, 55360, 55362, 12051, 47610, 42926, 11129, 45438, 2139, 475, 42917, 42931, 42921, 43010, 43012, 42914, 42842, 42846, 42897, 12826, 55342, 42940, 42987],
  // The Frost Mage (17 Dec 2026): the guides' bar, Wowhead's "Frost Mage DPS Rotation, Cooldowns, and Abilities" (Foolipe, updated
  // 2023/03/02, read 17 Dec 2026; https://www.wowhead.com/wotlk/guide/classes/mage/frost/dps-rotation-cooldowns-abilities-pve: Frostbolt,
  // Frostfire Bolt, Deep Freeze, Fire Blast; Blizzard, Flamestrike, Arcane Explosion; Icy Veins, Cold Snap, Mirror Image; Ice Block, Ice
  // Barrier, Frost Ward, Fire Ward; "Keep Summon Water Elemental casting"), with wowtbc.gg's "Frost Mage PvE Guide - Wrath Classic (WOTLK)"
  // (read 17 Dec 2026, https://wowtbc.gg/wotlk/class-guides/frost-mage/: Ice Lance "while moving", Cone of Cold, Evocation): Frostbolt 42842,
  // Frostfire Bolt 47610, Deep Freeze 44572, Ice Lance 42914, Icy Veins 12472, Cold Snap 11958, Summon Water Elemental 31687, Mirror Image
  // 55342, Blizzard 42940, Fire Blast 42873, Counterspell 2139, Ice Block 45438 on the keys; then Evocation 12051, Ice Barrier 43039, Cone of
  // Cold 42931, Frost Nova 42917, Arcane Explosion 42921, Flamestrike 42926, and the Fire Mage's shared utility Remove Curse 475, Fire Ward
  // 43010, Frost Ward 43012, Polymorph 12826. Left out with reasons: docs/GAPS.md "Frost Mage".
  "mage:ranged:frost": [42842, 47610, 44572, 42914, 12472, 11958, 31687, 55342, 42940, 42873, 2139, 45438, 12051, 43039, 42931, 42917, 42921, 42926,
    475, 43010, 43012, 12826],
  // The Arcane Mage's bar (17 Dec 2026; wowtbc.gg's "Arcane Mage PvE Guide - Wrath Classic (WOTLK)", read 17 Dec 2026,
  // https://wowtbc.gg/wotlk/class-guides/arcane-mage/, and mod-playerbots' ArcaneMageStrategy and GenericMageStrategy as the second source,
  // .pb-build/modules/mod-playerbots/src/Ai/Class/Mage/Strategy; Wowhead's "Arcane Mage DPS Rotation, Cooldowns, and Abilities",
  // https://www.wowhead.com/wotlk/guide/classes/mage/arcane/dps-rotation-cooldowns-abilities-pve, renders by script and could not be read):
  // Arcane Blast 42897 (spell_mage_arcane_blast), Arcane Missiles 42846 (spell_mage_arcane_missiles; Missile Barrage's spell_mage_missile_barrage
  // and _proc, scripts/mage.ts), Arcane Barrage 44781 (the premade's talent at rank 3; PB's moving spell), Arcane Power 12042 and Icy Veins 12472
  // (the guide's cooldowns; PB's MageBoostStrategy), Presence of Mind 12043 (the guide's "Cast Presence of Mind with Arcane Blast"),
  // Evocation 12051, Replenish Mana 42987 (the Mana Sapphire's use, SPECS carry; PB's "use mana sapphire" at its "high mana" trigger), Mirror
  // Image 55342, and the class's utility the Fire Mage's bar holds: Counterspell 2139, Ice Block 45438, Remove Curse 475, Arcane Explosion
  // 42921, Fire Blast 42873 (the guide's spell while moving), Flamestrike 42926, Frost Nova 42917, Fire Ward 43010, Frost Ward 43012, Ice Lance
  // 42914, Fireball 42833, Scorch 42859, Polymorph 12826. Out (docs/GAPS.md): Frostbolt 42842 (PB's spell for an arcane-immune target) and Cone
  // of Cold 42931, the spells the premade's Frostbite 12496 affects (its SPELL_AURA_ADD_TARGET_TRIGGER 109 is built since 18 Dec 2026, cast.ts
  // doTriggersOnSpellHit; the guide names neither spell, docs/GAPS.md); Focus Magic 54646 (a playbook provision, as the Fire Mage's), Conjure Mana
  // Gem 42985, Arcane Intellect (a fixed-share provision), Blink, Slow Fall, Spellsteal, Invisibility, Mana Shield (as the Fire Mage's).
  "mage:ranged:arcane": [42897, 42846, 44781, 12042, 12043, 12472, 12051, 42987, 55342, 2139, 45438, 475, 42921, 42873, 42926, 42917,
    43010, 43012, 42914, 42833, 42859, 12826],
  // The Blood tank's full bar (all classes goal, 17 Dec 2026; https://www.wowhead.com/wotlk/guide/classes/death-knight/blood/tank-rotation-cooldowns-abilities-pve,
  // mod-playerbots' Dk strategies the second source): + Strangulate 47476, the premade's talent Lichborne 49039, and the other presences Blood
  // 48266 and Unholy 48265 (stance.ts). Not built (docs/GAPS.md): Death Grip 49576, Mark of Blood
  // 49005, Hysteria 49016; Death Pact 48743 (docs/GAPS.md). The ghouls (17 Dec 2026, src/engine/ghouls.ts): Army of the Dead 42650 and Raise
  // Dead 46584 (wowtbc.gg's "Blood Death Knight PvE Guide - Wrath Classic (WOTLK)", read 17 Dec 2026, https://wowtbc.gg/wotlk/class-guides/
  // blood-tank-death-knight: its opener "Use Army of the Dead 6 seconds before pull", its minor glyph Raise Dead, "Death Pact on the ghouls
  // from Army of the Dead or Raise Dead"; Wowhead's page renders by script and could not be read from here).
  "deathknight:tank": [49930, 48982, 49921, 49909, 55262, 49924, 49941, 49938, 56815, 56222, 55233, 48792, 47528, 45529, 47568, 50842, 49895,
    47476, 49039, 48266, 48265, 42650, 46584, 48707, 45524],
  // The Restoration Druid's full bar (all classes goal, 17 Dec 2026; https://www.wowhead.com/wotlk/guide/classes/druid/restoration/healer-rotation-cooldowns-abilities-pve,
  // mod-playerbots' Druid strategies the second source): + Rebirth 48477, Abolish Poison 2893, Cyclone 33786, Entangling Roots 53308, Faerie
  // Fire 770, Moonfire 48463, Wrath 48461 (out of Tree of Life: the client cancels the form, clientInput.ts autoUnshift) and Dire Bear Form 9634.
  // Rebirth 48477 (23 Dec 2026): spells/resurrect.ts.
  "druid:healer": [48378, 48441, 48443, 48451, 18562, 29166, 50464, 53251, 48447, 17116, 22812, 2782, 2893, 33786, 53308, 770, 48463, 48461, 9634, 18658, 48477],
  // The Protection Paladin (S6a, docs/superpowers/plans/2026-12-05-prot-paladin-s6a.md), grown task by task: the judgements of Wisdom
  // 53408, Light 20271 and Justice 53407 (spell_pal_judgement, PAL l.954–1022; Task 4); Holy Shield 48952 (Task 5); Shield of
  // Righteousness 61411 and Hammer of the Righteous 53595 (Task 6); Consecration 48819, Avenger's Shield 48827, Exorcism 48801, Holy
  // Wrath 48817, Hammer of Wrath 48806 (Task 7); the taunts Hand of Reckoning 62124 and Righteous Defense 31789 (Task 8); Divine Plea 54428
  // (Task 9); Sacred Shield 53601, Divine Sacrifice 64205, Lay on Hands 48788 and Divine Protection 498 (Task 10). The full premade enables
  // with it (Task 11; PALADIN_S6A_DATA, the data-only list ahead of the tasks, is gone). The bot Durgur is on the runner since S6c1
  // (server/rotations/prot-paladin.json), the human since S6c2 (HUMAN_SPECS).
  // The Retribution Paladin (manual starter, 11 Dec 2026; the premade's talents): Crusader Strike 35395, Divine Storm 53385, the judgements of
  // Light 20271 and Wisdom 53408, Consecration 48819, Exorcism 48801 (The Art of War's instant cast), Hammer of Wrath 48806, Holy Wrath 48817,
  // Avenging Wrath 31884, Divine Plea 54428, Seal of Vengeance 31801, Hammer of Justice 10308, Divine Shield 642, Flash of Light 48785,
  // Sacred Shield 53601, Lay on Hands 48788.
  // The full kit (17 Dec 2026): Seal of Righteousness 21084 (spell_pal_seal_of_righteousness), Judgement of Justice 53407, Divine Protection
  // 498, the hands of Protection 10278, Freedom 1044, Sacrifice 6940 and Salvation 1038 (spell_pal_hand_of_salvation), Cleanse 4987,
  // Repentance 20066 and Turn Evil 10326 (the client's creature type test, clientTargets.ts), the seals of Justice 20164, Light 20165 and
  // Wisdom 20166 (a seal cast replaces the held one: stacking.ts, charmAi.ts). The list follows https://www.wowhead.com/wotlk/guide/classes/paladin/retribution/rotation-cooldowns-pve-dps (its text did not come through the web tool, 17 Dec 2026)
  // and mod-playerbots' Ai/Class/Paladin/Strategy/DpsPaladinStrategy.cpp and GenericPaladinStrategy.cpp; only the premade's spells (characters.json specs known and talents).
  // Seal of Command 20375 (18 Dec 2026): spell_pal_seal_of_command (PAL l.178–246), Judgement of Command 20425 → 20467 (PAL l.1023–1040) and
  // Judgements of the Just's cleave (l.996–1010) are built (scripts/paladin.ts); Warcraft Tavern's Retribution guide
  // (https://www.warcrafttavern.com/wotlk/guides/pve-retribution-paladin/, read 18 Dec 2026) uses the "reworked Seal of Command" for cleave
  // fights. Clicked, after the kit; the rotation keeps Seal of Vengeance. Not checked in a fight.
  // Left out (docs/GAPS.md): the blessings and auras (the raid's blessing plan, providers.ts FIXED_SHARE), Divine Intervention, Redemption.
  "paladin:melee": [35395, 53385, 20271, 53408, 48819, 48801, 48806, 48817, 31884, 54428, 31801, 10308, 642, 48785, 53601, 48788, 21084, 53407, 498, 10278, 1044, 6940, 1038, 4987, 20066, 10326, 20164, 20165, 20166, 20375],
  // The Holy Paladin (manual starter, 11 Dec 2026; the premade's talents): Holy Light 48782, Flash of Light 48785, Holy Shock 48825, Beacon of
  // Light 53563, Sacred Shield 53601, Divine Favor 20216, Divine Illumination 31842, Seal of Wisdom 20166, the judgements of Light 20271 and
  // Wisdom 53408, Cleanse 4987, Divine Plea 54428, Hand of Protection 10278, Hand of Sacrifice 6940, Hand of Freedom
  // 1044, Divine Shield 642, Lay on Hands 48788. Not Aura Mastery 31821: its immunity 64364 is an area aura on the holders of the
  // paladin's own Concentration Aura (spell_pal_aura_mastery_immune's CheckAreaTarget), which the raid's received auras do not model.
  // The full kit (17 Dec 2026): Avenging Wrath 31884, Divine Protection 498, Hammer of Justice 10308, Hand of Salvation 1038, Seal of Light
  // 20165, Judgement of Justice 53407, Divine Sacrifice 64205, Turn Evil 10326, Holy Wrath 48817. The list follows https://www.wowhead.com/wotlk/guide/classes/paladin/holy/rotation-cooldowns-pve-healer (its text did not come through the web tool, 17 Dec 2026)
  // and mod-playerbots' Ai/Class/Paladin/Strategy/HealPaladinStrategy.cpp and GenericPaladinStrategy.cpp; only the premade's spells (characters.json specs known and talents).
  // Left out (docs/GAPS.md): Aura Mastery 31821 (above), the blessings and auras, Divine Intervention, Redemption.
  "paladin:healer": [48782, 48785, 48825, 53563, 53601, 20216, 31842, 20166, 20271, 53408, 4987, 54428, 10278, 6940, 1044, 642, 48788, 31884, 498, 10308, 1038, 20165, 53407, 64205, 10326, 48817],
  // The full kit (17 Dec 2026): Divine Shield 642, Hammer of Justice 10308, Avenging Wrath 31884, the hands of Protection 10278, Freedom 1044,
  // Sacrifice 6940 and Salvation 1038, Cleanse 4987, the seals of Righteousness 21084, Justice 20164, Light 20165 and Wisdom 20166 (a seal cast
  // takes the sheet's Seal of Vengeance off: charmAi.ts), Turn Evil 10326. The list follows https://www.wowhead.com/wotlk/guide/classes/paladin/protection/rotation-cooldowns-pve-tank (its text did not come through the web tool, 17 Dec 2026)
  // and mod-playerbots' Ai/Class/Paladin/Strategy/TankPaladinStrategy.cpp and GenericPaladinStrategy.cpp; only the premade's spells (characters.json specs known and talents).
  // Left out (docs/GAPS.md): Seal of Command 20375 (built since 18 Dec 2026, scripts/paladin.ts; no Protection guide cited for it), the
  // blessings and auras, Divine Intervention, Redemption.
  "paladin:tank": [53408, 20271, 53407, 48952, 61411, 53595, 48819, 48827, 48801, 48817, 48806, 62124, 31789, 54428, 53601, 64205, 48788, 498, 642, 10308, 31884, 10278, 1044, 6940, 1038, 4987, 21084, 20164, 20165, 20166, 10326],
  // The Discipline Priest (S7a, docs/superpowers/plans/2026-12-06-disc-priest-s7a1.md), grown task by task: Power Word: Shield 48066 (Task 3);
  // the records of Flash Heal 48071 and Greater Heal 48063 (Task 4, for Renewed Hope's crit); the direct heals Binding Heal 48120,
  // Desperate Prayer 48173, Renew 48068 and Prayer of Healing 48072 (Task 7, with Flash Heal and Greater Heal cast). The bot Stalorent is
  // on the runner since S7c1 (server/rotations/disc-priest.json, Wowhead's guide). S7a2 (docs/superpowers/plans/2026-12-06-disc-priest-s7a2.md): Penance 53007 (Task 1), Prayer of
  // Mending 48113 (Task 2), Pain Suppression 33206 (Task 3),
  // Power Infusion 10060 (Task 4), Inner Focus 14751 (Task 5), Divine Hymn 64843 (Task 6), Hymn of Hope 64901 (Task 7),
  // Dispel Magic 988 and Abolish Disease 552 (Task 8), Inner Fire 48168 (Task 10: recast when gone, S7c1). The human since S7c2
  // (HUMAN_SPECS).
  // The Enhancement Shaman (manual starter, 11 Dec 2026; the premade's talents): Stormstrike 17364, Lava Lash 60103, Earth Shock 49231, Flame
  // Shock 49233, Frost Shock 49236, Lightning Bolt 49238, Chain Lightning 49271, Shamanistic Rage 30823, Wind Shear 57994, Lightning Shield
  // 49281. Not built then (docs/GAPS.md): Feral Spirit 51533 (two summoned wolves), the totems and Fire Nova 61657.
  // + The full kit (17 Dec 2026, the lists above the Restoration Shaman's): Heroism 32182, Purge 8012, Healing Wave 49273, Lesser Healing
  // Wave 49276, Chain Heal 55459, Cure Toxins 526.
  // Its totems (17 Dec 2026, src/engine/totems.ts): Strength of Earth 58643, Magma 58734, Healing Stream 58757 and Windfury 8512
  // (Warcraft Tavern's Enhancement guide and mod-playerbots' Enhancement totems, PB Bot/Factory/AiFactory.cpp l.337–338), and Fire Nova
  // 61657 (cast from the fire totem, spell_sha_fire_nova). Feral Spirit 51533 (17 Dec 2026, the guardians: src/engine/guardians.ts; two wolves
  // before the shaman, each autocasting Bash 58861 and Spirit Wolf Leap 58867, whose JUMP_DEST is spells/jump.ts): a cooldown of mod-playerbots' Enhancement default actions (PB
  // Ai/Class/Shaman/Strategy/EnhancementShamanStrategy.cpp l.42).
  "shaman:melee": [17364, 60103, 49231, 49233, 49236, 49238, 49271, 30823, 57994, 49281, 32182, 8012, 49273, 49276, 55459, 526, 2645,
    58643, 58734, 58757, 8512, 61657, 51514, 51533, 8143],
  // The Balance Druid (manual starter, 11 Dec 2026; the premade's talents): Wrath 48461, Starfire 48465, Moonfire 48463, Insect Swarm 48468,
  // Starfall 53201, Faerie Fire 770, Innervate 29166, Barkskin 22812. Typhoon 61384 (24 Dec 2026: its trigger 53227 launched at the druid,
  // cast.ts isTrajectoryDummy; the press sends no point, clientTargets.ts). Hurricane 48467 (22 Dec 2026: a channel whose area holds MOD_DECREASE_SPEED and MOD_MELEE_HASTE, area.ts; its tick 48466). Force of
  // Nature 33831 (17 Dec 2026, the guardians: src/engine/guardians.ts; the guide's cooldown), aimed at the ground.
  // The full bar (all classes goal, 17 Dec 2026; https://www.wowhead.com/wotlk/guide/classes/druid/balance/dps-rotation-cooldowns-abilities-pve):
  // + Abolish Poison 2893, Remove Curse 2782, Cyclone 33786, Entangling Roots 53308, the caster form's Rejuvenation 48441, Regrowth 48443 and
  // Tranquility 48447, and Dire Bear Form 9634. Rebirth 48477 (23 Dec 2026).
  "druid:ranged": [48461, 48465, 48463, 48468, 53201, 770, 29166, 22812, 2893, 2782, 33786, 53308, 48441, 48443, 48447, 9634, 18658, 33831, 48467, 48477, 61384],
  // The Feral Druid in cat form (11 Dec 2026), a manual starter: Mangle (Cat), Shred, Rake, Rip, Ferocious Bite, Savage Roar, Tiger's Fury,
  // Berserk, Faerie Fire (Feral), Swipe (Cat), Claw, Maim. Out of the kit: Pounce and Ravage (stealth: Prowl is not built), Dash, Cower.
  // The full bar (all classes goal, 17 Dec 2026; https://www.wowhead.com/wotlk/guide/classes/druid/feral/dps-rotation-cooldowns-abilities-pve):
  // + Dire Bear Form 9634 (bear-weaving), Cower 48575, Barkskin 22812, and out of the form Innervate 29166, Remove Curse 2782, Abolish Poison
  // 2893, Cyclone 33786 and Entangling Roots 53308. Rebirth 48477 (23 Dec 2026). Not built (docs/GAPS.md): Dash 33357, Feral Charge - Cat 49376.
  "druid:melee": [48566, 48572, 48574, 49800, 48577, 52610, 50213, 50334, 16857, 62078, 48570, 49802, 9634, 48575, 22812, 29166, 2782, 2893, 33786, 53308, 48477],
  // The Feral Druid as a bear (manual starter, 11 Dec 2026): Mangle (Bear), Lacerate, Maul, Swipe (Bear), Faerie Fire (Feral), Demoralizing
  // Roar, Growl, Challenging Roar, Enrage, Frenzied Regeneration, Survival Instincts, Barkskin, Berserk.
  // The full bar (all classes goal, 17 Dec 2026; https://www.wowhead.com/wotlk/guide/classes/druid/feral/tank-overview-pve): + Bash 8983,
  // Cat Form 768, and out of the form Innervate 29166, Remove Curse 2782 and Abolish Poison 2893. Rebirth 48477 (23 Dec 2026). Not built (docs/GAPS.md):
  // Feral Charge - Bear 16979.
  "druid:tank": [48564, 48568, 48480, 48562, 16857, 48560, 6795, 5209, 5229, 22842, 61336, 22812, 50334, 8983, 768, 29166, 2782, 2893, 48477],
  // The Shadow Priest (manual starter, 11 Dec 2026; the premade's talents): Vampiric Touch 48160, Devouring Plague 48300, Shadow Word: Pain
  // 48125, Mind Blast 48127, Mind Flay 48156, Shadow Word: Death 48158, Mind Sear 53023, Vampiric Embrace 15286, Dispersion 47585,
  // Fade 586, Power Word: Shield 48066. The full bar (17 Dec 2026; the list is Wowhead's "Shadow Priest DPS Rotation, Cooldowns, and
  // Abilities", https://www.wowhead.com/wotlk/guide/classes/priest/shadow/dps-rotation-cooldowns-abilities-pve, with mod-playerbots'
  // ShadowPriestStrategy and PriestNonCombatStrategy as the second source, .pb-build/modules/mod-playerbots/src/Ai/Class/Priest): Psychic Scream
  // 10890, Fear Ward 6346, Dispel Magic 988, Abolish Disease 552, Inner Fire 48168. Out (docs/GAPS.md): Mass Dispel 32375, the single-target raid buffs (fixed-share provisions), Silence and Psychic
  // Horror (not the premade's talents), and the other spells Shadowform refuses (StancesNot FORM_SHADOW, SpellInfo::CheckShapeshift SI
  // l.1468–1520: Hymn of Hope, Divine Hymn, Holy Nova, Smite, the other heals). The toggles (17 Dec 2026): + Shadowform 15473 (specs.ts
  // STANCE_SPELLS: its button leaves the form, clientInput.ts), and Flash Heal 48071 and Renew 48068, which Shadowform refuses: their press in
  // the form cancels it first (autoUnshift, Wow.exe 0x80ac90 → 0x726ce0). The crowd control stage: + Shackle Undead 10955 (TargetCreatureType 32
  // against the units' creature types). Shadowfiend 34433 (17 Dec 2026, the guardians: src/engine/guardians.ts;
  // Wowhead's guide lists it among the Shadow Priest's cooldowns).
  "priest:ranged": [48160, 48300, 48125, 48127, 48156, 48158, 53023, 15286, 47585, 586, 48066, 10890, 6346, 988, 552, 48168, 15473, 48071, 48068, 10955, 34433],
  // The Discipline Priest's full bar (17 Dec 2026; Wowhead's "Discipline Priest Healer Rotation, Cooldowns, and Abilities",
  // https://www.wowhead.com/wotlk/guide/classes/priest/discipline/healer-rotation-cooldowns-abilities-pve, with mod-playerbots'
  // DiscPriestStrategy and GenericPriestStrategy as the second source): Fear Ward 6346, Psychic Scream 10890, Fade 586,
  // Holy Nova 48078, and the damage spells a Discipline priest weaves in: Smite 48123, Holy Fire 48135, Mind Blast 48127, Shadow Word: Pain
  // 48125, Shadow Word: Death 48158, Devouring Plague 48300, Mind Sear 53023. Out (docs/GAPS.md): Mass Dispel 32375, the single-target raid buffs, Circle of Healing and Guardian Spirit (not the premade's talents).
  "priest:healer": [48066, 48071, 48063, 48120, 48173, 48068, 48072, 53007, 48113, 33206, 10060, 14751, 64843, 64901, 988, 552, 48168, 6346, 10890, 586, 48078, 48123, 48135, 48127, 48125, 48158, 48300, 53023, 10955, 34433],
  // The Holy Priest's full bar (17 Dec 2026; Wowhead's "Holy Priest Healer Rotation, Cooldowns, and Abilities", updated 2023-08-12, read
  // 17 Dec 2026, https://www.wowhead.com/wotlk/guide/classes/priest/holy/healer-rotation-cooldowns-abilities-pve, its text read from the
  // page's guide markup; mod-playerbots' HolyPriestStrategy and GenericPriestStrategy the second source, .pb-build/modules/mod-playerbots/src/
  // Ai/Class/Priest): its healing spells Prayer of Mending 48113, Circle of Healing 48089, Flash Heal 48071, Binding Heal 48120, Renew 48068,
  // Prayer of Healing 48072, Greater Heal 48063; its cooldowns Guardian Spirit 47788, Inner Focus 14751, Divine Hymn 64843, Hymn of Hope
  // 64901, Shadowfiend 34433; Power Word: Shield 48066, Inner Fire 48168, Fade 586; the cures Dispel Magic 988 and Abolish Disease 552; and
  // the class's raid utility and damage spells the Discipline kit has: Fear Ward 6346, Psychic Scream 10890, Holy Nova 48078, Smite 48123,
  // Holy Fire 48135, Mind Blast 48127, Shadow Word: Pain 48125, Shadow Word: Death 48158, Devouring Plague 48300, Mind Sear 53023, Shackle
  // Undead 10955. Out (docs/GAPS.md): Desperate Prayer 48173 and Lightwell 48087 (not the "holy pve" premade's talents; the guide too says
  // Lightwell "is not used"), Mass Dispel 32375 and the single-target raid buffs (as the Discipline Priest's).
  "priest:healer:holy": [48113, 48089, 48071, 48120, 48068, 48072, 48063, 988, 552, 47788, 64843, 14751, 48066, 64901, 48168, 586, 34433,
    6346, 10890, 48078, 48123, 48135, 48127, 48125, 48158, 48300, 53023, 10955],
  // The Frost Death Knight (S12a1, docs/superpowers/plans/2026-12-07-frost-dk-s12a1.md), grown task by task: Obliterate 51425 (Task 2);
  // Icy Touch 49909, Plague Strike 49921, Blood Strike 49930 and Frost Strike 55268 (Task 3: Glacier Rot's melee case is Frost Strike's;
  // Task 5 tests its strike); Howling Blast 51411 (Task 6);
  // Pestilence 50842, Blood Tap 45529, Empower Rune Weapon 47568, Mind Freeze 47528, Death and Decay 49938 (Task 9). S12a2 (docs/superpowers/plans/2026-12-07-frost-dk-s12a2.md): Unbreakable Armor 51271
  // (Task 1: held 101 and 137, character/held.ts). Horn of Winter 57623 (17 Dec 2026) by the provision route (Fable's decision on S12a1
  // Task 10, 6 Dec 2026): the cast is the runner's, its buff the raid's cast lists (spells/hooks.ts castProvisions, raidBuffs.ts castProvisionFrom).
  // The full bar (all classes goal, 17 Dec 2026; https://www.wowhead.com/wotlk/guide/classes/death-knight/overview, mod-playerbots' Dk
  // strategies the second source): + Death Strike 49924, Death Coil 49895, Blood Boil 49941, Dark Command 56222, Icebound Fortitude 48792,
  // Strangulate 47476, and the presences Frost 48263 and Unholy 48265. Not built (docs/GAPS.md): Death Grip 49576,
  // Anti-Magic Shell 48707. The ghouls (17 Dec 2026, src/engine/ghouls.ts): Army of the Dead 42650 and Raise Dead 46584 (wowtbc.gg's "Frost
  // Death Knight PvE Guide - Wrath Classic (WOTLK)", read 17 Dec 2026, https://wowtbc.gg/wotlk/class-guides/frost-death-knight/: its opener
  // "Use Army of the Dead 10 seconds before pull", step 19 "Use Raise Dead", its minor glyph Raise Dead; Wowhead's page renders by script).
  "deathknight:melee": [51425, 49909, 49921, 49930, 55268, 51411, 50842, 45529, 47568, 47528, 49938, 51271, 57623, 49924, 49895, 49941, 56222, 48792, 47476, 48263, 48265, 42650, 46584, 48707, 45524],
  // The Unholy Death Knight (17 Dec 2026; Wowhead's "Unholy Death Knight DPS Rotation, Cooldowns, and Abilities", Deance, updated 2023/01/19,
  // read 17 Dec 2026, https://www.wowhead.com/wotlk/guide/classes/death-knight/unholy/dps-rotation-cooldowns-abilities-pve, its "Abilities"
  // and "Cooldowns"; wowtbc.gg's "Unholy Death Knight PvE Guide - Wrath Classic (WOTLK)", read 17 Dec 2026, https://wowtbc.gg/wotlk/class-guides/
  // unholy-death-knight/, its opener and "Maintain Bone Shield"): Icy Touch 49909, Plague Strike 49921, Blood Strike 49930, Scourge Strike 55271
  // (spell_dk_scourge_strike), Death Coil 49895, Death and Decay 49938, Pestilence 50842, Blood Boil 49941, Bone Shield 49222, Summon Gargoyle
  // 49206, Blood Tap 45529, Empower Rune Weapon 47568 on keys; Horn of Winter 57623, Mind Freeze 47528, Raise Dead 46584 (with Master of Ghouls
  // 52143 a pet), Army of the Dead 42650, Death Strike 49924, Dark Command 56222, Icebound Fortitude 48792, Strangulate 47476 and the presences
  // Frost 48263 and Unholy 48265 (Blood 48266 is the sheet's, SPECS) clicked: the Frost DK's shared kit without its Frost talents. Only the
  // premade's spells (characters.json specs known and talents). Not built (docs/GAPS.md): Death Grip 49576,
  // Death Pact 48743, Raise Ally 61999 (the guide's utility); Ghoul Frenzy 63560 and Corpse Explosion are not the premade's talents.
  "deathknight:melee:unholy": [49909, 49921, 49930, 55271, 49895, 49938, 50842, 49941, 49222, 49206, 45529, 47568, 57623, 47528, 46584, 42650, 49924,
    56222, 48792, 47476, 48263, 48265, 48707, 45524],
  // The Marksmanship Hunter (S8a1, docs/superpowers/plans/2026-12-07-hunter-s8a1.md), grown task by task: Auto Shot 75 (Task 1), Aimed Shot 49050 (Task 3), Steady Shot 49052
  // (Task 4), Arcane Shot 49045, Multi-Shot 49048, Kill Shot 61006 (Task 6), Serpent Sting 49001 (Task 8), Hunter's Mark 53338 (Task 9),
  // Aspect of the Dragonhawk 61847 and Aspect of the Viper 34074 (Task 10), Rapid Fire 3045 and Readiness 23989 (Task 11), Chimera Shot
  // 53209 (Task 14), Track Undead 19884 (Task 15). Ocnan stays on the model until S8c1. S8a2 (docs/superpowers/plans/2026-12-07-hunter-s8a2.md):
  // Kill Command 34026 (Task 9), Misdirection 34477 (Task 11), Silencing Shot 34490 (Task 12), Volley 58434 (Task 13); Disengage 781, Feign
  // Death 5384, Deterrence 19263 (Task 14); Viper Sting 3034, Scorpid Sting 3043 (Task 15).
  // The full bar (17 Dec 2026; the list: Wowhead's Marksmanship Hunter abilities guide,
  // https://www.wowhead.com/wotlk/guide/classes/hunter/marksmanship/dps-rotation-cooldowns-abilities-pve, and mod-playerbots' hunter actions,
  // .pb-build/modules/mod-playerbots/src/Ai/Class/Hunter): + Wing Clip 2974, Concussive Shot 5116, Distracting Shot 20736, Tranquilizing Shot
  // 19801, Mend Pet 48990 (scripts/hunter.ts), Aspect of the Cheetah 5118, Freezing Trap 14311 and Immolation Trap 49056 (spells/traps.ts:
  // GameObject::Update's trap, GO l.556–1000), Explosive Trap 49067 and Frost Trap 13809 (17 Dec 2026, the traps as game objects: their spells
  // cast by the trap object, cast.ts castFromObject; the guide's AoE rotation, "Place your explosive trap as best you can in the middle of
  // the pack", and its utility, "crowd control with either Frost Trap or Freezing Trap"). Not built or left out (docs/GAPS.md): Raptor Strike, Mongoose Bite, Flare, Scare Beast, Master's Call, the other aspects, Call/Revive/Dismiss
  // Pet, Snake Trap, Freezing Arrow; Trueshot Aura is the raid's provision; Scatter Shot is not the premade's talent.
  "hunter:hunter": [75, 49050, 49052, 49045, 49048, 61006, 49001, 53338, 61847, 34074, 3045, 23989, 53209, 19884, 34026, 34477, 34490, 58434,
    781, 5384, 19263, 3034, 3043, 2974, 5116, 20736, 19801, 48990, 5118, 14311, 49056, 49067, 13809],
  // The Survival Hunter (17 Dec 2026): Wowhead's Survival rotation guide (above, at SPECS) and the Marksmanship hunter's shared kit, less
  // its talents (Chimera Shot 53209, Readiness 23989, Silencing Shot 34490: not in "surv pve") and Arcane Shot 49045 (the guide never casts
  // it: it shares Explosive Shot's cooldown). + Explosive Shot 60053 (its PERIODIC_DUMMY's 53352, cast.ts tick), Black Arrow 63672 and Wyvern
  // Sting 49012 (its DoT 49010 at its removal, scripts/hunter.ts spell_hun_wyvern_sting). Lock and Load, Hunting Party, Sniper Training,
  // Thrill of the Hunt, Expose Weakness, Master Tactician and Hunter vs. Wild are the premade's talents (scripts/hunter.ts, petSheet.ts).
  "hunter:hunter:survival": [75, 60053, 63672, 49050, 49052, 49048, 61006, 49001, 53338, 61847, 34074, 3045, 19884, 34026, 34477, 58434,
    781, 5384, 19263, 3034, 3043, 2974, 5116, 20736, 19801, 48990, 5118, 14311, 49056, 49067, 13809, 49012],
  // The Beast Mastery Hunter (17 Dec 2026; the list: Wowhead's Beast Mastery Hunter guide,
  // https://www.wowhead.com/wotlk/guide/classes/hunter/beast-mastery/dps-rotation-cooldowns-abilities-pve (its text did not come through the
  // web tool, 17 Dec 2026), and mod-playerbots' Ai/Class/Hunter/Strategy/BeastMasteryHunterStrategy.cpp and GenericHunterStrategy.cpp; only
  // the "bm pve" premade's spells): the Marksmanship kit less its talents (Aimed Shot 49050, Chimera Shot 53209, Readiness 23989, Silencing
  // Shot 34490), + the premade's talents Bestial Wrath 19574 (spell_hun_bestial_wrath; The Beast Within 34471 through its owner,
  // scripts/hunterBeastMastery.ts) and Intimidation 19577 (spell_hun_intimidation; useless on a boss, which is stun immune, so clicked only).
  // The passive talents ride the premade: Ferocious Inspiration, Kindred Spirits, Serpent's Swiftness, Invigoration (hunterPet.ts), Cobra
  // Strikes (hunterBeastMastery.ts), Longevity, Beast Mastery (the wolf's 20 points, PET_KINDS). No Focus Fire in 3.3.5 (a Cataclysm spell).
  "hunter:hunter:beast-mastery": [75, 49052, 49045, 49048, 61006, 49001, 53338, 61847, 34074, 3045, 34026, 19574, 19577, 19884, 34477, 58434,
    781, 5384, 19263, 3034, 3043, 2974, 5116, 20736, 19801, 48990, 5118, 14311, 49056, 49067, 13809],
};

/**
 * The specs whose human plays through the spell runner (scenario.ts): the DK (S2c2), the mage, the Restoration Druid, whose HUD
 * (the bar, raid-frame targeting, HoTs on the frames, his mana) came with S3c2 (docs/superpowers/plans/2026-11-30-resto-druid-s3c2.md),
 * the Protection Paladin, the off tank, whose bar and frames came with S6c2 (docs/superpowers/plans/2026-12-06-prot-paladin-s6c2.md),
 * and the Discipline Priest, a healer, whose bar and frames came with S7c2 (docs/superpowers/plans/2026-12-07-disc-priest-s7c2.md).
 * A kit alone does not put the human on the runner.
 */
export const HUMAN_SPECS: ReadonlySet<string> = new Set(["deathknight:tank", "deathknight:melee", "hunter:hunter", "mage:ranged", "mage:ranged:frost", "druid:healer", "paladin:tank", "priest:healer", "warlock:ranged", "shaman:ranged", "shaman:healer", "warrior:melee", "warrior:tank", "rogue:melee", "paladin:melee", "paladin:healer", "priest:ranged", "druid:ranged", "druid:melee", "shaman:melee", "druid:tank", "mage:ranged:arcane", "hunter:hunter:survival", "warrior:melee:arms", "rogue:melee:assassination", "warlock:ranged:destruction", "warlock:ranged:demonology",
  "priest:healer:holy",
  "rogue:melee:subtlety", "hunter:hunter:beast-mastery", "deathknight:melee:unholy"]);

/**
 * Spells the reference captures make others cast at a character (stage S2b, tools/parity-dk.ts npc): the level 83 NPC's
 * direct-damage spell for Spell Deflection (spell_dk.cpp l.2308–2344: a SPELL_DIRECT_DAMAGE hit is absorbed by a part with
 * the parry chance; 49497's SCHOOL_ABSORB covers misc 126, every magic school), cast by `.cast target` (cs_cast.cpp
 * l.187–216: the selected creature casts at its victim). Exported with cast fields so the replay can name its school.
 *
 * 45648 "QA Debug Holy Spell - 1000 Damage" (Spell.dbc, enGB), chosen from every row by S2b's criteria:
 * - one effect, SPELL_EFFECT_SCHOOL_DAMAGE at TARGET_UNIT_TARGET_ENEMY; no aura, no trigger, no mechanic; DmgClass 1;
 * - holy (school mask 2): a player takes no partial resist of a holy spell (Unit::CalcAbsorbResist, Unit.cpp l.2359:
 *   resists only for a non-holy school or a creature victim), so the damage before the absorb is the same every hit;
 * - a fixed 1000 damage (no die roll, no points per level, spell level 0), which Valdris outheals with the kit;
 * - no power cost (the warrior-class NPC has no mana), no cooldown;
 * - a 2 s cast (SpellCastTimes 5), interruptible: InterruptFlags 11 holds SPELL_INTERRUPT_FLAG_INTERRUPT and PreventionType
 *   is SILENCE (Spell::EffectInterruptCast, SpellEffects.cpp l.3957–3958), so Mind Freeze has a cast to interrupt;
 * - 30 yd range.
 * Other rows fit too (57644 Shadow Bolt 283–317, 45649 the shadow twin), but each has a resist roll or a damage range.
 */
export const REFERENCE_SPELLS: readonly number[] = [45648];

/**
 * The Restoration Druid's S3a kit (docs/superpowers/plans/2026-11-25-resto-druid-s3a2.md Task 20), exported as data only, ahead of
 * the tasks that put each spell into KITS["druid:healer"] [Fable, 25 Nov 2026]: tools/character-data.ts gives them their records with
 * cast fields, their spell_bonus_data and spell_threat rows and the spells they trigger, as for REFERENCE_SPELLS. This enables
 * nothing: no kit check, no runner, no HUD reads this list. The heal path's tests (S3a1 Task 2) read Healing Touch's, Rejuvenation's
 * and Nourish's data before their own tasks; each spell joins KITS in its own task.
 */
export const DRUID_S3A_DATA: readonly number[] = [48441, 48443, 48451, 53251, 50464, 48378, 18562, 48447, 17116, 29166, 22812, 2782];

/**
 * The specs whose characters swing a weapon (stage S2: the Blood Death Knight). AzerothCore lets any player auto-attack
 * (CMSG_ATTACKSWING); the runner's kit check (runner.ts checkKit) adds the white swing's proc flags for these, and
 * swing.ts startAttack refuses the others, so a caster that never swings is not checked for melee procs.
 */
// deathknight:melee from S12a1 Task 7 (the lab's white swings for Killing Machine), not S12c1: it changes no fight, as paladin:tank in
// S6a (only enabled bots swing, bots.ts).
export const MELEE_SPECS: ReadonlySet<string> = new Set(["deathknight:tank", "paladin:tank", "deathknight:melee", "warrior:melee", "warrior:tank", "rogue:melee", "paladin:melee", "shaman:melee", "druid:melee", "druid:tank", "warrior:melee:arms", "rogue:melee:assassination",
  "rogue:melee:subtlety", "deathknight:melee:unholy"]);
/** Whether `cls:role` is in MELEE_SPECS, by class and role without building the key (the bots' and the swing's per-step question). */
const MELEE_ROLES = new Map<string, Set<string>>();
for (const spec of MELEE_SPECS) { const [cls, role] = spec.split(":") as [string, string]; MELEE_ROLES.set(cls, (MELEE_ROLES.get(cls) ?? new Set()).add(role)); }
export const isMeleeSpec = (cls: string | undefined, role: string | undefined): boolean => MELEE_ROLES.get(`${cls}`)?.has(`${role}`) === true;

/**
 * The names a spec's rotation uses (server/rotations/*.json, src/engine/rotation.ts), by KITS key: its casts (each a
 * KITS spell) and the auras its conditions read. The names are ours, like a boss module's `spells`; the pages show the
 * spells' names from Spell.dbc. Hot Streak 48108 is the talent's buff (MAGE l.1292), Improved Scorch 22959 the talent's
 * debuff on the target (its proc row −11095, S1b), Ignite 12654 the DoT (MAGE l.753), Pushing the Limit 70753 the T10
 * 2P haste (MAGE l.1164), Molten Armor 43046 the self buff (SPECS). Clearcasting 12536 is Arcane Concentration
 * 12577's buff (a talent of the Fire Mage's build; its proc row, S1b; its script MAGE l.1550–1573): the next spell costs
 * no mana. The starting rotation reads none of it; it is named so that a rotation may (for example, a Pyroblast without
 * Hot Streak at no cost).
 * The Blood Death Knight (S2c1 Task 9, server/rotations/blood-dk.json): its kit's casts (KITS), and the auras: Blood Plague
 * 55078 and Frost Fever 55095, the diseases on the target (Plague Strike's and Icy Touch's, S2a1); Rune Strike's window 56817
 * (the dodge or parry proc 56816's buff, S2a2; a server-only spell the pages name by Rune Strike, tactics/pageSpells.ts usableSpellOf); Blade Barrier 64859, the talent's buff (its proc, scripts/deathknight.ts
 * spell_dk_blade_barrier, DK l.2631–2650); Frost Presence 48263, the sheet's self buff (SPECS).
 * The Restoration Druid (S3c1, server/rotations/resto-druid.json): its kit's casts (KITS), and the auras: Clearcasting 16870, Omen
 * of Clarity's buff (scripts/druid.ts); Nature's Swiftness's aura 17116 on the caster (the cast's own, its kit spell); Tree of Life
 * 33891, the sheet's self buff (SPECS).
 * The Protection Paladin (S6c1, server/rotations/prot-paladin.json): its kit's casts (KITS) in the guide's order, the 6s, the 9s, the
 * spells the guide keeps for AoE and the pull, then the tactics' (taunts, defensives); `judgement` is Judgement of Wisdom 53408 and stands
 * for the playbook's judgement (rotation.ts PLAYBOOK_JUDGEMENT: casters.ts enableCasters swaps it for the unit's choice, providers.ts
 * JUDGEMENT_DEBUFFS; Wisdom by default), so Wisdom has no name of its own. The auras: Righteous Fury 25780 and Seal of Vengeance 31801, the
 * sheet's self buffs (SPECS), Holy Vengeance 31803 (the seal's DoT on the target), Forbearance 25771 (Lay on Hands' and Divine
 * Protection's, PAL l.1099–1105), Divine Plea's aura 54428 and Sacred Shield's 53601 are their kit spells.
 * The Discipline Priest (S7c1, server/rotations/disc-priest.json): its kit's casts (KITS), and the auras: Weakened Soul 6788 (PW:S's
 * ExcludeTargetAuraSpell, S7a1), Rapture 47537 (the premade's rank 3; its 12 s cooldown held on the rank, specificMods.ts rapture, read by
 * the `cooldownRunning` condition), Borrowed Time 59891 (the talent's buff; named for the off Greater Heal); Inner Focus 14751 and Inner
 * Fire 48168 are their kit spells' auras.
 */
export const ROTATION_SPELLS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  // The Affliction Warlock's bot (13 Dec 2026, server/rotations/affliction-warlock.json, Wowhead's guide): its casts, and the auras its
  // conditions read: the Glyph of Life Tap's buff 63321 (scripts/warlock.ts spell_warl_glyph_of_life_tap), Shadow Mastery 17800 (Improved
  // Shadow Bolt's debuff on the target, procs.ts), Shadow Trance 17941 (Nightfall's instant Shadow Bolt), Fel Armor 47893 (SPECS).
  // The Marksmanship Hunter's bot (13 Dec 2026, server/rotations/marksmanship-hunter.json, Wowhead's guide): its casts, and Hunter's Mark
  // 53338 and Serpent Sting 49001 as the debuffs their own casts leave, Rapid Fire 3045 as its own buff.
  "hunter:hunter": {
    autoShot: 75, killShot: 61006, serpentSting: 49001, chimeraShot: 53209, aimedShot: 49050, steadyShot: 49052,
    killCommand: 34026, silencingShot: 34490, rapidFire: 3045, readiness: 23989, huntersMark: 53338, misdirection: 34477,
    aspectOfTheViper: 34074, aspectOfTheDragonhawk: 61847,
    // 23 Dec 2026, the area spells (mod-playerbots' GenericHunterStrategy.cpp l.94–95).
    volley: 58434, multiShot: 49048,
  },
  // The Survival Hunter's bot (17 Dec 2026, server/rotations/survival-hunter.json, Wowhead's Survival guide): its casts, Hunter's Mark and
  // Serpent Sting as the debuffs their own casts leave, Rapid Fire and the aspects as its own buffs.
  "hunter:hunter:survival": {
    autoShot: 75, killShot: 61006, explosiveShot: 60053, serpentSting: 49001, blackArrow: 63672, aimedShot: 49050, steadyShot: 49052,
    killCommand: 34026, rapidFire: 3045, huntersMark: 53338, misdirection: 34477, aspectOfTheViper: 34074, aspectOfTheDragonhawk: 61847,
  },
  // The Beast Mastery Hunter's bot (17 Dec 2026, server/rotations/beast-mastery-hunter.json, mod-playerbots' Beast Mastery strategy): its casts,
  // Hunter's Mark 53338 and Serpent Sting 49001 as the debuffs their own casts leave, Aspect of the Viper as its own buff.
  "hunter:hunter:beast-mastery": {
    autoShot: 75, killShot: 61006, serpentSting: 49001, arcaneShot: 49045, steadyShot: 49052, killCommand: 34026, bestialWrath: 19574,
    rapidFire: 3045, huntersMark: 53338, misdirection: 34477, aspectOfTheViper: 34074, aspectOfTheDragonhawk: 61847,
  },
  "warlock:ranged": {
    shadowBolt: 47809, corruption: 47813, curseOfAgony: 47864, unstableAffliction: 47843, lifeTap: 57946, haunt: 59164, drainSoul: 47855,
    lifeTapGlyph: 63321, shadowMastery: 17800, shadowTrance: 17941, felArmor: 47893,
    // 23 Dec 2026, the area spell (mod-playerbots' GenericWarlockStrategy.cpp l.83–95).
    seedOfCorruption: 47836,
  },
  // The Frost Mage's bot (17 Dec 2026, server/rotations/frost-mage.json, wowtbc.gg's priority and Wowhead's guide): its casts, and the auras its
  // conditions read: Fingers of Frost's visual buff 74396 with the charges (Aura::HandleAuraSpecificMods SAU l.1479–1490; scripts/mageFrost.ts)
  // and Brain Freeze's "Fireball!" 57761 (the talent's buff, its proc row 57761).
  "mage:ranged:frost": {
    frostbolt: 42842, frostfireBolt: 47610, deepFreeze: 44572, iceLance: 42914, icyVeins: 12472, coldSnap: 11958, mirrorImage: 55342,
    evocation: 12051, fireBlast: 42873, fingersOfFrost: 74396, brainFreeze: 57761, moltenArmor: 43046,
  },
  "warlock:ranged:demonology": {
    shadowBolt: 47809, immolate: 47811, corruption: 47813, curseOfDoom: 47867, curseOfAgony: 47864, incinerate: 47838, soulFire: 47825,
    lifeTap: 57946, demonicEmpowerment: 47193, metamorphosis: 47241, immolationAura: 50589,
    lifeTapGlyph: 63321, shadowMastery: 17800, moltenCore: 71165, decimation: 63167, felArmor: 47893,
    seedOfCorruption: 47836,
  },
  // 17 Dec 2026, the Destruction Warlock's bot (server/rotations/destruction-warlock.json, Warcraft Tavern's Destruction rotation guide):
  // its casts, the curses' debuffs, Earth and Moon 60433 (the raid's 13 % spell damage taken, which Curse of the Elements does not stack with,
  // procs.ts), the Glyph of Life Tap's buff 63321 and the procs its bar shows: Backdraft 54277, Backlash 34936.
  "warlock:ranged:destruction": {
    immolate: 47811, conflagrate: 17962, chaosBolt: 59172, incinerate: 47838, curseOfTheElements: 47865, curseOfDoom: 47867, curseOfAgony: 47864,
    lifeTap: 57946, shadowburn: 47827, corruption: 47813, lifeTapGlyph: 63321, earthAndMoon: 60433, felArmor: 47893, backdraft: 54277, backlash: 34936,
  },
  "mage:ranged": {
    fireball: 42833, pyroblast: 42891, scorch: 42859, fireBlast: 42873, livingBomb: 55360, evocation: 12051,
    // 25 Dec 2026, the gem the Arcane Mage carries too (mod-playerbots' GenericMageStrategy.cpp l.109–110).
    manaSapphire: 42987,
    hotStreak: 48108, improvedScorch: 22959, ignite: 12654, clearcasting: 12536, pushingTheLimit: 70753, moltenArmor: 43046,
    // 17 Dec 2026, the guardians in the bot rotations: Mirror Image (src/engine/mirrorImage.ts).
    mirrorImage: 55342,
    // 23 Dec 2026, the area spell (mod-playerbots' GenericMageStrategy.cpp l.187–197).
    // 22 Dec 2026: Blizzard while the Flamestrike burns (l.195).
    flamestrike: 42926, blizzard: 42940,
  },
  // 17 Dec 2026, the Arcane Mage's bot (server/rotations/arcane-mage.json): its casts, and the auras its conditions read: Arcane Blast's
  // stacking debuff on the mage 36032 (spell_mage_arcane_blast's trigger), Missile Barrage 44401 (the talent's buff), Clearcasting 12536
  // (Arcane Concentration's), Arcane Power 12042 and Presence of Mind 12043 (their own auras), Molten Armor 43046 (SPECS).
  "mage:ranged:arcane": {
    arcaneBlast: 42897, arcaneMissiles: 42846, arcaneBarrage: 44781, arcanePower: 12042, presenceOfMind: 12043, icyVeins: 12472,
    evocation: 12051, manaSapphire: 42987, mirrorImage: 55342, fireBlast: 42873,
    arcaneBlastStack: 36032, missileBarrage: 44401, clearcasting: 12536, moltenArmor: 43046,
  },
  "deathknight:tank": {
    bloodStrike: 49930, runeTap: 48982, plagueStrike: 49921, icyTouch: 49909, heartStrike: 55262, deathStrike: 49924, bloodBoil: 49941,
    deathAndDecay: 49938, runeStrike: 56815, darkCommand: 56222, vampiricBlood: 55233, iceboundFortitude: 48792, mindFreeze: 47528,
    bloodTap: 45529, empowerRuneWeapon: 47568, pestilence: 50842, deathCoil: 49895,
    bloodPlague: 55078, frostFever: 55095, runeStrikeReady: 56817, bladeBarrier: 64859, frostPresence: 48263,
    // 17 Dec 2026, before the pull (rotation.ts Entry.prePull): Army of the Dead (src/engine/ghouls.ts).
    armyOfTheDead: 42650,
  },
  // The Frost Death Knight's bot (13 Dec 2026, server/rotations/frost-dk.json, Wowhead's guide): its casts, its diseases, Killing Machine
  // 51124 and Rime's Freezing Fog 59052 as the procs it spends.
  "deathknight:melee": {
    icyTouch: 49909, plagueStrike: 49921, pestilence: 50842, bloodTap: 45529, unbreakableArmor: 51271, frostStrike: 55268, howlingBlast: 51411,
    obliterate: 51425, bloodStrike: 49930, empowerRuneWeapon: 47568, frostFever: 55095, bloodPlague: 55078, killingMachine: 51124, freezingFog: 59052,
    hornOfWinter: 57623,
    // 17 Dec 2026, before the pull (rotation.ts Entry.prePull): Army of the Dead (src/engine/ghouls.ts).
    armyOfTheDead: 42650,
  },
  // The Unholy Death Knight's bot (18 Dec 2026, server/rotations/unholy-dk.json, Wowhead's Unholy guide): its casts, its diseases, Desolation
  // 66803 and Bone Shield 49222 as the buffs it keeps up.
  "deathknight:melee:unholy": {
    icyTouch: 49909, plagueStrike: 49921, bloodStrike: 49930, scourgeStrike: 55271, deathCoil: 49895, deathAndDecay: 49938, bloodTap: 45529,
    empowerRuneWeapon: 47568, summonGargoyle: 49206, boneShield: 49222, hornOfWinter: 57623, armyOfTheDead: 42650,
    frostFever: 55095, bloodPlague: 55078, desolation: 66803,
  },
  // The Balance Druid's bot (13 Dec 2026, server/rotations/balance-druid.json, Wowhead's guide): its casts, its debuffs, Eclipse (Lunar)
  // 48518 and (Solar) 48517 as the buffs its filler follows.
  "druid:ranged": {
    wrath: 48461, starfire: 48465, moonfire: 48463, insectSwarm: 48468, starfall: 53201, faerieFire: 770, innervate: 29166, barkskin: 22812,
    lunarEclipse: 48518, solarEclipse: 48517,
    // 17 Dec 2026, the guardians in the bot rotations: Force of Nature (src/engine/guardians.ts).
    forceOfNature: 33831,
    // 22 Dec 2026, the area spell (mod-playerbots' GenericDruidStrategy.cpp l.170).
    hurricane: 48467,
  },
  // The Shadow Priest's bot (13 Dec 2026, server/rotations/shadow-priest.json, Wowhead's guide): its casts and its DoTs.
  "priest:ranged": {
    vampiricTouch: 48160, devouringPlague: 48300, shadowWordPain: 48125, mindBlast: 48127, mindFlay: 48156, shadowWordDeath: 48158,
    shadowfiend: 34433,
    // 25 Dec 2026, for its mana (mod-playerbots' ShadowPriestStrategy.cpp l.38–44).
    dispersion: 47585,
    // 23 Dec 2026, the area spell (mod-playerbots' ShadowPriestStrategy.cpp l.97–104).
    mindSear: 53023,
  },
  // The Fury Warrior's bot (13 Dec 2026, server/rotations/fury-warrior.json, Wowhead's guide): its casts and Bloodsurge's Slam! 46916.
  "warrior:melee": {
    bloodthirst: 23881, whirlwind: 1680, slam: 47475, heroicStrike: 47450, execute: 47471, deathWish: 12292, bloodrage: 2687,
    battleShout: 47436, bloodsurge: 46916, sunderArmor: 7386, sunderArmorDebuff: 58567,
    // 22 Dec 2026, the area spell (mod-playerbots' GenericWarriorStrategy.cpp l.60–66).
    cleave: 47520,
  },
  // 17 Dec 2026, the Arms Warrior's bot (server/rotations/arms-warrior.json, Wowhead's Arms rotation): its casts, Rend's DoT, Taste for
  // Blood's 60503 and Sudden Death's 52437 (the procs it spends), and the Sunder Armor stacks from anyone.
  "warrior:melee:arms": {
    rend: 47465, overpower: 7384, mortalStrike: 47486, execute: 47471, slam: 47475, heroicStrike: 47450, bladestorm: 46924, sweepingStrikes: 12328,
    battleShout: 47436, sunderArmor: 7386, bloodrage: 2687, tasteForBlood: 60503, suddenDeath: 52437, sunderArmorDebuff: 58567,
  },
  // 17 Dec 2026, the Protection Warrior's bot (server/rotations/prot-warrior.json): the boss debuffs anyone may hold, the 574 attack power
  // ones (Demoralizing Shout 47437, Vindication 26017, Demoralizing Roar 48560) and the 20 % attack-speed ones (Thunder Clap 47502,
  // Judgements of the Just 68055, Infected Wounds' rank 3 58181).
  "warrior:tank": {
    shieldSlam: 47488, revenge: 57823, devastate: 47498, thunderClap: 47502, shockwave: 46968, heroicStrike: 47450, shieldBlock: 2565,
    shieldWall: 871, lastStand: 12975, demoralizingShout: 47437, bloodrage: 2687, vindication: 26017, demoralizingRoar: 48560,
    judgementsOfTheJust: 68055, infectedWounds: 58181,
  },
  // 17 Dec 2026, the Combat Rogue's bot (server/rotations/combat-rogue.json).
  "rogue:melee": {
    sinisterStrike: 48638, eviscerate: 48668, sliceAndDice: 6774, rupture: 48672, exposeArmor: 8647, adrenalineRush: 13750,
    bladeFlurry: 13877, sunderArmorDebuff: 58567, killingSpree: 51690, tricksOfTheTrade: 57934,
    // 22 Dec 2026, the area spell (mod-playerbots' GenericRogueStrategy.cpp l.281).
    fanOfKnives: 51723,
  },
  // 17 Dec 2026, the Subtlety Rogue's bot (server/rotations/subtlety-rogue.json, Wowhead's guide): its casts, Shadow Dance as its buff and
  // cooldown, Sunder Armor's debuff 58567 (Expose Armor does not stack with it).
  "rogue:melee:subtlety": {
    hemorrhage: 48660, eviscerate: 48668, sliceAndDice: 6774, rupture: 48672, exposeArmor: 8647, sunderArmorDebuff: 58567, shadowDance: 51713,
    ambush: 48691, garrote: 48676, shadowstep: 36554, vanish: 26889, tricksOfTheTrade: 57934,
  },
  // 17 Dec 2026, the Assassination Rogue's bot (server/rotations/assassination-rogue.json): its casts, Hunger for Blood's buff 63848,
  // Overkill's 58427, a warrior's Sunder Armor debuff 58567.
  "rogue:melee:assassination": {
    mutilate: 48666, envenom: 57993, sliceAndDice: 6774, hungerForBlood: 51662, hungerForBloodBuff: 63848, rupture: 48672, exposeArmor: 8647,
    coldBlood: 14177, tricksOfTheTrade: 57934, vanish: 26889, overkill: 58427, sunderArmorDebuff: 58567,
  },
  // 17 Dec 2026, the Feral cat's bot (server/rotations/feral-cat.json): its casts, Clearcasting 16870 and the Mangle debuffs (a bear's
  // 48564, an Arms Warrior's Trauma 46857).
  "druid:melee": {
    tigersFury: 50213, berserk: 50334, savageRoar: 52610, clearcasting: 16870, shred: 48572, rip: 49800, rake: 48574, mangleCat: 48566,
    mangleBear: 48564, trauma: 46857,
  },
  // 17 Dec 2026, the Feral bear's bot (server/rotations/feral-bear.json): its casts and the attack power debuffs it does not stack with.
  "druid:tank": {
    survivalInstincts: 61336, frenziedRegeneration: 22842, barkskin: 22812, berserk: 50334, mangleBear: 48564, faerieFireFeral: 16857,
    lacerate: 48568, demoralizingRoar: 48560, vindication: 26017, demoralizingShout: 47437, maul: 48480, swipeBear: 48562,
  },
  // 17 Dec 2026, the Restoration Shaman's bot (server/rotations/resto-shaman.json).
  "shaman:healer": {
    waterShield: 57960, earthShield: 49284, naturesSwiftness: 16188, healingWave: 49273, riptide: 61301, tidalForce: 55198, chainHeal: 55459,
    lesserHealingWave: 49276,
    // 17 Dec 2026, its totems (src/engine/totems.ts).
    stoneskinTotem: 58753, flametongueTotem: 58656, healingStreamTotem: 58757, wrathOfAirTotem: 3738, manaSpringTotem: 58774, manaTideTotem: 16190, tremorTotem: 8143,
  },
  // The Elemental Shaman's bot (13 Dec 2026, server/rotations/elemental-shaman.json, Wowhead's guide): its casts and Flame Shock's DoT.
  "shaman:ranged": {
    lightningBolt: 49238, flameShock: 49233, lavaBurst: 60043, frostShock: 49236, elementalMastery: 16166, waterShield: 57960,
    // 22 Dec 2026, the area spell (mod-playerbots' GenericShamanStrategy.cpp l.161).
    chainLightning: 49271,
    // 25 Dec 2026, for its mana (mod-playerbots' ElementalShamanStrategy.cpp l.83–91).
    thunderstorm: 59159,
    // 17 Dec 2026, its totems (src/engine/totems.ts).
    stoneskinTotem: 58753, totemOfWrath: 57722, manaSpringTotem: 58774, wrathOfAirTotem: 3738, searingTotem: 58704, tremorTotem: 8143,
  },
  // The Enhancement Shaman's bot (13 Dec 2026, server/rotations/enhancement-shaman.json, Wowhead's guide): its casts, Flame Shock's DoT and
  // Maelstrom Weapon's stacks 53817.
  "shaman:melee": {
    stormstrike: 17364, lavaLash: 60103, earthShock: 49231, flameShock: 49233, lightningBolt: 49238, shamanisticRage: 30823, lightningShield: 49281,
    maelstromWeapon: 53817,
    // 17 Dec 2026, its totems and Fire Nova (src/engine/totems.ts).
    strengthOfEarthTotem: 58643, magmaTotem: 58734, healingStreamTotem: 58757, windfuryTotem: 8512, fireNova: 61657,
    // 17 Dec 2026, the guardians in the bot rotations: Feral Spirit (src/engine/guardians.ts).
    feralSpirit: 51533,
  },
  // The Retribution Paladin's bot (13 Dec 2026, server/rotations/ret-paladin.json, Wowhead's guide): its casts, Seal of Vengeance and The
  // Art of War's buff 59578.
  "paladin:melee": {
    crusaderStrike: 35395, divineStorm: 53385, judgement: 53408, consecration: 48819, exorcism: 48801, hammerOfWrath: 48806, holyWrath: 48817,
    avengingWrath: 31884, divinePlea: 54428, sealOfVengeance: 31801, sacredShield: 53601, artOfWar: 59578,
  },
  // The Holy Paladin's bot (13 Dec 2026, server/rotations/holy-paladin.json, Wowhead's guide): its casts and Judgements of the Pure 54153.
  "paladin:healer": {
    holyLight: 48782, flashOfLight: 48785, holyShock: 48825, beaconOfLight: 53563, sacredShield: 53601, judgement: 20271, divinePlea: 54428,
    sealOfWisdom: 20166, divineIllumination: 31842, divineFavor: 20216, cleanse: 4987, layOnHands: 48788, judgementsOfThePure: 54153, judgementDebuff: 20185,
  },
  "druid:healer": {
    healingTouch: 48378, rejuvenation: 48441, regrowth: 48443, lifebloom: 48451, swiftmend: 18562, innervate: 29166, nourish: 50464,
    wildGrowth: 53251, tranquility: 48447, naturesSwiftness: 17116, barkskin: 22812, removeCurse: 2782,
    clearcasting: 16870, treeOfLife: 33891,
  },
  "paladin:tank": {
    shieldOfRighteousness: 61411, hammerOfTheRighteous: 53595, holyShield: 48952, sacredShield: 53601, divinePlea: 54428, consecration: 48819,
    hammerOfWrath: 48806, judgement: 53408, judgementOfLight: 20271, judgementOfJustice: 53407, avengersShield: 48827, holyWrath: 48817,
    exorcism: 48801, layOnHands: 48788, handOfReckoning: 62124, righteousDefense: 31789, divineProtection: 498, divineSacrifice: 64205,
    righteousFury: 25780, sealOfVengeance: 31801, holyVengeance: 31803, forbearance: 25771,
  },
  "priest:healer": {
    powerWordShield: 48066, penance: 53007, prayerOfMending: 48113, flashHeal: 48071, bindingHeal: 48120, greaterHeal: 48063, renew: 48068,
    prayerOfHealing: 48072, desperatePrayer: 48173, divineHymn: 64843, painSuppression: 33206, powerInfusion: 10060, innerFocus: 14751,
    hymnOfHope: 64901, dispelMagic: 988, abolishDisease: 552, innerFire: 48168,
    // The full bar's (17 Dec 2026): names for the human's spells; the bot's rotation casts none of them.
    fearWard: 6346, psychicScream: 10890, fade: 586, holyNova: 48078, smite: 48123, holyFire: 48135, mindBlast: 48127, shadowWordPain: 48125,
    shadowWordDeath: 48158, devouringPlague: 48300, mindSear: 53023, shadowfiend: 34433, shackleUndead: 10955,
    weakenedSoul: 6788, rapture: 47537, borrowedTime: 59891,
  },
  // The Holy Priest's bot (17 Dec 2026, server/rotations/holy-priest.json, Wowhead's Holy guide): its casts (KITS), and the auras its
  // conditions read: Weakened Soul 6788 (as the Discipline Priest's), Surge of Light 33151 (the talent 33154's buff: a free, instant Flash
  // Heal), Serendipity 63734 (the talent 63737's buff, stacking to 3: Greater Heal and Prayer of Healing faster), Renew 48068 as the HoT on the
  // target; Inner Focus 14751 and Inner Fire 48168 are their kit spells' auras.
  "priest:healer:holy": {
    prayerOfMending: 48113, circleOfHealing: 48089, flashHeal: 48071, bindingHeal: 48120, renew: 48068, prayerOfHealing: 48072, greaterHeal: 48063,
    dispelMagic: 988, abolishDisease: 552, guardianSpirit: 47788, divineHymn: 64843, innerFocus: 14751, powerWordShield: 48066, hymnOfHope: 64901,
    innerFire: 48168, fade: 586, shadowfiend: 34433,
    // The full bar's: names for the human's spells; the bot's rotation casts none of them.
    fearWard: 6346, psychicScream: 10890, holyNova: 48078, smite: 48123, holyFire: 48135, mindBlast: 48127, shadowWordPain: 48125,
    shadowWordDeath: 48158, devouringPlague: 48300, mindSear: 53023, shackleUndead: 10955,
    weakenedSoul: 6788, surgeOfLight: 33151, serendipity: 63734,
  },
};
