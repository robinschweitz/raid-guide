// Professor Putricide, ported from AzerothCore's script
// (.pb-build/src/server/scripts/Northrend/IcecrownCitadel/boss_professor_putricide.cpp, "l." below) with the
// spell data from Spell.dbc and SpellDifficulty.dbc. His slime puddles and gas bombs are places on the floor here, not units. The Mutated
// Abomination is driven by a bot tank (abominationAI, below) or by the human with its own bar (drive, below). Figures marked [I] are inferred.

import { addUnit, despawn, emit, inWorld, type System } from "../../world.ts";
import type { Aura, Unit, World } from "../../types.ts";
import { is25, isHeroic } from "../../types.ts";
import { cancel, due, schedule, type Timer } from "../../timers.ts";
import { pick, range, shuffle } from "../../rng.ts";
import { angleTo, dist, offset, type Vec } from "../../geometry.ts";
import { shouldBeSuppressed, addAura, addStack, addThreat, applyDamage, ENGAGE, aggroRange, dealDamage, hasAura, isUnattackable, removeAura, stacksOf, strikeHit, victim } from "../../combat.ts";
import { creatureAttackPower, endCast, melee, rollWeapon, startCast, updateVictim } from "../../creature.ts";
import { movePoint, stopMoving, throwFrom } from "../../movement.ts";
import { zoneUnits } from "../../pet.ts";
import { holdsControl } from "../../spells/mods.ts";
import type { DriveDef, Link, Pursuit, UseDef, Zone } from "../../boss.ts";
import { ground } from "./ground.ts";
import { meleeModifier } from "../risingGodsMelee.ts";

export const PUTRICIDE = {
  entry: 36678, oozeEntry: 37697, cloudEntry: 37562, abominationEntry: 37672,
  level: 83,
  /** creature_model_info 30881: CombatReach 7.8. */
  combatReach: 7.8,
  /** creature_classlevelstats level 83 class 1 basehp2 13945 × HealthModifier: 36678 700, 38431 3000, 38585 980, 38586 3600. */
  health: { "10n": 13945 * 700, "25n": 13945 * 3000, "10h": 13945 * 980, "25h": 13945 * 3600 },
  /** 7 yd/s × speed_run 1.71429. */
  runSpeed: 7 * 1.71429,
  attackTime: 1500,
  weapon: { base: 177.074, attackPower: 805 },
  damageModifier: { "10n": 87, "25n": 176.4, "10h": 118, "25h": 243.4 },
  /** His table (tablePos, l.111), where he waits for the raid and drinks between the phases. */
  home: { x: 4356.19, y: 3262.9 } as Vec,
  z: 389.48,
  facing: 1.48353,
  /** MoveCharge to the table (l.496, l.733). */
  tableSpeed: 15,
  /**
   * Volatile Ooze 37697 and Gas Cloud 37562: level 82, exp 0 (basehp0 5647, damage_base 48.5709) × 70, 280, 80, 350; models 30491 and
   * 30707. Their immunities row −362 has NO_TAUNT and knockback; Regurgitated Ooze's slow has no snare mechanic (Spell.dbc) and holds.
   */
  summonHealth: { "10n": 5647 * 70, "25n": 5647 * 280, "10h": 5647 * 80, "25h": 5647 * 350 },
  ooze: { combatReach: 2, runSpeed: 7 * 1.28571, at: { x: 4380.43, y: 3206.55 } as Vec },
  cloud: { combatReach: 2.7, runSpeed: 7 * 1.15, at: { x: 4335, y: 3206.75 } as Vec },
  summonWeapon: { base: 48.5709, attackPower: 782 },
  /** Mutated Abomination 37672 (25 players 38285): level 80 class 4 (basehp2 12600 × 50), speed_run 2.28, model 31008 (no reach: 1.5 [I]). */
  abomination: {
    combatReach: 1.5, runSpeed: 7 * 2.28, attackTime: 2000, health: 12600 * 50, weapon: { base: 164.924, attackPower: 642 },
    /** creature_template 37672 and its difficulty entries, as db_world update 2026_08_22_01 has them. */
    damageModifier: { "10n": 17, "25n": 30, "10h": 23, "25h": 42 },
  },
  /**
   * "Drink Me!" 201584, the table of potions (gameobject 150311 at 4356.6/3269.24, turned by −90°; its display 9188's box in
   * GameObjectDisplayInfo.dbc): a click counts within INTERACTION_DISTANCE of the box (GameObject::IsAtInteractDistance, l.3070–3090). Its
   * spell 70308 runs 5 s (Spell.dbc) or until its bearer clicks it off, as five of nine players did in the logs, after 0.8–1.5 s (median
   * `clickedOff`). `stand` is before its near edge, on the side of the off tank's place in the countdown [I].
   */
  potions: { x: [4349.51, 4363.39], y: [3266.53, 3271.89], reach: 5.5, stand: { x: 4359, y: 3265 } as Vec, takes: 5000, clickedOff: 1100 },
  spells: {
    slimePuddle: 70341,          // a flask at two players' places: a Growing Ooze Puddle
    slimePuddleHit: 70346,       // every second within 2.5 yd × its size
    unstableExperiment: 70351,   // 2.5 s cast: 5 s later the green or the orange ooze
    adhesive: 70447,             // the green ooze's 3 s cast: roots its victim, damage every second until it is there
    eruption: 70492,             // then: shared by everyone within 10 yd, who are thrown away
    bloat: 70672,                // the orange cloud's 3 s cast: ten stacks, one less every 2 s
    expungedGas: 70701,          // what is left of them as it reaches him, on the whole raid
    malleableGoo: 70852,         // phase 2: a slow missile at a player's place
    malleableGooHit: 70853,      // 5 yd around it
    gasBombThrow: 71273,         // each flask
    gasBomb: 71255,              // phase 2: two bombs at his feet
    gasBombHit: 71278,           // every second within 3 yd of one
    gasBombBlast: 71279,         // after 10 s, 10 yd
    unboundPlague: 70911,        // heroic: rises by a quarter every second, passes on within 3 yd
    plagueSickness: 70953,       // on who had it: +250 % of its damage
    tearGas: 71617,              // normal, 2.5 s cast as a phase ends
    tearGasAura: 71615,          // 20 s of stun
    createConcoction: 71621,     // at the table, before phase 2
    guzzlePotions: 71893,        // at the table, before phase 3
    mutatedStrength: 71603,      // phase 3: +50 % damage and attack speed
    mutatedLook: 71604,          // its linked look: the Mutated Professor Putricide 38216
    mutatedPlague: 72451,        // phase 3, on his victim: raid damage × 2.5 a stack
    mutatedPlagueHit: 72454,     // its tick on everyone
    oozeVariable: 74118,         // 25 heroic, as a phase ends: half the raid can only hurt the ooze …
    gasVariable: 74119,          // … the other half only the cloud
    drinkMe: 70308,              // his table's potion; as it ends 70311 (spell_putricide_mutation_init_aura, l.1400–1417)
    transformation: 70311,       // the driver of the abomination
    abominationHit: 70402,       // every 2 s on everyone but him
    eatOoze: 70360,
    regurgitatedOoze: 70539,     // −50 % speed for 20 s
    mutatedSlash: 70542,
    berserk: 47008,
  },
  /** creature_text groups (ScriptTexts l.24–47). */
  texts: { aggro: 4, emoteExperiment: 5, heroicTransition: 6, transform1: 7, transform2: 8, emoteGoo: 9, emoteBomb: 10, kill: 11, berserk: 12, death: 13 },
  /** The Tear Gas Target Stalker 38317 (creature.sql), at which the bottle flies (conditions of 71617). */
  gasAt: { x: 4356.64, y: 3211.78, z: 389.483 },
  eruptionRadius: 10, gooRadius: 5, bombGasRadius: 3, bombRadius: 10, plagueRadius: 3, puddleRadius: 2.5,
  /** Eat Ooze: a puddle within 15 yd, 4 stacks and 4 energy a bite; Regurgitated Ooze costs 45 and reaches 50 yd. */
  eat: { range: 15, stacks: 4, energy: 4 }, slow: { energy: 45, range: 50 },
} as const;

const S = PUTRICIDE.spells;

// His events (l.86–100).
export const EVENT_BERSERK = 1, EVENT_SLIME_PUDDLE = 2, EVENT_UNSTABLE_EXPERIMENT = 3, EVENT_UNBOUND_PLAGUE = 8, EVENT_MALLEABLE_GOO = 9, EVENT_CHOKING_GAS_BOMB = 10,
  EVENT_MUTATED_PLAGUE = 11;
const ABILITIES = [EVENT_SLIME_PUDDLE, EVENT_UNSTABLE_EXPERIMENT, EVENT_UNBOUND_PLAGUE, EVENT_MALLEABLE_GOO, EVENT_CHOKING_GAS_BOMB, EVENT_MUTATED_PLAGUE];

