// The Lich King, ported from AzerothCore's script (.pb-build/src/server/scripts/Northrend/IcecrownCitadel/boss_the_lich_king.cpp, "l."
// below) with the spell data from Spell.dbc and SpellDifficulty.dbc. Three phases with two transitions between them, each under Remorseless
// Winter; at 10 % the raid has won (scene.ts has the ending). Figures marked [I] are inferred.

import { addUnit, despawn, emit, inWorld, type System } from "../../world.ts";
import type { Front, Link, SkyLight } from "../../boss.ts";
import type { Unit, World } from "../../types.ts";
import { is25, isHeroic } from "../../types.ts";
import { cancel, due, schedule, type Timer } from "../../timers.ts";
import { next, pick, range, shuffle } from "../../rng.ts";
import { angleTo, dist, moveTowards, offset, type Vec } from "../../geometry.ts";
import {
  addAura, addStack, addThreat, aggroRange, applyDamage, armorReduction, dealDamage, ENGAGE, hasAura, isUnattackable, kill, meleeRange, removeAura, stacksOf, strike, strikeHit, victim,
  type DamageExtra,
} from "../../combat.ts";
import { creatureAttackPower, endCast, melee, moduleCastRefusal, rollWeapon, startCast, updateVictim } from "../../creature.ts";
import { chase, movePoint, stopMoving, throwFrom } from "../../movement.ts";
import { raidUnits } from "../../pet.ts";
import { samePhase } from "../../phase.ts";
import { reach } from "../../models.ts";
import { CENTRE, ground } from "./ground.ts";
import { falls } from "./scene.ts";
import { formationFor, kiteFormation, placeIn, stepAside, straightOut, TANK_SIDE, wayOut, winterFormation, type Circle, type Formation, type Goer } from "./defile.ts";
import { meleeModifier } from "../risingGodsMelee.ts";

type Mode = World["difficulty"];
const by = <T>(n10: T, n25: T, h10: T, h25: T): Record<Mode, T> => ({ "10n": n10, "25n": n25, "10h": h10, "25h": h25 });
/** creature_classlevelstats: basehp2, and damage_exp2 with attackpower, by level and class. */
const HP80 = 12600, HP83 = 13945;
const W80 = { base: 164.924, attackPower: 642 }, P80 = { base: 164.924, attackPower: 608 }, W83 = { base: 177.074, attackPower: 805 };

export const LICH_KING = {
  entry: 36597,
  level: 83,
  combatReach: 5.5,
  health: by(HP83 * 1250, HP83 * 4375, HP83 * 2112.5, HP83 * 7397),
  damageModifier: by(139, 276.1, 244.3, 492.9),
  weapon: W83,
  attackTime: 1500,
  runSpeed: 7 * 1.71429,
  /** Where he stands once his speech is over (l.1395 ff.); the throne itself is not fought at. */
  home: { x: 465.073, y: -2123.47 } as Vec,
  centre: CENTRE as Vec,
  z: 840.857,
  facing: 0,
  texts: { winter: 4, quake: 5, valkyr: 6, harvest: 7, escape: 8, fed: 9, kill: 10, berserk: 11, defile: 12, plague: 13, aggro: 3 },
  spells: {
    infest: 70541,
    plague: 70337,              // Necrotic Plague; its jumps run under the same id here [I]
    plagueJump: 70338,          // a jump's own go (l.1897), for its look
    plagueSiphon: 74074,
    trapArming: 73530, iceSphere: 69104, shadowTrap: 73539, shadowTrapHit: 73529,
    winter: 68981, winterHit: 68983,
    quake: 72262,
    pain: 72133,
    ragingSpirit: 69200,
    lifeSiphonHeal: 73489,
    soulShriek: 69242,
    icePulse: 69099, icePulseFlies: 69092, iceBurst: 69108,
    defile: 72762, defileHit: 72754,
    soulReaper: 69409, soulReaperHaste: 69410,
    valkyr: 69037, carry: 68985, lifeSiphon: 73488,
    vileSpirits: 70498, vileSpiritFlies: 70497, spiritBurst: 70503,
    ghouls: 70358, horror: 70372, // what he casts to raise them (l.1051, l.1056)
    harvestSoul: 68980, harvestSouls: 73654, harvestedSoul: 72679,
    harvestFlies: 71440,        // its soul flies to him (71372's trigger)
    harvestVisual: 71372,       // as the sword takes someone in (l.3025)
    inSword: 72546,             // on whoever is inside (l.3030); heroic: 73655 (l.3032)
    inSwordHeroic: 73655,
    terenasLoses: 72572,        // l.3126, l.3159
    lightsFavor: 69382, darkHunger: 69383, soulRip: 69397, restoreSoul: 72595, restoreSouls: 73650, destroySoul: 74086,
    explosion: 73576,
    shockwave: 72149, enrage: 72143, frenzy: 28747,
    berserk: 47008,
  },
  winterRadius: 45,
  /** The platform's outer ring falls at Quake; what stays is this far round the middle (ground.json: r 46–47). */
  inner: 47.5,
  defileRadius: 10,
  /**
   * Where the Val'kyrs let go: the world triggers 22515 on the outer ring, r 64–68, and their height. Those more than 5 yd above the platform
   * 202161 (spawned at z 836.607) count (l.2480), so the ones at 845.878, not the inner ones at 840.94.
   */
  drop: 66, dropZ: 845.878,
} as const;

const S = LICH_KING.spells;

/** Rising Gods where its kills differ from AzerothCore (tests/fixtures/uwu/the-lich-king): the Raging Spirits' gap in the second transition. */
const RISING_GODS = { spirit: 18000 } as const;

export type AddKind = "horror" | "ghoul" | "ragingSpirit" | "sphere" | "valkyr" | "vileSpirit" | "wickedSpirit" | "warden" | "terenas";
interface AddFigures { name: string; entry: number; level: number; health: Record<Mode, number>; weapon: { base: number; attackPower: number }; damage: Record<Mode, number>; combatReach: number; run: number }
const same = (v: number) => by(v, v, v, v);
const hp = (base: number, m: Record<Mode, number>): Record<Mode, number> => by(base * m["10n"], base * m["25n"], base * m["10h"], base * m["25h"]);
/** creature_template's HealthModifier and DamageModifier by difficulty, creature_model_info's CombatReach, 7 yd/s × speed_run. */
export const ADDS: Record<AddKind, AddFigures> = {
  horror: { name: "Shambling Horror", entry: 37698, level: 83, health: hp(HP83, by(143.421, 286.841, 215.131, 430.262)), weapon: W83, damage: by(50, 131.9, 90.5, 214.8), combatReach: 2, run: 8 },
  ghoul: { name: "Drudge Ghoul", entry: 37695, level: 80, health: hp(HP80, by(20, 40, 30, 60)), weapon: W80, damage: by(8.5, 20.7, 13.2, 29.43), combatReach: 1.25, run: 7 },
  ragingSpirit: { name: "Raging Spirit", entry: 36701, level: 83, health: hp(HP83, by(53.968, 190.477, 88, 297.6)), weapon: W83, damage: by(66.4, 152.4, 95.2, 219.2), combatReach: 2, run: 10 },
  sphere: { name: "Ice Sphere", entry: 36633, level: 80, health: hp(HP80, by(0.47619, 1.42857, 1.19048, 4.28571)), weapon: W80, damage: same(1), combatReach: 1, run: 7 * 0.428571 },
  valkyr: { name: "Val'kyr Shadowguard", entry: 36609, level: 80, health: hp(HP80, by(35.7143, 55, 112.5, 237.5)), weapon: W80, damage: same(1), combatReach: 8, run: 7 * 0.7 },
  vileSpirit: { name: "Vile Spirit", entry: 37799, level: 80, health: hp(HP80, by(5.23809, 15.873, 7.14286, 21.4286)), weapon: W80, damage: same(1), combatReach: 1.5, run: 7 },
  wickedSpirit: { name: "Wicked Spirit", entry: 39190, level: 80, health: hp(HP80, by(0.15873, 0.47619, 0.31746, 0.634921)), weapon: W80, damage: same(1), combatReach: 1.5, run: 7 * 0.55 },
  warden: { name: "Spirit Warden", entry: 36824, level: 83, health: same(HP83 * 20), weapon: W83, damage: same(20), combatReach: 1.5, run: 7 },
  terenas: { name: "Terenas Menethil", entry: 36823, level: 80, health: same(HP80 * 25), weapon: P80, damage: same(14.2), combatReach: 2, run: 7 },
};
const ADD_KINDS = Object.keys(ADDS) as AddKind[];

/** The spells' rolls by difficulty (Spell.dbc). The stream names the 10-normal ids. */
export const ROLLS = {
  infest: by([6598, 7402], [9425, 10575], [11782, 13218], [17672, 19828]),
  winterHit: by([7069, 7931], [9425, 10575], [9425, 10575], [14138, 15862]),
  pain: by([2828, 3172], [4713, 5287], [4713, 5287], [7540, 8460]),
  soulShriek: by([18850, 21150], [28275, 31725], [28275, 31725], [42413, 47587]),
  icePulse: by([2828, 3172], [4713, 5287], [4713, 5287], [7540, 8460]),
  iceBurst: by([9425, 10575], [14138, 15862], [14138, 15862], [28275, 31725]),
  shadowTrap: by([23563, 26437], [23563, 26437], [23563, 26437], [23563, 26437]),
  lifeSiphon: by([1850, 2150], [1850, 2150], [1850, 2150], [4625, 5375]),
  spiritBurst: by([18850, 21150], [23563, 26437], [28275, 31725], [35100, 36900]),
  explosion: by([14138, 15862], [14138, 15862], [18850, 21150], [23563, 26437]),
} as const satisfies Record<string, Record<Mode, readonly [number, number]>>;
type Roll = keyof typeof ROLLS;
const roll = (world: World, spell: Roll): number => range(world.rng, ...ROLLS[spell][world.difficulty]);

/** The same number at every hit. */
const INFEST_TICK = by(1000, 1000, 1500, 2000), PLAGUE_TICK = by(50000, 100000, 75000, 150000), PAIN_TICK = by(500, 800, 800, 1200);
const DEFILE = by(3000, 5000, 6500, 10000), REAPER = by(50000, 60000, 60000, 70000), HARVEST = by(7500, 15000, 10000, 20000), HARVEST_ALL = by(2000, 2000, 2500, 4000);
/** Harvested Soul 72679, 74318: his damage for each soul Frostmourne keeps (normal), 15 s. */
const FED = by(1, 2, 5, 5);

export const EVENT_BERSERK = 1, EVENT_HORROR = 2, EVENT_GHOULS = 3, EVENT_INFEST = 4, EVENT_PLAGUE = 5, EVENT_TRAP = 6, EVENT_QUAKE = 7, EVENT_PAIN = 8, EVENT_SPHERE = 9, EVENT_SPIRIT = 10,
  EVENT_VALKYR = 11, EVENT_REAPER = 12, EVENT_DEFILE = 13, EVENT_VILE = 14, EVENT_HARVEST = 15, EVENT_START_ATTACK = 16;
/** What a new phase cancels (EVENT_GROUP_ABILITIES). */
const ABILITIES = [EVENT_HORROR, EVENT_GHOULS, EVENT_INFEST, EVENT_PLAGUE, EVENT_TRAP, EVENT_PAIN, EVENT_SPHERE, EVENT_SPIRIT, EVENT_VALKYR, EVENT_REAPER, EVENT_DEFILE, EVENT_VILE, EVENT_HARVEST];

/** Frostmourne: a phase of its own, so that nobody outside sees, heals or hits who is inside (they are 400 yd apart in the game). */
const SWORD_PHASE = 32;
const SWORD = {
  middle: { x: 495.708, y: -2523.76 } as Vec, z: 1050, floor: 1049.9, facing: 3.1765,
  arrive: { x: 514, y: -2523 } as Vec,
  terenas: { x: 495.5542, y: -2517.012 } as Vec, warden: { x: 495.3406, y: -2529.983 } as Vec,
  /** The room's floor for the bots: its rim is at about 26 yd. */
  radius: 24,
  spirits: [
    [491.7, -2532.5], [494.3, -2511.4], [485, -2527.7], [490.4, -2504.3], [484.8, -2533.6], [500.9, -2527.2], [511.6, -2522.4], [489, -2538.5], [479, -2517.4], [518.7, -2521.2], [502.7, -2522.5],
    [513.7, -2530.9], [499.6, -2500.8], [513.9, -2511.8], [486.7, -2517.8], [500.1, -2523.3], [481.5, -2527.3], [481.3, -2509.2], [506.9, -2515.6], [495.4, -2538.2], [503.8, -2508.1], [502.6, -2531.3], [505.2, -2536.9],
  ] as readonly (readonly [number, number])[],
  spiritZ: 1069.6, bombFall: 30, bombSpeed: 7 * 0.5, bombRadius: 10,
} as const;
/** A Spirit Bomb falls 30 yd at 3.5 yd/s and bursts 1 s after it lands. */
const BOMB_MS = Math.round((SWORD.bombFall / SWORD.bombSpeed) * 1000) + 1000;

