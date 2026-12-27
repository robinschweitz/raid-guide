// Lady Deathwhisper, ported from AzerothCore's script
// (.pb-build/src/server/scripts/Northrend/IcecrownCitadel/boss_lady_deathwhisper.cpp, "l." below) with
// the spell data from Spell.dbc (tools/spell-dump.ts). Phase 1 (spec step 9) and the barrier's break;
// phase 2's spells come with step 10, heroic with step 11; Darnavan is left out (decision 6).
// Figures marked [I] are inferred and wait for calibration (AzerothCore runs, Rising Gods logs).

import { addUnit, despawn, despawnSummons, emit, inWorld, type System } from "../../world.ts";
import type { Role, Unit, World } from "../../types.ts";
import { is25, isHeroic } from "../../types.ts";
import { schedule, cancel, due, timeUntil, type Timer } from "../../timers.ts";
import { next, pick, range, shuffle, unitRng } from "../../rng.ts";
import { angleTo, dist, type Vec } from "../../geometry.ts";
import type { Front } from "../../boss.ts";
import { addAura, addAuraFrom, addStack, addThreat, ENGAGE, aggroRange, dealDamage, hasAura, isUnattackable, removeAura, shouldBeSuppressed, strike, victim } from "../../combat.ts";
import { stopMoving } from "../../movement.ts";
import { creatureAttackPower, endCast, isPacified, isSilenced, melee, moduleCastRefusal, rollWeapon, schoolLocked, startCast, updateVictim } from "../../creature.ts";
import { raidUnits, zoneUnits } from "../../pet.ts";
import { ground } from "./ground.ts";
import { moduleSpellInfo, spellInfo, templateTauntImmune } from "../../spells/data.ts";
import { castHooks, takenHooks } from "../../spells/hooks.ts";
import { isPolymorphed } from "../../spells/polymorph.ts";
import { holdsAuraType, isControlled } from "../../spells/mods.ts";

export const DEATHWHISPER = {
  entry: 36855,
  level: 83,
  /** creature_model_info 30893 CombatReach 6 × creature_template_model scale 1. */
  combatReach: 6,
  /**
   * creature_classlevelstats level 83 class 8 basehp2 11156 × HealthModifier 300 (10N; creature 201129: 3346800), 1200 (25N,
   * entry 38106), 600 (10H, 38296), 2400 (25H, 38297).
   */
  health: { "10n": 11156 * 300, "25n": 11156 * 1200, "10h": 11156 * 600, "25h": 11156 * 2400 },
  /** basemana 9328 × ManaModifier 350 (creature 201129: 3264800), 1200, 350, 1500: the Mana Barrier's store. */
  mana: { "10n": 9328 * 350, "25n": 9328 * 1200, "10h": 9328 * 350, "25h": 9328 * 1500 },
  /** 7 yd/s × creature_template speed_run 1.14286. */
  runSpeed: 7 * 1.14286,
  /** creature_template BaseAttackTime. */
  attackTime: 2000,
  /**
   * Her weapon (creature.ts weaponBounds): creature_classlevelstats level 83 class 8, damage_exp2 165.503, attackpower
   * 386; DamageModifier 69.3 (10N), 68.3 (10H, entry 38296), BaseVariance 1. Rising Gods agrees: her swings land every
   * 2.4 s (2 s, slowed) for a post-armour median of 11985 (10N) and 9782 (10H), about 0.35 of 26.8k–38.2k.
   */
  weapon: { base: 165.503, attackPower: 386, damageModifier: { "10n": 69.3, "25n": 87.1, "10h": 68.3, "25h": 170 } },
  /** Her spawn (acore_world.creature guid 201129). */
  home: { x: -634.691, y: 2211.39 } as Vec,
  z: 51.9808,
  facing: 0.034907,
  spells: {
    manaBarrier: 70842,         // every second: her missing health back, taken from her mana (l.1127–1135)
    shadowBolt: 71254,          // 2 s cast, 7438–9562 on a random target
    deathAndDecay: 71001,       // 10 s, 4500 a second within 8 yd
    berserk: 26662,             // +500 % damage, 5 min
    darkMartyrdomT: 70897,      // her Empower Cultist casts (l.637–643)
    darkTransformationT: 70895,
    darkEmpowermentT: 70896,
    teleportVisual: 52096,      // a wave add's arrival (l.612)
    necroticStrike: 70659,      // 70 % weapon damage (its healing absorb [I] not modelled)
    shadowCleave: 70670,        // 14250–15750 in a 104° cone, 8 yd in front of the fanatic
    vampiricMight: 70674,       // 15 s, +25 % damage (its self-heal [I] not modelled)
    darkMartyrdomFanatic: 71236,  // 4 s cast, 12000 within 15 yd, then the reanimation
    fanaticsDetermination: 71235, // −99 % physical damage taken
    darkTransformation: 70900,    // 2.5 s cast, +100 % damage, +50 % size
    frostFever: 67767,          // 15 s, 1388–1612 every 3 s
    deathchillBolt: 70594,      // 2 s cast, 6938–8062
    deathchillFrostBolt: 70599,  // the frost half each of the two triggers: a missile of its own (its damage is in the first's)
    deathchillFrostBlast: 70905,
    deathchillBlast: 70906,     // 2 s cast, 9250–10750 within 10 yd (empowered)
    curseOfTorpor: 71237,       // 1 s cast, 15 s (its cooldown increase [I] not modelled)
    shroud: 70768,              // absorbs 50000
    darkMartyrdomAdherent: 70903,
    adherentsDetermination: 71234, // −99 % magic damage taken
    darkEmpowerment: 70901,     // 2 s cast
    frostbolt: 71420,           // phase 2: 2 s cast on her victim, 40950–43050 and −50 % speed for 4 s
    frostboltVolley: 72905,     // phase 2: instant, 8550–10450 and −30 % speed for 4 s to everyone within 200 yd
    touchOfInsignificance: 71204, // phase 2: on her victim, 30 s, −20 % threat per stack, up to 5
    summonShade: 71363,         // phase 2: Summon Spirit, a Vengeful Shade at a player who is not her victim
    vengefulBlast: 71544,       // the Shade's blast on its target: 17853–19147 (10N: no radius)
    dominateMind: 71289,        // not in 10N: a player fights for her for 12 s (+200 % damage done, +500 % healing taken)
  },
  /** creature_text groups (texts.json). */
  texts: { aggro: 7, phase2: 8, emotePhase2: 9, dominateMind: 10, darkEmpowerment: 11, darkTransformation: 12, animateDead: 13, kill: 14, berserk: 15, death: 16 },
  /** SummonPositions (l.200–208): the left doors, the right doors, the landing. */
  doors: [
    { x: -578.7066, y: 2154.167, z: 51.01529, facing: 1.692969 },
    { x: -598.9028, y: 2155.005, z: 51.0153, facing: 1.692969 },
    { x: -619.2864, y: 2154.46, z: 51.0153, facing: 1.692969 },
    { x: -578.6996, y: 2269.856, z: 51.01529, facing: 4.590216 },
    { x: -598.9688, y: 2269.264, z: 51.01529, facing: 4.590216 },
    { x: -619.4323, y: 2268.523, z: 51.0153, facing: 4.590216 },
    { x: -524.248, y: 2211.92, z: 62.9096, facing: 3.141592 },
  ],
} as const;

const S = DEATHWHISPER.spells;

/** Dominate Mind's scale aura (SpellHitTarget l.651–655), removed with the charm by spell_linked_spell (−71289, −73261). */
const SCALE_AURA = 73261;

/**
 * Dominate Mind on a player (l.399–405: CastSpell(target, 71289, true)) and, at its hit, the scale aura 73261 at +100 % (SpellHitTarget
 * l.651–655: CastCustomSpell(target, 73261, bp0 = 100, true)). Both are runner auras with their records (applyAura from her, the charm's
 * duration the record's 12 s); spell_linked_spell (−71289, −73261) takes 73261 with the charm (spell_linked_spell.sql l.52). The charm's
 * start and end are charmAi.ts's listener. [I] No hit roll: a creature's triggered cast at a player is not built (cast.ts checkCast),
 * and the script's addAura before landed always too; the charm is so slightly more frequent than on the server (docs/GAPS.md).
 */
export function applyDominateMind(world: World, boss: Unit, target: Unit): void {
  emit(world, { e: "spell", unit: boss.id, spell: S.dominateMind, target: target.id });
  const applyAura = castHooks.applyAura;
  if (!applyAura) throw new Error("Dominate Mind: spells/auras.ts is not loaded (castHooks.applyAura)");
  applyAura(world, boss, target, spellInfo(S.dominateMind), world.time, unitRng(world, boss));
  applyAura(world, target, target, spellInfo(SCALE_AURA), world.time, unitRng(world, target), { amounts: { 0: 100 } });
}

// Her events (EventTypes, l.118–160), in AzerothCore's numbering.
export const EVENT_BERSERK = 7, EVENT_DEATH_AND_DECAY = 8, EVENT_SHADOW_BOLT = 10, EVENT_SUMMON_WAVE_P1 = 11, EVENT_EMPOWER_CULTIST = 12,
  EVENT_FROSTBOLT = 13, EVENT_FROSTBOLT_VOLLEY = 14, EVENT_TOUCH_OF_INSIGNIFICANCE = 15, EVENT_SUMMON_SHADE = 16,
  EVENT_DOMINATE_MIND = 9, EVENT_SUMMON_WAVE_P2 = 17;
const EVENT_CULTIST_DARK_MARTYRDOM = 18, EVENT_DARK_MARTYRDOM_REVIVE = 19,
  EVENT_NECROTIC_STRIKE = 20, EVENT_SHADOW_CLEAVE = 21, EVENT_VAMPIRIC_MIGHT = 22,
  EVENT_FROST_FEVER = 23, EVENT_DEATHCHILL = 24, EVENT_CURSE_OF_TORPOR = 25, EVENT_SHROUD = 26;

