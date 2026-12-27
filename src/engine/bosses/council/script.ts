// The Blood Prince Council, ported from AzerothCore's script
// (.pb-build/src/server/scripts/Northrend/IcecrownCitadel/boss_blood_prince_council.cpp, "l." below) with the
// spell data from Spell.dbc and SpellDifficulty.dbc. Three princes share one life: only the one the Blood Orb empowers takes damage
// and it passes to the next every 46 s. Prince Valanar is the module's "boss" (he keeps the council's timers, l.880-1110); World.focus
// names the empowered prince, whom the raid's dealers, the phases and the health conditions mean. Queen Lana'thel's intro
// (npc_blood_queen_lana_thel) is left out. Figures marked [I] are inferred.

import { addUnit, despawn, emit, inWorld, type System } from "../../world.ts";
import type { Unit, World } from "../../types.ts";
import type { Front, Link, Mark, Pursuit, Zone } from "../../boss.ts";
import { is25, isHeroic } from "../../types.ts";
import { due, schedule, timeUntil, type Timer } from "../../timers.ts";
import { next as roll01, pick, range } from "../../rng.ts";
import { angleTo, dist, offset, type Vec } from "../../geometry.ts";
import { addAura, addStack, addThreat, ENGAGE, aggroRange, dealDamage, hasAura, isUnattackable, kill, meleeRange, removeAura, stacksOf, strikeHit, victim } from "../../combat.ts";
import { creatureAttackPower, endCast, melee, rollWeapon, startCast, updateVictim } from "../../creature.ts";
import { chase, throwFrom, stopMoving } from "../../movement.ts";
import { raidUnits, zoneUnits } from "../../pet.ts";
import { isMoving } from "../../spells/reach.ts";
import { ground } from "./ground.ts";
import { meleeModifier } from "../risingGodsMelee.ts";

export type Prince = "boss" | "keleseth" | "taldaram";
export const PRINCES: readonly Prince[] = ["boss", "keleseth", "taldaram"];

export const COUNCIL = {
  level: 83,
  names: { boss: "Prince Valanar", keleseth: "Prince Keleseth", taldaram: "Prince Taldaram" } as Record<Prince, string>,
  /** creature_model_info 30856-30858: CombatReach 1.75. */
  combatReach: 1.75,
  /** creature_classlevelstats level 83 class 1 basehp2 13945 x HealthModifier: 37970, 38401, 38784, 38785 and the same for the other two. */
  health: { "10n": 13945 * 405, "25n": 13945 * 1620, "10h": 13945 * 546.75, "25h": 13945 * 2187 },
  /** 7 yd/s x speed_run 1.42857. */
  runSpeed: 7 * 1.42857,
  attackTime: 2000,
  weapon: { base: 177.074, attackPower: 805 },
  damageModifier: { "10n": 85.7, "25n": 157.1, "10h": 124.3, "25h": 234.8 },
  /** creature guids 201577, 201493, 201286. */
  home: { boss: { x: 4680.29, y: 2769.24 }, keleseth: { x: 4682.73, y: 2783.42 }, taldaram: { x: 4682.89, y: 2755.11 } } as Record<Prince, Vec>,
  z: 364.17,
  facing: Math.PI,
  spells: {
    invocationValanar: 70952, invocationKeleseth: 70981, invocationTaldaram: 70982, // the Blood Orb on the empowered prince
    shadowPrison: 73001,        // heroic, on every player: each second in which he moves, 72999 on himself
    shadowPrisonDamage: 72999,  // 350 and 500 more a stack held, 10 s, up to 99
    // Keleseth
    shadowLance: 71405,         // 1.5 s, his victim: his attack
    empoweredShadowLance: 71815,
    shadowResonance: 71943,     // summons a Dark Nucleus
    nucleusResist: 71822,       // the nucleus on whom it follows, within 15 yd: 1000 every 3 s, -35 % shadow damage each
    nucleusDecay: 72980,        // on itself: 4000 every 3 s
    // Taldaram
    glitteringSparks: 71806,
    glitteringSparksHit: 71807, // a cone of 104 degrees at his victim: fire every 2 s, slowed
    conjureFlame: 71718,
    conjureEmpoweredFlame: 72040,
    ballBursts: 55947,          // Flame Sphere Death Effect: only a look (l.1300)
    flames: 71393,              // 15 yd where the ball reaches its prey
    empoweredFlare: 71708,      // the Ball of Inferno Flame on its way: every 0.2 s within 10 yd
    sphereSpawn: 55891,         // on a new ball for 1 s: -99 % size
    infernoStacks: 71756,       // on the ball: 20; each flare that hits takes one away; its Flames +5 % and +3520 a stack
    // Valanar
    kineticBombTarget: 72053,
    kineticBomb: 72052,         // 50 yd where it reaches the floor
    shockVortex: 72037,
    shockVortexHit: 71944,      // 12 yd round it every 1.5 s
    empoweredShockVortex: 72039, // 30 yd round him, and from each it hits:
    empoweredShockVortexHit: 72038, // 12 yd round that player, on the others
    berserk: 26662,
  },
  /** creature_text groups (l.30-55): of each prince's own entry. */
  texts: {
    boss: { invocation: 0, invocationEmote: 1, special: 2, vortex: 3, kill: 4, berserk: 5, death: 6 },
    keleseth: { invocation: 0, invocationEmote: 1, special: 2, kill: 3, berserk: 4, death: 5 },
    taldaram: { invocation: 0, invocationEmote: 1, special: 2, flame: 3, kill: 4, berserk: 5, death: 6 },
  },
  /** 38369: basehp2 13481 of level 82 x 7.41785; run 7 x 1.42857; CombatReach 3.75. */
  nucleus: { level: 82, health: 13481 * 7.41785, runSpeed: 7 * 1.42857, combatReach: 3.75, near: 15, decay: 4000 },
  /** 38332 and 38451: run 7 x 1.57143, CombatReach 1. */
  ball: { level: 82, health: 13481, runSpeed: 7 * 1.57143, combatReach: 1, flames: 15, flare: 10, stacks: 20, above: 5 },
  /**
   * 38454: it starts 20 yd above the floor (spell_valanar_kinetic_bomb) and falls at its walk speed, 2.5 x 0.8; a hit sends it up at its run
   * speed, 7 x 0.28571, for 3 s (EVENT_CONTINUE_FALLING, renewed by every hit); gone after a minute.
   */
  bomb: { level: 82, health: 1000, combatReach: 1, start: 20, fall: 2.5 * 0.8, rise: 7 * 0.28571, up: 3000, life: 60000, radius: 50 },
  vortex: { radius: 12, arms: 4500, every: 1500, life: 30000 },
  empoweredVortex: { near: 30, radius: 12 },
  /** Glittering Sparks: TARGET_UNIT_CONE_ENEMY_104 (Spell.cpp l.1296-1297), 90 yd. */
  sparks: { half: (52 * Math.PI) / 180, range: 90 },
} as const;

