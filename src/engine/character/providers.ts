// The provider table's rules and its hand-named parts (stage S5a1, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md "How").
// A leaf (no JSON import): tools/character-data.ts derives the table with these; the engine reads the result from characters.json
// (data.ts providersOf). The derived table is checked against Fable's list (2 Dec 2026), which is its expected result, not its input.

/** What a member brings: an area aura, a cast buff, a blessing (Greater by class, small as an override, S5a3), a debuff on the enemy. */
export type ProvisionKind = "area" | "cast" | "blessing" | "debuff";
export interface Provision {
  /** The aura the receiver holds. */
  spell: number;
  /** The spell the member has that gives it (a talent, a known trainer spell, a form, a proc's talent). */
  via: number;
  kind: ProvisionKind;
  /** Who receives it: the raid (65, 56, 61), the party (35; 20, 33, 37), the enemy (6). */
  reach: "raid" | "party" | "enemy";
  /** Its effects that reach others, each with its radius (yd; SpellEffectInfo::CalcRadius); a debuff's radius 0. A cast buff's effect
   * with neither TargetA nor TargetB reaches only its caster and is left out (SelectEffectTypeImplicitTargets, Spell.cpp l.2077–2133);
   * one with only a TargetB reaches by it (Spell.cpp l.889–890: Horn of Winter's agility after SIC l.846–851, TargetB 56). */
  effects: { i: number; radius: number }[];
  /** Its duration (SpellDuration.dbc, ms; −1 infinite): a finite cast buff runs out after its provider's death (S5a3). */
  duration: number;
  /** How it was found. */
  source: "talent" | "glyph" | "trainer" | "form" | "proc" | "linked" | "hand";
  /** An aura the receiver must hold from the same owner, any rank (a script's CheckAreaTarget, GetAuraOfRankedSpell); a list: any of them. */
  requires?: number | readonly number[];
  /** A hand-named provider's AzerothCore script, file and lines. */
  script?: string;
  /** A small blessing (TARGET_UNIT_TARGET_ALLY 21): one member, a Greater Blessing's override (S5a3). */
  single?: true;
  /** A hand provider of these specs only (KITS keys), not by a talent (S5b Task 29: Fel Intelligence). */
  keys?: string[];
}
/** A spell the derivation names but does not provide: S5b's (deferred) or what S5a does not build (notBuilt), with the reason. */
export interface ProvisionNote { spell: number; via: number; why: string }
/** One spell per SpellSpecific-per-caster kind (SI l.1447–1466), until S5b's playbook chooses. */
export interface ProvisionChoice { specific: string; spells: number[]; chosen: number | null }

/**
 * The aura types a raid buff may carry that the sheet or the runner reads (SAD): MOD_DAMAGE_DONE 13, MOD_RESISTANCE 22, MOD_STAT 29,
 * MOD_INCREASE_HEALTH 34, MOD_WEAPON_CRIT_PERCENT 52, MOD_SPELL_CRIT_CHANCE 57, HASTE_SPELLS 65, MOD_DAMAGE_PERCENT_DONE 79,
 * MOD_POWER_REGEN 85, MOD_DAMAGE_PERCENT_TAKEN 87, MOD_ATTACK_POWER 99, MOD_RESISTANCE_PCT 101, MOD_POWER_REGEN_PERCENT 110,
 * MOD_HEALING_PCT 118, MOD_RANGED_ATTACK_POWER 124, MOD_HEALING_DONE 135, MOD_HEALING_DONE_PERCENT 136, MOD_TOTAL_STAT_PERCENTAGE 137,
 * MOD_MELEE_HASTE 138, MOD_BASE_RESISTANCE_PCT 142, MOD_RESISTANCE_EXCLUSIVE 143, MOD_ATTACK_POWER_PCT 166, MOD_RANGED_ATTACK_POWER_PCT
 * 167, MOD_RATING 189, MOD_MELEE_RANGED_HASTE 192, MELEE_SLOW 193, MOD_CASTING_SPEED_NOT_STACK 216, MOD_CRIT_PCT 290.
 */