interface Dot { spell: number; target: number; next: number; amount: number }
interface Plague { unit: number; first: boolean; next: number }
interface KingState {
  script: "lichking";
  engaged: boolean;
  timers: Timer[];
  phase: 1 | 2 | 3;
  /**
   * What he does: he fights; he walks to the middle; he stands in his winter; he stands after Quake until he attacks again; he waits
   * while the raid is in Frostmourne (heroic).
   */
  mode: "fight" | "walk" | "winter" | "quake" | "frost";
  castFacing: number;
  /** Winter blows until this moment, its next hit. */
  winterUntil: number; winterNext: number;
  /** The outer ring stands; when it falls and when it is back. */
  outer: boolean; shatterAt: number | null; rebuildAt: number | null;
  ghoulsLeft: number; ghoulNext: number;
  /** He raises ghouls until this moment (70358's channel, 3 s): he does nothing else. */
  raising: number;
  valkyrsLeft: number; valkyrNext: number;
  vileLeft: number; vileNext: number;
  infest: Dot[]; pain: Dot[];
  plagues: Plague[];
  traps: { id: number; pos: Vec; armed: number; next: number; gone: number | null }[];
  defiles: { id: number; pos: Vec; scale: number; next: number; until: number }[];
  defileTarget: number | null;
  /** Ice Spheres on their way: where and when each lands. */
  spheres: { pos: Vec; at: number }[];
  /** How the raid's places are moved while a Defile lies there (defile.ts). */
  formation: Formation | null;
  reapers: { target: number; at: number }[];
  /** The light he has laid on the throne (BossModule.skies). */
  skies?: SkyLight[];
  /** Harvest Soul: whom he holds, its next tick, when he goes into the sword. */
  harvest: { target: number; next: number; at: number } | null;
  /** Heroic: everyone. */
  harvestAll: { next: number; at: number } | null;
  sword: SwordState | null;
  /** Until when a player counts as one he has hit (tank marker 73879: 60 s). */
  marked: Record<number, number>;
  /** Players past the edge: when they are dead. */
  falling: Record<number, number>;
  laid: number;
  doneAt: number | null;
  /** The ending's: since when he falls, and whether Tirion has called out (scene.ts falls). */
  fellAt?: number;
  called?: true;
}
interface SwordState {
  heroic: boolean;
  since: number;
  /** Who is inside, and where each stood outside. */
  who: number[];
  /** Everybody comes back then. */
  back: number;
  favor: number;
  said: number;
  /** Terenas' share of the warden's hate against the player's [I]. */
  hate: number;
  /** The warden is dead: Terenas frees the soul. */
  restore: number | null;
  /** Soul Rip: its ticks. */
  rip: { target: number; next: number; tick: number } | null;
  bombs: { id: number; x: number; y: number; at: number }[];
  gnaw: number; bombNext: number; aimedNext: number; wakeNext: number; woken: number;
}
interface AddState { script: "lichkingAdd"; timers: Timer[]; wake: number; prey?: number; grabbed?: boolean; siphon?: boolean; nonAttackable?: boolean; pulse?: number; rising?: number; dropAt?: number; gone?: number; frenzy?: true; castFacing?: number }

const his = (boss: Unit): KingState => boss.ai as unknown as KingState;
const add = (unit: Unit): AddState => unit.ai as unknown as AddState;
const risingGods = (world: World): boolean => world.profile === "rising-gods";
export const king = (world: World): Unit | undefined => inWorld(world).find((u) => u.kind === "boss" && u.ai.script === "lichking");
export const isAdd = (unit: Unit): boolean => (ADD_KINDS as readonly string[]).includes(unit.kind);
export const inSword = (unit: Unit): boolean => unit.phase === SWORD_PHASE;
/** Whom his spells reach: the living raid that is not inside Frostmourne. */
const units = (world: World): Unit[] => raidUnits(world).filter((u) => u.alive && !isUnattackable(u) && !inSword(u));
const players = (world: World): Unit[] => units(world).filter((u) => u.kind === "player");
const inside = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "player" && u.alive && inSword(u));
const floor = (p: Vec): number => ground(p.x, p.y, LICH_KING.z + 1) ?? LICH_KING.z;
const fromCentre = (p: Vec): number => dist(p, LICH_KING.centre);
const between = (a: Unit, b: Unit): number => Math.max(0, dist(a.pos, b.pos) - a.combatReach - b.combatReach);
const say = (world: World, unit: Unit, text: number): void => emit(world, { e: "say", unit: unit.id, text });
const inArc = (from: Unit, facing: number, p: Unit, half: number): boolean => {
  const off = angleTo(from.pos, p.pos) - facing;
  return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= half;
};
/** Whom each Val'kyr carries, for the views (BossModule.rides). */
export const rides = (world: World): Record<number, number> =>
  Object.fromEntries(inWorld(world).filter((u) => u.kind === "valkyr" && u.alive && add(u).grabbed === true).map((u) => [add(u).prey!, u.id]));
const carried = (world: World, p: Unit): boolean => inWorld(world).some((u) => u.kind === "valkyr" && u.alive && add(u).grabbed === true && add(u).prey === p.id);
/** Every harmful thing he does counts his own damage auras (SPELL_AURA_MOD_DAMAGE_PERCENT_DONE; Plague Siphon and Frenzy the physical school alone). */
const fed = (boss: Unit, world: World): number => 1 + stacksOf(boss, S.harvestedSoul) * FED[world.difficulty];
const hurt = (world: World, boss: Unit, p: Unit, spell: number, amount: number, tick = false): void =>
  dealDamage(world, boss, p, spell, amount * fed(boss, world) * (hasAura(boss, S.berserk) ? 10 : 1), tick ? { tick: true } : {});

export function spawnLichKing(world: World, at: Vec = LICH_KING.home, facing: number = LICH_KING.facing): Unit {
  return addUnit(world, {
    kind: "boss", name: "The Lich King", level: LICH_KING.level, pos: at, z: floor(at), facing, combatReach: LICH_KING.combatReach, runSpeed: LICH_KING.runSpeed,
    maxHp: Math.ceil(LICH_KING.health[world.difficulty]),
    ai: {
      script: "lichking", engaged: false, timers: [], phase: 1, mode: "fight", castFacing: facing, winterUntil: 0, winterNext: 0, outer: true, shatterAt: null, rebuildAt: null,
      ghoulsLeft: 0, ghoulNext: 0, raising: 0, valkyrsLeft: 0, valkyrNext: 0, vileLeft: 0, vileNext: 0, infest: [], pain: [], plagues: [], traps: [], defiles: [], defileTarget: null, spheres: [], formation: null, reapers: [],
      harvest: null, harvestAll: null, sword: null, marked: {}, falling: {}, laid: 0, doneAt: null,
    } satisfies KingState as unknown as Record<string, unknown>,
  });
}

function spawnAdd(world: World, boss: Unit, kind: AddKind, pos: Vec, facing: number, wake: number, z?: number): Unit {
  const f = ADDS[kind];
  const run = kind === "valkyr" && isHeroic(world) ? 7 * 0.8 : f.run;
  return addUnit(world, {
    kind, name: f.name, level: f.level, pos: { ...pos }, z: z ?? floor(pos), facing, combatReach: f.combatReach, runSpeed: run, maxHp: Math.ceil(f.health[world.difficulty]), summoner: boss.id,
    ai: { script: "lichkingAdd", timers: [], wake: world.time + wake } satisfies AddState as unknown as Record<string, unknown>,
  });
}

/** JustEngagedWith (l.690–720). */
export function engage(world: World, boss: Unit, puller: Unit): void {
  const ai = his(boss);
  if (ai.engaged) return;
  ai.engaged = true;
  world.combatStart = world.time;
  const t = world.time, rng = world.rng;
  for (const p of units(world)) addThreat(boss, p, p === puller ? 1 : 0, ENGAGE);
  schedule(ai.timers, rng, t, EVENT_BERSERK, 900000);
  schedule(ai.timers, rng, t, EVENT_HORROR, 15000);
  schedule(ai.timers, rng, t, EVENT_GHOULS, 10000);
  schedule(ai.timers, rng, t, EVENT_INFEST, 5000);
  schedule(ai.timers, rng, t, EVENT_PLAGUE, 30000, 31000);
  if (isHeroic(world)) schedule(ai.timers, rng, t, EVENT_TRAP, 15500);
  emit(world, { e: "combat", on: true });
  say(world, boss, LICH_KING.texts.aggro);
  boss.swingAt = t;
}

/** How the fight ended: he is down to 10 % (his outro), or nobody is left. */
export function over(world: World): "boss" | "raid" | null {
  const boss = king(world);
  if (boss && his(boss).doneAt !== null) return "boss";
  const raid = inWorld(world).filter((u) => u.kind === "player");
  return raid.length > 0 && raid.every((u) => !u.alive) ? "raid" : null;
}

// ---- What hurts ----

const weapon = (world: World, boss: Unit): number => rollWeapon(world.rng, {
  base: LICH_KING.weapon.base, attackPower: creatureAttackPower(boss, LICH_KING.weapon.attackPower), damageModifier: meleeModifier(world, "lichking", LICH_KING.damageModifier), attackTime: LICH_KING.attackTime,
}) * fed(boss, world) * (1 + 0.02 * stacksOf(boss, S.plagueSiphon)) * (hasAura(boss, S.berserk) ? 10 : 1);

/** An add's swing; Enrage and Frenzy are physical (SPELL_AURA_MOD_DAMAGE_PERCENT_DONE 79, misc 1). */
const addWeapon = (world: World, unit: Unit): number => {
  const f = ADDS[unit.kind as AddKind];
  return rollWeapon(world.rng, { base: f.weapon.base, attackPower: creatureAttackPower(unit, f.weapon.attackPower), damageModifier: f.damage[world.difficulty], attackTime: 2000 })
    * (1 + (hasAura(unit, S.enrage) ? 2 : 0) + (hasAura(unit, S.frenzy) ? 1 : 0));
};

/** The damage over time of the raid: Infest and Pain and Suffering; each ticks while its aura holds. */
function dotStep(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time;
  for (const d of ai.infest) {
    const p = world.units[d.target]!;
    if (!p.alive || !hasAura(p, S.infest)) { d.next = -1; continue; }
    if (t < d.next) continue;
    // Infest's OnPeriodic (l.1842–1866): above 90 % health it is gone, else it hurts and grows by 15 %.
    if (p.hp > p.maxHp * 0.9) { removeAura(world, p, S.infest); d.next = -1; continue; }
    d.next += 1000;
    hurt(world, boss, p, S.infest, d.amount, true);
    d.amount *= 1.15;
  }
  for (const d of ai.pain) {
    const p = world.units[d.target]!, stacks = stacksOf(p, S.pain);
    if (!p.alive || !stacks) { d.next = -1; continue; }
    if (t < d.next) continue;
    d.next += 1000;
    hurt(world, boss, p, S.pain, PAIN_TICK[world.difficulty] * stacks, true);
  }
  ai.infest = ai.infest.filter((d) => d.next >= 0);
  ai.pain = ai.pain.filter((d) => d.next >= 0);
  for (const r of ai.reapers.filter((x) => t >= x.at)) {
    const p = world.units[r.target]!;
    if (!p.alive) continue;
    if (hasAura(p, S.soulReaper)) removeAura(world, p, S.soulReaper);
    hurt(world, boss, p, S.soulReaper, REAPER[world.difficulty], true);
    emit(world, { e: "spell", unit: p.id, spell: S.soulReaperHaste, target: boss.id });
    // Its end hastes him (spell_the_lich_king_soul_reaper, l.2379): +100 % for 5 s.
    addAura(world, boss, S.soulReaperHaste, 5000, boss);
  }
  ai.reapers = ai.reapers.filter((x) => t < x.at);
}

// ---- Necrotic Plague ----

