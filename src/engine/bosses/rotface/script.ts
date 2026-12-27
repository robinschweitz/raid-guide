// Rotface, ported from AzerothCore's script
// (.pb-build/src/server/scripts/Northrend/IcecrownCitadel/boss_rotface.cpp, "l." below) with the
// spell data from Spell.dbc and SpellDifficulty.dbc. Professor Putricide, who stands on his balcony and
// opens the slime pipes and throws the heroic Vile Gas, is no unit here: both come from the room.
// Precious (npc_precious_icc) is trash before the fight and left out. Figures marked [I] are inferred.

import { addUnit, despawn, emit, inWorld, type System } from "../../world.ts";
import type { Aura, Unit, World } from "../../types.ts";
import { is25, isHeroic } from "../../types.ts";
import { due, schedule, type Timer } from "../../timers.ts";
import { pick, range, shuffle } from "../../rng.ts";
import { angleTo, dist, offset, type Vec } from "../../geometry.ts";
import { addAura, addThreat, ENGAGE, aggroRange, dealDamage, hasAura, isUnattackable, removeAura, stacksOf, strikeHit, victim } from "../../combat.ts";
import { creatureAttackPower, endCast, melee, rollWeapon, startCast, updateVictim } from "../../creature.ts";
import { stopMoving } from "../../movement.ts";
import { zoneUnits } from "../../pet.ts";
import type { Front, Pursuit, Zone } from "../../boss.ts";
import { meleeModifier } from "../risingGodsMelee.ts";
import { professorComes, professorOr, professorSays, WATCH } from "../professor.ts";

export const ROTFACE = {
  entry: 36627, littleEntry: 36897, bigEntry: 36899,
  level: 83,
  /** creature_model_info 31005: CombatReach 8. */
  combatReach: 8,
  /** creature_classlevelstats level 83 class 1 basehp2 13945 × HealthModifier: 36627 525, 38390 2600, 38549 750, 38550 3400. */
  health: { "10n": 13945 * 525, "25n": 13945 * 2600, "10h": 13945 * 750, "25h": 13945 * 3400 },
  /** 7 yd/s × speed_run 1.5873. */
  runSpeed: 7 * 1.5873,
  /** BaseAttackTime 0 in creature_template: ObjectMgr::CheckCreatureTemplate's 2000 (BASE_ATTACK_TIME). */
  attackTime: 2000,
  /** creature_classlevelstats level 83 class 1: damage_exp2, attackpower. */
  weapon: { base: 177.074, attackPower: 805 },
  damageModifier: { "10n": 74.5, "25n": 124.5, "10h": 117, "25h": 130.2 },
  home: { x: 4445.87, y: 3137.31 } as Vec,
  z: 360.593,
  facing: 4.71239,
  /**
   * Little Ooze 36897 (25 players 38138): level 82, exp 0 (basehp0 5647, damage_base 48.5709), speed_run 1.14286, model 12349 (reach 1.5).
   * Its immunities row −362 has NO_TAUNT.
   */
  little: {
    combatReach: 1.5, runSpeed: 7 * 1.14286, attackTime: 2000, damageModifier: 1.8, weapon: { base: 48.5709, attackPower: 782 },
    health: { "10n": 5647 * 500, "25n": 5647 * 750, "10h": 5647 * 500, "25h": 5647 * 750 },
  },
  /** Big Ooze 36899 (25 players 38123): level 82, exp 2 (basehp2 13481, damage_exp2 173.024), speed_run 0.57143, model 30491 (reach 2). It can be taunted (−361). */
  big: {
    combatReach: 2, runSpeed: 7 * 0.57143, attackTime: 2000, damageModifier: { "10n": 88.2, "25n": 152.5, "10h": 88.2, "25h": 152.5 }, weapon: { base: 173.024, attackPower: 782 },
    health: { "10n": 13481 * 500, "25n": 13481 * 900, "10h": 13481 * 500, "25h": 13481 * 900 },
  },
  spells: {
    slimeSpray: 69508,          // 1.5 s cast, then 5 s: every second a cone of 24° (69507)
    slimeSprayHit: 69507,
    mutatedInfection: 69674,    // 12 s, a disease: damage every second, −50 % (heroic −75 %) healing; its end leaves a Little Ooze
    littleOoze: 69706,          // that ooze's summon
    oozeFlood: 69783,           // the pipes of a quarter: 5 s of pouring
    oozeFloodHit: 69789,        // then 20 s: every second, 25 yd around both puddles
    vileGas: 69240,             // heroic: everyone within 8 yd of the target: 6 s helpless, nature every 2 s
    vileGasSpew: 69244,         // every 2 s from each of them to the players within 8 yd
    weakRadiatingOoze: 69750,   // on the Little Ooze: every 2 s 69751 within 10 yd
    weakRadiatingHit: 69751,
    radiatingOoze: 69760,       // on the Big Ooze: every 2 s 69761 within 10 yd
    radiatingHit: 69761,
    unstableOoze: 69558,        // the Big Ooze's stacks, +20 % damage each; at five it explodes
    unstableExplosionThrow: 69832,
    unstableExplosion: 69839,   // 4 s cast, then a missile to every player's place
    unstableExplosionHit: 69833, // 6 yd where it lands
    stickyOoze: 69774,          // 1 s cast of either ooze at its victim: a puddle
    stickyOozeHit: 69778,       // 6 yd, every second; −50 % speed
  },
  /** creature_text groups (ScriptTexts l.24–37). SAY_PRECIOUS_DIES 0 is the trash's. */
  professorTexts: { flood: 2, death: 3 },
  texts: { aggro: 1, emoteSlimeSpray: 2, slimeSpray: 3, emoteExplosion: 4, explosion: 5, kill: 6, death: 8, emoteInfection: 9 },
  sprayHalf: (12 * Math.PI) / 180, floodRadius: 25, puddleRadius: 6, explosionRadius: 6, vileGasRadius: 8, radiatingRadius: 10, mergeRadius: 8,
  /**
   * The puddle stalkers 37013 on the floor, the nearest two to each quarter's pair of pipes (creature rows; index = the pipes' angle from his
   * home / 90°, l.176–187): where the flood stands (69785, 69788's target).
   */
  puddles: [
    [{ x: 4463.88, y: 3172.66 }, { x: 4481.93, y: 3153.87 }],
    [{ x: 4428.96, y: 3173.66 }, { x: 4411.07, y: 3154.75 }],
    [{ x: 4409.69, y: 3119.34 }, { x: 4428.15, y: 3101.17 }],
    [{ x: 4463.86, y: 3101.57 }, { x: 4480.85, y: 3118.98 }],
  ] as readonly (readonly [Vec, Vec])[],
  /** How far from the middle the round room reaches, for a Sticky Ooze thrown ahead of a runner (MovePositionToFirstCollision) [I]: the stalkers under the wall stand at 40 yd. */
  roomRadius: 43,
} as const;