export const BUFF_AURAS: ReadonlySet<number> = new Set([13, 22, 29, 34, 52, 57, 65, 79, 85, 87, 99, 101, 110, 118, 124, 135, 136, 137, 138, 142, 143, 166, 167, 189, 192, 193, 216, 290]);
/**
 * The aura types a boss debuff may carry, with the sign that harms the target: armour (22, 101) and hit (MOD_HIT_CHANCE 54), attack power
 * (99), attack and cast speed (138, 140 MOD_RANGED_HASTE, 192, 193, 216), healing taken (118) lower; damage taken (87), the attackers'
 * spell crit (MOD_ATTACKER_SPELL_CRIT_CHANCE 179), their spell and weapon crit (197) and their spell hit (MOD_ATTACKER_SPELL_HIT_CHANCE
 * 186) higher. One effect with a harmful sign and a base other than 0 makes a debuff; a base of 0 counts for 186 (Faerie Fire's, which a
 * talent's spell mod sets) and for 138 (Judgements of the Just's, likewise).
 */
export const DEBUFF_AURAS: Readonly<Record<number, -1 | 1>> = { 22: -1, 101: -1, 54: -1, 99: -1, 138: -1, 140: -1, 192: -1, 193: -1, 216: -1, 118: -1, 87: 1, 179: 1, 197: 1, 186: 1 };
/** Effects that make a spell more than a debuff (it deals or heals): SCHOOL_DAMAGE 2, HEALTH_LEECH 9, HEAL 10, WEAPON_DAMAGE_NOSCHOOL 17, WEAPON_PERCENT_DAMAGE 31, WEAPON_DAMAGE 58, NORMALIZED_WEAPON_DMG 121 (SD). */
export const DAMAGE_EFFECTS: ReadonlySet<number> = new Set([2, 9, 10, 17, 31, 58, 121]);
/** The periodic damage and leech auras: PERIODIC_DAMAGE 3, PERIODIC_LEECH 53, PERIODIC_DAMAGE_PERCENT 89 (SAD). */
export const DAMAGE_AURAS: ReadonlySet<number> = new Set([3, 53, 89]);
/**
 * [I] Control auras: a spell carrying one is crowd control, not a raid debuff (SAD): MOD_POSSESS 2, MOD_CONFUSE 5, MOD_CHARM 6, MOD_FEAR 7,
 * MOD_STUN 12, MOD_PACIFY 25, MOD_ROOT 26, MOD_SILENCE 27, SCHOOL_IMMUNITY 39, TRANSFORM 56, MOD_PACIFY_SILENCE 60, MOD_POSSESS_PET 128,
 * AOE_CHARM 177.
 */
export const CONTROL_AURAS: ReadonlySet<number> = new Set([2, 5, 6, 7, 12, 25, 26, 27, 39, 56, 60, 128, 177]);
/** Ally area targets (SD; SpellInfo.cpp's target table): the raid TARGET_UNIT_CASTER_AREA_RAID 56; the party 20, 33, 37; Greater Blessings 61. */
export const RAID_TARGETS: ReadonlySet<number> = new Set([56]);
export const PARTY_TARGETS: ReadonlySet<number> = new Set([20, 33, 37]);
export const BLESSING_TARGET = 61, SINGLE_ALLY_TARGET = 21, ENEMY_TARGET = 6;
/** [I] A cast buff kept up through a fight lasts at least this long (ms): Horn of Winter's 2 min is the shortest raid buff [Fable, 2 Dec 2026]. */
export const CAST_BUFF_MIN_MS = 120000;
/** SPELL_EFFECT_SUMMON 28 (SD), PERIODIC_ENERGIZE 24 (SAD): a totem; Replenishment's mana. */
export const SUMMON = 28, PERIODIC_ENERGIZE = 24;