const S = COUNCIL.spells;

/** Valanar's events, and the other two princes' own (each on his own list). */
export const EVENT_INVOCATION = 1, EVENT_BERSERK = 2, EVENT_KINETIC_BOMB = 3, EVENT_SHOCK_VORTEX = 4, EVENT_SHADOW_RESONANCE = 5, EVENT_SPARKS = 6, EVENT_FLAME = 7;

/**
 * Rising Gods (World.profile "rising-gods"), from 12 kills on uwu-logs (tests/fixtures/uwu/blood-prince-council), three in each mode:
 * - the orb passes on 47 s after the pull and then every 46 s: the ordinary lances land until 48 s, the empowered ones from 50 to 94 or from
 *   96 to 140 s (AzerothCore: 45 s and every 46 s);
 * - Shadow Lance lands every 2.0 s, the first at 3-4 s;
 * - Glittering Sparks first at 12-15 s, then 16-29 s apart (AzerothCore 12-15, 15-25 s).
 * The other timers agree with AzerothCore's.
 */
export const RISING_GODS = { invocation: 47000, sparks: [17000, 28000],
  /** The sparks' ticks in heroic: 5000 at the median of 860 in 6 kills, where the normal modes' lie at 0.89 of the client's roll; the client has 4180–4620. */
  heroicSparks: [5060, 5600] } as const;

/** The spells' rolls by difficulty (Spell.dbc base points and dice of each SpellDifficulty.dbc variant). The stream names the 10-normal ids. */
export const ROLLS = {
  shadowLance: { "10n": [15600, 16400], "25n": [17063, 17937], "10h": [18038, 18962], "25h": [19013, 19987] },
  empoweredShadowLance: { "10n": [78000, 82000], "25n": [85313, 89687], "10h": [90188, 94812], "25h": [95063, 99937] },
  sparks: { "10n": [3230, 3570], "25n": [3705, 4095], "10h": [4180, 4620], "25h": [4180, 4620] },
  flames: { "10n": [7500, 7500], "25n": [10000, 10000], "10h": [10000, 10000], "25h": [12000, 12000] },
  flare: { "10n": [1000, 1000], "25n": [1000, 1000], "10h": [1500, 1500], "25h": [1500, 1500] },
  kineticBomb: { "10n": [10800, 13200], "25n": [12600, 15400], "10h": [16200, 19800], "25h": [18000, 22000] },
  shockVortex: { "10n": [8000, 8000], "25n": [10000, 10000], "10h": [10000, 10000], "25h": [12000, 12000] },
  empoweredVortex: { "10n": [5000, 5000], "25n": [5000, 5000], "10h": [5000, 5000], "25h": [5000, 5000] },
  /** 72038 and its variants 72815-72817 (25n, 10h, 25h). */
  empoweredVortexHit: { "10n": [5000, 5000], "25n": [6000, 6000], "10h": [7000, 7000], "25h": [8000, 8000] },
} as const satisfies Record<string, Record<World["difficulty"], readonly [number, number]>>;

function roll(world: World, spell: keyof typeof ROLLS): number {
  const [low, high] = ROLLS[spell][world.difficulty];
  return range(world.rng, low, high);
}

/** What Valanar's unit holds for the council. */
interface CouncilState {
  script: "council";
  engaged: boolean;
  timers: Timer[];
  /** The order in which the orb goes round (l.763-775), and where it is. */
  order: Prince[];
  at: number;
  vortices: { id: number; x: number; y: number; next: number; until: number }[];
  sparks: { target: number; next: number; left: number }[];
  thrown: number;
  /** When 73001 next looks at who moves (Amplitude 1000). */
  prisonAt: number;
}
/** The two other princes, the nuclei, the balls and the bombs. */
interface PartState { script: "council"; keepers?: number[]; timers?: Timer[]; decayAt?: number; resistAt?: number; prey?: number; startAt?: number; flareAt?: number; goneAt?: number; height?: number; floor?: number; rising?: boolean; risesUntil?: number; dueAt?: number; tickAt?: number }

