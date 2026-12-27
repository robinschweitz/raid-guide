// Valithria Dreamwalker, ported from AzerothCore's script
// (.pb-build/src/server/scripts/Northrend/IcecrownCitadel/boss_valithria_dreamwalker.cpp, "l." below) with the spell data from Spell.dbc and
// SpellDifficulty.dbc. She is no enemy: she starts at half her health, the raid heals her to full while the Lich King's scourge pours in through
// the side rooms. Figures marked [I] are inferred.

import type { Link } from "../../boss.ts";
import { addUnit, despawn, emit, inWorld, type System } from "../../world.ts";
import type { Unit, World } from "../../types.ts";
import { is25, isHeroic } from "../../types.ts";
import { due, schedule, type Timer } from "../../timers.ts";
import { pick, range, unitRng } from "../../rng.ts";
import { angleTo, dist, offset, type Vec } from "../../geometry.ts";
import {
  addAura, addAuraFrom, addStack, addThreat, aggroRange, armorReduction, dealDamage, ENGAGE, hasAura, isUnattackable, kill, meleeRange, removeAura, strikeHit, type DamageExtra,
} from "../../combat.ts";
import { creatureAttackPower, endCast, melee, moduleCastRefusal, rollWeapon, startCast, updateVictim } from "../../creature.ts";
import { chase, stopMoving, throwFrom } from "../../movement.ts";
import { raidUnits } from "../../pet.ts";
import { castHooks } from "../../spells/hooks.ts";
import { spellInfo } from "../../spells/data.ts";
import { casterState } from "../../spells/state.ts";
import { DREAM_STATE, dreamEnds, dreaming, enterDream } from "../../dream.ts";
import { ground } from "./ground.ts";

type Mode = World["difficulty"];
const by = <T>(n10: T, n25: T, h10: T, h25: T): Record<Mode, T> => ({ "10n": n10, "25n": n25, "10h": h10, "25h": h25 });
/** creature_classlevelstats level 83: basehp2 of the classes 1 and 2 (the same), their damage_exp2 and attackpower. */
const HP = 13945;
const WARRIOR = { base: 177.074, attackPower: 805 }, PALADIN = { base: 177.438, attackPower: 783 };

export const VALITHRIA = {
  entry: 36789,
  level: 83,
  /** creature_model_info 30318. */
  combatReach: 20,
  health: by(HP * 860.524, HP * 2581.57, HP * 860.524, HP * 2581.57),
  home: { x: 4203.65, y: 2483.89 } as Vec,
  z: 364.96,
  facing: 5.51524,
  /** creature_text groups (l.30–40) with a text of the game's; her berserk and death lines have none and are left out. */
  texts: { intro: 0, portal: 1, high: 2, low: 3, success: 7, lichKing: 100 },
  spells: {
    corruption: 70904,          // on her for the whole fight
    suppression: 70588,         // a Suppresser's channel: she takes 10 % less healing for each
    // What stands where a portal will be, and what it glows with once open (creature_template_addon 38186, 37945; heroic 38429, 38430).
    portalSoon: 71304, portalOpen: 70763, portalSoonHeroic: 71986, portalOpenHeroic: 71994,
    archmageChannel: 70602,     // the first archmages' hold on her (l.717)
    dreamSlip: 71196,           // she leaves (l.447)
    dreamPortal: 72224,         // three (25 players: eight) portals announce themselves
    dreamState: DREAM_STATE,    // who has gone through: 20 s in the dream, flying
    emeraldVigor: 70873,        // a dream cloud: mana, healing and damage, a stack each
    twistedNightmares: 71941,   // a nightmare cloud (heroic): the same healing and mana
    nightmares: 71940,          // and the harm that comes with it
    nightmareCloud: 71946,      // a nightmare cloud hurts her
    dreamwalkersRage: 71189,    // the end of the scourge
    recentlySpawned: 72954,
    frostboltVolley: 70759,     // archmage
    manaVoid: 71179, manaBurn: 71086,
    columnOfFrost: 70704, columnHit: 70702,
    fireball: 70754,            // skeleton
    layWaste: 69325, layWasteHit: 69326,
    acidBurst: 70744,           // zombie
    corrosion: 70751,
    gutSpray: 70633,            // abomination
    rotWormSpawner: 70675,
    fleshRot: 72963,            // rot worm
  },
  /** SummonPositions: the four world triggers 22515 in the side rooms; with 10 players only the two by the entrance (x 4241). */
  gates: [{ x: 4241.34, y: 2411.52 }, { x: 4241.19, y: 2557.49 }, { x: 4166.17, y: 2411.52 }, { x: 4166.02, y: 2557.49 }] as readonly Vec[],
  /** The Risen Archmages who hold her at the start (creature_summon_groups 1 and 2, with 25 players 1 and 3). */
  archmages: {
    10: [{ x: 4222.86, y: 2504.58 }, { x: 4223.4, y: 2465.11 }, { x: 4230.44, y: 2478.56 }, { x: 4230.53, y: 2490.22 }],
    25: [{ x: 4222.86, y: 2504.58 }, { x: 4223.4, y: 2465.11 }, { x: 4185.29, y: 2464.01 }, { x: 4183.7, y: 2503.93 }],
  } as const,
  portals: { 10: 3, 25: 8 },
  /** Portals: announced for 15 s, open for 10 s, 20–30 yd from her. */
  portal: { announced: 15000, open: 10000, near: 20, far: 30, reach: 5 },
  cloud: { check: 750, burst: 500, gone: 1000, near: 5, radius: 10, back: { normal: 10000, heroic: 25000 } },
  berserk: 420000,
} as const;

const S = VALITHRIA.spells;

