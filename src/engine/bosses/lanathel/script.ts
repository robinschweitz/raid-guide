// Blood-Queen Lana'thel, ported from AzerothCore's script
// (.pb-build/src/server/scripts/Northrend/IcecrownCitadel/boss_blood_queen_lana_thel.cpp, "l." below) with the spell data from
// Spell.dbc and SpellDifficulty.dbc. Minchar's quest (Blood Quickening, Blood Infusion) is left out. Figures marked [I] are inferred.

import type { Link } from "../../boss.ts";
import { addUnit, emit, inWorld, type System } from "../../world.ts";
import type { Aura, Unit, World } from "../../types.ts";
import { is25, isHeroic } from "../../types.ts";
import { cancel, due, schedule, type Timer } from "../../timers.ts";
import { pick, range, shuffle, unitRng } from "../../rng.ts";
import { angleTo, dist, type Vec } from "../../geometry.ts";
import { addAura, addThreat, aggroRange, applyDamage, dealDamage, ENGAGE, hasAura, heal, isUnattackable, removeAura, removeAuraEntry, strike, strikeHit, throughArmor, victim } from "../../combat.ts";
import { creatureAttackPower, melee, rollWeapon, updateVictim } from "../../creature.ts";
import { movePoint, stopMoving } from "../../movement.ts";
import { raidUnits, zoneUnits } from "../../pet.ts";
import type { DamageExtra } from "../../combat.ts";
import { castHooks, takenHooks } from "../../spells/hooks.ts";
import { spellInfo } from "../../spells/data.ts";
import { isImmuneToSpell, mechanicWard } from "../../spells/immunity.ts";
import { ground } from "./ground.ts";
import { meleeModifier } from "../risingGodsMelee.ts";

export const LANATHEL = {
  entry: 37955,
  level: 83,
  /** creature_model_info 31165: CombatReach 7.2. */
  combatReach: 7.2,
  /** creature_classlevelstats level 83 class 2 basehp2 13945 × HealthModifier of 37955, 38434, 38435, 38436. */
  health: { "10n": 13945 * 1015, "25n": 13945 * 4261, "10h": Math.ceil(13945 * 1355.3), "25h": 13945 * 5113 },
  /** 7 yd/s × speed_run 1.42857. */
  runSpeed: 7 * 1.42857,
  /** BaseAttackTime 0: ObjectMgr::CheckCreatureTemplate's 2000 (Rising Gods: 2.4 s under the raid's 20 % slower attacks). */
  attackTime: 2000,
  /** creature_classlevelstats level 83 class 2: damage_exp2, attackpower; DamageModifier of the four entries. */
  weapon: { base: 177.438, attackPower: 783 },
  damageModifier: { "10n": 80, "25n": 158.7, "10h": 105.5, "25h": 211.6 },
  home: { x: 4624.88, y: 2768.31 } as Vec,
  z: 402.19,
  facing: 3.05433,
  /** centerPos and airPos (l.108–109); takeoff and landing at 0.642857 × 7 yd/s. */
  centre: { x: 4595.7090, y: 2769.4190 } as Vec, centreZ: 400.6368, airZ: 422.3893, flight: 0.642857 * 7,
  spells: {
    shroud: 70985,              // Shroud of Sorrow: shadow to every player within 40 yd each 2 s (70986 on her)
    berserk: 26662,
    bite: 71726,                // hers, once: it makes the first vampire
    vampiricBite: 70946,        // a vampire's
    essence: 70867,             // the bitten's Essence of the Blood Queen: +100 % damage, heals him by 10 % of it, no threat
    essenceBiter: 70879,        // the same on who has bitten
    essenceHeal: 70872,
    bloodthirst: 70877,         // Frenzied Bloodthirst, 15 s (71474 with 25 players: 10 s): bite someone
    frenzy: 70923,              // Uncontrollable Frenzy: hers for good
    bloodthirstVisual: 71949,   // her own red glow while she fights (l.213)
    mirrorVisual: 71510,        // on the tank whose blood is mirrored (l.400)
    bloodMirror: 70838,         // the mark on whoever stands nearest to the tank
    bloodMirrorDamage: 70821,   // on the tank: what he takes, the other takes too
    deliriousSlash: 71623,      // half (heroic: three quarters) of a weapon hit and a bleed
    pact: 71340,                // Pact of the Darkfallen: its bearers hurt all near them until they stand together
    pactDamage: 71341,
    swarmingShadows: 71264,     // 2 s on a player, then
    swarmingMark: 72985,        // what marks him meanwhile (71264's trigger)
    swarmingTrail: 71265,       // 6 s: a burning patch where he is, each half second
    swarmingLaid: 71266,        // his own cast that leaves a patch
    pactPulse: 71390,           // the pact's tick from each bearer to the others
    swarmingPatch: 71268,
    twilightBolt: 71818,
    twilightSplash: 71447,      // 6 yd around whom a bolt hits
    inciteTerror: 73070,        // 4 s of fear on everyone, then she takes off
    bloodboltWhirl: 71772,      // in the air: a bolt at everyone
    whirlBolt: 71446,
  },
  /** creature_text groups (l.30–43): SAY_AGGRO … SAY_DEATH. */
  texts: { aggro: 0, bite: 1, mindControl: 2, bloodthirst: 3, shadowsEmote: 4, shadows: 5, pact: 6, air: 7, kill: 8, berserkEmote: 10, death: 11, berserk: 12 },
  shroudRadius: 40, mirrorRange: 39, slashRange: 10, pactRadius: 10, pactTogether: 5, patchRadius: 4, splashRadius: 6,
  /** Vampiric Bite's range, 5 yd between the hitboxes. */
  biteRange: 5,
  bloodthirst: { 10: 15000, 25: 10000 }, essence: { 10: 75000, 25: 60000 },
  patchLife: 90000,
} as const;

