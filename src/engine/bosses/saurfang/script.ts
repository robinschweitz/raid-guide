// Deathbringer Saurfang, ported from AzerothCore's script
// (.pb-build/src/server/scripts/Northrend/IcecrownCitadel/boss_deathbringer_saurfang.cpp, "l." below)
// with the spell data from Spell.dbc (tools/spell-dump.ts). 10-player normal; the intro and outro
// (the gunship's captains) are left out: the run starts with him engaged. Figures marked [I] are
// inferred and wait for calibration (AzerothCore runs, Rising Gods logs).

import { addUnit, despawn, despawnSummons, emit, inWorld, type System } from "../../world.ts";
import type { Unit, World } from "../../types.ts";
import { is25, isHeroic } from "../../types.ts";
import { schedule, due, type Timer } from "../../timers.ts";
import { pick, range, shuffle } from "../../rng.ts";
import { dist, offset, type Vec } from "../../geometry.ts";
import { addAura, addThreat, ENGAGE, aggroRange, dealDamage, hasAura, heal, isUnattackable, strikeHit, throughArmor, victim } from "../../combat.ts";
import { creatureAttackPower, endCast, melee, procsOnDoneHit, rollWeapon, startCast, updateVictim } from "../../creature.ts";
import { raidUnits, zoneUnits } from "../../pet.ts";
import { isControlled } from "../../spells/mods.ts";
import { ground } from "./ground.ts";

export const SAURFANG = {
  entry: 37813,
  level: 83,
  /** creature_model_info 30790 CombatReach 0, so DEFAULT_COMBAT_REACH 1.5 (ObjectMgr.cpp l.1763). */
  combatReach: 1.5,
  /**
   * creature_classlevelstats level 83 class 4 basehp2 13945 × HealthModifier 630 (creature 201122: 8785350); the
   * difficulty_entry rows 38402, 38582, 38583: 2250, 882, 3150 (creature_template.sql).
   */
  health: { "10n": 13945 * 630, "25n": 13945 * 2250, "10h": 13945 * 882, "25h": 13945 * 3150 },
  /** 7 yd/s × speed_run 1.42857. */
  runSpeed: 7 * 1.42857,
  /** creature_template BaseAttackTime. */
  attackTime: 1000,
  /**
   * His weapon (creature.ts weaponBounds): creature_classlevelstats level 83 class 4, damage_exp2 177.074, attackpower
   * 805; DamageModifier 50.5, 120.8, 84.1, 199 (37813, 38402, 38582, 38583), BaseVariance 1.
   */
  damageModifier: { "10n": 50.5, "25n": 120.8, "10h": 84.1, "25h": 199 },
  /**
   * Where he fights: deathbringerPos (l.267), the top of the stairs, where his intro walks him out of
   * the door (MovePoint(POINT_SAURFANG), l.679 and l.1019). His spawn (creature guid 201122,
   * −461.512, 2211.11, 541.197) lies inside the doorway behind it; the intro is left out, so the run
   * starts with him already there, facing the raid (west).
   */
  home: { x: -496.3542, y: 2211.33 } as Vec,
  z: 541.1138,
  facing: 3.14159,
  /** Blood Power is his energy (SetPower(POWER_ENERGY, 0) in Reset): 0 to 100. */
  maxPower: 100,
  spells: {
    bloodPower: 72371,          // +1 % damage done (and size) per point of his energy
    bloodLinkFlies: 72202,
    bloodLinkPower: 72195,      // on him as it arrives, 20 yd/s
    bloodLinkBeast: 72176,      // each beast's own link to him, for its look
    bloodLink: 72178,           // his damage gives him Blood Power (spell_deathbringer_blood_link_aura)
    markOfTheFallenChampion: 72293, // at 100: 1.5 s cast on a player who is no tank (Rising Gods #16112); his melee also hits the marked; a marked death heals him 5 %
    markDamage: 72255,          // 4275–4725 (physical) to every marked player at each swing of his, landed or not (Rising Gods #17939)
    runeOfBlood: 72410,         // on his victim, 20 s: his swings at it leech 5100–6900, healing him tenfold (72409; heroic twentyfold)
    runeLeech: 72409,
    boilingBlood: 72385,        // a random player not his victim, 5000 every 3 s for 15 s
    bloodNovaCast: 72378,       // 1 s cast
    bloodNovaSplash: 72379,     // the one hit casts it (72378's FORCE_CAST): blood flies to everybody within 10 yd of him
    bloodNova: 72380,           // 7600–8400 to its target and everyone within 12 yd of it
    summonBloodBeast: 72172,    // two in 10-player (72172, 72173)
    frenzy: 72737,              // at 30 %: +30 % attack speed
    berserk: 26662,             // +500 % damage
    resistantSkin: 72723,       // the beasts' (−95 % area damage taken [I] not modelled: the bots deal none)
    scentOfBlood: 72769,        // heroic: each beast's cast 10 s after a summon; its −80 % speed on the raid (100 yd) not modelled
    scentOfBloodBuff: 72771,    // on the beast, 10 s: +300 % physical damage done (and +50 % size)
  },
  /** creature_text groups (texts.json). */
  texts: { aggro: 7, mark: 8, bloodBeasts: 9, kill: 10, frenzy: 11, berserk: 12, death: 13, scentOfBlood: 14 },
  /**
   * creature_template 38508: level 82 class 1 basehp2 13481 × HealthModifier 7.425 (38596, 38597, 38598: 6.75, 10.395,
   * 9.45); its weapon as his (damage_exp2 173.024, attackpower 782, DamageModifier 18.4 in every difficulty, BaseVariance 1);
   * 1 s swings; 7 × 1.14286 yd/s; creature_model_info 31107 CombatReach 2.
   */
  beast: {
    health: { "10n": Math.round(13481 * 7.425), "25n": Math.round(13481 * 6.75), "10h": Math.round(13481 * 10.395), "25h": Math.round(13481 * 9.45) },
    weapon: { base: 173.024, attackPower: 782, damageModifier: 18.4, attackTime: 1000 },
    attackTime: 1000, runSpeed: 7 * 1.14286, combatReach: 2,
  },
} as const;

