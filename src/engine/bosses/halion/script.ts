// Halion the Twilight Destroyer, ported from AzerothCore's script (.pb-build/src/server/scripts/Northrend/ChamberOfAspects/RubySanctum/
// boss_halion.cpp, "l." below) with the spell data from Spell.dbc and SpellDifficulty.dbc. Three phases: he fights in the physical realm to
// 75 %, his twilight self in the Twilight Realm to 50 %, then both at once with one health, and the raid in two halves. The realm is phase 32
// (Unit.phase). Figures marked [I] are inferred.

import type { Link, Mark } from "../../boss.ts";
import { addUnit, despawn, emit, inWorld, type System } from "../../world.ts";
import type { Unit, World } from "../../types.ts";
import { is25, isHeroic } from "../../types.ts";
import { cancel, due, schedule, type Timer } from "../../timers.ts";
import { next, pick, range } from "../../rng.ts";
import { angleTo, dist, offset, type Vec } from "../../geometry.ts";
import { addAura, addStack, addThreat, aggroRange, dealDamage, ENGAGE, hasAura, isUnattackable, kill, removeAura, stacksOf, strike, strikeHit, victim, type DamageExtra, throughArmor } from "../../combat.ts";
import { creatureAttackPower, endCast, melee, rollWeapon, startCast, updateVictim } from "../../creature.ts";
import { stopMoving, throwFrom } from "../../movement.ts";
import { raidUnits } from "../../pet.ts";
import { samePhase } from "../../phase.ts";
import type { Wheel } from "../../wheel.ts";
import { CENTRE, ground } from "./ground.ts";
import { meleeModifier } from "../risingGodsMelee.ts";

type Mode = World["difficulty"];
const by = <T>(n10: T, n25: T, h10: T, h25: T): Record<Mode, T> => ({ "10n": n10, "25n": n25, "10h": h10, "25h": h25 });

/** creature_classlevelstats of a warrior: level 83's basehp0 [the raid bosses' here] and damage_exp2, level 82's basehp2 and damage_exp2. */
const W83 = { base: 177.074, attackPower: 805 }, W82 = { base: 173.024, attackPower: 782 }, HP83 = 13945, HP82 = 13481;

export const HALION = {
  entry: 39863, twilightEntry: 40142,
  level: 83,
  combatReach: 18,
  health: by(HP83 * 800, HP83 * 2900, HP83 * 1100, HP83 * 4200),
  damageModifier: by(71.7, 217.5, 102.2, 385.4),
  weapon: W83,
  attackTime: 1500,
  runSpeed: 7 * 1.42857,
  home: { x: 3156, y: 533.811 } as Vec,
  centre: CENTRE,
  z: 72.9882,
  facing: 3.15905,
  texts: { aggro: 2, meteor: 3, phaseTwo: 4, death: 5, kill: 6, berserk: 7 },
  twilightTexts: { spheres: 1, phaseThree: 2, deeper: 3, outward: 4, warn: 5, kill: 6 },
  spells: {
    cleave: 74524, tailLash: 74531, flameBreath: 74525, darkBreath: 74806,
    meteor: 74637, meteorHit: 74648, meteorFire: 74712, flame: 74717, combustionSummon: 74610,
    combustion: 74562, combustionMark: 74567, combustionBlast: 74607, combustionGround: 74630, combustionBurn: 75883,
    consumption: 74792, consumptionMark: 74795, consumptionBlast: 74799, consumptionGround: 74802,
    phasing: 74808, division: 75063, realm: 74807, leaveRealm: 74812,
    dusk: 75483, cutter: 74768, cutterHit: 74769, pulse: 78862,
    corporeality: 74826, mending: 75509,
    blazing: 75886, awaken: 75888,
    berserk: 26662,
  },
  /** CanAIAttack (l.258): 52 yd round his home; the ring of fire (GO 203007) keeps the raid inside. [I] The bots' floor ends a little before it. */
  ring: 48,
} as const;
const S = HALION.spells;

/** The Twilight Realm's phase (74807, SPELL_AURA_PHASE 32), and one nobody is in: he is invisible and cannot be selected (74808). */
export const REALM = 32;
const AWAY = 64;

const ROLLS = {
  breath: by([17500, 22500], [26250, 33750], [26250, 33750], [39375, 50625]),
  tail: by([3063, 3937], [3063, 3937], [3063, 3937], [3063, 3937]),
  meteor: by([18750, 21250], [18750, 21250], [75000, 85000], [75000, 85000]),
  fire: by([4713, 5287], [4713, 5287], [4713, 5287], [4713, 5287]),
  flame: by([4713, 5287], [4713, 5287], [8012, 8988], [11310, 12690]),
  pool: by([2625, 3375], [3500, 4500], [7000, 9000], [8750, 11250]),
  cutter: by([13875, 16125], [13875, 16125], [41625, 48375], [41625, 48375]),
  orb: by([27000, 33000], [27000, 33000], [27000, 33000], [27000, 33000]),
  blazing: by([3700, 4300], [3700, 4300], [3700, 4300], [6938, 8063]),
} as const satisfies Record<string, Record<Mode, readonly [number, number]>>;
const roll = (world: World, what: keyof typeof ROLLS): number => range(world.rng, ...ROLLS[what][world.difficulty]);
/** Dusk Shroud: 75483, 75484, 75485, 75486. */
const DUSK = by(3000, 3000, 4000, 6000);
/** Combustion's fire in heroic goes on with who left it (75883, 75884): every 2 s for 16 s, once more for each time the ground burnt him (99 stacks). */
const BURN = by(0, 0, 2000, 3000), BURN_MS = 16000;

export const EVENT_CLEAVE = 1, EVENT_TAIL = 2, EVENT_BREATH = 3, EVENT_METEOR = 4, EVENT_COMBUSTION = 5, EVENT_CONSUMPTION = 6, EVENT_ORBS = 7, EVENT_SHOOT = 8, EVENT_CORPOREALITY = 9, EVENT_MENDING = 10,
  EVENT_BERSERK = 11;