/**
 * Rising Gods (World.profile "rising-gods"), from 12 kills on uwu-logs (tests/fixtures/uwu/professor-putricide, three of each mode). There
 * every timer starts anew as a phase ends (AzerothCore delays what is left by 24 s, heroic 49 s), so in ms from that moment:
 * - Slime Puddles after 56 s (normal 30 s before phase 2, 41 s before phase 3), then every 35 s in phase 2 and every 20 s in phase 3;
 * - the next Unstable Experiment of phase 2 after about 43 s in normal, 70 s in heroic, then every 36 s or so;
 * - Unbound Plague after about 108 s;
 * - Mutated Plague first after 23.5 s, in heroic 36.5 s, then every 10–11.5 s.
 * Goo and bombs leave no trace unless they hit; theirs are AzerothCore's.
 */
export const RISING_GODS = {
  puddleAfter: { heroic: 56000, normal2: 30000, normal3: 41000 }, puddle: { 1: 35000, 2: 35000, 3: 20000 },
  experimentAfter: { heroic: 70000, normal: 43000 }, experiment: [35000, 37500],
  plagueAfter: 108000,
  mutatedPlagueAfter: { heroic: 36500, normal: 23500 }, mutatedPlague: [10000, 11500],
} as const;

/** The spells' rolls by difficulty (Spell.dbc base points and dice of each SpellDifficulty.dbc variant). The stream names the 10-normal ids. */
export const ROLLS = {
  puddle: { "10n": [4388, 4612], "25n": [5363, 5637], "10h": [5363, 5637], "25h": [6825, 7175] },
  adhesive: { "10n": [4388, 4612], "25n": [6338, 6662], "10h": [6338, 6662], "25h": [7313, 7687] },
  eruption: { "10n": [68250, 71750], "25n": [165750, 174250], "10h": [97500, 102500], "25h": [243750, 256250] },
  bloat: { "10n": [1250, 1250], "25n": [1500, 1500], "10h": [1500, 1500], "25h": [2000, 2000] },
  // Rising Gods' Expunged Gas a stack: 1250 in 10-player and 1500 in 25-player fights (the 10H log's 26 250 before resistance on three players
  // at six stacks is 1250 × 21), where AzerothCore takes the bloat's own amount.
  gasStack: { "10n": [1250, 1250], "25n": [1500, 1500], "10h": [1250, 1250], "25h": [1500, 1500] },
  goo: { "10n": [14625, 15375], "25n": [19500, 20500], "10h": [19500, 20500], "25h": [23400, 24600] },
  bombGas: { "10n": [5363, 5637], "25n": [6338, 6662], "10h": [6338, 6662], "25h": [6825, 7175] },
  bombBlast: { "10n": [15600, 16400], "25n": [19500, 20500], "10h": [19500, 20500], "25h": [29250, 30750] },
  plague: { "10n": [200, 200], "25n": [200, 200], "10h": [200, 200], "25h": [800, 800] },
  mutatedPlague: { "10n": [75, 75], "25n": [120, 120], "10h": [75, 75], "25h": [250, 250] },
  abomination: { "10n": [1950, 2050], "25n": [2925, 3075], "10h": [2925, 3075], "25h": [4388, 4612] },
  regurgitated: { "10n": [6338, 6662], "25n": [8288, 8712], "10h": [8288, 8712], "25h": [9263, 9737] },
} as const satisfies Record<string, Record<World["difficulty"], readonly [number, number]>>;
/** Mutated Plague's heal at him a stack, as it ends (spell_putricide_mutated_plague_aura's OnRemove, l.1261–1273). */
const PLAGUE_HEAL = { "10n": 300000, "25n": 1700000, "10h": 500000, "25h": 2100000 } as const;

/**
 * Rising Gods' heroic rolls where they are not the DBC's: the hits before resistance and absorbs in six kills, of players no class talent
 * protects (the mages'; the others' are 3 % lower throughout, Renewed Hope's or Blessing of Sanctuary's). The abomination's pulse: 10H
 * 3104–3245, 25H 3409–3621; a puddle: 10H 6921–7177, 25H 8545–8857. The normal modes' and the other spells' are the table's.
 */
const RISING_GODS_ROLLS: Partial<Record<keyof typeof ROLLS, Partial<Record<World["difficulty"], readonly [number, number]>>>> = {
  abomination: { "10h": [3104, 3245], "25h": [3414, 3620] },
  puddle: { "10h": [6825, 7175], "25h": [8531, 8969] },
};

function roll(world: World, spell: keyof typeof ROLLS): number {
  const [low, high] = (risingGods(world) ? RISING_GODS_ROLLS[spell]?.[world.difficulty] : undefined) ?? ROLLS[spell][world.difficulty];
  return range(world.rng, low, high);
}

interface Puddle { id: number; x: number; y: number; from: number; next: number; grows: number; stacks: number }
interface HisState {
  script: "putricide";
  engaged: boolean;
  timers: Timer[];
  phase: 1 | 2 | 3;
  /** Between two phases: what comes next and when (l.700–757, l.543–597); null: he fights. */
  change: { step: "tearGas" | "walk" | "table" | "drink" | "transform"; at: number } | null;
  /** When the last change began. */
  changedAt: number | null;
  /** The stalker of the next experiment (_experimentState): 0 green, 1 orange; and those under way. */
  experiment: 0 | 1;
  brewing: { kind: "volatileOoze" | "gasCloud"; at: number }[];
  puddles: Puddle[];
  goos: { id: number; x: number; y: number; at: number }[];
  bombs: { id: number; x: number; y: number; from: number; next: number; at: number }[];
  /** Unbound Plague: its holder, the ticks he had, when it ends. */
  plague: { target: number; ticks: number; next: number; search: number; searches: number; until: number } | null;
  /** Who can not get the plague back yet (70955, 5 s). */
  plagueSafe: Record<number, number>;
  /** Mutated Plague's next tick. */
  plagueTick: number | null;
  /** The abomination's driver is on his way to the table, in it, or it is over. */
  driver: number | null;
  /** When the driver drank; null: not yet, or it is over. */
  drankAt: number | null;
  nextPulse: number;
  drivenOnce: boolean;
  thrown: number;
}
interface OozeState { script: "volatileOoze" | "gasCloud"; timers: Timer[]; pickAt: number | null; prey: number | null; next: number; search: number; spat: number }
/**
 * `ready`: when the bot at the controls acts again. For a human driver: `used` when each spell is ready again, `slimed` until when Eat Ooze's
 * CasterAuraSpell holds, `victim` whom it swings at, `spat` the next tick of Regurgitated Ooze on the professor.
 */
interface AbominationState { script: "abomination"; timers: Timer[]; ready: number; nextSwing: number; used: Record<number, number>; slimed: number; victim: number | null; spat: number }

const his = (boss: Unit): HisState => boss.ai as unknown as HisState;
const oozeOf = (ooze: Unit): OozeState => ooze.ai as unknown as OozeState;
const risingGods = (world: World): boolean => world.profile === "rising-gods";
const him = (world: World): Unit | undefined => inWorld(world).find((u) => u.kind === "boss" && u.ai.script === "putricide");
/** Whom his spells can reach: the living, attackable players but the one inside the abomination. */
const players = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "player" && u.alive && !isUnattackable(u) && !hasAura(u, S.transformation));
const theAbomination = (world: World): Unit | undefined => inWorld(world).find((u) => u.kind === "abomination" && u.alive);

const floor = (p: Vec): number => ground(p.x, p.y, PUTRICIDE.z) ?? PUTRICIDE.z;

export function spawnPutricide(world: World, at: Vec = PUTRICIDE.home, facing: number = PUTRICIDE.facing): Unit {
  return addUnit(world, {
    kind: "boss", name: "Professor Putricide", level: PUTRICIDE.level, pos: at, z: floor(at), facing,
    combatReach: PUTRICIDE.combatReach, runSpeed: PUTRICIDE.runSpeed, maxHp: PUTRICIDE.health[world.difficulty],
    ai: {
      script: "putricide", engaged: false, timers: [], phase: 1, change: null, changedAt: null, experiment: 0, brewing: [], puddles: [], goos: [], bombs: [],
      plague: null, plagueSafe: {}, plagueTick: null, driver: null, drankAt: null, nextPulse: 0, drivenOnce: false, thrown: 0,
    },
  });
}

/** JustEngagedWith (l.299–330). */
export function engage(world: World, boss: Unit, by: Unit): void {
  const ai = his(boss);
  if (ai.engaged) return;
  ai.engaged = true;
  world.combatStart = world.time;
  addThreat(boss, by, 1, ENGAGE);
  for (const p of zoneUnits(world)) addThreat(boss, p, 0); // DoZoneInCombat
  const t = world.time, rng = world.rng;
  schedule(ai.timers, rng, t, EVENT_BERSERK, 600000);
  schedule(ai.timers, rng, t, EVENT_SLIME_PUDDLE, 10000);
  schedule(ai.timers, rng, t, EVENT_UNSTABLE_EXPERIMENT, 30000, 35000);
  if (isHeroic(world)) schedule(ai.timers, rng, t, EVENT_UNBOUND_PLAGUE, 20000);
  emit(world, { e: "combat", on: true });
  emit(world, { e: "say", unit: boss.id, text: PUTRICIDE.texts.aggro });
  boss.swingAt = t;
}