const S = SAURFANG.spells;

// His events (EventTypes, l.118–143).
export const EVENT_BERSERK = 18, EVENT_SUMMON_BLOOD_BEAST = 19, EVENT_BOILING_BLOOD = 20, EVENT_BLOOD_NOVA = 21, EVENT_RUNE_OF_BLOOD = 22, EVENT_BLOOD_BEAST_SCENT_OF_BLOOD = 100;

interface HisState {
  script: "saurfang";
  engaged: boolean;
  timers: Timer[];
  frenzied: boolean;
  marks: number;
  /** When the blood in the air reaches him. */
  bloodArrives: number[];
  /** Boiling Blood on its targets: who, the next tick, the end. */
  boiling: { target: number; next: number; until: number }[];
  /** The marked players whose death he has already been healed for. */
  healedFor: number[];
}

const his = (boss: Unit): HisState => boss.ai as unknown as HisState;
const players = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "player" && u.alive);
/**
 * The living units his area spells reach and his aggro sees (S8a2 Task 5): the raid's players and their pets (pet.ts raidUnits). Blood
 * Nova's target (TARGET_UNIT_SRC_AREA_ENEMY, l.1805–1858) and its hit, Boiling Blood's (the same area less his victim, l.1862–1890). The
 * Mark (SelectTarget(Random, 0, 0, true, …) l.563: playerOnly) and the beasts' first target (l.421–428, l.453) stay players. A player
 * holding MOD_UNATTACKABLE (combat.ts isUnattackable: Spirit of Redemption) is none of them: no valid attack target (_IsValidAttackTarget
 * U l.10593), no acceptable one (Creature::_IsTargetAcceptable CR l.2629), offline on the list SelectTarget reads (UnitAI.h l.290–308).
 */
const units = (world: World): Unit[] => raidUnits(world).filter((u) => u.alive && !isUnattackable(u));
const floor = (x: number, y: number, z: number): number => ground(x, y, z) ?? z;

export function spawnSaurfang(world: World, at: Vec = SAURFANG.home, facing: number = SAURFANG.facing): Unit {
  return addUnit(world, {
    kind: "boss", name: "Deathbringer Saurfang", level: SAURFANG.level, pos: at, z: floor(at.x, at.y, SAURFANG.z), facing,
    combatReach: SAURFANG.combatReach, runSpeed: SAURFANG.runSpeed, maxHp: SAURFANG.health[world.difficulty],
    power: 0, maxPower: SAURFANG.maxPower,
    ai: { script: "saurfang", engaged: false, timers: [], frenzied: false, marks: 0, bloodArrives: [], boiling: [], healedFor: [] },
  });
}

/** JustEngagedWith (l.367–391). */
export function engage(world: World, boss: Unit, by: Unit): void {
  const ai = his(boss);
  if (ai.engaged) return;
  ai.engaged = true;
  world.combatStart = world.time;
  addThreat(boss, by, 1, ENGAGE);
  for (const p of zoneUnits(world)) addThreat(boss, p, 0); // DoZoneInCombat (l.387; CAI l.142–158: each player, then its pet)
  const t = world.time, rng = world.rng;
  schedule(ai.timers, rng, t, EVENT_SUMMON_BLOOD_BEAST, risingGods(world) ? RISING_GODS.firstBeasts : 30000);
  schedule(ai.timers, rng, t, EVENT_BERSERK, isHeroic(world) ? 360000 : 480000);
  schedule(ai.timers, rng, t, EVENT_BOILING_BLOOD, risingGods(world) ? RISING_GODS.firstBoilingBlood : 15500);
  schedule(ai.timers, rng, t, EVENT_BLOOD_NOVA, 17000);
  schedule(ai.timers, rng, t, EVENT_RUNE_OF_BLOOD, 20000);
  emit(world, { e: "combat", on: true });
  emit(world, { e: "say", unit: boss.id, text: SAURFANG.texts.aggro });
  addAura(world, boss, S.bloodPower, Infinity, boss);
  boss.power = 0;
  boss.swingAt = world.time + SAURFANG.attackTime;
}