/** The dream clouds' places (creature 37985; heroic 38421: `heroic`). [I] They stay there: their wander of 10 yd is left out. */
export const CLOUDS: readonly { x: number; y: number; z: number; heroic?: true }[] = [
  { x: 4202.23, y: 2508, z: 383.99, heroic: true }, { x: 4200.96, y: 2456, z: 387.13, heroic: true }, { x: 4186.72, y: 2450.97, z: 388.37 }, { x: 4181.62, y: 2514.91, z: 386.37, heroic: true },
  { x: 4173.67, y: 2504.13, z: 386.17 }, { x: 4172.57, y: 2464.47, z: 385.37, heroic: true }, { x: 4158.75, y: 2494.08, z: 384.33, heroic: true }, { x: 4155.51, y: 2478.76, z: 382.49, heroic: true },
  { x: 4220.35, y: 2515.16, z: 388.65, heroic: true }, { x: 4222.26, y: 2455.2, z: 385.57, heroic: true }, { x: 4231.61, y: 2464.44, z: 389.01 }, { x: 4236.75, y: 2500.62, z: 383.37, heroic: true },
  { x: 4243.29, y: 2476.89, z: 386.08 }, { x: 4244.83, y: 2493.18, z: 387.68 },
];

export type AddKind = "skeleton" | "suppresser" | "archmage" | "abomination" | "rotWorm" | "zombie";
interface AddFigures { name: string; entry: number; health: Record<Mode, number>; weapon: { base: number; attackPower: number }; damage: Record<Mode, number>; risingGods?: Record<Mode, number>; combatReach: number; run: number }
/**
 * creature_template's HealthModifier and DamageModifier by difficulty, creature_model_info's CombatReach, 7 yd/s × speed_run.
 * `risingGods` [I]: the swings of 12 kills on uwu-logs (tests/fixtures/uwu/valithria-dreamwalker) over the share of a physical hit a tank of that
 * class takes (tools/uwu-calibrate.ts tankShares: 0.23–0.31): no log of these evenings gives the tanks' own shares. AzerothCore's
 * value stays where they agree with it or too few swings were seen.
 */
export const ADDS: Record<AddKind, AddFigures> = {
  skeleton: { name: "Blazing Skeleton", entry: 36791, health: by(HP * 6, HP * 18, HP * 9, HP * 25), weapon: PALADIN, damage: by(8.9, 16.1, 20.6, 26.6), combatReach: 2.5, run: 8 },
  suppresser: { name: "Suppresser", entry: 37863, health: by(HP * 3, HP * 10, HP * 4, HP * 12), weapon: WARRIOR, damage: by(7.5, 13, 7.5, 7.5), combatReach: 2, run: 7 * 0.992063 },
  archmage: { name: "Risen Archmage", entry: 37868, health: by(HP * 8, HP * 25, HP * 10, HP * 30), weapon: PALADIN, damage: by(7.5, 13, 7.5, 7.5), risingGods: by(43, 53, 41, 60), combatReach: 2.25, run: 8 },
  abomination: { name: "Gluttonous Abomination", entry: 37886, health: by(HP * 20, HP * 65, HP * 27, HP * 94), weapon: WARRIOR, damage: by(25.8, 61.1, 44.3, 99.3), risingGods: by(70, 75, 53, 80), combatReach: 2.625, run: 8 },
  rotWorm: { name: "Rot Worm", entry: 37907, health: by(HP * 2, HP * 5, HP * 3, HP * 8), weapon: WARRIOR, damage: by(12.6, 22.6, 16.7, 28.3), risingGods: by(22, 22.6, 25, 28.3), combatReach: 0.75, run: 8 },
  zombie: { name: "Blistering Zombie", entry: 37934, health: by(HP * 6, HP * 20, HP * 8, HP * 24), weapon: WARRIOR, damage: by(36.9, 81.8, 75, 137.9), risingGods: by(60, 81.8, 53, 95), combatReach: 1.5, run: 5 },
};
export const ADD_KINDS = Object.keys(ADDS) as AddKind[];

/** The spells' rolls by difficulty. The stream names the 10-normal ids. */
export const ROLLS = {
  gutSpray: by([9425, 10575], [14138, 15862], [11782, 13218], [17672, 19828]),
  gutSprayDot: by([2000, 2000], [3000, 3000], [2500, 2500], [3750, 3750]),
  acidBurst: by([9425, 10575], [14138, 15862], [11782, 13218], [17672, 19828]),
  acidBurstDot: by([750, 750], [1000, 1000], [900, 900], [1250, 1250]),
  corrosion: by([2000, 2000], [2500, 2500], [2500, 2500], [3125, 3125]),
  layWaste: by([3770, 4230], [5655, 6345], [4713, 5287], [5891, 6609]),
  fireball: by([3299, 3701], [4713, 5287], [4242, 4758], [5891, 6609]),
  frostboltVolley: by([2828, 3172], [3770, 4230], [3535, 3965], [4713, 5287]),
  volleyDrain: by([0, 0], [0, 0], [1885, 2115], [2828, 3172]),
  columnOfFrost: by([11310, 12690], [14138, 15862], [14138, 15862], [17672, 19828]),
  manaVoid: by([800, 800], [1000, 1000], [1000, 1000], [1250, 1250]),
  fleshRot: by([125, 125], [200, 200], [200, 200], [250, 250]),
  nightmareCloud: by([3000, 3000], [3000, 3000], [3000, 3000], [3000, 3000]),
} as const satisfies Record<string, Record<Mode, readonly [number, number]>>;
type Roll = keyof typeof ROLLS;
function roll(world: World, spell: Roll): number {
  const [low, high] = ROLLS[spell][world.difficulty];
  return low === high ? low : range(world.rng, low, high);
}