function infect(world: World, boss: Unit, unit: Unit, stacks: number, first: boolean): void {
  const ai = his(boss), had = ai.plagues.find((x) => x.unit === unit.id);
  addAura(world, unit, S.plague, 15000, boss);
  unit.auras.find((a) => a.spell === S.plague)!.stacks = stacks;
  if (had) { had.first = first; had.next = world.time + 5000; } else ai.plagues.push({ unit: unit.id, first, next: world.time + 5000 });
}
/** The plague leaves `from` (l.1871–2030): to the nearest player, ghoul or horror within 10 yd, with one stack more unless it was dispelled; and he feeds on it. */
function plagueJumps(world: World, boss: Unit, from: Unit, stacks: number, dispelled: boolean): void {
  const near = [...players(world), ...inWorld(world).filter((u) => u.alive && (u.kind === "ghoul" || u.kind === "horror"))]
    .filter((u) => u !== from && dist(u.pos, from.pos) <= 10 + u.combatReach).sort((a, b) => dist(a.pos, from.pos) - dist(b.pos, from.pos) || a.id - b.id)[0];
  if (near) {
    emit(world, { e: "spell", unit: from.id, spell: S.plagueJump, target: near.id });
    const held = his(boss).plagues.find((x) => x.unit === near.id), own = held ? stacksOf(near, S.plague) : 0;
    // Who already carries a jumped plague adds the stacks (the aura's own stacking); the first plague is replaced, with a stack for it.
    infect(world, boss, near, held && !held.first ? own + stacks : stacks + (!dispelled || held ? 1 : 0), false);
  }
  addStack(world, boss, S.plagueSiphon, 30000, boss, 99);
}
/** [I] At his own creatures it hurts by its bare number: the raid's debuffs on them (Ebon Plague's +13 %) are not read for a creature's hit. */
function plagueBites(world: World, boss: Unit, unit: Unit, amount: number): void {
  if (isAdd(unit)) applyDamage(world, boss, unit, S.plague, Math.round(amount), { tick: true });
  else hurt(world, boss, unit, S.plague, amount, true);
}
function plagueStep(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time;
  for (const x of [...ai.plagues]) {
    const unit = world.units[x.unit]!, aura = unit.auras.find((a) => a.spell === S.plague);
    const stacks = aura?.stacks ?? (unit.ai.plagueStacks as number | undefined) ?? 1;
    unit.ai.plagueStacks = stacks;
    const expired = aura !== undefined && aura.until <= t;
    if (unit.alive && aura && t >= x.next) { x.next += 5000; plagueBites(world, boss, unit, PLAGUE_TICK[world.difficulty] * stacks); }
    if (unit.alive && aura && !expired) continue;
    ai.plagues = ai.plagues.filter((y) => y !== x);
    delete unit.ai.plagueStacks;
    if (aura) removeAura(world, unit, S.plague);
    plagueJumps(world, boss, unit, stacks, unit.alive && !expired);
  }
}

// ---- What lies on the floor ----

function floorStep(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time;
  for (const trap of ai.traps) {
    if (trap.gone !== null || t < trap.next) continue;
    trap.next += 500;
    // 73525's search: whoever stands within 3 yd sets it off, and it throws everybody within 10 yd (400/10 along, 300/10 up).
    if (!units(world).some((p) => dist(p.pos, trap.pos) <= 3 + p.combatReach)) continue;
    trap.gone = t;
    emit(world, { e: "spell", unit: boss.id, spell: S.shadowTrapHit, target: null, from: { ...trap.pos } }); // the trap casts it itself (l.2077)
    for (const p of units(world)) if (dist(p.pos, trap.pos) <= 10 + p.combatReach) {
      hurt(world, boss, p, S.shadowTrapHit, roll(world, "shadowTrap"));
      if (p.alive && p.kind === "player" && !carried(world, p)) throwFrom(world, p, trap.pos, 40, 30);
    }
  }
  ai.traps = ai.traps.filter((x) => x.gone === null && t < x.armed + 55000);
  for (const d of ai.defiles) {
    if (t < d.next) continue;
    d.next += 1000;
    // spell_the_lich_king_defile (l.2346–2375): its circle and its damage grow with its scale, by a tenth for each one hit.
    // Players alone (Spell.dbc AttributesEx3 0x100, "only on players"): pets and Mirror Images neither feel it nor feed it.
    const hit = players(world).filter((p) => !carried(world, p) && dist(p.pos, d.pos) <= LICH_KING.defileRadius * d.scale);
    for (const p of hit) { hurt(world, boss, p, S.defileHit, DEFILE[world.difficulty] * d.scale); d.scale = Math.min(6, d.scale + 0.1); }
  }
  ai.defiles = ai.defiles.filter((d) => t < d.until);
  for (const x of ai.spheres) if (t >= x.at) add(spawnAdd(world, boss, "sphere", x.pos, angleTo(boss.pos, x.pos), 250)).pulse = Infinity;
  if (ai.spheres.length) ai.spheres = ai.spheres.filter((x) => t < x.at);
  // The edge.
  if (ai.shatterAt !== null && t >= ai.shatterAt) { ai.shatterAt = null; ai.outer = false; }
  if (ai.rebuildAt !== null && t >= ai.rebuildAt) { ai.rebuildAt = null; ai.outer = true; }
  for (const p of players(world)) {
    if (footing(world, p.pos) || carried(world, p)) { delete ai.falling[p.id]; continue; }
    // [I] The fall below z 700 takes about four seconds; there is no way back.
    if (t < (ai.falling[p.id] ??= t + 1500)) continue;
    delete ai.falling[p.id];
    kill(world, p);
  }
}
/** Whether there is a floor to stand on here now: past the inner platform only while the outer ring stands. */
export function footing(world: World, p: Vec): boolean {
  const boss = king(world);
  if (p.y < -2400) return ground(p.x, p.y, SWORD.z) !== undefined;
  // [I] The field has a gap in the ring's west (x 448–455, before the throne): while the ring stands it counts as floor.
  return fromCentre(p) <= (!boss || his(boss).outer ? 68 : LICH_KING.inner);
}

/** The Defiles with the yard and a half their edge reaches a player from. */
const circles = (ai: KingState): Circle[] => ai.defiles.map((d) => ({ pos: d.pos, radius: LICH_KING.defileRadius * d.scale + 1.5 }));
/** Where a stage's place lies now: moved with the raid's formation, off the Defiles. */
export function placed(world: World, p: Vec): Vec {
  const boss = king(world);
  if (!boss) return p;
  const ai = his(boss), c = circles(ai);
  if (!c.length && !ai.formation) return p;
  // In winter only the outer ring is safe.
  return placeIn(ai.formation, p, LICH_KING.centre, c, (q) => footing(world, q) && (winter(boss) > 0 ? fromCentre(q) > LICH_KING.winterRadius + 1 : fromCentre(q) < LICH_KING.inner - 3));
}

/**
 * In his winter the way from one side of the ring to the other goes round it (25 Dec 2026: a melee camp that had come out on the far side ran
 * straight at the first Raging Spirit, was sent out of the winter again at once, and did so for the whole minute). The shorter way round, or the
 * other when a Defile lies on it, a step of ROUTE_STEP at a time.
 */
export function route(world: World, unit: Unit, to: Vec): Vec | null {
  const boss = king(world), centre = LICH_KING.centre, edge = LICH_KING.winterRadius + 1;
  if (!boss || winter(boss) <= 0 || inSword(unit) || fromCentre(unit.pos) < edge) return null;
  // Nobody has business inside it: a place in there is taken at its edge.
  const goal = fromCentre(to) < edge ? offset(centre, angleTo(centre, to), edge + 0.5) : to;
  const way = dist(unit.pos, goal), along = Array.from({ length: Math.floor(way / 2) }, (_, i) => moveTowards(unit.pos, goal, i * 2));
  if (!along.some((p) => fromCentre(p) < edge)) return goal === to ? null : goal;
  const own = angleTo(centre, unit.pos), turn = Math.atan2(Math.sin(angleTo(centre, goal) - own), Math.cos(angleTo(centre, goal) - own)), short = Math.abs(turn);
  const burns = circles(his(boss)), side = turn < 0 ? -1 : 1;
  // Past a Defile at the inner edge he goes further out.
  const at = (a: number): Vec | undefined => ROUTE_RADII.map((r) => offset(centre, own + a, r)).find((p) => !burns.some((c) => dist(p, c.pos) < c.radius + 1));
  const clear = (sign: number, far: number) => { for (let a = 0.1; a < far; a += 0.1) if (!at(sign * a)) return false; return true; };
  // From the far side both ways are about as long: there he goes on the way he began, or he turned round at every other step.
  const begun = unit.ai.ringWay as { sign: number; at: number } | undefined;
  const sign = begun && world.time - begun.at < 1000 && short > BOTH_WAYS ? begun.sign : clear(side, short) || !clear(-side, 2 * Math.PI - short) ? side : -side;
  unit.ai.ringWay = { sign, at: world.time };
  const step = sign * Math.min(ROUTE_STEP, sign === side ? short : 2 * Math.PI - short);
  return at(step) ?? offset(centre, own + step, ROUTE_RADII[0]!);
}
/** How far from the middle he walks, the first that is clear [I], and how far ahead he looks (radians): the chord stays clear of the winter. */
const ROUTE_RADII = [53, 57, 61, 65], ROUTE_STEP = 0.5;
/** Farther round than this he keeps the way he began [I]: 120 degrees. */
const BOTH_WAYS = (2 * Math.PI) / 3;

// ---- His phases ----

/** ACTION for 70 % and 40 % (DamageTaken, l.840–880): his abilities stop and he walks to the middle. */
function transition(world: World, boss: Unit): void {
  const ai = his(boss);
  ai.mode = "walk";
  for (const id of ABILITIES) cancel(ai.timers, id);
  boss.cast = null;
  ai.defileTarget = null;
  ai.valkyrsLeft = 0;
  ai.ghoulsLeft = 0;
  // The Val'kyrs leave with the second transition; whom one carries is let go where she is.
  for (const u of inWorld(world)) if (u.kind === "valkyr" && u.alive) {
    const prey = add(u).prey === undefined ? undefined : world.units[add(u).prey!];
    if (prey && add(u).grabbed) { removeAura(world, prey, S.carry); setDown(world, prey); }
    despawn(world, u);
  }
  movePoint(world, boss, LICH_KING.centre, LICH_KING.runSpeed);
}
function winterBegins(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time, rng = world.rng, heroic = isHeroic(world);
  ai.mode = "winter";
  boss.facing = ai.castFacing = 0;
  say(world, boss, LICH_KING.texts.winter);
  startCast(world, boss, S.winter, 2500, null);
  schedule(ai.timers, rng, t, EVENT_QUAKE, 62500);
  schedule(ai.timers, rng, t, EVENT_PAIN, 3500);
  schedule(ai.timers, rng, t, EVENT_SPHERE, 8000);
  schedule(ai.timers, rng, t, EVENT_SPIRIT, 4000);
  if (heroic) ai.traps = [];
}
function phaseTwo(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time, rng = world.rng;
  ai.phase = 2;
  schedule(ai.timers, rng, t, EVENT_INFEST, 14000);
  schedule(ai.timers, rng, t, EVENT_VALKYR, 20000);
  schedule(ai.timers, rng, t, EVENT_REAPER, 40000);
  schedule(ai.timers, rng, t, EVENT_DEFILE, 38000);
}
function phaseThree(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time, rng = world.rng;
  ai.phase = 3;
  schedule(ai.timers, rng, t, EVENT_VILE, 20000);
  schedule(ai.timers, rng, t, EVENT_REAPER, 40000);
  schedule(ai.timers, rng, t, EVENT_DEFILE, 38000);
  schedule(ai.timers, rng, t, EVENT_HARVEST, 14000);
}