const S = ROTFACE.spells;

// His events (l.75–86).
export const EVENT_SLIME_SPRAY = 2, EVENT_HASTEN_INFECTIONS = 3, EVENT_MUTATED_INFECTION = 4, EVENT_ROTFACE_OOZE_FLOOD = 5, EVENT_ROTFACE_VILE_GAS = 6;

/**
 * Rising Gods (World.profile "rising-gods"), from 12 kills on uwu-logs (tests/fixtures/uwu/rotface, three of each mode):
 * - Slime Spray's first hits at 17.8 s in every kill, so its cast at 15 s; then 21–28 s apart (AzerothCore 20 s, then 20 s);
 * - Mutated Infection at 14.2 s, then every 14 s (as AzerothCore); with 25 players 2 s sooner after every fourth one (12 s from the fifth on,
 *   10 s from the ninth, 8 s from the thirteenth: all six kills), with 10 players about 2 s sooner every 90 s, as AzerothCore's 25;
 * - Ooze Flood hurts from 13 s after the pull on, a new quarter every 20 s (hits begin at about 33, 53, 73, 93, 113 … s; AzerothCore every 25 s);
 * - heroic Vile Gas first at 30–31 s, then 28–32 s apart, on three players in both sizes (AzerothCore: one, every 15–20 s);
 * - the Big Ooze's explosion hits about twice as hard as its spell: the ooze's five Unstable Oozes count (AzerothCore lets Rotface cast it,
 *   "caster not available on client", l.790–793);
 * - a new Big Ooze swings first about 2.5 s after it stands: in the five kills where its first swing is near its birth it falls 0.5–0.8 s after
 *   the first tick of its Radiating Ooze (2 s), never before (AzerothCore: at once).
 */
export const RISING_GODS = {
  firstSlimeSpray: 15000, slimeSpray: [20000, 24000], infectionsAStep: 4, oozeFlood: 20000,
  firstVileGas: 30000, vileGas: [28000, 32000], vileGasTargets: 3, explosionFactor: 2, bigOozeFirstSwing: 2500,
} as const;

/** The spells' rolls by difficulty (Spell.dbc base points and dice of each SpellDifficulty.dbc variant). The stream names the 10-normal ids. */
export const ROLLS = {
  slimeSpray: { "10n": [5363, 5637], "25n": [6338, 6662], "10h": [6338, 6662], "25h": [7800, 8200] },
  infection: { "10n": [3413, 3587], "25n": [3900, 4100], "10h": [3900, 4100], "25h": [4875, 5125] },
  oozeFlood: { "10n": [4388, 4612], "25n": [5363, 5637], "10h": [5363, 5637], "25h": [6338, 6662] },
  vileGas: { "10n": [3900, 4100], "25n": [4875, 5125], "10h": [4875, 5125], "25h": [6338, 6662] },
  vileGasSpew: { "10n": [3900, 4100], "25n": [4875, 5125], "10h": [4875, 5125], "25h": [5850, 6150] },
  weakRadiating: { "10n": [3413, 3587], "25n": [3413, 3587], "10h": [4388, 4612], "25h": [4875, 5125] },
  radiating: { "10n": [2438, 2562], "25n": [4875, 5125], "10h": [5363, 5637], "25h": [6338, 6662] },
  explosion: { "10n": [9750, 10250], "25n": [11700, 12300], "10h": [11700, 12300], "25h": [14625, 15375] },
  /** 69778 and 71208 (SpellDifficulty.dbc: the heroic columns are empty, so the size decides). */
  stickyOoze: { "10n": [2925, 3075], "25n": [3900, 4100], "10h": [2925, 3075], "25h": [3900, 4100] },
} as const satisfies Record<string, Record<World["difficulty"], readonly [number, number]>>;