// Her events and the Lich King's (l.95–130).
export const EVENT_INTRO = 1, EVENT_PORTALS = 2, EVENT_ABOMINATION = 3, EVENT_SUPPRESSER = 4, EVENT_ZOMBIE = 5, EVENT_ARCHMAGE = 6, EVENT_SKELETON = 7;
/**
 * The Lich King's five timers (l.600–625; Spell.dbc 70912–70916's amplitude; spell_dreamwalker_decay_periodic_timer_aura l.1180–1220): the first group at
 * `first`, the next two a full period apart, then `decay` less each time, never under 5 s. The Suppressers' aura summons nothing when it
 * begins: their first group comes one period later.
 */
const WAVES: Record<number, { kind: AddKind; first: number; period: number; decay: number; late?: true }> = {
  [EVENT_ABOMINATION]: { kind: "abomination", first: 5000, period: 60000, decay: 3000 },
  [EVENT_SUPPRESSER]: { kind: "suppresser", first: 10000, period: 60000, decay: 2000, late: true },
  [EVENT_ZOMBIE]: { kind: "zombie", first: 15000, period: 30000, decay: 1000 },
  [EVENT_ARCHMAGE]: { kind: "archmage", first: 20000, period: 30000, decay: 1000 },
  [EVENT_SKELETON]: { kind: "skeleton", first: 30000, period: 60000, decay: 5000 },
};
export const waveGap = (event: number, intervals: number): number => {
  const w = WAVES[event]!;
  return Math.max(5000, w.period - Math.max(0, intervals - 1) * w.decay);
};

// The adds' events.
const EVENT_VOLLEY = 21, EVENT_MANA_VOID = 22, EVENT_COLUMN = 23, EVENT_FIREBALL = 24, EVENT_LAY_WASTE = 25, EVENT_GUT_SPRAY = 26;

interface HerState {
  script: "valithria";
  engaged: boolean;
  timers: Timer[];
  /** How many intervals each of the Lich King's timers has had. */
  waves: Record<number, number>;
  /** Recently Spawned 72954 on each gate, until. */
  busy: number[];
  /** The clouds: when each is there again (0: it is there), its next look round, when it bursts. */
  clouds: { back: number; look: number; burst: number | null }[];
  /** Damage over time of the adds on the raid; it ticks while its aura holds. */
  dots: { spell: number; roll: Roll; source: number; target: number; next: number; every: number; until?: number }[];
  zones: { id: number; spell: number; pos: Vec; from: number; until: number; next: number; ticks: number; source: number }[];
  laid: number;
  worms: { pos: Vec; next: number; left: number }[];
  nightmareAt: number;
  /** Fully healed: Dreamwalker's Rage has begun. */
  doneAt: number | null;
  /** She has begun to leave (Dream Slip). */
  slipped?: boolean;
  high: boolean;
}
interface AddState { script: "valithriaAdd"; timers: Timer[]; opened?: boolean; wasteAt?: number; bursting?: number; first?: true }
interface PortalState { script: "valithriaPortal"; opens: number; until: number }

const her = (boss: Unit): HerState => boss.ai as unknown as HerState;
const add = (unit: Unit): AddState => unit.ai as unknown as AddState;
const portal = (unit: Unit): PortalState => unit.ai as unknown as PortalState;
const size = (world: World): 10 | 25 => (is25(world) ? 25 : 10);
const risingGods = (world: World): boolean => world.profile === "rising-gods";
/** Lay Waste first on Rising Gods: its first tick (2 s in) falls 4–10 s after the skeletons' waves at 30, 90 and 150 s in all 11 kills; AzerothCore 15–20 s. */
const LAY_WASTE = [2000, 7000] as const;
export const dreamwalker = (world: World): Unit | undefined => inWorld(world).find((u) => u.kind === "boss" && u.ai.script === "valithria");
export const isAdd = (unit: Unit): boolean => (ADD_KINDS as readonly string[]).includes(unit.kind);
/** Whom the scourge's spells and swings reach: the living raid that is not in the dream. */
const units = (world: World): Unit[] => raidUnits(world).filter((u) => u.alive && !isUnattackable(u) && !dreaming(u));
const players = (world: World): Unit[] => units(world).filter((u) => u.kind === "player");
/** Whoever's power is mana (a runner state's power type 0; a model without one: his mana bar). */
const usesMana = (p: Unit): boolean => (casterState(p)?.powerType ?? 0) === 0 && p.power !== undefined;
const floor = (p: Vec, near: number = VALITHRIA.z): number => ground(p.x, p.y, near) ?? VALITHRIA.z;
/** GetDistance: less both hitboxes. */
const between = (a: Unit, b: Unit): number => Math.max(0, dist(a.pos, b.pos) - a.combatReach - b.combatReach);

export function spawnValithria(world: World, at: Vec = VALITHRIA.home, facing: number = VALITHRIA.facing): Unit {
  const maxHp = Math.ceil(VALITHRIA.health[world.difficulty]);
  const boss = addUnit(world, {
    kind: "boss", name: "Valithria Dreamwalker", level: VALITHRIA.level, pos: at, z: floor(at), facing, combatReach: VALITHRIA.combatReach, runSpeed: 7, maxHp,
    // creature_template type_flags 0x04000000 (TREAT_AS_RAID_UNIT): the raid's helpful spells reach her (Unit::IsInRaidWith).
    raidUnit: true,
    ai: {
      script: "valithria", engaged: false, timers: [], waves: {}, busy: VALITHRIA.gates.map(() => 0), clouds: CLOUDS.map(() => ({ back: 0, look: 0, burst: null })),
      dots: [], zones: [], laid: 0, worms: [], nightmareAt: 0, doneAt: null, high: false,
    } satisfies HerState as unknown as Record<string, unknown>,
  });
  boss.hp = Math.round(maxHp / 2); // Reset: SetHealth(GetMaxHealth() * 0.5)
  addAura(world, boss, S.corruption, Infinity, boss);
  for (const pos of VALITHRIA.archmages[size(world)]) add(spawnAdd(world, boss, "archmage", pos)).first = true;
  return boss;
}

