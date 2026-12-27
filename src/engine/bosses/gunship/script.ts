// The Icecrown Gunship Battle from the Alliance's side, ported from AzerothCore's script (.pb-build/src/server/scripts/Northrend/IcecrownCitadel/
// boss_icecrown_gunship_battle.cpp, "l." below) with the spell data from Spell.dbc and SpellDifficulty.dbc. The boss is the enemy's ship, Orgrim's
// Hammer: only the cannons on The Skybreaker hurt it. Its crew shoots across, boards The Skybreaker, and a battle-mage freezes the cannons until
// players jump over with their rocket packs and kill him. Figures marked [I] are inferred.

import type { Link } from "../../boss.ts";
import { addUnit, despawn, emit, inWorld, type System } from "../../world.ts";
import type { Unit, World } from "../../types.ts";
import { is25, isHeroic } from "../../types.ts";
import { due, schedule, type Timer } from "../../timers.ts";
import { next, pick, range } from "../../rng.ts";
import { angleTo, dist, type Vec } from "../../geometry.ts";
import { addAura, addStack, addThreat, applyDamage, dealDamage, ENGAGE, hasAura, isUnattackable, removeAura, stacksOf, strike, strikeHit, throughArmor } from "../../combat.ts";
import { creatureAttackPower, endCast, melee, rollWeapon, startCast, updateVictim } from "../../creature.ts";
import { moveJump, movePoint, stopMoving, throwFrom } from "../../movement.ts";
import { aboard, ground, HAMMER, shipAt, SKYBREAKER, type Ship } from "./ground.ts";

type Mode = World["difficulty"];
const by = <T>(n10: T, n25: T, h10: T, h25: T): Record<Mode, T> => ({ "10n": n10, "25n": n25, "10h": h10, "25h": h25 });

/** creature_classlevelstats of a warrior at levels 82 and 83 (basehp2, damage_exp2, attackpower) and the cannon's basehp2 at level 80. */
const W82 = { base: 173.024, attackPower: 782 }, W83 = { base: 177.074, attackPower: 805 }, HP82 = 13481, HP83 = 13945, HP80 = 12600;
const hp = (base: number, m: Record<Mode, number>): Record<Mode, number> => by(base * m["10n"], base * m["25n"], base * m["10h"], base * m["25h"]);
/** The crew's DamageModifier in the database (7.5, 13, 7.5, 7.5 is its placeholder; the Marines have 20). */
const CREW = by(7.5, 13, 7.5, 7.5);
/**
 * On Rising Gods [I]: the boarders' swings on armoured tanks (10H Marine 5041, 25H Reaver 4633, Sergeant 4817 at the median, 7 kills) over the share of a
 * physical hit a tank takes (risingGodsMelee.ts) give 42–64: 45, the same for all of them, as too few were seen to tell them apart.
 */
const CREW_RISING_GODS = 45;

export const GUNSHIP = {
  entry: 37215,
  /** creature_template of both ships' hulls (37215 and 37540 with their difficulty entries). */
  shipHealth: hp(HP83, by(49.4801, 98.96, 56.9, 113.8)),
  z: 467,
  spells: {
    wipeBlast: 70443, victoryBlast: 70444, // the ticks of 72134 and 72137, each quarter of a second
    ride: 46598, blast: 69399, blastHit: 69400, incinerate: 69401, incinerateHit: 69402, overheat: 69487, belowZero: 69705,
    axe: 70161, rocket: 69679, rocketMark: 71371, explosion: 69680,
    wound: 69651, bladestorm: 69652, bladestormHit: 69653, resolve: 69647,
    cleave: 15284, rend: 70309, fury: 69638, taste: 69634,
    experienced: 71188, veteran: 71193, elite: 71195, berserk: 72525,
    rocketPack: 68645, landing: 69193, burst: 69192, channel: 43897, teleport: 70104,
  },
  crew: {
    axe: { entry: 36968, name: "Kor'kron Axethrower", health: hp(HP82, by(8, 16, 11.2, 22.4)), combatReach: 1.5 },
    rocketeer: { entry: 36982, name: "Kor'kron Rocketeer", health: hp(HP82, by(3.5, 7, 4.9, 9.8)), combatReach: 2.25 },
    reaver: { entry: 36957, name: "Kor'kron Reaver", health: hp(HP82, by(8, 16, 11.2, 22.4)), combatReach: 1.5 },
    sergeant: { entry: 36960, name: "Kor'kron Sergeant", health: hp(HP82, by(20, 40, 28, 56)), combatReach: 2.25 },
    mage: { entry: 37117, name: "Kor'kron Battle-Mage", health: hp(HP82, by(15, 60, 21, 84)), combatReach: 2.625 },
  },
  /** 36939 and Muradin 36948 with their difficulty entries. The database gives this one 114.7 in 10H and 72.6 in 25H, Muradin the other way round: his is the order the logs show (10H 14278, 25H 31440 on tanks) [I]. */
  captain: { entry: 36939, health: hp(HP83, by(175, 350, 350, 500)), damage: by(47, 90, 72.6, 114.7), attackTime: 1500, combatReach: 2.25, runSpeed: 12 },
  texts: { intro: 6, board: 7, reavers: 8, axes: 9, rocketeers: 10, mage: 11, victory: 13, wipe: 12 },
  muradinTexts: { pull: 5, answer: 6, board: 8, victory: 13, wipe: 14 },
} as const;
const S = GUNSHIP.spells;
type CrewKind = keyof typeof GUNSHIP.crew;