/**
 * The orbs' round: their carrier turns to a trigger (40091) that walks a round of waypoints (path 426390, about 41 yd from the middle) at 2.5 × 2.2
 * yd/s, clockwise from the west. [I] An even turn at that speed, in place of the path's uneven one.
 */
const ORBIT = { radius: 46, start: Math.PI, speed: (2.5 * 2.2) / 41, warn: 5000, shoot: 9000, every: 300, width: 2.5, pulseRadius: 10 } as const;
/** The flames of the meteor: a step every 0.5 s, 8 yd on (74687–74689, radius 14), three of five straight on, else 45° to a side; each burns 25 s. */
const FLAME = { step: 500, on: 8, turn: Math.PI / 4, burns: 25000, radius: 3, most: 16 } as const;
/** Corporeality (74836 … 74831): what he deals and takes, in percent, from 0 % to 100 % in this realm (l.600–740). */
export const DEALT = [-70, -50, -30, -20, -10, 0, 15, 30, 60, 100, 200], TAKEN = [-100, -80, -50, -30, -15, 0, 20, 50, 100, 200, 400];

interface Pool { id: number; pos: Vec; radius: number; next: number; until: number; fire: boolean }
interface Fire { id: number; pos: Vec; facing: number; born: number; until: number; next: number; spread: boolean; middle: boolean }
interface HalionState {
  script: "halion";
  engaged: boolean;
  timers: Timer[];
  phase: 1 | 2 | 3;
  /** When he went out of this world: his timers stand still. */
  pausedAt: number | null;
  castFacing: number;
  /** Fiery Combustion and Soul Consumption: whom, the next tick, the end. */
  marks: { target: number; next: number; until: number; fire: boolean }[];
  burns: { target: number; next: number; until: number }[];
  pools: Pool[];
  fires: Fire[];
  meteor: { id: number; pos: Vec; at: number } | null;
  /** The beams: from this moment, to this one, the next hit. */
  shot: { from: number; until: number; next: number; pulse: number } | null;
  /** The orbs' angle is counted from here. */
  orbsSince: number;
  duskNext: number;
  /** The physical one's step, 0 … 10; the damage each took since the last look (1 as in l.612: none). */
  body: number; material: number; twilight: number;
  /** Counted from the split on. */
  counts: boolean;
  laid: number;
}
interface AddState { script: "halionAdd"; wake: number; next: number; frenzyAt: number }

const his = (boss: Unit): HalionState => boss.ai as unknown as HalionState;
const add = (unit: Unit): AddState => unit.ai as unknown as AddState;
export const halion = (world: World): Unit | undefined => inWorld(world).find((u) => u.kind === "boss" && u.ai.script === "halion");
export const twilight = (world: World): Unit | undefined => inWorld(world).find((u) => u.kind === "twilight");
export const inRealm = (unit: Unit): boolean => unit.phase === REALM;
export const phaseOf = (boss: Unit): number => his(boss).phase;
const isAdd = (u: Unit): boolean => u.kind === "inferno" || u.kind === "ember";
/** Whom his spells reach on this side. */
const units = (world: World, realm: boolean): Unit[] => raidUnits(world).filter((u) => u.alive && !isUnattackable(u) && inRealm(u) === realm);
const players = (world: World, realm: boolean): Unit[] => units(world, realm).filter((u) => u.kind === "player");
const floor = (p: Vec): number => ground(p.x, p.y, HALION.z + 2) ?? HALION.z;
const say = (world: World, unit: Unit, text: number): void => emit(world, { e: "say", unit: unit.id, text });
const inArc = (from: Unit, facing: number, p: Unit, half: number): boolean => {
  const off = angleTo(from.pos, p.pos) - facing;
  return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= half;
};

/** What this one deals now: his share of the body, and Berserk (26662: +500 % damage, +150 % haste). */
function dealt(world: World, who: Unit): number {
  const boss = halion(world);
  const body = boss && his(boss).counts && !isAdd(who) ? DEALT[who === boss ? his(boss).body : 10 - his(boss).body]! : 0;
  return (1 + body / 100) * (hasAura(who, S.berserk) ? 6 : 1) * (isAdd(who) ? 1 + 0.3 * stacksOf(who, S.awaken) : 1);
}
const hurt = (world: World, who: Unit, p: Unit, spell: number, amount: number, tick = false): void => dealDamage(world, who, p, spell, amount * dealt(world, who), tick ? { tick: true } : {});

export function spawnHalion(world: World, at: Vec = HALION.home, facing: number = HALION.facing): Unit {
  return addUnit(world, {
    kind: "boss", name: "Halion", level: HALION.level, pos: { ...at }, z: floor(at), facing, combatReach: HALION.combatReach, runSpeed: HALION.runSpeed, maxHp: Math.ceil(HALION.health[world.difficulty]),
    ai: {
      script: "halion", engaged: false, timers: [], phase: 1, pausedAt: null, castFacing: facing, marks: [], burns: [], pools: [], fires: [], meteor: null, shot: null, orbsSince: 0, duskNext: 0,
      body: 5, material: 1, twilight: 1, counts: false, laid: 0,
    } satisfies HalionState as unknown as Record<string, unknown>,
  });
}

/** JustEngagedWith (l.300–315). */
export function engage(world: World, boss: Unit, puller: Unit): void {
  const ai = his(boss);
  if (ai.engaged) return;
  ai.engaged = true;
  world.combatStart = world.time;
  const t = world.time, rng = world.rng;
  for (const p of units(world, false)) addThreat(boss, p, p === puller ? 1 : 0, ENGAGE);
  schedule(ai.timers, rng, t, EVENT_CLEAVE, 8000, 10000);
  schedule(ai.timers, rng, t, EVENT_TAIL, 10000);
  schedule(ai.timers, rng, t, EVENT_BREATH, 10000, 15000);
  schedule(ai.timers, rng, t, EVENT_METEOR, 20000, 25000);
  schedule(ai.timers, rng, t, EVENT_COMBUSTION, 15000, 18000);
  schedule(ai.timers, rng, t, EVENT_BERSERK, 480000);
  emit(world, { e: "combat", on: true });
  say(world, boss, HALION.texts.aggro);
  boss.swingAt = t;
}