function spawnAdd(world: World, boss: Unit, kind: AddKind, pos: Vec): Unit {
  const f = ADDS[kind], t = world.time, rng = world.rng, timers: Timer[] = [];
  if (kind === "archmage") { schedule(timers, rng, t, EVENT_VOLLEY, 5000, 15000); schedule(timers, rng, t, EVENT_MANA_VOID, 20000, 25000); schedule(timers, rng, t, EVENT_COLUMN, 10000, 20000); }
  if (kind === "skeleton") { schedule(timers, rng, t, EVENT_FIREBALL, 2000, 4000); const [from, to] = risingGods(world) ? LAY_WASTE : [15000, 20000]; schedule(timers, rng, t, EVENT_LAY_WASTE, from, to); }
  if (kind === "abomination") schedule(timers, rng, t, EVENT_GUT_SPRAY, 10000, 13000);
  return addUnit(world, {
    kind, name: f.name, level: 83, pos: { ...pos }, z: floor(pos), facing: angleTo(pos, boss.pos), combatReach: f.combatReach, runSpeed: f.run, maxHp: Math.ceil(f.health[world.difficulty]), summoner: boss.id,
    ai: { script: "valithriaAdd", timers } satisfies AddState as unknown as Record<string, unknown>,
  });
}

/** SelectTargetFromPlayerList(200) and AttackStart. */
function attackSomeone(world: World, unit: Unit): void {
  const near = players(world).filter((p) => dist(p.pos, unit.pos) <= 200);
  if (near.length) addThreat(unit, pick(world.rng, near), 1, ENGAGE);
}

/** The fight begins: an Archmage was drawn or she was healed; the four go for the whole raid (ACTION_ENTER_COMBAT, l.560–595). */
export function engage(world: World, boss: Unit, by: Unit): void {
  const ai = her(boss);
  if (ai.engaged) return;
  ai.engaged = true;
  world.combatStart = world.time;
  const t = world.time, rng = world.rng;
  for (const unit of inWorld(world)) if (unit.alive && unit.kind === "archmage") for (const p of units(world)) addThreat(unit, p, p === by ? 1 : 0, ENGAGE);
  schedule(ai.timers, rng, t, EVENT_INTRO, 15000);
  schedule(ai.timers, rng, t, EVENT_PORTALS, 45000, 48000);
  for (const [event, w] of Object.entries(WAVES)) {
    ai.waves[Number(event)] = w.late ? 1 : 0;
    schedule(ai.timers, rng, t, Number(event), w.first + (w.late ? w.period : 0));
  }
  ai.nightmareAt = t + 3000;
  emit(world, { e: "combat", on: true });
  emit(world, { e: "say", unit: boss.id, text: VALITHRIA.texts.lichKing });
}

/** How the fight ended: she is healed, or nobody is left to do it. */
export function over(world: World): "boss" | "raid" | null {
  const boss = dreamwalker(world);
  if (boss && her(boss).doneAt !== null) return "boss";
  const raid = inWorld(world).filter((u) => u.kind === "player");
  return raid.length > 0 && raid.every((u) => !u.alive) ? "raid" : null;
}

// ---- The gates ----

/** The gates a group may come from: one without Recently Spawned, else any (spell_dreamwalker_summoner l.1230–1265). */
function freeGates(world: World, boss: Unit): number[] {
  const all = VALITHRIA.gates.map((_, i) => i).slice(0, is25(world) ? 4 : 2);
  const free = all.filter((i) => her(boss).busy[i]! <= world.time);
  return free.length ? free : all;
}
function wave(world: World, boss: Unit, event: number): void {
  const kind = WAVES[event]!.kind, ai = her(boss), gates = freeGates(world, boss);
  if (kind === "suppresser") {
    // Three at each of two gates (spell_dreamwalker_summon_suppresser_aura l.1275–1315).
    const first = pick(world.rng, gates), rest = gates.filter((g) => g !== first), second = rest.length ? pick(world.rng, rest) : first;
    for (const gate of [first, first, first, second, second, second]) spawnAdd(world, boss, kind, near(world, VALITHRIA.gates[gate]!, 5));
    return;
  }
  const gate = pick(world.rng, gates);
  ai.busy[gate] = world.time + 10000;
  attackSomeone(world, spawnAdd(world, boss, kind, VALITHRIA.gates[gate]!));
}
/** A point within `radius` that has a floor. */
function near(world: World, at: Vec, radius: number): Vec {
  for (let i = 0; i < 8; i++) {
    const to = offset(at, range(world.rng, 0, 6283) / 1000, range(world.rng, 0, radius * 100) / 100);
    if (ground(to.x, to.y, VALITHRIA.z) !== undefined) return to;
  }
  return { ...at };
}

// ---- The portals and the dream ----

/** Three or eight portals announce themselves 20–30 yd from her: with 10 players on the entrance's side, with 25 all round (spell_dreamwalker_summon_portal). */
function announcePortals(world: World, boss: Unit): void {
  if (!isHeroic(world)) emit(world, { e: "say", unit: boss.id, text: VALITHRIA.texts.portal });
  const p = VALITHRIA.portal;
  for (let i = 0; i < VALITHRIA.portals[size(world)]; i++) {
    const angle = (3 * Math.PI) / 2 + (range(world.rng, 0, 10000) / 10000) * (is25(world) ? 2 * Math.PI : Math.PI);
    const pos = offset(boss.pos, angle, p.near + (range(world.rng, 0, 10000) / 10000) * (p.far - p.near));
    const gate = addUnit(world, {
      kind: "portalSoon", name: "Dream Portal", level: 80, pos, z: floor(pos), facing: angle, combatReach: 0, runSpeed: 0, maxHp: 1, summoner: boss.id,
      ai: { script: "valithriaPortal", opens: world.time + p.announced, until: world.time + p.announced + p.open } satisfies PortalState as unknown as Record<string, unknown>,
    });
    addAura(world, gate, isHeroic(world) ? S.portalSoonHeroic : S.portalSoon, Infinity, gate);
  }
  emit(world, { e: "spell", unit: boss.id, spell: S.dreamPortal, target: null });
}
export const portals = (world: World): { unit: Unit; opens: number; until: number }[] =>
  inWorld(world).filter((u) => u.kind === "portal" || u.kind === "portalSoon").map((unit) => ({ unit, opens: portal(unit).opens, until: portal(unit).until }));
