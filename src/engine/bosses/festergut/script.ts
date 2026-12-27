// Festergut, ported from AzerothCore's script
// (.pb-build/src/server/scripts/Northrend/IcecrownCitadel/boss_festergut.cpp, "l." below) with the
// spell data from Spell.dbc and SpellDifficulty.dbc. Professor Putricide, who stands on his balcony over
// the room and throws the heroic Malleable Goo, flies there at the pull (../professor.ts).
// Stinky (npc_stinky_icc) is trash before the fight and left out. Figures marked [I] are inferred.

import { addUnit, emit, inWorld, type System } from "../../world.ts";
import type { Unit, World } from "../../types.ts";
import { is25, isHeroic } from "../../types.ts";
import { cancel, due, schedule, type Timer } from "../../timers.ts";
import { pick, range, shuffle } from "../../rng.ts";
import { dist, type Vec } from "../../geometry.ts";
import { addAura, addStack, addThreat, ENGAGE, aggroRange, dealDamage, hasAura, isUnattackable, kill, removeAura, stacksOf, strikeHit, victim } from "../../combat.ts";
import { creatureAttackPower, endCast, melee, rollWeapon, startCast, updateVictim } from "../../creature.ts";
import { raidUnits, zoneUnits } from "../../pet.ts";
import { meleeModifier } from "../risingGodsMelee.ts";
import { professorComes, professorOr, professorSays, WATCH } from "../professor.ts";

export const FESTERGUT = {
  entry: 36626,
  level: 83,
  /** creature_model_info 31006: CombatReach 8. */
  combatReach: 8,
  /** creature_classlevelstats level 83 class 1 basehp2 13945 × HealthModifier: 36626 675 (creature 201255: 9412875), 37504 2900, 37505 980, 37506 3750. */
  health: { "10n": 13945 * 675, "25n": 13945 * 2900, "10h": 13945 * 980, "25h": 13945 * 3750 },
  /** 7 yd/s × speed_run 1.5873. */
  runSpeed: 7 * 1.5873,
  /** BaseAttackTime 0 in creature_template: ObjectMgr::CheckCreatureTemplate's 2000 (BASE_ATTACK_TIME). */
  attackTime: 2000,
  /** creature_classlevelstats level 83 class 1: damage_exp2, attackpower; DamageModifier of 36626, 37504, 37505, 37506. */
  weapon: { base: 177.074, attackPower: 805 },
  damageModifier: { "10n": 75, "25n": 122.6, "10h": 116, "25h": 174.5 },
  /** creature guid 201255. */
  home: { x: 4267.92, y: 3137.26 } as Vec,
  z: 360.593,
  facing: 4.67748,
  /** boss_professor_putricide.cpp l.150 festergutWatchPos: where Putricide stands during the fight. */
  professor: WATCH.festergut,
  spells: {
    inhaleBlight: 69165,        // 3.5 s cast; triggers Inhaled Blight on him
    inhaledBlight: 69166,       // up to 3: his physical damage +25 % (25 players 71912: +30 %) and his attack speed the same, each
    pungentBlight: 69195,       // 3 s cast, to every player: 42900–45100 shadow
    gaseousBlight: 69157,       // on him: 69159 every 2 s to every player; weaker with every inhale (69162, 69164), none after the third
    gaseousBlightHit: 69159,
    gasSpore: 69278,            // two players (three of 25) get 69279
    gasSporeAura: 69279,        // 12 s, then Blighted Spores on everyone within 8 yd
    blightedSpores: 69290,      // shadow every second for 6 s, stacking; then one Inoculated
    inoculated: 69291,          // −25 % shadow damage of area spells taken, up to 3, 2 min
    vileGas: 69240,             // everyone within 8 yd of the target: 6 s helpless, nature every 2 s
    vileGasSpew: 69244,         // every 2 s from each of them to the players within 8 yd
    gastricBloat: 72219,        // his victim: nature damage, a stack (100 s); ten explode
    gastricExplosion: 72227,
    malleableGoo: 72296,        // heroic: thrown at a player's place
    malleableGooHit: 72297,     // 5 yd where it lands
    berserk: 47008,             // SPELL_BERSERK2: damage +900 %, attack speed +150 %
  },
  /**
   * creature_text groups (ScriptTexts l.32–43). EMOTE_GAS_SPORE 2 and EMOTE_PUNGENT_BLIGHT 6 have no text in the database (2 is a sound alone,
   * 16911): left out.
   */
  professorTexts: { gas: 0, death: 1 },
  texts: { aggro: 1, warnGasSpore: 3, pungentBlight: 4, warnPungentBlight: 5, kill: 7, berserk: 8, death: 9 },
  sporeRadius: 8, vileGasRadius: 8, gooRadius: 5,
} as const;