export const valanar = (world: World): Unit | undefined => inWorld(world).find((u) => u.kind === "boss" && u.ai.script === "council");
const council = (boss: Unit): CouncilState => boss.ai as unknown as CouncilState;
const part = (unit: Unit): PartState => unit.ai as unknown as PartState;
const prince = (world: World, kind: Prince): Unit | undefined => inWorld(world).find((u) => u.kind === kind);
const isPrince = (unit: Unit): unit is Unit & { kind: Prince } => unit.ai.script === "council" && (PRINCES as readonly string[]).includes(unit.kind);
const risingGods = (world: World): boolean => world.profile === "rising-gods";
const players = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "player" && u.alive && !isUnattackable(u));
/** The prince the orb empowers. */
export const empowered = (world: World): Prince | null => { const b = valanar(world); return b && council(b).engaged ? council(b).order[council(b).at]! : null; };

const INVOCATION: Record<Prince, number> = { boss: S.invocationValanar, keleseth: S.invocationKeleseth, taldaram: S.invocationTaldaram };

export function spawnCouncil(world: World, at: Vec = COUNCIL.home.boss, facing: number = COUNCIL.facing): Unit {
  const spawn = (kind: Prince, pos: Vec, ai: object): Unit => addUnit(world, {
    kind, name: COUNCIL.names[kind], level: COUNCIL.level, pos, facing, z: ground(pos.x, pos.y, COUNCIL.z) ?? COUNCIL.z,
    combatReach: COUNCIL.combatReach, runSpeed: COUNCIL.runSpeed, maxHp: COUNCIL.health[world.difficulty], hp: kind === "boss" ? COUNCIL.health[world.difficulty] : 1,
    ai: { script: "council", timers: [], ...ai } as Unit["ai"],
  });
  const boss = spawn("boss", at, { engaged: false, order: ["boss"], at: 0, vortices: [], sparks: [], thrown: 0, prisonAt: 0 });
  spawn("keleseth", COUNCIL.home.keleseth, {});
  spawn("taldaram", COUNCIL.home.taldaram, {});
  world.focus = boss.id;
  return boss;
}

/** JustEngagedWith of all three (l.262-284, l.560-590, l.835-878): each draws the zone into his fight. */
export function engage(world: World, boss: Unit, by: Unit): void {
  const ai = council(boss);
  if (ai.engaged) return;
  ai.engaged = true;
  world.combatStart = world.time;
  const t = world.time, rng = world.rng;
  ai.order = roll01(rng) < 0.5 ? ["boss", "keleseth", "taldaram"] : ["boss", "taldaram", "keleseth"];
  for (const kind of PRINCES) {
    const p = prince(world, kind)!;
    addThreat(p, by, 1, ENGAGE);
    for (const u of zoneUnits(world)) addThreat(p, u, 0);
    p.swingAt = t;
  }
  schedule(ai.timers, rng, t, EVENT_INVOCATION, risingGods(world) ? RISING_GODS.invocation : 45000);
  schedule(ai.timers, rng, t, EVENT_BERSERK, 600000);
  schedule(ai.timers, rng, t, EVENT_KINETIC_BOMB, 18000, 24000);
  schedule(ai.timers, rng, t, EVENT_SHOCK_VORTEX, 15000, 20000);
  schedule(part(prince(world, "keleseth")!).timers!, rng, t, EVENT_SHADOW_RESONANCE, 10000, 15000);
  schedule(part(prince(world, "taldaram")!).timers!, rng, t, EVENT_SPARKS, 12000, 15000);
  schedule(part(prince(world, "taldaram")!).timers!, rng, t, EVENT_FLAME, 20000);
  emit(world, { e: "combat", on: true });
  addAura(world, boss, S.invocationValanar, Infinity, boss);
  emit(world, { e: "say", unit: boss.id, text: COUNCIL.texts.boss.invocation });
  if (isHeroic(world)) {
    ai.prisonAt = t + 1000;
    for (const p of players(world)) addAura(world, p, S.shadowPrison, Infinity, boss);
  }
}

/** The orb passes to the next prince with the life they share (l.995-1032). */
function invocation(world: World, boss: Unit): void {
  const ai = council(boss), from = prince(world, ai.order[ai.at]!)!;
  ai.at = (ai.at + 1) % 3;
  const kind = ai.order[ai.at]!, to = prince(world, kind)!;
  to.hp = from.hp;
  from.hp = 1;
  removeAura(world, from, INVOCATION[from.kind as Prince]);
  addAura(world, to, INVOCATION[kind], Infinity, to);
  world.focus = to.id;
  emit(world, { e: "say", unit: to.id, text: COUNCIL.texts[kind].invocationEmote });
  emit(world, { e: "say", unit: to.id, text: COUNCIL.texts[kind].invocation });
}

/** Shadow damage at a player, less what the nuclei round him take (71822: MOD_DAMAGE_PERCENT_TAKEN, -35 % each). */
const shaded = (target: Unit, amount: number): number => amount * 0.65 ** stacksOf(target, S.nucleusResist);
/** SelectTarget(Random, 0, 0, true): anyone on his list, his victim included. */
function randomTarget(world: World, unit: Unit): Unit | null {
  const pool = players(world).filter((p) => unit.threat[p.id] !== undefined);
  return pool.length ? pick(world.rng, pool) : null;
}