// ---- The realms ----

function crossOne(world: World, unit: Unit, into: boolean): void {
  if (into) unit.phase = REALM; else delete unit.phase;
  emit(world, { e: "teleport", unit: unit.id, pos: { ...unit.pos }, z: unit.z ?? HALION.z, facing: unit.facing });
}
export interface Gate { into: boolean; opens: number; /** The one he leaves by (74809). */ first?: boolean }
export const gateOf = (unit: Unit): Gate => unit.ai as unknown as Gate;
const RANGE_OF_GATE = 5;
export const gates = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "portal");

function spawnGate(world: World, pos: Vec, into: boolean, first = false): void {
  // GO 202794 and 202795 lead in (74807), 202796 out (74812).
  const gate = addUnit(world, {
    kind: "portal", name: "Twilight Portal", level: 80, pos: { ...pos }, z: floor(pos), facing: 0, combatReach: 0, runSpeed: 0, maxHp: 1,
    ai: { into, opens: world.time, ...(first ? { first } : {}) } satisfies Gate as unknown as Record<string, unknown>,
  });
  if (!into) gate.phase = REALM;
}

/** A player takes the portal: into the realm Fiery Combustion ends, out of it Soul Consumption (l.1090–1150), both with their blast. */
export function enterGate(world: World, who: Unit, gate: Unit): boolean {
  const boss = halion(world);
  if (!boss?.alive || gate.kind !== "portal" || !inWorld(world).includes(gate) || !who.alive || !samePhase(who, gate) || dist(who.pos, gate.pos) > RANGE_OF_GATE) return false;
  const ai = his(boss), into = gateOf(gate).into;
  for (const m of ai.marks.filter((x) => x.target === who.id && x.fire === into)) endMark(world, boss, m);
  for (const u of [who, ...inWorld(world).filter((x) => x.kind === "pet" && x.owner === who.id && x.alive)]) crossOne(world, u, into);
  const there = into ? twilight(world) : boss;
  // SetInCombatWithZone: everybody on this side is on his list.
  if (there?.alive && samePhase(there, who)) addThreat(there, who, 0, ENGAGE);
  return true;
}

/** Twilight Phasing (74808): he is gone, his portal and his twilight self are there (l.1040–1055). */
function phaseTwo(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time;
  ai.phase = 2;
  ai.pausedAt = t;
  stopMoving(world, boss);
  boss.phase = AWAY;
  boss.target = null;
  emit(world, { e: "target", unit: boss.id, target: null });
  spawnGate(world, boss.pos, true, true);
  const self = addUnit(world, {
    kind: "twilight", name: "Halion", level: HALION.level, pos: { ...HALION.home }, z: floor(HALION.home), facing: HALION.facing, combatReach: HALION.combatReach, runSpeed: HALION.runSpeed, maxHp: boss.maxHp,
    ai: { script: "halionTwilight", timers: [], woken: false, castFacing: HALION.facing } satisfies TwilightState as unknown as Record<string, unknown>,
  });
  self.phase = REALM;
  self.hp = boss.hp;
  ai.duskNext = t + 2000;
}
/** 74804 calls two that lead in, west and east; 74805 two that lead out, south and north. */
export const GATE_PLACES: readonly Vec[] = [{ x: CENTRE.x - 35, y: CENTRE.y }, { x: CENTRE.x + 35, y: CENTRE.y }, { x: CENTRE.x, y: CENTRE.y - 35 }, { x: CENTRE.x, y: CENTRE.y + 35 }];
interface TwilightState { script: "halionTwilight"; timers: Timer[]; woken: boolean; castFacing: number }
const dark = (unit: Unit): TwilightState => unit.ai as unknown as TwilightState;

/** Twilight Division (75063): both at once, four portals 35 yd from the middle: 74804 in the physical realm, 74805 in the other. */
function phaseThree(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time;
  ai.phase = 3;
  for (const g of gates(world)) despawn(world, g);
  GATE_PLACES.forEach((at, i) => spawnGate(world, at, i < 2));
  delete boss.phase;
  boss.threat = [];
  for (const p of units(world, false)) addThreat(boss, p, 0, ENGAGE);
  const away = t - (ai.pausedAt ?? t);
  for (const timer of ai.timers) if (timer.id !== EVENT_BERSERK) timer.at += away;
  ai.timers.sort((a, b) => a.at - b.at);
  ai.pausedAt = null;
  Object.assign(ai, { counts: true, body: 5, material: 1, twilight: 1 });
  schedule(ai.timers, world.rng, t, EVENT_CORPOREALITY, 7000);
}

/** UpdateCorporeality (l.640–740): who took less since the last look stands more in his realm. */
function corporeality(world: World, boss: Unit): void {
  const ai = his(boss), ratio = ai.material / ai.twilight;
  if (ai.material === 1 || ai.twilight === 1) schedule(ai.timers, world.rng, world.time, EVENT_MENDING, 4000);
  ai.material = ai.twilight = 1;
  const self = twilight(world), before = ai.body;
  if (ratio < 0.98 && ai.body < 10) ai.body++;
  else if (ratio > 1.02 && ai.body > 0) ai.body--;
  if (ai.body === before) return;
  say(world, boss, ai.body < before ? 8 : 9);
  if (self) say(world, self, ai.body > before ? HALION.twilightTexts.outward : HALION.twilightTexts.deeper);
}

// ---- Combustion and Consumption ----

function mark(world: World, who: Unit, p: Unit, fire: boolean): void {
  const ai = his(halion(world)!), t = world.time;
  emit(world, { e: "spell", unit: who.id, spell: fire ? S.combustion : S.consumption, target: p.id });
  addAura(world, p, fire ? S.combustion : S.consumption, 30000, who);
  addStack(world, p, fire ? S.combustionMark : S.consumptionMark, 60000, who, 99);
  ai.marks = ai.marks.filter((m) => !(m.target === p.id && m.fire === fire));
  ai.marks.push({ target: p.id, next: t + 2000, until: t + 30000, fire });
}