/** A cultist's kinds as it changes entry (UpdateEntry), the fallen ones while it feigns death. */
export const FANATICS = ["fanatic", "deformedFanatic", "reanimatedFanatic"] as const;
export const ADHERENTS = ["adherent", "empoweredAdherent", "reanimatedAdherent"] as const;
const FALLEN = { fanatic: "fallenFanatic", adherent: "fallenAdherent" } as const;
const CULTISTS: readonly string[] = [...FANATICS, ...ADHERENTS, FALLEN.fanatic, FALLEN.adherent];

/**
 * Rising Gods (World.profile "rising-gods"), against AzerothCore, from 12 kills on uwu-logs (tests/fixtures/uwu/
 * lady-deathwhisper, 6 10N and 6 10H, Dec 2026) [Fable, 12 Dec 2026]: her first Death and Decay cast at 13.2–19.1 s
 * (AzerothCore 10 s, l.285); Frostbolt Volley every 20.0 s (35 gaps, 20.0–21.7; AzerothCore 13–15 s, l.431); Touch of
 * Insignificance every 9–13 s (88 gaps, 9.0–13.4; AzerothCore 6–9 s, l.435); the 12 kills of 25N and 25H (December 2026)
 * keep these timers.
 * - melee: the DamageModifier by kind and difficulty, calibrated (tools/uwu-calibrate.ts, 36 evenings of December 2026 on uwu-logs: each creature's own swings
 *   (asked for by its guid) before mitigation, over its tank's share of a physical hit from Saurfang's Blood Nova that evening (no
 *   armour guessed), over the weapon's mean at the attack power its debuffs leave (Vindication −574; a swing under a
 *   talent-dependent AP debuff, two of them, or an aura change within 100 ms is left out; whole absorbs too), divided by its own
 *   damage buffs (Vampiric Might ×1.25, Dark Transformation ×2, Saurfang's Blood Power): the value is the median of the tanks'
 *   medians; it replaces AzerothCore's with 3 tanks or more, 10 swings or more and AzerothCore's outside the tanks' medians (with 6
 *   tanks or more the farthest one left out) [Fable, 13 Dec 2026]). In 10N, 10H, 25N, 25H (the tanks'
 *   medians; swings, tanks), AzerothCore's in brackets: her 106.2 (87.9–110.6; 26, 4), 102.9 (89.2–112.5; 89, 7), 144.4
 *   (124.1–183.5; 63, 8), 181.1 (175.1–189.4; 59, 4) (69.3, 68.3, 87.1, 170); a Fanatic 41.5 (31.4–43.3; 10, 4), 46.5 (43.6–50.4;
 *   49, 6), 57.3 (52.2–62.7; 31, 6) keeps 56.3, 64.0 (58.9–70.3; 36, 4) (25.4, 53.8, 56.3, 80.5); an Adherent 18.1 (4 swings)
 *   keeps 10.1, 23.3 (20.5–29.3; 11, 5) keeps 24.8, 54.4 (50.6–57.0; 26, 6), 62.4 (61.1–73.6; 20, 3) (10.1, 24.8, 18.4, 36.7).
 *   A Deformed Fanatic takes the Fanatic's (measured, thin): its swings over Dark Transformation's ×2 are the Fanatic's in every
 *   mode seen (10H 43.2, 4 swings; 25N 55.2 and 25H 57.3, 1 each), not AzerothCore's entry of 3 × (76.2, 161.4, 168.9, 241.5);
 *   10N has no swing (the other modes' ratio). The Empowered and Reanimated kinds keep AzerothCore's (not seen).
 *   Every spell keeps its difficulty's values, which the logs match in all four modes. The rest matches AzerothCore: Death and
 * Decay's repeat, Dominate Mind, the waves.
 */
export const RISING_GODS = {
  firstDeathAndDecay: [13000, 19000], frostboltVolley: 20000, touch: [9000, 13000],
  melee: {
    deathwhisper: { "10n": 106.2, "25n": 144.4, "10h": 102.9, "25h": 181.1 },
    fanatic: { "10n": 41.5, "10h": 46.5, "25h": 64.0 },
    deformedFanatic: { "10n": 41.5, "25n": 56.3, "10h": 46.5, "25h": 64.0 },
    adherent: { "25n": 54.4, "25h": 62.4 },
  },
} as const;

const risingGods = (world: World): boolean => world.profile === "rising-gods";

/** The difficulty's figures are keyed by World.difficulty (creature_template difficulty_entry_1–3, SpellDifficulty.dbc). */
type Tier = World["difficulty"];
const tier = (world: World): Tier => world.difficulty;

/**
 * Each kind's creature figures by tier: name (enGB, the stream's), health (creature_classlevelstats level
 * 82 basehp2 × HealthModifier: class 1 13481, class 8 10784, class 2 13481; 10H the difficulty_entry_2
 * rows), weapon (creature.ts weaponBounds; level 82 damage_exp2 and attackpower: class 1 173.024 and 782, class 8
 * 161.187 and 350, class 2 173.266 and 726; DamageModifier by tier; BaseVariance 1, 2 s swings) and run speed. The
 * Empowered and Reanimated Adherent are class 2 (paladin).
 */
interface CultistWeapon { base: number; attackPower: number; damageModifier: Record<Tier, number> }
/** basehp2 × HealthModifier in 10N, 25N, 10H, 25H (entry, difficulty_entry_1, _2, _3). */
const hp = (base: number, n10: number, n25: number, h10: number, h25: number): Record<Tier, number> =>
  ({ "10n": base * n10, "25n": base * n25, "10h": base * h10, "25h": base * h25 });
/** DamageModifier in 10N, 25N, 10H, 25H. */
const mods = (n10: number, n25: number, h10: number, h25: number): Record<Tier, number> => ({ "10n": n10, "25n": n25, "10h": h10, "25h": h25 });
const WARRIOR_82 = { base: 173.024, attackPower: 782 }, MAGE_82 = { base: 161.187, attackPower: 350 }, PALADIN_82 = { base: 173.266, attackPower: 726 };
export const CULTIST: Record<string, { name: string; health: Record<Tier, number>; weapon: CultistWeapon; speed: number }> = {
  fanatic: { name: "Cult Fanatic", health: hp(13481, 10, 15, 15, 30), weapon: { ...WARRIOR_82, damageModifier: mods(25.4, 56.3, 53.8, 80.5) }, speed: 7 * 1.14286 },
  deformedFanatic: { name: "Deformed Fanatic", health: hp(13481, 10, 15, 15, 30), weapon: { ...WARRIOR_82, damageModifier: mods(76.2, 168.9, 161.4, 241.5) }, speed: 7 * 0.57143 },
  reanimatedFanatic: { name: "Reanimated Fanatic", health: hp(13481, 10, 15, 15, 30), weapon: { ...WARRIOR_82, damageModifier: mods(7.5, 7.5, 7.5, 7.5) }, speed: 7 * 1.14286 },
  adherent: { name: "Cult Adherent", health: hp(10784, 10, 15, 14, 30), weapon: { ...MAGE_82, damageModifier: mods(10.1, 18.4, 24.8, 36.7) }, speed: 7 * 1.14286 },
  empoweredAdherent: { name: "Empowered Adherent", health: hp(13481, 10, 15, 14, 30), weapon: { ...PALADIN_82, damageModifier: mods(7.5, 7.5, 7.5, 7.5) }, speed: 7 * 1.14286 },
  reanimatedAdherent: { name: "Reanimated Adherent", health: hp(13481, 10, 15, 14, 30), weapon: { ...PALADIN_82, damageModifier: mods(7.5, 7.5, 7.5, 7.5) }, speed: 7 * 1.14286 },
};

/**
 * One roll of a weapon at this difficulty, 2 s swings (every kind here: creature_template BaseAttackTime 2000). On rising-gods
 * her, a Fanatic, a Deformed Fanatic and an Adherent take Rising Gods' modifier (RISING_GODS.melee).
 */
function rollAt(world: World, unit: Unit, weapon: CultistWeapon | typeof DEATHWHISPER.weapon, kind?: string): number {
  return rollWeapon(world.rng, { base: weapon.base, attackPower: creatureAttackPower(unit, weapon.attackPower), damageModifier: meleeModifier(world, weapon, kind), attackTime: 2000 });
}
/** The DamageModifier her (no kind) or a cultist's swing uses on this run. */
export function meleeModifier(world: World, weapon: { damageModifier: Record<Tier, number> }, kind?: string): number {
  const row: Partial<Record<Tier, number>> | undefined = risingGods(world) ? RISING_GODS.melee[(kind ?? "deathwhisper") as keyof typeof RISING_GODS.melee] : undefined;
  return row?.[tier(world)] ?? weapon.damageModifier[tier(world)];
}

/** EffectBasePoints + 1 … + EffectDieSides in 10N, 25N, 10H, 25H. */
function dice(...rows: [number, number][]): Record<Tier, readonly [number, number]> {
  const [n10, n25, h10, h25] = rows.map(([base, die]) => [base, base + die - 1] as const);
  return { "10n": n10!, "25n": n25!, "10h": h10!, "25h": h25! };
}
/**
 * The spells' damage by difficulty (Spell.dbc base points and dice of the SpellDifficulty.dbc variants, read 12 Dec 2026). The
 * stream names the 10-normal id ([I] AzerothCore sends the variant; its name and icon are the same).
 */