function roll(world: World, spell: keyof typeof ROLLS): number {
  const [low, high] = ROLLS[spell][world.difficulty];
  return range(world.rng, low, high);
}

interface HisState {
  script: "rotface";
  engaged: boolean;
  timers: Timer[];
  /** The time between two infections (infectionCooldown), and how many there were. */
  infectionCooldown: number;
  infections: number;
  /** Infections on their way (69674 Speed 30) and those held: the next tick. */
  infecting: { target: number; at: number }[];
  infected: { target: number; next: number }[];
  /** Slime Spray's channel: its next tick and its end; null: none. He stands and faces `facing` from the cast's start on. */
  spray: { facing: number; next: number | null; until: number | null } | null;
  /** The quarter that is flooded next (_oozeFloodStage), and those poured into: harmless until `from`. */
  floodStage: number;
  floods: { quarter: number; from: number; until: number; next: number }[];
  gasFlying: { target: number; at: number }[];
  vile: { target: number; next: number; left: number }[];
  /** Sticky Oozes: on their way until `from`, then 30 s. */
  puddles: { id: number; x: number; y: number; from: number; until: number; next: number }[];
  /** Unstable Ooze Explosion's missiles. */
  blasts: { id: number; x: number; y: number; at: number }[];
  thrown: number;
}
interface OozeState { script: "littleOoze" | "bigOoze"; timers: Timer[]; nextPulse: number; nextMerge: number; exploding?: true; goneAt?: number; swingFrom?: number }

const EVENT_STICKY_OOZE = 1;
const his = (boss: Unit): HisState => boss.ai as unknown as HisState;
const oozeOf = (ooze: Unit): OozeState => ooze.ai as unknown as OozeState;
const risingGods = (world: World): boolean => world.profile === "rising-gods";
const players = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "player" && u.alive && !isUnattackable(u));
const him = (world: World): Unit | undefined => inWorld(world).find((u) => u.kind === "boss" && u.ai.script === "rotface");

export function spawnRotface(world: World, at: Vec = ROTFACE.home, facing: number = ROTFACE.facing): Unit {
  return addUnit(world, {
    kind: "boss", name: "Rotface", level: ROTFACE.level, pos: at, facing,
    combatReach: ROTFACE.combatReach, runSpeed: ROTFACE.runSpeed, maxHp: ROTFACE.health[world.difficulty],
    ai: {
      script: "rotface", engaged: false, timers: [], infectionCooldown: 14000, infections: 0, infecting: [], infected: [], spray: null,
      floodStage: 0, floods: [], gasFlying: [], vile: [], puddles: [], blasts: [], thrown: 0,
    },
  });
}

/** JustEngagedWith (l.135–189). */
export function engage(world: World, boss: Unit, by: Unit): void {
  const ai = his(boss);
  if (ai.engaged) return;
  ai.engaged = true;
  world.combatStart = world.time;
  addThreat(boss, by, 1, ENGAGE);
  for (const p of zoneUnits(world)) addThreat(boss, p, 0); // DoZoneInCombat
  const t = world.time, rng = world.rng, rg = risingGods(world);
  schedule(ai.timers, rng, t, EVENT_SLIME_SPRAY, rg ? RISING_GODS.firstSlimeSpray : 20000);
  // l.152–154: 25 players only (the 2010-03-04 hotfix); Rising Gods: with 10 players, and with 25 by the count (infect).
  if (rg ? !is25(world) : is25(world)) schedule(ai.timers, rng, t, EVENT_HASTEN_INFECTIONS, 90000);
  schedule(ai.timers, rng, t, EVENT_MUTATED_INFECTION, 14000);
  schedule(ai.timers, rng, t, EVENT_ROTFACE_OOZE_FLOOD, 8000);
  if (isHeroic(world)) { if (rg) schedule(ai.timers, rng, t, EVENT_ROTFACE_VILE_GAS, RISING_GODS.firstVileGas); else schedule(ai.timers, rng, t, EVENT_ROTFACE_VILE_GAS, 15000, 20000); }
  ai.floodStage = range(rng, 0, 3);
  professorComes(world, "rotface");
  emit(world, { e: "combat", on: true });
  emit(world, { e: "say", unit: boss.id, text: ROTFACE.texts.aggro });
  boss.swingAt = t;
}

