// Sindragosa, ported from AzerothCore's script
// (.pb-build/src/server/scripts/Northrend/IcecrownCitadel/boss_sindragosa.cpp, "l." below) with the spell data from Spell.dbc and
// SpellDifficulty.dbc. Rimefang, Spinestalker and the way in (they land before the pull) are left out. Figures marked [I] are inferred.

import { addUnit, despawn, emit, inWorld, type System } from "../../world.ts";
import type { Unit, World } from "../../types.ts";
import { is25, isHeroic } from "../../types.ts";
import { cancel, due, schedule, type Timer } from "../../timers.ts";
import { next, pick, range, shuffle } from "../../rng.ts";
import { angleTo, dist, offset, type Vec } from "../../geometry.ts";
import { addAura, addStack, addThreat, aggroRange, dealDamage, ENGAGE, hasAura, isUnattackable, meleeRange, removeAura, stacksOf, strike, strikeHit, throughArmor, victim } from "../../combat.ts";
import { creatureAttackPower, endCast, melee, rollWeapon, startCast, updateVictim } from "../../creature.ts";
import { moveJump, movePoint, stopMoving } from "../../movement.ts";
import { raidUnits, zoneUnits } from "../../pet.ts";
import type { DamageExtra } from "../../combat.ts";
import { hidden, type Cover, type Shelter } from "../../shelter.ts";
import { recordOf } from "../../spells/data.ts";
import { ground } from "./ground.ts";
import { meleeModifier } from "../risingGodsMelee.ts";

export const SINDRAGOSA = {
  entry: 36853,
  level: 83,
  /** creature_model_info 30362. */
  combatReach: 18.75,
  /** creature_classlevelstats level 83 class 1 basehp2 13945 × HealthModifier of 36853, 38265, 38266, 38267. */
  health: { "10n": 13945 * 800, "25n": 13945 * 2750, "10h": 13945 * 1000, "25h": 13945 * 3300 },
  /** 7 yd/s × speed_run 2.28571. */
  runSpeed: 7 * 2.28571,
  attackTime: 1500,
  /** creature_classlevelstats level 83 class 1: damage_exp2, attackpower; DamageModifier of the four entries. */
  weapon: { base: 177.074, attackPower: 805 },
  damageModifier: { "10n": 81.6, "25n": 158.7, "10h": 121.5, "25h": 342.7 },
  /** SindragosaLandPos, -FlyInPos, -AirPos, -AirPosFar (l.129–133). */
  home: { x: 4419.19, y: 2484.57 } as Vec, z: 203.385, facing: Math.PI,
  flyIn: { x: 4420.19, y: 2484.36, z: 232.515 }, air: { x: 4475.99, y: 2484.43, z: 247.934 }, far: { x: 4525.6, y: 2485.15, z: 245.082 },
  /** In the air 4.28571 × 7 yd/s (l.519); takeoff and landing at 10 yd/s, 20 yd up (l.530, l.585). */
  flight: 4.28571 * 7, lift: 10,
  spells: {
    frostAura: 70084,          // frost on everyone within 80 yd each 3 s
    permeatingChill: 70109,    // a physical hit on her chills its dealer one time in five (70107)
    chilled: 70106,            // Chilled to the Bone: each 2 s, by its stacks
    cleave: 19983,
    tailSmash: 71077,          // 1 s cast: who stands within 20 yd behind her
    frostBreath: 69649,        // 1.5 s cast: a cone of 60 yd before her
    frostBreath2: 73061,       // the same in the last phase
    unchainedMagic: 69762,     // 30 s: each cast of its bearer adds
    instability: 69766,        // Instability, 5 s, and as it runs out
    backlash: 69770,           // the Backlash of its stacks
    icyGrip: 70117,            // everyone but her tanks to her, 1 s later
    blisteringCold: 70123,     // 5 s cast: 25 yd round her
    frostBeacon: 70126,        // 7 s, then
    inTheIce: 69700,           // on whoever is in it, with the ice (l.229): the shards round him
    iceTomb: 70157,            // its bearer and everyone within 10 yd in ice
    asphyxiation: 71665,       // after 22.5 s in the ice: 8 % of his health a second
    iceTombThrown: 69675,      // the orb she spits at the one marked in the last phase (l.660)
    frostBombThrown: 69846,    // the bomb on its way (l.627)
    frostBomb: 69845,          // everyone who is not behind a tomb
    mysticBuffet: 70128,       // the last phase: each 6 s a stack on everyone who sees her
    buffetStack: 70127,
    berserk: 26662,
  },
  /** creature_text groups (l.27–43). */
  texts: { aggro: 0, unchained: 1, blisteringEmote: 2, blistering: 3, air: 5, phaseTwo: 6, orbEmote: 7, kill: 8, berserk: 9, death: 10, berserkEmote: 11 },
  auraRadius: 80, tailRadius: 20, breathRadius: 60, coldRadius: 25, tombRadius: 10, backlashRadius: 20,
  beacon: 7000, bombs: 4, bombFall: 5500, bombGap: 6000,
  /** Ice Tomb 36980 (38320–38322): creature_classlevelstats level 80 class 1 basehp2 12600 × HealthModifier 9, with 25 players 36. */
  tomb: { entry: 36980, combatReach: 6, health: { 10: 12600 * 9, 25: 12600 * 36 }, asphyxiation: 22500 },
  /** How near to the line of sight a tomb's ice has to stand to block it (gameobject 201722 Ice Block, scale 1.5) [I]. */
  coverRadius: 3,
} as const;