/**
 * Blood Link (spell_deathbringer_blood_link_aura, l.1693–1745): a damaging spell of his gives him 1
 * Blood Power (a Boiling Blood tick, Rune of Blood's leech), a Blood Nova hit 2, a beast's landed hit 3
 * (spell_deathbringer_blood_beast_blood_link, l.1954–1972). His plain melee gives none: CheckProc
 * (l.1710–1714) wants a spell, and an auto attack has none (ProcEventInfo::GetSpellInfo, Unit.cpp
 * l.301–307); nor the Mark's damage (its icon 2731). Rising Gods' heroic gains: RISING_GODS.heroicGains
 * (the amounts come from `gains`). At 100 the aura's periodic tick marks a player
 * (ACTION_MARK_OF_THE_FALLEN_CHAMPION, l.545–556).
 */
function gainPower(world: World, boss: Unit, amount: number, from: Unit): void {
  // The blood flies to him: 72202 by the one hurt, 72195 on him as it arrives (l.1737, l.1760).
  emit(world, { e: "spell", unit: from.id, spell: S.bloodLinkFlies, target: boss.id });
  his(boss).bloodArrives.push(world.time + (dist(from.pos, boss.pos) / 20) * 1000);
  boss.power = Math.min(SAURFANG.maxPower, (boss.power ?? 0) + amount);
}

/**
 * Rising Gods (World.profile "rising-gods"), against AzerothCore, from 20 kills on uwu-logs (tests/fixtures/uwu/
 * deathbringer-saurfang, 6 10N, 6 10H, 6 25N, 2 25H, Dec 2026) [Fable, 12 Dec 2026]; the timers hold in all four modes:
 * - fixed timers (spread at most 0.3 s): Boiling Blood at 15.0 s, then every 16.0 s (AzerothCore 15.5 s, then 15–20 s);
 *   Blood Nova every 20.0 s (20–25 s); Rune of Blood every 21.0 s (20–25 s); the Blood Beasts first at 40 s (heroic Scent
 *   of Blood at 49.9 s, the summon's 10 s later, l.525–526; AzerothCore 30 s), then every 40 s as in AzerothCore.
 * - DamageModifier, calibrated (tools/uwu-calibrate.ts, 36 evenings of December 2026 on uwu-logs: each creature's own swings
 *   (asked for by its guid) before mitigation, over its tank's share of a physical hit from Saurfang's Blood Nova that evening (no
 *   armour guessed), over the weapon's mean at the attack power its debuffs leave (Vindication −574; a swing under a
 *   talent-dependent AP debuff, two of them, or an aura change within 100 ms is left out; whole absorbs too), divided by its own
 *   damage buffs (Vampiric Might ×1.25, Dark Transformation ×2, Saurfang's Blood Power): the value is the median of the tanks'
 *   medians; it replaces AzerothCore's with 3 tanks or more, 10 swings or more and AzerothCore's outside the tanks' medians (with 6
 *   tanks or more the farthest one left out) [Fable, 13 Dec 2026]; his Blood Power rebuilt from the log): 10N 150.5 (the tanks'
 *   medians 147.6–156.0; 206 swings, 8 tanks), 10H 224.5 (191.5–238.3; 358, 10), 25N 212.7 (207.2–215.8; 119, 6), 25H 320.9
 *   (295.1–371.3; 385, 11); AzerothCore 50.5, 84.1, 120.8, 199. Boiling Blood lands on 3 in every 25-player cast.
 * - heroic Blood Power gains, Rising Gods #39091 (Live): a Boiling Blood tick 2, a Blood Nova hit 3, Rune of Blood's
 *   application 1, its leech 2, a beast's landed hit 6; normal keeps AzerothCore's (the 10N kills' Marks agree).
 * - the Blood Beasts' DamageModifier, calibrated by the same rule (tools/uwu-calibrate.ts beastEstimates, 17 Dec 2026): their swings
 *   come from the victims' answers, which do not name the beast, so a swing while any beast holds one of the raid's attack-power
 *   debuffs (the appliers' answers, Fixture.beastAuras) is left out, and in heroic one inside a Scent of Blood window (72771's
 *   10 s from its cast on the raid); the beasts have no Blood Power. 10N 40.7 (the tanks' medians 37.2–42.7; 23 swings, 5 tanks),
 *   25N 47.7 (41.4–48.6; 18, 4), 25H 102.5 (91.5–115.9; 17, 5); AzerothCore 18.4 in every mode (creature_template 38508,
 *   38596–38598), so on Rising Gods a 10N beast swings about 2.2 times as hard (on a tank about 2900 against the engine's
 *   ~1360 before). 10H keeps AzerothCore's 18.4: no swing on a calibrated tank is left (6 landed in all, each in a Scent of
 *   Blood window or while a beast held Vindication). The tanks' shares come from his level-83 Blood Nova, the beasts are level 82, whose
 *   swings armour takes slightly more of (Unit::CalcArmorReducedDamage's 467.5 × level − 22167.5: 16167.5 against 16635), so the
 *   values read about 2 % low for a tank's 20000–35000 armour (as Deathwhisper's level-82 cultists).
 * - the Blood Beasts stand 2.75 s before they move or swing (23 Dec 2026): in 24 kills, 6 a mode (the players' answers of uwu-logs), the
 *   first swing of a wave comes 2.77 s after its summon at the earliest, 2.77-2.99 s in 15 waves, in every mode; none of some 230 swings
 *   in a wave's first 11 s is earlier (AzerothCore roots them 1.5 s, l.1919).
 */