const ROLLS: Record<number, Record<Tier, readonly [number, number]>> = {
  71254: dice([7438, 2125], [9188, 2625], [9188, 2625], [11375, 3251]),   // Shadow Bolt / 72008 / 72503 / 72504
  71420: dice([40950, 2101], [44850, 2301], [50700, 2601], [58500, 3001]), // Frostbolt / 72007 / 72501 / 72502
  72905: dice([8550, 1901], [10800, 2401], [10800, 2401], [14400, 3201]),  // Frostbolt Volley / 72906 / 72907 / 72908
  71001: dice([4500, 1], [4500, 1], [6000, 1], [6000, 1]),                 // Death and Decay, a second / 72108 / 72109 / 72110
  71544: dice([17853, 1295], [19300, 1401], [17370, 1261], [23160, 1681]), // Vengeful Blast / 72010 / 72011 / 72012
  70670: dice([14250, 1501], [15913, 1675], [19000, 2001], [19000, 2001]), // Shadow Cleave / 72006 / 72493 / 72494
  71236: dice([12000, 1], [12000, 1], [25000, 1], [25000, 1]),             // Dark Martyrdom (fanatic) / 72495 / 72496 / 72497
  70903: dice([12000, 1], [12000, 1], [25000, 1], [25000, 1]),             // Dark Martyrdom (adherent) / 72498 / 72499 / 72500
  70594: dice([6938, 1125], [8788, 1425], [8788, 1425], [11563, 1875]),    // Deathchill Bolt / 72005 / 72488 / 72489
  70906: dice([9250, 1501], [11563, 1875], [11563, 1875], [14800, 2401]),  // Deathchill Blast / 72485 / 72486 / 72487
  67767: dice([1388, 225], [1850, 301], [1850, 301], [2775, 451]),         // Frost Fever, a tick / 67932 / 67933 / 67934
};
/** A spell's damage at this difficulty. */
function roll(world: World, spell: number): number {
  const [low, high] = ROLLS[spell]![tier(world)];
  return low === high ? low : range(world.rng, low, high);
}
/** Vengeful Blast's radius around its target: none in the normal modes (71544, 72010), 15 yd in 10H (72011, SpellRadius 18), 20 yd in 25H (72012, SpellRadius 9). */
const BLAST_RADIUS: Record<Tier, number> = { "10n": 0, "25n": 0, "10h": 15, "25h": 20 };

/** Her AI's state in unit.ai. */
interface HerState {
  script: "deathwhisper";
  engaged: boolean;
  timers: Timer[];
  phase: 1 | 2;
  waves: number;
  /** The waves of phase 1, once phase 2 began (the counters: waveClock). */
  wavesBefore?: number;
  /** The barrier's next tick (its 1 s period). */
  barrierAt: number;
  /** Death and Decay on the ground: where, until when, its next tick. */
  dnd: { id: number; x: number; y: number; until: number; next: number }[];
  dndCount: number;
  /** Summon Spirits under way: when and where each lands. */
  spirits?: { at: number; x: number; y: number; z: number }[];
}

/** A cultist's AI state. */
interface CultistState {
  script: "cultist";
  timers: Timer[];
  passive: boolean;
  /** Shroud of the Occult's absorb left. */
  shroud: number;
  /** Frost Fever on its targets: who, the next tick, the end. */
  dots: { target: number; next: number; until: number }[];
  /** When it died (it despawns 10 s later). */
  diedAt?: number;
  /**
   * Its next regeneration block (Creature::Update CR l.907–935: m_regenTimer, CREATURE_REGEN_INTERVAL 2000 ms from its creation, CR l.274,
   * CreatureData.h l.32); regenerate below.
   */
  regenAt?: number;
}

const her = (boss: Unit): HerState => boss.ai as unknown as HerState;
const cultist = (unit: Unit): CultistState => unit.ai as unknown as CultistState;
/** The living players fighting her: one under her Dominate Mind is her ally for its time (not her target, not hit by her or her cultists). */
const players = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "player" && u.alive && !hasAura(u, DEATHWHISPER.spells.dominateMind));
/**
 * The living units her and her cultists' area spells reach, her random targets without playerOnly and her aggro sees (S8a2 Task 5): the
 * players above and the raid's pets (pet.ts raidUnits). Death and Decay's and Shadow Bolt's SelectTarget(Random) (l.370, l.413), Curse of
 * Torpor's (l.860, playerOnly false), Frostbolt Volley, Death and Decay's ticks, Vengeful Blast's (10H), Dark Martyrdom, Deathchill Blast,
 * Shadow Cleave. Dominate Mind (map players, l.379–411), Summon Shade (NonTankTargetSelector(me, true), l.450), a Shade's target (map
 * players, l.473–486) and a cultist's first target (SelectTarget(Random, 0, 0, true), l.489) stay players. A player
 * holding MOD_UNATTACKABLE (combat.ts isUnattackable: Spirit of Redemption) is none of them: no valid attack target (_IsValidAttackTarget
 * U l.10593), no acceptable one (Creature::_IsTargetAcceptable CR l.2629), offline on the list SelectTarget reads (UnitAI.h l.290–308). Of the
 * player lists Summon Shade's SelectTarget leaves her out; the map players' (Dominate Mind, a Shade's target) keep her.
 */
const units = (world: World): Unit[] => raidUnits(world).filter((u) => u.alive && !hasAura(u, DEATHWHISPER.spells.dominateMind) && !isUnattackable(u));
/** DoZoneInCombat (CAI l.142–158): each player not under her Dominate Mind, then its pet. */
const zone = (world: World): Unit[] => zoneUnits(world, (p) => !hasAura(p, DEATHWHISPER.spells.dominateMind));
const floor = (x: number, y: number, z: number): number => ground(x, y, z) ?? z;

export function spawnDeathwhisper(world: World, at: Vec = DEATHWHISPER.home, facing: number = DEATHWHISPER.facing): Unit {
  return addUnit(world, {
    kind: "boss", name: "Lady Deathwhisper", level: DEATHWHISPER.level, pos: at, z: floor(at.x, at.y, DEATHWHISPER.z), facing,
    combatReach: DEATHWHISPER.combatReach, runSpeed: DEATHWHISPER.runSpeed, maxHp: DEATHWHISPER.health[tier(world)],
    power: DEATHWHISPER.mana[world.difficulty], maxPower: DEATHWHISPER.mana[world.difficulty],
    // Her template's taunt immunity, from her spawn (heroic's row −287, Creature.cpp l.700; spells/data.ts) [Fable].
    ...(templateTauntImmune(DEATHWHISPER.entry, world.difficulty) ? { tauntImmune: true } : {}),
    ai: { script: "deathwhisper", engaged: false, timers: [], phase: 1, waves: 0, barrierAt: 0, dnd: [], dndCount: 0 },
  });
}

/** JustEngagedWith (l.258–292). */
export function engage(world: World, boss: Unit, by: Unit): void {
  const ai = her(boss);
  if (ai.engaged) return;
  ai.engaged = true;
  world.combatStart = world.time;
  addThreat(boss, by, 1, ENGAGE);
  for (const p of zone(world)) addThreat(boss, p, 0); // DoZoneInCombat (l.280)
  const t = world.time, rng = world.rng;
  schedule(ai.timers, rng, t, EVENT_BERSERK, 600000);
  if (risingGods(world)) schedule(ai.timers, rng, t, EVENT_DEATH_AND_DECAY, ...RISING_GODS.firstDeathAndDecay);
  else schedule(ai.timers, rng, t, EVENT_DEATH_AND_DECAY, 10000);
  schedule(ai.timers, rng, t, EVENT_SHADOW_BOLT, 2000);
  // The training's starts: "wave" brings the first wave at once (it is due at 5 s, l.290).
  schedule(ai.timers, rng, t, EVENT_SUMMON_WAVE_P1, world.run?.start === "wave" ? 0 : 5000);
  schedule(ai.timers, rng, t, EVENT_EMPOWER_CULTIST, 20000, 30000);
  // Dominate Mind, unless 10-player normal (l.286–287).
  if (world.difficulty !== "10n") schedule(ai.timers, rng, t, EVENT_DOMINATE_MIND, 30000);
  emit(world, { e: "combat", on: true });
  emit(world, { e: "say", unit: boss.id, text: DEATHWHISPER.texts.aggro });
  addAura(world, boss, S.manaBarrier, Infinity, boss);
  ai.barrierAt = t + 1000;
  // The "phase-two" start: the barrier is gone as she is pulled.
  if (world.run?.start === "phase-two") { boss.power = 0; breakBarrier(world, boss); }
}

/**
 * A random unit of her threat list (SelectTarget(Random)): any living player on it, or with `pool` units any of the raid's units on it
 * (playerOnly false, S8a2 Task 5).
 */
function randomTarget(world: World, boss: Unit, pool: (world: World) => Unit[] = players): Unit | null {
  const listed = pool(world).filter((p) => boss.threat[p.id] !== undefined);
  return listed.length ? pick(world.rng, listed) : null;
}

/** Her damage, five times more under Berserk (+500 %). */
const hers = (boss: Unit, amount: number): number => amount * (hasAura(boss, S.berserk) ? 6 : 1);

/**
 * One cultist at a door (Summon, l.608–616): it attacks a random player and the whole raid is on its list. It is in her
 * summons (JustSummoned l.465–470), so her death despawns it (her `died`).
 */
function summon(world: World, boss: Unit, kind: "fanatic" | "adherent", at: (typeof DEATHWHISPER.doors)[number]): void {
  const figures = CULTIST[kind]!;
  const unit = addUnit(world, {
    kind, name: figures.name, level: 82, pos: { x: at.x, y: at.y }, z: floor(at.x, at.y, at.z), facing: at.facing,
    combatReach: 1.5, runSpeed: figures.speed, maxHp: figures.health[tier(world)], summoner: boss.id,
    ai: { script: "cultist", timers: [], passive: false, shroud: 0, dots: [], regenAt: world.time + CREATURE_REGEN_INTERVAL },
  });
  emit(world, { e: "spell", unit: unit.id, spell: S.teleportVisual, target: null });
  resetCultist(world, unit);
  // JustSummoned (l.488–491): AttackStart on a random player; JustEngagedWith: DoZoneInCombat. [I] The
  // first target a point of threat, so the list's ties do not pick someone else.
  for (const p of zone(world)) addThreat(unit, p, 0);
  const first = randomTarget(world, boss);
  if (first) addThreat(unit, first, 1, ENGAGE);
}