const S = LANATHEL.spells;

// Her events (l.83–97).
export const EVENT_BERSERK = 1, EVENT_VAMPIRIC_BITE = 2, EVENT_BLOOD_MIRROR = 3, EVENT_DELIRIOUS_SLASH = 4, EVENT_PACT = 5, EVENT_SWARMING_SHADOWS = 6,
  EVENT_TWILIGHT_BLOODBOLT = 7, EVENT_AIR_PHASE = 8, EVENT_AIR_START_FLYING = 9, EVENT_AIR_FLY_DOWN = 10, EVENT_WHIRL = 11;
/** The events that wait while she is in the air. */
const GROUNDED = [EVENT_DELIRIOUS_SLASH, EVENT_PACT, EVENT_SWARMING_SHADOWS, EVENT_TWILIGHT_BLOODBOLT];

/**
 * Rising Gods (World.profile "rising-gods"), from 12 kills on uwu-logs of December 2026 (tests/fixtures/uwu/blood-queen-lanathel), the same in
 * all four modes unless named:
 * - Delirious Slash at 21.3–22.1 s, then every 20.1–22 s, on the other tank (AzerothCore 10–12, 20–24 s);
 * - the Pact at 16.4–24.9 s, then 30–35 s apart; Swarming Shadows at 28.9–31.9 s, then 30–34 s apart (AzerothCore 20, 30 and 30, 30 s);
 * - Twilight Bloodbolts at 18.8–20.2 s, then 10–15 s apart, two at a time in every mode (AzerothCore: four with 25 players);
 * - her flight holds these timers up for as long as it takes (the gap over it is 53–57 s for the Pact and the shadows, 33–36 s for the bolts);
 *   AzerothCore sets the Pact to 5 s and the shadows to 20 s after the landing instead;
 * - the fear at 125.8–126.6 s (10 players) and 128.4–129.7 s (25), then with 25 players 100.2 s after the first; the first whirl bolts land
 *   10.8–11.1 s after the fear, her next swing 21.3–22.2 s after it;
 * - the bleed's ticks 1400–2200 in every mode, the Pact's about 1750 with 10 players and 700 with 25, each half second and not growing.
 */
export const RISING_GODS = {
  firstSlash: [20800, 21600], slash: [20300, 21600],
  firstPact: [16000, 24500], pact: [30000, 34000],
  firstShadows: [28500, 31500], shadows: [30000, 34000],
  firstBolt: [18000, 19500], bolt: [10000, 15000], bolts: 2,
  whirlDelay: 1000,
  bleed: [1400, 2200], pactDamage: { 10: 1750, 25: 700 },
} as const;

/** The spells' rolls by difficulty (Spell.dbc base points and dice of each SpellDifficulty.dbc variant). The stream names the 10-normal ids. */
export const ROLLS = {
  shroud: { "10n": [4000, 4000], "25n": [4500, 4500], "10h": [4500, 4500], "25h": [4500, 4500] },
  bite: { "10n": [8325, 9675], "25n": [8325, 9675], "10h": [10175, 11825], "25h": [10175, 11825] },
  bleed: { "10n": [4500, 5500], "25n": [5250, 6750], "10h": [6125, 7875], "25h": [7000, 9000] },
  twilightBolt: { "10n": [9250, 10750], "25n": [9250, 10750], "10h": [11250, 13750], "25h": [11250, 13750] },
  twilightSplash: { "10n": [8075, 8925], "25n": [8075, 8925], "10h": [11875, 13125], "25h": [11875, 13125] },
  whirlBolt: { "10n": [9250, 10750], "25n": [12025, 13975], "10h": [14250, 15750], "25h": [16150, 17850] },
  patch: { "10n": [2925, 3075], "25n": [3900, 4100], "10h": [4875, 5125], "25h": [5850, 6150] },
} as const satisfies Record<string, Record<World["difficulty"], readonly [number, number]>>;

function roll(world: World, spell: keyof typeof ROLLS): number {
  const [low, high] = ROLLS[spell][world.difficulty];
  return range(world.rng, low, high);
}

interface HerState {
  script: "lanathel";
  engaged: boolean;
  timers: Timer[];
  nextShroud: number;
  /** Every player who is or was a vampire (_vampires). */
  vampires: number[];
  /** Blood Mirror's two (_tankGUID, _offtankGUID). */
  mirror: { tank: number; other: number } | null;
  bleed: { target: number; amount: number; next: number; left: number } | null;
  /** The Pact's bearers and its ticks so far. */
  pact: { bearers: number[]; since: number; next: number; ticks: number } | null;
  /** Swarming Shadows on its way or on its bearer: its first patch, then one each half second. */
  swarm: { target: number; hits: number; next: number; left: number } | null;
  patches: { id: number; x: number; y: number; from: number; until: number; next: number }[];
  laid: number;
  /** Bolts on their way. */
  bolts: { target: number; at: number; whirl: boolean }[];
  /** Her flight: she walks to the middle, rises, is up, lands. */
  air: "walk" | "terror" | "rise" | "up" | "land" | null;
  airSince: number;
  /** The whirl's waves left and whom it has hit (_bloodboltedPlayers). */
  whirl: { next: number; left: number; hit: number[] } | null;
}