/** How fast the blast throws him: 35 yd/s for 1.04 s, but never through the ring of fire [I]. */
function thrown(from: Vec, at: Vec): number {
  const way = angleTo(from, at);
  let far = 36;
  while (far > 1 && dist(offset(at, way, far), CENTRE) > HALION.ring) far--;
  return (far / 36) * 35;
}

/** Its end, run out or dispelled (l.915–1000): the blast in 12 yd, by the stacks, that throws away or pulls in, and the ground it leaves. */
function endMark(world: World, boss: Unit, m: HalionState["marks"][number]): void {
  const ai = his(boss), p = world.units[m.target]!, t = world.time, heroic = isHeroic(world);
  ai.marks = ai.marks.filter((x) => x !== m);
  const stacks = Math.max(1, stacksOf(p, m.fire ? S.combustionMark : S.consumptionMark));
  for (const spell of m.fire ? [S.combustion, S.combustionMark] : [S.consumption, S.consumptionMark]) if (hasAura(p, spell)) removeAura(world, p, spell);
  if (!p.alive) return;
  const source = m.fire ? boss : twilight(world) ?? boss, blast = m.fire ? S.combustionBlast : S.consumptionBlast;
  const amount = Math.trunc((1500 + stacks * 1250) * (heroic ? 1.25 : 1) * (is25(world) ? 1.5 : 1)), at = { ...p.pos };
  emit(world, { e: "spell", unit: source.id, spell: blast, target: p.id });
  for (const u of units(world, !m.fire)) {
    if (dist(u.pos, at) > 12 + u.combatReach) continue;
    dealDamage(world, source, u, blast, amount);
    // 74607 throws away (KNOCK_BACK 350/100: 35 yd/s along, 10 up), 74799 pulls in; [I] whom it pulls is left standing: he is in the ground already.
    if (u.alive && u !== p && u.kind === "player" && m.fire) throwFrom(world, u, at, thrown(at, u.pos), 10);
  }
  // 74610, cast by its bearer: the ring of fire round the spot (l.1340); 74800 of the other has no look.
  if (m.fire) emit(world, { e: "spell", unit: p.id, spell: S.combustionSummon, target: null, at: { ...at } });
  // 70507: +10 % of the size a stack; 6 yd and 25 s … 74610's and 74800's minute.
  ai.pools.push({ id: 700 + ai.laid++, pos: at, radius: 6 * (1 + 0.1 * stacks), next: t + 1000, until: t + 60000, fire: m.fire });
}

function markStep(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time;
  for (const m of [...ai.marks]) {
    const p = world.units[m.target]!, spell = m.fire ? S.combustion : S.consumption;
    // Either is dispelled, the debuff (magic) or its mark (a curse): both go, and it bursts (l.930).
    if (!p.alive || !hasAura(p, spell) || !hasAura(p, m.fire ? S.combustionMark : S.consumptionMark) || t >= m.until) { endMark(world, boss, m); continue; }
    if (t < m.next) continue;
    m.next += 2000;
    const source = m.fire ? boss : twilight(world) ?? boss;
    dealDamage(world, source, p, spell, 4000, { tick: true });
    if (p.alive) addStack(world, p, m.fire ? S.combustionMark : S.consumptionMark, 60000, source, 99);
  }
}

/** The ground they leave: in heroic it lies in both realms (l.985). */
function groundStep(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time, heroic = isHeroic(world);
  for (const pool of ai.pools) {
    if (t < pool.next) continue;
    pool.next += 1000;
    const spell = pool.fire ? S.combustionGround : S.consumptionGround;
    for (const u of heroic ? [...units(world, false), ...units(world, true)] : units(world, !pool.fire)) {
      if (dist(u.pos, pool.pos) > pool.radius) continue;
      dealDamage(world, boss, u, spell, roll(world, "pool"));
      if (heroic && u.alive && pool.fire && u.kind === "player") {
        const had = ai.burns.find((b) => b.target === u.id);
        if (had) had.until = t + BURN_MS; else ai.burns.push({ target: u.id, next: t + 2000, until: t + BURN_MS });
        addStack(world, u, S.combustionBurn, BURN_MS, boss, 99);
      }
    }
  }
  ai.pools = ai.pools.filter((p) => t < p.until);
  for (const b of ai.burns) {
    const p = world.units[b.target]!;
    if (!p.alive || t > b.until || !hasAura(p, S.combustionBurn)) { b.until = -1; continue; }
    if (t < b.next) continue;
    b.next += 2000;
    dealDamage(world, boss, p, S.combustionBurn, BURN[world.difficulty] * Math.max(1, stacksOf(p, S.combustionBurn)), { tick: true });
  }
  ai.burns = ai.burns.filter((b) => b.until >= 0);
}

// ---- The meteor ----

function lightFire(world: World, boss: Unit, pos: Vec, facing: number, middle: boolean): void {
  const ai = his(boss), t = world.time;
  const spread = !middle && ai.fires.filter((f) => !f.middle).length <= FLAME.most;
  ai.fires.push({ id: 100 + ai.laid++, pos: { ...pos }, facing, born: t, until: t + FLAME.burns, next: t + 1000, spread, middle });
}
/** A Living Ember where a flame stands, nine times of ten, twelve a meteor (l.243; 25 players heroic). */
function ember(world: World, boss: Unit, pos: Vec, before: number): void {
  if (!is25(world) || !isHeroic(world) || next(world.rng) >= 0.9 || inWorld(world).filter((u) => u.kind === "ember" && u.alive).length >= before + 12) return;
  spawnAdd(world, boss, "ember", pos, 4000);
}
export const ADDS = {
  inferno: { name: "Living Inferno", entry: 40681, health: by(HP82 * 80, HP82 * 80, HP82 * 80, HP82 * 80), damage: by(42, 42, 42, 51.4), combatReach: 8, run: 12 },
  ember: { name: "Living Ember", entry: 40683, health: by(HP82 * 15, HP82 * 15, HP82 * 15, HP82 * 15), damage: by(9.1, 9.1, 9.1, 12.8), combatReach: 2, run: 8 },
} as const;
function spawnAdd(world: World, boss: Unit, kind: keyof typeof ADDS, pos: Vec, wake: number): void {
  const f = ADDS[kind], t = world.time;
  addUnit(world, {
    kind, name: f.name, level: 82, pos: { ...pos }, z: floor(pos), facing: 0, combatReach: f.combatReach, runSpeed: f.run, maxHp: Math.ceil(f.health[world.difficulty]), summoner: boss.id,
    ai: { script: "halionAdd", wake: t + wake, next: t + 2000, frenzyAt: t + 120000 } satisfies AddState as unknown as Record<string, unknown>,
  });
}