const S = SINDRAGOSA.spells;

// Her events (l.95–125).
export const EVENT_BERSERK = 1, EVENT_CLEAVE = 2, EVENT_TAIL_SMASH = 3, EVENT_FROST_BREATH = 4, EVENT_UNCHAINED_MAGIC = 5, EVENT_ICY_GRIP = 6, EVENT_BLISTERING_COLD = 7,
  EVENT_AIR_PHASE = 8, EVENT_ICE_TOMB = 9, EVENT_FROST_BOMB = 10, EVENT_LAND = 11, EVENT_THIRD_PHASE_CHECK = 12, EVENT_BEACONS = 13;
/** EVENT_GROUP_LAND_PHASE: cancelled as she takes off. */
const LAND_PHASE = [EVENT_CLEAVE, EVENT_TAIL_SMASH, EVENT_FROST_BREATH, EVENT_UNCHAINED_MAGIC, EVENT_ICY_GRIP, EVENT_BLISTERING_COLD];

/**
 * Rising Gods (World.profile "rising-gods"), from 11 kills on uwu-logs of December 2026 (tests/fixtures/uwu/sindragosa), the same in all four
 * modes: the first breath hurts at 10.1–13.1 s, the next ones 20 s apart (AzerothCore 20–25); Icy Grip at 24.0 s (33.5), later 60 s after she
 * comes down (35–40); beacons 7 s after she takes off, the bombs burst at 19.5, 25.5, 31.6 and 37.6 s; on the ground again the first breath
 * 27.5 s after she comes down, Unchained Magic after 18–23 s, Cleave after 20–22 s and then 15–18 s apart; in the last phase the first Icy Grip
 * 54–59 s after its start, the next about 90 s later (measured once), a beacon every 16–22 s.
 */
export const RISING_GODS = {
  breath: [20000, 20000], grip: 24000, cleave: [15000, 18000],
  beacons: 7000,
  landed: { cleave: [19500, 22000], tail: [25000, 30000], breath: [26000, 26000], unchained: [18000, 23000], grip: [60000, 60000] },
  tomb: [16500, 22000], lastGrip: [54000, 59000], lastGripAgain: [83000, 88000],
} as const;

type Roll = Record<World["difficulty"], readonly [number, number]>;
/** The spells' rolls by difficulty (Spell.dbc base points and dice of each SpellDifficulty.dbc variant). The stream names the 10-normal ids. */
export const ROLLS = {
  frostAura: { "10n": [3000, 3000], "25n": [4500, 4500], "10h": [4500, 4500], "25h": [6000, 6000] },
  tailSmash: { "10n": [11250, 18750], "25n": [11250, 18750], "10h": [11250, 18750], "25h": [11250, 18750] },
  frostBreath: { "10n": [27750, 32250], "25n": [37000, 43000], "10h": [37000, 43000], "25h": [55500, 64500] },
  frostBreath2: { "10n": [27750, 32250], "25n": [37000, 43000], "10h": [37000, 43000], "25h": [46250, 53750] },
  blisteringCold: { "10n": [30000, 30000], "25n": [35000, 35000], "10h": [45000, 45000], "25h": [60000, 60000] },
  iceTomb: { "10n": [15188, 16812], "25n": [15188, 16812], "10h": [15188, 16812], "25h": [15188, 16812] },
  frostBomb: { "10n": [23563, 26437], "25n": [23563, 26437], "10h": [188500, 211500], "25h": [188500, 211500] },
} as const satisfies Record<string, Roll>;
/** Mystic Buffet's share more magic damage taken a stack (70127, 72528–72530). */
const BUFFET: Record<World["difficulty"], number> = { "10n": 0.1, "25n": 0.15, "10h": 0.2, "25h": 0.2 };

function roll(world: World, spell: keyof typeof ROLLS): number {
  const [low, high] = ROLLS[spell][world.difficulty];
  return range(world.rng, low, high);
}

interface HerState {
  script: "sindragosa";
  engaged: boolean;
  timers: Timer[];
  nextAura: number;
  /** Her way through the air phase: up, to its place, there (over the room's far end), back, down. */
  air: "takeoff" | "out" | "far" | "back" | "land" | null;
  airSince: number;
  bombsThrown: number;
  bombs: { id: number; x: number; y: number; at: number }[];
  /** Whom she has hit within 30 s (Tank Marker 71038): Icy Grip leaves them. */
  marked: Record<number, number>;
  /** Blistering Cold on its way, from the grip to the burst. */
  cold: boolean;
  lastPhase: "no" | "due" | "yes";
  nextBuffet: number;
  /** The facing she took a cast with (DisableRotate, l.480, l.489). */
  castFacing: number;
  tombs: { target: number; at: number }[];
  chill: Record<number, number>;
  /** The stream's length as Unchained Magic last read it. */
  seen: number;
  thrown: number;
}

const her = (boss: Unit): HerState => boss.ai as unknown as HerState;
const risingGods = (world: World): boolean => world.profile === "rising-gods";
const queen = (world: World): Unit | undefined => inWorld(world).find((u) => u.kind === "boss" && u.ai.script === "sindragosa");
const size = (world: World): 10 | 25 => (is25(world) ? 25 : 10);
export const entombed = (u: Unit): boolean => hasAura(u, S.iceTomb);
/** Whom her spells reach: the living, attackable players who are not in the ice (69700 Ice Tomb: unattackable). */
const players = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "player" && u.alive && !isUnattackable(u) && !entombed(u));
const floor = (p: Vec): number => ground(p.x, p.y, SINDRAGOSA.z) ?? SINDRAGOSA.z;
const distance3d = (a: Unit, b: Unit): number => Math.hypot(dist(a.pos, b.pos), (a.z ?? 0) - (b.z ?? 0));
const inArc = (boss: Unit, facing: number, p: Unit, half: number): boolean => Math.abs(Math.atan2(Math.sin(angleTo(boss.pos, p.pos) - facing), Math.cos(angleTo(boss.pos, p.pos) - facing))) <= half;