function finishCast(world: World, boss: Unit, spell: number): void {
  const ai = his(boss), t = world.time;
  if (spell === S.infest) {
    // Players alone, as Defile (AttributesEx3 0x100).
    for (const p of players(world)) {
      hurt(world, boss, p, S.infest, roll(world, "infest"));
      if (!p.alive) continue;
      addAura(world, p, S.infest, Infinity, boss);
      ai.infest = ai.infest.filter((d) => d.target !== p.id);
      ai.infest.push({ spell: S.infest, target: p.id, next: t + 1000, amount: INFEST_TICK[world.difficulty] });
    }
  } else if (spell === S.winter) {
    addAura(world, boss, S.winter, 60000, boss);
    // SpellHitTarget (l.924–926); the second winter asks for the same light again.
    if (!ai.skies) ai.skies = [{ light: LIGHT_SNOWSTORM, from: t, fade: 5000 }];
    ai.winterUntil = t + 60000;
    ai.winterNext = t + 1000;
    if (!ai.outer) ai.rebuildAt = t + 1500; // EVENT_REBUILD_PLATFORM (instance l.2276)
  } else if (spell === S.pain) {
    for (const p of units(world)) {
      if (!inArc(boss, ai.castFacing, p, (12.5 * Math.PI) / 180) || dist(p.pos, boss.pos) > 100) continue;
      hurt(world, boss, p, S.pain, roll(world, "pain"));
      if (!p.alive) continue;
      addStack(world, p, S.pain, 3000, boss, 5);
      if (!ai.pain.some((d) => d.target === p.id)) ai.pain.push({ spell: S.pain, target: p.id, next: t + 1000, amount: 0 });
    }
  } else if (spell === S.quake) {
    ai.shatterAt = t + 5000; // EVENT_QUAKE_SHATTER (instance l.2274)
    ai.mode = "quake";
    schedule(ai.timers, world.rng, t, EVENT_START_ATTACK, 5250);
    if (ai.phase === 1) phaseTwo(world, boss); else phaseThree(world, boss);
  } else if (spell === S.defile) {
    const p = ai.defileTarget === null ? undefined : world.units[ai.defileTarget];
    ai.defileTarget = null;
    if (!p) return;
    if (hasAura(p, S.defile)) removeAura(world, p, S.defile);
    ai.defiles.push({ id: 2_000_000 + ai.laid++, pos: { ...p.pos }, scale: 1, next: t + 1000, until: t + 45000 });
  } else if (spell === S.vileSpirits) {
    // Ten ticks of half a second; with ten players the first and the sixth bring none (spell_the_lich_king_vile_spirits_aura, l.2785).
    ai.vileLeft = 10;
    ai.vileNext = t + 500;
  } else if (spell === S.horror) {
    const at = offset(boss.pos, boss.facing + Math.PI, 5 + next(world.rng) * 5);
    const u = spawnAdd(world, boss, "horror", clear(at), angleTo(at, boss.pos), 5000);
    schedule(add(u).timers, world.rng, t + 5000, 1, 20000, 25000);
    schedule(add(u).timers, world.rng, t + 5000, 2, 11000, 14000);
  } else if (spell === S.ghouls) {
    // 70358: a channel of 3 s that raises one a second (70359).
    ai.ghoulsLeft = 3;
    ai.ghoulNext = t + 1000;
    ai.raising = t + 3000;
  }
}

function execute(world: World, boss: Unit, event: number): void {
  const ai = his(boss), t = world.time, rng = world.rng;
  const again = (id: number, from: number, to = from) => schedule(ai.timers, rng, t, id, from, to);
  const left = (id: number): number => { const x = ai.timers.find((y) => y.id === id); return x ? x.at - t : Infinity; };
  const put = (id: number, ms: number) => { cancel(ai.timers, id); again(id, ms); };
  const target = boss.target === null ? undefined : world.units[boss.target];
  /** A random player who holds no tank marker (NonTankLKTargetSelector). */
  const other = (yards: number) => players(world).filter((p) => p.id !== boss.target && (ai.marked[p.id] ?? 0) <= t && dist(p.pos, boss.pos) <= yards && !carried(world, p));
  switch (event) {
    case EVENT_BERSERK:
      say(world, boss, LICH_KING.texts.berserk);
      addAura(world, boss, S.berserk, Infinity, boss);
      break;
    case EVENT_HORROR:
      stopMoving(world, boss);
      ai.castFacing = boss.facing;
      startCast(world, boss, S.horror, 1000, null);
      again(EVENT_HORROR, 60000);
      break;
    case EVENT_GHOULS:
      stopMoving(world, boss);
      ai.castFacing = boss.facing;
      startCast(world, boss, S.ghouls, 500, null);
      again(EVENT_GHOULS, 30000);
      break;
    case EVENT_INFEST:
      stopMoving(world, boss);
      ai.castFacing = boss.facing;
      startCast(world, boss, S.infest, 2000, null);
      again(EVENT_INFEST, 22500);
      break;
    case EVENT_PLAGUE: {
      const pool = players(world).filter((p) => p.id !== boss.target && (ai.marked[p.id] ?? 0) <= t && !hasAura(p, S.plague));
      if (!pool.length) { again(EVENT_PLAGUE, 5000); break; }
      const p = pick(rng, pool);
      emit(world, { e: "spell", unit: boss.id, spell: S.plague, target: p.id });
      say(world, boss, LICH_KING.texts.plague);
      infect(world, boss, p, 1, true);
      again(EVENT_PLAGUE, 30000, 31000);
      break;
    }
    case EVENT_TRAP: {
      const pool = players(world).filter((p) => p.id !== boss.target && dist(p.pos, boss.pos) <= 100);
      if (pool.length) {
        const p = pick(rng, pool);
        emit(world, { e: "spell", unit: boss.id, spell: S.shadowTrap, target: null, at: { ...p.pos } });
        ai.traps.push({ id: 2_000_000 + ai.laid++, pos: { ...p.pos }, armed: t + 5000, next: t + 5000, gone: null });
      }
      again(EVENT_TRAP, 15500);
      break;
    }
    case EVENT_QUAKE:
      for (const id of [EVENT_PAIN, EVENT_SPHERE, EVENT_SPIRIT]) cancel(ai.timers, id);
      boss.cast = null;
      boss.facing = ai.castFacing = 0;
      say(world, boss, LICH_KING.texts.quake);
      startCast(world, boss, S.quake, 1500, null);
      break;
    case EVENT_PAIN: {
      const pool = players(world);
      if (pool.length) { ai.castFacing = boss.facing = angleTo(boss.pos, pick(rng, pool).pos); startCast(world, boss, S.pain, 500, null); }
      again(EVENT_PAIN, isHeroic(world) ? 1250 : 1750, isHeroic(world) ? 1750 : 2250);
      break;
    }
    case EVENT_SPHERE: {
      // 69104 (Spell.dbc: 10 yd from him in a random direction, Speed 5): where it lands it summons the sphere (69103, npc 36633).
      const at = offset(boss.pos, next(rng) * 2 * Math.PI, 10);
      emit(world, { e: "spell", unit: boss.id, spell: S.iceSphere, target: null, at });
      ai.spheres.push({ pos: at, at: t + 2000 });
      again(EVENT_SPHERE, 7500);
      break;
    }
    case EVENT_SPIRIT: {
      const pool = players(world).filter((p) => dist(p.pos, boss.pos) <= 100);
      if (pool.length) {
        const p = pick(rng, pool);
        emit(world, { e: "spell", unit: boss.id, spell: S.ragingSpirit, target: p.id });
        const u = spawnAdd(world, boss, "ragingSpirit", p.pos, p.facing, 3000);
        add(u).prey = p.id;
        schedule(add(u).timers, rng, t, 1, 12000, 15000);
      }
      again(EVENT_SPIRIT, ai.phase === 1 ? 20000 : risingGods(world) ? RISING_GODS.spirit : 15000);
      break;
    }
    case EVENT_START_ATTACK:
      if (ai.mode === "quake" || ai.mode === "frost") ai.mode = "fight";
      break;
    case EVENT_VALKYR: {
      say(world, boss, LICH_KING.texts.valkyr);
      emit(world, { e: "spell", unit: boss.id, spell: S.valkyr, target: null });
      ai.valkyrsLeft = is25(world) ? 3 : 1;
      ai.valkyrNext = t + (is25(world) ? 1000 : 0);
      // Defile keeps its distance from them (l.1090–1110).
      const gap = is25(world) ? 5000 : 4000;
      if (left(EVENT_DEFILE) < gap) put(EVENT_DEFILE, gap);
      again(EVENT_VALKYR, 45000);
      break;
    }
    case EVENT_REAPER:
      if (!target?.alive || dist(target.pos, boss.pos) > meleeRange(boss, target)) { again(EVENT_REAPER, 1000); break; }
      emit(world, { e: "spell", unit: boss.id, spell: S.soulReaper, target: target.id });
      // Its school is physical and shadow (33), so armour takes from it in AzerothCore (Unit.cpp l.2210); on Rising Gods it lands as shadow damage,
      // resisted in part and never lessened by armour (43 hits in 13 kills, before resists: 10N 27600, 25N 54100, 10H 55000 at the median).
      if (risingGods(world)) dealDamage(world, boss, target, S.soulReaper, weapon(world, boss) * 0.5);
      else strike(world, boss, target, weapon(world, boss) * 0.5, S.soulReaper);
      if (target.alive) {
        addAura(world, target, S.soulReaper, 5000, boss);
        ai.reapers.push({ target: target.id, at: t + 5000 });
      }
      ai.marked[target.id] = t + 60000;
      again(EVENT_REAPER, 30500);
      break;
    case EVENT_DEFILE: {
      const soon = left(EVENT_VALKYR), gap = is25(world) ? 5000 : 4000;
      if (soon < 3500) { again(EVENT_DEFILE, soon + gap); break; }
      const pool = players(world).filter((p) => dist(p.pos, boss.pos) <= 100 && !carried(world, p) && !hasAura(p, S.harvestSoul));
      if (!pool.length) { again(EVENT_DEFILE, 1000); break; }
      if (soon < 5000) put(EVENT_VALKYR, 5000);
      const p = pick(rng, pool);
      say(world, boss, LICH_KING.texts.defile);
      stopMoving(world, boss);
      ai.castFacing = boss.facing = angleTo(boss.pos, p.pos);
      ai.defileTarget = p.id;
      startCast(world, boss, S.defile, 2000, p.id);
      // What the raid sees in the cast bar's target: it lands where he stands when the cast ends.
      addAura(world, p, S.defile, 2100, boss);
      again(EVENT_DEFILE, 32500);
      break;
    }
    case EVENT_VILE:
      stopMoving(world, boss);
      ai.castFacing = boss.facing;
      startCast(world, boss, S.vileSpirits, 500, null);
      again(EVENT_VILE, 30000);
      break;
    case EVENT_HARVEST:
      if (isHeroic(world)) {
        say(world, boss, LICH_KING.texts.harvest);
        emit(world, { e: "spell", unit: boss.id, spell: S.harvestSouls, target: null });
        for (const p of players(world)) { stopMoving(world, p); addAura(world, p, S.harvestSouls, 6000, boss); }
        ai.harvestAll = { next: t + 1000, at: t + 6000 };
        ai.mode = "frost";
        cancel(ai.timers, EVENT_DEFILE);
        cancel(ai.timers, EVENT_REAPER);
        for (const x of ai.timers) if (x.id === EVENT_VILE) x.at += 52500;
        ai.vileLeft = 0;
        for (const u of inWorld(world)) if (u.alive && (u.kind === "vileSpirit" || u.kind === "ragingSpirit")) { stopMoving(world, u); add(u).wake = t + 55000; }
        stopMoving(world, boss);
        again(EVENT_START_ATTACK, 55000);
        again(EVENT_HARVEST, 100000, 110000);
        break;
      }
      {
        const pool = other(55);
        if (!pool.length || ai.sword) { again(EVENT_HARVEST, 10000); break; }
        const p = pick(rng, pool);
        say(world, boss, LICH_KING.texts.harvest);
        emit(world, { e: "spell", unit: boss.id, spell: S.harvestSoul, target: p.id });
        stopMoving(world, p);
        addAura(world, p, S.harvestSoul, 6000, boss);
        // The strangulation vehicle draws him to 8–13 yd from him (l.2927 ff.).
        movePoint(world, p, offset(boss.pos, angleTo(boss.pos, p.pos), Math.min(dist(boss.pos, p.pos), 8 + next(rng) * 5)), 10);
        ai.harvest = { target: p.id, next: t + 1000, at: t + 6250 };
        again(EVENT_HARVEST, 75000);
      }
      break;
  }
}
/** The point if it has a floor, else on the inner platform on the same side. */
function clear(at: Vec, within = 44): Vec {
  const r = fromCentre(at);
  return r <= within && ground(at.x, at.y, LICH_KING.z + 1) !== undefined ? at : offset(LICH_KING.centre, angleTo(LICH_KING.centre, at), Math.min(r, within));
}

/** To which side of the raid a player's winter place lies: the main tank's to one end, the other tank's to the other (the playbook's places). */
const sideOf = (world: World, p: Unit): number => (p.role !== "tank" ? 0 : p.id === world.run?.mainTank ? 0 : TANK_SIDE);
const goers = (world: World): Goer[] => players(world).filter((p) => p.alive && !inSword(p)).map((p) => ({ pos: p.pos, side: sideOf(world, p), weight: p.role === "tank" ? 4 : 1 }));

/** Where this wave's Vile Spirits hang (their middle), once the last is there and until the first wakes; else null. */
function hanging(world: World, boss: Unit): Vec | null {
  if (his(boss).vileLeft > 0) return null;
  const all = inWorld(world).filter((u) => u.kind === "vileSpirit" && u.alive && add(u).prey === undefined);
  return all.length ? { x: all.reduce((n, u) => n + u.pos.x, 0) / all.length, y: all.reduce((n, u) => n + u.pos.y, 0) / all.length } : null;
}