export const RISING_GODS = {
  firstBoilingBlood: 15000, boilingBlood: 16000, bloodNova: 20000, runeOfBlood: 21000, firstBeasts: 40000, beastRoot: 2750,
  damageModifier: { "10n": 150.5, "25n": 212.7, "10h": 224.5, "25h": 320.9 },
  beastDamageModifier: { "10n": 40.7, "25n": 47.7, "25h": 102.5 } as Partial<Record<World["difficulty"], number>>,
  heroicGains: { boilingBlood: 2, bloodNova: 3, runeOfBlood: 1, runeLeech: 2, beast: 6 },
} as const;

/** AzerothCore's Blood Power gains (Blood Link, l.1726–1733; the beasts' l.1966): the Rune's application gives none. */
export const GAINS = { boilingBlood: 1, bloodNova: 2, runeOfBlood: 0, runeLeech: 1, beast: 3 } as const;

const risingGods = (world: World): boolean => world.profile === "rising-gods";

/**
 * The spells' rolls by raid size (Spell.dbc base points and dice; SpellDifficulty.dbc: the 10-player heroic ids 72439, 72448,
 * 72445 roll as the normal ones, the 25-player 72438/72440, 72447/72449, 72444/72446 higher). Boiling Blood ticks 5000 in all.
 * The stream names the 10-normal ids, as Marrowgar's does.
 */
const ROLLS = {
  bloodNova: { 10: [7600, 8400], 25: [9500, 10500] },
  runeLeech: { 10: [5100, 6900], 25: [5950, 8050] },
  markDamage: { 10: [4275, 4725], 25: [6175, 6825] },
} as const satisfies Record<string, Record<10 | 25, readonly [number, number]>>;
function roll(world: World, spell: keyof typeof ROLLS): number {
  const [low, high] = ROLLS[spell][is25(world) ? 25 : 10];
  return range(world.rng, low, high);
}

/** The Blood Power each source gives him on this run (GAINS, RISING_GODS). */
const gains = (world: World): typeof GAINS | typeof RISING_GODS.heroicGains =>
  risingGods(world) && isHeroic(world) ? RISING_GODS.heroicGains : GAINS;

/** A Blood Beast's DamageModifier on this run: Rising Gods' where calibrated (RISING_GODS.beastDamageModifier), else creature_template's. */
export function beastModifier(world: World): number {
  return (risingGods(world) ? RISING_GODS.beastDamageModifier[world.difficulty] : undefined) ?? SAURFANG.beast.weapon.damageModifier;
}

/** His DamageModifier on this run (SAURFANG.damageModifier, RISING_GODS). */
function damageModifier(world: World): number {
  const d = world.difficulty;
  return risingGods(world) ? RISING_GODS.damageModifier[d] : SAURFANG.damageModifier[d];
}

/** His damage: Blood Power's +1 % a point, and Berserk's +500 %. */
const his_ = (boss: Unit, amount: number): number => amount * (1 + (boss.power ?? 0) / 100) * (hasAura(boss, S.berserk) ? 6 : 1);

/** A spell of his hitting a player: the damage, and the Blood Power it gives him (Blood Link). */
function hit(world: World, boss: Unit, target: Unit, spell: number, amount: number, power: number): void {
  if (!target.alive) return;
  dealDamage(world, boss, target, spell, amount);
  gainPower(world, boss, power, target);
}

/**
 * SelectTarget(Random, 0, 0, true, false): a random living player who is not his victim; with `pool` units (S8a2 Task 5), Boiling Blood's
 * area targets less his victim (l.1862–1890), pets too.
 */
function nonTank(world: World, boss: Unit, exclude: (u: Unit) => boolean = () => false, pool: (world: World) => Unit[] = players): Unit | null {
  // SelectTarget reads the threat list's online references only (UnitAI.h l.300–308): a player holding MOD_UNATTACKABLE is offline.
  const list = pool(world).filter((p) => p.id !== boss.target && boss.threat[p.id] !== undefined && !isUnattackable(p) && !exclude(p));
  return list.length ? pick(world.rng, list) : null;
}

/**
 * The Mark's target: a random living player who is no tank and not marked yet. AzerothCore leaves out
 * only his victim (l.563: SelectTarget(Random, 0, 0, true, false, -72293); UnitAI.h l.66, the last
 * victim), so the other tank, the Rune of Blood's, could be marked. Rising Gods, the owner's server,
 * fixed that: "Das Mal des gefallenen Champions sollte nun nicht mehr den Offtank treffen" (bug #16112,
 * live 5 Nov 2015: a player who is a tank or holds the Mark is no target). Owner, 22 Nov 2026: their
 * rule, as they know it from the game.
 */
