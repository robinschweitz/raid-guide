import enhancements from "./enhancements.json" with { type: "json" };
import versions264 from "./gear264.json" with { type: "json" };
import { specKey } from "../engine/character/specs.ts";

// The characters' gear (both heroic modes: at item level 264, GearTier below): each class's ICC tier set (T10, item level 251, AzerothCore's item_template)
// with matching belt, boots, bracers and weapons of the same level and each spec's cloak (CLOAKS), as a raid in the owner's
// video would wear it. Entries by visible slot (1 head, 3 shoulders, 5 chest, 6 waist, 7 legs, 8 feet,
// 9 wrists, 10 hands, 15 back, 16 main hand, 17 off hand, 18 ranged); their looks come from the
// locale's Item.dbc through the gateway (ItemRecords.ts).

const PLATE = { 6: 51000, 8: 50772, 9: 50796 };   // Etched Dragonbone Girdle, Ancient Skeletal Boots, Bracers of Pale Illumination
const MAIL = { 6: 50762, 8: 50812, 9: 50774 };    // Blood-Drinker's Girdle, Shuffling Shoes, Coldwraith Bracers
const LEATHER = { 6: 50778, 8: 50783, 9: 50985 }; // Cord of Dark Suffering, Boots of the Frozen Seed, Vambraces of the Frost Wyrm Queen
const CLOTH = { 6: 50773, 8: 50804, 9: 50785 };   // Cauterized Cord, Icecrown Spire Sandals, Bracers of Dark Blessings
/**
 * The back slot, each spec's cloak in Wowhead's WotLK Classic Phase 4 best-in-slot lists, read 22 Nov
 * 2026 (https://www.wowhead.com/wotlk/guide/classes/<class>/<spec>/<role>-bis-gear-pve-phase-4: the
 * "Back" table's first row), each in its lowest version in AzerothCore's item_template, like the
 * jewellery below; Vereesa's Dexterity (47545) is the Alliance twin of the guides' Sylvanas' Cunning.
 */
const CLOAKS = {
  tank: 50074,      // Royal Crimson Cloak (Blood-Queen Lana'thel, 264): Blood Death Knight, Protection Warrior and Paladin
  frost: 50019,     // Winding Sheet (264): Frost Death Knight
  agility: 47545,   // Vereesa's Dexterity (272): Fury, Marksmanship, Combat, Feral (cat)
  slayer: 49998,    // Shadowvault Slayer's Cloak (Gunship, 264): Retribution
  caster: 53489,    // Cloak of Burning Dusk (Halion, 271): Holy, Discipline, Shadow, the three Shamans, Fire, Frost (mage), Affliction, Restoration and Balance
  bear: 50466,      // Sentinel's Winter Cloak (Emblems of Frost, 264): Feral (bear), the guide's survival pick
} as const;
const STAFF = 50805;                              // Abracadaver

/** Head, shoulders, chest, legs, hands of a T10 set. */
const set = (head: number, shoulders: number, chest: number, legs: number, hands: number) => ({ 1: head, 3: shoulders, 5: chest, 7: legs, 10: hands });

const SHIELD = 50794;                             // Neverending Winter
const MACE = 50050;                               // Cudgel of Furious Justice (unique-equippable: one only)
const GREATSWORD = 50048;                         // Quel'Delar, Might of the Faithful (item_template's name; unique-equippable, Flags 0x80000)

/**
 * Each class and role's gear (`class:role`), its T10 set matched to the spec by the set's bonus spell in
 * ItemSet.dbc (field 35, e.g. set 885: 70798 "Item - Priest T10 Healer 4P Bonus"). Every class-role
 * pair of raid.ts CLASS_ROLES has one.
 */