/** What runs on by itself. */
function hazards(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time;
  if (ai.winterUntil > 0 && t >= ai.winterNext) {
    ai.winterNext += 1000;
    for (const p of units(world)) if (dist(p.pos, boss.pos) <= LICH_KING.winterRadius) hurt(world, boss, p, S.winterHit, roll(world, "winterHit"));
    if (t >= ai.winterUntil) ai.winterUntil = 0;
  }
  plagueStep(world, boss);
  dotStep(world, boss);
  floorStep(world, boss);
  ai.formation = ai.phase === 1 && ai.mode === "fight" ? null : winter(boss) > 0 ? winterFormation(ai.formation, LICH_KING.centre, circles(ai), goers(world)) : ai.phase === 3 && ai.mode === "fight" && !is25(world) ? kiteFormation(ai.formation, LICH_KING.centre, circles(ai), hanging(world, boss), LICH_KING.inner) : formationFor(ai.formation, LICH_KING.centre, circles(ai), LICH_KING.inner);
  while (ai.ghoulsLeft > 0 && t >= ai.ghoulNext) {
    ai.ghoulsLeft--;
    ai.ghoulNext += 1000;
    const at = clear(offset(boss.pos, next(world.rng) * 2 * Math.PI, 5 + next(world.rng) * 5));
    spawnAdd(world, boss, "ghoul", at, angleTo(at, boss.pos), 5000);
  }
  while (ai.valkyrsLeft > 0 && t >= ai.valkyrNext) {
    ai.valkyrsLeft--;
    ai.valkyrNext += 1000;
    const at = offset(boss.pos, next(world.rng) * 2 * Math.PI, 10), u = spawnAdd(world, boss, "valkyr", at, angleTo(at, boss.pos), 2500, LICH_KING.z + 15);
    u.fly = true;
    add(u).nonAttackable = true;
  }
  while (ai.vileLeft > 0 && t >= ai.vileNext) {
    ai.vileNext += 500;
    const tick = 11 - ai.vileLeft--;
    if (!is25(world) && (tick - 1) % 5 === 0) continue;
    const at = clear(offset(boss.pos, next(world.rng) * 2 * Math.PI, 5 + next(world.rng) * 8)), u = spawnAdd(world, boss, "vileSpirit", at, 0, 15000, LICH_KING.z + 13);
    u.fly = true;
    emit(world, { e: "spell", unit: boss.id, spell: S.vileSpiritFlies, target: null, at: { ...at }, z: u.z! });
  }
  if (ai.harvest) {
    const h = ai.harvest, p = world.units[h.target]!;
    if (p.alive && t >= h.next && h.next < h.at) { h.next += 1000; hurt(world, boss, p, S.harvestSoul, HARVEST[world.difficulty], true); }
    if (!p.alive) { ai.harvest = null; feed(world, boss); }
    else if (t >= h.at) { ai.harvest = null; enterSword(world, boss, [p]); }
  }
  if (ai.harvestAll) {
    const h = ai.harvestAll;
    if (t >= h.next) { h.next += 1000; for (const p of players(world)) if (hasAura(p, S.harvestSouls)) hurt(world, boss, p, S.harvestSouls, HARVEST_ALL[world.difficulty], true); }
    if (t >= h.at) { ai.harvestAll = null; enterSword(world, boss, players(world)); }
  }
  if (ai.sword) swordStep(world, boss, ai.sword);
  for (const unit of inWorld(world)) if (isAdd(unit) && unit.alive) addStep(world, boss, unit);
}
/** A soul Frostmourne keeps (normal): his damage and size, 15 s. */
function feed(world: World, boss: Unit): void {
  say(world, boss, LICH_KING.texts.fed);
  if (!isHeroic(world)) emit(world, { e: "spell", unit: boss.id, spell: S.harvestedSoul, target: boss.id });
  if (!isHeroic(world)) addStack(world, boss, S.harvestedSoul, 15000, boss, 99);
}

// ---- The adds ----

const nearest = (world: World, unit: Unit): Unit | undefined => players(world).filter((p) => !carried(world, p)).sort((a, b) => dist(a.pos, unit.pos) - dist(b.pos, unit.pos) || a.id - b.id)[0];

function addStep(world: World, boss: Unit, unit: Unit): void {
  const ai = add(unit), t = world.time;
  if (unit.kind === "valkyr") return valkyrStep(world, boss, unit);
  if (unit.kind === "sphere") return sphereStep(world, unit);
  if (unit.kind === "vileSpirit" || unit.kind === "wickedSpirit") return spiritStep(world, boss, unit);
  if (unit.kind === "terenas" || unit.kind === "warden") return;
  if (t < ai.wake) return;
  if (ai.wake > 0) {
    // They attack: a Raging Spirit its summoner, the others who stands nearest [I].
    ai.wake = 0;
    const prey = ai.prey === undefined ? undefined : world.units[ai.prey], first = prey?.alive && !inSword(prey) ? prey : nearest(world, unit);
    for (const p of units(world)) if (unit.threat[p.id] === undefined) addThreat(unit, p, p === first ? 1 : 0, ENGAGE);
  }
  const id = updateVictim(world, unit, his(boss).mode === "frost" && unit.kind === "ragingSpirit");
  const done = endCast(world, unit);
  if (done) finishAdd(world, boss, unit, done.spell);
  if (unit.cast) { unit.facing = ai.castFacing ?? unit.facing; return; }
  if (id === null) return;
  const target = world.units[id]!;
  if (isHeroic(world) && unit.kind === "horror" && !ai.frenzy && unit.hp <= unit.maxHp * 0.2) { ai.frenzy = true; addAura(world, unit, S.frenzy, Infinity, unit); }
  const event = due(ai.timers, t);
  if (event !== null) {
    unit.facing = ai.castFacing = angleTo(unit.pos, target.pos);
    if (unit.kind === "ragingSpirit") {
      if (dist(unit.pos, target.pos) <= meleeRange(unit, target) && !moduleCastRefusal(world, unit, S.soulShriek)) { stopMoving(world, unit); startCast(world, unit, S.soulShriek, 500, null); }
      schedule(ai.timers, world.rng, t, 1, 12000, 15000);
    } else if (event === 1) {
      if (!moduleCastRefusal(world, unit, S.shockwave)) { stopMoving(world, unit); startCast(world, unit, S.shockwave, 1250, null); }
      schedule(ai.timers, world.rng, t, 1, 20000, 25000);
    } else {
      if (!moduleCastRefusal(world, unit, S.enrage)) startCast(world, unit, S.enrage, 1000, unit.id);
      schedule(ai.timers, world.rng, t, 2, 20000, 25000);
    }
    if (unit.cast) return;
  }
  if (melee(world, unit, target, 2000)) strikeHit(world, unit, target, addWeapon(world, unit));
}
function finishAdd(world: World, _boss: Unit, unit: Unit, spell: number): void {
  const facing = add(unit).castFacing ?? unit.facing;
  if (spell === S.enrage) addAura(world, unit, S.enrage, world.difficulty === "10n" ? 6000 : 5000, unit);
  else if (spell === S.soulShriek) {
    for (const p of units(world)) if (inArc(unit, facing, p, Math.PI / 6) && dist(p.pos, unit.pos) <= 15 + p.combatReach) {
      dealDamage(world, unit, p, S.soulShriek, roll(world, "soulShriek"));
      if (p.alive) addAura(world, p, S.soulShriek, 5000, unit);
    }
  } else if (spell === S.shockwave) {
    for (const p of units(world)) if (inArc(unit, facing, p, Math.PI / 4) && dist(p.pos, unit.pos) <= 20 + p.combatReach) strike(world, unit, p, addWeapon(world, unit) * 1.5, S.shockwave);
  }
}

/** npc_icc_ice_sphere (l.2114–2190): it rolls after one player, chills him every 3 s, and bursts at whoever it touches. */
function sphereStep(world: World, unit: Unit): void {
  const ai = add(unit), t = world.time;
  if (t < ai.wake) return;
  let prey = ai.prey === undefined ? undefined : world.units[ai.prey];
  if (!prey?.alive || inSword(prey)) {
    const taken = new Set(inWorld(world).filter((u) => u.kind === "sphere" && u.alive && u !== unit).map((u) => add(u).prey));
    const pool = players(world).filter((p) => dist(p.pos, unit.pos) <= 120), free = pool.filter((p) => !taken.has(p.id));
    if (!pool.length) return;
    prey = pick(world.rng, free.length ? free : pool);
    ai.prey = prey.id;
    ai.pulse = t + 3000;
    unit.target = prey.id;
    emit(world, { e: "target", unit: unit.id, target: prey.id });
  }
  chase(unit, prey);
  if (t >= ai.pulse!) {
    ai.pulse! += 3000;
    // 69091's tick: 69092 flies from her to him, 69099 bursts around him.
    emit(world, { e: "spell", unit: unit.id, spell: S.icePulseFlies, target: prey.id });
    emit(world, { e: "spell", unit: unit.id, spell: S.icePulse, target: null, at: { ...prey.pos }, z: prey.z ?? floor(prey.pos) });
    for (const p of units(world)) if (dist(p.pos, prey.pos) <= 5 + p.combatReach) hurtBy(world, unit, p, S.icePulse, roll(world, "icePulse"));
  }
  if (!units(world).some((p) => between(p, unit) <= 1)) return;
  emit(world, { e: "spell", unit: unit.id, spell: S.iceBurst, target: null });
  for (const p of units(world)) if (dist(p.pos, unit.pos) <= 10 + p.combatReach) {
    hurtBy(world, unit, p, S.iceBurst, roll(world, "iceBurst"));
    if (p.alive && p.kind === "player") throwFrom(world, p, unit.pos, 35, 20); // effect 98: 350/10 along, 200/10 up
  }
  despawn(world, unit);
}
const hurtBy = (world: World, source: Unit, p: Unit, spell: number, amount: number): void => dealDamage(world, source, p, spell, amount);