/** She flies in at 30 yd/s and lands (boss_sindragosa.cpp l.171–172, l.391–396; spawned at 4818.7, 2483.71, 287.06): shown in the countdown, the landing's length [I]. */
export function arrival(left: number): { pos: Vec; z: number; facing: number } | null {
  const from = [4818.6997, 2483.7102, 287.06497] as const, over = [4420.19, 2484.36, 232.515] as const, land = 2000;
  if (left <= land) return { pos: { ...SINDRAGOSA.home }, z: SINDRAGOSA.z + (over[2] - SINDRAGOSA.z) * (left / land), facing: Math.PI };
  const long = Math.hypot(from[0] - over[0], from[1] - over[1], from[2] - over[2]), f = Math.min(1, ((left - land) / 1000) * 30 / long);
  return { pos: { x: over[0] + (from[0] - over[0]) * f, y: over[1] + (from[1] - over[1]) * f }, z: over[2] + (from[2] - over[2]) * f, facing: Math.PI };
}

export function spawnSindragosa(world: World, at: Vec = SINDRAGOSA.home, facing: number = SINDRAGOSA.facing): Unit {
  return addUnit(world, {
    kind: "boss", name: "Sindragosa", level: SINDRAGOSA.level, pos: at, z: floor(at), facing,
    combatReach: SINDRAGOSA.combatReach, runSpeed: SINDRAGOSA.runSpeed, maxHp: SINDRAGOSA.health[world.difficulty],
    ai: {
      script: "sindragosa", engaged: false, timers: [], nextAura: 0, air: null, airSince: 0, bombsThrown: 0, bombs: [], marked: {}, cold: false, lastPhase: "no", nextBuffet: 0,
      castFacing: facing, tombs: [], chill: {}, seen: 0, thrown: 0,
    } satisfies HerState as unknown as Record<string, unknown>,
  });
}

/** JustEngagedWith (l.345–380). */
export function engage(world: World, boss: Unit, by: Unit): void {
  const ai = her(boss);
  if (ai.engaged) return;
  ai.engaged = true;
  world.combatStart = world.time;
  addThreat(boss, by, 1, ENGAGE);
  for (const p of zoneUnits(world)) addThreat(boss, p, 0); // SetInCombatWithZone
  const t = world.time, rng = world.rng;
  schedule(ai.timers, rng, t, EVENT_BERSERK, 600000);
  schedule(ai.timers, rng, t, EVENT_AIR_PHASE, 50000);
  schedule(ai.timers, rng, t, EVENT_CLEAVE, 10000);
  schedule(ai.timers, rng, t, EVENT_TAIL_SMASH, 20000);
  schedule(ai.timers, rng, t, EVENT_FROST_BREATH, 8000, 12000);
  schedule(ai.timers, rng, t, EVENT_UNCHAINED_MAGIC, 9000, 14000);
  schedule(ai.timers, rng, t, EVENT_ICY_GRIP, risingGods(world) ? RISING_GODS.grip : 33500);
  ai.nextAura = t + 3000;
  ai.seen = world.events.length;
  emit(world, { e: "combat", on: true });
  emit(world, { e: "say", unit: boss.id, text: SINDRAGOSA.texts.aggro });
  boss.swingAt = t;
}

// ---- What hurts ----

/** Her magic damage at a player, more by his Mystic Buffet's stacks (SPELL_AURA_MOD_DAMAGE_PERCENT_TAKEN of every magic school). */
function hurt(world: World, boss: Unit, p: Unit, spell: number, amount: number, tick = false): void {
  dealDamage(world, boss, p, spell, amount * (1 + BUFFET[world.difficulty] * stacksOf(p, S.buffetStack)), tick ? { tick: true } : {});
}

const weapon = (world: World, boss: Unit): number => rollWeapon(world.rng, {
  base: SINDRAGOSA.weapon.base, attackPower: creatureAttackPower(boss, SINDRAGOSA.weapon.attackPower),
  damageModifier: meleeModifier(world, "sindragosa", SINDRAGOSA.damageModifier), attackTime: SINDRAGOSA.attackTime,
}) * (hasAura(boss, S.berserk) ? 6 : 1);

/** Cleave 19983: 150 % of her weapon at the victim and up to two others before her in melee reach. */
function cleave(world: World, boss: Unit, target: Unit): void {
  emit(world, { e: "spell", unit: boss.id, spell: S.cleave, target: target.id });
  const others = players(world).filter((p) => p !== target && inArc(boss, boss.facing, p, Math.PI / 2) && dist(p.pos, boss.pos) <= meleeRange(boss, p) && dist(p.pos, target.pos) <= 8)
    .sort((a, b) => dist(a.pos, target.pos) - dist(b.pos, target.pos) || a.id - b.id).slice(0, 2);
  for (const p of [target, ...others]) {
    strike(world, boss, p, weapon(world, boss) * 1.5, S.cleave);
    if (p.role === "tank") her(boss).marked[p.id] = world.time + 30000;
  }
}