const ROLLS = {
  axe: by([3800, 4200], [3800, 4200], [5700, 6300], [5700, 6300]),
  explosion: by([6300, 7700], [7200, 8800], [7200, 8800], [9000, 11000]),
  rend: by([3010, 3990], [3010, 3990], [3010, 3990], [3010, 3990]),
} as const satisfies Record<string, Record<Mode, readonly [number, number]>>;
const roll = (world: World, what: keyof typeof ROLLS): number => range(world.rng, ...ROLLS[what][world.difficulty]);

// ---- Where the crew stands (OrgrimsHammerSlotInfo and the spawns on both ships), in each ship's own coordinates ----

const AXES = [[-12.09, 27.66], [-3.17, 28.31], [14.93, 26.18], [24.7, 25.37], [-16.65, 27.6], [-8.08, 28.21], [7.59, 27.42], [20.76, 25.58]] as const;
const ROCKETEERS = [[-11.45, -25.72], [12.3, -25.7], [-0.06, -25.46], [27.62, -23.48]] as const;
const MAGE = [13.585, 0.387] as const, SPAWN = [60.73, 0] as const, CAPTAIN = [36.41, 0.18] as const, EXIT = [-17.557, -0.09] as const, MURADIN = [13.52, -0.16] as const;
const CHANNELERS = [[47.29, -4.31], [47.35, 4.03]] as const;
const CANNONS = [[-6.16, -25.24], [-33.64, -24.07], [-24.66, -24.53], [-15.35, -24.9]] as const;
/** [I] Where the bots leap off and land, at the rails' nearest points; a player's own rocket pack (68645) reaches any place within 40 yd. */
/** The hull stalkers 37547 aboard the ships' maps 672 and 673 (acore_world creature 133935–133961). */
const HULLS = {
  skybreaker: [[-50.1652, 9.71624, 23.5871], [-34.2702, -26.1897, 21.3748], [-41.4456, -7.6475, 20.4975], [-11.6446, -19.8518, 20.8843], [-19.8822, -6.57876, 20.5744], [0.554884, -1.2329, 20.5371], [19.7229, -2.19379, 33.0698], [8.5994, -28.5585, 24.7992], [11.4584, 16.3662, 20.5419], [38.9434, -33.808, 25.3962]],
  hammer: [[53.1563, 29.0877, 44.7302], [-58.1547, 0.748094, 41.8766], [-39.4953, 16.6872, 34.3943], [-27.097, 27.9929, 34.3631], [-15.0316, 12.0216, 33.8629], [9.46182, 16.1523, 35.1091], [27.6276, 27.103, 36.8003], [4.7803, -29.0523, 35.0963], [23.4778, -7.53715, 35.8162], [-5.60755, -6.35065, 34.0036]],
} as const;
const PADS = { skybreaker: aboard(SKYBREAKER, 2, -23), hammer: aboard(HAMMER, 11, 21) } as const;

/** BattleExperienceEvent (l.200): Experienced 100 s after he stands at his place, Veteran 70 s later, Elite 60 s, in heroic Berserk 90 s; what each adds to his damage and his speed (71188, 71193, 71195, 72525). */
const RANKS = [
  { spell: S.experienced, after: 100000, damage: 0.3, haste: 0.2 }, { spell: S.veteran, after: 170000, damage: 0.6, haste: 0.4 },
  { spell: S.elite, after: 230000, damage: 1.2, haste: 0.8 }, { spell: S.berserk, after: 320000, damage: 2.4, haste: 1.6 },
] as const;

const EVENT_BOARD = 1, EVENT_MAGE = 2, EVENT_INTRO_A_6 = 3, EVENT_INTRO_A_7 = 4, EVENT_BOARD_YELL = 5;
export { EVENT_BOARD, EVENT_MAGE };
/** The first boarding party 12 s in, then every minute (l.1000); the first mage not before 45 s (l.1290). */
const BOARDING = { first: 12000, every: 60000, apart: 3000, run: 1400 } as const;
const RESPAWN = 30000;
/** The cannon: 6–10 heat a shot; at 100 it overheats for 2.5 s; one drains each second. A shot leaves at 90 yd/s
 * and falls at 30 yd/s² (SpellMissile.dbc 2675, 2264), [I] on the lower of the two arcs that meet the spot. [I] The bots fire each second (as mod-playerbots') and burn the heat from 90 on. */
const CANNON = { blast: 1500, incinerate: 1000, speed: 90, gravity: 30, every: 1000, burnAt: 90, radius: 8, overheat: 2500 } as const;
/** Rocket Artillery (69679): 5 s of aiming, then 16.5 yd/s; the ship loses 5000 with it (l.2550), 8000 with Burning Pitch, which they throw only while nobody is on the deck. */
const ROCKET = { cast: 5000, every: 9000, speed: 16.5, radius: 4, ship: 5000 } as const;

interface Shot { cannon: number; spell: number; amount: number; at: Vec; lands: number }
interface Rocket { id: number; from: number; at: Vec; lands: number }
interface ShipState {
  script: "gunship"; engaged: boolean; timers: Timer[];
  /** The lost ship blows up: whose blow it is, and its next. */
  blasts?: { won: boolean; unit: number; next: number; until: number };
  /** The places of the shooters: who holds each, and from when a new one comes. */
  slots: { kind: "axe" | "rocketeer"; place: number; unit: number | null; from: number }[];
  /** The boarders on their way. */
  /** When he may call each kind of shooter again. */
  called: Partial<Record<string, number>>;
  coming: { kind: "reaver" | "sergeant"; place: number; at: number }[];
  /** Who is in the air with a rocket pack: its burst (69192, l.2004) shows as he lands. */
  flying: number[];
  mageSaid: boolean; shots: Shot[]; rockets: Rocket[]; laid: number;
}
interface CrewState { script: "gunshipCrew"; place: number; ready: number | null; next: number; aim: Vec | null; storm: { next: number; until: number } | null; stormAt: number; woundAt: number; resolved: boolean }
interface CannonState { script: "gunshipCannon"; driver: number | null; heat: number; ready: number; drain: number }
interface CaptainState { script: "gunshipCaptain"; cleaveAt: number; throwAt: number; bleeds: { target: number; next: number; until: number }[]; tasted: boolean; heals: number; home: Vec; fighting: boolean }