/**
 * Unstable Experiment's effect (spell_putricide_unstable_experiment, l.1003–1048): the stalkers in turn, 5 s later the ooze. Two at one stalker
 * within those 5 s, as a heroic change of phase does it: AzerothCore lets the first ooze out at once (UpdateOwner, l.1025–1029). On Rising Gods
 * the renewed aura swallows it: both 25-heroic kills that ended phase 1 after 37 s had one green ooze, where AzerothCore's timers would have
 * let a second one out in nine of ten such fights each.
 */
function experiment(world: World, boss: Unit): void {
  const ai = his(boss), kind = ai.experiment === 0 ? "volatileOoze" as const : "gasCloud" as const;
  if (risingGods(world)) ai.brewing = ai.brewing.filter((b) => b.kind !== kind);
  else for (const b of ai.brewing) if (b.kind === kind) b.at = world.time;
  ai.brewing.push({ kind, at: world.time + 5000 });
  ai.experiment = ai.experiment === 0 ? 1 : 0;
}

function execute(world: World, boss: Unit, event: number): void {
  const ai = his(boss), t = world.time, rng = world.rng, rg = risingGods(world);
  const near = (p: Unit, yards: number) => dist(p.pos, boss.pos) <= yards + boss.combatReach + p.combatReach;
  const onList = () => players(world).filter((p) => boss.threat[p.id] !== undefined);
  switch (event) {
    case EVENT_BERSERK: // l.555–558
      addAura(world, boss, S.berserk, Infinity, boss);
      emit(world, { e: "say", unit: boss.id, text: PUTRICIDE.texts.berserk });
      break;
    case EVENT_SLIME_PUDDLE: // l.559–568: 70341 (Speed 12) at two random players, where they stand now
      for (const target of shuffle(rng, onList()).slice(0, 2)) {
        emit(world, { e: "spell", unit: boss.id, spell: S.slimePuddle, target: null, at: { ...target.pos } });
        const from = t + (dist(boss.pos, target.pos) / 12) * 1000;
        // JustSummoned (l.382–385): seven Grows at once; 70345 one more every 1.5 s; 70343 its first hit a second later.
        ai.puddles.push({ id: 1_000_000 + ai.thrown++, x: target.pos.x, y: target.pos.y, from, next: from + 1000, grows: from + 1500, stacks: 7 });
      }
      schedule(ai.timers, rng, t, EVENT_SLIME_PUDDLE, rg ? RISING_GODS.puddle[ai.phase] : 35000);
      break;
    case EVENT_UNSTABLE_EXPERIMENT: // l.569–573
      emit(world, { e: "say", unit: boss.id, text: PUTRICIDE.texts.emoteExperiment });
      stopMoving(world, boss);
      startCast(world, boss, S.unstableExperiment, 2500, null);
      if (rg && ai.phase === 2) schedule(ai.timers, rng, t, EVENT_UNSTABLE_EXPERIMENT, RISING_GODS.experiment[0], RISING_GODS.experiment[1]);
      else schedule(ai.timers, rng, t, EVENT_UNSTABLE_EXPERIMENT, 35000, 40000);
      break;
    case EVENT_UNBOUND_PLAGUE: { // l.633–642: a random player within 45 yd who is not his victim
      const pool = onList().filter((p) => p.id !== boss.target && dist(p.pos, boss.pos) < 45);
      if (!pool.length) { schedule(ai.timers, rng, t, EVENT_UNBOUND_PLAGUE, 3500); break; }
      const target = pick(rng, pool);
      emit(world, { e: "spell", unit: boss.id, spell: S.unboundPlague, target: target.id });
      if (ai.plague) removeAura(world, world.units[ai.plague.target]!, S.unboundPlague);
      givePlague(world, boss, target, t + 60000);
      schedule(ai.timers, rng, t, EVENT_UNBOUND_PLAGUE, 90000);
      break;
    }
    case EVENT_MALLEABLE_GOO: { // l.643–669, MalleableGooSelector: not his victim, outside 7 yd of his hitbox; 70852 Speed 6
      const pool = onList().filter((p) => p.id !== boss.target && !near(p, 7));
      if (pool.length) emit(world, { e: "say", unit: boss.id, text: PUTRICIDE.texts.emoteGoo });
      for (const target of shuffle(rng, pool).slice(0, !is25(world) ? 1 : isHeroic(world) ? 3 : 2)) {
        emit(world, { e: "spell", unit: boss.id, spell: S.malleableGoo, target: null, at: { ...target.pos } });
        ai.goos.push({ id: 2_000_000 + ai.thrown++, x: target.pos.x, y: target.pos.y, at: t + (dist(boss.pos, target.pos) / 6) * 1000 });
      }
      schedule(ai.timers, rng, t, EVENT_MALLEABLE_GOO, 25000, 30000);
      break;
    }
    case EVENT_CHOKING_GAS_BOMB: { // l.670–674, spell_putricide_choking_gas_bomb (l.1306–1324): two of 71273 (at him), 71275 and 71276 (6 yd east and west of him), each 2 yd about
      emit(world, { e: "say", unit: boss.id, text: PUTRICIDE.texts.emoteBomb });
      emit(world, { e: "spell", unit: boss.id, spell: S.gasBomb, target: null });
      const places = [boss.pos, { x: boss.pos.x, y: boss.pos.y - 6 }, { x: boss.pos.x, y: boss.pos.y + 6 }], skip = range(rng, 0, 2);
      for (const [i, place] of places.entries()) {
        if (i === skip) continue;
        const at = offset(place, (range(rng, 0, 359) * Math.PI) / 180, range(rng, 0, 20) / 10), from = t + (dist(boss.pos, at) / 12) * 1000;
        emit(world, { e: "spell", unit: boss.id, spell: S.gasBombThrow, target: null, at: { ...at } });
        ai.bombs.push({ id: 3_000_000 + ai.thrown++, x: at.x, y: at.y, from, next: from + 1000, at: from + 10000 });
      }
      schedule(ai.timers, rng, t, EVENT_CHOKING_GAS_BOMB, 35000, 40000);
      break;
    }
    case EVENT_MUTATED_PLAGUE: { // l.675–679
      const target = boss.target === null ? null : world.units[boss.target]!;
      if (target?.alive && target.kind === "player") {
        emit(world, { e: "spell", unit: boss.id, spell: S.mutatedPlague, target: target.id });
        addStack(world, target, S.mutatedPlague, 180000, boss, 50);
        ai.plagueTick ??= t + 3000;
      }
      if (rg) schedule(ai.timers, rng, t, EVENT_MUTATED_PLAGUE, RISING_GODS.mutatedPlague[0], RISING_GODS.mutatedPlague[1]);
      else schedule(ai.timers, rng, t, EVENT_MUTATED_PLAGUE, 10000);
      break;
    }
  }
}

// ---- Between the phases ----

/** ChangePhase (l.692–757). */
function changePhase(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time, rng = world.rng, heroic = isHeroic(world), rg = risingGods(world), more = heroic ? 25000 : 0;
  ai.phase = ai.phase === 1 ? 2 : 3;
  ai.changedAt = t;
  boss.target = null;
  emit(world, { e: "target", unit: boss.id, target: null });
  stopMoving(world, boss);
  // DelayEvents(24 s, heroic 49 s) of his abilities; on Rising Gods they start anew (RISING_GODS).
  for (const timer of ai.timers) if (ABILITIES.includes(timer.id)) timer.at += 24000 + more;
  if (ai.phase === 2) {
    schedule(ai.timers, rng, t, EVENT_MALLEABLE_GOO, 25000 + more, 28000 + more);
    schedule(ai.timers, rng, t, EVENT_CHOKING_GAS_BOMB, 35000 + more, 40000 + more);
  } else {
    cancel(ai.timers, EVENT_UNSTABLE_EXPERIMENT);
    schedule(ai.timers, rng, t, EVENT_MUTATED_PLAGUE, rg ? RISING_GODS.mutatedPlagueAfter[heroic ? "heroic" : "normal"] : 10000);
  }
  if (rg) {
    cancel(ai.timers, EVENT_SLIME_PUDDLE);
    schedule(ai.timers, rng, t, EVENT_SLIME_PUDDLE, RISING_GODS.puddleAfter[heroic ? "heroic" : ai.phase === 2 ? "normal2" : "normal3"]);
    if (ai.phase === 2) { cancel(ai.timers, EVENT_UNSTABLE_EXPERIMENT); schedule(ai.timers, rng, t, EVENT_UNSTABLE_EXPERIMENT, RISING_GODS.experimentAfter[heroic ? "heroic" : "normal"]); }
    if (heroic) { cancel(ai.timers, EVENT_UNBOUND_PLAGUE); schedule(ai.timers, rng, t, EVENT_UNBOUND_PLAGUE, RISING_GODS.plagueAfter); }
  }
  if (!heroic) {
    startCast(world, boss, S.tearGas, 2500, null, PUTRICIDE.gasAt);
    ai.change = { step: "tearGas", at: t + 2500 };
    return;
  }
  emit(world, { e: "say", unit: boss.id, text: PUTRICIDE.texts.heroicTransition });
  experiment(world, boss);
  experiment(world, boss);
  if (is25(world)) {
    // Every player gets one of the two, half the raid each (l.716–731).
    const all = shuffle(rng, inWorld(world).filter((u) => u.kind === "player")), half = Math.floor(all.length / 2);
    for (const [i, p] of all.entries()) addAura(world, p, i < all.length - half ? S.oozeVariable : S.gasVariable, Infinity, p);
  }
  toTable(world, boss);
}

