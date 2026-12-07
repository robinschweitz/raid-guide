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
  /**
   * The self buffs a runner holds as an aura from the build (ours, S7a2 Task 10 [Fable, 6 Dec 2026, Q5]): a buff with charges or one the
   * fight takes away (Inner Fire 48168: charges spent by hits taken). A runner's sheet leaves them out (CharacterInput.runner) and
   * enableCaster applies each as her own cast aura; a model's sheet keeps them in `self` as before.
   */
  held?: readonly number[];
  /** Its pet's kind (PET_KINDS), summoned beside a runner (S8a2: the hunter's wolf); absent: none. */
  pet?: string;
}

/**
 * A pet kind's data (S8a2 Task 1), read by tools/character-data.ts into characters.json `pets`:
 * - `family`: its CreatureFamily.dbc row (CREATURE_FAMILY_WOLF 1): skill lines, talent type;
 * - `levelStats`: pet_levelstats' creature_entry (Guardian::InitStatsForLevel PET l.1117: 1 for every HUNTER_PET);
 * - `talentLink`: mod-playerbots' premade pet link (PlayerbotFactory::InitPetTalents; the 16 points of a level-80 pet,
 *   Pet::GetMaxTalentPointsForLevel PET l.2263–2273: (80 − 16) / 4) [Fable, 7 Dec 2026, Q1];
 * - `autocastOff`: the known non-passive spells it does not autocast (data beside the premade, so the owner can change it [Fable,
 *   7 Dec 2026, Q2]): PB's own list (Cower 1742, PB PetsAction.cpp l.41–47, which TogglePetSpellAutoCastAction l.342–400 switches off;
 *   PlayerbotFactory::InitPet l.1613–1627 switches every other non-passive spell on) and Growl 61676, ours [the guides: a raid pet does not
 *   taunt the boss; a deviation from PB].
 */
export interface PetKind { family: number; levelStats: number; talentLink: string; autocastOff: readonly number[] }
export const PET_KINDS: Readonly<Record<string, PetKind>> = {
  wolf: { family: 1, levelStats: 1, talentLink: "PremadeHunterPetLink.0.16", autocastOff: [1742, 61676] },
};