const his = (ship: Unit): ShipState => ship.ai as unknown as ShipState;
const crew = (unit: Unit): CrewState => unit.ai as unknown as CrewState;
const gun = (unit: Unit): CannonState => unit.ai as unknown as CannonState;
const cap = (unit: Unit): CaptainState => unit.ai as unknown as CaptainState;
const of = (world: World, ...kinds: string[]): Unit[] => inWorld(world).filter((u) => kinds.includes(u.kind) && u.alive);
export const hammer = (world: World): Unit | undefined => inWorld(world).find((u) => u.kind === "boss");
export const captain = (world: World): Unit | undefined => of(world, "captain")[0];
export const skybreaker = (world: World): Unit | undefined => inWorld(world).find((u) => u.kind === "skybreaker");
/** The mage who freezes the cannons now. */
export const freezing = (world: World): Unit | undefined => of(world, "mage").find((u) => u.cast || crew(u).storm);
const onShip = (world: World, ship: "skybreaker" | "hammer"): Unit[] => inWorld(world).filter((u) => u.kind === "player" && u.alive && !isUnattackable(u) && shipAt(u.pos) === ship);
const floor = (p: Vec): number => ground(p.x, p.y, 477) ?? GUNSHIP.z;
const at = (ship: Ship, place: readonly [number, number]): Vec => aboard(ship, place[0], place[1]);
const say = (world: World, unit: Unit | undefined, text: number): void => { if (unit) emit(world, { e: "say", unit: unit.id, text }); };

export function spawnShips(world: World): Unit {
  const hull = (kind: string, name: string, ship: Ship, place: readonly [number, number], ai: Record<string, unknown>): Unit => addUnit(world, {
    kind, name, level: 83, pos: at(ship, place), z: floor(at(ship, place)), facing: ship.facing, combatReach: 1, runSpeed: 0, maxHp: Math.ceil(GUNSHIP.shipHealth[world.difficulty]), ai,
  });
  const boss = hull("boss", "Orgrim's Hammer", HAMMER, [3.84, 0.18], {
    script: "gunship", engaged: false, timers: [], coming: [], flying: [], called: {}, mageSaid: false, shots: [], rockets: [], laid: 0,
    slots: [...AXES.slice(0, is25(world) ? 8 : 4).map((_, place) => ({ kind: "axe" as const, place, unit: null, from: 0 })), ...ROCKETEERS.slice(0, is25(world) ? 4 : 2).map((_, place) => ({ kind: "rocketeer" as const, place, unit: null, from: 0 }))],
  } satisfies ShipState as unknown as Record<string, unknown>);
  hull("skybreaker", "The Skybreaker", SKYBREAKER, [-13.14, -0.37], {});
  const officer = (kind: string, name: string, ship: Ship, place: readonly [number, number], facing: number): void => {
    addUnit(world, {
      kind, name, level: 83, pos: at(ship, place), z: floor(at(ship, place)), facing: ship.facing + facing, combatReach: GUNSHIP.captain.combatReach, runSpeed: GUNSHIP.captain.runSpeed, maxHp: Math.ceil(GUNSHIP.captain.health[world.difficulty]),
      ai: { script: "gunshipCaptain", cleaveAt: 0, throwAt: 0, bleeds: [], tasted: false, heals: 0, home: at(ship, place), fighting: false } satisfies CaptainState as unknown as Record<string, unknown>,
    });
  };
  officer("captain", "High Overlord Saurfang", HAMMER, CAPTAIN, Math.PI);
  officer("muradin", "Muradin Bronzebeard", SKYBREAKER, MURADIN, Math.PI);
  for (const place of CANNONS.slice(0, is25(world) ? 4 : 2)) addUnit(world, {
    kind: "cannon", name: "Alliance Gunship Cannon", level: 80, pos: at(SKYBREAKER, place), z: floor(at(SKYBREAKER, place)), facing: SKYBREAKER.facing + 4.71, combatReach: 1, runSpeed: 0, maxHp: Math.ceil(HP80 * 65.5185),
    ai: { script: "gunshipCannon", driver: null, heat: 0, ready: 0, drain: 0 } satisfies CannonState as unknown as Record<string, unknown>,
  });
  for (const ship of ["skybreaker", "hammer"] as const) addUnit(world, { kind: "pad", name: "Rocket Pack", level: 80, pos: { ...PADS[ship] }, z: floor(PADS[ship]), facing: 0, combatReach: 0, runSpeed: 0, maxHp: 1, ai: {} });
  for (const place of CHANNELERS) recruit(world, boss, "mage", 9, at(HAMMER, place)).kind = "channeler";
  return boss;
}

function recruit(world: World, boss: Unit, kind: CrewKind, place: number, pos: Vec): Unit {
  const c = GUNSHIP.crew[kind];
  return addUnit(world, {
    kind, name: c.name, level: 82, pos: { ...pos }, z: floor(pos), facing: HAMMER.facing + Math.PI / 2, combatReach: c.combatReach, runSpeed: 10, maxHp: Math.ceil(c.health[world.difficulty]), summoner: boss.id,
    ai: { script: "gunshipCrew", place, ready: null, next: 0, aim: null, storm: null, stormAt: 0, woundAt: 0, resolved: false } satisfies CrewState as unknown as Record<string, unknown>,
  });
}