function toTable(world: World, boss: Unit): void {
  movePoint(world, boss, PUTRICIDE.home, PUTRICIDE.tableSpeed, 1);
  his(boss).change = { step: "walk", at: world.time + (dist(boss.pos, PUTRICIDE.home) / PUTRICIDE.tableSpeed) * 1000 };
}

/** UNIT_STAND_STATE_KNEEL (l.592, l.599). */
const KNEELS = 8;

/** The steps of a change, one after the other; false once he fights again. */
function changing(world: World, boss: Unit): boolean {
  const ai = his(boss), t = world.time, change = ai.change;
  if (!change) return false;
  const done = endCast(world, boss);
  if (done?.spell === S.tearGas) {
    // 71615 (200 yd): 20 s of stun for everyone, taken back by 71620 as he attacks again; 71618 holds his oozes meanwhile.
    for (const p of players(world)) addAura(world, p, S.tearGasAura, 20000, boss);
  }
  // Guzzle Potions 71893's aura ticks once, 8 s after the cast: 71603 with its look (the transform ends 14.75 s after the cast began, l.584, l.606).
  if (ai.phase === 3 && change.step === "transform" && t >= change.at - 2750 && !hasAura(boss, S.mutatedStrength)) {
    emit(world, { e: "spell", unit: boss.id, spell: S.mutatedStrength, target: boss.id });
    addAura(world, boss, S.mutatedStrength, Infinity, boss);
    addAura(world, boss, S.mutatedLook, Infinity, boss);
  }
  if (t < change.at) return true;
  switch (change.step) {
    case "tearGas": toTable(world, boss); break; // EVENT_GO_TO_TABLE (l.574–577)
    case "walk": // POINT_TABLE_COMBAT (l.462–467): heroic waits 25 s there
      stopMoving(world, boss);
      boss.facing = PUTRICIDE.facing;
      ai.change = { step: "table", at: t + (isHeroic(world) ? 25000 : 0) };
      break;
    case "table": // EVENT_TABLE_DRINK_STUFF (l.578–601): the cast's 4 s and 2250 ms
      startCast(world, boss, ai.phase === 2 ? S.createConcoction : S.guzzlePotions, 4000, null);
      ai.change = { step: "drink", at: t + 6250 };
      break;
    case "drink": // EVENT_PHASE_TRANSITION (l.602–624)
      emit(world, { e: "say", unit: boss.id, text: ai.phase === 2 ? PUTRICIDE.texts.transform1 : PUTRICIDE.texts.transform2 });
      boss.facing = Math.atan2(PUTRICIDE.gasAt.y - boss.pos.y, PUTRICIDE.gasAt.x - boss.pos.x);
      emit(world, { e: "face", unit: boss.id, facing: boss.facing });
      boss.shows = { stand: KNEELS };
      ai.change = { step: "transform", at: t + (ai.phase === 2 ? 5500 : 8500) };
      break;
    case "transform": // EVENT_RESUME_ATTACK (l.625–637)
      ai.change = null;
      delete boss.shows;
      boss.swingAt = t;
      for (const p of inWorld(world)) if (p.kind === "player") for (const spell of [S.tearGasAura, S.oozeVariable, S.gasVariable]) if (hasAura(p, spell)) removeAura(world, p, spell);
      if (ai.phase === 3) dismiss(world, boss);
      return false;
  }
  return true;
}

// ---- What runs on the players and on the floor ----

/** Grow 70347 stacks to 50 (Spell.dbc StackAmount). */
const PUDDLE_STACKS = 50;
/** 70346's duration (Spell.dbc). */
const SLIMED = 2000;
const puddleReach = (p: Puddle): number => PUTRICIDE.puddleRadius * (1 + 0.2 * p.stacks);

function givePlague(world: World, boss: Unit, target: Unit, until: number): void {
  addAura(world, target, S.unboundPlague, until - world.time, boss);
  his(boss).plague = { target: target.id, ticks: 0, next: world.time + 1000, search: world.time + 500, searches: 0, until };
}

/** Everyone's damage as Tear Gas's −99 % (71615 effect 1) leaves it. */
function harm(world: World, source: Unit, target: Unit, spell: number, amount: number, tick = false): void {
  dealDamage(world, source, target, spell, hasAura(target, S.tearGasAura) ? amount * 0.01 : amount, tick ? { tick: true } : {});
}

function hazards(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time, gassed = ai.change !== null && !isHeroic(world);
  for (const puddle of ai.puddles) {
    if (t < puddle.from) continue;
    // spell_putricide_grow_stacker_aura (l.978–998): it does not grow under Tear Gas.
    if (t >= puddle.grows) { puddle.grows += 1500; if (!gassed && puddle.stacks < PUDDLE_STACKS) puddle.stacks++; }
    if (t < puddle.next) continue;
    puddle.next += 1000;
    for (const p of players(world)) if (dist(puddle, p.pos) <= puddleReach(puddle)) harm(world, boss, p, S.slimePuddleHit, roll(world, "puddle"));
    // Its effect 1 leaves 70346 on the abomination for 2 s (spell_putricide_slime_puddle, l.937–949), without which Eat Ooze is refused.
    const beast = theAbomination(world);
    if (beast && dist(puddle, beast.pos) <= puddleReach(puddle)) (beast.ai as unknown as AbominationState).slimed = t + SLIMED;
  }
  for (const goo of ai.goos.filter((g) => t >= g.at)) {
    emit(world, { e: "spell", unit: boss.id, spell: S.malleableGooHit, target: null, at: { x: goo.x, y: goo.y } }); // 70852's trigger 70853 where it lands, met or not
    for (const p of players(world)) {
      if (dist(goo, p.pos) > PUTRICIDE.gooRadius) continue;
      harm(world, boss, p, S.malleableGooHit, roll(world, "goo"));
      if (p.alive) addAura(world, p, S.malleableGooHit, isHeroic(world) ? 20000 : 15000, boss);
    }
  }
  ai.goos = ai.goos.filter((g) => t < g.at);
  for (const bomb of ai.bombs) {
    if (t >= bomb.next) {
      bomb.next += 1000;
      if (t < bomb.at) emit(world, { e: "spell", unit: boss.id, spell: S.gasBombHit, target: null, from: { x: bomb.x, y: bomb.y } }); // the bomb casts it (71259)
      for (const p of players(world)) if (dist(bomb, p.pos) <= PUTRICIDE.bombGasRadius) harm(world, boss, p, S.gasBombHit, roll(world, "bombGas"));
    }
    if (t >= bomb.at) {
      emit(world, { e: "spell", unit: boss.id, spell: S.gasBombBlast, target: null, from: { x: bomb.x, y: bomb.y } });
      for (const p of players(world)) {
        if (dist(bomb, p.pos) > PUTRICIDE.bombRadius) continue;
        harm(world, boss, p, S.gasBombBlast, roll(world, "bombBlast"));
        if (p.alive) throwFrom(world, p, bomb, 10, 15);
      }
    }
  }
  ai.bombs = ai.bombs.filter((b) => t < b.at);
  plagueStep(world, boss);
  if (ai.plagueTick !== null && t >= ai.plagueTick) mutatedPlagueStep(world, boss);
  const abomination = theAbomination(world);
  if (abomination && t >= ai.nextPulse) { // 70405: every 2 s
    ai.nextPulse = t + 2000;
    for (const p of players(world)) harm(world, abomination, p, S.abominationHit, roll(world, "abomination"));
  }
}

/** Unbound Plague (l.1171–1259): × 1.25 a tick; from its second search on (one every 0.5 s) it goes to a player within 3 yd. */
function plagueStep(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time, plague = ai.plague;
  if (!plague) return;
  const holder = world.units[plague.target]!;
  if (!holder.alive || !hasAura(holder, S.unboundPlague) || t >= plague.until) { ai.plague = null; if (hasAura(holder, S.unboundPlague)) removeAura(world, holder, S.unboundPlague); return; }
  if (t >= plague.next) {
    plague.next += 1000;
    plague.ticks++;
    // Plague Sickness: aura 255 on the mechanic of the plague, +250 % a stack.
    const amount = roll(world, "plague") * 1.25 ** plague.ticks * (hasAura(holder, S.plagueSickness) ? 3.5 : 1);
    harm(world, boss, holder, S.unboundPlague, amount, true);
    if (!holder.alive) { ai.plague = null; return; }
  }
  if (t < plague.search) return;
  plague.search += 500;
  if (++plague.searches < 2) return;
  const near = players(world).filter((p) => p !== holder && dist(p.pos, holder.pos) <= PUTRICIDE.plagueRadius && t >= (ai.plagueSafe[p.id] ?? 0));
  if (!near.length) return;
  const next = pick(world.rng, near);
  removeAura(world, holder, S.unboundPlague);
  addAura(world, holder, S.plagueSickness, 60000, boss);
  ai.plagueSafe[holder.id] = t + 5000;
  givePlague(world, boss, next, plague.until);
}