function meteorStep(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time;
  if (ai.meteor && t >= ai.meteor.at) {
    const at = ai.meteor.pos;
    ai.meteor = null;
    emit(world, { e: "spell", unit: boss.id, spell: S.meteorHit, target: null, from: { ...at } }); // the meteor's mark casts it itself (l.836)
    for (const u of units(world, false)) if (dist(u.pos, at) <= 12 + u.combatReach) dealDamage(world, boss, u, S.meteorHit, roll(world, "meteor"));
    const facing = next(world.rng) * 2 * Math.PI;
    lightFire(world, boss, at, 0, true);
    // The four arms, 8 yd out, each facing away from the middle (l.256).
    for (let i = 0; i < 4; i++) { const way = facing + (i * Math.PI) / 2; lightFire(world, boss, offset(at, way, FLAME.on), way, false); }
    // 75879 alone calls it (25 players heroic); 75878 of 10 players heroic has no summon effect.
    if (is25(world) && isHeroic(world)) spawnAdd(world, boss, "inferno", at, 3000);
  }
  const before = inWorld(world).filter((u) => u.kind === "ember" && u.alive).length;
  for (const f of [...ai.fires]) {
    if (f.spread && t >= f.born + FLAME.step) {
      f.spread = false;
      const way = f.facing + pick(world.rng, [-1, 0, 0, 0, 1]) * FLAME.turn, to = offset(f.pos, way, FLAME.on);
      lightFire(world, boss, to, way, false);
      ember(world, boss, to, before);
    }
    if (t < f.next) continue;
    f.next += 1000;
    for (const u of units(world, false)) if (dist(u.pos, f.pos) <= FLAME.radius + u.combatReach) dealDamage(world, boss, u, f.middle ? S.meteorFire : S.flame, roll(world, f.middle ? "fire" : "flame"));
  }
  ai.fires = ai.fires.filter((f) => t < f.until);
}

function addStep(world: World, _boss: Unit, unit: Unit): void {
  const ai = add(unit), t = world.time, f = ADDS[unit.kind as keyof typeof ADDS];
  if (t < ai.wake) return;
  if (unit.kind === "ember" && t >= ai.frenzyAt && !hasAura(unit, S.berserk)) addAura(world, unit, S.berserk, 600000, unit);
  // Blazing Aura (75885): every 2 s in 15 yd, and it wakes the embers beside it.
  if (unit.kind === "inferno" && t >= ai.next) {
    ai.next += 2000;
    for (const p of units(world, false)) if (dist(p.pos, unit.pos) <= 15 + p.combatReach) hurt(world, unit, p, S.blazing, roll(world, "blazing"));
    for (const e of inWorld(world)) if (e.kind === "ember" && e.alive && dist(e.pos, unit.pos) <= 15) addStack(world, e, S.awaken, 20000, unit, 99);
  }
  const id = updateVictim(world, unit, false);
  if (id === null) {
    // SetInCombatWithZone: the nearest first.
    const near = players(world, false).sort((a, b) => dist(a.pos, unit.pos) - dist(b.pos, unit.pos) || a.id - b.id);
    near.forEach((p, i) => addThreat(unit, p, i === 0 ? 1 : 0, ENGAGE));
    return;
  }
  const target = world.units[id]!;
  if (!melee(world, unit, target, 2000)) return;
  strikeHit(world, unit, target, rollWeapon(world.rng, { base: W82.base, attackPower: creatureAttackPower(unit, W82.attackPower), damageModifier: f.damage[world.difficulty], attackTime: 2000 }) * dealt(world, unit));
}

// ---- The orbs ----

/** The first beam's line through the middle now: the orbs stand 46 yd from it on both sides; heroic has a second one across. */
export const beamAngle = (world: World, boss: Unit, at = world.time): number => ORBIT.start - ORBIT.speed * ((at - his(boss).orbsSince) / 1000) + Math.PI / 2;
const beams = (world: World, boss: Unit): number[] => { const a = beamAngle(world, boss); return isHeroic(world) ? [a, a + Math.PI / 2] : [a]; };
const orbs = (world: World, boss: Unit): Vec[] => beams(world, boss).flatMap((a) => [offset(CENTRE, a, ORBIT.radius), offset(CENTRE, a + Math.PI, ORBIT.radius)]);

function orbStep(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time, source = twilight(world);
  if (!ai.shot || !source) return;
  if (t >= ai.shot.until) { ai.shot = null; return; }
  if (t < ai.shot.from) return;
  if (t >= ai.shot.pulse) {
    ai.shot.pulse += 500;
    for (const o of orbs(world, boss)) {
      emit(world, { e: "spell", unit: source.id, spell: S.pulse, target: null, from: { ...o, z: ORB_Z } });
      for (const u of units(world, true)) if (dist(u.pos, o) <= ORBIT.pulseRadius) dealDamage(world, source, u, S.pulse, roll(world, "orb"));
    }
  }
  if (t < ai.shot.next) return;
  ai.shot.next += ORBIT.every;
  // spell_halion_twilight_cutter: whoever stands between the two orbs (IsInBetween, 2.5 yd).
  for (const a of beams(world, boss)) for (const u of units(world, true)) {
    const d = dist(u.pos, CENTRE), off = angleTo(CENTRE, u.pos) - a;
    if (d > ORBIT.radius || Math.abs(Math.sin(off)) * d > ORBIT.width) continue;
    dealDamage(world, source, u, S.cutterHit, roll(world, "cutter"));
  }
}