function execute(world: World, boss: Unit, event: number): void {
  const ai = his(boss), t = world.time, rng = world.rng, rg = risingGods(world);
  switch (event) {
    case EVENT_SLIME_SPRAY: { // l.274–288: he turns to a random player who is not his victim, and stays rooted until it is over
      const pool = players(world).filter((p) => p.id !== boss.target && boss.threat[p.id] !== undefined);
      if (pool.length) {
        const facing = angleTo(boss.pos, pick(rng, pool).pos);
        stopMoving(world, boss);
        boss.facing = facing;
        emit(world, { e: "say", unit: boss.id, text: ROTFACE.texts.emoteSlimeSpray });
        if (startCast(world, boss, S.slimeSpray, 1500, null)) ai.spray = { facing, next: null, until: null };
      }
      if (rg) schedule(ai.timers, rng, t, EVENT_SLIME_SPRAY, RISING_GODS.slimeSpray[0], RISING_GODS.slimeSpray[1]);
      else schedule(ai.timers, rng, t, EVENT_SLIME_SPRAY, 20000);
      break;
    }
    case EVENT_HASTEN_INFECTIONS: // l.289–295
      if (ai.infectionCooldown >= 8000) { ai.infectionCooldown -= 2000; schedule(ai.timers, rng, t, EVENT_HASTEN_INFECTIONS, 90000); }
      break;
    case EVENT_MUTATED_INFECTION: { // l.296–299, FilterTargets l.519–531: a random player without it who is not his victim
      const pool = players(world).filter((p) => p.id !== boss.target && !hasAura(p, S.mutatedInfection) && !ai.infecting.some((x) => x.target === p.id));
      if (pool.length) {
        const target = pick(rng, pool);
        emit(world, { e: "spell", unit: boss.id, spell: S.mutatedInfection, target: target.id });
        ai.infecting.push({ target: target.id, at: t + (dist(boss.pos, target.pos) / 30) * 1000 });
      }
      ai.infections++;
      if (rg && is25(world) && ai.infections % RISING_GODS.infectionsAStep === 0 && ai.infectionCooldown >= 8000) ai.infectionCooldown -= 2000;
      schedule(ai.timers, rng, t, EVENT_MUTATED_INFECTION, ai.infectionCooldown);
      break;
    }
    case EVENT_ROTFACE_OOZE_FLOOD: // l.300–309: 69783's pipes pour 5 s, then its puddles' 69789 hurts for 20 s
      emit(world, { e: "spell", unit: boss.id, spell: S.oozeFlood, target: null });
      professorSays(world, ROTFACE.professorTexts.flood); // l.302–304
      ai.floods.push({ quarter: ai.floodStage, from: t + 5000, until: t + 25000, next: t + 5000 });
      ai.floodStage = (ai.floodStage + 1) % 4;
      schedule(ai.timers, rng, t, EVENT_ROTFACE_OOZE_FLOOD, rg ? RISING_GODS.oozeFlood : 25000);
      break;
    case EVENT_ROTFACE_VILE_GAS: { // l.310–324, as Festergut's
      const all = players(world).filter((p) => boss.threat[p.id] !== undefined);
      const far = all.filter((p) => dist(p.pos, boss.pos) > 5 + boss.combatReach + p.combatReach);
      const pool = far.length >= (is25(world) ? 8 : 3) ? far : all;
      for (const target of shuffle(rng, pool).slice(0, rg ? RISING_GODS.vileGasTargets : 1)) {
        // From the professor on his balcony (l.321–322).
        emit(world, { e: "spell", unit: professorOr(world, boss), spell: S.vileGas, target: target.id });
        const from = WATCH.rotface, way = Math.hypot(target.pos.x - from.x, target.pos.y - from.y, (target.z ?? ROTFACE.z) - from.z);
        ai.gasFlying.push({ target: target.id, at: t + (way / 20) * 1000 });
      }
      if (rg) schedule(ai.timers, rng, t, EVENT_ROTFACE_VILE_GAS, RISING_GODS.vileGas[0], RISING_GODS.vileGas[1]);
      else schedule(ai.timers, rng, t, EVENT_ROTFACE_VILE_GAS, 15000, 20000);
      break;
    }
  }
}

/** The cone of 69507: 24° wide from him, without a limit (radius 50000). */
const inSpray = (boss: Unit, facing: number, p: Vec): boolean => {
  let off = (angleTo(boss.pos, p) - facing) % (2 * Math.PI);
  if (off > Math.PI) off -= 2 * Math.PI;
  if (off < -Math.PI) off += 2 * Math.PI;
  return Math.abs(off) <= ROTFACE.sprayHalf;
};