/** Providers no effect shows, with their scripts (the talent's own effects are spell mods or dummies). */
export const HAND_PROVIDERS: readonly (Provision & { script: string })[] = [
  { spell: 68055, via: 53696, kind: "debuff", reach: "enemy", effects: [{ i: 0, radius: 0 }], duration: 20000, source: "hand",
    script: "spell_pal_judgements_of_the_just (spell_paladin.cpp l.1844–1864, -53695) and a judgement's hit (l.991–994)" },
  { spell: 63514, via: 20140, kind: "area", reach: "raid", effects: [{ i: 0, radius: 40 }], duration: -1, source: "hand", requires: 465,
    script: "spell_pal_improved_devotion_aura (spell_paladin.cpp l.2097–2145, l.2331) casts 63514; its spell_pal_improved_devotion_aura_effect CheckAreaTarget (l.2146–2171, l.2335) needs the caster's Devotion Aura" },
  // The Retribution Paladin (11 Dec 2026): Sanctified Retribution 63531 (Spell.dbc: APPLY_AREA_AURA_RAID MOD_DAMAGE_PERCENT_DONE and
  // MOD_MELEE_RANGED_HASTE_2; EffectRadiusIndex 23, 40 yd in SpellRadius.dbc, read 11 Dec 2026), cast by the talent's script; its
  // CheckAreaTarget needs any of the owner's auras.
  { spell: 63531, via: 31869, kind: "area", reach: "raid", effects: [{ i: 1, radius: 40 }, { i: 2, radius: 40 }], duration: -1, source: "hand", keys: ["paladin:melee"],
    requires: [465, 7294, 19746, 19876, 19888, 19891, 32223],
    script: "spell_pal_improved_aura as spell_pal_sanctified_retribution (spell_paladin.cpp l.2100–2143, l.2332) casts 63531; spell_pal_sanctified_retribution_effect CheckAreaTarget (l.2173–2207) needs any of the caster's auras" },
  // S5b Task 29: Fel Intelligence 57567 (Spell.dbc read 5 Dec 2026: two APPLY_AREA_AURA_RAID 65, MOD_STAT intellect +48 and spirit +64,
  // 100 yd; spell groups 1124 with Arcane Brilliance and 1125 with Divine Spirit, rule 3), the felhunter's.
  { spell: 57567, via: 691, kind: "area", reach: "raid", effects: [{ i: 0, radius: 100 }, { i: 1, radius: 100 }], duration: -1, source: "hand", keys: ["warlock:ranged"],
    script: "the felhunter's raid aura (an affliction bot summons it, PB Bot/Factory/AiFactory.cpp l.559–560; PlayerbotFactory.cpp l.3668 teaches 691); [I] at its warlock's place; RemovePet at the owner's death (Player.cpp l.1103)" },  // The Subtlety Rogue (17 Dec 2026): Honor Among Thieves 51701 (Spell.dbc: APPLY_AREA_AURA_PARTY 35 of PROC_TRIGGER_SPELL 42, trigger 52916,
  // EffectRadius 100 yd; read 17 Dec 2026), the talent's party aura: its effect is a proc aura, not one of BUFF_AURAS, so no effect shows it.
  { spell: 51701, via: 51701, kind: "area", reach: "party", effects: [{ i: 0, radius: 100 }], duration: -1, source: "hand", keys: ["rogue:melee:subtlety"],
    script: "spell_rog_honor_among_thieves (spell_rogue.cpp l.957–993): a party member's crit makes him cast 52916 with the rogue as the original caster" },
];

/**
 * The judgements a paladin keeps on the boss (S5b [Fable]: the playbook's choice per paladin, default Wisdom: the default raid has no
 * Replenishment): the judgement spell it knows (a trainer spell) and the debuff its hit casts (spell_pal_judgement PAL l.953â€“1010, l.982).
 * One per paladin (SPELL_SPECIFIC_JUDGEMENT SI l.2198â€“2199, per caster l.1454â€“1461). Justice 20184 is not offered: its only effect
 * (no fleeing) does nothing against these bosses [Fable, 5 Dec 2026, question 6].
 */