const her = (boss: Unit): HerState => boss.ai as unknown as HerState;
const risingGods = (world: World): boolean => world.profile === "rising-gods";
const queen = (world: World): Unit | undefined => inWorld(world).find((u) => u.kind === "boss" && u.ai.script === "lanathel");
const size = (world: World): 10 | 25 => (is25(world) ? 25 : 10);
const lost = (u: Unit): boolean => hasAura(u, S.frenzy);
/** Whom her spells reach: the living, attackable players who are not hers. */
const players = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "player" && u.alive && !isUnattackable(u) && !lost(u));
const between = (a: Unit, b: Unit): number => Math.max(0, dist(a.pos, b.pos) - a.combatReach - b.combatReach);
const floor = (p: Vec): number => ground(p.x, p.y, LANATHEL.z) ?? LANATHEL.centreZ;

export const isVampire = (u: Unit): boolean => hasAura(u, S.essence) || hasAura(u, S.essenceBiter);
export const thirsts = (u: Unit): boolean => hasAura(u, S.bloodthirst);

export function spawnLanathel(world: World, at: Vec = LANATHEL.home, facing: number = LANATHEL.facing): Unit {
  return addUnit(world, {
    kind: "boss", name: "Blood-Queen Lana'thel", level: LANATHEL.level, pos: at, z: floor(at), facing,
    combatReach: LANATHEL.combatReach, runSpeed: LANATHEL.runSpeed, maxHp: LANATHEL.health[world.difficulty],
    ai: {
      script: "lanathel", engaged: false, timers: [], nextShroud: 0, vampires: [], mirror: null, bleed: null, pact: null, swarm: null, patches: [], laid: 0, bolts: [],
      air: null, airSince: 0, whirl: null,
    } satisfies HerState as unknown as Record<string, unknown>,
  });
}

/** JustEngagedWith (l.196–232) and Reset's schedule (l.160–170). */
export function engage(world: World, boss: Unit, by: Unit): void {
  const ai = her(boss);
  if (ai.engaged) return;
  ai.engaged = true;
  world.combatStart = world.time;
  addThreat(boss, by, 1, ENGAGE);
  for (const p of zoneUnits(world)) addThreat(boss, p, 0); // DoZoneInCombat
  addAura(world, boss, S.bloodthirstVisual, Infinity, boss);
  const t = world.time, rng = world.rng, rg = risingGods(world), at = (id: number, ms: readonly [number, number]) => schedule(ai.timers, rng, t, id, ms[0], ms[1]);
  schedule(ai.timers, rng, t, EVENT_BERSERK, 330000);
  schedule(ai.timers, rng, t, EVENT_VAMPIRIC_BITE, 15000);
  schedule(ai.timers, rng, t, EVENT_BLOOD_MIRROR, 2500);
  at(EVENT_DELIRIOUS_SLASH, rg ? RISING_GODS.firstSlash : [10000, 12000]);
  at(EVENT_PACT, rg ? RISING_GODS.firstPact : [20000, 20000]);
  at(EVENT_SWARMING_SHADOWS, rg ? RISING_GODS.firstShadows : [30000, 30000]);
  at(EVENT_TWILIGHT_BLOODBOLT, rg ? RISING_GODS.firstBolt : [15000, 25000]);
  schedule(ai.timers, rng, t, EVENT_AIR_PHASE, is25(world) ? 127000 : 124000);
  ai.nextShroud = t + 2000;
  emit(world, { e: "combat", on: true });
  emit(world, { e: "say", unit: boss.id, text: LANATHEL.texts.aggro });
  boss.swingAt = t;
}

// ---- The vampires ----

/** An essence on a new vampire or on who has bitten: 75 s (60 s with 25 players), no threat of his meanwhile (70871, linked to it). */
function essence(world: World, boss: Unit, unit: Unit, spell: number): void {
  addAura(world, unit, spell, LANATHEL.essence[size(world)], boss);
  unit.auras.find((a) => a.spell === spell)!.threat = -100;
  const ai = her(boss);
  if (!ai.vampires.includes(unit.id)) ai.vampires.push(unit.id);
}

/** Whom this vampire may bite (spell_blood_queen_vampiric_bite's CheckCast): a living player who neither is nor was one. */
export const bitable = (world: World, biter: Unit, target: Unit): boolean =>
  target !== biter && target.kind === "player" && target.alive && !isUnattackable(target) && !lost(target) && !(queen(world) && her(queen(world)!).vampires.includes(target.id));

export const inBiteRange = (biter: Unit, target: Unit): boolean => between(biter, target) <= LANATHEL.biteRange;