/** Whether `who` may step through now, and does (npc_spellclick_spells: 70766 on who clicks; the portal is used up). */
export function stepThrough(world: World, who: Unit, gate: Unit): boolean {
  if (gate.kind !== "portal" || !inWorld(world).includes(gate) || portal(gate).opens > world.time || !who.alive || dreaming(who)) return false;
  if (dist(who.pos, gate.pos) > VALITHRIA.portal.reach + who.combatReach) return false;
  despawn(world, gate);
  enterDream(world, who, gate);
  return true;
}

/** The clouds the dreamers fly to, those that are there. */
export const clouds = (world: World): { id: number; pos: Vec; z: number }[] => {
  const boss = dreamwalker(world);
  if (!boss) return [];
  return CLOUDS.flatMap((c, i) => (her(boss).clouds[i]!.back === 0 && (!isHeroic(world) || c.heroic) ? [{ id: i, pos: { x: c.x, y: c.y }, z: c.z }] : []));
};
const apartFrom = (u: Unit, c: { x: number; y: number; z: number }): number => Math.hypot(u.pos.x - c.x, u.pos.y - c.y, (u.z ?? VALITHRIA.z) - c.z);

function dreamStep(world: World, boss: Unit): void {
  const ai = her(boss), t = world.time, c = VALITHRIA.cloud;
  for (const u of inWorld(world)) if (u.kind === "player") dreamEnds(world, u, (at) => floor(at));
  const flying = inWorld(world).filter((u) => u.kind === "player" && u.alive && dreaming(u));
  CLOUDS.forEach((cloud, i) => {
    if (isHeroic(world) && !cloud.heroic) return;
    const s = ai.clouds[i]!;
    if (s.back !== 0) { if (t >= s.back) { s.back = 0; s.look = t + c.check; } return; }
    if (s.burst !== null) {
      if (t < s.burst) return;
      s.burst = null;
      s.back = t + c.gone + (isHeroic(world) ? c.back.heroic : c.back.normal);
      for (const u of flying) if (apartFrom(u, cloud) <= c.radius + u.combatReach) invigorate(world, boss, u);
    } else if (t >= s.look) {
      s.look = t + c.check;
      if (flying.some((u) => apartFrom(u, cloud) <= c.near + u.combatReach)) s.burst = t + c.burst;
    }
  });
}
/** Emerald Vigor, or in heroic Twisted Nightmares and the harm it casts on its bearer. */
function invigorate(world: World, boss: Unit, unit: Unit): void {
  const applyAura = castHooks.applyAura;
  if (!applyAura) throw new Error("Emerald Vigor: spells/auras.ts is not loaded (castHooks.applyAura)");
  for (const spell of isHeroic(world) ? [S.twistedNightmares, S.nightmares] : [S.emeraldVigor]) {
    emit(world, { e: "spell", unit: boss.id, spell, target: unit.id });
    applyAura(world, boss, unit, spellInfo(spell), world.time, unitRng(world, boss));
  }
}

// ---- The fight ----

export const valithriaAI: System = (world) => {
  const boss = dreamwalker(world);
  if (!boss?.alive) return;
  const ai = her(boss), t = world.time;
  if (!ai.engaged) {
    const mages = inWorld(world).filter((u) => u.alive && u.kind === "archmage");
    for (const p of players(world)) if (mages.some((m) => dist(m.pos, p.pos) <= aggroRange(m, p))) { engage(world, boss, p); break; }
    // HealReceived before the fight: DoZoneInCombat of an Archmage near her.
    const healer = boss.hp > Math.round(boss.maxHp / 2) ? players(world).find((p) => p.role === "healer") ?? players(world)[0] : undefined;
    if (!ai.engaged && healer) engage(world, boss, healer);
    if (!ai.engaged) return;
  }
  if (ai.doneAt !== null) {
    // EVENT_DREAM_SLIP, 3.5 s after her thanks (l.338, l.447).
    if (!ai.slipped && t >= ai.doneAt + 3500) { ai.slipped = true; startCast(world, boss, S.dreamSlip, 3000, boss.id); }
    // Dreamwalker's Rage ends its 3 s: ten million on every add (71189).
    if (endCast(world, boss)?.spell === S.dreamwalkersRage) for (const u of inWorld(world)) if (isAdd(u) && u.alive) {
      emit(world, { e: "spell", unit: boss.id, spell: S.dreamwalkersRage, target: u.id });
      kill(world, u);
    }
    return;
  }
  if (boss.hp >= boss.maxHp) {
    ai.doneAt = t;
    emit(world, { e: "say", unit: boss.id, text: VALITHRIA.texts.success });
    startCast(world, boss, S.dreamwalkersRage, 3000, null); // l.339
    for (const u of inWorld(world)) if (u.kind === "portal" || u.kind === "portalSoon") despawn(world, u);
    return;
  }
  if (!ai.high && boss.hp >= boss.maxHp * 0.75) { ai.high = true; emit(world, { e: "say", unit: boss.id, text: VALITHRIA.texts.high }); }
  for (let event = due(ai.timers, t); event !== null; event = due(ai.timers, t)) {
    if (event === EVENT_INTRO) emit(world, { e: "say", unit: boss.id, text: VALITHRIA.texts.intro });
    else if (event === EVENT_PORTALS) { announcePortals(world, boss); schedule(ai.timers, world.rng, t, EVENT_PORTALS, 45000, 48000); }
    else {
      wave(world, boss, event);
      schedule(ai.timers, world.rng, t, event, waveGap(event, ++ai.waves[event]! - 1));
    }
  }
  for (const p of portals(world)) {
    if (t >= p.until) { despawn(world, p.unit); continue; }
    const soon = isHeroic(world) ? S.portalSoonHeroic : S.portalSoon;
    if (t >= p.opens && hasAura(p.unit, soon)) { p.unit.kind = "portal"; removeAura(world, p.unit, soon); addAura(world, p.unit, isHeroic(world) ? S.portalOpenHeroic : S.portalOpen, Infinity, p.unit); }
  }
  dreamStep(world, boss);
  if (isHeroic(world) && t >= ai.nightmareAt) {
    ai.nightmareAt += 3000;
    // 71970: each nightmare cloud that is there hurts her.
    const there = CLOUDS.filter((c, i) => c.heroic && ai.clouds[i]!.back === 0);
    for (const c of there) emit(world, { e: "spell", unit: boss.id, spell: S.nightmareCloud, target: boss.id, from: { x: c.x, y: c.y, z: c.z } });
    boss.hp = Math.max(1, boss.hp - there.length * roll(world, "nightmareCloud"));
  }
  for (const w of ai.worms) while (w.left > 0 && t >= w.next) { w.next += 500; w.left--; attackSomeone(world, spawnAdd(world, boss, "rotWorm", near(world, w.pos, 3))); }
  ai.worms = ai.worms.filter((w) => w.left > 0);
  dotStep(world, ai);
  zoneStep(world, boss);
  for (const unit of inWorld(world)) if (isAdd(unit)) { if (unit.alive) addStep(world, boss, unit); }
  suppression(world, boss);
};