/**
 * SummonWaveP1 (l.570–592): three at one side's doors, the side alternating; in 25-player three more at the other side's and
 * one of a random entry at the landing.
 */
function summonWave(world: World, boss: Unit): void {
  const ai = her(boss);
  const index = ai.waves & 1, other = index ^ 1;
  const entries = ["fanatic", "adherent"] as const;
  summon(world, boss, entries[index]!, DEATHWHISPER.doors[index * 3]!);
  summon(world, boss, entries[other]!, DEATHWHISPER.doors[index * 3 + 1]!);
  summon(world, boss, entries[index]!, DEATHWHISPER.doors[index * 3 + 2]!);
  if (is25(world)) {
    summon(world, boss, entries[other]!, DEATHWHISPER.doors[other * 3]!);
    summon(world, boss, entries[index]!, DEATHWHISPER.doors[other * 3 + 1]!);
    summon(world, boss, entries[other]!, DEATHWHISPER.doors[other * 3 + 2]!);
    summon(world, boss, pick(world.rng, entries), DEATHWHISPER.doors[6]!);
  }
  ai.waves++;
}

/** No wave: what the wave counters read then (seconds). */
export const NO_WAVE = 999;

/**
 * Whether phase 1's wave number `wave` (0 the first) comes at this side's doors (SummonWaveP1 l.570–592): side 0 the left doors
 * (SummonPositions 1–3, "Left Door"), 1 the right (4–6). In 10-player the side alternates, the first at the left; in 25-player every
 * wave comes at both.
 */
const waveAt = (world: World, wave: number, side: 0 | 1): boolean => is25(world) || (wave & 1) === side;

/**
 * Her wave timer: phase 1's (EVENT_SUMMON_WAVE_P1 every 60 s, heroic 45 s: l.425–428) or 25-player heroic's in phase 2 (EVENT_SUMMON_WAVE_P2 every
 * 45 s, l.437–439: three at one side's doors, the sides in turn), whose counted waves of its own start at `first`.
 */
function waveClock(world: World, ai: ReturnType<typeof her>): { until: number; period: number; at: (wave: number, side: 0 | 1) => boolean; first: number } | null {
  const one = timeUntil(ai.timers, world.time, EVENT_SUMMON_WAVE_P1);
  if (one !== null) return { until: one, period: isHeroic(world) ? 45000 : 60000, at: (wave, side) => waveAt(world, wave, side), first: 0 };
  const two = is25(world) ? timeUntil(ai.timers, world.time, EVENT_SUMMON_WAVE_P2) : null;
  return two === null ? null : { until: two, period: 45000, at: (wave, side) => (wave & 1) === side, first: ai.wavesBefore ?? 0 };
}

/**
 * The playbook's wave counters (BossModule.counters): seconds until the next wave at this side's doors, or since the last
 * one there, from her wave timer (waveClock) and her wave count. NO_WAVE when none is due or none came: before her engage (no timer), in
 * phase 2 of the normal modes, and in 10-player heroic's, whose one cultist comes at the landing (SummonWaveP2 l.594-605).
 */
export function waveIn(world: World, boss: Unit, side: 0 | 1): number {
  const ai = her(boss);
  if (ai.script !== "deathwhisper") return NO_WAVE;
  const clock = waveClock(world, ai);
  if (!clock) return NO_WAVE;
  return (Math.max(0, clock.until) + (clock.at(ai.waves, side) ? 0 : clock.period)) / 1000;
}

export function waveAgo(world: World, boss: Unit, side: 0 | 1): number {
  const ai = her(boss);
  if (ai.script !== "deathwhisper") return NO_WAVE;
  const clock = waveClock(world, ai);
  if (!clock) return NO_WAVE;
  for (let back = 1; back <= 2 && ai.waves - back >= clock.first; back++)
    if (clock.at(ai.waves - back, side)) return Math.max(0, back * clock.period - clock.until) / 1000;
  return NO_WAVE;
}

/**
 * ApplyMechanicImmune (l.226–239): fear, interrupt, knockout, silence, stun, disoriented, polymorph, sleep, freeze, horror and charm
 * (MECHANIC_* SharedDefines.h l.1313–1343), bit i mechanic i (Unit.scriptMechanicImmune, spells/immunity.ts).
 */
const MARTYRDOM_IMMUNE = [5, 26, 14, 9, 12, 2, 17, 10, 13, 24, 1].reduce((m, b) => m | (1 << b), 0);

/**
 * A cast's stop: a creature's movement generators stand while it casts (IsMovementPreventedByCasting U l.4118–4140): a chase ends here; a
 * fleeing or confused move (MOTION_SLOT_CONTROLLED) stays and waits for the cast's end (movement.ts moveAll).
 */
function haltForCast(world: World, unit: Unit): void {
  if (unit.move.kind !== "flee" && unit.move.kind !== "confused") stopMoving(world, unit);
}

/**
 * A cultist's cast-time CastSpell(…, false) (l.854–861): CheckCast first (creature.ts moduleCastRefusal: a stunned, confused, fleeing,
 * silenced cultist's spell of PreventionType SILENCE fails, the event still repeats); the cast stops its chase.
 */
function beginCast(world: World, unit: Unit, spell: number, ms: number, target: number | null): void {
  if (moduleCastRefusal(world, unit, spell)) return;
  haltForCast(world, unit);
  startCast(world, unit, spell, ms, target);
}

/** EmpowerCultist (l.620–647): a random Cult Fanatic or Cult Adherent, martyred or transformed. */
function empowerCultist(world: World, boss: Unit): void {
  const candidates = inWorld(world).filter((u) => u.alive && (u.kind === "fanatic" || u.kind === "adherent"));
  if (!candidates.length) return;
  const unit = pick(world.rng, candidates);
  const ai = cultist(unit);
  if (next(world.rng) < 0.5) {
    // Dark Martyrdom: SpellHit of 70897 (l.700–710, l.813–823): REACT_PASSIVE, InterruptNonMeleeSpells, ApplyMechanicImmune, AttackStop,
    // MovementExpired, MoveIdle and StopMoving (a fleeing or confused move expires with its flag, FMG l.59–62, CMG l.164–168), then its own
    // CastSpell(…, false): a stunned cultist's fails (SPELL_FAILED_STUNNED, Dark Martyrdom has no SPELL_ATTR5_ALLOW_WHILE_STUNNED) and it
    // stays passive and immune (the immunity goes only at the martyrdom's hit, l.711–717).
    emit(world, { e: "spell", unit: boss.id, spell: S.darkMartyrdomT, target: unit.id });
    ai.passive = true;
    unit.cast = null;
    unit.scriptMechanicImmune = MARTYRDOM_IMMUNE;
    stopMoving(world, unit);
    startCast(world, unit, unit.kind === "fanatic" ? S.darkMartyrdomFanatic : S.darkMartyrdomAdherent, 4000, null);
  } else {
    const fanatic = unit.kind === "fanatic";
    emit(world, { e: "spell", unit: boss.id, spell: fanatic ? S.darkTransformationT : S.darkEmpowermentT, target: unit.id });
    emit(world, { e: "say", unit: boss.id, text: fanatic ? DEATHWHISPER.texts.darkTransformation : DEATHWHISPER.texts.darkEmpowerment });
    // SpellHit of 70895 / 70896 (l.696–699, l.809–812): InterruptNonMeleeSpells, then CastSpell(…, false): 70900 and 70901 have
    // SPELL_ATTR5_ALLOW_WHILE_STUNNED, _FLEEING and _CONFUSED (AttributesEx5 0x60008) and PreventionType 0, so only a stun of another
    // mechanic than stun, freeze or horror refuses them (creature.ts moduleCastRefusal).
    unit.cast = null;
    beginCast(world, unit, fanatic ? S.darkTransformation : S.darkEmpowerment, fanatic ? 2500 : 2000, null);
  }
}

/** The barrier breaks (DamageTaken, l.299–331): threat reset, her yell and emote, phase 2, she chases. */
function breakBarrier(world: World, boss: Unit): void {
  const ai = her(boss);
  for (let id = 0; id < boss.threat.length; id++) if (boss.threat[id] !== undefined) boss.threat[id] = 0;
  emit(world, { e: "say", unit: boss.id, text: DEATHWHISPER.texts.phase2 });
  emit(world, { e: "say", unit: boss.id, text: DEATHWHISPER.texts.emotePhase2 });
  boss.power = 0;
  removeAura(world, boss, S.manaBarrier);
  ai.phase = 2;
  // Her phase-1 events end with the phase (EventMap drops events of another phase when they come due).
  for (const id of [EVENT_SHADOW_BOLT, EVENT_SUMMON_WAVE_P1, EVENT_EMPOWER_CULTIST]) cancel(ai.timers, id);
  // Phase 2's events (l.320–323); heroic's taunt immunity and waves are step 11.
  const t = world.time, rng = world.rng;
  schedule(ai.timers, rng, t, EVENT_FROSTBOLT, 10000, 12000);
  schedule(ai.timers, rng, t, EVENT_FROSTBOLT_VOLLEY, 19000, 21000);
  schedule(ai.timers, rng, t, EVENT_TOUCH_OF_INSIGNIFICANCE, 6000, 9000);
  schedule(ai.timers, rng, t, EVENT_SUMMON_SHADE, 12000, 15000);
  // Heroic: the script's taunt immunity from now on (l.326–327), and waves in phase 2 (l.324–328). Her template row has held
  // it since her spawn (spawnDeathwhisper): the script's adds nothing to it, so no second flag is set here.
  if (isHeroic(world)) {
    if (!boss.tauntImmune) throw new Error("heroic Lady Deathwhisper without her template's taunt immunity (spells/data.ts templateTauntImmune)");
    schedule(ai.timers, rng, t, EVENT_SUMMON_WAVE_P2, 45000);
    ai.wavesBefore = ai.waves;
  }
}