/** Where Tail Smash falls (MovePositionToFirstCollision's walls left out). */
const tailPoint = (boss: Unit, facing: number): Vec => offset(boss.pos, facing + Math.PI, SINDRAGOSA.tailRadius);

function finishCast(world: World, boss: Unit, spell: number): void {
  const ai = her(boss);
  if (spell === S.tailSmash) {
    // Targets 79 and 16 (TARGET_DEST_DEST_BACK, TARGET_UNIT_DEST_AREA_ENEMY; radius 20): who stands within 20 yd of the point 20 yd behind her
    // (Spell::SelectImplicitDestDestTargets, Spell.cpp l.1818–1852), thrown back.
    const tail = tailPoint(boss, ai.castFacing);
    for (const p of players(world)) {
      if (dist(p.pos, tail) > SINDRAGOSA.tailRadius + p.combatReach) continue;
      dealDamage(world, boss, p, S.tailSmash, throughArmor(p, boss.level, roll(world, "tailSmash"))); // physical (Unit.cpp l.2210)
      const to = offset(p.pos, angleTo(boss.pos, p.pos), 12);
      if (p.alive && ground(to.x, to.y, SINDRAGOSA.z) !== undefined) moveJump(world, p, to, 12);
    }
  } else if (spell === S.frostBreath || spell === S.frostBreath2) {
    const last = spell === S.frostBreath2;
    for (const p of players(world)) {
      if (!inArc(boss, ai.castFacing, p, Math.PI / 4) || dist(p.pos, boss.pos) > SINDRAGOSA.breathRadius + p.combatReach) continue;
      hurt(world, boss, p, spell, roll(world, last ? "frostBreath2" : "frostBreath"));
      if (!p.alive) continue;
      addStack(world, p, spell, last ? 10000 : 90000, boss, 6);
      // 69649: 15 % slower for each stack; the last phase's only slows the attacks. The slower attacks are not built.
      if (!last) p.auras.find((a) => a.spell === spell)!.speed = -15 * stacksOf(p, spell);
    }
  } else if (spell === S.blisteringCold) {
    ai.cold = false;
    emit(world, { e: "say", unit: boss.id, text: SINDRAGOSA.texts.blistering });
    for (const p of players(world)) if (dist(p.pos, boss.pos) <= SINDRAGOSA.coldRadius + p.combatReach) hurt(world, boss, p, S.blisteringCold, roll(world, "blisteringCold"));
  }
}

// ---- Unchained Magic ----

/** spell_sindragosa_unchained_magic (l.873–925): one healer and one mana caster, with 25 players three of each; no hunters and no melee. */
function unchain(world: World, boss: Unit): void {
  const n = is25(world) ? 3 : 1;
  emit(world, { e: "spell", unit: boss.id, spell: S.unchainedMagic, target: null });
  emit(world, { e: "say", unit: boss.id, text: SINDRAGOSA.texts.unchained });
  for (const role of ["healer", "ranged"]) for (const p of shuffle(world.rng, players(world).filter((u) => u.role === role)).slice(0, n)) addAura(world, p, S.unchainedMagic, 30000, boss);
}

/** Each spell its bearer casts adds Instability (69762: proc chance 101 %, proc flags 0x15400, no triggered spell counts: it is on the global cooldown or has a cast time). */
function instability(world: World, boss: Unit): void {
  const ai = her(boss), events = world.events;
  for (let i = ai.seen; i < events.length; i++) {
    const e = events[i]!;
    if (e.e !== "spell") continue;
    const caster = world.units[e.unit];
    if (caster?.kind !== "player" || !caster.alive || !hasAura(caster, S.unchainedMagic)) continue;
    const spell = recordOf(e.spell);
    if (!spell?.cast || (!spell.cast.castTime && !spell.cast.gcd) || spell.school === 1) continue;
    addStack(world, caster, S.instability, 5000, boss, 99);
  }
  ai.seen = events.length;
  for (const p of inWorld(world)) {
    if (p.kind !== "player") continue;
    const aura = p.auras.find((a) => a.spell === S.instability && a.until <= world.time);
    if (!aura) continue;
    // Backlash (l.945–957): 2000 a stack at himself, in heroic at everyone within 20 yd.
    const amount = 2000 * (aura.stacks ?? 1);
    removeAura(world, p, S.instability);
    if (!p.alive) continue;
    emit(world, { e: "spell", unit: p.id, spell: S.backlash, target: p.id });
    for (const u of players(world)) if (u === p || (isHeroic(world) && dist(u.pos, p.pos) <= SINDRAGOSA.backlashRadius)) hurt(world, boss, u, S.backlash, amount);
  }
}

// ---- The ice ----

/** The living tombs. */
export const tombs = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "tomb" && u.alive);
const covers = (world: World): Cover[] => tombs(world).map((u) => ({ id: u.id, pos: u.pos, radius: SINDRAGOSA.coverRadius }));

function beacon(world: World, boss: Unit, target: Unit): void {
  emit(world, { e: "spell", unit: boss.id, spell: S.frostBeacon, target: target.id });
  addAura(world, target, S.frostBeacon, SINDRAGOSA.beacon, boss);
}