// ---- Both ----

function swing(world: World, who: Unit, id: number | null): void {
  if (who.cast || id === null) return;
  const target = world.units[id]!;
  if (!target.alive || !melee(world, who, target, HALION.attackTime / (hasAura(who, S.berserk) ? 2.5 : 1))) return;
  strikeHit(world, who, target, weapon(world, who));
}
const weapon = (world: World, who: Unit): number => rollWeapon(world.rng, {
  base: HALION.weapon.base, attackPower: creatureAttackPower(who, HALION.weapon.attackPower), damageModifier: meleeModifier(world, "halion", HALION.damageModifier), attackTime: HALION.attackTime,
}) * dealt(world, who);

/** The abilities both have: Cleave (who stands in front of him in reach), Tail Lash (behind him, 30 yd: a stun of 2 s), his breath (a cone of 60 yd). */
function shared(world: World, who: Unit, timers: Timer[], event: number, aim: (facing: number) => void): boolean {
  const realm = who.kind === "twilight", t = world.time, target = who.target === null ? undefined : world.units[who.target];
  if (event === EVENT_CLEAVE) {
    schedule(timers, world.rng, t, EVENT_CLEAVE, 8000, 10000);
    if (!target) return true;
    emit(world, { e: "spell", unit: who.id, spell: S.cleave, target: target.id });
    const near = units(world, realm).filter((u) => u === target || (dist(u.pos, target.pos) <= 10 && inArc(who, who.facing, u, Math.PI / 2))).sort((a, b) => dist(a.pos, target.pos) - dist(b.pos, target.pos) || a.id - b.id);
    for (const u of near.slice(0, 10)) strike(world, who, u, weapon(world, who), S.cleave);
    return true;
  }
  if (event === EVENT_TAIL) {
    schedule(timers, world.rng, t, EVENT_TAIL, 10000);
    emit(world, { e: "spell", unit: who.id, spell: S.tailLash, target: null });
    for (const u of units(world, realm)) if (dist(u.pos, who.pos) <= 30 && inArc(who, who.facing + Math.PI, u, Math.PI / 4)) hurt(world, who, u, S.tailLash, throughArmor(u, who.level, roll(world, "tail"))); // physical (Unit.cpp l.2210); the logs: plate 1250, a warlock 2430
    return true;
  }
  if (event === EVENT_BREATH) {
    schedule(timers, world.rng, t, EVENT_BREATH, 10000, 12000);
    if (!target) return true;
    aim(angleTo(who.pos, target.pos));
    startCast(world, who, realm ? S.darkBreath : S.flameBreath, 2000, target.id);
    return true;
  }
  return false;
}
function breathe(world: World, who: Unit, spell: number, facing: number): void {
  for (const u of units(world, who.kind === "twilight")) if (dist(u.pos, who.pos) <= 60 && inArc(who, facing, u, Math.PI / 6)) hurt(world, who, u, spell, roll(world, "breath"));
}

function twilightStep(world: World, boss: Unit): void {
  const self = twilight(world);
  if (!self?.alive) return;
  const ai = his(boss), own = dark(self), t = world.time;
  // Dusk Shroud (75476): everybody in the realm, every 2 s.
  if (t >= ai.duskNext) { ai.duskNext += 2000; for (const u of units(world, true)) if (dist(u.pos, self.pos) <= 40 + u.combatReach) dealDamage(world, self, u, S.dusk, DUSK[world.difficulty]); }
  orbStep(world, boss);
  if (!own.woken) {
    if (!players(world, true).length) return;
    own.woken = true;
    ai.orbsSince = t;
    const rng = world.rng;
    schedule(own.timers, rng, t, EVENT_CLEAVE, 8000, 10000);
    schedule(own.timers, rng, t, EVENT_TAIL, 10000);
    schedule(own.timers, rng, t, EVENT_BREATH, 10000, 15000);
    schedule(own.timers, rng, t, EVENT_CONSUMPTION, 20000);
    schedule(own.timers, rng, t, EVENT_ORBS, 16000);
  }
  const id = updateVictim(world, self, false);
  const done = endCast(world, self);
  if (done?.spell === S.darkBreath) breathe(world, self, S.darkBreath, own.castFacing);
  if (done?.spell === S.division) phaseThree(world, boss);
  if (self.cast) { self.facing = own.castFacing; return; }
  // CHECK_HEALTH, every second (l.520): at half his health he divides.
  if (ai.phase === 2 && self.hp < self.maxHp * 0.5) { own.castFacing = self.facing; startCast(world, self, S.division, 2500, null); say(world, self, HALION.twilightTexts.phaseThree); return; }
  const event = due(own.timers, t);
  if (event !== null && !shared(world, self, own.timers, event, (facing) => { own.castFacing = facing; })) {
    if (event === EVENT_CONSUMPTION) {
      schedule(own.timers, world.rng, t, EVENT_CONSUMPTION, world.profile === "rising-gods" ? 25000 : 20000);
      const free = players(world, true).filter((p) => !hasAura(p, S.consumption));
      if (free.length) mark(world, self, pick(world.rng, free), false);
    } else if (event === EVENT_ORBS) {
      say(world, self, HALION.twilightTexts.spheres);
      say(world, self, HALION.twilightTexts.warn);
      schedule(own.timers, world.rng, t, EVENT_ORBS, 29000);
      schedule(own.timers, world.rng, t, EVENT_SHOOT, ORBIT.warn);
    } else if (event === EVENT_SHOOT) {
      ai.shot = { from: t, until: t + ORBIT.shoot, next: t + ORBIT.every, pulse: t + 500 };
      emit(world, { e: "spell", unit: self.id, spell: S.cutter, target: null });
    }
  }
  swing(world, self, id);
}