function markTarget(world: World, boss: Unit): Unit | null {
  return nonTank(world, boss, (p) => p.role === "tank" || hasAura(p, S.markOfTheFallenChampion));
}

/**
 * Blood Nova's target (spell_deathbringer_blood_nova_targeting, l.1805–1858): the players sorted
 * farthest first; among those at least 12 yd from him, or at least the 4 farthest (10 in 25-player),
 * one at random.
 */
function novaTarget(world: World, boss: Unit): Unit | null {
  const list = units(world).sort((a, b) => dist(b.pos, boss.pos) - dist(a.pos, boss.pos) || a.id - b.id);
  let atRange = list.findIndex((p) => dist(p.pos, boss.pos) < 12);
  if (atRange < 0) atRange = list.length;
  const count = Math.max(atRange, Math.min(list.length, is25(world) ? 10 : 4)); // l.1820: 10 in 25-player
  return count ? list[range(world.rng, 0, count - 1)]! : null;
}

/**
 * The Blood Beasts: 72172 at his right and 72173 at his left, in 25-player also 72356 back left, 72357 back right and 72358 before him
 * (Spell.dbc, read 24 Dec 2026: SUMMON 28 of 38508 at EffectImplicitTargetA 49, 50, 43, 42, 47, radius 7; SpellImplicitTargetInfo::
 * CalcDirectionAngle SI l.95–121; the distance S l.1737–1739), in the order he casts them (l.518–522), rooted 1.5 s (Rising Gods: RISING_GODS.beastRoot), each at a random non-tank (JustSummoned l.421–428).
 * They are in his summons (l.461), so his death despawns them (his `died`).
 */
function summonBeasts(world: World, boss: Unit): void {
  emit(world, { e: "spell", unit: boss.id, spell: S.summonBloodBeast, target: null });
  const angles = [-Math.PI / 2, Math.PI / 2, ...(is25(world) ? [(3 * Math.PI) / 4, (-3 * Math.PI) / 4, 0] : [])];
  for (const [i, angle] of angles.entries()) {
    const at = offset(boss.pos, boss.facing + angle, 7);
    const beast = addUnit(world, {
      kind: "beast", name: "Blood Beast", level: 82, pos: at, z: floor(at.x, at.y, boss.z ?? SAURFANG.z), facing: boss.facing,
      combatReach: SAURFANG.beast.combatReach, runSpeed: SAURFANG.beast.runSpeed, maxHp: SAURFANG.beast.health[world.difficulty], summoner: boss.id,
      ai: { script: "beast", place: i + 1, rootedUntil: world.time + (risingGods(world) ? RISING_GODS.beastRoot : 1500) },
    });
    emit(world, { e: "spell", unit: beast.id, spell: S.bloodLinkBeast, target: beast.id }); // l.459
    addAura(world, beast, S.resistantSkin, Infinity, beast);
    for (const p of zoneUnits(world)) addThreat(beast, p, 0); // DoZoneInCombat (CAI l.142–158)
    const first = nonTank(world, boss);
    if (first) addThreat(beast, first, 1, ENGAGE); // [I] AttackStart's target a point ahead, so the list's ties do not pick another
  }
  emit(world, { e: "say", unit: boss.id, text: SAURFANG.texts.bloodBeasts });
}

/**
 * Heroic Scent of Blood (l.528–531): summons.DoAction(ACTION_GAIN_SCENT_OF_BLOOD) makes each of his summons cast 72769 on itself
 * (npc_icc_blood_beast DoAction, l.1924–1928; CastSpell(me, …, false), not triggered). Its effect 1 triggers 72771 on the Blood
 * Beasts within its radius, the caster among them (conditions SourceTypeOrReferenceId 13, entry 38508): +300 % physical damage done
 * (Spell.dbc 72771: SPELL_AURA_MOD_DAMAGE_PERCENT_DONE, misc 1, base points 299 + 1) and +50 % size, 10 s (beastsAI multiplies the
 * swing). A dead beast casts nothing (Spell::CheckCast, its caster dead), nor a stunned, confused or fleeing one (Spell::CheckCasterAuras,
 * Spell.cpp l.7185–7216: 72769 has none of SPELL_ATTR5_ALLOW_WHILE_STUNNED, _CONFUSED, _FLEEING). Not modelled: 72769's −80 % speed
 * on every enemy within 100 yd for 10 s (effect 0, SpellInfoCorrections.cpp l.2811–2830: radius 100 yd), as no module slows a player.
 */
function scentOfBlood(world: World, boss: Unit): void {
  for (const beast of inWorld(world)) {
    if (beast.kind !== "beast" || beast.summoner !== boss.id || !beast.alive || isControlled(beast)) continue;
    emit(world, { e: "spell", unit: beast.id, spell: S.scentOfBlood, target: beast.id });
    addAura(world, beast, S.scentOfBloodBuff, 10000, beast);
  }
}

/** The Blood Beasts past their root and whom each is after, for the bots' "flee" reaction: a hit of theirs gives him Blood Power. */
export function beastPursuits(world: World): { key: number; source: number; target: number }[] {
  return inWorld(world).filter((u) => u.kind === "beast" && u.alive && u.target !== null && !isControlled(u) && (u.ai as { rootedUntil?: number }).rootedUntil! <= world.time)
    .map((u) => ({ key: u.id, source: u.id, target: u.target! }));
}