const S = FESTERGUT.spells;

// His events (l.64–72).
export const EVENT_BERSERK = 1, EVENT_INHALE_BLIGHT = 2, EVENT_VILE_GAS = 3, EVENT_GAS_SPORE = 4, EVENT_GASTRIC_BLOAT = 5, EVENT_FESTERGUT_GOO = 6;

/**
 * Rising Gods (World.profile "rising-gods"), from 11 kills on uwu-logs of 12–23 Dec 2026 (tests/fixtures/uwu/festergut), the same in
 * all four modes and to 0.1 s in every one:
 * - Gas Spores at 20.0 s, then every 41.0 s, after a Pungent Blight 20 s from its cast (AzerothCore 20–25, 40–45, 20–25 s);
 * - Inhale Blight at 30.0 s, then every 34.0 s (AzerothCore 25–30, 34 s); the fourth is Pungent Blight, which lands at 135.0 s;
 * - Gaseous Blight's first tick at 5.6 s, and 2 s after Pungent Blight lands: the thick gas comes back with its end;
 * - Gastric Bloat at 1.0 s, then about every 10.7 s (10.2–11.1), never sooner than 1.3 s after a cast of his (AzerothCore 12.5–15,
 *   then 15–17.5 s): nine stacks after about 91 s;
 * - Vile Gas first lands at 13.0–13.7 s, then 30–44 s apart and at least 20.9 s after Gas Spores; on three players with 25
 *   (every one of 8 casts; AzerothCore: one).
 */
export const RISING_GODS = {
  firstGasSpore: 20000, gasSpore: 41000, sporeAfterPungent: 20000,
  firstInhale: 30000, inhale: 34000,
  firstGas: 3600,
  firstBloat: 1000, bloat: 10700, bloatAfterCast: 1300,
  firstVileGas: 12500, vileGas: [30000, 43000], vileGasAfterSpore: 20500, vileGasTargets: { 10: 1, 25: 3 },
} as const;

/** The spells' rolls by difficulty (Spell.dbc base points and dice of each SpellDifficulty.dbc variant). The stream names the 10-normal ids. */
export const ROLLS = {
  pungentBlight: { "10n": [42900, 45100], "25n": [48750, 51250], "10h": [63375, 66625], "25h": [73125, 76875] },
  gastricBloat: { "10n": [9750, 10250], "25n": [12188, 12812], "10h": [12188, 12812], "25h": [14625, 15375] },
  gastricExplosion: { "10n": [29250, 30750], "25n": [29250, 30750], "10h": [48750, 51250], "25h": [48750, 51250] },
  blightedSpores: { "10n": [1950, 2050], "25n": [2925, 3075], "10h": [2925, 3075], "25h": [3900, 4100] },
  vileGas: { "10n": [3900, 4100], "25n": [4875, 5125], "10h": [4875, 5125], "25h": [6338, 6662] },
  vileGasSpew: { "10n": [3900, 4100], "25n": [4875, 5125], "10h": [4875, 5125], "25h": [5850, 6150] },
  malleableGoo: { "10n": [9750, 10250], "25n": [14625, 15375], "10h": [14625, 15375], "25h": [14625, 15375] },
  /** The gas before the first inhale, after one and after two (69159, 69161, 69163 and their variants). */
  gas0: { "10n": [3900, 4100], "25n": [4388, 4612], "10h": [5363, 5637], "25h": [6338, 6662] },
  gas1: { "10n": [1950, 2050], "25n": [2925, 3075], "10h": [3413, 3587], "25h": [4388, 4612] },
  gas2: { "10n": [975, 1025], "25n": [1463, 1537], "10h": [1463, 1537], "25h": [2438, 2562] },
} as const satisfies Record<string, Record<World["difficulty"], readonly [number, number]>>;