export const halionAI: System = (world) => {
  const boss = halion(world);
  if (!boss?.alive) return;
  const ai = his(boss), t = world.time;
  if (!ai.engaged) {
    if (!world.run || world.run.counting) return;
    const attacker = victim(world, boss);
    const first = attacker !== null ? world.units[attacker]! : units(world, false).find((p) => dist(p.pos, boss.pos) <= aggroRange(boss, p));
    if (!first) return;
    engage(world, boss, first);
  }
  markStep(world, boss);
  meteorStep(world, boss);
  groundStep(world, boss);
  for (const u of inWorld(world)) if (isAdd(u) && u.alive) addStep(world, boss, u);
  twilightStep(world, boss);
  if (!boss.alive) return;
  // The berserk of both runs on whoever is there (l.340).
  const berserk = ai.timers.find((x) => x.id === EVENT_BERSERK);
  if (berserk && t >= berserk.at) {
    cancel(ai.timers, EVENT_BERSERK);
    for (const who of [boss, twilight(world)]) if (who?.alive) addAura(world, who, S.berserk, 900000, who);
    say(world, boss, HALION.texts.berserk);
  }
  if (ai.phase === 2) return;
  const id = updateVictim(world, boss, false);
  const done = endCast(world, boss);
  if (done?.spell === S.flameBreath) breathe(world, boss, S.flameBreath, ai.castFacing);
  if (done?.spell === S.phasing) { phaseTwo(world, boss); return; }
  if (boss.cast) { boss.facing = ai.castFacing; return; }
  if (ai.phase === 1 && boss.hp < boss.maxHp * 0.75) {
    ai.castFacing = boss.facing;
    say(world, boss, HALION.texts.phaseTwo);
    startCast(world, boss, S.phasing, 2500, null);
    // events.DelayEvents(10s).
    for (const timer of ai.timers) if (timer.id !== EVENT_BERSERK) timer.at += 10000;
    ai.timers.sort((a, b) => a.at - b.at);
    return;
  }
  const event = due(ai.timers, t);
  if (event !== null && !shared(world, boss, ai.timers, event, (facing) => { ai.castFacing = facing; })) {
    if (event === EVENT_METEOR) {
      schedule(ai.timers, world.rng, t, EVENT_METEOR, 40000);
      const there = players(world, false);
      say(world, boss, HALION.texts.meteor);
      if (there.length) {
        const p = pick(world.rng, there);
        emit(world, { e: "spell", unit: boss.id, spell: S.meteor, target: null, at: { ...p.pos } });
        // The spell lands after its second, the mark counts 6.5 s (l.800).
        ai.meteor = { id: 90 + ai.laid++, pos: { ...p.pos }, at: t + 7500 };
      }
    } else if (event === EVENT_COMBUSTION) {
      schedule(ai.timers, world.rng, t, EVENT_COMBUSTION, 25000);
      const free = players(world, false).filter((p) => !hasAura(p, S.combustion));
      if (free.length) mark(world, boss, pick(world.rng, free), true);
    } else if (event === EVENT_CORPOREALITY) {
      schedule(ai.timers, world.rng, t, EVENT_CORPOREALITY, 10000);
      corporeality(world, boss);
    } else if (event === EVENT_MENDING) {
      // 75509: heals both by [I] 2 % of their health (HEAL_PCT, base 2).
      emit(world, { e: "spell", unit: boss.id, spell: S.mending, target: null });
      const hp = Math.min(boss.maxHp, boss.hp + Math.round(boss.maxHp * 0.02));
      for (const who of [boss, twilight(world)]) if (who?.alive) who.hp = hp;
    }
  }
  swing(world, boss, id);
};

// ---- What the engine asks ----

/** Copy Damage (74810): what the one takes the other loses, too; before that his share of the body (TAKEN) counts. */
export function damageLands(world: World, source: Unit, unit: Unit, amount: number, _extra: DamageExtra, _spell: number): number {
  if (unit.kind !== "boss" && unit.kind !== "twilight") return amount;
  const boss = halion(world);
  if (!boss) return amount;
  const ai = his(boss), other = unit === boss ? twilight(world) : boss;
  if (ai.counts) {
    amount = Math.round(amount * (1 + TAKEN[unit === boss ? ai.body : 10 - ai.body]! / 100));
    if (samePhase(source, unit)) { if (unit === boss) ai.material += amount; else ai.twilight += amount; }
  }
  if (other?.alive) other.hp = Math.max(1, Math.min(other.maxHp, unit.hp - amount));
  return amount;
}

/** Either's death is the other's (l.330, l.480), and the fight's end (75396 clears the debuffs). */
export function died(world: World, unit: Unit): void {
  const boss = halion(world) ?? inWorld(world).find((u) => u.kind === "boss");
  if (!boss) return;
  if (unit.kind === "player") {
    const who = inRealm(unit) ? twilight(world) : boss;
    if (who?.alive && his(boss).engaged) say(world, who, who === boss ? HALION.texts.kill : HALION.twilightTexts.kill);
    return;
  }
  if (unit.kind !== "boss" && unit.kind !== "twilight") return;
  const other = unit.kind === "boss" ? twilight(world) : boss;
  if (other?.alive) { kill(world, other, unit); return; }
  const ai = his(boss);
  Object.assign(ai, { marks: [], burns: [], pools: [], fires: [], meteor: null, shot: null });
  say(world, boss, HALION.texts.death);
  for (const u of inWorld(world)) if (isAdd(u) || u.kind === "portal") despawn(world, u);
  for (const u of inWorld(world)) if (u.kind === "player" || u.kind === "pet") {
    for (const spell of [S.combustion, S.combustionMark, S.consumption, S.consumptionMark, S.combustionBurn]) if (hasAura(u, spell)) removeAura(world, u, spell);
    if (inRealm(u)) crossOne(world, u, false);
  }
}

/** The one he fights: in the realm the twilight one, outside the other (while he is away, too: his bot waits). */
export const bossFor = (world: World, unit: Unit): Unit | undefined => (inRealm(unit) ? twilight(world) : halion(world));