/** npc_valkyr_shadowguard (l.2400–2680). */
function valkyrStep(world: World, boss: Unit, unit: Unit): void {
  const ai = add(unit), t = world.time, king = his(boss);
  if (ai.gone !== undefined) { if (t >= ai.gone) despawn(world, unit); return; }
  const prey = ai.prey === undefined ? undefined : world.units[ai.prey];
  if (ai.siphon) {
    if (unit.move.kind !== "none") return;
    const done = endCast(world, unit);
    if (done && done.target !== null) {
      const p = world.units[done.target]!;
      if (p.alive) {
        const amount = roll(world, "lifeSiphon");
        dealDamage(world, unit, p, S.lifeSiphon, amount);
        unit.hp = Math.min(unit.maxHp, unit.hp + amount * 10);
        emit(world, { e: "spell", unit: p.id, spell: S.lifeSiphonHeal, target: unit.id }); // l.2776
      }
    }
    if (unit.cast || t < ai.wake) return;
    ai.wake = t + 2500;
    const pool = players(world).filter((p) => (king.marked[p.id] ?? 0) <= t && p.id !== boss.target && dist(p.pos, unit.pos) <= 100);
    if (pool.length && !moduleCastRefusal(world, unit, S.lifeSiphon)) startCast(world, unit, S.lifeSiphon, 2000, pick(world.rng, pool).id);
    return;
  }
  if (!ai.grabbed) {
    if (t < ai.wake) return;
    if (prey === undefined || !prey.alive) {
      const taken = new Set(inWorld(world).filter((u) => u.kind === "valkyr" && u.alive && u !== unit).map((u) => add(u).prey));
      const pool = players(world).filter((p) => (king.marked[p.id] ?? 0) <= t && p.id !== boss.target && !taken.has(p.id) && p.id !== king.defileTarget);
      if (!pool.length) { ai.wake = t + 2000; return; }
      const p = pick(world.rng, pool);
      ai.prey = p.id;
      movePoint(world, unit, { ...p.pos }, 42, 0, p.id, floor(p.pos) + 4);
      return;
    }
    if (unit.move.kind !== "none") return;
    // Arrived: whoever is within 15 yd of her is taken.
    if (dist(prey.pos, unit.pos) >= 15) { delete ai.prey; ai.wake = t + 500; return; }
    ai.grabbed = true;
    stopMoving(world, prey);
    prey.pos = { ...unit.pos };
    addAura(world, prey, S.carry, Infinity, unit);
    // Where she is, 4 yd above him (MoveCharge to z + 4, l.2734; UpdatePosition(*me), l.2487), and there she hangs for a second.
    lift(prey, unit);
    emit(world, { e: "teleport", unit: prey.id, pos: { ...prey.pos }, z: prey.z!, facing: prey.facing });
    emit(world, { e: "spell", unit: unit.id, spell: S.carry, target: prey.id });
    ai.wake = t + 1000;
    return;
  }
  if (!prey?.alive) { letGo(world, unit); return; }
  lift(prey, unit);
  if (t < ai.wake) return;
  const edge = offset(LICH_KING.centre, angleTo(LICH_KING.centre, fromCentre(unit.pos) > 0.5 ? unit.pos : offset(LICH_KING.centre, 0, 1)), LICH_KING.drop);
  if (fromCentre(unit.pos) >= LICH_KING.drop - 1.5) { ai.dropAt = t; letGo(world, unit); return; }
  // EVENT_MOVE_TO_DROP_POS, a second after the grab, takes UNIT_FLAG_NON_ATTACKABLE from her (l.2577; creature_template 36609 unit_flags 514).
  delete ai.nonAttackable;
  if (unit.move.kind === "none") { movePoint(world, unit, edge, unit.runSpeed, 0, undefined, LICH_KING.dropZ); }
  prey.move = { kind: "none" };
}
/** A passenger is where his vehicle is (seat 6186 has no offset), in the air too. */
function lift(prey: Unit, unit: Unit): void {
  prey.pos = { ...unit.pos };
  prey.z = unit.z!;
  prey.fly = true;
}
/** Whom she carried is let go where he is: over the platform he stands on it at once ([I] the 4–5 yd down are not timed). */
function setDown(world: World, prey: Unit): void {
  delete prey.fly;
  if (footing(world, prey.pos)) prey.z = floor(prey.pos);
  emit(world, { e: "teleport", unit: prey.id, pos: { ...prey.pos }, z: prey.z ?? floor(prey.pos), facing: prey.facing });
}
/** She lets go of him: over the platform he lands, past its edge he falls. In heroic she then drains the raid, in normal she is gone. */
function letGo(world: World, unit: Unit): void {
  const ai = add(unit), prey = ai.prey === undefined ? undefined : world.units[ai.prey];
  if (ai.grabbed && prey && hasAura(prey, S.carry)) removeAura(world, prey, S.carry);
  if (prey && ai.grabbed) setDown(world, prey);
  ai.grabbed = false;
  delete ai.prey;
  if (!unit.alive) return;
  if (!isHeroic(world)) { ai.gone = world.time + 1000; stopMoving(world, unit); return; }
  // GoSiphon: 5–15 yd from the middle on her side, 14–18 yd up, 80 % faster.
  ai.siphon = true;
  delete ai.nonAttackable;
  unit.fly = true;
  const at = offset(LICH_KING.centre, angleTo(LICH_KING.centre, unit.pos), 5 + next(world.rng) * 10);
  movePoint(world, unit, at, unit.runSpeed * 1.8, 0, undefined, 855 + next(world.rng) * 4);
  ai.wake = world.time + Math.round((dist(unit.pos, at) / (unit.runSpeed * 1.8)) * 1000) + 2000;
}

/** npc_vile_spirit and npc_wicked_spirit: they hang in the air, then each goes for one player and bursts at the first it touches. */
function spiritStep(world: World, boss: Unit, unit: Unit): void {
  const ai = add(unit), t = world.time, there = unit.kind === "wickedSpirit" ? inside(world) : players(world);
  if (t < ai.wake) return;
  let prey = ai.prey === undefined ? undefined : world.units[ai.prey];
  if (!prey?.alive || !there.includes(prey)) {
    if (!there.length) return;
    prey = pick(world.rng, there);
    ai.prey = prey.id;
    unit.target = prey.id;
    emit(world, { e: "target", unit: unit.id, target: prey.id });
    addThreat(unit, prey, unit.maxHp * 0.2, ENGAGE);
  }
  const z = prey.z ?? floor(prey.pos);
  if (unit.move.kind !== "point" || dist(unit.move.to, prey.pos) > 0.5) movePoint(world, unit, { ...prey.pos }, unit.runSpeed, 0, prey.id, z);
  const touched = there.some((p) => Math.hypot(dist(p.pos, unit.pos), (p.z ?? z) - (unit.z ?? z)) <= p.combatReach + unit.combatReach);
  if (!touched) return;
  emit(world, { e: "spell", unit: unit.id, spell: S.spiritBurst, target: null });
  for (const p of there) if (dist(p.pos, unit.pos) <= 5 + p.combatReach) hurt(world, boss, p, S.spiritBurst, roll(world, "spiritBurst"));
  despawn(world, unit);
}

// ---- Inside Frostmourne ----

function cross(world: World, unit: Unit, into: boolean, to: Vec): void {
  stopMoving(world, unit);
  if (into) unit.phase = SWORD_PHASE; else delete unit.phase;
  unit.pos = { ...to };
  unit.z = into ? SWORD.floor : floor(to);
  if (into) unit.facing = SWORD.facing;
  emit(world, { e: "teleport", unit: unit.id, pos: { ...to }, z: unit.z, facing: unit.facing });
}
/** The pets go where their masters go. */
const withPets = (world: World, p: Unit): Unit[] => [p, ...inWorld(world).filter((u) => u.kind === "pet" && u.owner === p.id && u.alive)];

function enterSword(world: World, boss: Unit, who: Unit[]): void {
  const ai = his(boss), t = world.time, heroic = isHeroic(world), rng = world.rng;
  if (!who.length) return;
  const state: SwordState = {
    heroic, since: t, who: who.map((p) => p.id), back: heroic ? t + 42000 : t + 61000, favor: t + 1000, said: 0, hate: 0, restore: null, rip: null,
    bombs: [], gnaw: t + 1000, bombNext: t + 1000, aimedNext: t + 2000, wakeNext: t + 3000, woken: 0,
  };
  for (const p of who) {
    for (const spell of [S.harvestSoul, S.harvestSouls]) if (hasAura(p, spell)) removeAura(world, p, spell);
    const at = heroic ? offset(SWORD.middle, next(rng) * 2 * Math.PI, 2 + next(rng) * 18) : SWORD.arrive;
    emit(world, { e: "spell", unit: p.id, spell: S.harvestVisual, target: null });
    emit(world, { e: "spell", unit: p.id, spell: S.harvestFlies, target: boss.id });
    for (const u of withPets(world, p)) cross(world, u, true, at);
    emit(world, { e: "spell", unit: p.id, spell: heroic ? S.inSwordHeroic : S.inSword, target: p.id, at: { ...at }, z: SWORD.floor });
    addAura(world, p, heroic ? S.inSwordHeroic : S.inSword, Infinity, p);
  }
  ai.sword = state;
  const put = (kind: AddKind, at: Vec, facing: number, z: number): Unit => { const u = spawnAdd(world, boss, kind, at, facing, 2000, z); u.phase = SWORD_PHASE; return u; };
  const terenas = put("terenas", heroic ? SWORD.middle : SWORD.terenas, 4.6993, SWORD.floor);
  terenas.raidUnit = true;
  if (heroic) {
    emit(world, { e: "cast", unit: terenas.id, spell: S.restoreSouls, target: null, ms: 40000 });
    for (const [x, y] of shuffle(rng, [...SWORD.spirits])) { const u = put("wickedSpirit", { x, y }, 0, SWORD.spiritZ); u.fly = true; add(u).wake = Infinity; }
    return;
  }
  terenas.hp = Math.round(terenas.maxHp / 2);
  addAura(world, terenas, S.lightsFavor, Infinity, terenas);
  const warden = put("warden", SWORD.warden, 1.5592, SWORD.floor);
  addAura(world, warden, S.darkHunger, Infinity, warden);
  schedule(add(warden).timers, rng, t, 1, 12000, 15000);
  for (const p of who) addThreat(warden, p, 0, ENGAGE);
}

const swordUnit = (world: World, kind: AddKind): Unit | undefined => inWorld(world).find((u) => u.kind === kind && u.alive);
/** For the playbook's rules in normal: Terenas' health in percent while he fights the warden in the sword, else 0, and whether the warden casts Soul Rip. */
export const terenasHealth = (world: World): number => { const t = swordUnit(world, "terenas"); return t && swordUnit(world, "warden") ? (100 * t.hp) / t.maxHp : 0; };
/** The warden's health in percent while the two fight, else 100. */
export const wardenHealth = (world: World): number => { const w = swordUnit(world, "warden"); return w ? (100 * w.hp) / w.maxHp : 100; };
export const ripping = (world: World): boolean => swordUnit(world, "warden")?.cast?.spell === S.soulRip;

function leaveSword(world: World, boss: Unit): void {
  const ai = his(boss), state = ai.sword;
  if (!state) return;
  ai.sword = null;
  for (const kind of ["wickedSpirit", "warden", "terenas"]) for (const u of inWorld(world)) if (u.kind === kind) despawn(world, u);
  for (const id of state.who) {
    const p = world.units[id]!;
    for (const spell of [S.soulRip, S.inSword, S.inSwordHeroic]) if (hasAura(p, spell)) removeAura(world, p, spell);
    // Harvest Soul 72597 sets them down before him, wherever he stands.
    const at = clear(offset(boss.pos, next(world.rng) * 2 * Math.PI, 6), 42);
    for (const u of [p, ...inWorld(world).filter((x) => x.kind === "pet" && x.owner === p.id)]) if (inSword(u)) cross(world, u, false, at);
  }
  if (!state.heroic) return;
  // ACTION_TELEPORT_BACK (l.770–800): Defile at once, Soul Reaper after 7–12 s, everybody fights again.
  const t = world.time, rng = world.rng;
  cancel(ai.timers, EVENT_START_ATTACK);
  schedule(ai.timers, rng, t, EVENT_START_ATTACK, 1000);
  schedule(ai.timers, rng, t, EVENT_DEFILE, 1000);
  schedule(ai.timers, rng, t, EVENT_REAPER, 7000, 12000);
  for (const u of inWorld(world)) if (u.alive && u.kind === "ragingSpirit") add(u).wake = Math.min(add(u).wake, t);
}

/** A creature's blow at another creature: its armour, no avoidance [I: AttackerStateUpdate's table between two creatures is not built]. */
const blow = (world: World, from: Unit, at: Unit, factor = 1): number => {
  const before = at.hp;
  applyDamage(world, from, at, 0, Math.round(addWeapon(world, from) * factor * (1 - armorReduction(at, from.level))), {});
  return before - at.hp;
};