function execute(world: World, boss: Unit, event: number): void {
  const ai = her(boss), t = world.time, rng = world.rng;
  switch (event) {
    case EVENT_BERSERK: // l.367–370
      addAura(world, boss, S.berserk, 300000, boss);
      emit(world, { e: "say", unit: boss.id, text: DEATHWHISPER.texts.berserk });
      break;
    case EVENT_DEATH_AND_DECAY: { // l.371–375: on a random target, instant (Spell.dbc cast time 0)
      const target = randomTarget(world, boss, units);
      if (target) {
        emit(world, { e: "spell", unit: boss.id, spell: S.deathAndDecay, target: target.id });
        ai.dnd.push({ id: ai.dndCount++, x: target.pos.x, y: target.pos.y, until: t + 10000, next: t + 1000 });
      }
      schedule(ai.timers, rng, t, EVENT_DEATH_AND_DECAY, 22000, 30000);
      break;
    }
    case EVENT_SHADOW_BOLT: { // l.420–424
      const target = randomTarget(world, boss, units);
      if (target) startCast(world, boss, S.shadowBolt, 2000, target.id);
      schedule(ai.timers, rng, t, EVENT_SHADOW_BOLT, 2100);
      break;
    }
    case EVENT_SUMMON_WAVE_P1: // l.425–428
      summonWave(world, boss);
      schedule(ai.timers, rng, t, EVENT_SUMMON_WAVE_P1, isHeroic(world) ? 45000 : 60000);
      break;
    case EVENT_EMPOWER_CULTIST: // l.429–432
      empowerCultist(world, boss);
      schedule(ai.timers, rng, t, EVENT_EMPOWER_CULTIST, 18000, 25000);
      break;
    case EVENT_DOMINATE_MIND: { // l.379–411: RAID_MODE(0, 1, 1, 3) players within 150 yd, not her victim nor her summons'
      emit(world, { e: "say", unit: boss.id, text: DEATHWHISPER.texts.dominateMind });
      const held = new Set(inWorld(world).filter((u) => u.alive && u.kind !== "player" && u.kind !== "boss").map((u) => u.target));
      const valid = players(world).filter((p) => dist(p.pos, boss.pos) < 150 && p.id !== boss.target && !held.has(p.id));
      const count = is25(world) ? (isHeroic(world) ? 3 : 1) : isHeroic(world) ? 1 : 0;
      for (const p of shuffle(rng, valid).slice(0, count)) {
        applyDominateMind(world, boss, p);
      }
      schedule(ai.timers, rng, t, EVENT_DOMINATE_MIND, 40000, 45000);
      break;
    }
    case EVENT_SUMMON_WAVE_P2: { // l.437–439, SummonWaveP2 l.594–605: 10-player one of a random entry at the landing, 25 three at a side's doors
      const entries = ["fanatic", "adherent"] as const;
      if (is25(world)) {
        const index = ai.waves & 1;
        summon(world, boss, entries[index]!, DEATHWHISPER.doors[index * 3]!);
        summon(world, boss, entries[index ^ 1]!, DEATHWHISPER.doors[index * 3 + 1]!);
        summon(world, boss, entries[index]!, DEATHWHISPER.doors[index * 3 + 2]!);
      } else summon(world, boss, pick(rng, entries), DEATHWHISPER.doors[6]!);
      ai.waves++;
      schedule(ai.timers, rng, t, EVENT_SUMMON_WAVE_P2, 45000);
      break;
    }
    case EVENT_FROSTBOLT: { // l.433–436: on her victim
      const target = boss.target === null ? null : world.units[boss.target]!;
      if (target?.alive) startCast(world, boss, S.frostbolt, 2000, target.id);
      schedule(ai.timers, rng, t, EVENT_FROSTBOLT, 12000);
      break;
    }
    case EVENT_FROSTBOLT_VOLLEY: // l.437–440: everyone within 200 yd
      // CastSpell(nullptr, 72905, false) is not triggered (boss_lady_deathwhisper.cpp l.429–431): with her frost school locked
      // by an interrupt, CheckCast fails it (S l.5913); it is skipped, not delayed, and keeps its reschedule [Fable, 24 Nov 2026].
      if (!schoolLocked(world, boss, S.frostboltVolley)) {
        emit(world, { e: "spell", unit: boss.id, spell: S.frostboltVolley, target: null });
        for (const p of units(world)) if (dist(p.pos, boss.pos) <= 200) {
          dealDamage(world, boss, p, S.frostboltVolley, hers(boss, roll(world, S.frostboltVolley)));
          slow(world, boss, p, S.frostboltVolley);
        }
      }
      if (risingGods(world)) schedule(ai.timers, rng, t, EVENT_FROSTBOLT_VOLLEY, RISING_GODS.frostboltVolley);
      else schedule(ai.timers, rng, t, EVENT_FROSTBOLT_VOLLEY, 13000, 15000);
      break;
    case EVENT_TOUCH_OF_INSIGNIFICANCE: { // l.441–444: on her victim, a stack more
      const target = boss.target === null ? null : world.units[boss.target]!;
      if (target?.alive) {
        emit(world, { e: "spell", unit: boss.id, spell: S.touchOfInsignificance, target: target.id });
        addStack(world, target, S.touchOfInsignificance, 30000, boss, 5, -20);
      }
      if (risingGods(world)) schedule(ai.timers, rng, t, EVENT_TOUCH_OF_INSIGNIFICANCE, ...RISING_GODS.touch);
      else schedule(ai.timers, rng, t, EVENT_TOUCH_OF_INSIGNIFICANCE, 6000, 9000);
      break;
    }
    case EVENT_SUMMON_SHADE: { // l.442–458: 1, 2 in 25N, 3 in 25H, random players who are not her victim
      const candidates = players(world).filter((p) => p.id !== boss.target && !isUnattackable(p));
      const count = world.difficulty === "25n" ? 2 : world.difficulty === "25h" ? 3 : 1;
      for (const target of shuffle(rng, candidates).slice(0, count)) {
        summonSpirit(world, boss, target);
      }
      schedule(ai.timers, rng, t, EVENT_SUMMON_SHADE, 12000);
      break;
    }
  }
}

/**
 * The slow of her frost spells (their second effect: APPLY_AURA of MOD_DECREASE_SPEED 33, Magic, so a Dispel Magic takes it): the record's amount
 * and duration (Frostbolt 71420 −50, Frostbolt Volley 72905 −30, 4 s each), on whom the spell did not kill and who is not immune to it (as dealDamage asks). In the
 * Rising Gods logs the Volley's aura lies on the raid after each cast (tests/fixtures/uwu/lady-deathwhisper; 23 Dec 2026).
 */
function slow(world: World, boss: Unit, target: Unit, id: number): void {
  const spell = moduleSpellInfo(id);
  if (!target.alive || takenHooks.immuneOutside?.(world, boss, target, id, false)) return;
  addAura(world, target, id, spell.cast.duration, boss);
  target.auras.find((a) => a.spell === id)!.speed = spell.effects[1]!.points;
}

/** Summon Spirit's figures: 71363's missile speed (yd/s) and its second effect's radius, and the summon's duration (71426, 7 s in SpellDuration.dbc). */
const SPIRIT = { speed: 12, radius: 12, life: 7000 } as const;

/**
 * Summon Spirit 71363 at a player (23 Dec 2026; until then the Shade stood on him at once and lived 30 s, and of a stack the player of the
 * lowest id was hunted each time): its second effect (TRIGGER_MISSILE 71426, target B 75 TARGET_DEST_TARGET_RADIUS) takes the point 12 yd from
 * him at a random angle as the spell is cast (Spell::SelectImplicitTargetDestTargets, Spell.cpp l.1781–1815, clipped to the floor for
 * MovePositionToFirstCollision), and summons there when the missile has reached him: his distance, at least 5 yd, at 12 yd/s (Spell::AddUnitTarget
 * l.2466–2482, handle_delayed's _handle_immediate_phase).
 */
function summonSpirit(world: World, boss: Unit, at: Unit): void {
  const angle = next(unitRng(world, boss)) * 2 * Math.PI, z = at.z ?? 0;
  const point = (reach: number): Vec => ({ x: at.pos.x + Math.cos(angle) * reach, y: at.pos.y + Math.sin(angle) * reach });
  let reach: number = SPIRIT.radius;
  while (reach > 0) {
    let clear = true;
    for (let r = 0.5; r <= reach && clear; r += 0.5) { const p = point(r); clear = ground(p.x, p.y, z) !== undefined; if (!clear) reach = r - 0.5; }
    if (clear) break;
  }
  const pos = point(reach);
  emit(world, { e: "spell", unit: boss.id, spell: S.summonShade, target: at.id, at: { ...pos } });
  const away = Math.max(5, dist(boss.pos, at.pos) - boss.combatReach - at.combatReach);
  (her(boss).spirits ??= []).push({ at: world.time + Math.floor((away / SPIRIT.speed) * 1000), x: pos.x, y: pos.y, z: floor(pos.x, pos.y, z) });
}

/**
 * A Vengeful Shade where Summon Spirit landed. Its target (JustSummoned l.473–486): the player nearest to it who is not her victim; of several
 * at the same spot, as bots of one group stand, a random one ([I]: on a server no two stand at the very same point).
 * It lives 7 s: the summon's own duration (EffectSummonType SpellEffects.cpp l.2473, TempSummon::InitStats TEMPSUMMON_TIMED_DESPAWN, Update's
 * m_timer) ends it long before the script's DespawnOrUnsummon(30s) (l.485). In 14 Rising Gods logs all Shades' swings of a fight lie within
 * 2–7 s of her 12 s period. It goes at her death too: it is in her summons (l.470).
 */