/** 71943 (spell_blood_council_summon_shadow_resonance): up to 60 yd from him, not nearer than 35 yd if the room allows. */
function summonNucleus(world: World, keleseth: Unit): void {
  const open = (p: Vec) => p.x > 4585 && p.y > 2716 && p.y < 2822 && ground(p.x, p.y, COUNCIL.z) !== undefined;
  const angle = roll01(world.rng) * 2 * Math.PI, aim = offset(keleseth.pos, angle, 60 * roll01(world.rng));
  let at: Vec = { ...keleseth.pos };
  if (dist(aim, keleseth.pos) > 35 && open(aim)) at = aim;
  else find: for (const a of [angle, angle + Math.PI]) for (let i = 6; i > 0; i--) {
    const p = offset(keleseth.pos, a, i * 10);
    if (open(p)) { at = p; break find; }
  }
  const n = COUNCIL.nucleus;
  addUnit(world, {
    kind: "darkNucleus", name: "Dark Nucleus", level: n.level, pos: at, facing: keleseth.facing, z: ground(at.x, at.y, COUNCIL.z) ?? COUNCIL.z, combatReach: n.combatReach,
    runSpeed: n.runSpeed, maxHp: n.health, summoner: keleseth.id, ai: { script: "council", decayAt: world.time + 3000, resistAt: world.time, goneAt: world.time + 75000 } as unknown as Unit["ai"],
  });
}

/**
 * 71719 or 72041 before the cast: the ball beside him, and at once whom it will go after: anyone on his list 10 yd and more away, else anyone
 * (JustSummoned, l.589-602; SelectTarget with -10). After the cast it flies (l.1395-1436).
 */
function summonBall(world: World, taldaram: Unit, inferno: boolean): void {
  const b = COUNCIL.ball;
  const ball = addUnit(world, {
    kind: inferno ? "infernoBall" : "flameBall", name: inferno ? "Ball of Inferno Flame" : "Ball of Flame", level: b.level, pos: offset(taldaram.pos, taldaram.facing, 2), facing: taldaram.facing,
    // 5 yd over the floor (NearTeleportTo in its constructor, l.1274); from there it flies down to its prey (SetCanFly, l.1335).
    z: (taldaram.z ?? COUNCIL.z) + b.above, combatReach: b.combatReach, runSpeed: b.runSpeed, maxHp: b.health, summoner: taldaram.id, ai: { script: "council", goneAt: world.time + 60000 } as unknown as Unit["ai"],
  });
  ball.fly = true;
  addAura(world, ball, S.sphereSpawn, 1000, ball); // creature_template_addon: a spark at first
  const far = players(world).filter((p) => taldaram.threat[p.id] !== undefined && dist(p.pos, taldaram.pos) >= 10 + p.combatReach + taldaram.combatReach);
  const prey = far.length ? pick(world.rng, far) : randomTarget(world, taldaram);
  if (prey) part(ball).prey = prey.id;
  if (inferno) for (let i = 0; i < b.stacks; i++) addStack(world, ball, S.infernoStacks, Infinity, ball, b.stacks);
}

function execute(world: World, unit: Unit, event: number): void {
  const t = world.time, rng = world.rng, boss = valanar(world)!, strong = empowered(world) === unit.kind;
  const timers = part(unit).timers!;
  switch (event) {
    case EVENT_INVOCATION:
      invocation(world, boss);
      schedule(timers, rng, t, EVENT_INVOCATION, 46000);
      break;
    case EVENT_BERSERK: // l.1046-1049, and each prince's own at the same moment
      for (const kind of PRINCES) { const p = prince(world, kind)!; addAura(world, p, S.berserk, Infinity, p); }
      emit(world, { e: "say", unit: boss.id, text: COUNCIL.texts.boss.berserk });
      break;
    case EVENT_KINETIC_BOMB: { // l.1050-1057
      const target = randomTarget(world, unit);
      if (target) { startCast(world, unit, S.kineticBombTarget, 1500, target.id); emit(world, { e: "say", unit: unit.id, text: COUNCIL.texts.boss.special }); }
      schedule(timers, rng, t, EVENT_KINETIC_BOMB, is25(world) ? 20500 : 30500);
      break;
    }
    case EVENT_SHOCK_VORTEX: // l.1058-1071
      if (strong) {
        startCast(world, unit, S.empoweredShockVortex, isHeroic(world) ? 4000 : 4500, null);
        emit(world, { e: "say", unit: unit.id, text: COUNCIL.texts.boss.vortex });
        schedule(timers, rng, t, EVENT_SHOCK_VORTEX, 30000);
      } else {
        const target = randomTarget(world, unit);
        if (target) startCast(world, unit, S.shockVortex, 1500, target.id);
        schedule(timers, rng, t, EVENT_SHOCK_VORTEX, 18000, 23000);
      }
      break;
    case EVENT_SHADOW_RESONANCE: // l.456-460
      emit(world, { e: "say", unit: unit.id, text: COUNCIL.texts.keleseth.special });
      emit(world, { e: "spell", unit: unit.id, spell: S.shadowResonance, target: null });
      summonNucleus(world, unit);
      schedule(timers, rng, t, EVENT_SHADOW_RESONANCE, 10000, 15000);
      break;
    case EVENT_SPARKS: { // l.692-695
      const target = unit.target === null ? undefined : world.units[unit.target];
      if (target?.alive) sparks(world, boss, unit, target);
      if (risingGods(world)) schedule(timers, rng, t, EVENT_SPARKS, RISING_GODS.sparks[0], RISING_GODS.sparks[1]);
      else schedule(timers, rng, t, EVENT_SPARKS, 15000, 25000);
      break;
    }
    case EVENT_FLAME: // l.696-708
      summonBall(world, unit, strong);
      startCast(world, unit, strong ? S.conjureEmpoweredFlame : S.conjureFlame, 3000, null);
      emit(world, { e: "say", unit: unit.id, text: strong ? COUNCIL.texts.taldaram.flame : COUNCIL.texts.taldaram.special });
      if (strong) schedule(timers, rng, t, EVENT_FLAME, 15000);
      else schedule(timers, rng, t, EVENT_FLAME, 20000, 25000);
      break;
  }
}