/** JustEngagedWith: the ships have met. */
export function engage(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time;
  if (ai.engaged) return;
  ai.engaged = true;
  // EVENT_CHECK_RIFLEMAN and _MORTAR (l.858, l.1194): the shooters are summoned 13 s in.
  for (const slot of ai.slots) slot.from = t + 13000;
  world.combatStart = t;
  schedule(ai.timers, world.rng, t, EVENT_BOARD, BOARDING.first);
  schedule(ai.timers, world.rng, t, EVENT_MAGE, 45000);
  emit(world, { e: "combat", on: true });
  // ACTION_ENEMY_GUNSHIP_TALK (l.1170–1172): SAY_MURADIN_INTRO_6, then Saurfang's SAY_SAURFANG_INTRO_A and SAY_MURADIN_INTRO_7.
  say(world, inWorld(world).find((u) => u.kind === "muradin"), GUNSHIP.muradinTexts.pull);
  schedule(ai.timers, world.rng, t, EVENT_INTRO_A_6, 5000);
  schedule(ai.timers, world.rng, t, EVENT_INTRO_A_7, 11000);
}

// ---- The cannons ----

/** Into the cannon, if it is free and not frozen. */
function mount(world: World, who: Unit, cannon: Unit): boolean {
  const g = gun(cannon);
  if (g.driver !== null || freezing(world) || who.role === "tank" || who.role === "healer") return false;
  g.driver = who.id;
  g.ready = world.time + 1000;
  stopMoving(world, who);
  addAura(world, who, S.ride, Infinity, cannon);
  emit(world, { e: "spell", unit: who.id, spell: S.ride, target: cannon.id });
  return true;
}
function dismount(world: World, cannon: Unit): void {
  const g = gun(cannon), who = g.driver === null ? undefined : world.units[g.driver];
  g.driver = null;
  if (who && hasAura(who, S.ride)) removeAura(world, who, S.ride);
}
const seated = (world: World, who: Unit): Unit | undefined => of(world, "cannon").find((c) => gun(c).driver === who.id);
/** Who sits in which cannon, for the views (BossModule.rides). */
export const rides = (world: World): Record<number, number> => Object.fromEntries(of(world, "cannon").flatMap((c) => { const { driver } = gun(c); return driver === null ? [] : [[driver, c.id]]; }));
/** The free and the own cannon's places for the rule "man"; none while they are frozen. */
export const seats = (world: World): { unit: Unit; driver: number | null }[] => (freezing(world) ? [] : of(world, "cannon").map((unit) => ({ unit, driver: gun(unit).driver })));

function cannonStep(world: World, boss: Unit, cannon: Unit): void {
  const g = gun(cannon), t = world.time;
  if (t >= g.drain) { g.drain = t + 1000; g.heat = Math.max(0, g.heat - 1); }
  const driver = g.driver === null ? undefined : world.units[g.driver];
  if (!driver) return;
  if (!driver.alive) { dismount(world, cannon); return; }
  if (t < g.ready) return;
  g.ready = t + CANNON.every;
  // At a gunner of the other ship where one lives: the blast's 8 yd take him, and the ship is hit all the same (69400's second effect).
  const aim = [...of(world, "rocketeer"), ...of(world, "axe")].filter((u) => crew(u).ready !== null).sort((a, b) => Number(b.kind === "rocketeer") - Number(a.kind === "rocketeer") || a.hp - b.hp || a.id - b.id)[0];
  const burn = g.heat >= CANNON.burnAt, spell = burn ? S.incinerate : S.blast, left = g.heat - 10;
  const amount = burn ? CANNON.incinerate + left * left * 8 : CANNON.blast;
  g.heat = burn ? 0 : g.heat + range(world.rng, 6, 10);
  if (g.heat >= 100) { g.ready = t + CANNON.overheat; addAura(world, cannon, S.overheat, CANNON.overheat, cannon); }
  const to = aim?.pos ?? boss.pos;
  cannon.facing = angleTo(cannon.pos, to);
  emit(world, { e: "spell", unit: cannon.id, spell, target: null, at: { ...to } });
  his(boss).shots.push({ cannon: cannon.id, spell: burn ? S.incinerateHit : S.blastHit, amount, at: { ...to }, lands: t + shotFlight(dist(cannon.pos, to)) });
}

/** ms a shot flies over this many yards (Spell::SelectEffectTraj's delay: the way over the flat part of its speed). */
export function shotFlight(yards: number): number {
  const elevation = Math.asin(Math.min(1, (yards * CANNON.gravity) / CANNON.speed ** 2)) / 2;
  return Math.round((yards / (CANNON.speed * Math.cos(elevation))) * 1000);
}

function shotStep(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time;
  for (const shot of ai.shots.filter((s) => t >= s.lands)) {
    const cannon = world.units[shot.cannon]!;
    applyDamage(world, cannon, boss, shot.spell, shot.amount);
    for (const u of of(world, "axe", "rocketeer", "mage")) if (dist(u.pos, shot.at) <= CANNON.radius + u.combatReach) applyDamage(world, cannon, u, shot.spell, shot.amount);
    if (!boss.alive) return;
  }
  ai.shots = ai.shots.filter((s) => t < s.lands);
}

// ---- The crew ----