/**
 * Vampiric Bite 70946 by a player under Frenzied Bloodthirst: false when it cannot be done. The bitten takes the bite's damage and the essence, the
 * biter's thirst ends and his essence begins anew. [I] The damage counts as the queen's: a player's own harm to another is not built.
 */
export function bite(world: World, biter: Unit, target: Unit): boolean {
  const boss = queen(world);
  if (!boss?.alive || !biter.alive || !thirsts(biter) || !bitable(world, biter, target) || !inBiteRange(biter, target)) return false;
  emit(world, { e: "spell", unit: biter.id, spell: S.vampiricBite, target: target.id });
  emit(world, { e: "spell", unit: biter.id, spell: S.essence, target: target.id });
  removeAura(world, biter, S.bloodthirst);
  essence(world, boss, biter, S.essenceBiter);
  dealDamage(world, boss, target, S.vampiricBite, throughArmor(target, biter.level, roll(world, "bite"))); // physical; the logs: plate 3500–4000, a mage 7500–7900
  if (target.alive) essence(world, boss, target, S.essence);
  else her(boss).vampires.push(target.id);
  return true;
}

/** The essences that run out turn to thirst, an unquenched thirst to her frenzy (l.640–700: the auras' AfterRemove at AURA_REMOVE_BY_EXPIRE). */
export function auraEnds(world: World, boss: Unit): void {
  const ending = (u: Unit, spell: number): Aura | undefined => u.auras.find((a) => a.spell === spell && a.until <= world.time);
  for (const u of players(world)) {
    const spent = ending(u, S.essence) ?? ending(u, S.essenceBiter);
    if (spent) {
      removeAuraEntry(world, u, spent, "expire");
      addAura(world, u, S.bloodthirst, LANATHEL.bloodthirst[size(world)], boss);
      emit(world, { e: "say", unit: boss.id, text: LANATHEL.texts.bloodthirst });
      continue;
    }
    const thirst = ending(u, S.bloodthirst);
    if (!thirst) continue;
    removeAuraEntry(world, u, thirst, "expire");
    frenzy(world, boss, u);
  }
}

/**
 * Uncontrollable Frenzy 70923: hers until he dies. Its linked 70924 gives +300 % health (73015 with 25 players +900 %). [I] Its +1000 % healing done is
 * left out.
 */
function frenzy(world: World, boss: Unit, unit: Unit): void {
  const applyAura = castHooks.applyAura;
  if (!applyAura) throw new Error("Uncontrollable Frenzy: spells/auras.ts is not loaded (castHooks.applyAura)");
  emit(world, { e: "spell", unit: boss.id, spell: S.frenzy, target: unit.id });
  emit(world, { e: "say", unit: boss.id, text: LANATHEL.texts.mindControl });
  const aura = applyAura(world, boss, unit, spellInfo(S.frenzy), world.time, unitRng(world, boss));
  const more = unit.maxHp * (is25(world) ? 9 : 3);
  aura.health = more;
  unit.maxHp += more;
  unit.hp += more;
}

/** A vampire's damage: +100 % (70867 effect 1), an unbound one's too (70923 effect 1). */
export const done = (unit: Unit): number => (isVampire(unit) || lost(unit) ? 2 : 1);

/**
 * What lands on a unit (Unit::DealDamage): the Blood Mirror gives the same to the other one, after his own absorbs alone (U l.1071–1111,
 * SPELL_AURA_SHARE_DAMAGE_PCT; in the logs a tick of 70821), and a vampire's damage heals him by a tenth (70871 effect 1).
 */
export function damageLands(world: World, source: Unit, unit: Unit, amount: number, _extra: DamageExtra, spell: number): number {
  const boss = queen(world);
  if (!boss || amount <= 0) return amount;
  const mirror = her(boss).mirror;
  if (mirror && unit.id === mirror.tank && spell !== S.bloodMirrorDamage && hasAura(unit, S.bloodMirrorDamage)) {
    const other = world.units[mirror.other];
    if (other?.alive && !isUnattackable(other)) {
      if (takenHooks.immuneOutside?.(world, boss, other, S.bloodMirrorDamage, true)) emit(world, { e: "miss", source: boss.id, unit: other.id, spell: S.bloodMirrorDamage, outcome: "immune" });
      else {
        const taken = takenHooks.modelAbsorb?.(world, boss, other, Math.round(amount), 32, S.bloodMirrorDamage, world.time) ?? { damage: amount, absorbed: 0 };
        applyDamage(world, boss, other, S.bloodMirrorDamage, taken.damage, { tick: true, ...(taken.absorbed ? { absorbed: taken.absorbed } : {}) });
      }
    }
  }
  if (source !== unit && source.kind === "player" && source.alive && isVampire(source)) heal(world, source, source, S.essenceHeal, amount * 0.1);
  return amount;
}

// ---- Her spells ----

/** Players who are neither her victim, nor his mirror, nor bear the Pact (the filters of l.443–520). */
const others = (world: World, boss: Unit, bearersToo = false): Unit[] => {
  const ai = her(boss);
  return players(world).filter((p) => p.id !== boss.target && p.id !== ai.mirror?.other && (bearersToo || !hasAura(p, S.pact)));
};