/** Glittering Sparks: everyone in the cone towards his victim. */
function sparks(world: World, boss: Unit, taldaram: Unit, target: Unit): void {
  const ai = council(boss), facing = angleTo(taldaram.pos, target.pos), ms = isHeroic(world) ? 10000 : 8000;
  emit(world, { e: "spell", unit: taldaram.id, spell: S.glitteringSparks, target: target.id });
  for (const p of players(world)) {
    if (p !== target && Math.abs(Math.atan2(Math.sin(angleTo(taldaram.pos, p.pos) - facing), Math.cos(angleTo(taldaram.pos, p.pos) - facing))) > COUNCIL.sparks.half) continue;
    addAura(world, p, S.glitteringSparksHit, ms, taldaram);
    p.auras.find((a) => a.spell === S.glitteringSparksHit)!.speed = isHeroic(world) ? -40 : -20; // 71807 and 72796, 72797 and 72798
    ai.sparks = ai.sparks.filter((d) => d.target !== p.id);
    ai.sparks.push({ target: p.id, next: world.time + 2000, left: ms / 2000 });
  }
}

function finishCast(world: World, unit: Unit, spell: number, targetId: number | null): void {
  const boss = valanar(world)!, ai = council(boss), target = targetId === null ? undefined : world.units[targetId];
  const hits = (at: Vec, radius: number, id: number, amount: () => number, but?: Unit) => {
    for (const p of players(world)) if (p !== but && dist(p.pos, at) <= radius) { dealDamage(world, unit, p, id, amount()); if (p.alive) throwFrom(world, p, at, 17.5, 10); }
  };
  if (spell === S.shadowLance || spell === S.empoweredShadowLance) {
    if (target?.alive) dealDamage(world, unit, target, spell, shaded(target, roll(world, spell === S.shadowLance ? "shadowLance" : "empoweredShadowLance")));
  } else if (spell === S.kineticBombTarget && target) {
    // spell_valanar_kinetic_bomb_summon: 6 yd from the player towards him.
    const b = COUNCIL.bomb, pos = offset(target.pos, angleTo(target.pos, unit.pos), 6);
    const floor = ground(pos.x, pos.y, COUNCIL.z) ?? target.z ?? COUNCIL.z;
    const bomb = addUnit(world, { kind: "kineticBomb", name: "Kinetic Bomb", level: b.level, pos, facing: 0, z: floor + b.start, combatReach: b.combatReach, runSpeed: 0,
      maxHp: b.health, summoner: unit.id, ai: { script: "council", height: b.start, floor, goneAt: world.time + b.life, tickAt: world.time + 1500 } as unknown as Unit["ai"] });
    bomb.fly = true;
    emit(world, { e: "move", unit: bomb.id, to: { ...pos }, z: floor, speed: b.fall });
  } else if (spell === S.shockVortex && target) {
    const v = COUNCIL.vortex;
    ai.vortices.push({ id: 1_000_000 + ai.thrown++, x: target.pos.x, y: target.pos.y, next: world.time + v.arms + v.every, until: world.time + v.life });
  } else if (spell === S.empoweredShockVortex) {
    const near = players(world).filter((p) => dist(p.pos, unit.pos) <= COUNCIL.empoweredVortex.near);
    const places = near.map((p) => ({ p, at: { ...p.pos } }));
    for (const p of near) dealDamage(world, unit, p, S.empoweredShockVortex, roll(world, "empoweredVortex"));
    // 72039's effect 1 has each of them cast 72038 (SPELL_EFFECT_FORCE_CAST).
    for (const { p } of places) emit(world, { e: "spell", unit: p.id, spell: S.empoweredShockVortexHit, target: null });
    for (const { p, at } of places) hits(at, COUNCIL.empoweredVortex.radius, S.empoweredShockVortexHit, () => roll(world, "empoweredVortexHit"), p);
  } else if (spell === S.conjureFlame || spell === S.conjureEmpoweredFlame) {
    // ACTION_FLAME_BALL_CHASE to every ball that is not yet after somebody.
    for (const ball of inWorld(world).filter((u) => (u.kind === "flameBall" || u.kind === "infernoBall") && u.alive && part(u).flareAt === undefined)) {
      // Its player gone meanwhile: any other (DoAction, l.1317-1326).
      const named = world.units[part(ball).prey ?? -1], prey = named?.alive ? named : randomTarget(world, unit);
      if (!prey) { despawn(world, ball); continue; }
      part(ball).prey = prey.id;
      part(ball).flareAt = world.time + 200;
      ball.target = prey.id;
      emit(world, { e: "target", unit: ball.id, target: prey.id });
    }
  }
}

/**
 * Shadow Prison (l.1453-1495): who moves as the aura looks is hurt, 350 and 500 for every stack, the new one too (OnHit comes after the
 * aura: the first hit of the logs is 850 before resists). In the logs its source is Keleseth; AzerothCore's is the player himself, whose
 * modifiers it ignores (SPELL_ATTR3_IGNORE_CASTER_MODIFIERS).
 */