/** Ice Tomb 70157: its bearer and everyone within 10 yd of him; half a second later the ice stands (IceTombSummonEvent, l.211–245). */
function freeze(world: World, boss: Unit, target: Unit): void {
  emit(world, { e: "spell", unit: boss.id, spell: S.iceTomb, target: target.id });
  for (const p of players(world)) {
    if (p !== target && dist(p.pos, target.pos) > SINDRAGOSA.tombRadius) continue;
    hurt(world, boss, p, S.iceTomb, roll(world, "iceTomb"));
    if (!p.alive) continue;
    if (hasAura(p, S.frostBeacon)) removeAura(world, p, S.frostBeacon);
    addAura(world, p, S.iceTomb, Infinity, boss);
    stopMoving(world, p);
    her(boss).tombs.push({ target: p.id, at: world.time + 500 });
  }
}

interface TombState { script: "tomb"; target: number; since: number; nextTick: number }

function free(world: World, target: Unit): void {
  for (const spell of [S.iceTomb, S.inTheIce, S.asphyxiation]) if (hasAura(target, spell)) removeAura(world, target, spell);
}

/** The beacons that run out, the ice that forms, the tombs (npc_ice_tomb, l.690–790) and the bombs. */
function ice(world: World, boss: Unit): void {
  const ai = her(boss), t = world.time;
  for (const p of inWorld(world)) {
    const mark = p.kind === "player" && p.alive ? p.auras.find((a) => a.spell === S.frostBeacon && a.until <= t) : undefined;
    if (!mark) continue;
    removeAura(world, p, S.frostBeacon);
    if (!entombed(p)) freeze(world, boss, p);
  }
  for (const forming of ai.tombs.filter((x) => t >= x.at)) {
    const p = world.units[forming.target]!;
    if (!p.alive || !entombed(p)) continue;
    addAura(world, p, S.inTheIce, Infinity, p);
    addUnit(world, {
      kind: "tomb", name: "Ice Tomb", level: 80, pos: { ...p.pos }, z: floor(p.pos), facing: 0, combatReach: SINDRAGOSA.tomb.combatReach, runSpeed: 0,
      maxHp: SINDRAGOSA.tomb.health[size(world)], summoner: boss.id,
      ai: { script: "tomb", target: p.id, since: t, nextTick: t + SINDRAGOSA.tomb.asphyxiation + 1000 } satisfies TombState as unknown as Record<string, unknown>,
    });
  }
  ai.tombs = ai.tombs.filter((x) => t < x.at);
  for (const u of tombs(world)) {
    const tomb = u.ai as unknown as TombState, p = world.units[tomb.target]!;
    if (!p.alive || !entombed(p)) { free(world, p); despawn(world, u); continue; }
    if (t < tomb.nextTick) continue;
    tomb.nextTick += 1000;
    if (!hasAura(p, S.asphyxiation)) addAura(world, p, S.asphyxiation, Infinity, boss);
    dealDamage(world, boss, p, S.asphyxiation, p.maxHp * 0.08, { tick: true });
  }
  for (const bomb of ai.bombs.filter((x) => t >= x.at)) {
    emit(world, { e: "spell", unit: boss.id, spell: S.frostBomb, target: null, from: { x: bomb.x, y: bomb.y } }); // the bomb casts it (l.199)
    const ices = covers(world);
    for (const p of players(world)) if (!hidden(bomb, p.pos, ices)) hurt(world, boss, p, S.frostBomb, roll(world, "frostBomb"));
  }
  ai.bombs = ai.bombs.filter((x) => t < x.at);
}

// ---- Her events ----

/** The random uniform of rand_norm() (Random.h). */
function throwBomb(world: World, boss: Unit): void {
  const ai = her(boss);
  let at: Vec = { x: 0, y: 0 };
  for (let i = 0; i < 10; i++) { // l.555–575: not within 3 yd of a tomb
    at = { x: next(world.rng) * 75 + 4350, y: next(world.rng) * 75 + 2450 };
    if (!tombs(world).some((u) => dist(u.pos, at) < 3)) break;
  }
  ai.bombsThrown++;
  emit(world, { e: "spell", unit: boss.id, spell: S.frostBombThrown, target: null, at });
  ai.bombs.push({ id: 1_000_000 + ai.thrown++, ...at, at: world.time + SINDRAGOSA.bombFall });
}