export const JUDGEMENT_DEBUFFS: Readonly<Record<"wisdom" | "light", { judgement: number; debuff: number; script: string }>> = {
  wisdom: { judgement: 53408, debuff: 20186, script: "spell_pal_judgement (PAL l.953â€“1010) casts 20186; spell_pal_judgement_of_wisdom_mana (PAL l.1365â€“1398)" },
  light: { judgement: 20271, debuff: 20185, script: "spell_pal_judgement (PAL l.953â€“1010) casts 20185; spell_pal_judgement_of_light_heal (PAL l.1337â€“1363)" },
};
/**
 * The judgement a paladin keeps when the playbook names none: a healer Light, the others Wisdom, as Rising Gods' kills have it (uwu-logs,
 * 24 Dec 2026: 60 kills of six bosses; every healer paladin but one judges Light, about three times a minute, tanks and Retribution nearly
 * always Wisdom).
 */
export const defaultJudgement = (role: string): "wisdom" | "light" => (role === "healer" ? "light" : "wisdom");

/**
 * Heroism 32182, Exhaustion 57723 and Sated 57724 (SPELL_SHAMAN_* in spell_shaman.cpp's enum, SHA l.43, l.60): the playbook's heroism
 * rule casts Heroism (heroism.ts, S5b Task 24); spell_sha_heroism (SHA l.881–907) removes the targets holding Exhaustion or Sated and
 * has each target hit cast Exhaustion at itself.
 */
export const HEROISM = 32182, EXHAUSTION = 57723, SATED = 57724;
/**
 * Divine Sacrifice 64205 and Divine Guardian's raid aura 70940 (spell_pal_divine_sacrifice PAL l.604–647; S6a Task 10): the playbook's
 * divine-sacrifice rule casts it (divineSacrifice.ts, S6c1 [Fable, 5 Dec 2026, answer 5]).
 */
export const DIVINE_SACRIFICE = 64205, DIVINE_GUARDIAN_AURA = 70940;
/** Power Infusion 10060 and Pain Suppression 33206: the priest rules' spells (priestRules.ts, S7c1). */
export const POWER_INFUSION = 10060, PAIN_SUPPRESSION = 33206;
/** Focus Magic 54646 on its target and its return 54648 on the mage (spell_mage_focus_magic MAG l.581–622; S5b Task 27). */
export const FOCUS_MAGIC = 54646, FOCUS_MAGIC_PROC = 54648;
/**
 * Renewed Hope's raid buff 63944 (57472's PROC_TRIGGER_SPELL on Power Word: Shield; 60 s, TARGET_UNIT_CASTER_AREA_RAID within 100 yd,
 * spell_gen_damage_reduction_aura GEN l.2706–2745) and Inspiration 15359 (15363's on a critical heal; MOD_DAMAGE_PERCENT_TAKEN −10
 * physical, 15 s, the healed target): a model priest's (modelProcs.ts, S5b Task 28).
 */
export const RENEWED_HOPE_BUFF = 63944, INSPIRATION = 15359;
/** The talents that give them (Stalorent's premade holds these ranks, characters.json read 5 Dec 2026). */
export const RENEWED_HOPE_TALENT = 57472, INSPIRATION_TALENT = 15363;

/** Spells S5b brings, by spell, with the reason (the derivation lists them as deferred, never as providers). */
export const DEFERRED: Readonly<Record<number, string>> = {
  54646: "Focus Magic: the playbook's target (raidBuffs.ts, S5b Task 27)",
  53338: "Hunter's Mark: S5b",
  63944: "Renewed Hope: a model priest's renewal every 15 s while he lives (modelProcs.ts, S5b Task 28) [Fable, 2 Dec 2026; 5 Dec 2026]",
  15359: "Inspiration: a model priest's proc rate (modelProcs.ts, S5b Task 28) [Fable, 2 Dec 2026]",
};