export const GEAR: Readonly<Record<string, Readonly<Record<number, number>>>> = {
  // Ymirjar Lord's Plate (set 896, protection), mace and shield; Ymirjar Lord's Battlegear (895), two Glorenzelg, High-Blade of the
  // Silver Hand (Titan's Grip, 17 Dec 2026): the guide's best two-hander after the legendary (Wowhead's "Fury Warrior DPS Phase 4 Best
  // in Slot Gear", Babyhoof, updated 2024/02/05, read 17 Dec 2026; its weapon table lists only two-handers), in its lowest version, 50070
  // (271; Flags 0, maxcount 0, so two can be worn), as the Frost DK's two Havoc's Calls (Fable, 6 Dec 2026, Q1). Quel'Delar 50048,
  // worn before, is unique-equippable, and with one two-hander the bot swung half as often as Rising Gods' Fury warriors (17 Dec 2026:
  // about 10 white swings a minute against their 30).
  "warrior:tank": { ...set(50848, 50846, 50850, 50847, 50849), ...PLATE, 15: CLOAKS.tank, 16: MACE, 17: SHIELD },
  "warrior:melee": { ...set(50080, 50082, 50078, 50081, 50079), ...PLATE, 15: CLOAKS.agility, 16: 50070, 17: 50070 },
  // The Arms Warrior (17 Dec 2026): the Fury Warrior's Ymirjar Lord's Battlegear (895: its bonus spells 70854 and 70847 are the melee
  // warrior's, ItemSet.dbc), the plate set and Vereesa's Dexterity, the first row of the "Back" table of Wowhead's "Arms Warrior DPS
  // Phase 4 Best in Slot Gear" (Babyhoof, updated 2024-01-07, read 17 Dec 2026,
  // https://www.wowhead.com/wotlk/guide/classes/warrior/arms/dps-bis-gear-pve-phase-4). One two-hander: Oathbinder, Charge of the
  // Ranger-General, the guide's best two-hander after the legendary ("[Oathbinder] is the best 284 Two handed weapon from Heroic Lich King
  // for Arms, as [Glorenzelg] overcaps our expertise"), a polearm, in its lowest version 50425 (271, item_template: class 2, subclass 6),
  // as the Fury Warrior's Glorenzelg. Shadowmourne, the legendary, is left out as for every premade.
  "warrior:melee:arms": { ...set(50080, 50082, 50078, 50081, 50079), ...PLATE, 15: CLOAKS.agility, 16: 50425 },
  // Lightsworn Plate (901, protection), Bonebreaker Scepter and Neverending Winter.
  "paladin:tank": { ...set(50862, 50860, 50864, 50861, 50863), ...PLATE, 15: CLOAKS.tank, 16: MACE, 17: SHIELD },
  // Lightsworn Garb (899, holy), mace and shield; Lightsworn Battlegear (900, retribution), the Claymore.
  "paladin:healer": { ...set(50867, 50865, 50869, 50866, 50868), ...PLATE, 15: CLOAKS.caster, 16: MACE, 17: SHIELD },
  "paladin:melee": { ...set(50326, 50324, 50328, 50325, 50327), ...PLATE, 15: CLOAKS.slayer, 16: GREATSWORD },
  // Ahn'Kahar Blood Hunter's Battlegear (891), Hersir's Greatspear and Njorndar Bone Bow.
  "hunter:hunter": { ...set(50115, 50117, 50118, 50116, 50114), ...MAIL, 15: CLOAKS.agility, 16: 51022, 18: 49981 },
  // The Survival Hunter (17 Dec 2026): the same Ahn'Kahar Blood Hunter's Battlegear (891) and cloak, Vereesa's Dexterity (the guide's "Sylvanas'
  // Cunning/Vereesa's Dexterity is still the best option"); the two-hander and the bow are the first rows of Wowhead's "Survival Hunter DPS
  // Phase 4 Best in Slot Gear" (Veramos, updated 2024/01/06, read 17 Dec 2026, https://www.wowhead.com/wotlk/guide/classes/hunter/survival/
  // dps-bis-gear-pve-phase-4): Oathbinder, Charge of the Ranger-General in its lowest version 50425 (271; 50735 is the heroic 284) and
  // Fal'inrush, Defender of Quel'thalas 49981 (271, the Marksmanship premade's).
  "hunter:hunter:survival": { ...set(50115, 50117, 50118, 50116, 50114), ...MAIL, 15: CLOAKS.agility, 16: 50425, 18: 49981 },
  // The Beast Mastery Hunter (17 Dec 2026): the Marksmanship premade's gear. Wowhead's "Beast Mastery Hunter DPS Phase 4 Best in Slot Gear"
  // could not be read from here (its /wotlk/ path serves Cataclysm Classic now, read 17 Dec 2026); mod-playerbots' own best-in-slot table, the
  // module whose premade talents he has, gives Beast Mastery (playerbots_bis_gear class 3, tab 0, auto_gear_score_limit 264 "Phase 4",
  // data/sql/playerbots/updates/2026_04_28_00_playerbots_bis_gear.sql l.1908–1921) the same rows as Marksmanship (tab 1, l.2117–2131): the
  // Sanctified Ahn'Kahar set, Fal'inrush, Vereesa's Dexterity, Sindragosa's Cruel Claw, Ashen Band of Endless Vengeance, Deathbringer's
  // Will; it names no Beast Mastery main hand (Marksmanship's is Oathbinder), so Hersir's Greatspear stays. Each in its lowest version as above.
  "hunter:hunter:beast-mastery": { ...set(50115, 50117, 50118, 50116, 50114), ...MAIL, 15: CLOAKS.agility, 16: 51022, 18: 49981 },
  // Shadowblade's Battlegear (890); Havoc's Call, Blade of Lordaeron Kings in the main hand (a 2.6 s axe) and Scourgeborne Waraxe in the
  // off hand (a 1.5 s axe) (17 Dec 2026): the Combat rogue's ICC weapons of mod-playerbots' own best-in-slot table, the module whose
  // premade talents she has (playerbots_bis_gear class 4, tab 1 Combat, slots 15 and 16, auto_gear_score_limit 290 "Phase 5": 50737 and
  // 50654; data/sql/playerbots/updates/2026_04_28_00_playerbots_bis_gear.sql l.2774–2775; its 264 "Phase 4" rows have no weapons,
  // l.2742–2756), each in its lowest version as the other weapons here (Fable, 6 Dec 2026, Q1): 50012 (271, the Frost DK's) and 50411
  // (264). Two axes fit the premade's Hack and Slash 5/5 (13964: swords and axes). Before: two Flesh-Carving Scalpels 51011 (1.4 s daggers,
  // from the spike, no source), against those talents.
  "rogue:melee": { ...set(50089, 50105, 50087, 50090, 50088), ...LEATHER, 15: CLOAKS.agility, 16: 50012, 17: 50411 },
  // The Subtlety Rogue (17 Dec 2026): the same Shadowblade's Battlegear (890, the rogue's only T10 set: ItemSet.dbc 890's 4P bonus 70803 "Item -
  // Rogue T10 4P Bonus") and leather; its own cloak and weapons from Wowhead's "Subtlety Rogue DPS Phase 4 Best in Slot Gear" (WotLK Classic,
  // updated 2024/01/05, read 17 Dec 2026, https://www.wowhead.com/wotlk/guide/classes/rogue/subtlety/dps-bis-gear-pve-phase-4), each table's
  // "Best" row in its lowest version in item_template: back Shawl of Nerubian Silk 51933 → 50764 (251); main hand Heartpierce 50641 → 49982
  // (264, a 1.8 s dagger: "you want a slow dagger for big [Ambush] damage during your [Shadow Dance]"); off hand Lungbreaker 50621 → 50183
  // (264, a 1.4 s dagger).
  "rogue:melee:subtlety": { ...set(50089, 50105, 50087, 50090, 50088), ...LEATHER, 15: 50764, 16: 49982, 17: 50183 },
  // The Assassination Rogue (17 Dec 2026): Shadowblade's Battlegear (890) as the Combat rogue's; the back and the two daggers Mutilate needs
  // (EquippedItemSubClassMask 0x8000, daggers, in both hands) from Wowhead's "Assassination Rogue DPS Phase 4 Best in Slot Gear" (Simonize,
  // updated 2024/01/05, read 17 Dec 2026, https://www.wowhead.com/wotlk/guide/classes/rogue/assassination/dps-bis-gear-pve-phase-4): the
  // "Back" table's first row, Shadowvault Slayer's Cloak (50653, 277), in its lowest version 49998 (264, CLOAKS.slayer); the weapon table's
  // two "Best" rows, Lungbreaker 50621 (main hand, a 1.4 s dagger) and Heaven's Fall, Kryss of a Thousand Lies 50736 (off hand, 1.8 s), in
  // their lowest versions 50183 (264) and 50426 (271). Its enhancements (enhancements.json) are the Combat rogue's but for the gem: Bright
  // Cardinal Ruby 40114 (Wowhead's "Assassination Rogue DPS Enchants and Gems", Simonize, read 17 Dec 2026,
  // https://www.wowhead.com/wotlk/guide/classes/rogue/assassination/dps-enchants-gems-pve: "Raw attack power gems ... your go-to option" once
  // the poison hit and expertise caps are reached; this gear is below both, docs/GAPS.md); its enchant picks match the Combat rogue's.
  "rogue:melee:assassination": { ...set(50089, 50105, 50087, 50090, 50088), ...LEATHER, 15: CLOAKS.slayer, 16: 50183, 17: 50426 },
  // Crimson Acolyte's Raiment (885, healer: 70798 "Priest T10 Healer"; the ten's healer wore 886, the
  // shadow set, before 22 Nov 2026), Abracadaver; Crimson Acolyte's Regalia (886, shadow), with a wand.
  "priest:healer": { ...set(50765, 50767, 50768, 50769, 50766), ...CLOTH, 15: CLOAKS.caster, 16: STAFF },
  // The Holy Priest (17 Dec 2026): the healer set 885 as the Discipline Priest's, and the weapons of Wowhead's "Holy Priest Healer Phase 4
  // Best in Slot Gear" (updated 2024-01-04, read 17 Dec 2026, https://www.wowhead.com/wotlk/guide/classes/priest/holy/healer-bis-gear-pve-phase-4;
  // its text read from the page's guide markup): the main hand's first row, Val'anyr, Hammer of Ancient Kings 46017 ("Best - Legendary", also
  // the main hand of both of its gear-planner sets; one version in item_template), and the off hand's first row, Sundial of Eternal Dusk
  // (50635, 25H) in its lowest version 50423 (264). The back is its first row, Cloak of Burning Dusk (54583) in its lowest version 53489.
  "priest:healer:holy": { ...set(50765, 50767, 50768, 50769, 50766), ...CLOTH, 15: CLOAKS.caster, 16: 46017, 17: 50423 },
  "priest:ranged": { ...set(50392, 50396, 50394, 50393, 50391), ...CLOTH, 15: CLOAKS.caster, 16: STAFF, 18: 50033 },
  // Scourgelord's Plate (898, tank), the Enforcer's sword; Scourgelord's Battlegear (897), two Havoc's Calls, Blade of Lordaeron
  // Kings: the main- and off-hand best in slot of Wowhead's "Frost Death Knight DPS Phase 4 Best in Slot Gear" (Deance, updated
  // 2024-01-16, read 6 Dec 2026), in its lowest version, 50012 (271, The Lich King 25N; item_template base l.44190; Flags 0,
  // maxcount 0, so two can be worn). They replace two Quel'Delar, Cunning of the Shadows 50046 (Fable, 6 Dec 2026, Q1), which is
  // unique-equippable (Flags 0x80000, l.44220; Player.cpp l.14202 refuses the second) and has armour penetration where 50012 has
  // haste. Havoc's Call is an agility weapon too: ICC has no strength one-hander for this role, and the guide's ICC one-handers
  // (Bloodvenom Blade, Gutbuster, Frost Giant's Cleaver) are agility as well. The enchants stay (enhancements.json: Razorice on 16,
  // Fallen Crusader on 17).
  "deathknight:tank": { ...set(50855, 50853, 50857, 50854, 50856), ...PLATE, 15: CLOAKS.tank, 16: GREATSWORD },
  "deathknight:melee": { ...set(50096, 50098, 50094, 50097, 50095), ...PLATE, 15: CLOAKS.frost, 16: 50012, 17: 50012 },
  // The Unholy Death Knight (17 Dec 2026): the Frost DK's Scourgelord's Battlegear (897, the melee set: ItemSet.dbc's bonus spells 70655 and
  // 70656 "Item - Death Knight T10 Melee 2P/4P Bonus") and cloak, and Shadowmourne 49623 (its only version, item level 284; Flags 0,
  // maxcount 1). The premade (mod-playerbots' "unholy pve", PremadeSpecLink.6.2.80) is a two-hander's build: Two-Handed Weapon
  // Specialization 2/2 (55108) and no Frost talent (no Threat of Thassarian). Wowhead's "Unholy Death Knight DPS Phase 4 Best in Slot Gear"
  // (Deance, updated 2024/01/09, read 17 Dec 2026, https://www.wowhead.com/wotlk/guide/classes/death-knight/unholy/dps-bis-gear-pve-phase-4):
  // its main hand "Best" is Shadowmourne, "the only 2H weapon powerful enough", and its back "Best" Winding Sheet (50677, the 277 version; its
  // lowest 50019 is CLOAKS.frost). mod-playerbots' own best-in-slot table names Shadowmourne for Unholy's main hand too (playerbots_bis_gear
  // class 6, tab 2, slot 15, "Phase 5": data/sql/playerbots/updates/2026_04_28_00_playerbots_bis_gear.sql l.3985). The guide's "Best -
  // Realistic" two Havoc's Calls are its dual-wield build, which the premade's talents are not.
  "deathknight:melee:unholy": { ...set(50096, 50098, 50094, 50097, 50095), ...PLATE, 15: CLOAKS.frost, 16: 49623 },
  // Frost Witch's Garb (892, restoration), mace and shield; Battlegear (894, enhancement), two Havoc's Calls, Blade of Lordaeron Kings,
  // in their lowest version as the Frost DK's: "two Havoc's Call, Blade of Lordaeron Kings are also very strong" (Wowhead's "Enhancement
  // Shaman DPS Phase 4 Best in Slot Gear", Woah, updated 2024/01/09, read 20 Dec 2026,
  // https://www.wowhead.com/wotlk/guide/classes/shaman/enhancement/dps-bis-gear-pve-phase-4); its best pair has the spell power mace Royal
  // Scepter of Terenas II in the main hand. They replace two Cudgels of Furious Justice 50050, which are unique-equippable: the reference
  // server refused the second (EQUIP_ERR_ITEM_UNIQUE_EQUIPABLE 67, Item.h l.114; 20 Dec 2026). Regalia (893, elemental), Abracadaver.
  "shaman:healer": { ...set(50837, 50839, 50835, 50838, 50836), ...MAIL, 15: CLOAKS.caster, 16: MACE, 17: SHIELD },
  "shaman:melee": { ...set(50832, 50834, 50830, 50833, 50831), ...MAIL, 15: CLOAKS.caster, 16: 50012, 17: 50012 },
  "shaman:ranged": { ...set(50843, 50845, 50841, 50844, 50842), ...MAIL, 15: CLOAKS.caster, 16: STAFF },
  // Bloodmage's Regalia (883), Abracadaver and Lana'thel's Bloody Nail.
  "mage:ranged": { ...set(50276, 50279, 50278, 50277, 50275), ...CLOTH, 15: CLOAKS.caster, 16: STAFF, 18: 50033 },
  // Frost (17 Dec 2026): the Fire Mage's Bloodmage's Regalia (883) and cloth, with the weapons and cloak of Wowhead's "Frost Mage DPS
  // Phase 4 Best in Slot Gear" (Foolipe, updated 2024/01/05, read 17 Dec 2026;
  // https://www.wowhead.com/wotlk/guide/classes/mage/frost/dps-bis-gear-pve-phase-4), each table's first ("Best") row in its lowest
  // version in item_template: Back, Cloak of Burning Dusk 53489 (CLOAKS.caster, 271; the guide's 54583 is 284); Main Hand, Bloodsurge,
  // Kel'Thuzad's Blade of Agony 50427 (271, maxcount 1; the guide's 50732 is 284); Off Hand, Shadow Silk Spindle 50173 (264; 50719 is
  // 277); Wand, Corpse-Impaling Spike 50033 (264; 50684 is 277), the Fire Mage's.
  "mage:ranged:frost": { ...set(50276, 50279, 50278, 50277, 50275), ...CLOTH, 15: CLOAKS.caster, 16: 50427, 17: 50173, 18: 50033 },
  // The Arcane Mage (17 Dec 2026): the same Bloodmage's Regalia (883, the mage's only T10 set) and cloth; the cloak and weapons of
  // mod-playerbots' own best-in-slot table for its premade (playerbots_bis_gear class 8, tab 0 Arcane; data/sql/playerbots/updates/
  // 2026_04_28_00_playerbots_bis_gear.sql): "Phase 4" (auto_gear_score_limit 264) Back Frostbinder's Shredded Cape 50628 and MainHand
  // Bloodsurge, Kel'Thuzad's Blade of Agony 50732 (l.5233–5234); its Phase 4 rows name no off hand, its "Phase 5" row Shadow Silk Spindle
  // 50719 (l.5254). Each in its lowest version in item_template, as the entries above: 50205 (264), 50427 (271), 50173 (264). Warcraft
  // Tavern's "PvE Arcane Mage Best in Slot (BiS) & Pre-Raid Gear" (Nevermore, read 17 Dec 2026, https://www.warcrafttavern.com/wotlk/guides/
  // pve-arcane-mage-best-in-slot-bis-pre-raid-gear/) names the same cloak first in its ICC list. Wowhead's Phase 4 list
  // (https://www.wowhead.com/wotlk/guide/classes/mage/arcane/dps-bis-gear-pve-phase-4) renders by script and could not be read from here.
  // Its gems and enchants (enhancements.json) are the Fire Mage's but for the main hand: a one-hander takes Enchant Weapon - Mighty Spellpower
  // (the Restoration Shaman's, +63 spell power) where the staff took Greater Spellpower (+81); the Arcane enchant guide was not read (docs/GAPS.md).
  "mage:ranged:arcane": { ...set(50276, 50279, 50278, 50277, 50275), ...CLOTH, 15: 50205, 16: 50427, 17: 50173, 18: 50033 },
  // Dark Coven's Regalia (884), Abracadaver.
  "warlock:ranged": { ...set(50241, 50244, 50243, 50242, 50240), ...CLOTH, 15: CLOAKS.caster, 16: STAFF },
  // The Demonology Warlock (17 Dec 2026): the same Dark Coven's Regalia; Wowhead's "Demonology Warlock DPS Phase 4 Best in Slot Gear"
  // (Zephan, updated 2024/03/07, read 17 Dec 2026, https://www.wowhead.com/wotlk/guide/classes/warlock/demonology/dps-bis-gear-pve-phase-4)
  // prefers Bloodsurge, Kel'Thuzad's Blade of Agony with Sundial of Eternal Dusk to the staff, and Nightmare Ender as the wand; each in its
  // lowest version in item_template (50427, 271; 50423, 264; 50472, 264). Its cloak is the caster cloak (Cloak of Burning Dusk 53489).
  "warlock:ranged:demonology": { ...set(50241, 50244, 50243, 50242, 50240), ...CLOTH, 15: CLOAKS.caster, 16: 50427, 17: 50423, 18: 50472 },
  // The Destruction Warlock (17 Dec 2026): the same Dark Coven's Regalia (ItemSet.dbc 884, the warlock's one T10 set: 70839 at two pieces,
  // 70841 at four), Abracadaver and the Cloak of Burning Dusk. Wowhead's "Destruction Warlock DPS Phase 4 Best in Slot Gear" (Zephan, updated
  // 2024/03/07, https://www.wowhead.com/wotlk/guide/classes/warlock/destruction/dps-bis-gear-pve-phase-4) renders its tables by script and
  // could not be read from here (17 Dec 2026), nor Icy Veins' (403); mod-playerbots' own best-in-slot table lists the same item in every slot
  // for Destruction as for Affliction (playerbots_bis_gear class 9, tabs 0 and 2, data/sql/playerbots/updates/2026_04_28_00_playerbots_bis_gear.sql
  // l.6155–6171 and l.6799–6815), so the Affliction premade's choice stands (docs/GAPS.md, the Destruction Warlock).
  "warlock:ranged:destruction": { ...set(50241, 50244, 50243, 50242, 50240), ...CLOTH, 15: CLOAKS.caster, 16: STAFF },
  // Lasherweave Battlegear (889, feral) for bear and cat, Hersir's Greatspear; Garb (887, restoration)
  // and Regalia (888, balance), Abracadaver.
  "druid:tank": { ...set(50826, 50824, 50828, 50825, 50827), ...LEATHER, 15: CLOAKS.bear, 16: 51022 },
  "druid:melee": { ...set(50826, 50824, 50828, 50825, 50827), ...LEATHER, 15: CLOAKS.agility, 16: 51022 },
  "druid:healer": { ...set(50108, 50113, 50106, 50109, 50107), ...LEATHER, 15: CLOAKS.caster, 16: STAFF },
  "druid:ranged": { ...set(50821, 50819, 50823, 50820, 50822), ...LEATHER, 15: CLOAKS.caster, 16: STAFF },
};