/** Each class and role's spec (raid.ts CLASS_ROLES has the pairs). */
export const SPECS: Readonly<Record<string, SpecDef>> = {
  "warrior:tank": { spec: "protection", premade: 2, self: [71] },          // Defensive Stance
  "warrior:melee": { spec: "fury", premade: 1, self: [2458] },             // Berserker Stance
  "paladin:tank": { spec: "protection", premade: 1, self: [25780, 31801, 5502] }, // Righteous Fury, Seal of Vengeance, Sense Undead [Fable, 5 Dec 2026]
  "paladin:healer": { spec: "holy", premade: 0, self: [] },
  "paladin:melee": { spec: "retribution", premade: 2, self: [] },
  // Aspect of the Dragonhawk, held on a runner (S8a1 Task 10, Inner Fire's pattern): Viper can replace it and it can come back. Track
  // Undead, held from the build too (S8a1 Task 15) [Fable, 6 Dec 2026, Q13]: every trained boss is undead (creature_template type 6).
  "hunter:hunter": { spec: "marksmanship", premade: 1, self: [61847, 19884], held: [61847, 19884], pet: "wolf" },
  "rogue:melee": { spec: "combat", premade: 1, self: [] },
  "priest:healer": { spec: "discipline", premade: 0, self: [48168], held: [48168] }, // Inner Fire, held on a runner (S7a2 Task 10)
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

/**
 * The spec forms (a self buff with SPELL_AURA_MOD_SHAPESHIFT) a unit may cast to put its sheet's form back after a charm took it
 * (Unit::SetCharmedBy U l.14487–14488 removes every shapeshift; nothing re-applies it at the end): charmed runners Task 4 [Fable, 7 Dec
 * 2026, Checkpoint A Q1: Tree of Life only; the Death Knight presences carry no shapeshift aura and stay]. Not in KITS: no button and no
 * rotation entry for a sheet self buff (Fable, 7 Dec 2026, Q1); bots.ts's form rule asks for it, the cast's hit restores the sheet
 * (cast.ts, charmAi.ts restoreForm). Another runner form lost to a charm is an error at the rule.
 */
export const FORM_RECASTS: ReadonlySet<number> = new Set([33891]);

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

/**
 * Master Shapeshifter's boosts (HandleShapeshiftBoosts SAE l.1575–1608): in a form, the talent's DUMMY of family 0 and SpellIconID 2851
 * at effect 0 (GetDummyAuraEffect(SPELLFAMILY_GENERIC, 2851, 0): 48411, 48412) casts the form's spell with the talent's amount as its base
 * point 0 (CastCustomSpell; SetSpellValue's CalcBaseValue takes the DieSides 1 back off, S l.8843–8845, SI l.525–531), by the form:
 * cat 48420 (MOD_CRIT_PERCENT, l.1570–1574), bear and dire bear 48418 (MOD_DAMAGE_PERCENT_DONE physical, l.1579–1583), moonkin 48421
 * (MOD_DAMAGE_PERCENT_DONE nature and arcane, l.1593–1597), Tree of Life 48422 (MOD_HEALING_DONE_PERCENT, l.1602–1607). Another form is an
 * error (sheet.ts). tools/character-data.ts exports the spells.
 */
export const MASTER_SHAPESHIFTER = { family: 0, icon: 2851, forms: { 1: 48420, 5: 48418, 8: 48418, 31: 48421, 2: 48422 } as Readonly<Record<number, number>> } as const;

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
 * of strength as parry rating). Rune Strike's enabling aura 56816 (SkillLineAbility.dbc row 19641: skill
 * line 771, AcquireMethod 2, learned with the skill line as 49410's row 17035 is): it procs 56817 on a dodge
 * or a parry (spell_proc HitMask 48). Runic Focus 61455 (S2b, the spell parity at the dummies: an Icy Touch crit of 200 %):
 * ADD_PCT_MODIFIER SPELLMOD_CRIT_DAMAGE_BONUS +100 % for its class mask, "a Death Knight's spells cause double damage on
 * critical hits" (Unit::SpellCriticalDamageBonus U l.9199–9235 applies the mod to the 50 % bonus, l.9227–9229). [I] Others are
 * added as the check finds them.
 */
export const CLASS_PASSIVES: Readonly<Record<string, readonly number[]>> = {
  deathknight: [49410, 56816, 61455],
};

/**
 * The class interrupts (Spell.dbc: range, and the cooldown from RecoveryTime or CategoryRecoveryTime). `lock`: the school
 * lock of its SPELL_EFFECT_INTERRUPT_CAST, the spell's duration (Spell.dbc DurationIndex, read 24 Nov 2026; EffectInterruptCast
 * SE l.3961–3964: ModSpellDuration changes it only by a mechanic or dispel duration aura on the target, which no module unit
 * holds). Silencing Shot has no INTERRUPT_CAST (effects 31, 6): its SPELL_AURA_MOD_SILENCE ends a cast with PreventionType
 * SILENCE (HandleAuraModSilence SAE l.3167–3184) and locks no school: `lock` null. bots.ts casts them (its table path, or the
 * runner for a kit that holds one); tools/character-data.ts exports their records for the immunity checks (spells/immunity.ts).
 */