function execute(world: World, boss: Unit, event: number): void {
  const ai = her(boss), t = world.time, rng = world.rng, rg = risingGods(world);
  const again = (id: number, own: readonly [number, number], core: readonly [number, number] = own) => schedule(ai.timers, rng, t, id, ...(rg ? own : core));
  const target = boss.target === null ? undefined : world.units[boss.target];
  const left = (id: number): number => { const x = ai.timers.find((y) => y.id === id); return x ? x.at - t : Infinity; };
  switch (event) {
    case EVENT_BERSERK:
      emit(world, { e: "say", unit: boss.id, text: SINDRAGOSA.texts.berserkEmote });
      emit(world, { e: "say", unit: boss.id, text: SINDRAGOSA.texts.berserk });
      addAura(world, boss, S.berserk, Infinity, boss);
      break;
    case EVENT_CLEAVE:
      if (target?.alive && dist(target.pos, boss.pos) <= meleeRange(boss, target)) cleave(world, boss, target);
      again(EVENT_CLEAVE, RISING_GODS.cleave, [10000, 15000]);
      break;
    case EVENT_TAIL_SMASH:
      ai.castFacing = boss.facing;
      stopMoving(world, boss);
      startCast(world, boss, S.tailSmash, 1000, null, tailPoint(boss, boss.facing));
      schedule(ai.timers, rng, t, EVENT_TAIL_SMASH, 22000, 27000);
      break;
    case EVENT_FROST_BREATH:
      if (target) boss.facing = angleTo(boss.pos, target.pos);
      ai.castFacing = boss.facing;
      stopMoving(world, boss);
      startCast(world, boss, ai.lastPhase === "no" ? S.frostBreath : S.frostBreath2, 1500, boss.target);
      again(EVENT_FROST_BREATH, RISING_GODS.breath, [20000, 25000]);
      break;
    case EVENT_UNCHAINED_MAGIC:
      unchain(world, boss);
      schedule(ai.timers, rng, t, EVENT_UNCHAINED_MAGIC, 30000, 35000);
      break;
    case EVENT_ICY_GRIP: { // l.560–566; spell_sindragosa_icy_grip (l.960–985)
      const ices = covers(world);
      // Rising Gods: a breath that would fall between the grip and the burst comes 3 s after it (measured in three of the kills).
      if (rg && left(EVENT_FROST_BREATH) < 7500) { cancel(ai.timers, EVENT_FROST_BREATH); schedule(ai.timers, rng, t, EVENT_FROST_BREATH, 7500, 9000); }
      for (const p of players(world)) if ((ai.marked[p.id] ?? -Infinity) <= t && !hidden(boss.pos, p.pos, ices)) {
        emit(world, { e: "spell", unit: boss.id, spell: S.icyGrip, target: p.id });
        moveJump(world, p, { ...boss.pos }, Math.max(1, dist(p.pos, boss.pos)));
      }
      ai.cold = true;
      schedule(ai.timers, rng, t, EVENT_BLISTERING_COLD, 1000);
      if (left(EVENT_ICE_TOMB) < 7000) { cancel(ai.timers, EVENT_ICE_TOMB); schedule(ai.timers, rng, t, EVENT_ICE_TOMB, 7000); }
      break;
    }
    case EVENT_BLISTERING_COLD:
      emit(world, { e: "say", unit: boss.id, text: SINDRAGOSA.texts.blisteringEmote });
      stopMoving(world, boss);
      ai.castFacing = boss.facing;
      startCast(world, boss, S.blisteringCold, 5000, null);
      if (ai.lastPhase === "yes") { cancel(ai.timers, EVENT_ICY_GRIP); again(EVENT_ICY_GRIP, RISING_GODS.lastGripAgain, [65000, 70000]); }
      break;
    case EVENT_AIR_PHASE: // l.578–605
      emit(world, { e: "say", unit: boss.id, text: SINDRAGOSA.texts.air });
      ai.air = "takeoff";
      ai.airSince = t;
      ai.bombsThrown = 0;
      ai.cold = false;
      boss.fly = true;
      movePoint(world, boss, { ...boss.pos }, SINDRAGOSA.lift, 0, undefined, (boss.z ?? SINDRAGOSA.z) + 20);
      for (const id of LAND_PHASE) cancel(ai.timers, id);
      schedule(ai.timers, rng, t, EVENT_AIR_PHASE, 110000);
      if (rg) schedule(ai.timers, rng, t, EVENT_BEACONS, RISING_GODS.beacons);
      break;
    case EVENT_BEACONS: // Ice Tomb's target selector 69712 (l.425–430, l.1000–1030)
      for (const p of shuffle(rng, players(world).filter((p) => p.id !== (boss.target ?? victim(world, boss)))).slice(0, { "10n": 2, "25n": 5, "10h": 2, "25h": 6 }[world.difficulty])) beacon(world, boss, p);
      schedule(ai.timers, rng, t, EVENT_FROST_BOMB, 7000);
      break;
    case EVENT_FROST_BOMB:
      throwBomb(world, boss);
      if (ai.bombsThrown >= SINDRAGOSA.bombs) schedule(ai.timers, rng, t, EVENT_LAND, SINDRAGOSA.bombFall);
      else schedule(ai.timers, rng, t, EVENT_FROST_BOMB, SINDRAGOSA.bombGap);
      break;
    case EVENT_LAND:
      ai.air = "back";
      movePoint(world, boss, SINDRAGOSA.flyIn, SINDRAGOSA.flight, 0, undefined, SINDRAGOSA.flyIn.z);
      break;
    case EVENT_THIRD_PHASE_CHECK:
      if (ai.air) { schedule(ai.timers, rng, t, EVENT_THIRD_PHASE_CHECK, 5000); break; }
      ai.lastPhase = "yes";
      emit(world, { e: "say", unit: boss.id, text: SINDRAGOSA.texts.phaseTwo });
      schedule(ai.timers, rng, t, EVENT_ICE_TOMB, 7000, 10000);
      cancel(ai.timers, EVENT_ICY_GRIP);
      again(EVENT_ICY_GRIP, RISING_GODS.lastGrip, [35000, 40000]);
      addAura(world, boss, S.mysticBuffet, Infinity, boss);
      ai.nextBuffet = t + 6000;
      break;
    case EVENT_ICE_TOMB: { // l.655–670, LastPhaseIceTombTargetSelector (l.247–280)
      const pool = players(world).filter((p) => p.id !== boss.target && (ai.marked[p.id] ?? -Infinity) <= t && distance3d(p, boss) <= 80 && !hasAura(p, S.frostBeacon));
      if (pool.length) {
        emit(world, { e: "say", unit: boss.id, text: SINDRAGOSA.texts.orbEmote });
        const target = pick(rng, pool);
        emit(world, { e: "spell", unit: boss.id, spell: S.iceTombThrown, target: target.id });
        beacon(world, boss, target);
        if (left(EVENT_ICY_GRIP) < 8000) { cancel(ai.timers, EVENT_ICY_GRIP); schedule(ai.timers, rng, t, EVENT_ICY_GRIP, 8000); }
      }
      again(EVENT_ICE_TOMB, RISING_GODS.tomb, [18000, 22000]);
      break;
    }
  }
}