/** What runs on the players and on the floor. */
function hazards(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time;
  for (const x of ai.infecting.filter((i) => t >= i.at)) {
    const target = world.units[x.target]!;
    if (!target.alive || isUnattackable(target)) continue;
    addAura(world, target, S.mutatedInfection, 12000, boss);
    // Effect 1: MOD_HEALING_PCT −50 (69674, 71224), heroic −75 (73022, 73023).
    target.auras.find((a) => a.spell === S.mutatedInfection && a.source === boss.id)!.healing = isHeroic(world) ? -75 : -50;
    emit(world, { e: "say", unit: boss.id, text: ROTFACE.texts.emoteInfection });
    ai.infected.push({ target: target.id, next: t + 1000 });
  }
  ai.infecting = ai.infecting.filter((i) => t < i.at);
  for (const x of ai.infected) {
    const p = world.units[x.target]!;
    if (t >= x.next && p.alive && (hasAura(p, S.mutatedInfection) || t - x.next < 50)) { x.next += 1000; dealDamage(world, boss, p, S.mutatedInfection, roll(world, "infection"), { tick: true }); }
  }
  // spell_rotface_mutated_infection_aura (l.563–578): however it ends (its time, a dispel, his death), a Little Ooze stands where he is.
  const over = ai.infected.filter((x) => { const p = world.units[x.target]!; return !p.alive || !hasAura(p, S.mutatedInfection); });
  ai.infected = ai.infected.filter((x) => !over.includes(x));
  for (const x of over) spawnLittle(world, boss, world.units[x.target]!);

  if (ai.spray?.next != null && t >= ai.spray.next) {
    ai.spray.next += 1000;
    // 69508's tick casts 69507: slime flies to everyone it meets (Speed 20).
    emit(world, { e: "spell", unit: boss.id, spell: S.slimeSprayHit, target: null });
    for (const p of players(world)) if (inSpray(boss, ai.spray.facing, p.pos)) dealDamage(world, boss, p, S.slimeSprayHit, roll(world, "slimeSpray"));
  }
  for (const flood of ai.floods) {
    if (t < flood.next) continue;
    flood.next += 1000;
    for (const p of players(world)) {
      if (!ROTFACE.puddles[flood.quarter]!.some((c) => dist(c, p.pos) <= ROTFACE.floodRadius)) continue;
      dealDamage(world, boss, p, S.oozeFloodHit, roll(world, "oozeFlood"));
      if (p.alive) slow(world, p, S.oozeFloodHit, 5000, boss, isHeroic(world) ? 10 : 25, isHeroic(world) ? 10 : 1);
    }
  }
  ai.floods = ai.floods.filter((f) => t < f.until);
  for (const puddle of ai.puddles) {
    if (t < puddle.next) continue;
    puddle.next += 1000;
    for (const p of players(world)) {
      if (dist(puddle, p.pos) > ROTFACE.puddleRadius) continue;
      dealDamage(world, boss, p, S.stickyOozeHit, roll(world, "stickyOoze"));
      if (p.alive) slow(world, p, S.stickyOozeHit, 1250, boss, 50, 1);
    }
  }
  ai.puddles = ai.puddles.filter((p) => t < p.until);
  for (const blast of ai.blasts.filter((b) => t >= b.at)) {
    emit(world, { e: "spell", unit: boss.id, spell: S.unstableExplosionHit, target: null, at: { x: blast.x, y: blast.y } });
    for (const p of players(world)) if (dist(p.pos, blast) <= ROTFACE.explosionRadius)
      dealDamage(world, boss, p, S.unstableExplosionHit, roll(world, "explosion") * (risingGods(world) ? RISING_GODS.explosionFactor : 1));
  }
  ai.blasts = ai.blasts.filter((b) => t < b.at);

  for (const flying of ai.gasFlying.filter((g) => t >= g.at)) {
    const at = world.units[flying.target]!.pos;
    for (const p of players(world)) {
      if (dist(p.pos, at) > ROTFACE.vileGasRadius) continue;
      addAura(world, p, S.vileGas, 6000, boss);
      ai.vile = ai.vile.filter((d) => d.target !== p.id);
      ai.vile.push({ target: p.id, next: t + 2000, left: 3 });
    }
  }
  ai.gasFlying = ai.gasFlying.filter((g) => t < g.at);
  for (const dot of ai.vile) {
    if (t < dot.next) continue;
    const p = world.units[dot.target]!;
    dot.next += 2000;
    dot.left--;
    if (!p.alive || !hasAura(p, S.vileGas) && dot.left > 0) { dot.left = 0; continue; }
    dealDamage(world, boss, p, S.vileGas, roll(world, "vileGas"), { tick: true });
    emit(world, { e: "spell", unit: p.id, spell: S.vileGasSpew, target: null });
    for (const other of players(world)) if (other !== p && dist(other.pos, p.pos) <= ROTFACE.vileGasRadius) dealDamage(world, boss, other, S.vileGasSpew, roll(world, "vileGasSpew"));
  }
  ai.vile = ai.vile.filter((d) => d.left > 0 && world.units[d.target]!.alive);
}

/** A slow of his (MOD_DECREASE_SPEED 33) of `percent` a stack; the auras of one spell refresh. */
function slow(world: World, p: Unit, spell: number, ms: number, boss: Unit, percent: number, max: number): void {
  const before = stacksOf(p, spell);
  addAura(world, p, spell, ms, boss);
  const aura = p.auras.find((a) => a.spell === spell && a.source === boss.id);
  if (!aura) return;
  const stacks = Math.min(max, before + 1);
  if (max > 1) aura.stacks = stacks;
  aura.speed = -percent * stacks;
}

// ---- The oozes ----