function execute(world: World, boss: Unit, event: number): void {
  const ai = his(boss), t = world.time, rng = world.rng;
  switch (event) {
    case EVENT_SUMMON_BLOOD_BEAST: // l.517–527
      summonBeasts(world, boss);
      schedule(ai.timers, rng, t, EVENT_SUMMON_BLOOD_BEAST, 40000);
      if (isHeroic(world)) schedule(ai.timers, rng, t, EVENT_BLOOD_BEAST_SCENT_OF_BLOOD, 10000); // l.525–526
      break;
    case EVENT_BLOOD_BEAST_SCENT_OF_BLOOD: // l.528–531
      emit(world, { e: "say", unit: boss.id, text: SAURFANG.texts.scentOfBlood });
      scentOfBlood(world, boss);
      break;
    case EVENT_BLOOD_NOVA: { // l.488–493: a 1 s cast at its target
      const target = novaTarget(world, boss);
      if (target) startCast(world, boss, S.bloodNovaCast, 1000, target.id);
      if (risingGods(world)) schedule(ai.timers, rng, t, EVENT_BLOOD_NOVA, RISING_GODS.bloodNova);
      else schedule(ai.timers, rng, t, EVENT_BLOOD_NOVA, 20000, 25000);
      break;
    }
    case EVENT_RUNE_OF_BLOOD: { // l.494–497: on his victim
      const target = boss.target === null ? null : world.units[boss.target]!;
      if (target?.alive) {
        emit(world, { e: "spell", unit: boss.id, spell: S.runeOfBlood, target: target.id });
        addAura(world, target, S.runeOfBlood, 20000, boss);
        gainPower(world, boss, gains(world).runeOfBlood, target);
      }
      if (risingGods(world)) schedule(ai.timers, rng, t, EVENT_RUNE_OF_BLOOD, RISING_GODS.runeOfBlood);
      else schedule(ai.timers, rng, t, EVENT_RUNE_OF_BLOOD, 20000, 25000);
      break;
    }
    case EVENT_BOILING_BLOOD: { // l.498–501, spell_deathbringer_boiling_blood l.1871–1885: one in 10-player, three in 25, not his victim
      const pool = is25(world) ? units(world).filter((p) => p.id !== boss.target && boss.threat[p.id] !== undefined) : [];
      const targets = is25(world) ? shuffle(rng, pool).slice(0, 3) : [nonTank(world, boss, () => false, units)].filter((u): u is Unit => u !== null);
      for (const target of targets) {
        emit(world, { e: "spell", unit: boss.id, spell: S.boilingBlood, target: target.id });
        addAura(world, target, S.boilingBlood, 15000, boss);
        ai.boiling = ai.boiling.filter((b) => b.target !== target.id);
        ai.boiling.push({ target: target.id, next: t + 3000, until: t + 15000 });
      }
      if (risingGods(world)) schedule(ai.timers, rng, t, EVENT_BOILING_BLOOD, RISING_GODS.boilingBlood);
      else schedule(ai.timers, rng, t, EVENT_BOILING_BLOOD, 15000, 20000);
      break;
    }
    case EVENT_BERSERK: // l.502–505
      addAura(world, boss, S.berserk, 300000, boss);
      emit(world, { e: "say", unit: boss.id, text: SAURFANG.texts.berserk });
      break;
  }
}

/** A cast that went off: Blood Nova at its target, everyone within 12 yd of it hit; or the Mark on its target. */
function finishCast(world: World, boss: Unit, spell: number, targetId: number | null): void {
  const target = targetId === null ? null : world.units[targetId]!;
  if (!target?.alive) return;
  if (spell === S.bloodNovaCast) {
    emit(world, { e: "spell", unit: boss.id, spell: S.bloodNova, target: target.id });
    emit(world, { e: "spell", unit: target.id, spell: S.bloodNovaSplash, target: target.id });
    for (const p of units(world)) if (p !== target && dist(p.pos, target.pos) <= 10 + p.combatReach) emit(world, { e: "spell", unit: target.id, spell: S.bloodNovaSplash, target: p.id });
    const amount = his_(boss, roll(world, "bloodNova"));
    // Physical (SchoolMask 1): through each one's armour.
    for (const p of units(world)) if (dist(p.pos, target.pos) <= 12) hit(world, boss, p, S.bloodNova, throughArmor(p, boss.level, amount), gains(world).bloodNova);
  } else if (spell === S.markOfTheFallenChampion) {
    addAura(world, target, S.markOfTheFallenChampion, Infinity, boss);
    emit(world, { e: "say", unit: boss.id, text: SAURFANG.texts.mark });
  }
}