function summonShade(world: World, boss: Unit, at: { x: number; y: number; z: number }): void {
  const t = world.time, pos = { x: at.x, y: at.y };
  const near = players(world).filter((p) => p.id !== boss.target);
  if (!near.length) return;
  const nearest = Math.min(...near.map((p) => dist(p.pos, pos)));
  const target = pick(unitRng(world, boss), near.filter((p) => dist(p.pos, pos) <= nearest + 0.01));
  addUnit(world, {
    kind: "shade", name: "Vengeful Shade", level: 80, pos, z: at.z, facing: angleTo(pos, target.pos),
    combatReach: 1.5, runSpeed: 7 * 0.75, maxHp: 1, summoner: boss.id,
    ai: { script: "shade", target: target.id, rootedUntil: t + ROOT, swingAt: t + 2000, until: t + SPIRIT.life, blasted: null },
  });
}

/** A Shade's state (npc_vengeful_shade, l.904–960). */
interface ShadeState { script: "shade"; target: number; rootedUntil: number; swingAt: number; until: number; blasted: number | null; nextVictim?: number }

/**
 * Whether a Shade lost its target (UpdateAI l.977–983: without its target as its victim it despawns):
 * - at once when SelectVictim (U l.11313–11350) refuses him: a mind-controlled player has her faction (SetCharmedBy U l.14377–14378), which is
 *   the Shade's too (FactionTemplate 974 and 21: faction 20, 974's friend), so _IsTargetAcceptable (CR l.2624–2630) fails; an unattackable one
 *   the same. In six 25H logs of Rising Gods no Vengeful Blast hit a mind-controlled player (48 blasts, 108 charms);
 * - at the threat list's next look (THREAT_UPDATE_INTERVAL 1 s, ThreatManager.h l.94) when he is suppressed (ShouldBeSuppressed: immune to
 *   its swing as in an Ice Block, a Divine Shield or a Cyclone, confused, or in a stun that breaks on damage) and another player is not: the
 *   whole zone is on its list since its root ended (SetInCombatWithZone l.966).
 */
function lostTarget(world: World, shade: Unit, ai: ShadeState, target: Unit): boolean {
  if (hasAura(target, S.dominateMind) || isUnattackable(target)) return true;
  if (world.time < (ai.nextVictim ??= ai.rootedUntil)) return false;
  ai.nextVictim += 1000;
  return shouldBeSuppressed(shade, target) && units(world).some((u) => u.kind === "player" && u !== target && !shouldBeSuppressed(shade, u));
}

/**
 * The Shades (npc_vengeful_shade): rooted 2 s, then after their target; a melee hit procs Vengeful
 * Blast on it (71494 → 71544) and the Shade despawns 0.5 s later; it despawns at 7 s, or when its
 * target is gone or no longer its victim (lostTarget).
 */
export const shadesAI: System = (world) => {
  for (const boss of inWorld(world)) {
    const spirits = boss.ai.script === "deathwhisper" ? her(boss).spirits : undefined;
    if (!spirits?.length || !boss.alive) continue;
    const landed = spirits.filter((s) => world.time >= s.at);
    if (!landed.length) continue;
    her(boss).spirits = spirits.filter((s) => world.time < s.at);
    for (const s of landed) summonShade(world, boss, s);
  }
  for (const unit of inWorld(world)) {
    if (unit.kind !== "shade") continue;
    const ai = unit.ai as unknown as ShadeState;
    const target = world.units[ai.target]!;
    if (world.time >= ai.until || (ai.blasted !== null && world.time >= ai.blasted + 500) || !target.alive) { despawn(world, unit); continue; }
    if (ai.blasted !== null || world.time < ai.rootedUntil) continue;
    if (lostTarget(world, unit, ai, target)) { despawn(world, unit); continue; }
    unit.target = target.id;
    if (!melee(world, unit, target, 2000) || world.time < ai.swingAt) continue;
    emit(world, { e: "spell", unit: unit.id, spell: S.vengefulBlast, target: target.id });
    // 10N: its target alone; 10H: everyone within 15 yd of it (72011).
    const amount = roll(world, S.vengefulBlast), radius = BLAST_RADIUS[tier(world)];
    for (const p of units(world)) if (p === target || (radius > 0 && dist(p.pos, target.pos) <= radius)) dealDamage(world, unit, p, S.vengefulBlast, amount);
    ai.blasted = world.time;
    stopMoving(world, unit);
  }
};

/**
 * The ms of a landed Shade's 2 s root after which players run from it [I]: 500 (23 Dec 2026; 1000 before). They see the spirit fly for 0.4 to
 * 2 s before, every 12 s. At 1000 one slowed by her Frostbolt Volley, on whom it landed, could not leave its reach any more.
 */
const NOTICE = 500, ROOT = 2000;
const noticed = (world: World, shade: Unit): boolean => world.time >= (shade.ai as unknown as ShadeState).rootedUntil - ROOT + NOTICE;

/** The ms until her next Vengeful Shades (EVENT_SUMMON_SHADE, every 12 s in phase 2; phase 1: none), 0 while spirits fly or stand unnoticed. */
export function shadesIn(world: World): number {
  for (const unit of inWorld(world)) {
    if (unit.kind === "shade" && !noticed(world, unit)) return 0;
  }
  const boss = inWorld(world).find((u) => u.kind === "boss" && u.alive);
  // The spirits in the air (23 Dec 2026: the rogue began Killing Spree under them, was set back to her each half second and could not run).
  if (boss && her(boss).spirits?.length) return 0;
  return (boss && timeUntil(her(boss).timers, world.time, EVENT_SUMMON_SHADE)) ?? Infinity;
}

/** The Shades hunting their targets (past their root), for the bots' "flee" reaction. */
export function shadePursuits(world: World): { key: number; source: number; target: number }[] {
  return inWorld(world)
    .filter((u) => u.kind === "shade" && (u.ai as unknown as ShadeState).blasted === null && noticed(world, u))
    .map((u) => ({ key: u.id, source: u.id, target: (u.ai as unknown as ShadeState).target }));
}

/**
 * Her JustDied (l.500–543): her yell (l.502), then BossAI::_JustDied (l.542), whose SummonList::DespawnAll
 * (ScriptedCreature.cpp l.672) despawns her summons: every cultist of her waves (SummonWaveP1 and P2), alive, fallen
 * or a corpse, and every Vengeful Shade (JustSummoned l.465–470 lists all but Darnavan, who is not built).
 */
export function died(world: World, unit: Unit): void {
  if (unit.kind !== "boss" || unit.ai.script !== "deathwhisper") return;
  emit(world, { e: "say", unit: unit.id, text: DEATHWHISPER.texts.death });
  despawnSummons(world, unit);
}

/** Her AI (UpdateAI, l.333–452), the barrier's ticks (l.1127–1135) and Death and Decay on the ground. */
export const deathwhisperAI: System = (world) => {
  for (const boss of inWorld(world)) {
    if (boss.kind !== "boss" || boss.ai.script !== "deathwhisper") continue;
    const ai = her(boss);
    if (!boss.alive) continue;
    if (!ai.engaged) {
      // Before the pull: idle through a training countdown; then engaged by whoever hurts or taunts her
      // first, or comes within her aggro range (Creature::GetAggroRange, centre to centre).
      if (!world.run || world.run.counting) continue;
      const attacker = victim(world, boss);
      const near = units(world).find((p) => dist(p.pos, boss.pos) <= aggroRange(boss, p));
      const by = attacker !== null ? world.units[attacker]! : near;
      if (!by) continue;
      engage(world, boss, by);
    }
    // The Mana Barrier's tick: her missing health back, at the cost of as much mana.
    if (hasAura(boss, S.manaBarrier) && world.time >= ai.barrierAt) {
      ai.barrierAt += 1000;
      const missing = boss.maxHp - boss.hp;
      boss.hp = boss.maxHp;
      boss.power = Math.max(0, (boss.power ?? 0) - missing);
    }
    // UpdateVictim: her threat list's top. While the barrier holds she neither chases nor swings
    // (AttackStart l.239–243, l.443–446); [I] she shows no victim then, so no damage dealer waits on a
    // tank's threat on her.
    const victimId = updateVictim(world, boss, ai.phase === 1);
    if (victimId === null && ai.phase === 2) continue;
    const done = endCast(world, boss);
    if (done?.spell === S.shadowBolt && done.target !== null) {
      const target = world.units[done.target]!;
      if (target.alive) dealDamage(world, boss, target, S.shadowBolt, hers(boss, roll(world, S.shadowBolt)));
    }
    if (done?.spell === S.frostbolt && done.target !== null) {
      const target = world.units[done.target]!;
      if (target.alive) {
        dealDamage(world, boss, target, S.frostbolt, hers(boss, roll(world, S.frostbolt)));
        slow(world, boss, target, S.frostbolt);
      }
    }
    if (!boss.cast) {
      const event = due(ai.timers, world.time);
      if (event !== null) execute(world, boss, event);
    }
    if (boss.cast || ai.phase === 1 || victimId === null) continue;
    const target = world.units[victimId]!;
    if (melee(world, boss, target, DEATHWHISPER.attackTime)) strike(world, boss, target, hers(boss, rollAt(world, boss, DEATHWHISPER.weapon)));
  }
};

/** Death and Decay's ticks: 4500 (10H 6000) a second to every player within 8 yd, for 10 s. */
export const deathwhisperGround: System = (world) => {
  for (const boss of inWorld(world)) {
    if (boss.kind !== "boss" || boss.ai.script !== "deathwhisper") continue;
    const ai = her(boss);
    for (const d of ai.dnd) {
      if (world.time < d.next || d.next > d.until) continue;
      d.next += 1000;
      for (const p of units(world)) if (dist(p.pos, d) <= 8) dealDamage(world, boss, p, S.deathAndDecay, hers(boss, roll(world, S.deathAndDecay)));
    }
    ai.dnd = ai.dnd.filter((d) => d.until > world.time);
  }
};