/** Mutated Plague (spell_putricide_mutated_plague_aura, l.1237–1273): every 3 s each holder hurts everyone by its stacks; a holder's death heals him. */
function mutatedPlagueStep(world: World, boss: Unit): void {
  const ai = his(boss);
  ai.plagueTick! += 3000;
  for (const holder of inWorld(world).filter((u) => u.kind === "player" && u.alive)) {
    const stacks = stacksOf(holder, S.mutatedPlague);
    if (!stacks) continue;
    const amount = roll(world, "mutatedPlague") * 2.5 ** stacks;
    for (const p of players(world)) harm(world, boss, p, S.mutatedPlagueHit, amount, true);
  }
}

// ---- The oozes ----

function spawnOoze(world: World, boss: Unit, kind: "volatileOoze" | "gasCloud"): void {
  const d = kind === "volatileOoze" ? PUTRICIDE.ooze : PUTRICIDE.cloud, t = world.time;
  const ooze = addUnit(world, {
    kind, name: kind === "volatileOoze" ? "Volatile Ooze" : "Gas Cloud", level: 82, pos: { ...d.at }, z: floor(d.at), facing: angleTo(d.at, boss.pos), combatReach: d.combatReach,
    runSpeed: d.runSpeed, maxHp: PUTRICIDE.summonHealth[world.difficulty], summoner: boss.id, tauntImmune: true,
    ai: { script: kind, timers: [], pickAt: t + 1000, prey: null, next: 0, search: 0, spat: 0 },
  });
  for (const p of zoneUnits(world)) addThreat(ooze, p, 0);
}

/** SelectNewTarget (l.814–822): it lets go, and 1 s later casts at someone new. */
function letGo(world: World, ooze: Unit): void {
  const ai = oozeOf(ooze), prey = ai.prey === null ? null : world.units[ai.prey]!, spell = ooze.kind === "volatileOoze" ? S.adhesive : S.bloat;
  if (prey && hasAura(prey, spell)) removeAura(world, prey, spell);
  ai.prey = null;
  ooze.target = null;
  ooze.cast = null;
  stopMoving(world, ooze);
  ai.pickAt = world.time + 1000;
}

const stripped = (world: World, boss: Unit): Unit[] => players(world).filter((p) => p.id !== boss.target);

export const oozesAI: System = (world) => {
  const boss = him(world);
  if (!boss?.alive) return;
  const state = his(boss), t = world.time;
  for (const x of state.brewing.filter((b) => t >= b.at)) spawnOoze(world, boss, x.kind);
  state.brewing = state.brewing.filter((b) => t < b.at);
  for (const ooze of inWorld(world)) {
    if ((ooze.kind !== "volatileOoze" && ooze.kind !== "gasCloud") || !ooze.alive) continue;
    const ai = oozeOf(ooze), green = ooze.kind === "volatileOoze", spell = green ? S.adhesive : S.bloat;
    // Regurgitated Ooze's damage, every 2 s while it slows (70539 effect 2).
    const spat = held(ooze, S.regurgitatedOoze), beast = theAbomination(world);
    if (spat && beast && t >= ai.spat) { ai.spat = t + 2000; applyDamage(world, beast, ooze, S.regurgitatedOoze, roll(world, "regurgitated"), { tick: true }); if (!ooze.alive) continue; }
    // Tear Gas's 71618 stuns it every 2 s while he changes (normal modes only).
    if (state.change && !isHeroic(world) && state.change.step !== "tearGas") { if (ai.prey !== null || ooze.cast) letGo(world, ooze); ai.pickAt = t + 1000; continue; }
    if (ai.pickAt !== null) {
      if (t < ai.pickAt) continue;
      ai.pickAt = null;
      startCast(world, ooze, spell, 3000, null);
      continue;
    }
    const done = endCast(world, ooze);
    if (done) {
      // spell_putricide_ooze_channel (l.1078–1141): a random player without either protection: his victim
      // has both, and so has whoever the other one is after (none of the 106 victims in the 12 logs had both); none: it is gone.
      const pool = stripped(world, boss).filter((p) => !hasAura(p, S.adhesive) && !hasAura(p, S.bloat));
      if (!pool.length) { despawn(world, ooze); continue; }
      const prey = pick(world.rng, pool);
      ai.prey = prey.id;
      ai.next = t + (green ? 1000 : 2000);
      ai.search = t + 1000;
      ooze.target = prey.id;
      addThreat(ooze, prey, 500000000, ENGAGE);
      emit(world, { e: "spell", unit: ooze.id, spell, target: prey.id });
      emit(world, { e: "target", unit: ooze.id, target: prey.id });
      addAura(world, prey, spell, Infinity, ooze);
      const aura = held(prey, spell)!;
      if (green) aura.speed = -100; // MOD_ROOT 26
      else { aura.stacks = 10; emit(world, { e: "aura", unit: prey.id, spell, on: true, source: ooze.id, stacks: 10 }); }
    }
    if (ooze.cast) continue;
    const prey = ai.prey === null ? null : world.units[ai.prey]!;
    if (!prey || !prey.alive || isUnattackable(prey) || !held(prey, spell)
      // Immune to its blows its victim is off its threat list's top (ThreatManager.cpp l.123–134), so GetVictim is no longer the one it holds and
      // it looks for another (npc_putricide_oozeAI::UpdateAI): 16 of the 65 adhesives in the logs ended by Hand of Protection, 8 by Divine Shield or Ice Block.
      || shouldBeSuppressed(ooze, prey)) { letGo(world, ooze); continue; }
    if (t >= ai.next) {
      ai.next += green ? 1000 : 2000;
      if (green) harm(world, ooze, prey, S.adhesive, roll(world, "adhesive"), true);
      else {
        const aura = held(prey, spell)!;
        // On Rising Gods every tick is the full ten stacks' (12 kills: each victim's ticks are equal while the stacks fall), in AzerothCore
        // the amount falls with them.
        harm(world, ooze, prey, S.bloat, roll(world, "bloat") * (risingGods(world) ? 10 : aura.stacks!), true);
        // HandleExtraEffect (l.1060–1063): one stack less a tick.
        aura.stacks!--;
        if (aura.stacks! <= 0 || !prey.alive) { letGo(world, ooze); continue; }
        emit(world, { e: "aura", unit: prey.id, spell, on: true, source: ooze.id, stacks: aura.stacks! });
      }
      if (!prey.alive) { letGo(world, ooze); continue; }
    }
    if (green && t >= ai.search) {
      ai.search += 1000;
      // 70459 every second: the one it holds within 5 yd (l.1143–1169), then Ooze Eruption, shared.
      if (dist(prey.pos, ooze.pos) <= 5 + prey.combatReach) { erupt(world, ooze, prey); continue; }
    }
    const swings = melee(world, ooze, prey, 2000);
    if (!swings) continue;
    if (!green) { expunge(world, ooze, prey); continue; }
    strikeHit(world, ooze, prey, rollWeapon(world.rng, { base: PUTRICIDE.summonWeapon.base, attackPower: creatureAttackPower(ooze, PUTRICIDE.summonWeapon.attackPower), attackTime: 2000, damageModifier: 1 }));
  }
};
const held = (unit: Unit, spell: number): Aura | undefined => unit.auras.find((a) => a.spell === spell);

function erupt(world: World, ooze: Unit, prey: Unit): void {
  const at = { ...ooze.pos }, around = players(world).filter((p) => dist(p.pos, at) <= PUTRICIDE.eruptionRadius + p.combatReach);
  emit(world, { e: "spell", unit: ooze.id, spell: S.eruption, target: prey.id });
  removeAura(world, prey, S.adhesive);
  const amount = roll(world, "eruption") / Math.max(1, around.length);
  for (const p of around) {
    harm(world, ooze, p, S.eruption, amount);
    if (p.alive) throwFrom(world, p, at, 15, 17.5); // effect 98: 150/10 along, 175/10 up
  }
  ooze.ai.erupted = true;
  letGo(world, ooze);
}

/** The cloud's hit (spell_putricide_gaseous_bloat_aura's proc, l.1070–1080): amount × stacks × (stacks + 1) / 2 on everyone. */
function expunge(world: World, cloud: Unit, prey: Unit): void {
  const stacks = stacksOf(prey, S.bloat), amount = roll(world, risingGods(world) ? "gasStack" : "bloat") * stacks * (stacks + 1) / 2;
  removeAura(world, prey, S.bloat);
  emit(world, { e: "spell", unit: cloud.id, spell: S.expungedGas, target: prey.id });
  for (const p of players(world)) harm(world, cloud, p, S.expungedGas, amount);
  letGo(world, cloud);
}