function prison(world: World, boss: Unit): void {
  const ai = council(boss), keleseth = prince(world, "keleseth")!;
  if (!isHeroic(world) || world.time < ai.prisonAt) return;
  ai.prisonAt += 1000;
  for (const p of players(world)) {
    if (!hasAura(p, S.shadowPrison)) addAura(world, p, S.shadowPrison, Infinity, boss); // raised in the fight
    if (!isMoving(p)) continue; // the aura looks whether he moves at that moment (l.1549)
    addStack(world, p, S.shadowPrisonDamage, 10000, keleseth, 99);
    dealDamage(world, keleseth, p, S.shadowPrisonDamage, 350 + 500 * stacksOf(p, S.shadowPrisonDamage));
  }
}

function hazards(world: World, boss: Unit): void {
  const ai = council(boss), t = world.time;
  prison(world, boss);
  for (const v of ai.vortices) while (t >= v.next && v.next <= v.until) {
    v.next += COUNCIL.vortex.every;
    emit(world, { e: "spell", unit: boss.id, spell: S.shockVortexHit, target: null, from: { x: v.x, y: v.y } }); // the vortex casts it (71945)
    for (const p of players(world)) if (dist(p.pos, v) <= COUNCIL.vortex.radius) {
      dealDamage(world, boss, p, S.shockVortexHit, roll(world, "shockVortex"));
      if (p.alive) throwFrom(world, p, v, 35, 10);
    }
  }
  ai.vortices = ai.vortices.filter((v) => t < v.until);
  const taldaram = prince(world, "taldaram")!;
  for (const dot of ai.sparks) {
    if (t < dot.next) continue;
    const p = world.units[dot.target]!;
    dot.next += 2000;
    dot.left--;
    if (!p.alive || !hasAura(p, S.glitteringSparksHit) && dot.left > 0) { dot.left = 0; continue; }
    dealDamage(world, taldaram, p, S.glitteringSparksHit, risingGods(world) && isHeroic(world) ? range(world.rng, RISING_GODS.heroicSparks[0], RISING_GODS.heroicSparks[1]) : roll(world, "sparks"), { tick: true });
  }
  ai.sparks = ai.sparks.filter((d) => d.left > 0 && world.units[d.target]!.alive);
  for (const unit of inWorld(world)) if (unit.alive && unit.ai.script === "council") {
    if (unit.kind === "darkNucleus") nucleus(world, unit);
    else if (unit.kind === "flameBall" || unit.kind === "infernoBall") ball(world, unit);
    else if (unit.kind === "kineticBomb") bomb(world, unit);
  }
  // 71822 on each player: one of every nucleus that is on him and near.
  for (const p of players(world)) {
    const held = inWorld(world).filter((u) => u.kind === "darkNucleus" && u.alive && u.target === p.id && dist(u.pos, p.pos) <= COUNCIL.nucleus.near + u.combatReach + p.combatReach).length;
    if (held === stacksOf(p, S.nucleusResist)) continue;
    removeAura(world, p, S.nucleusResist);
    for (let i = 0; i < held; i++) addStack(world, p, S.nucleusResist, Infinity, prince(world, "keleseth")!, 20);
  }
}

/** npc_dark_nucleus (l.1185-1260): it follows who hit it last and shields him; it fades by itself. */
function nucleus(world: World, unit: Unit): void {
  const ai = part(unit), t = world.time;
  if (t >= ai.goneAt!) { despawn(world, unit); return; }
  if (t >= ai.decayAt!) {
    ai.decayAt! += 3000;
    unit.hp -= COUNCIL.nucleus.decay;
    if (unit.hp <= 0) { kill(world, unit, unit); return; }
  }
  // REACT_DEFENSIVE (Reset, l.1198): it goes for nobody by itself, only for who hits it (damageTaken); in Rising Gods' kills nearly all of them
  // are the tank's. Its prey dead, it stays where it is.
  if (unit.target === null || !world.units[unit.target]?.alive) {
    if (unit.target !== null) { unit.threat = []; prey(world, unit, null); }
    stopMoving(world, unit);
    return;
  }
  const target = world.units[unit.target!]!;
  chase(unit, target);
  if (t >= ai.resistAt!) {
    ai.resistAt = t + 3000;
    if (dist(unit.pos, target.pos) <= COUNCIL.nucleus.near + unit.combatReach + target.combatReach) dealDamage(world, unit, target, S.nucleusResist, 1000, { tick: true });
  }
}
function prey(world: World, unit: Unit, id: number | null): void {
  if (unit.target === id) return;
  unit.target = id;
  emit(world, { e: "target", unit: unit.id, target: id });
}

/** npc_ball_of_flame (l.1340-1460): it flies after its prey and bursts at him; the inferno burns who is near and
 * shrinks with each it burns: everybody within 10 yd in AzerothCore (71708: 22 with 15), one of them at a time in Rising Gods' twelve kills. */