/** A spec's gear (specs.ts specKey; `spec` absent: the pair's default); a spec with none is an error (raid.ts checks the pairs before a run). */
export function gearFor(cls: string, role: string, spec?: string, tier?: GearTier): Readonly<Record<number, number>> {
  return visibleGear(specKey(cls, role, spec), tier);
}

/**
 * The better gear of the heroic modes: each premade's own items at item level 264, for the bots and the human alike. In 25H since 22 Dec 2026
 * (the owner: "ja 264 ausrüstung"), in 10H since 24 Dec 2026 (the owner's yes; the 10-player heroic bosses drop 264 themselves). The normal
 * modes keep the tables as they are.
 */
export type GearTier = "264";
export const gearTierOf = (difficulty: "10n" | "10h" | "25n" | "25h"): GearTier | undefined => (difficulty === "25h" || difficulty === "10h" ? "264" : undefined);

/**
 * gear264.json: a worn item below 264 → its own highest version up to 264 in AzerothCore's item_template (the same name, slot and item set;
 * read 22 Dec 2026): the T10 sets' Sanctified pieces and the 10-player heroic belts, boots, bracers, weapons and trinkets (264), the Trial
 * of the Crusader's heroic trinkets (258), the Ashen Verdict rings' second tier (259; the third is 268). Items at 264 and above stay, and so do
 * the few below it with one version only: relics, Val'anyr, and the Holy Paladin's trinkets, which the guide names for what they do.
 */