/** Whether `unit` cannot hurt `target`: Ooze Variable and Gas Variable, −100 % against the other one (aura 303). */
export function harmless(unit: Unit, target: Unit): boolean {
  return (target.kind === "gasCloud" && hasAura(unit, S.oozeVariable)) || (target.kind === "volatileOoze" && hasAura(unit, S.gasVariable));
}

/** DamageTaken as the hook reads it: no damage of a Variable's holder at the other ooze. */
export const damageTaken = (_world: World, source: Unit, unit: Unit, amount: number): number => (harmless(source, unit) ? 0 : amount);

// ---- The Mutated Abomination ----

/**
 * Who becomes the abomination: the off tank, else the main tank; the other one holds him. A human main tank keeps him. He runs to the
 * table as the fight begins, drinks (70308; 2.5–9 s after the pull in the logs) and clicks the buff off, whose end, however it comes about,
 * turns him (the owner, 27 Dec 2026; the script's OnRemove). A human off tank does all of it himself (`use`, below); nobody goes in his place [I].
 */
function chooseDriver(world: World, boss: Unit): Unit | undefined {
  const ai = his(boss), run = world.run;
  if (!run || ai.drivenOnce || ai.phase === 3 || world.combatStart === null) return undefined;
  const chosen = ai.driver === null ? undefined : world.units[ai.driver];
  if (chosen?.alive) return chosen;
  ai.driver = null;
  const tanks = inWorld(world).filter((u) => u.kind === "player" && u.alive && u.role === "tank");
  const driver = tanks.length > 1 ? tanks.sort((a, b) => Number(a.id === run.mainTank) - Number(b.id === run.mainTank) || a.id - b.id)[0] : undefined;
  if (!driver) return undefined;
  ai.driver = driver.id;
  handOver(world, driver);
  return driver;
}
/** Another tank holds him in this one's place. */
function handOver(world: World, driver: Unit): void {
  const other = inWorld(world).find((u) => u.kind === "player" && u.alive && u.role === "tank" && u !== driver);
  if (world.run?.mainTank === driver.id && other) world.run.mainTank = other.id;
}

/** Whether he can click the potions from where he stands. */
export function atPotions(unit: Unit): boolean {
  const { x, y, reach } = PUTRICIDE.potions;
  return unit.pos.x >= x[0]! - reach && unit.pos.x <= x[1]! + reach && unit.pos.y >= y[0]! - reach && unit.pos.y <= y[1]! + reach;
}

/** The driver goes to the table and stays there until the potion works (BossModule.elsewhere). */
export function elsewhere(world: World, unit: Unit): { spot: Vec; leash: number } | null {
  const boss = him(world);
  if (!boss?.alive || his(boss).driver !== unit.id || hasAura(unit, S.transformation) || his(boss).phase === 3) return null;
  return { spot: PUTRICIDE.potions.stand, leash: 0.5 };
}

/** One potion's way: drunk, its buff ends, he turns; until then the bot chosen for it goes and drinks. */
function drink(world: World, boss: Unit): void {
  const ai = his(boss);
  if (ai.drankAt !== null && ai.phase !== 3) {
    const drinker = world.units[ai.driver!]!;
    if (drinker.alive) {
      if (drinker.ai.controlled !== true && world.time >= ai.drankAt + PUTRICIDE.potions.clickedOff && hasAura(drinker, S.drinkMe)) removeAura(world, drinker, S.drinkMe);
      if (!hasAura(drinker, S.drinkMe)) transform(world, boss, drinker);
      return;
    }
    ai.driver = ai.drankAt = null;
  }
  const driver = chooseDriver(world, boss);
  if (!driver || driver.ai.controlled === true) return;
  if (driver.move.kind !== "none" || dist(driver.pos, PUTRICIDE.potions.stand) > 1 || !atPotions(driver) || !ableToDrink(driver)) return;
  driver.facing = Math.PI / 2;
  takePotion(world, boss, driver);
}
const ableToDrink = (unit: Unit): boolean => unit.alive && !holdsControl(unit) && !hasAura(unit, S.tearGasAura);
function takePotion(world: World, boss: Unit, who: Unit): void {
  const ai = his(boss);
  ai.driver = who.id;
  ai.drankAt = world.time;
  handOver(world, who);
  emit(world, { e: "spell", unit: who.id, spell: S.drinkMe, target: who.id });
  addAura(world, who, S.drinkMe, PUTRICIDE.potions.takes, who);
}

/**
 * The table for the human: any player can drink while nobody drives and before phase 3 (spell_putricide_mutation_init, l.1350–1398). In the
 * script a second drinker is refused only once the first has turned; here from his drinking on [I]. Before the pull it does nothing here: in
 * the script the summoning pulls him (l.1452) [I].
 */
export const use: UseDef = {
  name: { enGB: "Drink Me!", deDE: "Trink mich!" }, // gameobject_template 201584, gameobject_template_locale
  near(world, unit) {
    const boss = him(world);
    return boss !== undefined && boss.alive && world.combatStart !== null && his(boss).phase !== 3 && his(boss).drankAt === null && !theAbomination(world) && ableToDrink(unit) && atPotions(unit);
  },
  wanted(world, unit) {
    const boss = him(world);
    return boss !== undefined && his(boss).driver === unit.id && his(boss).drankAt === null && !hasAura(unit, S.transformation);
  },
  use(world, unit) { if (use.near(world, unit)) takePotion(world, him(world)!, unit); },
};

/** Its swings through his armour (10643, as the oozes' nearly) at level 80 (Unit::CalcArmorReducedDamage); the raid's armour debuffs do not count here [I]. */
const ARMOR = 1 - 10643 / (10643 + 467.5 * 80 - 22167.5);
/** The potion works (spell_putricide_mutated_transformation, l.1419–1487). */
function transform(world: World, boss: Unit, driver: Unit): void {
  const ai = his(boss);
  ai.drivenOnce = true;
  ai.drankAt = null;
  const d = PUTRICIDE.abomination;
  emit(world, { e: "spell", unit: driver.id, spell: S.transformation, target: driver.id });
  addUnit(world, {
    kind: "abomination", name: "Mutated Abomination", level: 80, pos: { ...driver.pos }, z: driver.z ?? floor(driver.pos), facing: driver.facing, combatReach: d.combatReach, runSpeed: d.runSpeed, maxHp: d.health,
    summoner: driver.id, power: 0, maxPower: 100, ai: { script: "abomination", timers: [], ready: 0, nextSwing: world.time + 2000, used: {}, slimed: 0, victim: null, spat: 0 },
  });
  addAura(world, driver, S.transformation, Infinity, driver);
  ai.nextPulse = world.time + 2000;
}

/** AbominationDespawner (l.113–140): as phase 3 begins, the driver stands where it stood. */
function dismiss(world: World, boss: Unit): void {
  const ai = his(boss), abomination = theAbomination(world);
  ai.drivenOnce = true;
  if (abomination) despawn(world, abomination);
  const driver = ai.driver === null ? null : world.units[ai.driver]!;
  if (driver && hasAura(driver, S.transformation)) { stopMoving(world, driver); removeAura(world, driver, S.transformation); }
  if (driver && hasAura(driver, S.drinkMe)) removeAura(world, driver, S.drinkMe);
  ai.driver = ai.drankAt = null;
}

/** How near the cloud has come to whom it follows when the driver slows it: he has a start, and the slow's 20 s cost most of the energy [I]. */
const SLOW_AT = 14;
/** How many puddles the driver leaves to grow again [I]. */
const PUDDLES_KEPT = 2;

type Play = { do: "spit"; prey: Unit } | { do: "eat"; puddle: Puddle } | { do: "attack"; target: Unit };
/** What the driver does next; `act`: whether its spells are ready. */
function play(world: World, boss: Unit, beast: Unit, driver: Unit, act: boolean): Play {
  const state = his(boss), t = world.time, energy = beast.power!;
  const oozes = inWorld(world).filter((u) => (u.kind === "volatileOoze" || u.kind === "gasCloud") && u.alive);
  // The cloud runs its victim down unslowed: while one lives or comes, the green one gets only what is left over.
  const clouds = oozes.some((u) => u.kind === "gasCloud") || state.brewing.some((b) => b.kind === "gasCloud");
  const prey = oozes.filter((u) => !held(u, S.regurgitatedOoze) && dist(u.pos, beast.pos) <= PUTRICIDE.slow.range && u.target !== null
    && (u.kind !== "gasCloud" || oozes.length === 1 || energy >= 2 * PUTRICIDE.slow.energy || dist(u.pos, world.units[u.target]!.pos) <= SLOW_AT) && (u.kind === "gasCloud" || energy >= 2 * PUTRICIDE.slow.energy || !clouds))
    .sort((a, b) => Number(b.kind === "gasCloud") - Number(a.kind === "gasCloud") || a.id - b.id)[0];
  if (act && prey && energy >= PUTRICIDE.slow.energy) return { do: "spit", prey };
  // A puddle grows two stacks in three seconds and each four are 4 energy: while there are no more than two, it leaves them their last bite, so
  // that they feed it on; with more, or with full energy, it eats them up.
  const lying = state.puddles.filter((p) => t >= p.from), spare = lying.length > PUDDLES_KEPT || energy >= 96;
  const puddle = lying.filter((p) => spare || p.stacks > PUTRICIDE.eat.stacks).sort((a, b) => dist(a, beast.pos) - dist(b, beast.pos) || a.id - b.id)[0];
  if (puddle) return { do: "eat", puddle };
  return { do: "attack", target: oozes.sort((a, b) => dist(a.pos, beast.pos) - dist(b.pos, beast.pos) || a.id - b.id).find((u) => !harmless(driver, u)) ?? boss };
}