/** Her flight's arrivals (MovementInform, l.408–460). */
function flight(world: World, boss: Unit): void {
  const ai = her(boss), t = world.time;
  if (!ai.air || boss.move.kind !== "none") return;
  const fly = (to: { x: number; y: number; z: number }, speed: number) => movePoint(world, boss, to, speed, 0, undefined, to.z);
  if (ai.air === "takeoff") { ai.air = "out"; fly(SINDRAGOSA.air, SINDRAGOSA.flight); }
  else if (ai.air === "out") {
    ai.air = "far";
    if (!risingGods(world)) schedule(ai.timers, world.rng, t, EVENT_BEACONS, 0);
    fly(SINDRAGOSA.far, SINDRAGOSA.flight);
  } else if (ai.air === "far") boss.facing = Math.PI;
  else if (ai.air === "back") {
    ai.air = "land";
    const own = RISING_GODS.landed, rg = risingGods(world);
    for (const [id, ours, core] of [
      [EVENT_CLEAVE, own.cleave, [13000, 15000]], [EVENT_TAIL_SMASH, own.tail, [19000, 23000]], [EVENT_FROST_BREATH, own.breath, [7000, 10000]],
      [EVENT_UNCHAINED_MAGIC, own.unchained, [12000, 17000]], [EVENT_ICY_GRIP, own.grip, [35000, 40000]],
    ] as const) { const [from, to] = rg ? ours : core; schedule(ai.timers, world.rng, t, id, from, to); }
    fly({ ...SINDRAGOSA.home, z: SINDRAGOSA.z }, SINDRAGOSA.lift);
  } else if (ai.air === "land") {
    ai.air = null;
    boss.fly = false;
    boss.z = floor(boss.pos);
  }
}

/** What runs on by itself: her aura, the chill's ticks, the magic, the ice, the buffet. */
function hazards(world: World, boss: Unit): void {
  const ai = her(boss), t = world.time;
  if (t >= ai.nextAura) {
    ai.nextAura += 3000;
    for (const p of players(world)) if (distance3d(p, boss) <= SINDRAGOSA.auraRadius) hurt(world, boss, p, S.frostAura, roll(world, "frostAura"), true);
  }
  for (const p of players(world)) {
    const stacks = stacksOf(p, S.chilled);
    if (!stacks) { delete ai.chill[p.id]; continue; }
    if (t < (ai.chill[p.id] ??= t + 2000)) continue;
    ai.chill[p.id]! += 2000;
    hurt(world, boss, p, S.chilled, 1000 * stacks, true);
  }
  instability(world, boss);
  ice(world, boss);
  if (ai.lastPhase === "yes" && t >= ai.nextBuffet) {
    ai.nextBuffet += 6000;
    const ices = covers(world), open = players(world).filter((p) => !hidden(boss.pos, p.pos, ices));
    emit(world, { e: "spell", unit: boss.id, spell: S.buffetStack, target: null });
    for (const p of open) { emit(world, { e: "spell", unit: boss.id, spell: S.buffetStack, target: p.id }); addStack(world, p, S.buffetStack, 8000, boss, 99); }
  }
}

/** Unit::DealDamage: the last phase below 35 % (DamageTaken, l.375–400), and the chill for who hits her with a weapon (70107: 20 %). */
export function damageLands(world: World, source: Unit, unit: Unit, amount: number, extra: DamageExtra, spell: number): number {
  if (unit.kind !== "boss" || unit.ai.script !== "sindragosa") return amount;
  const ai = her(unit);
  if (ai.lastPhase === "no" && unit.hp - amount <= unit.maxHp * 0.35) {
    ai.lastPhase = "due";
    cancel(ai.timers, EVENT_AIR_PHASE);
    schedule(ai.timers, world.rng, world.time, EVENT_THIRD_PHASE_CHECK, 1000);
  }
  if (source.kind === "player" && source.alive && !extra.tick && amount > 0 && !ai.air && physical(spell) && next(world.rng) < 0.2) addStack(world, source, S.chilled, 8000, unit, 99);
  return amount;
}

/** A swing, or a spell of the physical school. */
const physical = (spell: number): boolean => spell === 6603 || recordOf(spell)?.school === 1;

export function died(world: World, unit: Unit): void {
  const boss = queen(world);
  if (unit.kind === "tomb") { const p = world.units[(unit.ai as unknown as TombState).target]; if (p) free(world, p); return; }
  if (unit.kind === "player") { if (boss?.alive && her(boss).engaged) emit(world, { e: "say", unit: boss.id, text: SINDRAGOSA.texts.kill }); return; }
  if (unit.kind !== "boss" || unit.ai.script !== "sindragosa") return;
  emit(world, { e: "say", unit: unit.id, text: SINDRAGOSA.texts.death });
  Object.assign(her(unit), { bombs: [], tombs: [], cold: false });
  for (const u of tombs(world)) despawn(world, u);
  for (const p of inWorld(world)) {
    if (p.kind !== "player") continue;
    for (const spell of [S.frostBeacon, S.iceTomb, S.inTheIce, S.asphyxiation, S.unchainedMagic, S.instability, S.chilled, S.buffetStack]) if (hasAura(p, spell)) removeAura(world, p, spell);
  }
}