function swordStep(world: World, boss: Unit, s: SwordState): void {
  const t = world.time, terenas = swordUnit(world, "terenas");
  const alive = inside(world);
  if (s.heroic) {
    if (!alive.length || t >= s.back) {
      if (alive.length) emit(world, { e: "spell", unit: terenas?.id ?? boss.id, spell: S.restoreSouls, target: null });
      leaveSword(world, boss);
      return;
    }
    // The sword gnaws at every soul in it: 73655, 2000 shadow a second.
    if (t >= s.gnaw) { s.gnaw += 1000; for (const p of alive) hurt(world, boss, p, S.inSwordHeroic, 2000, true); }
    // One bomb a second somewhere within 25 yd, one every two seconds over a player's head (73581, 74300).
    const bomb = (at: Vec) => s.bombs.push({ id: 3_000_000 + his(boss).laid++, ...at, at: t + BOMB_MS });
    if (t >= s.bombNext) { s.bombNext += 1000; bomb(offset(SWORD.middle, next(world.rng) * 2 * Math.PI, next(world.rng) * 25)); }
    if (t >= s.aimedNext) { s.aimedNext += 2000; bomb({ ...pick(world.rng, alive).pos }); }
    for (const b of s.bombs.filter((x) => t >= x.at)) {
      emit(world, { e: "spell", unit: boss.id, spell: S.explosion, target: null, from: { x: b.x, y: b.y, z: SWORD.floor } }); // the bomb casts it itself (l.3452)
      for (const p of alive) if (dist(p.pos, b) <= SWORD.bombRadius) hurt(world, boss, p, S.explosion, roll(world, "explosion"));
    }
    s.bombs = s.bombs.filter((x) => t < x.at);
    if (t >= s.wakeNext && s.woken < 13) {
      s.wakeNext += 3000;
      s.woken++;
      const u = inWorld(world).find((x) => x.kind === "wickedSpirit" && x.alive && add(x).wake === Infinity);
      if (u) add(u).wake = t;
    }
    return;
  }
  const warden = swordUnit(world, "warden");
  // He died in there: the sword keeps his soul.
  if (!alive.length) { feed(world, boss); leaveSword(world, boss); return; }
  const speech = [2000, 11000, 25000];
  if (terenas && s.said < speech.length && t >= s.since + speech[s.said]!) say(world, terenas, s.said++);
  if (s.restore !== null) {
    if (t < s.restore) return;
    say(world, boss, LICH_KING.texts.escape);
    leaveSword(world, boss);
    return;
  }
  if (!warden) {
    s.restore = t + 2000;
    if (terenas) emit(world, { e: "cast", unit: terenas.id, spell: S.restoreSoul, target: null, ms: 2000 });
    return;
  }
  // Terenas falls or the minute is over: Destroy Soul.
  if (!terenas || t >= s.back) {
    emit(world, { e: "spell", unit: warden.id, spell: S.destroySoul, target: null });
    if (terenas) emit(world, { e: "spell", unit: terenas.id, spell: S.terenasLoses, target: null });
    for (const p of alive) kill(world, p, warden);
    return;
  }
  if (t >= s.favor) { s.favor += 1000; terenas.hp = Math.min(terenas.maxHp, terenas.hp + 5000); }
  if (t < s.since + 2000) return;
  if (melee(world, terenas, warden, 2000)) s.hate += blow(world, terenas, warden, 1 + terenas.hp / terenas.maxHp);
  // The warden: at whom he hates most, by the damage of the two [I].
  const wardenAi = add(warden), rival = alive.reduce<Unit | undefined>((a, p) => (!a || (warden.threat[p.id] ?? 0) > (warden.threat[a.id] ?? 0) ? p : a), undefined);
  const target = rival && (warden.threat[rival.id] ?? 0) > s.hate * 1.1 ? rival : terenas;
  if (warden.target !== target.id) { warden.target = target.id; emit(world, { e: "target", unit: warden.id, target: target.id }); }
  if (s.rip) {
    const prey = world.units[s.rip.target]!;
    if (!warden.cast || !prey.alive || !hasAura(prey, S.soulRip)) {
      if (hasAura(prey, S.soulRip)) removeAura(world, prey, S.soulRip);
      warden.cast = null;
      s.rip = null;
    } else {
      while (s.rip && t >= s.rip.next) { s.rip.next += 1000; s.rip.tick++; dealDamage(world, warden, prey, S.soulRip, 5000 * s.rip.tick, { tick: true }); if (s.rip.tick >= 8) { removeAura(world, prey, S.soulRip); s.rip = null; warden.cast = null; } }
      return;
    }
  }
  if (due(wardenAi.timers, t) !== null) {
    if (dist(warden.pos, target.pos) <= 30 && !moduleCastRefusal(world, warden, S.soulRip) && startCast(world, warden, S.soulRip, 8000, target.id)) {
      stopMoving(world, warden);
      addAura(world, target, S.soulRip, 8000, warden);
      s.rip = { target: target.id, next: t + 1000, tick: 0 };
    }
    schedule(wardenAi.timers, world.rng, t, 1, 23000, 27000);
    if (warden.cast) return;
  }
  if (!melee(world, warden, target, 2000)) return;
  const before = target.hp;
  if (target === terenas) blow(world, warden, terenas); else strikeHit(world, warden, target, addWeapon(world, warden));
  // Dark Hunger: half of what he deals heals him.
  warden.hp = Math.min(warden.maxHp, warden.hp + Math.max(0, before - target.hp) / 2);
}

// ---- The engine's hooks ----

export function damageLands(world: World, source: Unit, unit: Unit, amount: number, _extra: DamageExtra, _spell: number): number {
  if (unit.kind === "valkyr") {
    const ai = add(unit);
    // Heroic: below half she lets go and drains the raid from above (DamageTaken, l.2465).
    if (isHeroic(world) && !ai.siphon && ai.grabbed && unit.hp - amount < unit.maxHp / 2) letGo(world, unit);
    return amount;
  }
  if (unit.kind !== "boss" || unit.ai.script !== "lichking") return amount;
  const ai = his(unit);
  if (ai.doneAt !== null) return world.run?.scene?.which === "outro" ? Math.max(0, Math.min(amount, unit.hp - 1)) : 0;
  // While they are in Frostmourne he cannot be hurt from outside (l.815).
  if (ai.sword?.heroic && !inSword(source)) return 0;
  return Math.min(amount, unit.hp - 1);
}

export function died(world: World, unit: Unit): void {
  const boss = king(world);
  if (!boss) return;
  if (unit.kind === "valkyr") { letGo(world, unit); return; }
  if (unit.kind === "player") {
    if (his(boss).engaged && his(boss).doneAt === null) say(world, boss, LICH_KING.texts.kill);
    // The dead of Frostmourne lie on the platform again.
    if (inSword(unit)) cross(world, unit, false, clear(boss.pos, 42));
  }
}

/** UpdateAI (l.985–1260). */
export const lichKingAI: System = (world) => {
  const boss = king(world);
  if (!boss?.alive) return;
  const ai = his(boss), t = world.time;
  if (ai.doneAt !== null) { if (world.run?.scene?.which === "outro") falls(world, boss, ai); return; }
  if (!ai.engaged) {
    if (!world.run || world.run.counting) return;
    const attacker = victim(world, boss);
    const first = attacker !== null ? world.units[attacker]! : units(world).find((p) => dist(p.pos, boss.pos) <= aggroRange(boss, p));
    if (!first) return;
    engage(world, boss, first);
  }
  hazards(world, boss);
  if (ai.phase === 3 && boss.hp <= boss.maxHp * 0.1 && !boss.cast) {
    // His outro: Fury of Frostmourne ends the fight for the raid's side.
    ai.doneAt = t;
    stopMoving(world, boss);
    for (const u of inWorld(world)) if (isAdd(u)) { if (u.kind === "valkyr") letGo(world, u); despawn(world, u); }
    leaveSword(world, boss);
    Object.assign(ai, { defiles: [], traps: [], plagues: [], infest: [], pain: [], reapers: [] });
    for (const p of inWorld(world)) if (p.kind === "player") for (const spell of [S.infest, S.plague, S.pain, S.soulReaper, S.defile, S.carry, S.harvestSoul, S.harvestSouls]) if (hasAura(p, spell)) removeAura(world, p, spell);
    return;
  }
  if (ai.mode === "fight" && !boss.cast && ((ai.phase === 1 && boss.hp <= boss.maxHp * 0.7) || (ai.phase === 2 && boss.hp <= boss.maxHp * 0.4))) transition(world, boss);
  if (ai.mode === "walk" && boss.move.kind === "none") winterBegins(world, boss);
  const id = updateVictim(world, boss, ai.mode !== "fight");
  const done = endCast(world, boss);
  if (done) finishCast(world, boss, done.spell);
  if (boss.cast) boss.facing = ai.castFacing;
  if ((boss.cast || t < ai.raising) && ai.mode === "fight") return;
  if (ai.mode === "walk") return;
  const event = due(ai.timers, t);
  if (event !== null) execute(world, boss, event);
  if (ai.mode !== "fight" || boss.cast || id === null) return;
  const target = world.units[id]!;
  if (!target.alive || !melee(world, boss, target, LICH_KING.attackTime / (hasAura(boss, S.soulReaperHaste) ? 2 : 1) / (hasAura(boss, S.berserk) ? 2.5 : 1))) return;
  strikeHit(world, boss, target, weapon(world, boss));
  ai.marked[target.id] = t + 60000;
};

// ---- What the raid sees ----

export const phaseOf = (boss: Unit): number => his(boss).phase;
/**
 * Val'kyrs are here, or come within 7 s: the raid stays on one point in the middle, so that all of them carry their prey the same, the longest
 * way, one beside the other, and spreads for Defile only at the last moment [I].
 */
export function valkyrsNear(world: World, boss: Unit): boolean {
  const ai = his(boss);
  if (ai.phase !== 2) return false;
  return ai.valkyrsLeft > 0 || ai.timers.some((t) => t.id === EVENT_VALKYR && t.at - world.time <= 7000)
    || inWorld(world).some((u) => u.kind === "valkyr" && u.alive && add(u).siphon !== true && add(u).gone === undefined);
}

const LIGHT_SNOWSTORM = 2490, LIGHT_SOULSTORM = 2508;
/** SetZoneOverrideLight: the snowstorm from his first winter on, the soulstorm in his ending (l.1545), the throne's own light again with his death (l.687, l.736). */
export const skies = (world: World): readonly SkyLight[] => { const boss = king(world); return (boss && his(boss).skies) ?? []; };
export function soulstorm(world: World, boss: Unit): void { (his(boss).skies ??= []).push({ light: LIGHT_SOULSTORM, from: world.time, fade: 10000 }); }

/** 0: no winter; 1: he walks to the middle or his winter blows and the outer ring is not there; 2: the outer ring stands, it is safe out there. */
export function winter(boss: Unit): number {
  const ai = his(boss);
  if (ai.mode !== "walk" && ai.mode !== "winter") return 0;
  // From Quake's cast on it is time to go in: the outer ring falls five seconds after it.
  if (boss.cast?.spell === S.quake) return 0;
  return ai.outer ? 2 : 1;
}
/** The ms until his winter hurts: his walk to the middle, the 2.5 s cast, and its first tick a second later. */
function winterLeft(world: World, boss: Unit): number {
  const ai = his(boss);
  if (ai.winterUntil > 0) return 0;
  if (boss.cast?.spell === S.winter) return boss.cast.until - world.time + 1000;
  return (fromCentre(boss.pos) / LICH_KING.runSpeed) * 1000 + 3500;
}
/** He begins Defile within the next seconds, or casts it now. */
export const defiling = (boss: Unit): boolean => his(boss).defileTarget !== null;
export const plagued = (boss: Unit): number => his(boss).plagues.length;
export const swordOpen = (boss: Unit): boolean => his(boss).sword !== null;

/** What burns (the traps with all the ground their blast throws people from): the Defiles, the traps, the winter while it blows, the bombs in the sword. */
/** The outer ring of the platform: whole, about to fall (Quake), broken, or about to come back (his second winter). */
export function ringOf(world: World): "whole" | "breaking" | "broken" | "rebuilding" {
  const boss = king(world);
  if (!boss) return "whole";
  const ai = his(boss);
  return ai.outer ? (ai.shatterAt !== null ? "breaking" : "whole") : ai.rebuildAt !== null ? "rebuilding" : "broken";
}
/**
 * The four ice shards on the platform (202141–202144) shatter as his first winter lands: 68981 (74270/74271/74272) opens them (effect 86, action 8;
 * conditions of the world database), the second one (72259) has no such effect, and only a new fight closes them again (boss_the_lich_king.cpp
 * l.484–488). The snowstorm comes in the same moment (skies).
 */
export const shardsStand = (world: World): boolean => { const boss = king(world); return !boss || his(boss).skies === undefined; };
export const ringUp = (world: World): boolean => ringOf(world) === "whole" || ringOf(world) === "breaking";
/** Whether this Shadow Trap still arms. */
export const arming = (world: World, id: number): boolean => { const boss = king(world); return !!boss && his(boss).traps.some((x) => x.id === id && world.time < x.armed); };

/** His way down from the Frozen Throne (LichKingIntro, boss_the_lich_king.cpp l.311, walked: 2.5 yd/s), [I] in the countdown instead of before the talk. */
export function arrival(left: number): { pos: Vec; z: number; facing: number } | null {
  const way = [[432.0851, -2123.673, 864.6582], [457.8351, -2123.423, 841.1582], [465.0730, -2123.470, 840.8569]] as const;
  let back = (left / 1000) * 2.5;
  for (let i = way.length - 1; i > 0; i--) {
    const [ax, ay, az] = way[i - 1]!, [bx, by, bz] = way[i]!, long = Math.hypot(bx - ax, by - ay, bz - az);
    const facing = Math.atan2(by - ay, bx - ax);
    if (back <= long) { const f = back / long; return { pos: { x: bx + (ax - bx) * f, y: by + (ay - by) * f }, z: bz + (az - bz) * f, facing }; }
    back -= long;
  }
  return { pos: { x: way[0][0], y: way[0][1] }, z: way[0][2], facing: 0 };
}

export function burning(world: World): { id: number; pos: Vec; radius: number; spell: number }[] {
  const boss = king(world);
  if (!boss) return [];
  const ai = his(boss);
  return [
    ...ai.defiles.map((d) => ({ id: d.id, pos: d.pos, radius: LICH_KING.defileRadius * d.scale + 1.5, spell: S.defileHit })),
    ...ai.traps.map((x) => ({ id: x.id, pos: x.pos, radius: 11.5, spell: S.shadowTrap })),
    ...(ai.sword?.heroic ? ai.sword.bombs.map((b) => ({ id: b.id, pos: { x: b.x, y: b.y }, radius: SWORD.bombRadius, spell: S.explosion })) : []),
  ];
}
/** Who runs at whom: a spirit that has woken, an Ice Sphere. */
export const hunts = (world: World): { unit: Unit; prey: number }[] => inWorld(world).filter((u) => u.alive && (u.kind === "vileSpirit" || u.kind === "wickedSpirit" || u.kind === "sphere") && add(u).prey !== undefined && add(u).wake <= world.time)
  .map((unit) => ({ unit, prey: add(unit).prey! }));