const VERSIONS_264: Readonly<Record<string, number>> = versions264;
/**
 * The two weapons with one version only, 251, give way to a 264 weapon of the same type [I: my choice, no guide's]: the mace 50050 to Bonebreaker
 * Scepter 51937 for a tank (defence, dodge, expertise) and to Lockjaw 51875 for a healer (741 spell power; the Cudgel has none), the sword
 * 50048 to Citadel Enforcer's Claymore 51936 (strength, stamina, crit, hit).
 */
const TANK_MACE_264 = 51937, HEALER_MACE_264 = 51875, GREATSWORD_264 = 51936;
const at264 = (key: string, entry: number): number =>
  entry === MACE ? (key.split(":")[1] === "healer" ? HEALER_MACE_264 : TANK_MACE_264) : entry === GREATSWORD ? GREATSWORD_264 : VERSIONS_264[entry] ?? entry;
const tiered = (key: string, slots: Readonly<Record<number, number>>, tier: GearTier | undefined): Readonly<Record<number, number>> =>
  tier === undefined ? slots : Object.fromEntries(Object.entries(slots).map(([slot, entry]) => [slot, at264(key, entry)]));

/** The visible items of a spec's key by slot, at the tier (absent: GEAR's own). */
export function visibleGear(key: string, tier?: GearTier): Readonly<Record<number, number>> {
  const gear = GEAR[key];
  if (!gear) throw new Error(`no gear for ${key}`);
  return tiered(key, gear, tier);
}
/** All its items by slot, the jewellery with them. */
export const wornGear = (key: string, tier?: GearTier): Readonly<Record<number, number>> => ({ ...visibleGear(key, tier), ...tiered(key, JEWELRY[key] ?? {}, tier) });