/** EVENT_BLOOD_MIRROR (l.360–415): the victim and whoever stands nearest to him, looked at each 2.5 s. */
function mirror(world: World, boss: Unit): void {
  const ai = her(boss), tank = boss.target === null ? undefined : world.units[boss.target];
  if (!tank?.alive || tank.kind !== "player") return;
  const other = inWorld(world).filter((u) => u.kind === "player" && u.alive && u !== tank && !lost(u)).sort((a, b) => dist(a.pos, tank.pos) - dist(b.pos, tank.pos) || a.id - b.id)[0];
  if (!other || (ai.mirror?.tank === tank.id && ai.mirror.other === other.id)) return;
  unmirror(world, boss);
  if (between(other, tank) > LANATHEL.mirrorRange || between(boss, tank) > LANATHEL.mirrorRange) return;
  ai.mirror = { tank: tank.id, other: other.id };
  addAura(world, tank, S.bloodMirrorDamage, Infinity, other);
  addAura(world, other, S.bloodMirror, Infinity, tank);
  addAura(world, tank, S.mirrorVisual, Infinity, boss);
}

function unmirror(world: World, boss: Unit): void {
  const ai = her(boss);
  if (!ai.mirror) return;
  removeAura(world, world.units[ai.mirror.tank]!, S.bloodMirrorDamage);
  removeAura(world, world.units[ai.mirror.tank]!, S.mirrorVisual);
  removeAura(world, world.units[ai.mirror.other]!, S.bloodMirror);
  ai.mirror = null;
}

/** Delirious Slash 71623: 50 % of a weapon hit (heroic 75 %), then a bleed: 5 ticks, one each 3 s. */
function slash(world: World, boss: Unit, target: Unit): void {
  emit(world, { e: "spell", unit: boss.id, spell: S.deliriousSlash, target: target.id });
  const outcome = strike(world, boss, target, weapon(world, boss) * (isHeroic(world) ? 0.75 : 0.5), S.deliriousSlash);
  if (!target.alive || outcome === "miss" || outcome === "dodge" || outcome === "parry") return;
  addAura(world, target, S.deliriousSlash, 15000, boss);
  const amount = risingGods(world) ? range(world.rng, RISING_GODS.bleed[0], RISING_GODS.bleed[1]) : roll(world, "bleed");
  her(boss).bleed = { target: target.id, amount, next: world.time + 3000, left: 5 };
}

const weapon = (world: World, boss: Unit): number => rollWeapon(world.rng, {
  base: LANATHEL.weapon.base, attackPower: creatureAttackPower(boss, LANATHEL.weapon.attackPower),
  damageModifier: meleeModifier(world, "lanathel", LANATHEL.damageModifier), attackTime: LANATHEL.attackTime,
}) * (hasAura(boss, S.berserk) ? 6 : 1);

/** The bolts fly at 15 yd/s, the whirl's at 40 (Spell.dbc Speed). */
function bolt(world: World, boss: Unit, target: Unit, whirl: boolean): void {
  emit(world, { e: "spell", unit: boss.id, spell: whirl ? S.whirlBolt : S.twilightBolt, target: target.id });
  const way = Math.hypot(dist(boss.pos, target.pos), (boss.z ?? 0) - (target.z ?? 0));
  her(boss).bolts.push({ target: target.id, at: world.time + (way / (whirl ? 40 : 15)) * 1000, whirl });
}