function roll(world: World, spell: keyof typeof ROLLS): number {
  const [low, high] = ROLLS[spell][world.difficulty];
  return range(world.rng, low, high);
}

/** A periodic effect on a player: the next tick, how often, and how many are left. */
interface Dot { target: number; next: number; left: number }

interface HisState {
  script: "festergut";
  engaged: boolean;
  timers: Timer[];
  /** Inhales since the last Pungent Blight (_inhaleCounter). */
  inhales: number;
  /** The gas in the room: how thin (0, 1, 2 inhales), its next tick; null: none (after the third inhale). */
  gas: { thin: 0 | 1 | 2; next: number } | null;
  /** When the thick gas comes back (Putricide's ACTION_FESTERGUT_GAS), or null. */
  gasAt: number | null;
  spores: { target: number; at: number }[];
  blighted: Dot[];
  /** When a player last got Inoculated (l.355: once in 10 s). */
  inoculatedAt: Record<number, number>;
  /** Vile Gas on its way: whom it is for, when it lands. */
  gasFlying: { target: number; at: number }[];
  vile: Dot[];
  goos: { id: number; x: number; y: number; at: number }[];
  thrown: number;
}

const his = (boss: Unit): HisState => boss.ai as unknown as HisState;
const risingGods = (world: World): boolean => world.profile === "rising-gods";
/** His spells reach players only (SPELL_ATTR3_ONLY_TARGET_PLAYERS on each area spell of his), the living, attackable ones. */
const players = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "player" && u.alive && !isUnattackable(u));

/** How thin the gas on the floor is (0–2 inhales); null: none. */
export const gasThinness = (world: World): number | null => { const boss = inWorld(world).find((u) => u.kind === "boss"); return boss ? his(boss).gas?.thin ?? null : null; };

export function spawnFestergut(world: World, at: Vec = FESTERGUT.home, facing: number = FESTERGUT.facing): Unit {
  return addUnit(world, {
    kind: "boss", name: "Festergut", level: FESTERGUT.level, pos: at, facing,
    combatReach: FESTERGUT.combatReach, runSpeed: FESTERGUT.runSpeed, maxHp: FESTERGUT.health[world.difficulty],
    ai: {
      script: "festergut", engaged: false, timers: [], inhales: 0, gas: null, gasAt: null,
      spores: [], blighted: [], inoculatedAt: {}, gasFlying: [], vile: [], goos: [], thrown: 0,
    },
  });
}

/** JustEngagedWith (l.100–139). */
export function engage(world: World, boss: Unit, by: Unit): void {
  const ai = his(boss);
  if (ai.engaged) return;
  ai.engaged = true;
  world.combatStart = world.time;
  addThreat(boss, by, 1, ENGAGE);
  for (const p of zoneUnits(world)) addThreat(boss, p, 0); // DoZoneInCombat
  const t = world.time, rng = world.rng, rg = risingGods(world);
  schedule(ai.timers, rng, t, EVENT_BERSERK, 300000);
  if (rg) {
    schedule(ai.timers, rng, t, EVENT_INHALE_BLIGHT, RISING_GODS.firstInhale);
    schedule(ai.timers, rng, t, EVENT_GAS_SPORE, RISING_GODS.firstGasSpore);
    schedule(ai.timers, rng, t, EVENT_VILE_GAS, RISING_GODS.firstVileGas);
    schedule(ai.timers, rng, t, EVENT_GASTRIC_BLOAT, RISING_GODS.firstBloat);
  } else {
    schedule(ai.timers, rng, t, EVENT_INHALE_BLIGHT, 25000, 30000);
    schedule(ai.timers, rng, t, EVENT_GAS_SPORE, 20000, 25000);
    schedule(ai.timers, rng, t, EVENT_VILE_GAS, 30000, 40000);
    schedule(ai.timers, rng, t, EVENT_GASTRIC_BLOAT, 12500, 15000);
  }
  if (isHeroic(world)) schedule(ai.timers, rng, t, EVENT_FESTERGUT_GOO, 15000, 20000);
  // Putricide flies to his balcony and opens the valves there (boss_professor_putricide.cpp l.425–432); the time is the logs' in both profiles.
  ai.gasAt = t + RISING_GODS.firstGas;
  professorComes(world, "festergut");
  emit(world, { e: "combat", on: true });
  emit(world, { e: "say", unit: boss.id, text: FESTERGUT.texts.aggro });
  boss.swingAt = t;
}