/**
 * One swing at his victim, rolled on the attack table against the victim's sheet (combat.ts strikeHit):
 * a landed swing deals his weapon damage (raised by Blood Power) through armour, gives no Blood Power
 * (Blood Link wants a spell), and on a runed victim procs the Rune's leech unless the swing was nullified
 * (creature.ts procsOnDoneHit: missed, dodged, parried or wholly blocked). Every swing, landed or not,
 * deals the Mark's damage to every marked player (Rising Gods #17939, after official logs: also when the
 * swing is dodged, parried, blocked or misses; AzerothCore's spell_proc 72256 would want a landed hit).
 */
function swing(world: World, boss: Unit, target: Unit): void {
  if (target.alive) {
    const weapon = rollWeapon(world.rng, { base: 177.074, attackPower: creatureAttackPower(boss, 805), damageModifier: damageModifier(world), attackTime: SAURFANG.attackTime });
    const struck = strikeHit(world, boss, target, his_(boss, weapon));
    // Rune of Blood S 72408 on him (cast in Reset, l.360): SPELL_AURA_PROC_TRIGGER_SPELL 72409 on his auto attacks (Spell.dbc procFlags
    // 0x4 PROC_FLAG_DONE_MELEE_AUTO_ATTACK, procChance 100; no spell_proc row: the default hit mask, procsOnDoneHit); 72409 needs 72410 on
    // its target (Spell.dbc TargetAuraSpell 72410). So one leech for each of his swings that lands on the runed victim.
    if (procsOnDoneHit(struck) && hasAura(target, S.runeOfBlood) && target.alive) {
      // 72409: physical health leech 5100–6900 (Blood Power raises it, AzerothCore: no attribute against
      // caster modifiers). Not through armour:
      // spell_custom_attr SPELL_ATTR0_CU_IGNORE_ARMOR for 72409 and its difficulties (updates/db_world/
      // 2026_07_25_06.sql l.37–40; Unit::IsDamageReducedByArmor, Unit.cpp l.2218); Rising Gods agrees (raw median
      // 6358, up to 11309 with Blood Power).
      const amount = his_(boss, roll(world, "runeLeech")), from = world.events.length;
      emit(world, { e: "spell", unit: boss.id, spell: S.runeLeech, target: target.id });
      hit(world, boss, target, S.runeLeech, amount, gains(world).runeLeech);
      // The heal (Spell::DoSpellHitOnUnit's health leech, Spell.cpp l.2925–2945): what the victim lost after its taken modifiers and
      // absorbs, capped at its health (GetHealthGain, U l.10815–10840: the damage event's amount), times EffectMultipleValue: 10 in
      // normal (72409, 72447), 20 in heroic (72448, 72449; SpellDifficulty.dbc), truncated; none when he is dead.
      const dealt = world.events.slice(from).find((e) => e.e === "damage" && e.spell === S.runeLeech && e.unit === target.id);
      const lost = dealt?.e === "damage" ? dealt.amount : 0;
      if (lost > 0 && boss.alive) heal(world, boss, boss, S.runeLeech, Math.trunc(lost * (isHeroic(world) ? 20 : 10)));
    }
  }
  // 72256 on him procs 72255: 4275–4725 physical, not through armour (spell_custom_attr SPELL_ATTR0_CU_IGNORE_ARMOR
  // for 72255 and 72444–72446, base/db_world/spell_custom_attr.sql l.435 and l.439–441; Rising Gods 10N: up to
  // 4720, median 4381). Raised by Blood Power and Berserk only
  // in heroic (72445, 72446): Rising Gods #17848 and #9029 (the official log's Mark ticks did not grow;
  // AzerothCore would raise them). No Blood Power for it (l.1714, its icon 2731).
  const marked = players(world).filter((p) => hasAura(p, S.markOfTheFallenChampion));
  if (marked.length) emit(world, { e: "spell", unit: boss.id, spell: S.markDamage, target: null });
  for (const p of marked) {
    const amount = roll(world, "markDamage");
    dealDamage(world, boss, p, S.markDamage, isHeroic(world) ? his_(boss, amount) : amount);
  }
}

/**
 * His JustDied (boss_deathbringer_saurfang.cpp l.402–412): BossAI::_JustDied first (l.404), whose SummonList::DespawnAll
 * (ScriptedCreature.cpp l.672) despawns the Blood Beasts, alive or corpses (JustSummoned l.461); then his yell (l.407).
 * Not built: the achievement cast and the Mark's removal from the players (l.405–409); his father's coming is scene.ts outro.
 */
export function died(world: World, unit: Unit): void {
  if (unit.kind !== "boss" || unit.ai.script !== "saurfang") return;
  despawnSummons(world, unit);
  emit(world, { e: "say", unit: unit.id, text: SAURFANG.texts.death });
}