/** UpdateAI (l.500–680). */
export const sindragosaAI: System = (world) => {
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
  if (!boss.alive) return;
  flight(world, boss);
  const victimId = updateVictim(world, boss, ai.air !== null);
  const done = endCast(world, boss);
  if (done) finishCast(world, boss, done.spell);
  if (boss.cast) { boss.facing = ai.castFacing; return; }
  if (victimId === null && !ai.air) return;
  const event = due(ai.timers, world.time);
  if (event !== null) execute(world, boss, event);
  if (ai.air || boss.cast || victimId === null) return;
  const target = world.units[victimId]!;
  if (!target.alive || !melee(world, boss, target, SINDRAGOSA.attackTime / (hasAura(boss, S.berserk) ? 2.5 : 1))) return;
  if (strikeHit(world, boss, target, weapon(world, boss)) !== undefined) ai.marked[target.id] = world.time + 30000;
};

// ---- What the raid sees ----

export const airborne = (boss: Unit): boolean => her(boss).air !== null && her(boss).air !== "land";
export const inLastPhase = (boss: Unit): boolean => her(boss).lastPhase === "yes";
export const bombsLeft = (boss: Unit): number => { const ai = her(boss); return ai.air === null || ai.air === "back" || ai.air === "land" ? 0 : SINDRAGOSA.bombs - ai.bombsThrown + ai.bombs.length; };
export const bombs = (world: World): HerState["bombs"] => { const b = queen(world); return b ? her(b).bombs : []; };
/** Blistering Cold's circle, from the moment of the grip. */
export const cold = (world: World): Unit | undefined => { const b = queen(world); return b?.alive && her(b).cold ? b : undefined; };
/** Whether the ice stands between the two (Spell::CheckCast's IsWithinLOSInMap); the tombs themselves are always in sight. */
export const inSight = (world: World, a: Unit, b: Unit): boolean => {
  if (a === b) return true;
  const ices = covers(world).filter((c) => c.id !== a.id && c.id !== b.id);
  return !ices.length || !hidden(a.pos, b.pos, ices);
};

/** Where the bombs may land: the middle of their square (l.558). */
const BOMB_MIDDLE: Vec = { x: 4387.5, y: 2487.5 };

/** Tombs this near to each other stand in one place (yd): two frozen by the same group [I]. */
const TOGETHER = 6;
/** The tombs the raid keeps for the bombs: the place of the last one frozen; everybody hides there and breaks the others meanwhile [I]. */
function kept(world: World): Unit[] {
  const all = tombs(world), last = all.at(-1);
  return last ? all.filter((u) => dist(u.pos, last.pos) <= TOGETHER) : [];
}

/**
 * What this player hides from now and behind what (rule "shelter"): in the air phase the bomb that falls, before it the middle of where the bombs
 * land; in the last phase herself, from `stacks` of Mystic Buffet on until his own have run out, never the one she attacks.
 */
export function shelter(world: World, unit: Unit, stacks: number): Shelter | null {
  const boss = queen(world);
  if (!boss?.alive || entombed(unit)) return null;
  const ices = covers(world);
  if (!ices.length) return null;
  const ai = her(boss);
  if (bombsLeft(boss) > 0) return { from: ai.bombs[0] ? { x: ai.bombs[0].x, y: ai.bombs[0].y } : BOMB_MIDDLE, covers: keptCovers(world, ices) };
  if (ai.lastPhase !== "yes" || ai.cold || boss.target === unit.id) { delete unit.ai.shelters; return null; }
  const own = stacksOf(unit, S.buffetStack);
  if (own >= stacks) unit.ai.shelters = true;
  if (own === 0) delete unit.ai.shelters;
  // Not behind one before her: her breath takes who stands there.
  const aside = ices.filter((c) => Math.abs(Math.atan2(Math.sin(angleTo(boss.pos, c.pos) - boss.facing), Math.cos(angleTo(boss.pos, c.pos) - boss.facing))) > Math.PI / 3);
  return unit.ai.shelters && aside.length ? { from: boss.pos, covers: aside } : null;
}

/** How long the raid spares a tomb in the last phase (ms) and how far down it may be by then: 70 % (casts and bolts under way still hit it) [I]. */
const SPARED = 14000, KEPT = 0.7;
const keptCovers = (world: World, ices: readonly Cover[]): readonly Cover[] => { const ids = new Set(kept(world).map((u) => u.id)); return ices.filter((c) => ids.has(c.id)); };
/**
 * Whether the raid leaves this tomb alone now: out of the bot's sight; in the air phase the kept ones (`kept`) while bombs are still to
 * come; in the last phase one down to 70 % behind which somebody still loses his Mystic Buffet, for 14 s [I].
 */
export function spared(world: World, unit: Unit, tomb: Unit): boolean {
  if (tomb.kind !== "tomb") return false;
  if (!inSight(world, unit, tomb)) return true;
  const boss = queen(world);
  if (!boss?.alive) return false;
  if (bombsLeft(boss) > 0) return kept(world).includes(tomb);
  if (tomb.hp > tomb.maxHp * KEPT) return false;
  const state = tomb.ai as unknown as TombState;
  return her(boss).lastPhase === "yes" && world.time - state.since < SPARED
    && players(world).some((p) => p.ai.shelters === true && stacksOf(p, S.buffetStack) > 0);
}

export { covers };