export const INTERRUPT: Readonly<Record<string, { spell: number; range: number; cooldown: number; lock: number | null }>> = {
  deathknight: { spell: 47528, range: 5, cooldown: 10000, lock: 4000 },  // Mind Freeze (SpellDuration 35)
  rogue: { spell: 1766, range: 5, cooldown: 10000, lock: 5000 },         // Kick (28)
  warrior: { spell: 6552, range: 5, cooldown: 10000, lock: 4000 },       // Pummel (35)
  mage: { spell: 2139, range: 30, cooldown: 24000, lock: 8000 },         // Counterspell (31)
  hunter: { spell: 34490, range: 35, cooldown: 20000, lock: null },      // Silencing Shot (its silence: 3 s, 27)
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
  "mage:ranged": [42833, 42891, 42859, 42873, 55360, 55362, 12051],
  "deathknight:tank": [49930, 48982, 49921, 49909, 55262, 49924, 49941, 49938, 56815, 56222, 55233, 48792, 47528, 45529, 47568, 50842, 49895],
  "druid:healer": [48378, 48441, 48443, 48451, 18562, 29166, 50464, 53251, 48447, 17116, 22812, 2782],
  // The Protection Paladin (S6a, docs/superpowers/plans/2026-12-05-prot-paladin-s6a.md), grown task by task: the judgements of Wisdom
  // 53408, Light 20271 and Justice 53407 (spell_pal_judgement, PAL l.954–1022; Task 4); Holy Shield 48952 (Task 5); Shield of
  // Righteousness 61411 and Hammer of the Righteous 53595 (Task 6); Consecration 48819, Avenger's Shield 48827, Exorcism 48801, Holy
  // Wrath 48817, Hammer of Wrath 48806 (Task 7); the taunts Hand of Reckoning 62124 and Righteous Defense 31789 (Task 8); Divine Plea 54428
  // (Task 9); Sacred Shield 53601, Divine Sacrifice 64205, Lay on Hands 48788 and Divine Protection 498 (Task 10). The full premade enables
  // with it (Task 11; PALADIN_S6A_DATA, the data-only list ahead of the tasks, is gone). The bot Durgur is on the runner since S6c1
  // (server/rotations/prot-paladin.json), the human since S6c2 (HUMAN_SPECS).
  "paladin:tank": [53408, 20271, 53407, 48952, 61411, 53595, 48819, 48827, 48801, 48817, 48806, 62124, 31789, 54428, 53601, 64205, 48788, 498],
  // The Discipline Priest (S7a, docs/superpowers/plans/2026-12-06-disc-priest-s7a1.md), grown task by task: Power Word: Shield 48066 (Task 3);
  // the records of Flash Heal 48071 and Greater Heal 48063 (Task 4, for Renewed Hope's crit); the direct heals Binding Heal 48120,
  // Desperate Prayer 48173, Renew 48068 and Prayer of Healing 48072 (Task 7, with Flash Heal and Greater Heal cast). The bot Stalorent is
  // on the runner since S7c1 (server/rotations/disc-priest.json, Wowhead's guide). S7a2 (docs/superpowers/plans/2026-12-06-disc-priest-s7a2.md): Penance 53007 (Task 1), Prayer of
  // Mending 48113 (Task 2), Pain Suppression 33206 (Task 3),
  // Power Infusion 10060 (Task 4), Inner Focus 14751 (Task 5), Divine Hymn 64843 (Task 6), Hymn of Hope 64901 (Task 7),
  // Dispel Magic 988 and Abolish Disease 552 (Task 8), Inner Fire 48168 (Task 10: recast when gone, S7c1). The human since S7c2
  // (HUMAN_SPECS).
  "priest:healer": [48066, 48071, 48063, 48120, 48173, 48068, 48072, 53007, 48113, 33206, 10060, 14751, 64843, 64901, 988, 552, 48168],
  // The Frost Death Knight (S12a1, docs/superpowers/plans/2026-12-07-frost-dk-s12a1.md), grown task by task: Obliterate 51425 (Task 2);
  // Icy Touch 49909, Plague Strike 49921, Blood Strike 49930 and Frost Strike 55268 (Task 3: Glacier Rot's melee case is Frost Strike's;
  // Task 5 tests its strike); Howling Blast 51411 (Task 6);
  // Pestilence 50842, Blood Tap 45529, Empower Rune Weapon 47568, Mind Freeze 47528, Death and Decay 49938 (Task 9); Horn of Winter
  // 57623 (Task 10, left out: Fable, S12c1). S12a2 (docs/superpowers/plans/2026-12-07-frost-dk-s12a2.md): Unbreakable Armor 51271
  // (Task 1: held 101 and 137, character/held.ts). Kalexand stays on the model until S12c1.
  "deathknight:melee": [51425, 49909, 49921, 49930, 55268, 51411, 50842, 45529, 47568, 47528, 49938, 51271],
  // The Marksmanship Hunter (S8a1, docs/superpowers/plans/2026-12-07-hunter-s8a1.md), grown task by task: Auto Shot 75 (Task 1), Aimed Shot 49050 (Task 3), Steady Shot 49052
  // (Task 4), Arcane Shot 49045, Multi-Shot 49048, Kill Shot 61006 (Task 6), Serpent Sting 49001 (Task 8), Hunter's Mark 53338 (Task 9),
  // Aspect of the Dragonhawk 61847 and Aspect of the Viper 34074 (Task 10), Rapid Fire 3045 and Readiness 23989 (Task 11), Chimera Shot
  // 53209 (Task 14), Track Undead 19884 (Task 15). Ocnan stays on the model until S8c1. S8a2 (docs/superpowers/plans/2026-12-07-hunter-s8a2.md):
  // Kill Command 34026 (Task 9), Misdirection 34477 (Task 11), Silencing Shot 34490 (Task 12), Volley 58434 (Task 13); Disengage 781, Feign
  // Death 5384, Deterrence 19263 (Task 14); Viper Sting 3034, Scorpid Sting 3043 (Task 15). Explosive Trap 49067 and Frost Trap 13809 (Task 14)
  // are not in it: their game objects (SUMMON_OBJECT_SLOT1/2, GameObject::Update's trap, GO l.556–1000) are not built (the branch report's Gaps).
  "hunter:hunter": [75, 49050, 49052, 49045, 49048, 61006, 49001, 53338, 61847, 34074, 3045, 23989, 53209, 19884, 34026, 34477, 34490, 58434,
    781, 5384, 19263, 3034, 3043],
};