/** His AI (UpdateAI, l.442–508), Boiling Blood's ticks, the Mark at 100 Blood Power, and a marked death's heal. */
export const saurfangAI: System = (world) => {
  for (const boss of inWorld(world)) {
    if (boss.kind !== "boss" || boss.ai.script !== "saurfang") continue;
    const ai = his(boss);
    if (!boss.alive) continue;
    if (ai.bloodArrives.some((at) => world.time >= at)) {
      ai.bloodArrives = ai.bloodArrives.filter((at) => world.time < at);
      emit(world, { e: "spell", unit: boss.id, spell: S.bloodLinkPower, target: boss.id });
    }
    if (!ai.engaged) {
      if (!world.run || world.run.counting) continue;
      const attacker = victim(world, boss);
      const near = units(world).find((p) => dist(p.pos, boss.pos) <= aggroRange(boss, p));
      const by = attacker !== null ? world.units[attacker]! : near;
      if (!by) continue;
      engage(world, boss, by);
    }
    // A marked player's death heals him 5 % (72293 procs 72260, effect 136 heal percent).
    for (const u of world.units) {
      if (u.kind !== "player" || u.alive || !hasAura(u, S.markOfTheFallenChampion) || ai.healedFor.includes(u.id)) continue;
      ai.healedFor.push(u.id);
      heal(world, boss, boss, 72260, boss.maxHp * 0.05);
    }
    for (const b of ai.boiling) {
      if (world.time < b.next || b.next > b.until) continue;
      b.next += 3000;
      const target = world.units[b.target]!;
      // Physical, no bleed (Spell.dbc 72385 SchoolMask 1, no mechanic): through armour; 1 Blood Power.
      if (target.alive) hit(world, boss, target, S.boilingBlood, throughArmor(target, boss.level, his_(boss, 5000)), gains(world).boilingBlood);
    }
    ai.boiling = ai.boiling.filter((b) => b.until > world.time);
    const victimId = updateVictim(world, boss, false);
    if (victimId === null) continue;
    const done = endCast(world, boss);
    if (done) finishCast(world, boss, done.spell, done.target);
    // The Mark: at full Blood Power (the aura's periodic tick, l.1700–1706), a 1.5 s cast on a random
    // player who is no tank and not marked yet (markTarget); his Blood Power goes to 0 (l.545–556).
    if (!boss.cast && (boss.power ?? 0) >= SAURFANG.maxPower) {
      const target = markTarget(world, boss);
      if (target) {
        ai.marks++;
        boss.power = 0;
        startCast(world, boss, S.markOfTheFallenChampion, 1500, target.id);
      }
    }
    if (!boss.cast) {
      const event = due(ai.timers, world.time);
      if (event !== null) execute(world, boss, event);
    }
    if (boss.cast) continue;
    const target = world.units[victimId]!;
    const interval = SAURFANG.attackTime / (hasAura(boss, S.frenzy) ? 1.3 : 1) / (hasAura(boss, S.berserk) ? 2.5 : 1);
    if (melee(world, boss, target, interval)) swing(world, boss, target);
  }
};

/**
 * The Blood Beasts (npc_icc_blood_beast, l.1909–1950): rooted 1.5 s (Rising Gods 2.75 s), then they chase and swing on the
 * attack table (combat.ts strikeHit), and each hit not nullified gives him 3 Blood Power (Rising Gods' heroic 6): 72176's proc
 * (spell_proc HitMask 0: the default, creature.ts procsOnDoneHit) wants a hit that was not missed, dodged, parried or wholly blocked; a wholly
 * absorbed one counts (PROC_HIT_ABSORB). Their weapon takes beastModifier; heroic Scent of Blood's 72771 makes a swing four times
 * as hard (scentOfBlood).
 */
export const beastsAI: System = (world) => {
  const boss = inWorld(world).find((u) => u.kind === "boss" && u.ai.script === "saurfang");
  for (const unit of inWorld(world)) {
    if (unit.kind !== "beast") continue;
    const ai = unit.ai as { rootedUntil: number; diedAt?: number };
    if (!unit.alive) {
      ai.diedAt ??= world.time;
      if (world.time >= ai.diedAt + 10000) despawn(world, unit); // [I] a corpse's few seconds
      continue;
    }
    if (world.time < ai.rootedUntil) continue;
    const victimId = updateVictim(world, unit, false);
    if (victimId === null) continue;
    const target = world.units[victimId]!;
    if (melee(world, unit, target, SAURFANG.beast.attackTime)) {
      const weapon = rollWeapon(world.rng, { ...SAURFANG.beast.weapon, attackPower: creatureAttackPower(unit, SAURFANG.beast.weapon.attackPower), damageModifier: beastModifier(world) });
      // 72771: MeleeDamageBonusDone's MOD_DAMAGE_PERCENT_DONE for the physical school, before armour (CalculateMeleeDamage U l.1752–1781).
      const struck = strikeHit(world, unit, target, weapon * (hasAura(unit, S.scentOfBloodBuff) ? 4 : 1));
      if (boss?.alive && procsOnDoneHit(struck)) gainPower(world, boss, gains(world).beast, target);
    }
  }
};

/** His DamageTaken (l.410–418): Frenzy once his health is at 31 % or below. */
export function damageTaken(world: World, _source: Unit, unit: Unit, amount: number): number {
  if (unit.kind !== "boss" || unit.ai.script !== "saurfang") return amount;
  const ai = his(unit);
  if (!ai.frenzied && (unit.hp - amount) / unit.maxHp <= 0.31) {
    ai.frenzied = true;
    addAura(world, unit, S.frenzy, Infinity, unit);
    emit(world, { e: "say", unit: unit.id, text: SAURFANG.texts.frenzy });
  }
  return amount;
}