/**
 * One spell per SpellSpecific-per-caster kind (SI l.1447–1466) until S5b's playbook chooses [Fable, 2 Dec 2026: yes, with ASPECT]; the
 * source is Fable's list of 2 Dec 2026. A hunter's aspect is the self aspect he wears (specs.ts SPECS self): Aspect of the Dragonhawk.
 */
export const CHOICE_DEFAULTS: Readonly<Record<string, Readonly<Record<string, number | null>>>> = {
  paladin: { aura: 48942 },                 // Devotion Aura
  warlock: { curse: null },                 // none: the default raid's 13 % spell damage taken is Earth and Moon's
  hunter: { sting: null, aspect: 61847 },   // no sting; Aspect of the Dragonhawk (self), so Aspect of the Wild is no provider
};

/**
 * [I] The runner characters' buffs and debuffs their kits do not cast yet (spec "Later classes take theirs over"), by KITS key: up from the
 * pull while the runner lives, as a model provider's are. Each goes when its spell joins the kit. A runner's area auras (Abomination's
 * Might, Tree of Life) are owned through areaAura.ts and its procs come from its talents (S5a3): neither is fixed share. The test derives
 * the same list from the provider table (cast and non-proc, non-hand debuff provisions whose `via` the kit lacks).
 */
export const FIXED_SHARE: Readonly<Record<string, readonly number[]>> = {
  // Horn of Winter (Valdris): it yields to a runner Frost DK's cast of it (raidBuffs.ts raidProvisions: one source, spec S12 Q5), so it is
  // read only in a raid without one.
  "deathknight:tank": [57623],
  "druid:healer": [48470],          // Gift of the Wild (Khaonan; Faerie Fire's StancesNot holds Tree of Life)
  "mage:ranged": [43002],           // Arcane Brilliance (Almaamanar)
  "mage:ranged:arcane": [43002],    // Arcane Brilliance (the Arcane Mage, 17 Dec 2026: her kit does not cast it either)
  "mage:ranged:frost": [43002],     // Arcane Brilliance (the Frost Mage, 17 Dec 2026: her kit does not cast it either)
  // The blessings stay the planner's at the build (blessingPlan.ts), as Durgur's named fixed share [Fable, 5 Dec 2026, answer 4]:
  // Blessing of Kings 20217 and its Greater 25898, Greater Blessing of Sanctuary 25899, Blessing and Greater Blessing of Might 48932 and
  // 48934, of Wisdom 48936 and 48938, and Blessing of Sanctuary 20911 (the talent's), every blessing provision of the table (S6c1).
  "paladin:tank": [20217, 25898, 25899, 48932, 48934, 48936, 48938, 20911],
  // The Retribution and Holy Paladins' blessings likewise (the planner's; the manual starters, 11 Dec 2026): their kits cast none. No
  // Sanctuary: neither premade has its talent 20911.
  "paladin:melee": [20217, 25898, 48932, 48934, 48936, 48938],
  "paladin:healer": [20217, 25898, 48932, 48934, 48936, 48938],
  // Prayer of Spirit 48074, Prayer of Fortitude 48162 and Prayer of Shadow Protection 48170 (Stalorent): her kit does not cast them
  // (the S7 spec, "The provisions of S5, moved onto real spells"). Named since her kit exists (S7a1 Task 3); she stays on the model
  // until S7c1, so it is read only then.
  "priest:healer": [48074, 48162, 48170],
  // The Shadow Priest's likewise (the manual starter, 11 Dec 2026): his kit casts none of the three.
  "priest:ranged": [48074, 48162, 48170],
  // The Holy Priest's likewise (17 Dec 2026): her kit casts none of the three.
  "priest:healer:holy": [48074, 48162, 48170],
  "druid:ranged": [48470],          // Gift of the Wild (the Balance starter, 11 Dec 2026)
  "druid:melee": [48470],
  "druid:tank": [48470],            // Gift of the Wild (the bear starter, 11 Dec 2026)           // Gift of the Wild (the Feral starter, 11 Dec 2026)
  // Kalexand's Horn of Winter 57623 left with its joining his kit by the provision route (17 Dec 2026; Fable 6 Dec 2026, route (B)).
};