const energize = (beast: Unit, by: number): void => { beast.power = Math.max(0, Math.min(beast.maxPower!, beast.power! + by)); };
/** Regurgitated Ooze 70539: half speed and damage every 2 s, 20 s long; the professor is immune to the slow. */
function spit(world: World, beast: Unit, prey: Unit): void {
  energize(beast, -PUTRICIDE.slow.energy);
  emit(world, { e: "spell", unit: beast.id, spell: S.regurgitatedOoze, target: prey.id });
  addAura(world, prey, S.regurgitatedOoze, 20000, beast);
  if (prey.kind === "boss") { (beast.ai as unknown as AbominationState).spat = world.time + 2000; return; }
  held(prey, S.regurgitatedOoze)!.speed = -50;
  oozeOf(prey).spat = world.time + 2000;
}
/** Eat Ooze (spell_putricide_eat_ooze, l.1537–1571): four of the puddle's stacks, and at four or fewer it is gone; its effect 1 is the energy. */
function eat(world: World, boss: Unit, beast: Unit, puddle: Puddle | undefined): void {
  const state = his(boss);
  emit(world, { e: "spell", unit: beast.id, spell: S.eatOoze, target: null });
  energize(beast, PUTRICIDE.eat.energy);
  if (!puddle) return;
  if (puddle.stacks <= PUTRICIDE.eat.stacks) state.puddles = state.puddles.filter((p) => p !== puddle);
  else puddle.stacks -= PUTRICIDE.eat.stacks;
}
function hit(world: World): number {
  const d = PUTRICIDE.abomination;
  return rollWeapon(world.rng, { base: d.weapon.base, attackPower: d.weapon.attackPower, attackTime: d.attackTime, damageModifier: d.damageModifier[world.difficulty] }) * ARMOR;
}
function slash(world: World, beast: Unit, target: Unit): void {
  emit(world, { e: "spell", unit: beast.id, spell: S.mutatedSlash, target: target.id });
  applyDamage(world, beast, target, S.mutatedSlash, hit(world));
}
const meleeReach = (beast: Unit, target: Unit): number => target.combatReach + beast.combatReach + 4 / 3;

/** Tear Gas holds it too, and in the normal modes until he fights again. */
function stunned(world: World, boss: Unit, driver: Unit): boolean {
  const change = his(boss).change;
  return hasAura(driver, S.tearGasAura) || (change !== null && !isHeroic(world) && change.step !== "tearGas");
}

/**
 * The bot driver's play, a named behaviour (docs/TRAINING-DESIGN.md "Honest limit"): Regurgitated Ooze on an ooze that hunts someone once the
 * energy is there, into the nearest puddle to eat it, else at him (Mutated Slash and the swing). One action a second [I].
 */
export const abominationAI: System = (world) => {
  const boss = him(world), beast = theAbomination(world);
  if (!boss?.alive) return;
  if (!beast) { drink(world, boss); return; }
  const ai = beast.ai as unknown as AbominationState, state = his(boss), t = world.time;
  const driver = state.driver === null ? null : world.units[state.driver]!;
  if (!driver?.alive) { despawn(world, beast); state.driver = null; return; }
  const byHand = driver.ai.controlled === true, still = stunned(world, boss, driver);
  // The human's movement is his page's: it goes where he does.
  if (byHand && !still) { beast.pos = { ...driver.pos }; beast.facing = driver.facing; }
  else { driver.pos = { ...beast.pos }; driver.facing = beast.facing; }
  if (still) { stopMoving(world, beast); return; }
  if (byHand) { swingByHand(world, boss, beast); return; }
  const act = t >= ai.ready, next = play(world, boss, beast, driver, act);
  if (next.do === "spit") { ai.ready = t + 1000; spit(world, beast, next.prey); return; }
  if (next.do === "eat") {
    const { puddle } = next;
    if (dist(puddle, beast.pos) > puddleReach(puddle)) { if (beast.move.kind !== "point" || dist(beast.move.to, puddle) > 0.5) movePoint(world, beast, puddle, beast.runSpeed, 1); return; }
    if (beast.move.kind !== "none") stopMoving(world, beast);
    if (act) { ai.ready = t + 1000; eat(world, boss, beast, puddle); }
    return;
  }
  const { target } = next, reach = meleeReach(beast, target);
  if (dist(target.pos, beast.pos) > reach) { movePoint(world, beast, offset(target.pos, angleTo(target.pos, beast.pos), reach - 1), beast.runSpeed, 2); return; }
  if (beast.move.kind !== "none") stopMoving(world, beast);
  beast.facing = angleTo(beast.pos, target.pos);
  if (act) { ai.ready = t + 1000; slash(world, beast, target); }
  if (target.alive && t >= ai.nextSwing) { ai.nextSwing = t + PUTRICIDE.abomination.attackTime; applyDamage(world, beast, target, 0, hit(world)); }
};

// ---- The human at its controls ----

const foe = (unit: Unit | undefined): unit is Unit => unit !== undefined && unit.alive && (unit.kind === "boss" || unit.kind === "volatileOoze" || unit.kind === "gasCloud");
const driverOf = (world: World, beast: Unit): Unit => world.units[beast.summoner!]!;

/** Its swings (npc_putricide_mutated_abomination, l.880–916): at whom it attacks, while he is in reach and within 60° of where it looks; and the ooze on him. */
function swingByHand(world: World, boss: Unit, beast: Unit): void {
  const ai = beast.ai as unknown as AbominationState, t = world.time;
  if (held(boss, S.regurgitatedOoze) && t >= ai.spat) { ai.spat = t + 2000; applyDamage(world, beast, boss, S.regurgitatedOoze, roll(world, "regurgitated"), { tick: true }); }
  const victim = ai.victim === null ? undefined : world.units[ai.victim];
  if (!foe(victim)) { ai.victim = beast.target = null; return; }
  beast.target = victim.id;
  const turned = Math.cos(angleTo(beast.pos, victim.pos) - beast.facing) >= 0.5 || dist(victim.pos, beast.pos) <= victim.combatReach;
  if (!turned || t < ai.nextSwing || dist(victim.pos, beast.pos) > meleeReach(beast, victim)) return;
  ai.nextSwing = t + PUTRICIDE.abomination.attackTime;
  applyDamage(world, beast, victim, 0, hit(world));
}

/**
 * Why a press would be refused, its cooldown aside (Spell::CheckCast over Spell.dbc): Eat Ooze 70360 needs its CasterAuraSpell 70346, which only a
 * puddle's pulse leaves on it; Regurgitated Ooze 70539 an enemy within 50 yd (to the edges of both) and 45 energy; Mutated Slash 70542 one in reach.
 * None asks where it looks (FacingCasterFlags 0) and none has a global cooldown.
 */
function refusal(world: World, beast: Unit, spell: number): string | null {
  const driver = driverOf(world, beast);
  if (stunned(world, him(world)!, driver)) return "SPELL_FAILED_STUNNED";
  if (spell === S.eatOoze) return world.time < (beast.ai as unknown as AbominationState).slimed ? null : "SPELL_FAILED_CASTER_AURASTATE";
  const target = driver.target == null ? undefined : world.units[driver.target];
  if (!foe(target)) return "SPELL_FAILED_BAD_TARGETS";
  const reach = spell === S.regurgitatedOoze ? PUTRICIDE.slow.range + target.combatReach + beast.combatReach : meleeReach(beast, target);
  if (dist(target.pos, beast.pos) > reach) return "SPELL_FAILED_OUT_OF_RANGE";
  return spell === S.regurgitatedOoze && beast.power! < PUTRICIDE.slow.energy ? "ERR_OUT_OF_ENERGY" : null;
}