/** A cultist's Reset (l.668–675, 778–786): its spell timers from now. */
function resetCultist(world: World, unit: Unit): void {
  const ai = cultist(unit), t = world.time, rng = world.rng;
  ai.timers = [];
  if ((FANATICS as readonly string[]).includes(unit.kind) || unit.kind === FALLEN.fanatic) {
    schedule(ai.timers, rng, t, EVENT_NECROTIC_STRIKE, 10000, 12000);
    schedule(ai.timers, rng, t, EVENT_SHADOW_CLEAVE, 14000, 16000);
    schedule(ai.timers, rng, t, EVENT_VAMPIRIC_MIGHT, 20000, 27000);
  } else {
    schedule(ai.timers, rng, t, EVENT_FROST_FEVER, 10000, 12000);
    schedule(ai.timers, rng, t, EVENT_DEATHCHILL, 14000, 16000);
    schedule(ai.timers, rng, t, EVENT_CURSE_OF_TORPOR, 14000, 16000);
    schedule(ai.timers, rng, t, EVENT_SHROUD, 32000, 39000);
  }
}

/** UpdateEntry: the unit becomes another kind, keeping its health (Creature.cpp l.625–631). */
function becomes(world: World, unit: Unit, kind: string): void {
  const figures = CULTIST[kind];
  unit.kind = kind;
  if (figures) { unit.name = figures.name; unit.runSpeed = figures.speed; unit.maxHp = figures.health[tier(world)]; unit.hp = Math.min(unit.hp, unit.maxHp); }
  emit(world, { e: "spawn", unit: unit.id, name: unit.name, kind, pos: { ...unit.pos }, ...(unit.z !== undefined ? { z: unit.z } : {}), hp: unit.hp });
}

/** A cultist's cast that went off: its effect. */
function finishCultistCast(world: World, unit: Unit, spell: number, target: number | null): void {
  const ai = cultist(unit), t = world.time;
  const victimUnit = target === null ? null : world.units[target]!;
  if (spell === S.darkMartyrdomFanatic || spell === S.darkMartyrdomAdherent) {
    // The explosion (12000, 10H 25000, within 15 yd), then its feign death 5 ms later (l.698–700, 742–752); its hit on the cultist ends
    // the mechanic immunity (SpellHit l.711–717, l.824–830: ApplyMechanicImmune(me, false)).
    delete unit.scriptMechanicImmune;
    const amount = roll(world, spell);
    for (const p of units(world)) if (dist(p.pos, unit.pos) <= 15) dealDamage(world, unit, p, spell, amount);
    schedule(ai.timers, world.rng, t, EVENT_CULTIST_DARK_MARTYRDOM, 5);
  } else if (spell === S.darkTransformation) {
    addAura(world, unit, S.darkTransformation, Infinity, unit);
    becomes(world, unit, "deformedFanatic");
    unit.combatReach = 1.5 * 1.5; // +50 % size (aura 61)
    ai.passive = false;
  } else if (spell === S.darkEmpowerment) {
    addAura(world, unit, S.darkEmpowerment, Infinity, unit);
    becomes(world, unit, "empoweredAdherent");
    ai.passive = false;
  } else if (spell === S.deathchillBolt && victimUnit?.alive) {
    emit(world, { e: "spell", unit: unit.id, spell: S.deathchillFrostBolt, target: victimUnit.id });
    dealDamage(world, unit, victimUnit, spell, roll(world, spell));
  } else if (spell === S.deathchillBlast && victimUnit) {
    emit(world, { e: "spell", unit: unit.id, spell: S.deathchillFrostBlast, target: victimUnit.id });
    const amount = roll(world, spell);
    for (const p of units(world)) if (dist(p.pos, victimUnit.pos) <= 10) dealDamage(world, unit, p, spell, amount);
  } else if (spell === S.curseOfTorpor && victimUnit?.alive) {
    addAura(world, victimUnit, S.curseOfTorpor, 15000, unit);
  }
}