/** What burns, with the phases it burns in: the meteor to come, its flames, and the pools, which in heroic lie in both realms. */
export function burning(world: World): { id: number; pos: Vec; radius: number; spell: number; phase: number }[] {
  const boss = halion(world);
  if (!boss) return [];
  const ai = his(boss), both = isHeroic(world) ? 1 | REALM : 0;
  return [
    ...(ai.meteor ? [{ id: ai.meteor.id, pos: ai.meteor.pos, radius: 13.5, spell: S.meteor, phase: 1 }] : []),
    ...ai.fires.map((f) => ({ id: f.id, pos: f.pos, radius: FLAME.radius + 1.5, spell: f.middle ? S.meteorFire : S.flame, phase: 1 })),
    ...ai.pools.map((p) => ({ id: p.id, pos: p.pos, radius: p.radius, spell: p.fire ? S.combustionGround : S.consumptionGround, phase: both || (p.fire ? 1 : REALM) })),
  ];
}

/** The turning beams for who walks round with them: the orbs' even round lets everyone foresee where they will shoot. */
export function wheel(world: World): Wheel | null {
  const boss = halion(world), self = twilight(world);
  if (!boss || !self) return null;
  const shot = his(boss).shot, soon = dark(self).timers.find((x) => x.id === EVENT_SHOOT || x.id === EVENT_ORBS);
  const from = shot ? shot.from : soon ? soon.at + (soon.id === EVENT_ORBS ? ORBIT.warn : 0) : Infinity;
  const first = beamAngle(world, boss, from === Infinity ? world.time : Math.max(from, world.time));
  return { middle: CENTRE, arms: Array.from({ length: isHeroic(world) ? 4 : 2 }, (_, i) => first + (i * 2 * Math.PI) / (isHeroic(world) ? 4 : 2)), speed: ORBIT.speed, from, until: from + ORBIT.shoot };
}
/** A portal out stands within the orbs' pulse as they pass: not while they shoot, nor when they will before one is there. */
export function gateSafe(world: World, gate: Unit, ms: number): boolean {
  const turning = gateOf(gate).into ? null : wheel(world);
  return !turning || world.time + ms + 1000 < turning.from;
}

/** The beams as ground to keep off, from a second before they shoot. */
export function beamZones(world: World): { id: number; pos: Vec; facing: number; radius: number; spell: number; phase: number }[] {
  const boss = halion(world), self = twilight(world);
  if (!boss || !self) return [];
  const soon = dark(self).timers.find((x) => x.id === EVENT_SHOOT);
  if (!his(boss).shot && !(soon && soon.at - world.time <= 1000)) return [];
  return beams(world, boss).flatMap((a, k) => Array.from({ length: 19 }, (_, i) => ({ id: 20 + k * 20 + i, pos: offset(CENTRE, a, (i - 9) * 5), facing: a + Math.PI / 2, radius: 4.5, spell: S.cutterHit, phase: REALM })));
}

/** Before him (Cleave, the breath's 60°) and behind him (Tail Lash) nobody but a tank stands. */
export function keepOff(world: World, unit: Unit): { id: number; pos: Vec; facing: number; radius: number; spell: number }[] {
  const b = bossFor(world, unit);
  if (!b?.alive || unit.role === "tank" || !samePhase(b, unit) || b.target === null || b.target === unit.id) return [];
  const front = b.cast ? b.facing : angleTo(b.pos, world.units[b.target]!.pos);
  const at = (id: number, way: number, far: number, radius: number, spell: number) => ({ id, pos: offset(b.pos, front + way, far), facing: 0, radius, spell });
  return [at(1, 0, 9, 8, S.cleave), at(2, 0, 21, 13, S.flameBreath), at(3, 0, 38, 20, S.flameBreath), at(4, Math.PI, 11, 8, S.tailLash), at(5, Math.PI, 23, 15, S.tailLash)];
}

/** The two beams' lines while they shoot, for the views. */
export function beamLines(world: World): { from: Vec; to: Vec }[] {
  const boss = halion(world);
  if (!boss || !his(boss).shot) return [];
  return beams(world, boss).map((a) => ({ from: offset(CENTRE, a, ORBIT.radius), to: offset(CENTRE, a + Math.PI, ORBIT.radius) }));
}

/** A healer cures a bearer once nobody else on his side stands within the blast's 12 yd, or after `patience` ms. */
export function waitsForDistance(world: World, unit: Unit, fire: boolean, patience: number): boolean {
  const boss = halion(world), m = boss && his(boss).marks.find((x) => x.target === unit.id && x.fire === fire);
  if (!m || world.time >= m.until - 30000 + patience) return false;
  return players(world, !fire).some((p) => p !== unit && dist(p.pos, unit.pos) <= 14);
}

export const bodyOf = (boss: Unit): number => his(boss).body * 10;
export const footing = (world: World, at: Vec): boolean => ground(at.x, at.y, HALION.z + 2) !== undefined && (world.combatStart === null || dist(at, CENTRE) <= HALION.ring);

/**
 * The orbs' zone marks' ids, apart from the burning ones, and their height: their carrier's (creature 40081 at 72.97), the attachment 34 of its
 * body its seats hang on (InvisibleStalker.m2: 1.88 up), and the seat's own offset (VehicleSeat 7673: 46 yd out, 2.5 down).
 */
const ORB_IDS = 900000, ORB_Z = 72.97 + 1.88 - 2.5;
/** The orbs, all the time in the Twilight Realm; round them it hurts only while they shoot. */
export function orbMarks(world: World): Mark[] {
  const boss = halion(world);
  if (!boss) return [];
  const ai = his(boss), shooting = ai.shot !== null && world.time >= ai.shot.from;
  return orbs(world, boss).map((o, i) => ({ kind: "zone", id: ORB_IDS + i, x: o.x, y: o.y, z: ORB_Z, radius: ORBIT.pulseRadius, spell: S.pulse, phase: REALM, ...(shooting ? {} : { bare: true as const }) }));
}
/** The Twilight Cutter (74768): a channel from one orb to the one across (npc_orb_carrier::TriggerCutter l.780-785). */
export function links(world: World): Link[] {
  const boss = halion(world), shot = boss && his(boss).shot;
  if (!shot || world.time < shot.from) return [];
  return beams(world, boss).map((_, i) => ({ from: ORB_IDS + 2 * i, to: [ORB_IDS + 2 * i + 1], spell: S.cutter, kit: "channel", zones: true }));
}