function ball(world: World, unit: Unit): void {
  const ai = part(unit), t = world.time, d = COUNCIL.ball;
  if (ai.flareAt === undefined) { if (t >= ai.goneAt!) despawn(world, unit); return; }
  const target = world.units[ai.prey!]!;
  if (!target.alive || t >= ai.goneAt!) { despawn(world, unit); return; }
  if (unit.kind === "infernoBall") while (t >= ai.flareAt!) {
    ai.flareAt! += 200;
    const near = players(world).filter((p) => dist(p.pos, unit.pos) <= d.flare);
    for (const p of risingGods(world) && near.length ? [near[Math.floor(roll01(world.rng) * near.length)]!] : near) {
      // 71709's tick casts 71708: a small flame flies to him (Speed 20).
      emit(world, { e: "spell", unit: unit.id, spell: S.empoweredFlare, target: p.id });
      dealDamage(world, unit, p, S.empoweredFlare, roll(world, "flare"));
      const left = stacksOf(unit, S.infernoStacks) - 1;
      const aura = unit.auras.find((a) => a.spell === S.infernoStacks);
      if (aura && left > 0) aura.stacks = left; else if (aura) removeAura(world, unit, S.infernoStacks);
    }
  }
  if (!target.alive) return;
  chase(unit, target);
  // MovementInform(CHASE_MOTION_TYPE) as its flight ends (l.1289-1302; TargetedMovementGenerator.cpp l.300-311): that may be a little short of a
  // prey who still ran, and it does not set off again for him within melee range.
  if (unit.move.kind !== "chase" || unit.move.moving || dist(unit.pos, target.pos) > meleeRange(unit, target)) return;
  const stacks = stacksOf(unit, S.infernoStacks), at = { ...unit.pos };
  emit(world, { e: "spell", unit: unit.id, spell: S.flames, target: null });
  emit(world, { e: "spell", unit: unit.id, spell: S.ballBursts, target: unit.id });
  for (const p of players(world)) if (dist(p.pos, at) <= d.flames) dealDamage(world, unit, p, S.flames, roll(world, "flames") + 3520 * stacks);
  despawn(world, unit);
}

/** npc_kinetic_bomb (l.1475-1540) and 72080's look at the floor every 1.5 s. */
function bomb(world: World, unit: Unit): void {
  const ai = part(unit), t = world.time, b = COUNCIL.bomb;
  if (t >= ai.goneAt!) { despawn(world, unit); return; }
  const rising = t < (ai.risesUntil ?? 0);
  // Who keeps it up: the two nearest of the ranged as it comes down, until it is up again.
  if (ai.height! >= JUGGLE_BELOW) delete ai.keepers;
  else if (!ai.keepers || !ai.keepers.some((id) => world.units[id]!.alive)) ai.keepers = players(world).filter((p) => p.role === "ranged" || p.role === "hunter")
    .sort((x, y) => dist(x.pos, unit.pos) - dist(y.pos, unit.pos) || x.id - y.id).slice(0, KEEPERS).map((p) => p.id);
  ai.height = Math.max(0, ai.height! + (rising ? b.rise : -b.fall) * (world.step / 1000));
  unit.z = ai.floor! + ai.height;
  // MoveCharge up to 60 yd above where it was hit, and down again (l.1422, l.1441).
  if (rising !== (ai.rising ?? false)) {
    ai.rising = rising;
    emit(world, { e: "move", unit: unit.id, to: { ...unit.pos }, z: rising ? unit.z + 60 : ai.floor!, speed: rising ? b.rise : b.fall });
  }
  if (t < ai.tickAt!) return;
  ai.tickAt! += 1500;
  if (ai.height > 1) return;
  emit(world, { e: "spell", unit: unit.id, spell: S.kineticBomb, target: null });
  const boss = valanar(world)!;
  for (const p of players(world)) if (dist(p.pos, unit.pos) <= b.radius) {
    dealDamage(world, boss, p, S.kineticBomb, roll(world, "kineticBomb"));
    if (p.alive) throwFrom(world, p, unit.pos, 35, 10);
  }
  despawn(world, unit);
}

/**
 * DamageTaken: a prince without the orb takes none (the threat stays, l.366-374), a bomb none (72054 absorbs it all) but it flies up, and a
 * nucleus turns to whoever hits it directly (l.1211-1218).
 */
export function damageTaken(world: World, source: Unit, unit: Unit, amount: number, extra: { tick?: true }): number {
  if (unit.ai.script !== "council") return amount;
  if (isPrince(unit)) return unit.id === world.focus ? amount : 0;
  if (unit.kind === "kineticBomb") { part(unit).risesUntil = world.time + COUNCIL.bomb.up; return 0; }
  if (unit.kind === "flameBall" || unit.kind === "infernoBall") return 0;
  if (unit.kind === "darkNucleus" && source !== unit && source.kind === "player" && source.id !== unit.target && extra.tick !== true) {
    unit.threat = [];
    addThreat(unit, source, 500000000, ENGAGE);
    prey(world, unit, source.id);
  }
  return amount;
}

/** JustDied: one prince's death is all three's (l.301-312). */
export function died(world: World, unit: Unit): void {
  if (!isPrince(unit)) return;
  emit(world, { e: "say", unit: unit.id, text: COUNCIL.texts[unit.kind].death });
  for (const kind of PRINCES) { const p = prince(world, kind); if (p?.alive) kill(world, p, p); }
  for (const u of inWorld(world)) if (["darkNucleus", "flameBall", "infernoBall", "kineticBomb"].includes(u.kind)) despawn(world, u);
  for (const p of inWorld(world)) if (p.kind === "player") for (const spell of [S.shadowPrison, S.nucleusResist]) removeAura(world, p, spell);
}