function execute(world: World, boss: Unit, event: number): void {
  const ai = her(boss), t = world.time, rng = world.rng, rg = risingGods(world);
  const again = (id: number, own: readonly [number, number], core: readonly [number, number]) => schedule(ai.timers, rng, t, id, ...(rg ? own : core));
  if (ai.air && GROUNDED.includes(event)) { schedule(ai.timers, rng, t, event, 5000); return; } // REACT_PASSIVE: again in 5 s
  switch (event) {
    case EVENT_BERSERK:
      addAura(world, boss, S.berserk, Infinity, boss);
      emit(world, { e: "say", unit: boss.id, text: LANATHEL.texts.berserkEmote });
      emit(world, { e: "say", unit: boss.id, text: LANATHEL.texts.berserk });
      break;
    case EVENT_VAMPIRIC_BITE: { // l.343–357: the highest on her list but her victim and his mirror
      const target = others(world, boss, true).sort((a, b) => (boss.threat[b.id] ?? 0) - (boss.threat[a.id] ?? 0) || a.id - b.id)[0];
      if (!target) break;
      emit(world, { e: "spell", unit: boss.id, spell: S.bite, target: target.id });
      emit(world, { e: "say", unit: boss.id, text: LANATHEL.texts.bite });
      dealDamage(world, boss, target, S.bite, throughArmor(target, boss.level, roll(world, "bite")));
      if (target.alive) essence(world, boss, target, S.essence);
      break;
    }
    case EVENT_BLOOD_MIRROR:
      mirror(world, boss);
      schedule(ai.timers, rng, t, EVENT_BLOOD_MIRROR, 2500);
      break;
    case EVENT_DELIRIOUS_SLASH: { // l.416–440
      const near = (id: number | null | undefined) => { const u = id == null ? undefined : world.units[id]; return u?.alive && between(u, boss) < LANATHEL.slashRange ? u : undefined; };
      const target = near(ai.mirror?.other) ?? near(boss.target);
      if (!target) { schedule(ai.timers, rng, t, EVENT_DELIRIOUS_SLASH, 5000); break; }
      slash(world, boss, target);
      again(EVENT_DELIRIOUS_SLASH, RISING_GODS.slash, [20000, 24000]);
      break;
    }
    case EVENT_PACT: { // l.441–468: two (three of 25) players
      const bearers = shuffle(rng, others(world, boss, true).filter((p) => between(p, boss) < 100)).slice(0, is25(world) ? 3 : 2);
      if (bearers.length < 2) { schedule(ai.timers, rng, t, EVENT_PACT, 5000); break; }
      emit(world, { e: "say", unit: boss.id, text: LANATHEL.texts.pact });
      emit(world, { e: "spell", unit: boss.id, spell: S.pact, target: bearers[0]!.id });
      for (const p of bearers) addAura(world, p, S.pact, 28000, boss);
      ai.pact = { bearers: bearers.map((p) => p.id), since: t, next: t + 500, ticks: 0 };
      again(EVENT_PACT, RISING_GODS.pact, [30000, 30000]);
      break;
    }
    case EVENT_SWARMING_SHADOWS: { // l.469–496
      const pool = others(world, boss);
      if (pool.length) {
        const target = pick(rng, pool);
        emit(world, { e: "say", unit: boss.id, text: LANATHEL.texts.shadowsEmote });
        emit(world, { e: "say", unit: boss.id, text: LANATHEL.texts.shadows });
        emit(world, { e: "spell", unit: boss.id, spell: S.swarmingShadows, target: target.id });
        const lands = t + (dist(boss.pos, target.pos) / 20) * 1000; // Speed 20
        ai.swarm = { target: target.id, hits: lands, next: lands + 2500, left: 12 };
      }
      again(EVENT_SWARMING_SHADOWS, RISING_GODS.shadows, [30000, 30000]);
      break;
    }
    case EVENT_TWILIGHT_BLOODBOLT: // l.497–520
      for (const target of shuffle(rng, others(world, boss)).slice(0, rg ? RISING_GODS.bolts : is25(world) ? 4 : 2)) bolt(world, boss, target, false);
      again(EVENT_TWILIGHT_BLOODBOLT, RISING_GODS.bolt, [10000, 15000]);
      break;
    case EVENT_AIR_PHASE: // l.521–525: passive, to the middle
      ai.air = "walk";
      ai.airSince = t;
      movePoint(world, boss, LANATHEL.centre, LANATHEL.runSpeed, 0, undefined, LANATHEL.centreZ);
      if (rg) schedule(ai.timers, rng, t, EVENT_AIR_PHASE, is25(world) ? 100000 : 120000);
      break;
    case EVENT_AIR_START_FLYING: // l.526–533: MoveTakeoff
      ai.air = "rise";
      boss.fly = true;
      movePoint(world, boss, LANATHEL.centre, LANATHEL.flight, 0, undefined, LANATHEL.airZ);
      break;
    case EVENT_WHIRL: // POINT_AIR (l.301–306)
      emit(world, { e: "spell", unit: boss.id, spell: S.bloodboltWhirl, target: null });
      emit(world, { e: "say", unit: boss.id, text: LANATHEL.texts.air });
      ai.whirl = { next: t + 2000, left: 3, hit: [] };
      schedule(ai.timers, rng, t, EVENT_AIR_FLY_DOWN, 7000);
      break;
    case EVENT_AIR_FLY_DOWN: // l.534–536: MoveLand
      ai.air = "land";
      movePoint(world, boss, LANATHEL.centre, LANATHEL.flight, 0, undefined, LANATHEL.centreZ);
      break;
  }
}

/** Her flight's arrivals (MovementInform l.289–327). */
function flight(world: World, boss: Unit): void {
  const ai = her(boss), t = world.time;
  if (!ai.air || boss.move.kind !== "none") return;
  if (ai.air === "walk") {
    ai.air = "terror";
    stopMoving(world, boss);
    terror(world, boss);
    if (!risingGods(world)) schedule(ai.timers, world.rng, t, EVENT_AIR_PHASE, is25(world) ? 100000 : 120000);
    schedule(ai.timers, world.rng, t, EVENT_AIR_START_FLYING, 2500);
  } else if (ai.air === "rise") {
    ai.air = "up";
    schedule(ai.timers, world.rng, t, EVENT_WHIRL, risingGods(world) ? RISING_GODS.whirlDelay : 0);
  } else if (ai.air === "land") {
    ai.air = null;
    boss.fly = false;
    boss.z = floor(boss.pos);
    if (risingGods(world)) { for (const timer of ai.timers) if (GROUNDED.includes(timer.id)) timer.at += t - ai.airSince; }
    else for (const [id, ms] of [[EVENT_PACT, 5000], [EVENT_SWARMING_SHADOWS, 20000]] as const) { cancel(ai.timers, id); schedule(ai.timers, world.rng, t, id, ms); }
  }
}