/** 69706 at the infected player's place: its first update (l.379–397) puts 500000 threat on him. */
function spawnLittle(world: World, boss: Unit, by: Unit): void {
  if (!boss.alive) return; // JustSummoned (l.219–225): gone without the fight
  const d = ROTFACE.little;
  emit(world, { e: "spell", unit: by.id, spell: S.littleOoze, target: by.id });
  const ooze = addUnit(world, {
    kind: "littleOoze", name: "Little Ooze", level: 82, pos: { ...by.pos }, facing: by.facing, combatReach: d.combatReach, runSpeed: d.runSpeed,
    maxHp: d.health[world.difficulty], summoner: boss.id, tauntImmune: true,
    ai: { script: "littleOoze", timers: [], nextPulse: world.time + 2000, nextMerge: world.time + 500 },
  });
  addAura(world, ooze, S.weakRadiatingOoze, Infinity, ooze);
  for (const p of zoneUnits(world)) addThreat(ooze, p, 0);
  if (by.alive) addThreat(ooze, by, 500000, { world });
  schedule(oozeOf(ooze).timers, world.rng, world.time, EVENT_STICKY_OOZE, 5000);
}

/** 69889 → 69540: two Little Oozes become a Big Ooze, which turns to the nearest player (l.454–472). */
function spawnBig(world: World, boss: Unit, at: Vec, facing: number): void {
  const d = ROTFACE.big;
  emit(world, { e: "spell", unit: boss.id, spell: S.unstableOoze, target: null });
  const ooze = addUnit(world, {
    kind: "bigOoze", name: "Big Ooze", level: 82, pos: { ...at }, facing, combatReach: d.combatReach, runSpeed: d.runSpeed,
    maxHp: d.health[world.difficulty], summoner: boss.id,
    ai: { script: "bigOoze", timers: [], nextPulse: world.time + 2000, nextMerge: world.time + 500, ...(risingGods(world) ? { swingFrom: world.time + RISING_GODS.bigOozeFirstSwing } : {}) },
  });
  addAura(world, ooze, S.radiatingOoze, Infinity, ooze);
  addAura(world, ooze, S.unstableOoze, Infinity, ooze);
  for (const p of zoneUnits(world)) addThreat(ooze, p, 0);
  const first = players(world).sort((a, b) => dist(a.pos, at) - dist(b.pos, at) || a.id - b.id)[0];
  if (first) addThreat(ooze, first, 1, ENGAGE);
  schedule(oozeOf(ooze).timers, world.rng, world.time, EVENT_STICKY_OOZE, 5000);
}

/** The Big Ooze's stacks; at five it stops throwing and merging and begins its explosion (l.628–668, l.705–735). */
function setStacks(world: World, boss: Unit, ooze: Unit, stacks: number): void {
  const aura = ooze.auras.find((a) => a.spell === S.unstableOoze)!;
  aura.stacks = Math.min(5, stacks);
  emit(world, { e: "aura", unit: ooze.id, spell: S.unstableOoze, on: true, source: ooze.id, stacks: aura.stacks });
  if (aura.stacks < 5) return;
  const ai = oozeOf(ooze);
  ai.exploding = true;
  ai.timers.length = 0;
  emit(world, { e: "say", unit: boss.id, text: ROTFACE.texts.emoteExplosion });
  emit(world, { e: "say", unit: boss.id, text: ROTFACE.texts.explosion });
  ooze.cast = null; // a Sticky Ooze under way gives way to it
  stopMoving(world, ooze);
  startCast(world, ooze, S.unstableExplosion, 4000, null);
}

/** 69537, 69553, 69610 every 500 ms, each at one ooze within 8 yd: big with big, big with little, little with little. */
function merge(world: World, boss: Unit, ooze: Unit): void {
  const ai = oozeOf(ooze);
  if (world.time < ai.nextMerge || ai.exploding) return;
  ai.nextMerge += 500;
  const near = (kind: string) => inWorld(world).filter((u) => u.kind === kind && u !== ooze && u.alive && !oozeOf(u).exploding && dist(u.pos, ooze.pos) <= ROTFACE.mergeRadius)
    .sort((a, b) => dist(a.pos, ooze.pos) - dist(b.pos, ooze.pos) || a.id - b.id)[0];
  if (ooze.kind === "bigOoze") {
    const other = near("bigOoze");
    if (other) { const both = stacksOf(ooze, S.unstableOoze) + stacksOf(other, S.unstableOoze); despawn(world, other); setStacks(world, boss, ooze, both); if (both >= 5) return; }
    const little = near("littleOoze");
    if (little) { despawn(world, little); setStacks(world, boss, ooze, stacksOf(ooze, S.unstableOoze) + 1); }
    return;
  }
  // A Big Ooze within reach takes it on its own turn.
  if (near("bigOoze")) return;
  const other = near("littleOoze");
  if (!other) return;
  despawn(world, other);
  despawn(world, ooze);
  spawnBig(world, boss, ooze.pos, ooze.facing);
}