/** The three princes' UpdateAI, one after the other. */
export const councilAI: System = (world) => {
  const boss = valanar(world);
  if (!boss?.alive) return;
  const ai = council(boss);
  if (!ai.engaged) {
    if (!world.run || world.run.counting) return;
    let by: Unit | undefined;
    for (const kind of PRINCES) {
      const p = prince(world, kind)!, attacker = victim(world, p);
      by ??= attacker !== null ? world.units[attacker]! : raidUnits(world).find((u) => u.alive && !isUnattackable(u) && dist(u.pos, p.pos) <= aggroRange(p, u));
    }
    if (!by) return;
    engage(world, boss, by);
  }
  hazards(world, boss);
  for (const kind of PRINCES) {
    const unit = prince(world, kind)!;
    if (!unit.alive) return;
    const victimId = updateVictim(world, unit, false);
    if (victimId === null) continue;
    const done = endCast(world, unit);
    if (done) finishCast(world, unit, done.spell, done.target);
    if (!unit.cast) {
      const event = due(part(unit).timers!, world.time);
      if (event !== null) execute(world, unit, event);
    }
    if (unit.cast) continue;
    const target = world.units[victimId]!;
    if (!target.alive) continue;
    const berserk = hasAura(unit, S.berserk);
    if (kind === "keleseth") { // AttackStartCaster(who, 10) and DoSpellAttackIfReady
      chase(unit, target, undefined, 10);
      if (world.time < unit.swingAt || dist(unit.pos, target.pos) > 30 + unit.combatReach + target.combatReach) continue;
      unit.swingAt = world.time + COUNCIL.attackTime / (berserk ? 2.5 : 1);
      startCast(world, unit, empowered(world) === "keleseth" ? S.empoweredShadowLance : S.shadowLance, 1500, target.id);
      continue;
    }
    if (melee(world, unit, target, COUNCIL.attackTime / (berserk ? 2.5 : 1)) && target.alive) strikeHit(world, unit, target, (berserk ? 6 : 1) * rollWeapon(world.rng, {
      base: COUNCIL.weapon.base, attackPower: creatureAttackPower(unit, COUNCIL.weapon.attackPower), damageModifier: meleeModifier(world, "council", COUNCIL.damageModifier), attackTime: COUNCIL.attackTime,
    }));
  }
};

// ---- What players see and the plan reads ----

/** The vortices from the moment they appear. */
export function burning(world: World): Zone[] {
  const boss = valanar(world);
  return boss ? council(boss).vortices.map((v) => ({ id: v.id, pos: { x: v.x, y: v.y }, facing: 0, radius: COUNCIL.vortex.radius, spell: S.shockVortexHit })) : [];
}
/** Taldaram's side towards his victim, where the sparks fly; free to run through while the raid spreads out for the empowered vortex, which hits far harder [I]. */
export function sparkFront(world: World): Front[] {
  if (vortexIn(world) < 6) return [];
  const t = prince(world, "taldaram");
  const target = t?.alive && t.target !== null ? world.units[t.target] : undefined;
  return t && target ? [{ id: t.id, victim: target.id, pos: t.pos, facing: angleTo(t.pos, target.pos), half: COUNCIL.sparks.half, range: COUNCIL.sparks.range }] : [];
}
/** The balls in the air and whom each is after. */
export const ballPursuits = (world: World): Pursuit[] => inWorld(world).filter((u) => (u.kind === "flameBall" || u.kind === "infernoBall") && u.alive && part(u).prey !== undefined)
  .map((u) => ({ key: u.id, source: u.id, target: part(u).prey! }));
export const marks = (world: World): Mark[] => burning(world).map((z) => ({ kind: "zone", id: z.id, x: z.pos.x, y: z.pos.y, radius: z.radius, spell: z.spell }));

/** How high a bomb hangs above the floor (yd). */
export const heightOf = (unit: Unit): number => part(unit).height ?? 0;
/** The lowest bomb's height; none: far up. */
export const lowestBomb = (world: World): number => Math.min(99, ...inWorld(world).filter((u) => u.kind === "kineticBomb" && u.alive).map(heightOf));
/** Below this the raid hits a bomb, 6 s before the floor, and this many of the ranged at a time [I]. */
const JUGGLE_BELOW = 12, KEEPERS = 2;
/**
 * What a bot leaves alone: the balls, a bomb high up, a nucleus that is on the tank already or is the tank's to take, and, for who is no tank, a
 * prince without the Blood Orb, who takes no damage.
 */
export function harmless(unit: Unit, target: Unit): boolean {
  if (isPrince(target)) return unit.role !== "tank" && !hasAura(target, INVOCATION[target.kind]);
  if (target.kind === "flameBall" || target.kind === "infernoBall") return true;
  if (target.kind === "kineticBomb") return !part(target).keepers?.includes(unit.id);
  if (target.kind === "darkNucleus") return unit.role !== "tank" || target.target === unit.id;
  return false;
}
/** The nuclei on the one Keleseth is after. */
export function nucleiOnTank(world: World): number {
  const k = prince(world, "keleseth"), target = k?.target === null || k?.target === undefined ? undefined : world.units[k.target];
  return target ? stacksOf(target, S.nucleusResist) : 0;
}
/** Seconds to the next empowered Shock Vortex: 0 while it is cast, 99 when none is due. */
export function vortexIn(world: World): number {
  const boss = valanar(world);
  if (!boss?.alive || !council(boss).engaged) return 99;
  if (boss.cast?.spell === S.empoweredShockVortex) return 0;
  const left = timeUntil(council(boss).timers, world.time, EVENT_SHOCK_VORTEX);
  return empowered(world) === "boss" && left !== null ? left / 1000 : 99;
}

/** Each dark nucleus's channel at the player it follows (71822, without an end), while it is near enough to shield him. */
export const links = (world: World): Link[] => inWorld(world).filter((u) => u.kind === "darkNucleus" && u.alive && u.target !== null && world.units[u.target]?.alive
  && dist(u.pos, world.units[u.target]!.pos) <= COUNCIL.nucleus.near + u.combatReach + world.units[u.target]!.combatReach)
  .map((u) => ({ from: u.id, to: [u.target!], spell: S.nucleusResist, kit: "channel" }));