/** until: no tick after it, though the aura stays: Acid Burst on Rising Gods ticks at 1 and 2 s only, as its zombie is gone 2 s after it burst (every one of 5 kills). */
function dot(ai: HerState, spell: number, key: Roll, source: Unit, target: Unit, at: number, every: number, until = Infinity): void {
  const had = ai.dots.find((d) => d.spell === spell && d.source === source.id && d.target === target.id);
  if (!had) ai.dots.push({ spell, roll: key, source: source.id, target: target.id, next: at + every, every, ...(until < Infinity ? { until } : {}) });
}
function dotStep(world: World, ai: HerState): void {
  for (const d of ai.dots) {
    const target = world.units[d.target]!, aura = target.auras.find((a) => a.spell === d.spell && a.source === d.source);
    if (!target.alive || !aura || d.next > (d.until ?? Infinity)) { d.next = -1; continue; }
    if (world.time < d.next) continue;
    d.next += d.every;
    dealDamage(world, world.units[d.source]!, target, d.spell, roll(world, d.roll) * (aura.stacks ?? 1), { tick: true });
  }
  ai.dots = ai.dots.filter((d) => d.next >= 0);
}

/** The Columns of Frost and the Mana Voids on the floor. */
function zoneStep(world: World, boss: Unit): void {
  const ai = her(boss), t = world.time;
  for (const z of ai.zones) {
    if (t < z.next) continue;
    const source = world.units[z.source]!;
    if (z.spell === S.columnOfFrost) {
      z.next = Infinity;
      emit(world, { e: "spell", unit: source.id, spell: S.columnHit, target: null });
      for (const p of units(world)) if (dist(p.pos, z.pos) <= 3 + p.combatReach) {
        dealDamage(world, source, p, S.columnHit, roll(world, "columnOfFrost"));
        if (p.alive && p.kind === "player") throwFrom(world, p, z.pos, 5, 30); // effect 98: 50/10 along, 300/10 up
      }
      continue;
    }
    // Mana Void: every half second, of the first five ticks the second and the fourth are left out (spell_dreamwalker_mana_void_aura).
    z.ticks++;
    z.next += 500;
    if (z.ticks <= 5 && !(z.ticks & 1)) continue;
    for (const p of players(world)) {
      if (dist(p.pos, z.pos) > 6 + p.combatReach || !usesMana(p) || !p.power) continue;
      const burnt = Math.min(p.power, roll(world, "manaVoid"));
      p.power -= burnt;
      dealDamage(world, source, p, S.manaBurn, burnt);
    }
  }
  ai.zones = ai.zones.filter((z) => t < z.until);
}

/** Suppression 70588: her healing taken, the channels' tenths summed (spell_valithria_suppression_aura). */
function suppression(world: World, boss: Unit): void {
  const channels = inWorld(world).filter((u) => u.alive && u.kind === "suppresser" && u.cast?.spell === S.suppression);
  const held = boss.auras.find((a) => a.spell === S.suppression);
  if (!channels.length) { if (held) removeAura(world, boss, S.suppression); return; }
  if (!held) addAura(world, boss, S.suppression, Infinity, channels[0]!);
  const aura = boss.auras.find((a) => a.spell === S.suppression)!;
  if (aura.stacks === channels.length) return;
  aura.stacks = channels.length;
  aura.healing = Math.max(-100, -10 * channels.length);
}