const TIERS: readonly (GearTier | undefined)[] = [undefined, "264"];
export const allGearEntries = (): number[] => [...new Set(TIERS.flatMap((tier) => Object.keys(GEAR).flatMap((key) => Object.values(visibleGear(key, tier)))))];

/**
 * The slots no one sees, for the character sheets (src/engine/character/sheet.ts): neck (2), rings (11,
 * 12), trinkets (13, 14) and the relic, wand or ranged weapon where the visible table has none (18).
 * From Icy Veins' WotLK Classic best-in-slot lists, Phase 4 / Tier 10 (ICC), read 22 Nov 2026
 * (https://www.icy-veins.com/wotlk-classic/<spec>-pve-gear-best-in-slot), each item in its lowest
 * version in AzerothCore's item_template (mostly 25-player normal, item level 264), the Ashen Verdict
 * rings in their first tier (251), to stay near the T10 sets above; the raid is Alliance, so a
 * Trial of the Crusader item the guide names in its Horde version (item_template FlagsExtra 1) is its
 * Alliance twin (FlagsExtra 2, the same stats and equip spell).
 */
export const JEWELRY: Readonly<Record<string, Readonly<Record<number, number>>>> = {
  // Bile-Encrusted Medallion; Ashen Band of Courage, Devium's Eternally Cold Ring; Sindragosa's Flawless Fang, Unidentifiable Organ; Sigil of the Bone Gryphon.
  "deathknight:tank": { 2: 50023, 11: 50375, 12: 50185, 13: 50361, 14: 50341, 18: 50462 },
  // Lana'thel's Chain of Flagellation; Ashen Band of Might, Might of Blight; Death's Verdict, Deathbringer's Will; Sigil of the Hanged Man.
  "deathknight:melee": { 2: 50180, 11: 52569, 12: 50414, 13: 47115, 14: 50362, 18: 50459 },
  // The Unholy Death Knight (17 Dec 2026), from Wowhead's Unholy Phase 4 list (GEAR's comment; its "Best" rows, each in its lowest version):
  // Ahn'kahar Onyx Neckguard (50647 → 49989, 264); Ashen Band of Endless Might (52572 → its first tier Ashen Band of Might 52569, 251) and Might
  // of Blight (50693 → 50414, 264); Death's Verdict (the guide's Death's Choice 47464 is the Horde's; the Alliance's lowest 47115, 245) and
  // Deathbringer's Will (50363 → 50362, 264); Sigil of the Hanged Man 50459 (the guide's sigil for the two-hander).
  "deathknight:melee:unholy": { 2: 49989, 11: 52569, 12: 50414, 13: 47115, 14: 50362, 18: 50459 },
  // Bile-Encrusted Medallion; Ashen Band of Courage, Devium's Eternally Cold Ring; Sindragosa's Flawless Fang, Corroded Skeleton Key; Dreamhunter's Carbine.
  "warrior:tank": { 2: 50023, 11: 50375, 12: 50185, 13: 50361, 14: 50356, 18: 51561 },
  // Lana'thel's Chain of Flagellation; Ashen Band of Vengeance, Frostbrood Sapphire Ring; Deathbringer's Will, Whispering Fanged Skull; Fal'inrush.
  "warrior:melee": { 2: 50180, 11: 50376, 12: 50186, 13: 50362, 14: 50342, 18: 49981 },
  // The Arms Warrior: Wowhead's Arms Phase 4 list above, its ICC rows in their lowest versions (the Ruby Sanctum rows, Penumbra Pendant and
  // Sharpened Twilight Scale, stay out as for every premade: ICC gear): Lana'thel's Chain of Flagellation 50180 (the guide: "unlike Fury,
  // the BQL 25M Neck is our preferred choice"); Ashen Band of Endless Vengeance in its first tier, Ashen Band of Vengeance 50376, and
  // Frostbrood Sapphire Ring 50186; Deathbringer's Will 50362 and Death's Verdict 47115 (the guide's 47131 "inches out" Whispering Fanged
  // Skull; the Alliance twin of Death's Choice, its lowest version); Fal'inrush 49981.
  "warrior:melee:arms": { 2: 50180, 11: 50376, 12: 50186, 13: 50362, 14: 47115, 18: 49981 },
  // Bile-Encrusted Medallion; Devium's Eternally Cold Ring, Juggernaut Band; Corroded Skeleton Key, Sindragosa's Flawless Fang; Libram of Valiance.
  "paladin:tank": { 2: 50023, 11: 50185, 12: 49985, 13: 50356, 14: 50361, 18: 47661 },
  // Blood Queen's Crimson Choker; Ashen Band of Wisdom, Ring of Rapid Ascent; Soul Preserver, Meteorite Crystal; Libram of Renewal.
  "paladin:healer": { 2: 50182, 11: 50378, 12: 50008, 13: 37111, 14: 46051, 18: 40705 },
  // Ahn'kahar Onyx Neckguard; Ashen Band of Vengeance, Frostbrood Sapphire Ring; Death's Verdict (the guide's Death's Choice is the Horde's), Tiny Abomination in a Jar; Libram of Three Truths.
  "paladin:melee": { 2: 49989, 11: 50376, 12: 50186, 13: 47115, 14: 50351, 18: 50455 },
  // Sindragosa's Cruel Claw; Frostbrood Sapphire Ring, Ashen Band of Vengeance; Deathbringer's Will, Whispering Fanged Skull (Fal'inrush in the visible table).
  "hunter:hunter": { 2: 50421, 11: 50186, 12: 50376, 13: 50362, 14: 50342 },
  // The Survival Hunter, from Wowhead's Survival Phase 4 list (above, Gear.ts GEAR), each in its lowest version in item_template: Sindragosa's
  // Cruel Claw 50421 (264); Frostbrood Sapphire Ring 50186 (264), Signet of Twilight 53133 (271; 54576 is the heroic 284); Deathbringer's
  // Will 50362 (264), Sharpened Twilight Scale 54569 (271; 54590 the heroic 284): the list's "Best" rows of neck, rings and trinkets.
  "hunter:hunter:survival": { 2: 50421, 11: 50186, 12: 53133, 13: 50362, 14: 54569 },
  // The Beast Mastery Hunter: the Marksmanship premade's (mod-playerbots' Phase 4 rows for both are the same, the visible table's note).
  "hunter:hunter:beast-mastery": { 2: 50421, 11: 50186, 12: 50376, 13: 50362, 14: 50342 },
  // Sindragosa's Cruel Claw; Ashen Band of Vengeance, Band of the Bone Colossus; Deathbringer's Will, Whispering Fanged Skull; Fal'inrush.
  "rogue:melee": { 2: 50421, 11: 50376, 12: 49949, 13: 50362, 14: 50342, 18: 49981 },
  // The Subtlety Rogue (17 Dec 2026): Wowhead's Subtlety Phase 4 list (GEAR above), each table's "Best" rows in their lowest versions: neck
  // Sindragosa's Cruel Claw 50633 → 50421; rings Ashen Band of Endless Vengeance 50402 → the first tier Ashen Band of Vengeance 50376 and
  // Signet of Twilight 54576 → 53133 (271); trinkets Sharpened Twilight Scale 54590 → 54569 (271) and Deathbringer's Will 50363 → 50362; ranged
  // Fal'inrush 50733 → 49981.
  "rogue:melee:subtlety": { 2: 50421, 11: 50376, 12: 53133, 13: 54569, 14: 50362, 18: 49981 },
  // The Assassination Rogue (17 Dec 2026), from Wowhead's Assassination Phase 4 list (Gear.ts GEAR's note: the "Best" rows of each table, in
  // their lowest versions): Sindragosa's Cruel Claw (50633 → 50421); Ashen Band of Endless Vengeance (50402, the Ashen Verdict's fourth tier
  // → its first, Ashen Band of Vengeance 50376, 251), Signet of Twilight (54576 → 53133, 271); Deathbringer's Will (50363 → 50362), Sharpened
  // Twilight Scale (54590 → 54569, 271); Fal'inrush, Defender of Quel'thalas (50733 → 49981).
  "rogue:melee:assassination": { 2: 50421, 11: 50376, 12: 53133, 13: 50362, 14: 54569, 18: 49981 },
  // Blood Queen's Crimson Choker; Ashen Band of Wisdom, Ring of Rapid Ascent; Althor's Abacus, Purified Lunar Dust; Corpse-Impaling Spike.
  "priest:healer": { 2: 50182, 11: 50378, 12: 50008, 13: 50359, 14: 50358, 18: 50033 },
  // The Holy Priest (17 Dec 2026), from Wowhead's Holy Priest Phase 4 list (the URL at GEAR's entry), each table's first row in its lowest
  // version: neck Blood Queen's Crimson Choker (50724 → 50182; the first throughput row: the two "Best - Utility" rows above it, Eye of the
  // Night 24116 and Chain of the Twilight Owl 24121, give the party spell power or crit, a provision not built: docs/GAPS.md); rings Ring
  // of Phased Regeneration (54585 → 53490) and Memory of Malygos (50636 → 50424); trinkets Glowing Twilight Scale (54589 → 54573; its use
  // spell 75490 is not built, its 190 spell power is) and Althor's Abacus (50366 → 50359); wand Corpse-Impaling Spike (50684 → 50033).
  "priest:healer:holy": { 2: 50182, 11: 53490, 12: 50424, 13: 54573, 14: 50359, 18: 50033 },
  // Blood Queen's Crimson Choker; Ashen Band of Destruction, Ring of Rapid Ascent; Phylactery of the Nameless Lich, Dislodged Foreign Object (Corpse-Impaling Spike in the visible table).
  "priest:ranged": { 2: 50182, 11: 50377, 12: 50008, 13: 50360, 14: 50353 },
  // Blood Queen's Crimson Choker; Ring of Rapid Ascent, Ashen Band of Wisdom; Althor's Abacus, Solace of the Defeated (the guide's Solace of the Fallen is the Horde's); Totem of Calming Tides.
  "shaman:healer": { 2: 50182, 11: 50008, 12: 50378, 13: 50359, 14: 47041, 18: 47665 },
  // Sindragosa's Cruel Claw; Band of the Bone Colossus, Ashen Band of Vengeance; Deathbringer's Will, Whispering Fanged Skull; Bizuri's Totem of Shattered Ice.
  "shaman:melee": { 2: 50421, 11: 49949, 12: 50376, 13: 50362, 14: 50342, 18: 50458 },
  // Amulet of the Silent Eulogy; Ring of Rapid Ascent, Ashen Band of Destruction; Dislodged Foreign Object, Phylactery of the Nameless Lich; Bizuri's Totem of Shattered Ice.
  "shaman:ranged": { 2: 50005, 11: 50008, 12: 50377, 13: 50353, 14: 50360, 18: 50458 },
  // Blood Queen's Crimson Choker; Ashen Band of Destruction, Ring of Rapid Ascent; Dislodged Foreign Object, Phylactery of the Nameless Lich (Corpse-Impaling Spike in the visible table).
  "mage:ranged": { 2: 50182, 11: 50377, 12: 50008, 13: 50353, 14: 50360 },
  // Frost (17 Dec 2026), from Wowhead's Frost Mage Phase 4 list (GEAR above; not Icy Veins'), each first row in its lowest version:
  // Neck, Blood Queen's Crimson Choker 50182 (264; the guide's Alliance "Best" row is 50724, 277); Rings, Ashen Band of Destruction
  // 50377 (the first tier, 251; the guide's Ashen Band of Endless Destruction 50398 is the last, 277) and Ring of Rapid Ascent 50008
  // (264; 50664 is 277); Trinkets, Dislodged Foreign Object 50353 (264; 50348 is 277) and Charred Twilight Scale 54572 (271; 54588 is 284).
  "mage:ranged:frost": { 2: 50182, 11: 50377, 12: 50008, 13: 50353, 14: 54572 },
  // The Arcane Mage (17 Dec 2026): mod-playerbots' Arcane "Phase 4" rows (above GEAR's note): Neck Blood Queen's Crimson Choker, Finger1 an
  // Ashen Verdict caster ring (here its first tier, Ashen Band of Destruction, as every ring of this table), Trinket1 Reign of the Unliving
  // (Alliance, l.5231) in its lowest version 47182 (245); its Phase 4 rows name no second ring or trinket: the Fire Mage's (Ring of Rapid
  // Ascent; Dislodged Foreign Object, which its Phase 5 row l.5251 names too).
  "mage:ranged:arcane": { 2: 50182, 11: 50377, 12: 50008, 13: 50353, 14: 47182 },
  // Blood Queen's Crimson Choker; Ashen Band of Destruction, Ring of Rapid Ascent; Phylactery of the Nameless Lich, Dislodged Foreign Object; Corpse-Impaling Spike.
  "warlock:ranged": { 2: 50182, 11: 50377, 12: 50008, 13: 50360, 14: 50353, 18: 50033 },
  // The Demonology Warlock (17 Dec 2026), from the same Wowhead Phase 4 list as its GEAR row, each item's first row in its lowest version:
  // Amulet of the Silent Eulogy 50005 (the guide's 50658); Memory of Malygos 50424 (50636), Ashen Band of Destruction 50377 (the first tier
  // of the guide's Ashen Band of Endless Destruction 50398, as every other spec's Ashen Verdict ring); Charred Twilight Scale 54572 (54588),
  // Phylactery of the Nameless Lich 50360 (50365). The wand is in GEAR.
  "warlock:ranged:demonology": { 2: 50005, 11: 50424, 12: 50377, 13: 54572, 14: 50360 },
  // The Destruction Warlock: the Affliction warlock's (GEAR's comment: mod-playerbots' table gives both specs the same items).
  "warlock:ranged:destruction": { 2: 50182, 11: 50377, 12: 50008, 13: 50360, 14: 50353, 18: 50033 },
  // Bile-Encrusted Medallion; Devium's Eternally Cold Ring, Ashen Band of Courage; Satrina's Impeding Scarab (the guide's Juggernaut's Vitality is the Horde's), Sindragosa's Flawless Fang; Idol of the Crying Moon.
  "druid:tank": { 2: 50023, 11: 50185, 12: 50375, 13: 47080, 14: 50361, 18: 50456 },
  // Bone Sentinel's Amulet; Memory of Malygos, Ashen Band of Wisdom; Althor's Abacus, Solace of the Defeated (the guide's Solace of the Fallen is the Horde's); Idol of the Black Willow.
  "druid:healer": { 2: 49975, 11: 50424, 12: 50378, 13: 50359, 14: 47041, 18: 50454 },
  // Sindragosa's Cruel Claw; Band of the Bone Colossus, Ashen Band of Vengeance; Deathbringer's Will, Whispering Fanged Skull; Idol of the Crying Moon.
  "druid:melee": { 2: 50421, 11: 49949, 12: 50376, 13: 50362, 14: 50342, 18: 50456 },
  // Blood Queen's Crimson Choker; Ring of Rapid Ascent, Ashen Band of Destruction; Dislodged Foreign Object, Phylactery of the Nameless Lich; Idol of the Lunar Eclipse.
  "druid:ranged": { 2: 50182, 11: 50008, 12: 50377, 13: 50353, 14: 50360, 18: 50457 },
};