function executeCultist(world: World, unit: Unit, event: number, target: Unit | null): void {
  const ai = cultist(unit), t = world.time, rng = world.rng;
  const empowered = unit.kind === "empoweredAdherent";
  switch (event) {
    case EVENT_NECROTIC_STRIKE: // l.715–718: 70 % weapon damage
      // Each instant's CastSpell(…, false) goes through CheckCast (creature.ts moduleCastRefusal, the crowd control on the cultists 17 Dec
      // 2026): refused, nothing happens and the event repeats (events.Repeat after the cast, l.736–745, l.849–866).
      if (target && !moduleCastRefusal(world, unit, S.necroticStrike)) {
        emit(world, { e: "spell", unit: unit.id, spell: S.necroticStrike, target: target.id });
        // AzerothCore casts 70659 alone (boss_lady_deathwhisper.cpp l.736): its heal absorb is the spell's own aura effect, which
        // a missed, dodged or parried target never takes (DoAllEffectOnTarget S l.2771–2787 returns before DoSpellHitOnUnit).
        const outcome = strike(world, unit, target, swingOf(world, unit) * 0.7, S.necroticStrike);
        if (outcome !== "miss" && outcome !== "dodge" && outcome !== "parry") addAura(world, target, S.necroticStrike, 20000, unit);
      }
      schedule(ai.timers, rng, t, EVENT_NECROTIC_STRIKE, 11000, 13000);
      break;
    case EVENT_SHADOW_CLEAVE: // l.719–722, at its victim
      if (target && !moduleCastRefusal(world, unit, S.shadowCleave)) {
        // Spell.dbc 70670: implicit target 104, a 104° cone in front of the fanatic (Spell.cpp
        // SelectImplicitConeTargets), 8 yd counted between the bodies (GetDistance less both sizes).
        emit(world, { e: "spell", unit: unit.id, spell: S.shadowCleave, target: target.id });
        const amount = roll(world, S.shadowCleave);
        const facing = angleTo(unit.pos, target.pos);
        unit.facing = facing;
        for (const p of units(world)) {
          const off = Math.abs(((angleTo(unit.pos, p.pos) - facing + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
          if (dist(p.pos, unit.pos) <= 8 + unit.combatReach + p.combatReach && off <= (104 / 2) * (Math.PI / 180)) dealDamage(world, unit, p, S.shadowCleave, amount);
        }
      }
      schedule(ai.timers, rng, t, EVENT_SHADOW_CLEAVE, 9500, 11000);
      break;
    case EVENT_VAMPIRIC_MIGHT: // l.723–726
      if (!moduleCastRefusal(world, unit, S.vampiricMight)) {
        emit(world, { e: "spell", unit: unit.id, spell: S.vampiricMight, target: unit.id });
        addAura(world, unit, S.vampiricMight, 15000, unit);
      }
      schedule(ai.timers, rng, t, EVENT_VAMPIRIC_MIGHT, 20000, 27000);
      break;
    case EVENT_FROST_FEVER: // l.830–833
      if (target && !moduleCastRefusal(world, unit, S.frostFever)) {
        emit(world, { e: "spell", unit: unit.id, spell: S.frostFever, target: target.id });
        // One aura per cultist on a target, refreshed by its own caster (combat.ts addAuraFrom; Aura::CanStackWith SA l.2122–2151: a
        // non-area PERIODIC_DAMAGE from another caster stacks) [Fable, 6 Dec 2026, Q11; correction 11].
        addAuraFrom(world, target, S.frostFever, 15000, unit);
        ai.dots = ai.dots.filter((d) => d.target !== target.id);
        ai.dots.push({ target: target.id, next: t + 3000, until: t + 15000 });
      }
      schedule(ai.timers, rng, t, EVENT_FROST_FEVER, 9000, 13000);
      break;
    case EVENT_DEATHCHILL: // l.834–840
      if (target) beginCast(world, unit, empowered ? S.deathchillBlast : S.deathchillBolt, 2000, target.id);
      schedule(ai.timers, rng, t, EVENT_DEATHCHILL, 9000, 13000);
      break;
    case EVENT_CURSE_OF_TORPOR: { // l.841–845: a random player of its list
      const listed = units(world).filter((p) => unit.threat[p.id] !== undefined);
      if (listed.length) beginCast(world, unit, S.curseOfTorpor, 1000, pick(rng, listed).id);
      schedule(ai.timers, rng, t, EVENT_CURSE_OF_TORPOR, 9000, 13000);
      break;
    }
    case EVENT_SHROUD: // l.846–849
      if (!moduleCastRefusal(world, unit, S.shroud)) {
        emit(world, { e: "spell", unit: unit.id, spell: S.shroud, target: unit.id });
        addAura(world, unit, S.shroud, Infinity, unit);
        ai.shroud = 50000;
      }
      schedule(ai.timers, rng, t, EVENT_SHROUD, 27000, 32000);
      break;
    case EVENT_CULTIST_DARK_MARTYRDOM: { // l.742–752: feign death, full health, debuffs gone, Reset, revive in 6 s
      becomes(world, unit, unit.kind === "fanatic" || unit.kind === "deformedFanatic" ? FALLEN.fanatic : FALLEN.adherent);
      unit.hp = unit.maxHp;
      for (const aura of [...unit.auras]) removeAura(world, unit, aura.spell);
      resetCultist(world, unit);
      schedule(ai.timers, rng, t, EVENT_DARK_MARTYRDOM_REVIVE, 6000);
      break;
    }
    case EVENT_DARK_MARTYRDOM_REVIVE: { // l.728–741: Reanimated, aggressive, its Determination; she yells
      // Its Determination is CastSpell(me, 71235 / 71234) not triggered (l.755, l.876): CheckCast would read a control held now, which a
      // fallen cultist cannot hold (its debuffs cleared, l.762, l.883; not selectable while it feigns death). Its PreventionType is not exported.
      if (isControlled(unit) || isSilenced(unit) || isPacified(unit)) throw new Error(`${unit.name}: its Determination's cast under a control (CheckCasterAuras) is not built`);
      const fanatic = unit.kind === FALLEN.fanatic;
      becomes(world, unit, fanatic ? "reanimatedFanatic" : "reanimatedAdherent");
      unit.hp = unit.maxHp;
      ai.passive = false;
      for (const p of zone(world)) if (unit.threat[p.id] === undefined) addThreat(unit, p, 0); // DoZoneInCombat (l.1055)
      addAura(world, unit, fanatic ? S.fanaticsDetermination : S.adherentsDetermination, Infinity, unit);
      const boss = inWorld(world).find((u) => u.kind === "boss");
      if (boss) emit(world, { e: "say", unit: boss.id, text: DEATHWHISPER.texts.animateDead });
      break;
    }
  }
}

/** A cultist's melee swing [I]: a roll of its kind's weapon, Vampiric Might +25 %, Dark Transformation +100 %. */
function swingOf(world: World, unit: Unit): number {
  const figures = CULTIST[unit.kind];
  if (!figures) return 0;
  return rollAt(world, unit, figures.weapon, unit.kind) * (hasAura(unit, S.vampiricMight) ? 1.25 : 1) * (hasAura(unit, S.darkTransformation) ? 2 : 1);
}

/** CREATURE_REGEN_INTERVAL (CreatureData.h l.32). */
const CREATURE_REGEN_INTERVAL = 2000;
/** SPELL_AURA_MOD_REGEN 84, SPELL_AURA_MOD_HEALTH_REGEN_PERCENT 88 (SAD): Creature::RegenerateHealth's modifiers. */
const MOD_REGEN = 84, MOD_HEALTH_REGEN_PERCENT = 88;

/**
 * Creature::Update's regeneration block (CR l.907–935) after its AI: every CREATURE_REGEN_INTERVAL from its creation, health while out of
 * combat or polymorphed (l.913–915; a cultist is summoned into the fight, so only polymorphed: Unit::IsPolymorphed, spells/polymorph.ts).
 * Creature::RegenerateHealth (CR l.1052–1083): with RegenHealth (1 for every cultist entry and difficulty, creature_template, acore_world read
 * 17 Dec 2026), health below its maximum gains maxHealth / 3 (uint32, l.1065–1067: no charmer), × MOD_HEALTH_REGEN_PERCENT, + MOD_REGEN × 2 / 5
 * (l.1078–1080; a cultist holding either is an error, not built), ModifyHealth (no heal event, no threat). HandleAuraTransform moves no
 * creature's regeneration timer (SAE l.2882–2891: a player's only).
 */
function regenerate(world: World, unit: Unit): void {
  const ai = cultist(unit);
  if (ai.regenAt === undefined) {
    if (isPolymorphed(unit)) throw new Error(`${unit.name}: a polymorphed cultist without its regeneration clock (summon's regenAt) is not built`);
    return;
  }
  while (world.time >= ai.regenAt) {
    ai.regenAt += CREATURE_REGEN_INTERVAL;
    if (!isPolymorphed(unit) || unit.hp >= unit.maxHp) continue;
    if (holdsAuraType(unit, [MOD_REGEN, MOD_HEALTH_REGEN_PERCENT])) throw new Error(`${unit.name}: a polymorphed creature's MOD_REGEN or MOD_HEALTH_REGEN_PERCENT (CR l.1075–1080) is not built`);
    unit.hp = Math.min(unit.maxHp, unit.hp + Math.trunc(unit.maxHp / 3));
  }
}

/** The cultists' AI (npc_cult_fanatic, npc_cult_adherent UpdateAI), Frost Fever's ticks, their regeneration and their despawn. */
export const cultistsAI: System = (world) => {
  for (const unit of inWorld(world)) {
    if (!CULTISTS.includes(unit.kind)) continue;
    const ai = cultist(unit);
    if (!unit.alive) {
      // TEMPSUMMON_CORPSE_TIMED_DESPAWN 10000 (l.610).
      ai.diedAt ??= world.time;
      if (world.time >= ai.diedAt + 10000) despawn(world, unit);
      continue;
    }
    cultistAI(world, unit);
    if (unit.alive) regenerate(world, unit);
  }
};

/** One cultist's step: Frost Fever's ticks, then UpdateAI (l.723–773, l.836–896). */
function cultistAI(world: World, unit: Unit): void {
  const ai = cultist(unit);
  {
    for (const d of ai.dots) {
      if (world.time < d.next || d.next > d.until) continue;
      d.next += 3000;
      const target = world.units[d.target]!;
      // The tick is the aura's (AuraEffect::PeriodicTick → HandlePeriodicDamageAurasTick): a cured or gone aura ticks no more, its entry
      // dropped (S7a2 Task 9). The aura's last tick at `until` still finds it: the module's AI runs before expireAuras (scenario.ts
      // systemsFor l.88–89).
      if (!target.auras.some((a) => a.spell === S.frostFever && a.source === unit.id)) { d.until = -1; continue; }
      if (target.alive) dealDamage(world, unit, target, S.frostFever, roll(world, S.frostFever));
    }
    ai.dots = ai.dots.filter((d) => d.until > world.time);
    const fallen = unit.kind === FALLEN.fanatic || unit.kind === FALLEN.adherent;
    let victimId: number | null;
    if (!ai.passive && !fallen && isPolymorphed(unit)) {
      // UpdateVictim (CreatureAI.cpp l.365–371) of a polymorphed cultist: Unit::Attack refuses a polymorphed creature (U l.7133–7137), so
      // AttackStart changes no victim and it keeps the one it had (m_attacking); with none (its victim died: AttackStop), UpdateVictim is
      // false and UpdateAI returns before events.Update (l.725–728): its events wait.
      const held = unit.target !== null && world.units[unit.target]!.alive ? unit.target : null;
      if (held === null) {
        updateVictim(world, unit, true);
        for (const timer of ai.timers) timer.at += world.step;
        return;
      }
      victimId = held;
    } else victimId = updateVictim(world, unit, ai.passive || fallen);
    const done = endCast(world, unit);
    if (done) finishCultistCast(world, unit, done.spell, done.target);
    if (!unit.cast) {
      const event = due(ai.timers, world.time);
      if (event !== null) executeCultist(world, unit, event, victimId === null ? null : world.units[victimId]!);
    }
    if (unit.cast || ai.passive || fallen || victimId === null) return;
    const target = world.units[victimId]!;
    // DoMeleeAttackIfReady (l.772, l.895): no swing while pacified or controlled (creature.ts melee).
    if (melee(world, unit, target, 2000)) strike(world, unit, target, swingOf(world, unit));
  }
}

/** decision 7: a bot's damage school by its role [I]: tanks, melee and hunters physical, the ranged magic. */
const physical = (role: Role | undefined): boolean => role === "tank" || role === "melee" || role === "hunter";

/**
 * Her DamageTaken (l.299–331) and her cultists' auras: the barrier breaks when a hit is at least her
 * mana (the hit is lowered by it); the Determination auras take −99 % of one school (71235 physical,
 * 71234 magic); Shroud of the Occult absorbs up to 50000.
 */
export function damageTaken(world: World, source: Unit, unit: Unit, amount: number): number {
  if (unit.kind === "boss" && unit.ai.script === "deathwhisper") {
    if (her(unit).phase === 1 && hasAura(unit, S.manaBarrier) && amount >= (unit.power ?? 0)) {
      const mana = unit.power ?? 0;
      breakBarrier(world, unit);
      return amount - mana;
    }
    return amount;
  }
  if (!CULTISTS.includes(unit.kind)) return amount;
  if (source.kind === "player") {
    if (hasAura(unit, S.fanaticsDetermination) && physical(source.role)) amount *= 0.01;
    if (hasAura(unit, S.adherentsDetermination) && !physical(source.role)) amount *= 0.01;
  } else if (source.kind === "pet" && hasAura(unit, S.fanaticsDetermination)) amount *= 0.01; // a pet's melee and Bite: physical (S8a2 Task 5)
  const ai = cultist(unit);
  if (ai.shroud > 0) {
    const absorbed = Math.min(ai.shroud, amount);
    ai.shroud -= absorbed;
    amount -= absorbed;
    if (ai.shroud <= 0) removeAura(world, unit, S.shroud);
  }
  return amount;
}

/** Shadow Cleave 70670's cone: 104° (half of it here), 8 yd between the bodies (EVENT_SHADOW_CLEAVE above). */
const CLEAVE_HALF = (52 * Math.PI) / 180, CLEAVE_RANGE = 8;
/** The fronts of the fanatics who fight someone: each may cleave the next moment (every 9.5–11 s). A player's combat reach is 1.5. */
export function cleaving(world: World): Front[] {
  const out: Front[] = [];
  for (const unit of inWorld(world)) {
    if (!unit.alive || !(FANATICS as readonly string[]).includes(unit.kind) || unit.target === null || isControlled(unit)) continue;
    const victim = world.units[unit.target]!;
    out.push({ id: unit.id, victim: victim.id, pos: unit.pos, facing: angleTo(unit.pos, victim.pos), half: CLEAVE_HALF, range: CLEAVE_RANGE + unit.combatReach + 1.5 });
  }
  return out;
}

/** Her Death and Decay on the ground, and a cultist's Dark Martyrdom while it is cast (15 yd), as zones. */
export function burning(world: World): { id: number; pos: Vec; radius: number; spell: number }[] {
  const out: { id: number; pos: Vec; radius: number; spell: number }[] = [];
  for (const unit of inWorld(world)) {
    if (unit.kind === "boss" && unit.ai.script === "deathwhisper")
      for (const d of her(unit).dnd) out.push({ id: 100000 + d.id, pos: { x: d.x, y: d.y }, radius: 8, spell: S.deathAndDecay });
    else if (unit.alive && unit.cast && (unit.cast.spell === S.darkMartyrdomFanatic || unit.cast.spell === S.darkMartyrdomAdherent))
      out.push({ id: unit.id, pos: unit.pos, radius: 15, spell: unit.cast.spell });
  }
  return out;
}