const rankOf = (world: World, unit: Unit): (typeof RANKS)[number] | undefined => {
  const since = crew(unit).ready;
  return since === null ? undefined : [...RANKS].reverse().find((r) => world.time >= since + r.after && (r.spell !== S.berserk || isHeroic(world)));
};
function promote(world: World, unit: Unit): { damage: number; haste: number } {
  const rank = rankOf(world, unit);
  if (rank && !hasAura(unit, rank.spell)) {
    for (const r of RANKS) if (hasAura(unit, r.spell)) removeAura(world, unit, r.spell);
    emit(world, { e: "spell", unit: unit.id, spell: rank.spell, target: unit.id });
    addAura(world, unit, rank.spell, Infinity, unit);
  }
  return { damage: 1 + (rank?.damage ?? 0), haste: 1 + (rank?.haste ?? 0) + (hasAura(unit, S.resolve) ? 0.6 : 0) };
}

/** Its list holds the players it may attack (CanAIAttack: those on this ship), and no others. */
function keepList(world: World, unit: Unit, ship: "skybreaker" | "hammer"): Unit[] {
  const there = onShip(world, ship), ids = new Set(there.map((u) => u.id));
  for (const id of Object.keys(unit.threat)) if (!ids.has(Number(id)) && world.units[Number(id)]?.kind === "player") { delete unit.threat[Number(id)]; if (unit.threatTemp) delete unit.threatTemp[Number(id)]; }
  for (const p of there) if (unit.threat[p.id] === undefined) addThreat(unit, p, 0, ENGAGE);
  return there;
}

function crewStep(world: World, boss: Unit, unit: Unit): void {
  const ai = crew(unit), t = world.time;
  if (unit.kind === "channeler") return;
  if (ai.ready === null) {
    if (unit.move.kind !== "none") return;
    ai.ready = t;
    ai.next = t + (unit.kind === "rocketeer" ? 0 : 2000);
    if (unit.kind === "mage") { startCast(world, unit, S.belowZero, 500, null); return; }
  }
  if (unit.kind === "mage") {
    if (endCast(world, unit)) {
      // Below Zero: every cannon frozen, its gunner thrown out, its heat gone (l.2560), as long as he lives.
      ai.storm = { next: 0, until: Infinity };
      for (const c of of(world, "cannon")) { dismount(world, c); gun(c).heat = 0; addAura(world, c, S.belowZero, Infinity, unit); }
    }
    return;
  }
  const rank = promote(world, unit);
  if (unit.kind === "axe") {
    const there = keepList(world, unit, "skybreaker"), done = endCast(world, unit);
    if (done && done.target !== null && world.units[done.target]!.alive) { const p = world.units[done.target]!; emit(world, { e: "spell", unit: unit.id, spell: S.axe, target: p.id }); dealDamage(world, unit, p, S.axe, throughArmor(p, unit.level, roll(world, "axe") * rank.damage)); }
    if (!there.length) return;
    const id = updateVictim(world, unit, false);
    if (unit.cast || t < ai.next) return;
    const target = id === null ? there.sort((a, b) => dist(a.pos, unit.pos) - dist(b.pos, unit.pos) || a.id - b.id)[0]! : world.units[id]!;
    unit.facing = angleTo(unit.pos, target.pos);
    if (startCast(world, unit, S.axe, 2000 / rank.haste, target.id)) ai.next = t + 2000 / rank.haste;
    return;
  }
  if (unit.kind === "rocketeer") {
    if (endCast(world, unit) && ai.aim) {
      emit(world, { e: "spell", unit: unit.id, spell: S.rocket, target: null, at: { ...ai.aim } });
      his(boss).rockets.push({ id: 700 + his(boss).laid++, from: unit.id, at: ai.aim, lands: t + (dist(unit.pos, ai.aim) / ROCKET.speed) * 1000 });
      ai.aim = null;
    }
    const there = onShip(world, "skybreaker");
    if (unit.cast || t < ai.next || !there.length) return;
    ai.next = t + ROCKET.every;
    ai.aim = { ...pick(world.rng, there).pos };
    unit.facing = angleTo(unit.pos, ai.aim);
    startCast(world, unit, S.rocket, ROCKET.cast, null);
    return;
  }
  // The boarders.
  const there = keepList(world, unit, "skybreaker"), id = updateVictim(world, unit, false);
  if (!there.length) return;
  if (!ai.resolved && unit.hp <= unit.maxHp / 4) { ai.resolved = true; emit(world, { e: "spell", unit: unit.id, spell: S.resolve, target: unit.id }); addAura(world, unit, S.resolve, 30000, unit); }
  if (id === null) { there.sort((a, b) => dist(a.pos, unit.pos) - dist(b.pos, unit.pos) || a.id - b.id); addThreat(unit, there[0]!, 1, ENGAGE); return; }
  const target = world.units[id]!, hit = (factor: number): number => rollWeapon(world.rng, { base: W82.base, attackPower: creatureAttackPower(unit, W82.attackPower), damageModifier: world.profile === "rising-gods" ? CREW_RISING_GODS : CREW[world.difficulty], attackTime: 2000 }) * rank.damage * factor;
  if (unit.kind === "sergeant") {
    if (ai.storm) {
      if (t >= ai.storm.until) ai.storm = null;
      else {
        if (t >= ai.storm.next) { ai.storm.next += 1000; emit(world, { e: "spell", unit: unit.id, spell: S.bladestormHit, target: null }); for (const p of there) if (dist(p.pos, unit.pos) <= STORM + p.combatReach) strike(world, unit, p, hit(0.5), S.bladestormHit); }
        melee(world, unit, target, Infinity);
        return;
      }
    }
    if (!ai.stormAt) { ai.stormAt = t + range(world.rng, 13000, 18000); ai.woundAt = t + range(world.rng, 5000, 10000); }
    if (t >= ai.stormAt) {
      ai.stormAt = t + range(world.rng, 25000, 30000);
      ai.storm = { next: t + 1000, until: t + 6000 };
      addAura(world, unit, S.bladestorm, 6000, unit);
      emit(world, { e: "spell", unit: unit.id, spell: S.bladestorm, target: unit.id });
      return;
    }
    if (t >= ai.woundAt && dist(unit.pos, target.pos) <= 5 + unit.combatReach + target.combatReach) {
      ai.woundAt = t + range(world.rng, 7000, 13000);
      emit(world, { e: "spell", unit: unit.id, spell: S.wound, target: target.id });
      strike(world, unit, target, hit(2), S.wound);
      if (target.alive) { addAura(world, target, S.wound, 10000, unit); const held = target.auras.find((a) => a.spell === S.wound); if (held) held.healing = isHeroic(world) ? -40 : -25; }
    }
  }
  if (target.alive && melee(world, unit, target, 2000 / rank.haste)) strikeHit(world, unit, target, hit(1));
}
/** [I] Bladestorm's reach (69653 has no radius of its own). */
const STORM = 8;