/** Shadow damage of an area spell of his to one player, less his Inoculated's −25 % a stack (69291 effect 0, aura 229, shadow). */
function shadow(world: World, boss: Unit, target: Unit, spell: number, amount: number, tick = false): void {
  if (!target.alive) return;
  dealDamage(world, boss, target, spell, amount * (1 - 0.25 * stacksOf(target, S.inoculated)), tick ? { tick: true } : {});
}

/** The gas in the room from now on: its first tick 2 s later (69157 Amplitude 2000). */
function release(world: World, boss: Unit, thin: 0 | 1 | 2): void {
  his(boss).gas = { thin, next: world.time + 2000 };
}

/**
 * Vile Gas's targets (l.215–229): players farther than 5 yd from his hitbox (UnitAI.h, DefaultTargetSelector: m_dist < 0 leaves out who
 * is within combat range) when there are at least 3 (8 of 25) of them, else anyone. How many: RISING_GODS.vileGasTargets.
 */
function vileGasTargets(world: World, boss: Unit): Unit[] {
  const all = players(world).filter((p) => boss.threat[p.id] !== undefined);
  const far = all.filter((p) => dist(p.pos, boss.pos) > 5 + boss.combatReach + p.combatReach);
  const pool = far.length >= (is25(world) ? 8 : 3) ? far : all;
  return shuffle(world.rng, pool).slice(0, risingGods(world) ? RISING_GODS.vileGasTargets[is25(world) ? 25 : 10] : 1);
}