function addStep(world: World, boss: Unit, unit: Unit): void {
  const ai = add(unit), t = world.time, kind = unit.kind as AddKind;
  if (ai.bursting !== undefined) {
    if (endCast(world, unit)) {
      for (const p of units(world)) if (dist(p.pos, unit.pos) <= 15 + p.combatReach) {
        dealDamage(world, unit, p, S.acidBurst, roll(world, "acidBurst"));
        if (p.alive) { addAuraFrom(world, p, S.acidBurst, 20000, unit); dot(her(boss), S.acidBurst, "acidBurstDot", unit, p, t, 1000, risingGods(world) ? t + 2500 : Infinity); }
      }
      despawn(world, unit); // invisible and unselectable from here, gone 2 s later
    }
    return;
  }
  if (kind === "suppresser") {
    if (unit.cast) return;
    if (unit.move.kind !== "flee" && unit.move.kind !== "confused") chase(unit, boss);
    if (unit.target !== boss.id) { unit.target = boss.id; emit(world, { e: "target", unit: unit.id, target: boss.id }); }
    if (!(unit.move.kind === "chase" && unit.move.moving) && dist(unit.pos, boss.pos) <= meleeRange(unit, boss) && !moduleCastRefusal(world, unit, S.suppression)) {
      stopMoving(world, unit);
      startCast(world, unit, S.suppression, 3600000, boss.id); // a channel without an end
    }
    return;
  }
  // Lay Waste burns on while he holds it, whatever he does.
  if (ai.wasteAt !== undefined) {
    if (!hasAura(unit, S.layWaste)) delete ai.wasteAt;
    else if (t >= ai.wasteAt) { ai.wasteAt += 2000; emit(world, { e: "spell", unit: unit.id, spell: S.layWasteHit, target: null }); const amount = () => roll(world, "layWaste"); for (const p of units(world)) dealDamage(world, unit, p, S.layWasteHit, amount()); }
  }
  let id = updateVictim(world, unit, false);
  // Whom he went for has died or walked into the dream: AzerothCore's evade ends with him going for the raid again [I].
  if (id === null) { attackSomeone(world, unit); id = updateVictim(world, unit, false); }
  const ended = endCast(world, unit);
  if (ended) finishCast(world, unit, ended.spell, ended.target);
  if (id === null) { for (const timer of ai.timers) timer.at += world.step; return; }
  const target = world.units[id]!;
  if (!unit.cast) { const event = due(ai.timers, t); if (event !== null) execute(world, boss, unit, event, target); }
  if (unit.cast) return;
  if (!melee(world, unit, target, 2000)) return;
  const f = ADDS[kind], damageModifier = (risingGods(world) && f.risingGods ? f.risingGods : f.damage)[world.difficulty];
  const hit = strikeHit(world, unit, target, rollWeapon(world.rng, { base: f.weapon.base, attackPower: creatureAttackPower(unit, f.weapon.attackPower), damageModifier, attackTime: 2000 }));
  if (hit.outcome === "miss" || hit.outcome === "dodge" || hit.outcome === "parry" || !target.alive) return;
  if (kind === "zombie") { addStack(world, target, S.corrosion, 6000, unit, 5); dot(her(boss), S.corrosion, "corrosion", unit, target, t, 3000); }
  if (kind === "rotWorm") { addStack(world, target, S.fleshRot, 8000, unit, 500); dot(her(boss), S.fleshRot, "fleshRot", unit, target, t, 1000); }
}

function execute(world: World, boss: Unit, unit: Unit, event: number, target: Unit): void {
  const ai = add(unit), t = world.time, rng = world.rng;
  const listed = (keep: (p: Unit) => boolean) => players(world).filter((p) => unit.threat[p.id] !== undefined && keep(p));
  const lay = (spell: number, at: Unit, next: number, until: number) =>
    her(boss).zones.push({ id: 2_000_000 + her(boss).laid++, spell, pos: { ...at.pos }, from: t, until: t + until, next: t + next, ticks: 0, source: unit.id });
  switch (event) {
    case EVENT_VOLLEY:
      startCast(world, unit, S.frostboltVolley, 2000, null);
      schedule(ai.timers, rng, t, EVENT_VOLLEY, 8000, 15000);
      break;
    case EVENT_MANA_VOID: {
      const far = listed((p) => usesMana(p) && between(unit, p) > 15);
      if (far.length && !moduleCastRefusal(world, unit, S.manaVoid)) {
        const at = pick(rng, far);
        emit(world, { e: "spell", unit: unit.id, spell: S.manaVoid, target: null, at: { ...at.pos } });
        lay(S.manaVoid, at, 500, 36000);
      }
      schedule(ai.timers, rng, t, EVENT_MANA_VOID, 20000, 25000);
      break;
    }
    case EVENT_COLUMN: {
      const far = listed((p) => between(unit, p) >= 10);
      if (far.length && !moduleCastRefusal(world, unit, S.columnOfFrost)) {
        const at = pick(rng, far);
        emit(world, { e: "spell", unit: unit.id, spell: S.columnOfFrost, target: null, at: { ...at.pos } });
        lay(S.columnOfFrost, at, 2000, 2500);
      }
      schedule(ai.timers, rng, t, EVENT_COLUMN, 15000, 25000);
      break;
    }
    case EVENT_FIREBALL:
      if (dist(unit.pos, target.pos) > meleeRange(unit, target)) { if (startCast(world, unit, S.fireball, 500, target.id)) stopMoving(world, unit); }
      schedule(ai.timers, rng, t, EVENT_FIREBALL, 2000, 4000);
      break;
    case EVENT_LAY_WASTE:
      if (!moduleCastRefusal(world, unit, S.layWaste)) {
        emit(world, { e: "spell", unit: unit.id, spell: S.layWaste, target: unit.id });
        addAura(world, unit, S.layWaste, 12000, unit);
        ai.wasteAt = t + 2000;
      }
      schedule(ai.timers, rng, t, EVENT_LAY_WASTE, 15000, 20000);
      break;
    case EVENT_GUT_SPRAY: {
      if (!moduleCastRefusal(world, unit, S.gutSpray)) {
        emit(world, { e: "spell", unit: unit.id, spell: S.gutSpray, target: target.id });
        const facing = angleTo(unit.pos, target.pos);
        unit.facing = facing;
        for (const p of units(world)) {
          const off = angleTo(unit.pos, p.pos) - facing;
          if (dist(p.pos, unit.pos) > SPRAY_RANGE + unit.combatReach + p.combatReach || Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > SPRAY_HALF) continue;
          dealDamage(world, unit, p, S.gutSpray, roll(world, "gutSpray"));
          if (p.alive) { addAuraFrom(world, p, S.gutSpray, 12000, unit); dot(her(boss), S.gutSpray, "gutSprayDot", unit, p, t, 1000); }
        }
      }
      schedule(ai.timers, rng, t, EVENT_GUT_SPRAY, 10000, 13000);
      break;
    }
  }
}
/** Gut Spray's cone (implicit target 104: 104° here as Shadow Cleave's), 8 yd between the bodies. */
const SPRAY_HALF = (52 * Math.PI) / 180, SPRAY_RANGE = 8;