function rocketStep(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time, own = skybreaker(world);
  for (const r of ai.rockets.filter((x) => t >= x.lands)) {
    const from = world.units[r.from]!;
    emit(world, { e: "spell", unit: from.id, spell: S.explosion, target: null, at: { ...r.at } });
    for (const p of onShip(world, "skybreaker")) {
      if (dist(p.pos, r.at) > ROCKET.radius + p.combatReach) continue;
      dealDamage(world, from, p, S.explosion, roll(world, "explosion"));
      if (isHeroic(world) && p.alive && !hasAura(p, S.ride)) throwFrom(world, p, r.at, 7.5, 11.5); // 69688, 69689: 75/10 along, 115/10 up
    }
    if (own?.alive) applyDamage(world, from, own, S.explosion, ROCKET.ship);
  }
  ai.rockets = ai.rockets.filter((x) => t < x.lands);
}

/** The shooters' places are filled again half a minute after a death (l.560); the boarders' at each wave, when theirs are dead (l.700). */
function muster(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time;
  for (const slot of ai.slots) {
    const holder = slot.unit === null ? undefined : world.units[slot.unit]!;
    if (holder && !holder.alive) { slot.unit = null; slot.from = t + RESPAWN; }
    if (slot.unit !== null || t < slot.from) continue;
    const unit = recruit(world, boss, slot.kind, slot.place, at(HAMMER, SPAWN));
    slot.unit = unit.id;
    // EVENT_CHECK_RIFLEMAN and _MORTAR (l.1021–1042): he calls them, each at most every 5 s.
    if (t >= (ai.called[slot.kind] ?? 0)) { say(world, captain(world), GUNSHIP.texts[slot.kind === "axe" ? "axes" : "rocketeers"]); ai.called[slot.kind] = t + 5000; }
    movePoint(world, unit, at(HAMMER, (slot.kind === "axe" ? AXES : ROCKETEERS)[slot.place]!), unit.runSpeed);
  }
  const event = due(ai.timers, t);
  if (event === EVENT_BOARD) {
    schedule(ai.timers, world.rng, t, EVENT_BOARD, BOARDING.every);
    say(world, captain(world), GUNSHIP.texts.reavers);
    schedule(ai.timers, world.rng, t, EVENT_BOARD_YELL, 6000);
    const reavers = is25(world) ? 4 : 2, sergeants = is25(world) ? 2 : 1;
    const held = new Set(of(world, "reaver", "sergeant").map((u) => crew(u).place));
    for (let place = 0; place < reavers + sergeants; place++) if (!held.has(place)) ai.coming.push({ kind: place < reavers ? "reaver" : "sergeant", place, at: t + place * BOARDING.apart + BOARDING.run });
  } else if (event === EVENT_INTRO_A_6) say(world, captain(world), GUNSHIP.texts.intro);
  else if (event === EVENT_INTRO_A_7) say(world, of(world, "muradin")[0], GUNSHIP.muradinTexts.answer);
  else if (event === EVENT_BOARD_YELL) say(world, of(world, "muradin")[0], GUNSHIP.muradinTexts.board);
  else if (event === EVENT_MAGE) {
    if (boss.hp >= boss.maxHp * 0.9) schedule(ai.timers, world.rng, t, EVENT_MAGE, 1000);
    else {
      say(world, captain(world), GUNSHIP.texts.mage);
      const mage = recruit(world, boss, "mage", 8, at(HAMMER, SPAWN));
      movePoint(world, mage, at(HAMMER, MAGE), 12);
    }
  }
  for (const c of ai.coming.filter((x) => t >= x.at)) {
    const way = next(world.rng) * 2 * Math.PI, exit = at(SKYBREAKER, EXIT), pos = { x: exit.x + 2 * Math.cos(way), y: exit.y + 2 * Math.sin(way) };
    const unit = recruit(world, boss, c.kind, c.place, pos);
    crew(unit).ready = t;
    emit(world, { e: "teleport", unit: unit.id, pos: { ...pos }, z: unit.z ?? GUNSHIP.z, facing: unit.facing });
    emit(world, { e: "spell", unit: unit.id, spell: S.teleport, target: unit.id }); // l.1636
  }
  ai.coming = ai.coming.filter((x) => t < x.at);
}

// ---- The captains ----