/**
 * The blessings' default (S5a3 [Fable, 5 Dec 2026]: the spec's "guides' default" for an absent playbook field is mod-playerbots' own
 * assignment, what the reference bots do with Playerbots.AutoGreaterBlessings = 2, server/runtime/etc/modules/playerbots.conf l.512).
 * The guides read 5 Dec 2026 (Warcraft Tavern's WotLK protection paladin guide; warcraft.wiki.gg's Greater Blessing pages) give no
 * assignment per class: this is a deviation from the plan's "guides' default", replaced by PB's planner. The categories as PB numbers
 * them (PaladinBlessingTypes.h l.52–59: Might 1 < Wisdom 2 < Kings 3 < Sanctuary 4; a tie goes to the lower, PaladinBlessingPlan.h
 * l.163–168), each with its Greater and small blessing's first ranks (l.22–29).
 */
export const BLESSING = { MIGHT: 1, WISDOM: 2, KINGS: 3, SANCTUARY: 4 } as const;
export type BlessingCategory = (typeof BLESSING)[keyof typeof BLESSING];
export const BLESSING_SPELLS: Readonly<Record<BlessingCategory, { greater: number; small: number }>> = {
  1: { greater: 25782, small: 19740 }, 2: { greater: 25894, small: 19742 }, 3: { greater: 25898, small: 20217 }, 4: { greater: 25899, small: 20911 },
};
/** PB's role profiles (PaladinBlessingTypes.h l.36–45). */
export type BlessingRole = "caster" | "physical" | "hybrid" | "druidTank" | "warriorDkTank" | "paladinTank";
/** Each profile's wants in order (BASE_BLESSING_PRIORITIES, PaladinBlessingTypes.h l.75–89); a want's weight is 4 less its place (RoleWeight, PaladinBlessingPlan.h l.52–60). */
export const BLESSING_PRIORITIES: Readonly<Record<BlessingRole, readonly BlessingCategory[]>> = {
  caster: [3, 2, 4, 1],
  physical: [1, 3, 4],
  hybrid: [1, 3, 2, 4],
  druidTank: [3, 1, 4, 2],
  warriorDkTank: [3, 1, 4],
  paladinTank: [4, 1, 2, 3],
};
/**
 * ResolveRoleProfile (PaladinBlessingAction.cpp l.29–58) by our class and role, the spec tab read from the role: a shaman melee is
 * enhancement, a paladin healer holy, a druid tank or melee feral; a hunter is hybrid; a mage, a priest, a warlock a caster.
 */
export function blessingRole(cls: string, role: string): BlessingRole {
  switch (cls) {
    case "warrior": case "deathknight": return role === "tank" ? "warriorDkTank" : "physical";
    case "rogue": return "physical";
    case "hunter": return "hybrid";
    case "shaman": return role === "melee" ? "hybrid" : "caster";
    case "paladin": return role === "tank" ? "paladinTank" : role === "healer" ? "caster" : "hybrid";
    case "druid": return role === "tank" ? "druidTank" : role === "melee" ? "hybrid" : "caster";
    default: return "caster";
  }
}
/** Renewed Hope's talent ranks a priest holds (PaladinBlessingHelper.h l.25–26): Sanctuary is not wanted then, but by a paladin tank (PaladinBlessingAction.cpp l.120–122, l.246–247). */
export const RENEWED_HOPE: readonly number[] = [57470, 57472];