function finishCast(world: World, unit: Unit, spell: number, targetId: number | null): void {
  if (spell === S.fireball) {
    // [I] Its flight (24 yd/s) is left out: it lands when cast.
    const target = targetId === null ? undefined : world.units[targetId];
    if (target?.alive && !dreaming(target)) dealDamage(world, unit, target, S.fireball, roll(world, "fireball"));
  } else if (spell === S.frostboltVolley) {
    for (const p of units(world)) {
      if (between(unit, p) > 40) continue;
      dealDamage(world, unit, p, S.frostboltVolley, roll(world, "frostboltVolley"));
      if (!p.alive) continue;
      addAuraFrom(world, p, S.frostboltVolley, 8000, unit);
      p.auras.find((a) => a.spell === S.frostboltVolley && a.source === unit.id)!.speed = -50;
      if (p.kind === "player" && p.power && usesMana(p)) p.power = Math.max(0, p.power - roll(world, "volleyDrain"));
    }
  }
}

/** Who dies: an abomination leaves its worms, eight in 4 s (Rot Worm Spawner 70675). */
export function died(world: World, unit: Unit): void {
  const boss = dreamwalker(world);
  if (!boss || unit.kind !== "abomination") return;
  emit(world, { e: "spell", unit: unit.id, spell: S.rotWormSpawner, target: unit.id });
  her(boss).worms.push({ pos: { ...unit.pos }, next: world.time + 500, left: 8 });
}

/** An attack on one of the archmages begins the fight. */
export function attacked(world: World, attacker: Unit, unit: Unit): void {
  const boss = dreamwalker(world);
  if (boss && unit.kind === "archmage" && !her(boss).engaged) engage(world, boss, attacker);
}

/** AzerothCore's armour formula (combat.ts armorReduction) with `share` of the armour gone: the factor on what already went through it. */
function armourLost(victim: Unit, share: number): number {
  const k = 467.5 * 83 - 22167.5, reduction = armorReduction(victim, 83), armour = (k * reduction) / (1 - reduction);
  return (armour + k) / (armour * (1 - share) + k);
}
export function damageLands(world: World, source: Unit, unit: Unit, amount: number, _extra: DamageExtra, spell: number): number {
  if (isAdd(unit) && unit.kind === "zombie" && amount >= unit.hp) {
    // DamageTaken (l.985–1003): it stays at 1 health and bursts.
    const ai = add(unit);
    if (ai.bursting === undefined) {
      ai.bursting = world.time;
      stopMoving(world, unit);
      unit.cast = { spell: S.acidBurst, until: world.time + 750, target: null, started: world.time };
      emit(world, { e: "cast", unit: unit.id, spell: S.acidBurst, target: null, ms: 750 });
    }
    return Math.max(0, unit.hp - 1);
  }
  if (!isAdd(source) || (spell !== 0 && spell !== 6603)) return amount;
  // Gut Spray: +25 % physical damage taken; Corrosion: −10 % armour a stack.
  if (hasAura(unit, S.gutSpray)) amount *= 1.25;
  const corroded = unit.auras.reduce((n, a) => (a.spell === S.corrosion ? Math.max(n, a.stacks ?? 1) : n), 0);
  return corroded ? amount * armourLost(unit, corroded / 10) : amount;
}

/** What burns on the floor: a column about to erupt, the mana voids, and round a zombie that bursts. */
export function burning(world: World): { id: number; pos: Vec; radius: number; spell: number }[] {
  const boss = dreamwalker(world);
  if (!boss) return [];
  const floorZones = her(boss).zones.map((z) => ({ id: z.id, pos: z.pos, radius: z.spell === S.columnOfFrost ? 3 : 6, spell: z.spell }));
  return [...floorZones, ...inWorld(world).filter((u) => u.alive && u.kind === "zombie" && add(u).bursting !== undefined).map((u) => ({ id: u.id, pos: u.pos, radius: 15, spell: S.acidBurst }))];
}
/** The abominations' fronts: each sprays its victim's side every 10–13 s. */
export const spraying = (world: World): { id: number; victim: number; pos: Vec; facing: number; half: number; range: number }[] =>
  inWorld(world).filter((u) => u.alive && u.kind === "abomination" && u.target !== null).map((u) => {
    const victim = world.units[u.target!]!;
    return { id: u.id, victim: victim.id, pos: u.pos, facing: angleTo(u.pos, victim.pos), half: SPRAY_HALF, range: SPRAY_RANGE + u.combatReach + 1.5 };
  });

/** The Suppressers' channels at her (70588), a beam each; before the fight the archmages' (70602). */
export const links = (world: World): Link[] => {
  const boss = inWorld(world).find((u) => u.kind === "valithria");
  if (boss?.alive && !her(boss).engaged) return inWorld(world).filter((u) => u.alive && u.kind === "archmage").map((u) => ({ from: u.id, to: [boss.id], spell: S.archmageChannel, kit: "channel" }));
  return boss?.alive ? inWorld(world).filter((u) => u.alive && u.kind === "suppresser" && u.cast?.spell === S.suppression).map((u) => ({ from: u.id, to: [boss.id], spell: S.suppression, kit: "channel" })) : [];
};