function execute(world: World, boss: Unit, event: number): void {
  const ai = his(boss), t = world.time, rng = world.rng, rg = risingGods(world);
  switch (event) {
    case EVENT_BERSERK: // l.178–181
      addAura(world, boss, S.berserk, 1800000, boss);
      emit(world, { e: "say", unit: boss.id, text: FESTERGUT.texts.berserk });
      break;
    case EVENT_INHALE_BLIGHT: // l.182–203
      ai.gas = null;
      if (ai.inhales === 3) {
        emit(world, { e: "say", unit: boss.id, text: FESTERGUT.texts.warnPungentBlight });
        emit(world, { e: "say", unit: boss.id, text: FESTERGUT.texts.pungentBlight });
        startCast(world, boss, S.pungentBlight, 3000, null);
        ai.inhales = 0;
        cancel(ai.timers, EVENT_GAS_SPORE);
        if (rg) schedule(ai.timers, rng, t, EVENT_GAS_SPORE, RISING_GODS.sporeAfterPungent);
        else schedule(ai.timers, rng, t, EVENT_GAS_SPORE, 20000, 25000);
      } else {
        startCast(world, boss, S.inhaleBlight, 3500, null);
        ai.inhales++;
        if (ai.inhales < 3) release(world, boss, ai.inhales as 1 | 2);
      }
      schedule(ai.timers, rng, t, EVENT_INHALE_BLIGHT, RISING_GODS.inhale);
      break;
    case EVENT_GAS_SPORE: { // l.204–210: 69278 on two (three) random players, the tanks among them
      emit(world, { e: "say", unit: boss.id, text: FESTERGUT.texts.warnGasSpore });
      emit(world, { e: "spell", unit: boss.id, spell: S.gasSpore, target: null });
      for (const target of shuffle(rng, players(world)).slice(0, is25(world) ? 3 : 2)) {
        addAura(world, target, S.gasSporeAura, 12000, boss);
        ai.spores.push({ target: target.id, at: t + 12000 });
      }
      if (rg) schedule(ai.timers, rng, t, EVENT_GAS_SPORE, RISING_GODS.gasSpore);
      else schedule(ai.timers, rng, t, EVENT_GAS_SPORE, 40000, 45000);
      // DelayEventsToMax(20s, 1) (EventMap.cpp l.144–158): Vile Gas, if it would come sooner, 20 s from now (Rising Gods: 20.5–23.5 s).
      const gas = ai.timers.find((x) => x.id === EVENT_VILE_GAS), least = rg ? RISING_GODS.vileGasAfterSpore : 20000;
      if (gas && gas.at < t + least) { cancel(ai.timers, EVENT_VILE_GAS); schedule(ai.timers, rng, t, EVENT_VILE_GAS, least, least + (rg ? 3000 : 0)); }
      break;
    }
    case EVENT_VILE_GAS: // l.211–227; Spell.dbc Speed 20
      for (const target of vileGasTargets(world, boss)) {
        emit(world, { e: "spell", unit: boss.id, spell: S.vileGas, target: target.id });
        ai.gasFlying.push({ target: target.id, at: t + (dist(boss.pos, target.pos) / 20) * 1000 });
      }
      if (rg) schedule(ai.timers, rng, t, EVENT_VILE_GAS, RISING_GODS.vileGas[0], RISING_GODS.vileGas[1]);
      else schedule(ai.timers, rng, t, EVENT_VILE_GAS, 28000, 35000);
      break;
    case EVENT_GASTRIC_BLOAT: { // l.228–231: his victim; it always hits (SPELL_ATTR3_ALWAYS_HIT)
      const target = boss.target === null ? null : world.units[boss.target]!;
      if (target?.alive) bloat(world, boss, target);
      if (rg) schedule(ai.timers, rng, t, EVENT_GASTRIC_BLOAT, RISING_GODS.bloat);
      else schedule(ai.timers, rng, t, EVENT_GASTRIC_BLOAT, 15000, 17500);
      break;
    }
    case EVENT_FESTERGUT_GOO: { // l.232–238: NonTankTargetSelector: a random player who is not his victim
      const pool = players(world).filter((p) => p.id !== boss.target && boss.threat[p.id] !== undefined);
      if (pool.length) throwGoo(world, boss, pick(rng, pool));
      schedule(ai.timers, rng, t, EVENT_FESTERGUT_GOO, 15000, 20000);
      break;
    }
  }
}

/** Gastric Bloat, and at ten stacks Gastric Explosion (spell_festergut_gastric_bloat): 10 yd around the tank, in heroic the whole room (72229 radius 50000). */
function bloat(world: World, boss: Unit, target: Unit): void {
  emit(world, { e: "spell", unit: boss.id, spell: S.gastricBloat, target: target.id });
  addStack(world, target, S.gastricBloat, 100000, boss, 10);
  dealDamage(world, boss, target, S.gastricBloat, roll(world, "gastricBloat"));
  if (!target.alive || stacksOf(target, S.gastricBloat) < 10) return;
  removeAura(world, target, S.gastricBloat);
  emit(world, { e: "spell", unit: target.id, spell: S.gastricExplosion, target: target.id });
  const at = { ...target.pos };
  for (const p of players(world)) if (isHeroic(world) || dist(p.pos, at) <= 10) dealDamage(world, boss, p, S.gastricExplosion, roll(world, "gastricExplosion"));
  if (target.alive) kill(world, target, target); // its second effect: INSTAKILL at its caster, the tank himself
}

/** Malleable Goo from Putricide's balcony at a player's place now: 72296, Speed 12, so it lands after the way's length over 12 yd/s. */
function throwGoo(world: World, boss: Unit, target: Unit): void {
  const ai = his(boss), from = FESTERGUT.professor;
  const way = Math.hypot(target.pos.x - from.x, target.pos.y - from.y, (target.z ?? FESTERGUT.z) - from.z);
  emit(world, { e: "spell", unit: professorOr(world, boss), spell: S.malleableGoo, target: null, at: { ...target.pos } });
  ai.goos.push({ id: 1_000_000 + ai.thrown++, x: target.pos.x, y: target.pos.y, at: world.time + (way / 12) * 1000 });
}