/**
 * The specs whose human plays through the spell runner (scenario.ts): the DK (S2c2), the mage, the Restoration Druid, whose HUD
 * (the bar, raid-frame targeting, HoTs on the frames, his mana) came with S3c2 (docs/superpowers/plans/2026-11-30-resto-druid-s3c2.md),
 * the Protection Paladin, the off tank, whose bar and frames came with S6c2 (docs/superpowers/plans/2026-12-06-prot-paladin-s6c2.md),
 * and the Discipline Priest, a healer, whose bar and frames came with S7c2 (docs/superpowers/plans/2026-12-07-disc-priest-s7c2.md).
 * A kit alone does not put the human on the runner.
 */
export const HUMAN_SPECS: ReadonlySet<string> = new Set(["deathknight:tank", "mage:ranged", "druid:healer", "paladin:tank", "priest:healer"]);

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
export const MELEE_SPECS: ReadonlySet<string> = new Set(["deathknight:tank", "paladin:tank", "deathknight:melee"]);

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
  "mage:ranged": {
    fireball: 42833, pyroblast: 42891, scorch: 42859, fireBlast: 42873, livingBomb: 55360, evocation: 12051,
    hotStreak: 48108, improvedScorch: 22959, ignite: 12654, clearcasting: 12536, pushingTheLimit: 70753, moltenArmor: 43046,
  },
  "deathknight:tank": {
    bloodStrike: 49930, runeTap: 48982, plagueStrike: 49921, icyTouch: 49909, heartStrike: 55262, deathStrike: 49924, bloodBoil: 49941,
    deathAndDecay: 49938, runeStrike: 56815, darkCommand: 56222, vampiricBlood: 55233, iceboundFortitude: 48792, mindFreeze: 47528,
    bloodTap: 45529, empowerRuneWeapon: 47568, pestilence: 50842, deathCoil: 49895,
    bloodPlague: 55078, frostFever: 55095, runeStrikeReady: 56817, bladeBarrier: 64859, frostPresence: 48263,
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
    weakenedSoul: 6788, rapture: 47537, borrowedTime: 59891,
  },
};