/**
 * The ammunition a premade carries, by `class:role` [Fable, 6 Dec 2026, S8 Q4]: the reference bot's (PlayerbotFactory::InitAmmo
 * PlayerbotFactory.cpp l.4008–4062 → RandomItemMgr::GetAmmo RandomItemMgr.cpp l.958–987: the head of the cache sorted by stackable, then
 * ItemLevel, both descending, l.2500–2556). A crossbow takes arrows: Iceblade Arrow 52021 (item_template: class 6, subclass 2, 91–92).
 * Never consumed; no quiver [Fable, 6 Dec 2026, S8 Q14]. The sheet reads its DPS (Player::_ApplyAmmoBonuses P l.7860–7882).
 */
// The Survival Hunter's: the same arrows (its guide's list names Iceblade Arrow in the ammo slot).
export const AMMO: Readonly<Record<string, number>> = { "hunter:hunter": 52021, "hunter:hunter:survival": 52021, "hunter:hunter:beast-mastery": 52021 };

/** Every item of the sheets: the visible ones and the jewellery. */
export const allSheetEntries = (): number[] => [...new Set([...allGearEntries(), ...TIERS.flatMap((tier) => Object.keys(GEAR).flatMap((key) => Object.values(wornGear(key, tier))))])];

/**
 * Each spec's gems and enchants by slot (1 head, 3 shoulders, 5 chest, 7 legs, 8 feet, 9 wrists, 10
 * hands, 15 back, 16 main hand, 17 off hand or shield, 18 ranged), by their names, which
 * tools/character-data.ts resolves to SpellItemEnchantment rows. From Wowhead's Wrath Classic "Enchants
 * and Gems" guides, read 22 Nov 2026
 * (https://www.wowhead.com/wotlk/guide/classes/<class>/<spec>/<role>-enchants-gems-pve): per slot the
 * first choice that needs no profession (S0 cut: no engineering, tailoring, leatherworking, inscription,
 * blacksmithing or enchanting bonuses; no belt buckle). Gems: the guide's meta gem, and one gem of the
 * spec's main stat in every other socket ([I] where the guide names none: the epic gem of the stat it
 * says to gem); a socket bonus counts where that gem's colour fits every socket of the item.
 * The Frost Mage (`mage:ranged:frost`, 17 Dec 2026) is the Fire Mage's but for the main hand: Wowhead's "Frost Mage DPS Enchants and
 * Gems" (Foolipe, updated 2023/05/29, read 17 Dec 2026; https://www.wowhead.com/wotlk/guide/classes/mage/frost/dps-enchants-gems-pve)
 * names Mighty Spellpower (60714) for a one-handed weapon, and no enchant for a held-in-off-hand item; its cloak choices both need a
 * profession (Lightweave Embroidery, Springy Arachnoweave), so the cloak keeps the Fire Mage's Greater Speed.
 */
export interface Enhancements { meta: string; gem: string; enchants: Readonly<Record<number, string>> }

/** The table itself is data (enhancements.json): game names, not the engine's words. */
export const ENHANCEMENTS: Readonly<Record<string, Enhancements>> = enhancements as Record<string, Enhancements>;