/** The goo still in the air: where it will land. */
export const gooPlaces = (world: World): HisState["goos"] => {
  const boss = inWorld(world).find((u) => u.kind === "boss" && u.ai.script === "festergut");
  return boss ? his(boss).goos : [];
};

/** What runs on the players: the gas, the spores, Vile Gas and the goo. */
function hazards(world: World, boss: Unit): void {
  const ai = his(boss), t = world.time;
  if (ai.gasAt !== null && t >= ai.gasAt) {
    ai.gasAt = null;
    release(world, boss, 0);
    // ACTION_FESTERGUT_GAS (l.478–480; its 69125 shows nothing).
    professorSays(world, FESTERGUT.professorTexts.gas);
  }
  if (ai.gas && t >= ai.gas.next) {
    const key = (["gas0", "gas1", "gas2"] as const)[ai.gas.thin];
    ai.gas.next += 2000;
    for (const p of players(world)) shadow(world, boss, p, S.gaseousBlightHit, roll(world, key), true);
  }
  for (const spore of ai.spores.filter((s) => t >= s.at)) {
    const holder = world.units[spore.target]!;
    // 69279 triggers 69290 with its only tick, at its end: not when its holder died before.
    if (!holder.alive) continue;
    emit(world, { e: "spell", unit: holder.id, spell: S.blightedSpores, target: null });
    for (const p of players(world)) {
      if (dist(p.pos, holder.pos) > FESTERGUT.sporeRadius) continue;
      addStack(world, p, S.blightedSpores, 6000, boss, 5);
      const dot = ai.blighted.find((d) => d.target === p.id);
      if (dot) { dot.left = 6; dot.next = t + 1000; } else ai.blighted.push({ target: p.id, next: t + 1000, left: 6 });
    }
  }
  ai.spores = ai.spores.filter((s) => t < s.at && world.units[s.target]!.alive);
  for (const dot of ai.blighted) {
    if (t < dot.next) continue;
    const p = world.units[dot.target]!;
    dot.next += 1000;
    dot.left--;
    if (p.alive) shadow(world, boss, p, S.blightedSpores, roll(world, "blightedSpores") * Math.max(1, stacksOf(p, S.blightedSpores)), true);
    if (dot.left === 0 && p.alive) { // spell_festergut_blighted_spores_aura (l.340–362): one Inoculated, once in 10 s
      removeAura(world, p, S.blightedSpores);
      if (t - (ai.inoculatedAt[p.id] ?? -Infinity) >= 10000) { ai.inoculatedAt[p.id] = t; addStack(world, p, S.inoculated, 120000, p, 3); }
    }
  }
  ai.blighted = ai.blighted.filter((d) => d.left > 0 && world.units[d.target]!.alive);
  for (const flying of ai.gasFlying.filter((g) => t >= g.at)) {
    const at = world.units[flying.target]!.pos;
    for (const p of players(world)) {
      if (dist(p.pos, at) > FESTERGUT.vileGasRadius) continue;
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
    // 69244 (targets 22, 30: the caster's allies around him): whoever stands within 8 yd of him, not himself (Rising Gods: none without a neighbour).
    emit(world, { e: "spell", unit: p.id, spell: S.vileGasSpew, target: null });
    for (const other of players(world)) if (other !== p && dist(other.pos, p.pos) <= FESTERGUT.vileGasRadius) dealDamage(world, boss, other, S.vileGasSpew, roll(world, "vileGasSpew"));
  }
  ai.vile = ai.vile.filter((d) => d.left > 0 && world.units[d.target]!.alive);
  for (const goo of ai.goos.filter((g) => t >= g.at)) {
    emit(world, { e: "spell", unit: boss.id, spell: S.malleableGooHit, target: null, at: { x: goo.x, y: goo.y } }); // where it lands, met or not
    for (const p of players(world)) if (dist(p.pos, goo) <= FESTERGUT.gooRadius) {
      dealDamage(world, boss, p, S.malleableGooHit, roll(world, "malleableGoo"));
      if (p.alive) addAura(world, p, S.malleableGooHit, 20000, boss);
    }
  }
  ai.goos = ai.goos.filter((g) => t < g.at);
}

/** Inhaled Blight's bonus a stack: 69166 +25 %, with 25 players 71912 +30 % (SpellDifficulty.dbc: the heroic columns are empty, so the size decides). */
const inhaled = (world: World, boss: Unit): number => 1 + stacksOf(boss, S.inhaledBlight) * (is25(world) ? 0.3 : 0.25);

function finishCast(world: World, boss: Unit, spell: number): void {
  const ai = his(boss);
  if (spell === S.inhaleBlight) addStack(world, boss, S.inhaledBlight, Infinity, boss, 3);
  else if (spell === S.pungentBlight) { // spell_festergut_pungent_blight (l.262–310)
    emit(world, { e: "spell", unit: boss.id, spell: S.pungentBlight, target: null });
    for (const p of players(world)) {
      shadow(world, boss, p, S.pungentBlight, roll(world, "pungentBlight"));
      if (p.alive) removeAura(world, p, S.inoculated);
    }
    removeAura(world, boss, S.inhaledBlight);
    release(world, boss, 0); // ACTION_FESTERGUT_GAS
  }
  // Rising Gods: the next Gastric Bloat no sooner than 1.3 s after a cast.
  const next = ai.timers.find((x) => x.id === EVENT_GASTRIC_BLOAT);
  if (risingGods(world) && next && next.at < world.time + RISING_GODS.bloatAfterCast) {
    cancel(ai.timers, EVENT_GASTRIC_BLOAT);
    schedule(ai.timers, world.rng, world.time, EVENT_GASTRIC_BLOAT, RISING_GODS.bloatAfterCast);
  }
}

/** JustDied (l.141–147). */
export function died(world: World, unit: Unit): void {
  if (unit.kind !== "boss" || unit.ai.script !== "festergut") return;
  emit(world, { e: "say", unit: unit.id, text: FESTERGUT.texts.death });
  professorSays(world, FESTERGUT.professorTexts.death, 4000); // l.476
}

/** UpdateAI (l.166–245). */
export const festergutAI: System = (world) => {
  for (const boss of inWorld(world)) {
    if (boss.kind !== "boss" || boss.ai.script !== "festergut" || !boss.alive) continue;
    const ai = his(boss);
    if (!ai.engaged) {
      if (!world.run || world.run.counting) continue;
      const attacker = victim(world, boss);
      const by = attacker !== null ? world.units[attacker]! : raidUnits(world).find((p) => p.alive && !isUnattackable(p) && dist(p.pos, boss.pos) <= aggroRange(boss, p));
      if (!by) continue;
      engage(world, boss, by);
    }
    hazards(world, boss);
    const victimId = updateVictim(world, boss, false);
    if (victimId === null) continue;
    const done = endCast(world, boss);
    if (done) finishCast(world, boss, done.spell);
    if (!boss.cast) {
      const event = due(ai.timers, world.time);
      if (event !== null) execute(world, boss, event);
    }
    if (boss.cast) continue;
    const target = world.units[victimId]!;
    const berserk = hasAura(boss, S.berserk), bonus = inhaled(world, boss);
    // Inhaled Blight's MOD_ATTACKSPEED 9 divides the swing time, as Berserk's melee haste 138 does.
    if (melee(world, boss, target, FESTERGUT.attackTime / bonus / (berserk ? 2.5 : 1)) && target.alive) {
      const weapon = rollWeapon(world.rng, {
        base: FESTERGUT.weapon.base, attackPower: creatureAttackPower(boss, FESTERGUT.weapon.attackPower),
        damageModifier: meleeModifier(world, "festergut", FESTERGUT.damageModifier), attackTime: FESTERGUT.attackTime,
      });
      strikeHit(world, boss, target, weapon * bonus * (berserk ? 10 : 1));
    }
  }
};