/** Incite Terror 73070: 4 s of fear on every player (radius 99), but on who is immune to it (Fear Ward, Berserker Rage). */
function terror(world: World, boss: Unit): void {
  const applyAura = castHooks.applyAura;
  if (!applyAura) throw new Error("Incite Terror: spells/auras.ts is not loaded (castHooks.applyAura)");
  emit(world, { e: "spell", unit: boss.id, spell: S.inciteTerror, target: null });
  const spell = spellInfo(S.inciteTerror);
  for (const p of players(world)) {
    if (isImmuneToSpell(world, p, spell, boss)) {
      emit(world, { e: "miss", source: boss.id, unit: p.id, spell: S.inciteTerror, outcome: "immune" });
      // Fear Ward's one charge is used up by it (procFlags TAKEN_SPELL_NONE_DMG_CLASS_NEG).
      const ward = mechanicWard(p, spell.mechanic);
      if (ward?.charges !== undefined) removeAuraEntry(world, p, ward, "default");
    }
    else applyAura(world, boss, p, spell, world.time, unitRng(world, boss));
  }
}

/** What runs on the players: the shroud, the bleed, the Pact, the shadows and their patches, the bolts. */
function hazards(world: World, boss: Unit): void {
  const ai = her(boss), t = world.time;
  if (t >= ai.nextShroud) {
    ai.nextShroud += 2000;
    for (const p of players(world)) if (between(p, boss) <= LANATHEL.shroudRadius || ai.air) dealDamage(world, boss, p, S.shroud, roll(world, "shroud"), { tick: true });
  }
  if (ai.bleed && t >= ai.bleed.next) {
    const p = world.units[ai.bleed.target]!;
    ai.bleed.next += 3000;
    ai.bleed.left--;
    if (p.alive && hasAura(p, S.deliriousSlash)) dealDamage(world, boss, p, S.deliriousSlash, ai.bleed.amount, { tick: true });
    if (ai.bleed.left === 0 || !p.alive) ai.bleed = null;
  }
  pact(world, boss);
  swarm(world, boss);
  for (const b of ai.bolts.filter((x) => t >= x.at)) {
    const target = world.units[b.target]!;
    if (!target.alive) continue;
    dealDamage(world, boss, target, b.whirl ? S.whirlBolt : S.twilightBolt, roll(world, b.whirl ? "whirlBolt" : "twilightBolt"));
    // The splash reaches whoever stands within 6 yd of him, not himself (Rising Gods' logs).
    for (const p of players(world)) if (p !== target && dist(p.pos, target.pos) <= LANATHEL.splashRadius) dealDamage(world, boss, p, S.twilightSplash, roll(world, "twilightSplash"));
  }
  ai.bolts = ai.bolts.filter((x) => t < x.at);
  if (ai.whirl && t >= ai.whirl.next) { // spell_blood_queen_bloodbolt: a third of the raid each time, nobody twice
    const pool = players(world).filter((p) => !ai.whirl!.hit.includes(p.id));
    for (const p of shuffle(world.rng, pool).slice(0, Math.floor((players(world).length + 2) / 3))) { ai.whirl.hit.push(p.id); bolt(world, boss, p, true); }
    ai.whirl.next += 2000;
    if (--ai.whirl.left === 0) ai.whirl = null;
  }
}

/**
 * Pact of the Darkfallen (spell_blood_queen_pact_of_the_darkfallen, l.600–700): each half second, once every bearer stands within 5 yd of the others
 * the Pact ends; until then each of them hurts everyone else within 10 yd. AzerothCore: at each second tick, 5000 × (0.5 + 0.2 in heroic + 0.1 for
 * every ten ticks), himself too.
 */
function pact(world: World, boss: Unit): void {
  const ai = her(boss), t = world.time;
  if (!ai.pact || t < ai.pact.next) return;
  const bearers = ai.pact.bearers.map((id) => world.units[id]!).filter((u) => u.alive && hasAura(u, S.pact));
  ai.pact.next += 500;
  ai.pact.ticks++;
  if (bearers.length < 2 || bearers.every((a) => bearers.every((b) => dist(a.pos, b.pos) <= LANATHEL.pactTogether))) {
    for (const u of bearers) removeAura(world, u, S.pact);
    ai.pact = null;
    return;
  }
  for (const u of bearers) for (const other of bearers) emit(world, { e: "spell", unit: u.id, spell: S.pactPulse, target: other.id });
  const rg = risingGods(world);
  if (!rg && ai.pact.ticks % 2 === 0) return;
  const amount = rg ? RISING_GODS.pactDamage[size(world)] : 5000 * (0.5 + (isHeroic(world) ? 0.2 : 0) + 0.1 * Math.floor(ai.pact.ticks / 10));
  for (const u of bearers) {
    emit(world, { e: "spell", unit: u.id, spell: S.pactDamage, target: null }); // each casts it himself (l.615)
    const near = players(world).filter((p) => (rg ? p !== u : p === u || !hasAura(p, S.pact)) && dist(p.pos, u.pos) <= LANATHEL.pactRadius);
    for (const p of near) dealDamage(world, boss, p, S.pactDamage, amount);
  }
}