const captainWeapon = (world: World, who: Unit): number => rollWeapon(world.rng, { base: W83.base, attackPower: creatureAttackPower(who, W83.attackPower), damageModifier: GUNSHIP.captain.damage[world.difficulty], attackTime: GUNSHIP.captain.attackTime })
  * (1 + stacksOf(who, S.fury) * (isHeroic(world) ? 0.12 : 0.1));

/** High Overlord Saurfang (l.1000–1290): whoever stands on his ship; Battle Fury with every hit, Cleave, Rending Throw at one out of his reach, Taste of Blood below 65 %. */
function captainStep(world: World, who: Unit): void {
  const ai = cap(who), t = world.time;
  for (const b of ai.bleeds) {
    const p = world.units[b.target]!;
    if (!p.alive || t > b.until) { b.until = -1; continue; }
    if (t >= b.next) { b.next += 3000; dealDamage(world, who, p, S.rend, 2000, { tick: true }); }
  }
  ai.bleeds = ai.bleeds.filter((b) => b.until >= 0);
  if (ai.heals && t >= ai.heals) {
    who.hp = Math.min(who.maxHp, Math.round(who.hp + who.maxHp * 0.05));
    ai.heals = hasAura(who, S.taste) ? t + 2000 : 0;
  }
  const there = keepList(world, who, "hammer"), id = updateVictim(world, who, false);
  if (!there.length) {
    if (ai.fighting) { ai.fighting = false; ai.tasted = false; movePoint(world, who, ai.home, who.runSpeed); }
    return;
  }
  if (!ai.fighting) { ai.fighting = true; ai.cleaveAt = t + range(world.rng, 3000, 6000); ai.throwAt = t + 2000; say(world, who, GUNSHIP.texts.board); }
  if (id === null) { there.sort((a, b) => dist(a.pos, who.pos) - dist(b.pos, who.pos) || a.id - b.id); addThreat(who, there[0]!, 1, ENGAGE); return; }
  const target = world.units[id]!;
  if (!ai.tasted && who.hp < who.maxHp * 0.65) { ai.tasted = true; ai.heals = t + 2000; emit(world, { e: "spell", unit: who.id, spell: S.taste, target: who.id }); addAura(world, who, S.taste, 10000, who); }
  const near = dist(who.pos, target.pos) <= 5 + who.combatReach + target.combatReach;
  if (!near && t >= ai.throwAt) {
    ai.throwAt = t + 2000;
    emit(world, { e: "spell", unit: who.id, spell: S.rend, target: target.id });
    dealDamage(world, who, target, S.rend, roll(world, "rend"));
    if (target.alive) { addAura(world, target, S.rend, 18000, who); ai.bleeds.push({ target: target.id, next: t + 3000, until: t + 18000 }); }
  }
  if (near && t >= ai.cleaveAt) {
    ai.cleaveAt = t + range(world.rng, 4000, 8000);
    emit(world, { e: "spell", unit: who.id, spell: S.cleave, target: target.id });
    for (const p of [target, ...there.filter((u) => u !== target && dist(u.pos, target.pos) <= 5)].slice(0, 3)) strike(world, who, p, captainWeapon(world, who) * 1.1, S.cleave);
  }
  if (target.alive && melee(world, who, target, GUNSHIP.captain.attackTime)) { strikeHit(world, who, target, captainWeapon(world, who)); addStack(world, who, S.fury, 16000, who, 99); }
}

/** Muradin (l.1420) helps against the boarders. [I] He draws none of them: only players stand on their lists. */
function muradinStep(world: World): void {
  const who = of(world, "muradin")[0];
  if (!who) return;
  const prey = of(world, "sergeant", "reaver").sort((a, b) => dist(a.pos, who.pos) - dist(b.pos, who.pos) || a.id - b.id)[0];
  if (!prey) { if (who.move.kind === "chase") stopMoving(world, who); if (who.move.kind === "none" && dist(who.pos, cap(who).home) > 2) movePoint(world, who, cap(who).home, who.runSpeed); return; }
  if (melee(world, who, prey, GUNSHIP.captain.attackTime)) { applyDamage(world, who, prey, 0, captainWeapon(world, who) * ARMOR); addStack(world, who, S.fury, 16000, who, 99); }
}
/** The crew's armour (10356 at level 82) against a level 83 (Unit::CalcArmorReducedDamage). */
const ARMOR = 1 - 10356 / (10356 + 467.5 * 83 - 22167.5);

export const gunshipAI: System = (world) => {
  const boss = hammer(world), own = skybreaker(world), blasts = boss && his(boss).blasts;
  if (blasts && world.time >= blasts.next && blasts.next <= blasts.until) { blasts.next += 250; blast(world, blasts.unit, blasts.won); }
  if (!boss?.alive || !own?.alive) return;
  if (!his(boss).engaged) {
    if (!world.run || world.run.counting) return;
    engage(world, boss);
  }
  muster(world, boss);
  for (const u of of(world, ...Object.keys(GUNSHIP.crew))) crewStep(world, boss, u);
  for (const c of of(world, "cannon")) cannonStep(world, boss, c);
  shotStep(world, boss);
  if (!boss.alive) return;
  rocketStep(world, boss);
  const ai = his(boss);
  for (const id of ai.flying) {
    const who = world.units[id]!;
    if (who.alive && who.move.kind !== "point") emit(world, { e: "spell", unit: id, spell: S.burst, target: null });
  }
  ai.flying = ai.flying.filter((id) => world.units[id]!.alive && world.units[id]!.move.kind === "point");
  const saurfang = captain(world);
  if (saurfang) captainStep(world, saurfang);
  muradinStep(world);
};