/** The plague is left on its bearer until one of the adds stands by him to take it, at most until shortly before its first tick. */
export function plagueWaits(world: World, unit: Unit, until: number): boolean {
  const boss = king(world);
  const x = boss && his(boss).plagues.find((y) => y.unit === unit.id);
  if (!x || x.next - world.time < until) return false;
  // The nearest within its jump takes it: that has to be an add, not a neighbour in the raid.
  const next = [...players(world), ...inWorld(world).filter((u) => u.alive && (u.kind === "horror" || u.kind === "ghoul"))].filter((u) => u !== unit).sort((a, b) => dist(a.pos, unit.pos) - dist(b.pos, unit.pos))[0];
  return !next || next.kind === "player" || dist(next.pos, unit.pos) > 9;
}

/**
 * Where a player inside Frostmourne goes: in normal next to the warden (melee) or 15 yd from him, in heroic where no bomb falls, as near as
 * that is to where he stands [I]; and who is on the outer ring at Quake, goes in. Null: neither.
 */
export function elsewhere(world: World, unit: Unit): { spot: Vec; leash: number; urgent?: true } | null {
  const boss = king(world), s = boss && his(boss).sword;
  // Quake: off the outer ring, whatever he is doing.
  if (boss && !inSword(unit) && (boss.cast?.spell === S.quake || his(boss).mode === "quake") && fromCentre(unit.pos) > 44)
    return { spot: offset(LICH_KING.centre, angleTo(LICH_KING.centre, unit.pos), 40), leash: 1, urgent: true };
  // Defile: clear of where it lands, before it does. Whom it is cast at runs by the playbook's rule.
  const marked = boss?.cast?.spell === S.defile && his(boss).defileTarget !== null ? world.units[his(boss).defileTarget!] : undefined;
  // He does nothing else before he has run (25 Dec 2026: he stayed in the camp to shoot at a Val'kyr, and it was laid into the raid).
  if (marked === unit && !inSword(unit)) return null;
  if (boss && marked && marked !== unit && !inSword(unit) && !carried(world, unit)) {
    const burns = circles(his(boss));
    const spot = stepAside(unit, marked, world.run?.orders[marked.id]?.spot ?? marked.pos, Math.max(0, boss.cast!.until - world.time), (p) => footing(world, p) && fromCentre(p) < LICH_KING.inner - 2, burns);
    if (spot) return { spot, leash: 1, urgent: true };
  }
  const cure = boss && !inSword(unit) ? toCure(world, unit) : null;
  if (cure && footing(world, cure)) return { spot: cure, leash: 1, urgent: true };
  // In one, or at its edge: straight out of it, not through it to his place on the other side.
  if (boss && !inSword(unit) && !carried(world, unit)) {
    const spot = straightOut(unit.pos, circles(his(boss)), (p) => footing(world, p));
    if (spot) return { spot, leash: 0.5, urgent: true };
  }
  // His winter: off the inner platform, towards his place out there.
  if (boss && winter(boss) > 0 && !inSword(unit) && !carried(world, unit) && fromCentre(unit.pos) < LICH_KING.winterRadius + 1)
    return { spot: { ...(unit.ai.wayOut = wayOut(unit, LICH_KING.centre, Math.PI / 2 + (his(boss).formation?.turn ?? 0) + sideOf(world, unit), LICH_KING.winterRadius + 2, winterLeft(world, boss), circles(his(boss)), unit.ai.wayOut as Vec | undefined)) }, leash: 0.5, urgent: true };
  if (unit.ai.wayOut !== undefined) delete unit.ai.wayOut;
  // The camp stands together until the Val'kyrs have seized their three; from then on who shoots stays where one is in his range (25 Dec 2026:
  // the ranged walked 30 to 40 yd back from the Defile to the camp's place while the second three flew off).
  if (boss && !inSword(unit) && his(boss).phase === 2 && winter(boss) === 0 && (unit.role === "ranged" || unit.role === "hunter") && !carried(world, unit)
    && inWorld(world).some((u) => u.alive && u.kind === "valkyr" && add(u).grabbed && !spared(unit, u, world) && dist(u.pos, unit.pos) <= STAY_FROM))
    return { spot: { ...unit.pos }, leash: 3 };
  if (!s || !inSword(unit)) return null;
  if (!s.heroic) {
    const warden = swordUnit(world, "warden");
    if (!warden) return { spot: { ...unit.pos }, leash: 5 };
    // A healer stands within a Hammer of Justice's 10 yd of the warden (25 Dec 2026).
    const near = unit.role === "melee" || unit.role === "tank" ? 2.5 : unit.role === "healer" ? 8 : 15, spot = offset(warden.pos, angleTo(warden.pos, unit.pos), near);
    return { spot: dist(spot, SWORD.middle) <= SWORD.radius ? spot : offset(warden.pos, angleTo(warden.pos, SWORD.middle), near), leash: near < 5 ? 1.5 : near < 10 ? 2 : 10 };
  }
  const bombs = s.bombs, hunters = hunts(world).filter((h) => h.prey === unit.id).map((h) => h.unit.pos);
  const score = (p: Vec): number => bombs.reduce((n, b) => n + (dist(p, b) <= SWORD.bombRadius + 1 ? 40 - Math.min(20, (b.at - world.time) / 500) : 0), 0)
    + hunters.reduce((n, h) => n + 3 * Math.max(0, 12 - dist(p, h)), 0) + dist(p, unit.pos);
  let best: Vec = { ...unit.pos }, bestScore = dist(best, SWORD.middle) > SWORD.radius ? Infinity : score(best);
  for (const r of [4, 11, 17, 22]) for (let i = 0; i < 20; i++) {
    const p = offset(SWORD.middle, (i * Math.PI) / 10, r), v = score(p);
    if (v < bestScore - 1) { best = p; bestScore = v; }
  }
  return { spot: best, leash: 1 };
}

/**
 * Whom the healers count lower than he is (BossModule.healFirst) [I: the amounts]: whose soul he harvests (7,500 a second for 6 s in 10N; he
 * who dies feeds the king), whom Soul Reaper will hit in under 5 s, and whom Infest still eats until he is above 90 %.
 */
export function healFirst(unit: Unit): number {
  if (hasAura(unit, S.harvestSoul)) return 60;
  if (hasAura(unit, S.soulReaper)) return 35;
  return hasAura(unit, S.infest) && unit.hp <= unit.maxHp * 0.9 ? 15 : 0;
}

/** Whether another tank near enough to come has fewer of the big adds on him than this one: the next is his. */
function busier(world: World, tank: Unit): boolean {
  const has = (t: Unit) => inWorld(world).filter((u) => u.alive && u.target === t.id && (u.kind === "horror" || u.kind === "ragingSpirit")).length;
  const mine = has(tank);
  return mine > 0 && inWorld(world).some((u) => u.kind === "player" && u.alive && u.role === "tank" && u !== tank && samePhase(u, tank) && !u.ai.controlled && has(u) < mine);
}

/** The classes whose healers cure a disease, from 30 yd. */
const CURES = ["priest", "paladin", "shaman"], CURE_FROM = 24;
/** A Val'kyr this near is in every caster's range, her combat reach of 8 not counted [I]. */
const STAY_FROM = 33;
/** Where a bearer of the plague goes with none of the adds to take it: into a curer's range. */
function toCure(world: World, unit: Unit): Vec | null {
  if (!hasAura(unit, S.plague) || unit.role === "tank" || inWorld(world).some((u) => u.alive && (u.kind === "horror" || u.kind === "ghoul"))) return null;
  const by = players(world).filter((p) => p !== unit && p.role === "healer" && CURES.includes(p.cls ?? "") && !carried(world, p)).sort((a, b) => dist(a.pos, unit.pos) - dist(b.pos, unit.pos))[0];
  return by && dist(by.pos, unit.pos) > CURE_FROM ? offset(by.pos, angleTo(by.pos, unit.pos), CURE_FROM - 2) : null;
}

/**
 * The cones of the adds who fight someone: the Shambling Horror's Shockwave (90 degrees, 20 yd) and the Raging Spirit's Soul Shriek (60 degrees,
 * 15 yd). Everybody but the tank keeps out of them.
 */
export function fronts(world: World): Front[] {
  const out: Front[] = [];
  for (const unit of inWorld(world)) {
    if (!unit.alive || unit.target === null || (unit.kind !== "horror" && unit.kind !== "ragingSpirit")) continue;
    const victim = world.units[unit.target]!, horror = unit.kind === "horror";
    out.push({ id: unit.id, victim: victim.id, pos: unit.pos, facing: angleTo(unit.pos, victim.pos), half: horror ? Math.PI / 4 : Math.PI / 6, range: (horror ? 20 : 15) + 1.5, everyone: true });
  }
  return out;
}

/** Val'kyrs past half their health in heroic drain from the air: nobody turns to them; spirits high up are out of the melee's reach. */
export function spared(unit: Unit, target: Unit, world?: World): boolean {
  if (!samePhase(unit, target)) return true;
  // While his winter blows nobody goes in for an add that cannot be struck from the ring.
  const boss = world && king(world);
  if (boss && winter(boss) > 0 && unit.role === "melee" && fromCentre(target.pos) + reach(unit, target) < LICH_KING.winterRadius + 1) return true;
  // A Raging Spirit is the tanks' first: it hits for more than a player has (25 Dec 2026: 9 of the 25-player raids' deaths in his first winter).
  if (target.kind === "ragingSpirit" && world && unit.role === "tank") {
    // Another tank's stays his, and once the winter is over the main tank goes to the Lich King.
    const holder = target.target === null ? undefined : world.units[target.target];
    return holder !== unit && (holder?.role === "tank" || (boss !== undefined && winter(boss) <= 0 && unit.id === world.run?.mainTank) || busier(world, unit));
  }
  // The horror is the damage dealers' in his winter only, when there is nobody else to strike [I]; before it the plague kills it.
  if (target.kind === "horror" && world && unit.role !== "tank" && (!boss || winter(boss) <= 0 || target.target === null || world.units[target.target]?.role !== "tank")) return true;
  if (target.kind === "ragingSpirit" && world) {
    const holder = target.target === null ? undefined : world.units[target.target];
    if (holder?.role !== "tank" && inWorld(world).some((u) => u.kind === "player" && u.alive && u.role === "tank" && samePhase(u, target))) return true;
  }
  if (target.kind === "valkyr") return add(target).siphon === true || (add(target).grabbed !== true && add(target).gone === undefined) || add(target).gone !== undefined;
  if (target.kind === "sphere") return unit.role === "melee" || unit.role === "tank";
  if (target.kind === "vileSpirit" || target.kind === "wickedSpirit") return unit.role === "melee" || unit.role === "tank";
  if (target.kind === "terenas") return true;
  if (target.kind === "boss") { const s = his(target).sword; return s !== null && s.heroic; }
  return false;
}

/** The sphere's channel, whose ticks 69099 hurt. */
const ICE_PULSE_CHANNEL = 69091;
/** His channels: Quake (72262, 5 s), the ghouls he raises (70358, 3 s), the soul he draws out (68980, 73654), a sphere's pulse at its prey (69091), the warden's Soul Rip (69397). */
export function links(world: World): Link[] {
  const boss = king(world), out: Link[] = [];
  if (!boss?.alive) return out;
  const ai = his(boss), channel = (from: Unit, to: number[], spell: number) => out.push({ from: from.id, to, spell, kit: "channel" });
  // The ending's Raise Dead (scene.ts).
  if (hasAura(boss, 71769)) channel(boss, [], 71769);
  if (ai.mode === "quake" && ai.shatterAt !== null) channel(boss, [], S.quake);
  if (world.time < ai.raising && ai.mode === "fight") channel(boss, [], S.ghouls);
  if (ai.harvest) channel(boss, [ai.harvest.target], S.harvestSoul);
  if (ai.harvestAll) channel(boss, players(world).filter((p) => hasAura(p, S.harvestSouls)).map((p) => p.id), S.harvestSouls);
  for (const u of inWorld(world)) {
    if (!u.alive) continue;
    if (u.kind === "sphere" && u.target !== null && world.units[u.target]?.alive) channel(u, [u.target], ICE_PULSE_CHANNEL);
    else if (u.cast?.spell === S.soulRip && u.cast.target !== null) channel(u, [u.cast.target], S.soulRip);
  }
  return out;
}