/** Sticky Ooze 69774: a missile of 20 yd/s to 23 yd ahead of its victim (TARGET_DEST_TARGET_ENEMY, then DEST_FRONT), kept in the room; its puddle 37006 hurts for 30 s. */
function throwSticky(world: World, boss: Unit, ooze: Unit, target: Unit): void {
  const ai = his(boss);
  let at = offset(target.pos, target.facing, 23);
  const out = dist(ROTFACE.home, at);
  if (out > ROTFACE.roomRadius) {
    // Back along the throw until it is in the room.
    for (let d = 23; d >= 0; d--) { at = offset(target.pos, target.facing, d); if (dist(ROTFACE.home, at) <= ROTFACE.roomRadius) break; }
  }
  const from = world.time + (dist(ooze.pos, at) / 20) * 1000;
  ai.puddles.push({ id: 2_000_000 + ai.thrown++, x: at.x, y: at.y, from, until: from + 30000, next: from });
}

export const oozesAI: System = (world) => {
  const boss = him(world);
  if (!boss?.alive) return;
  for (const ooze of inWorld(world)) {
    if ((ooze.kind !== "littleOoze" && ooze.kind !== "bigOoze") || !ooze.alive) continue;
    const ai = oozeOf(ooze), big = ooze.kind === "bigOoze", t = world.time;
    const factor = big ? 1 + 0.2 * stacksOf(ooze, S.unstableOoze) : 1;
    if (ai.goneAt !== undefined) { if (t >= ai.goneAt) despawn(world, ooze); continue; }
    if (t >= ai.nextPulse) {
      ai.nextPulse += 2000;
      emit(world, { e: "spell", unit: ooze.id, spell: big ? S.radiatingHit : S.weakRadiatingHit, target: null });
      for (const p of players(world)) if (dist(p.pos, ooze.pos) <= ROTFACE.radiatingRadius)
        dealDamage(world, ooze, p, big ? S.radiatingHit : S.weakRadiatingHit, roll(world, big ? "radiating" : "weakRadiating") * factor);
    }
    const done = endCast(world, ooze);
    if (done?.spell === S.stickyOoze && done.target !== null) throwSticky(world, boss, ooze, world.units[done.target]!);
    if (done?.spell === S.unstableExplosion) {
      // spell_rotface_unstable_ooze_explosion_init (l.757–765): a missile (69832, Speed 5) to where each player stands now.
      const state = his(boss);
      for (const p of players(world)) {
        emit(world, { e: "spell", unit: ooze.id, spell: S.unstableExplosionThrow, target: null, at: { ...p.pos } });
        state.blasts.push({ id: 3_000_000 + state.thrown++, x: p.pos.x, y: p.pos.y, at: t + (dist(ooze.pos, p.pos) / 5) * 1000 });
      }
      ai.goneAt = t + 2000; // 71441's suicide aura
      continue;
    }
    merge(world, boss, ooze);
    if (!ooze.alive || ai.exploding) continue;
    const victimId = updateVictim(world, ooze, false);
    if (victimId === null) continue;
    const target = world.units[victimId]!;
    if (due(ai.timers, t) === EVENT_STICKY_OOZE) {
      startCast(world, ooze, S.stickyOoze, 1000, target.id);
      schedule(ai.timers, world.rng, t, EVENT_STICKY_OOZE, 15000);
    }
    if (ooze.cast || t < (ai.swingFrom ?? 0)) continue;
    const d = big ? ROTFACE.big : ROTFACE.little;
    if (melee(world, ooze, target, d.attackTime)) strikeHit(world, ooze, target, factor * rollWeapon(world.rng, {
      base: d.weapon.base, attackPower: creatureAttackPower(ooze, d.weapon.attackPower), attackTime: d.attackTime,
      damageModifier: big ? ROTFACE.big.damageModifier[world.difficulty] : ROTFACE.little.damageModifier,
    }));
  }
};

/** JustDied (l.191–199): the infections go, and his summons with him. */
export function died(world: World, unit: Unit): void {
  if (unit.kind !== "boss" || unit.ai.script !== "rotface") return;
  emit(world, { e: "say", unit: unit.id, text: ROTFACE.texts.death });
  professorSays(world, ROTFACE.professorTexts.death, 4500); // l.486
  for (const p of inWorld(world)) if (p.kind === "player") removeAura(world, p, S.mutatedInfection);
  for (const u of inWorld(world)) if (u.kind === "littleOoze" || u.kind === "bigOoze") despawn(world, u);
}

/** UpdateAI (l.260–330). */
export const rotfaceAI: System = (world) => {
  const boss = him(world);
  if (!boss?.alive) return;
  const ai = his(boss);
  if (!ai.engaged) {
    if (!world.run || world.run.counting) return;
    const attacker = victim(world, boss);
    const by = attacker !== null ? world.units[attacker]! : players(world).find((p) => dist(p.pos, boss.pos) <= aggroRange(boss, p));
    if (!by) return;
    engage(world, boss, by);
  }
  hazards(world, boss);
  const victimId = updateVictim(world, boss, false);
  if (victimId === null) return;
  const done = endCast(world, boss);
  if (done && ai.spray) {
    emit(world, { e: "say", unit: boss.id, text: ROTFACE.texts.slimeSpray });
    ai.spray.next = world.time + 1000;
    ai.spray.until = world.time + 5000;
  }
  if (ai.spray) {
    if (ai.spray.until === null || world.time <= ai.spray.until) { boss.facing = ai.spray.facing; return; } // UNIT_STATE_CASTING: nothing else
    ai.spray = null;
  }
  const event = due(ai.timers, world.time);
  if (event !== null) execute(world, boss, event);
  if (boss.cast) return;
  const target = world.units[victimId]!;
  if (melee(world, boss, target, ROTFACE.attackTime) && target.alive) strikeHit(world, boss, target, rollWeapon(world.rng, {
    base: ROTFACE.weapon.base, attackPower: creatureAttackPower(boss, ROTFACE.weapon.attackPower),
    damageModifier: meleeModifier(world, "rotface", ROTFACE.damageModifier), attackTime: ROTFACE.attackTime,
  }));
};