/** Swarming Shadows: 2 s on its bearer, then twelve patches where he is, each for 90 s; within 4 yd of one it hurts each second. */
function swarm(world: World, boss: Unit): void {
  const ai = her(boss), t = world.time, s = ai.swarm;
  if (s) {
    const p = world.units[s.target]!;
    if (!p.alive) ai.swarm = null;
    else if (t >= s.hits && !hasAura(p, S.swarmingShadows)) {
      addAura(world, p, S.swarmingShadows, s.left * 500 + 2000, boss);
      addAura(world, p, S.swarmingMark, s.left * 500 + 2000, boss);
    }
    if (ai.swarm && t >= s.next) {
      emit(world, { e: "spell", unit: p.id, spell: S.swarmingLaid, target: null });
      ai.patches.push({ id: 1_000_000 + ai.laid++, x: p.pos.x, y: p.pos.y, from: t, until: t + LANATHEL.patchLife, next: t + 1000 });
      s.next += 500;
      if (--s.left === 0) { ai.swarm = null; for (const spell of [S.swarmingShadows, S.swarmingMark]) if (hasAura(p, spell)) removeAura(world, p, spell); }
    }
  }
  ai.patches = ai.patches.filter((x) => t < x.until);
  for (const x of ai.patches) {
    if (t < x.next) continue;
    x.next += 1000;
    for (const p of players(world)) if (dist(p.pos, x) <= LANATHEL.patchRadius) dealDamage(world, boss, p, S.swarmingPatch, roll(world, "patch"), { tick: true });
  }
}

export const patches = (world: World): HerState["patches"] => { const b = queen(world); return b ? her(b).patches : []; };
/** Who bears the shadows, from the moment they fly at him. */
export const swarmed = (world: World): Unit | undefined => { const b = queen(world), s = b && her(b).swarm; return s ? world.units[s.target] : undefined; };
/** Whether she is on her way up, in the air or coming down. */
export const airborne = (boss: Unit): boolean => her(boss).air !== null;
/** Whether the raid has to spread for the whirl: from 6 s before she walks to the middle until it is over. */
export function spreads(world: World, boss: Unit): boolean {
  const ai = her(boss), next = ai.timers.find((x) => x.id === EVENT_AIR_PHASE);
  return (ai.air !== null && ai.air !== "land") || (ai.air === null && next !== undefined && next.at - world.time <= 6000);
}
export const vampireCount = (world: World): number => players(world).filter((u) => isVampire(u) || thirsts(u)).length;

/** JustDied (l.234–247): CleanAuras; the vampires stay who they are. */
export function died(world: World, unit: Unit): void {
  if (unit.kind === "player") { const b = queen(world); if (b?.alive && her(b).engaged) emit(world, { e: "say", unit: b.id, text: LANATHEL.texts.kill }); return; }
  if (unit.kind !== "boss" || unit.ai.script !== "lanathel") return;
  emit(world, { e: "say", unit: unit.id, text: LANATHEL.texts.death });
  for (const p of inWorld(world)) {
    if (p.kind !== "player") continue;
    for (const spell of [S.essence, S.essenceBiter, S.bloodthirst, S.frenzy, S.bloodMirror, S.mirrorVisual, S.bloodMirrorDamage, S.deliriousSlash, S.pact, S.swarmingShadows, S.swarmingMark]) if (hasAura(p, spell)) removeAura(world, p, spell);
  }
  Object.assign(her(unit), { pact: null, swarm: null, patches: [], bolts: [], whirl: null, bleed: null, mirror: null });
}

/** UpdateAI (l.329–540). */
export const lanathelAI: System = (world) => {
  const boss = queen(world);
  if (!boss?.alive) return;
  const ai = her(boss);
  if (!ai.engaged) {
    if (!world.run || world.run.counting) return;
    const attacker = victim(world, boss);
    const by = attacker !== null ? world.units[attacker]! : raidUnits(world).find((p) => p.alive && !isUnattackable(p) && dist(p.pos, boss.pos) <= aggroRange(boss, p));
    if (!by) return;
    engage(world, boss, by);
  }
  hazards(world, boss);
  auraEnds(world, boss);
  if (!boss.alive) return;
  flight(world, boss);
  const victimId = updateVictim(world, boss, false);
  if (ai.mirror && (!world.units[ai.mirror.tank]!.alive || !world.units[ai.mirror.other]!.alive)) unmirror(world, boss);
  if (victimId === null) return;
  const event = due(ai.timers, world.time);
  if (event !== null) execute(world, boss, event);
  if (ai.air) return;
  const target = world.units[victimId]!;
  if (target.alive && melee(world, boss, target, LANATHEL.attackTime / (hasAura(boss, S.berserk) ? 2.5 : 1))) strikeHit(world, boss, target, weapon(world, boss));
};

/** The point halfway between who bears the Pact, for the raid to keep clear of. */
export const pactBearers = (world: World): Unit[] => players(world).filter((u) => hasAura(u, S.pact));
export const facingOf = (from: Vec, to: Vec): number => angleTo(from, to);

/** The Blood Mirror's red band between the tank and his mirror (70821's state kit is a beam), and Bloodbolt Whirl's channel while she throws. */
export function links(world: World): Link[] {
  const found = queen(world), boss = found?.alive ? found : undefined, mirror = boss && her(boss).mirror;
  return [
    ...(mirror ? [{ from: mirror.other, to: [mirror.tank], spell: S.bloodMirrorDamage, kit: "state" as const }] : []),
    ...(boss && her(boss).whirl ? [{ from: boss.id, to: [], spell: S.bloodboltWhirl, kit: "channel" as const }] : []),
  ];
}