// ---- What the engine asks ----

/** The ships take the guns' damage alone; Saurfang never falls below one health (l.1100), and half lands under Taste of Blood. */
export function damageLands(_world: World, source: Unit, unit: Unit, amount: number): number {
  if (unit.kind === "boss") return source.kind === "cannon" ? amount : 0;
  if (unit.kind !== "captain") return amount;
  return Math.max(0, Math.min(unit.hp - 1, hasAura(unit, S.taste) ? amount / 2 : amount));
}

/** One tick of 72137 or 72134 at every hull stalker. */
function blast(world: World, unit: number, won: boolean): void {
  const ship = won ? HAMMER : SKYBREAKER;
  for (const [x, y, z] of won ? HULLS.hammer : HULLS.skybreaker) {
    const spot = at(ship, [x, y]), from = { ...spot, z: ship.pos[2] + z };
    emit(world, { e: "spell", unit, spell: won ? S.victoryBlast : S.wipeBlast, target: null, at: spot, z: from.z, from });
  }
}

export function died(world: World, unit: Unit): void {
  const boss = hammer(world);
  if (!boss) return;
  if (unit.kind === "mage") {
    for (const c of of(world, "cannon")) if (hasAura(c, S.belowZero)) removeAura(world, c, S.belowZero);
    if (boss.alive) schedule(his(boss).timers, world.rng, world.time, EVENT_MAGE, 30000, 33500);
    return;
  }
  if (unit.kind !== "boss" && unit.kind !== "skybreaker") return;
  const won = unit.kind === "boss";
  say(world, of(world, "muradin")[0], won ? GUNSHIP.muradinTexts.victory : GUNSHIP.muradinTexts.wipe);
  say(world, captain(world), won ? GUNSHIP.texts.victory : GUNSHIP.texts.wipe);
  for (const c of of(world, "cannon")) dismount(world, c);
  // l.603–613: every hull stalker (37547) of the ship that is lost blows up, 72137's 18 s or 72134's 8 s long.
  his(boss).blasts = { won, unit: unit.id, next: world.time + 250, until: world.time + (won ? 18000 : 8000) };
  blast(world, unit.id, won);
  Object.assign(his(boss), { shots: [], rockets: [], coming: [], flying: [] });
  for (const u of of(world, ...Object.keys(GUNSHIP.crew), "channeler")) despawn(world, u);
}

/** Won with the Hammer; lost with The Skybreaker, or with nobody left on its deck (l.480). */
export function over(world: World): "boss" | "raid" | null {
  const boss = hammer(world), own = skybreaker(world), players = inWorld(world).filter((u) => u.kind === "player");
  if (!boss || !players.length) return null;
  if (!boss.alive) return "boss";
  return !own?.alive || !players.some((u) => u.alive) ? "raid" : null;
}

/** Whom a player fights on this side: on the Hammer Saurfang, on The Skybreaker the enemy's ship. */
export const bossFor = (world: World, unit: Unit): Unit | undefined => (shipAt(unit.pos) === "hammer" ? captain(world) : undefined) ?? hammer(world);

export const pads = (world: World): Unit[] => of(world, "pad");

/** At a pad: over to the other ship with the rocket pack; at a cannon: into it, or out of it again. */
export function use(world: World, who: Unit, what: Unit): boolean {
  const boss = hammer(world);
  if (!boss?.alive || !his(boss).engaged || !who.alive) return false;
  const seat = seated(world, who);
  if (seat) { if (who.ai.controlled !== true) return false; dismount(world, seat); return true; }
  if (dist(who.pos, what.pos) > 5) return false;
  if (what.kind === "cannon") return mount(world, who, what);
  if (what.kind !== "pad" || who.move.kind === "point" && who.move.jump) return false;
  const to = shipAt(who.pos) === "hammer" ? PADS.skybreaker : PADS.hammer;
  const land = { x: to.x + (next(world.rng) - 0.5) * 5, y: to.y + (next(world.rng) - 0.5) * 3 };
  const spot = ground(land.x, land.y, 477) === undefined ? to : land;
  emit(world, { e: "spell", unit: who.id, spell: S.rocketPack, target: null, at: { ...spot } });
  if (who.ai.controlled === true) {
    // [I] The human's own movement does not fly yet: he is over at once.
    who.pos = { ...spot }; who.z = floor(spot);
    emit(world, { e: "teleport", unit: who.id, pos: { ...spot }, z: who.z, facing: who.facing });
    emit(world, { e: "spell", unit: who.id, spell: S.burst, target: null });
  } else {
    moveJump(world, who, spot, 28);
    his(boss).flying.push(who.id);
    if (who.move.kind === "point") who.move.over = true;
  }
  return true;
}

/** What burns: where a rocket will land, and a sergeant's Bladestorm. */
export function burning(world: World): { id: number; pos: Vec; radius: number; spell: number; lands?: true }[] {
  const boss = hammer(world);
  if (!boss?.alive) return [];
  return [
    ...his(boss).rockets.map((r) => ({ id: r.id, pos: r.at, radius: ROCKET.radius + 1.5, spell: S.rocketMark, lands: true as const })),
    ...of(world, "sergeant").filter((u) => crew(u).storm).map((u) => ({ id: u.id, pos: u.pos, radius: STORM + 1.5, spell: S.bladestorm })),
  ];
}

/** The mages in their houses, channelling at nobody (43897, l.1821). */
export const links = (world: World): Link[] => of(world, "channeler").map((u) => ({ from: u.id, to: [], spell: S.channel, kit: "channel" }));