// ---- What players see and the plan reads ----

/**
 * How far everyone keeps from a Big Ooze that casts its explosion: its missiles fly at 5 yd/s to where each stands at the cast's end, so
 * from here they take 2.6 s, time enough to step 6 yd aside (guides: spread and move away from it) [I].
 */
const EXPLOSION_CLEAR = 13;
/** The flood from the moment its pipes pour, the Sticky Oozes from their throw, and where an explosion's missiles come down. */
export function burning(world: World): Zone[] {
  const boss = him(world);
  if (!boss) return [];
  const ai = his(boss);
  return [
    ...ai.floods.flatMap((f) => ROTFACE.puddles[f.quarter]!.map((c, i) => ({ id: 1_000_000 + f.quarter * 2 + i, pos: c, facing: 0, radius: ROTFACE.floodRadius, spell: S.oozeFloodHit }))),
    ...ai.puddles.map((p) => ({ id: p.id, pos: { x: p.x, y: p.y }, facing: 0, radius: ROTFACE.puddleRadius, spell: S.stickyOozeHit })),
    ...ai.blasts.map((b) => ({ id: b.id, pos: { x: b.x, y: b.y }, facing: 0, radius: ROTFACE.explosionRadius, spell: S.unstableExplosionHit, lands: true as const })),
    ...inWorld(world).filter((u) => u.alive && u.cast?.spell === S.unstableExplosion).map((u) => ({ id: 1_200_000 + u.id, pos: u.pos, facing: 0, radius: EXPLOSION_CLEAR, spell: S.unstableExplosion })),
  ];
}
/** Slime Spray's cone from its cast's start on: everyone steps out of it. */
export function spraying(world: World): Front[] {
  const boss = him(world);
  const spray = boss?.alive ? his(boss).spray : null;
  return spray ? [{ id: boss!.id, victim: -1, pos: boss!.pos, facing: spray.facing, half: ROTFACE.sprayHalf, range: 60, everyone: true }] : [];
}
/** The Little Oozes and whom each follows. */
export const oozePursuits = (world: World): Pursuit[] => inWorld(world).filter((u) => u.kind === "littleOoze" && u.alive && u.target !== null).map((u) => ({ key: u.id, source: u.id, target: u.target! }));
export const stacksOnOozes = (world: World): number => Math.max(0, ...inWorld(world).filter((u) => u.kind === "bigOoze" && u.alive).map((u) => stacksOf(u, S.unstableOoze)));
/**
 * Whether the healers leave Mutated Infection on: it ends in a Little Ooze where its bearer stands, so they cure it once he has brought it
 * near the Big Ooze (or a Little Ooze to merge with, or his waiting place, kite.ts leadSpot). In Rising Gods' 12 kills it stays on for 1.0–7 s
 * in heroic mode (medians 1.5, 1.8, 5.3 with 25 players, 5.9–7.0 with 10) and mostly its whole 12 s in normal mode, where they still cure it here.
 * Not longer than CURE_AT_LAST, not below CURE_BELOW of his life, and never within CURE_REACTION of its start [I].
 */
const CURE_REACTION = 1000, CURE_AT_LAST = 6000, CURE_BELOW = 0.5, CURE_NEAR = 15;
export function cureWaits(world: World, unit: Unit, aura: Aura): boolean {
  if (aura.spell !== S.mutatedInfection) return false;
  const held = 12000 - (aura.until - world.time);
  if (held < CURE_REACTION) return true;
  if (held >= CURE_AT_LAST || unit.hp < CURE_BELOW * unit.maxHp) return false;
  const oozes = inWorld(world).filter((u) => (u.kind === "bigOoze" || u.kind === "littleOoze") && u.alive && !oozeOf(u).exploding);
  if (oozes.length) return !oozes.some((u) => dist(u.pos, unit.pos) <= CURE_NEAR);
  const place = unit.ai.lead as Vec | undefined;
  return place !== undefined && dist(place, unit.pos) > 3;
}
/** The quarter flooded next, as the raid knows from the pipes' order: from 12 s before it pours. */
export function burnsNext(world: World): Zone[] {
  const boss = him(world);
  if (!boss?.alive || !his(boss).floods.length) return [];
  const quarter = his(boss).floodStage;
  return ROTFACE.puddles[quarter]!.map((c, i) => ({ id: 1_100_000 + quarter * 2 + i, pos: c, facing: 0, radius: ROTFACE.floodRadius, spell: S.oozeFloodHit }));
}