/** RecoveryTime of each of its spells. */
const COOLDOWN = 1000;
export const drive: DriveDef = {
  driven: (world, unit) => { const beast = theAbomination(world); return beast?.summoner === unit.id ? beast : null; },
  held: (world, beast) => stunned(world, him(world)!, driverOf(world, beast)),
  /** creature_template_spell 37672: 0 Eat Ooze, 1 Regurgitated Ooze, 2 Mutated Slash. The 25-player one's sixth, Unholy Infusion 71516, belongs to a quest. */
  spells: [S.eatOoze, S.regurgitatedOoze, S.mutatedSlash],
  button: (world, beast, spell) => ({ left: Math.max(0, ((beast.ai as unknown as AbominationState).used[spell] ?? 0) - world.time), total: COOLDOWN, refused: refusal(world, beast, spell) }),
  press(world, beast, spell) {
    const ai = beast.ai as unknown as AbominationState, boss = him(world)!;
    if (world.time < (ai.used[spell] ?? 0)) return "SPELL_FAILED_NOT_READY";
    const refused = refusal(world, beast, spell);
    if (refused !== null) return refused;
    ai.used[spell] = world.time + COOLDOWN;
    if (spell === S.eatOoze) {
      // The nearest puddle within its radius (SelectTarget, l.1547–1556).
      eat(world, boss, beast, his(boss).puddles.filter((p) => world.time >= p.from && dist(p, beast.pos) <= PUTRICIDE.eat.range).sort((a, b) => dist(a, beast.pos) - dist(b, beast.pos) || a.id - b.id)[0]);
      return null;
    }
    const target = world.units[driverOf(world, beast).target!]!;
    if (spell === S.regurgitatedOoze) { spit(world, beast, target); return null; }
    // AttributesEx 0x200: it starts the attack too.
    ai.victim = target.id;
    slash(world, beast, target);
    return null;
  },
  advice(world, beast) {
    const boss = him(world);
    if (!boss?.alive || stunned(world, boss, driverOf(world, beast))) return null;
    const next = play(world, boss, beast, driverOf(world, beast), true);
    if (next.do === "spit") return { spell: S.regurgitatedOoze, target: next.prey.id, at: null };
    if (next.do === "eat") return { spell: S.eatOoze, target: null, at: { x: next.puddle.x, y: next.puddle.y } };
    return { spell: S.mutatedSlash, target: next.target.id, at: null };
  },
};

// ---- Him ----

/** JustDied (l.351–362): his summons go, and the plagues with him. */
export function died(world: World, unit: Unit): void {
  if (unit.kind === "player") {
    // 72451's OnRemove (l.1261–1273) heals him by its stacks.
    const stacks = stacksOf(unit, S.mutatedPlague), boss = him(world);
    if (stacks && boss?.alive) { boss.hp = Math.min(boss.maxHp, boss.hp + PLAGUE_HEAL[world.difficulty] * stacks); emit(world, { e: "heal", unit: boss.id, source: boss.id, spell: S.mutatedPlague, amount: PLAGUE_HEAL[world.difficulty] * stacks }); }
    return;
  }
  if (unit.kind === "volatileOoze" || unit.kind === "gasCloud") {
    for (const p of inWorld(world)) for (const spell of [S.adhesive, S.bloat]) if (p.auras.some((a) => a.spell === spell && a.source === unit.id)) removeAura(world, p, spell);
    return;
  }
  if (unit.kind !== "boss" || unit.ai.script !== "putricide") return;
  emit(world, { e: "say", unit: unit.id, text: PUTRICIDE.texts.death });
  dismiss(world, unit);
  for (const p of inWorld(world)) {
    if (p.kind === "player") for (const spell of [S.mutatedPlague, S.unboundPlague, S.tearGasAura, S.oozeVariable, S.gasVariable, S.adhesive, S.bloat]) if (hasAura(p, spell)) removeAura(world, p, spell);
    if (p.kind === "volatileOoze" || p.kind === "gasCloud") despawn(world, p);
  }
}

/** DamageTaken (l.395–424): at 80 % and at 35 % he stops and changes, once the cast under way is over. */
const changeDue = (boss: Unit): boolean => (his(boss).phase === 1 && boss.hp * 100 <= 80 * boss.maxHp) || (his(boss).phase === 2 && boss.hp * 100 <= 35 * boss.maxHp);

export const putricideAI: System = (world) => {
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
  if (changing(world, boss)) return;
  const victimId = updateVictim(world, boss, false);
  if (victimId === null) return;
  const done = endCast(world, boss);
  if (done?.spell === S.unstableExperiment) experiment(world, boss);
  if (boss.cast) return;
  if (changeDue(boss)) { changePhase(world, boss); return; }
  const event = due(ai.timers, world.time);
  if (event !== null) execute(world, boss, event);
  if (boss.cast) return;
  const target = world.units[victimId]!, strong = hasAura(boss, S.mutatedStrength);
  if (melee(world, boss, target, strong ? PUTRICIDE.attackTime / 1.5 : PUTRICIDE.attackTime) && target.alive) strikeHit(world, boss, target, (strong ? 1.5 : 1) * rollWeapon(world.rng, {
    base: PUTRICIDE.weapon.base, attackPower: creatureAttackPower(boss, PUTRICIDE.weapon.attackPower),
    damageModifier: meleeModifier(world, "putricide", PUTRICIDE.damageModifier), attackTime: PUTRICIDE.attackTime,
  }));
};

// ---- What players see and the plan reads ----

/** The puddles (as they will be a second and a half later), the goo's and the bombs' places. */
export function burning(world: World): Zone[] {
  const boss = him(world);
  if (!boss) return [];
  const ai = his(boss);
  return [
    ...ai.puddles.map((p) => ({ id: p.id, pos: { x: p.x, y: p.y }, facing: 0, radius: puddleReach(p) + 0.5, spell: S.slimePuddleHit })),
    ...ai.goos.map((g) => ({ id: g.id, pos: { x: g.x, y: g.y }, facing: 0, radius: PUTRICIDE.gooRadius, spell: S.malleableGooHit, lands: true as const })),
    ...ai.bombs.map((b) => ({ id: b.id, pos: { x: b.x, y: b.y }, facing: 0, radius: PUTRICIDE.bombRadius, spell: S.gasBombBlast })),
  ];
}

/** Whom the oozes are after: the cloud's victim runs; the ooze's cannot. */
export const oozePursuits = (world: World): Pursuit[] =>
  inWorld(world).filter((u) => u.kind === "gasCloud" && u.alive && oozeOf(u).prey !== null).map((u) => ({ key: u.id, source: u.id, target: oozeOf(u).prey! }));

export const phaseOf = (boss: Unit): number => his(boss).phase;
/** Seconds since the present change of phase began; 0 while he fights. */
export const changingFor = (world: World, boss: Unit): number => { const ai = his(boss); return ai.change && ai.changedAt !== null ? Math.max(1, Math.round((world.time - ai.changedAt) / 1000)) : 0; };
/** How long the plague's holder has had it (s). */
/** The stacks of Mutated Plague on everybody together: each holder's hurts the whole raid. */
export const mutatedStacks = (world: World): number => players(world).reduce((n, p) => n + stacksOf(p, S.mutatedPlague), 0);
export const plagueAge = (boss: Unit): number => his(boss).plague?.ticks ?? 0;
/** The oozes that live, brew or are being cast for: before a phase change of heroic mode none should be left. */
export const oozesNow = (world: World, boss: Unit): number => his(boss).brewing.length + Number(boss.cast?.spell === S.unstableExperiment)
  + inWorld(world).filter((u) => (u.kind === "volatileOoze" || u.kind === "gasCloud") && u.alive).length;
/** The oozes on their way: where, from the end of the cast on. The cloud's place stays clear (`shun`), for it follows somebody at once. */
export const oozesArriving = (world: World): { kind: string; pos: Vec; combatReach: number; shun?: true }[] => {
  const boss = him(world);
  if (!boss?.alive) return [];
  return his(boss).brewing.map((b) => b.kind === "volatileOoze" ? { kind: b.kind, pos: PUTRICIDE.ooze.at, combatReach: PUTRICIDE.ooze.combatReach }
    : { kind: b.kind, pos: PUTRICIDE.cloud.at, combatReach: PUTRICIDE.cloud.combatReach, shun: true as const });
};
/** How far the green ooze still is from whom it holds (yd); 999 while it holds nobody. */
export const oozeGap = (world: World): number => {
  const ooze = inWorld(world).find((u) => u.kind === "volatileOoze" && u.alive && oozeOf(u).prey !== null);
  return ooze ? Math.round(dist(ooze.pos, world.units[oozeOf(ooze).prey!]!.pos)) : 999;
};
export const plagueHolder = (boss: Unit): number | null => his(boss).plague?.target ?? null;
export const plagueSafe = (world: World, boss: Unit, id: number): boolean => world.time >= (his(boss).plagueSafe[id] ?? 0);
export { ground };

/** The oozes hold their victims by a channel without an end (70447, 70672: duration -1), a beam that lasts as long as the hold. */
export const links = (world: World): Link[] => inWorld(world).filter((u) => (u.kind === "volatileOoze" || u.kind === "gasCloud") && u.alive && !u.cast && oozeOf(u).prey !== null)
  .map((u) => ({ from: u.id, to: [oozeOf(u).prey!], spell: u.kind === "volatileOoze" ? S.adhesive : S.bloat, kit: "channel" }));
