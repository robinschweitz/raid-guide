// Deathbringer Saurfang, ported from AzerothCore's script
// (.pb-build/src/server/scripts/Northrend/IcecrownCitadel/boss_deathbringer_saurfang.cpp, "l." below)
// with the spell data from Spell.dbc (tools/spell-dump.ts). 10-player normal; the intro and outro
// (the gunship's captains) are left out: the run starts with him engaged. Figures marked [I] are
// inferred and wait for calibration (AzerothCore runs, Rising Gods logs).

import { addUnit, despawn, despawnSummons, emit, inWorld, type System } from "../../world.ts";
import type { Unit, World } from "../../types.ts";
import { isHeroic } from "../../types.ts";
import { schedule, due, type Timer } from "../../timers.ts";
import { next, pick, range } from "../../rng.ts";
import { dist, offset, type Vec } from "../../geometry.ts";
import { addAura, addThreat, ENGAGE, aggroRange, dealDamage, hasAura, heal, strike, throughArmor, victim } from "../../combat.ts";
import { endCast, melee, startCast, updateVictim } from "../../creature.ts";
import { raidUnits, zoneUnits } from "../../pet.ts";
import { ground } from "./ground.ts";

export const SAURFANG = {
  entry: 37813,
  level: 83,
  /** creature_model_info 30790 CombatReach 0, so DEFAULT_COMBAT_REACH 1.5 (ObjectMgr.cpp l.1763). */
  combatReach: 1.5,
  /** creature_classlevelstats level 83 class 4 basehp2 13945 × HealthModifier 630 (creature 201122: 8785350). */
  health: 13945 * 630,
  /** 7 yd/s × speed_run 1.42857. */
  runSpeed: 7 * 1.42857,
  /** creature_template BaseAttackTime. */
  attackTime: 1000,
  /**
   * One swing's weapon damage before armour (Creature::SelectLevel, Creature.cpp l.1556–1557: the base
   * to 1.5 times it; Creature::UpdateDamagePhysical, StatSystem.cpp l.1163–1172: plus attack power / 14
   * × BaseVariance 1, times DamageModifier 50.5): creature_classlevelstats level 83 class 4,
   * damage_exp2 177.074, attackpower 805.
   */
  weapon: { min: (177.074 + 805 / 14) * 50.5, max: (177.074 * 1.5 + 805 / 14) * 50.5 },
  /**
   * Where he fights: deathbringerPos (l.267), the top of the stairs, where his intro walks him out of
   * the door (MovePoint(POINT_SAURFANG), l.679 and l.1019). His spawn (creature guid 201122,
   * −461.512, 2211.11, 541.197) lies inside the doorway behind it; the intro is left out, so the run
   * starts with him already there, facing the raid (west).
   */
  home: { x: -496.3542, y: 2211.33 } as Vec,
  z: 541.1138,
  facing: 3.14159,
  /** Blood Power is his energy (SetPower(POWER_ENERGY, 0) in Reset): 0 to 100. */
  maxPower: 100,
  spells: {
    bloodPower: 72371,          // +1 % damage done (and size) per point of his energy
    bloodLink: 72178,           // his damage gives him Blood Power (spell_deathbringer_blood_link_aura)
    markOfTheFallenChampion: 72293, // at 100: 1.5 s cast on a player who is no tank (Rising Gods #16112); his melee also hits the marked; a marked death heals him 5 %
    markDamage: 72255,          // 4275–4725 (physical) to every marked player at each swing of his, landed or not (Rising Gods #17939)
    runeOfBlood: 72410,         // on his victim, 20 s: his swings at it leech 5100–6900, healing him tenfold (72409)
    runeLeech: 72409,
    boilingBlood: 72385,        // a random player not his victim, 5000 every 3 s for 15 s
    bloodNovaCast: 72378,       // 1 s cast
    bloodNova: 72380,           // 7600–8400 to its target and everyone within 12 yd of it
    summonBloodBeast: 72172,    // two in 10-player (72172, 72173)
    frenzy: 72737,              // at 30 %: +30 % attack speed
    berserk: 26662,             // +500 % damage
    resistantSkin: 72723,       // the beasts' (−95 % area damage taken [I] not modelled: the bots deal none)
  },
  /** creature_text groups (texts.json). */
  texts: { aggro: 7, mark: 8, bloodBeasts: 9, kill: 10, frenzy: 11, berserk: 12, death: 13 },
  /**
   * creature_template 38508: level 82 class 1 basehp2 13481 × 7.425; its swings as his (damage_exp2
   * 173.024, attackpower 782, DamageModifier 18.4, BaseVariance 1); 1 s swings; 7 × 1.14286 yd/s;
   * creature_model_info 31107 CombatReach 2.
   */
  beast: {
    health: Math.round(13481 * 7.425), weapon: { min: (173.024 + 782 / 14) * 18.4, max: (173.024 * 1.5 + 782 / 14) * 18.4 },
    attackTime: 1000, runSpeed: 7 * 1.14286, combatReach: 2,
  },
} as const;

const S = SAURFANG.spells;

// His events (EventTypes, l.118–143).
export const EVENT_BERSERK = 18, EVENT_SUMMON_BLOOD_BEAST = 19, EVENT_BOILING_BLOOD = 20, EVENT_BLOOD_NOVA = 21, EVENT_RUNE_OF_BLOOD = 22;

interface HisState {
  script: "saurfang";
  engaged: boolean;
  timers: Timer[];
  frenzied: boolean;
  marks: number;
  /** Boiling Blood on its targets: who, the next tick, the end. */
  boiling: { target: number; next: number; until: number }[];
  /** The marked players whose death he has already been healed for. */
  healedFor: number[];
}

const his = (boss: Unit): HisState => boss.ai as unknown as HisState;
const players = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "player" && u.alive);
/**
 * The living units his area spells reach and his aggro sees (S8a2 Task 5): the raid's players and their pets (pet.ts raidUnits). Blood
 * Nova's target (TARGET_UNIT_SRC_AREA_ENEMY, l.1805–1858) and its hit, Boiling Blood's (the same area less his victim, l.1862–1890). The
 * Mark (SelectTarget(Random, 0, 0, true, …) l.563: playerOnly) and the beasts' first target (l.421–428, l.453) stay players.
 */
const units = (world: World): Unit[] => raidUnits(world).filter((u) => u.alive);
const floor = (x: number, y: number, z: number): number => ground(x, y, z) ?? z;

export function spawnSaurfang(world: World, at: Vec = SAURFANG.home, facing: number = SAURFANG.facing): Unit {
  return addUnit(world, {
    kind: "boss", name: "Deathbringer Saurfang", level: SAURFANG.level, pos: at, z: floor(at.x, at.y, SAURFANG.z), facing,
    combatReach: SAURFANG.combatReach, runSpeed: SAURFANG.runSpeed, maxHp: SAURFANG.health,
    power: 0, maxPower: SAURFANG.maxPower,
    ai: { script: "saurfang", engaged: false, timers: [], frenzied: false, marks: 0, boiling: [], healedFor: [] },
  });
}

/** JustEngagedWith (l.367–391). */
export function engage(world: World, boss: Unit, by: Unit): void {
  const ai = his(boss);
  if (ai.engaged) return;
  ai.engaged = true;
  world.combatStart = world.time;
  addThreat(boss, by, 1, ENGAGE);
  for (const p of zoneUnits(world)) addThreat(boss, p, 0); // DoZoneInCombat (l.387; CAI l.142–158: each player, then its pet)
  const t = world.time, rng = world.rng;
  schedule(ai.timers, rng, t, EVENT_SUMMON_BLOOD_BEAST, 30000);
  schedule(ai.timers, rng, t, EVENT_BERSERK, isHeroic(world) ? 360000 : 480000);
  schedule(ai.timers, rng, t, EVENT_BOILING_BLOOD, 15500);
  schedule(ai.timers, rng, t, EVENT_BLOOD_NOVA, 17000);
  schedule(ai.timers, rng, t, EVENT_RUNE_OF_BLOOD, 20000);
  emit(world, { e: "combat", on: true });
  emit(world, { e: "say", unit: boss.id, text: SAURFANG.texts.aggro });
  addAura(world, boss, S.bloodPower, Infinity, boss);
  boss.power = 0;
  boss.swingAt = world.time + SAURFANG.attackTime;
}

/**
 * Blood Link (spell_deathbringer_blood_link_aura, l.1693–1745): a damaging spell of his gives him 1
 * Blood Power (a Boiling Blood tick, Rune of Blood's leech), a Blood Nova hit 2, a beast's landed hit 3
 * (spell_deathbringer_blood_beast_blood_link, l.1954–1972). His plain melee gives none: CheckProc
 * (l.1710–1714) wants a spell, and an auto attack has none (ProcEventInfo::GetSpellInfo, Unit.cpp
 * l.301–307); nor the Mark's damage (its icon 2731). [I] Rising Gods #39091 lists higher gains (Boiling
 * Blood 2, Nova 3, the Rune's application 1, its leech 2, a beast hit 6), perhaps heroic's: calibrate
 * from a Rising Gods log (the 72195 energize events). At 100 the aura's periodic tick marks a player
 * (ACTION_MARK_OF_THE_FALLEN_CHAMPION, l.545–556).
 */
function gainPower(boss: Unit, amount: number): void {
  boss.power = Math.min(SAURFANG.maxPower, (boss.power ?? 0) + amount);
}

/** His damage: Blood Power's +1 % a point, and Berserk's +500 %. */
const his_ = (boss: Unit, amount: number): number => amount * (1 + (boss.power ?? 0) / 100) * (hasAura(boss, S.berserk) ? 6 : 1);

/** A spell of his hitting a player: the damage, and the Blood Power it gives him (Blood Link). */
function hit(world: World, boss: Unit, target: Unit, spell: number, amount: number, power: number): void {
  if (!target.alive) return;
  dealDamage(world, boss, target, spell, amount);
  gainPower(boss, power);
}

/**
 * SelectTarget(Random, 0, 0, true, false): a random living player who is not his victim; with `pool` units (S8a2 Task 5), Boiling Blood's
 * area targets less his victim (l.1862–1890), pets too.
 */
function nonTank(world: World, boss: Unit, exclude: (u: Unit) => boolean = () => false, pool: (world: World) => Unit[] = players): Unit | null {
  const list = pool(world).filter((p) => p.id !== boss.target && boss.threat[p.id] !== undefined && !exclude(p));
  return list.length ? pick(world.rng, list) : null;
}

/**
 * The Mark's target: a random living player who is no tank and not marked yet. AzerothCore leaves out
 * only his victim (l.563: SelectTarget(Random, 0, 0, true, false, -72293); UnitAI.h l.66, the last
 * victim), so the other tank, the Rune of Blood's, could be marked. Rising Gods, the owner's server,
 * fixed that: "Das Mal des gefallenen Champions sollte nun nicht mehr den Offtank treffen" (bug #16112,
 * live 5 Nov 2015: a player who is a tank or holds the Mark is no target). Owner, 22 Nov 2026: their
 * rule, as they know it from the game.
 */
function markTarget(world: World, boss: Unit): Unit | null {
  return nonTank(world, boss, (p) => p.role === "tank" || hasAura(p, S.markOfTheFallenChampion));
}

/**
 * Blood Nova's target (spell_deathbringer_blood_nova_targeting, l.1805–1858): the players sorted
 * farthest first; among those at least 12 yd from him, or at least the 4 farthest (10 in 25-player),
 * one at random.
 */
function novaTarget(world: World, boss: Unit): Unit | null {
  const list = units(world).sort((a, b) => dist(b.pos, boss.pos) - dist(a.pos, boss.pos) || a.id - b.id);
  let atRange = list.findIndex((p) => dist(p.pos, boss.pos) < 12);
  if (atRange < 0) atRange = list.length;
  const count = Math.max(atRange, Math.min(list.length, 4));
  return count ? list[range(world.rng, 0, count - 1)]! : null;
}

/**
 * The Blood Beasts (72172, 72173): two near him (radius 7), rooted 1.5 s, each at a random non-tank (JustSummoned l.421–428).
 * They are in his summons (l.461), so his death despawns them (his `died`).
 */
function summonBeasts(world: World, boss: Unit): void {
  emit(world, { e: "spell", unit: boss.id, spell: S.summonBloodBeast, target: null });
  for (let i = 0; i < 2; i++) {
    const at = offset(boss.pos, boss.facing + (i === 0 ? 1 : -1) * (Math.PI / 2), 7);
    const beast = addUnit(world, {
      kind: "beast", name: "Blood Beast", level: 82, pos: at, z: floor(at.x, at.y, boss.z ?? SAURFANG.z), facing: boss.facing,
      combatReach: SAURFANG.beast.combatReach, runSpeed: SAURFANG.beast.runSpeed, maxHp: SAURFANG.beast.health, summoner: boss.id,
      ai: { script: "beast", rootedUntil: world.time + 1500 },
    });
    addAura(world, beast, S.resistantSkin, Infinity, beast);
    for (const p of zoneUnits(world)) addThreat(beast, p, 0); // DoZoneInCombat (CAI l.142–158)
    const first = nonTank(world, boss);
    if (first) addThreat(beast, first, 1, ENGAGE); // [I] AttackStart's target a point ahead, so the list's ties do not pick another
  }
  emit(world, { e: "say", unit: boss.id, text: SAURFANG.texts.bloodBeasts });
}

function execute(world: World, boss: Unit, event: number): void {
  const ai = his(boss), t = world.time, rng = world.rng;
  switch (event) {
    case EVENT_SUMMON_BLOOD_BEAST: // l.472–482
      summonBeasts(world, boss);
      schedule(ai.timers, rng, t, EVENT_SUMMON_BLOOD_BEAST, 40000);
      break;
    case EVENT_BLOOD_NOVA: { // l.488–493: a 1 s cast at its target
      const target = novaTarget(world, boss);
      if (target) startCast(world, boss, S.bloodNovaCast, 1000, target.id);
      schedule(ai.timers, rng, t, EVENT_BLOOD_NOVA, 20000, 25000);
      break;
    }
    case EVENT_RUNE_OF_BLOOD: { // l.494–497: on his victim
      const target = boss.target === null ? null : world.units[boss.target]!;
      if (target?.alive) {
        emit(world, { e: "spell", unit: boss.id, spell: S.runeOfBlood, target: target.id });
        addAura(world, target, S.runeOfBlood, 20000, boss);
      }
      schedule(ai.timers, rng, t, EVENT_RUNE_OF_BLOOD, 20000, 25000);
      break;
    }
    case EVENT_BOILING_BLOOD: { // l.498–501, spell_deathbringer_boiling_blood l.1862–1890: one in 10-player, not his victim
      const target = nonTank(world, boss, () => false, units);
      if (target) {
        emit(world, { e: "spell", unit: boss.id, spell: S.boilingBlood, target: target.id });
        addAura(world, target, S.boilingBlood, 15000, boss);
        ai.boiling = ai.boiling.filter((b) => b.target !== target.id);
        ai.boiling.push({ target: target.id, next: t + 3000, until: t + 15000 });
      }
      schedule(ai.timers, rng, t, EVENT_BOILING_BLOOD, 15000, 20000);
      break;
    }
    case EVENT_BERSERK: // l.502–505
      addAura(world, boss, S.berserk, 300000, boss);
      emit(world, { e: "say", unit: boss.id, text: SAURFANG.texts.berserk });
      break;
  }
}

/** A cast that went off: Blood Nova at its target, everyone within 12 yd of it hit; or the Mark on its target. */
function finishCast(world: World, boss: Unit, spell: number, targetId: number | null): void {
  const target = targetId === null ? null : world.units[targetId]!;
  if (!target?.alive) return;
  if (spell === S.bloodNovaCast) {
    emit(world, { e: "spell", unit: boss.id, spell: S.bloodNova, target: target.id });
    const amount = his_(boss, range(world.rng, 7600, 8400));
    // Physical (SchoolMask 1): through each one's armour.
    for (const p of units(world)) if (dist(p.pos, target.pos) <= 12) hit(world, boss, p, S.bloodNova, throughArmor(p, boss.level, amount), 2);
  } else if (spell === S.markOfTheFallenChampion) {
    addAura(world, target, S.markOfTheFallenChampion, Infinity, boss);
    emit(world, { e: "say", unit: boss.id, text: SAURFANG.texts.mark });
  }
}

/**
 * One swing at his victim, rolled on the attack table against the victim's sheet (combat.ts strike):
 * a landed swing deals his weapon damage (raised by Blood Power) through armour, gives no Blood Power
 * (Blood Link wants a spell), and on a runed victim procs the Rune's leech. Every swing, landed or not,
 * deals the Mark's damage to every marked player (Rising Gods #17939, after official logs: also when the
 * swing is dodged, parried, blocked or misses; AzerothCore's spell_proc 72256 would want a landed hit).
 */
function swing(world: World, boss: Unit, target: Unit): void {
  if (target.alive) {
    const weapon = SAURFANG.weapon.min + next(world.rng) * (SAURFANG.weapon.max - SAURFANG.weapon.min);
    const outcome = strike(world, boss, target, his_(boss, weapon));
    if (outcome !== "miss" && outcome !== "dodge" && outcome !== "parry" && hasAura(target, S.runeOfBlood) && target.alive) {
      // 72409: physical health leech 5100–6900 (Blood Power raises it, AzerothCore: no attribute against
      // caster modifiers), healing him tenfold what it takes (EffectMultipleValue 10); 1 Blood Power.
      const amount = throughArmor(target, boss.level, his_(boss, range(world.rng, 5100, 6900)));
      hit(world, boss, target, S.runeLeech, amount, 1);
      heal(world, boss, boss, S.runeLeech, amount * 10);
    }
  }
  // 72256 on him procs 72255: 4275–4725 physical, through armour. Raised by Blood Power and Berserk only
  // in heroic (72445, 72446): Rising Gods #17848 and #9029 (the official log's Mark ticks did not grow;
  // AzerothCore would raise them). No Blood Power for it (l.1714, its icon 2731).
  for (const p of players(world)) {
    if (!hasAura(p, S.markOfTheFallenChampion)) continue;
    const amount = range(world.rng, 4275, 4725);
    dealDamage(world, boss, p, S.markDamage, throughArmor(p, boss.level, isHeroic(world) ? his_(boss, amount) : amount));
  }
}

/**
 * His JustDied (boss_deathbringer_saurfang.cpp l.402–412): BossAI::_JustDied first (l.404), whose SummonList::DespawnAll
 * (ScriptedCreature.cpp l.672) despawns the Blood Beasts, alive or corpses (JustSummoned l.461); then his yell (l.407).
 * Not built: the achievement cast, the Mark's removal from the players and the outro (l.405–411).
 */
export function died(world: World, unit: Unit): void {
  if (unit.kind !== "boss" || unit.ai.script !== "saurfang") return;
  despawnSummons(world, unit);
  emit(world, { e: "say", unit: unit.id, text: SAURFANG.texts.death });
}

/** His AI (UpdateAI, l.442–508), Boiling Blood's ticks, the Mark at 100 Blood Power, and a marked death's heal. */
export const saurfangAI: System = (world) => {
  for (const boss of inWorld(world)) {
    if (boss.kind !== "boss" || boss.ai.script !== "saurfang") continue;
    const ai = his(boss);
    if (!boss.alive) continue;
    if (!ai.engaged) {
      if (!world.run || world.run.counting) continue;
      const attacker = victim(world, boss);
      const near = units(world).find((p) => dist(p.pos, boss.pos) <= aggroRange(boss, p));
      const by = attacker !== null ? world.units[attacker]! : near;
      if (!by) continue;
      engage(world, boss, by);
    }
    // A marked player's death heals him 5 % (72293 procs 72260, effect 136 heal percent).
    for (const u of world.units) {
      if (u.kind !== "player" || u.alive || !hasAura(u, S.markOfTheFallenChampion) || ai.healedFor.includes(u.id)) continue;
      ai.healedFor.push(u.id);
      heal(world, boss, boss, 72260, boss.maxHp * 0.05);
    }
    for (const b of ai.boiling) {
      if (world.time < b.next || b.next > b.until) continue;
      b.next += 3000;
      const target = world.units[b.target]!;
      // Physical, no bleed (Spell.dbc 72385 SchoolMask 1, no mechanic): through armour; 1 Blood Power.
      if (target.alive) hit(world, boss, target, S.boilingBlood, throughArmor(target, boss.level, his_(boss, 5000)), 1);
    }
    ai.boiling = ai.boiling.filter((b) => b.until > world.time);
    const victimId = updateVictim(world, boss, false);
    if (victimId === null) continue;
    const done = endCast(world, boss);
    if (done) finishCast(world, boss, done.spell, done.target);
    // The Mark: at full Blood Power (the aura's periodic tick, l.1700–1706), a 1.5 s cast on a random
    // player who is no tank and not marked yet (markTarget); his Blood Power goes to 0 (l.545–556).
    if (!boss.cast && (boss.power ?? 0) >= SAURFANG.maxPower) {
      const target = markTarget(world, boss);
      if (target) {
        ai.marks++;
        boss.power = 0;
        startCast(world, boss, S.markOfTheFallenChampion, 1500, target.id);
      }
    }
    if (!boss.cast) {
      const event = due(ai.timers, world.time);
      if (event !== null) execute(world, boss, event);
    }
    if (boss.cast) continue;
    const target = world.units[victimId]!;
    const interval = SAURFANG.attackTime / (hasAura(boss, S.frenzy) ? 1.3 : 1) / (hasAura(boss, S.berserk) ? 2.5 : 1);
    if (melee(world, boss, target, interval)) swing(world, boss, target);
  }
};

/**
 * The Blood Beasts (npc_icc_blood_beast, l.1909–1950): rooted 1.5 s, then they chase and swing on the
 * attack table (combat.ts strike), and each landed hit gives him 3 Blood Power (72176's proc
 * wants a landed hit: spell_proc HitMask 0, SpellMgr.cpp l.941–953). Scent of Blood is heroic's (l.111).
 */
export const beastsAI: System = (world) => {
  const boss = inWorld(world).find((u) => u.kind === "boss" && u.ai.script === "saurfang");
  for (const unit of inWorld(world)) {
    if (unit.kind !== "beast") continue;
    const ai = unit.ai as { rootedUntil: number; diedAt?: number };
    if (!unit.alive) {
      ai.diedAt ??= world.time;
      if (world.time >= ai.diedAt + 10000) despawn(world, unit); // [I] a corpse's few seconds
      continue;
    }
    if (world.time < ai.rootedUntil) continue;
    const victimId = updateVictim(world, unit, false);
    if (victimId === null) continue;
    const target = world.units[victimId]!;
    if (melee(world, unit, target, SAURFANG.beast.attackTime)) {
      const weapon = SAURFANG.beast.weapon.min + next(world.rng) * (SAURFANG.beast.weapon.max - SAURFANG.beast.weapon.min);
      const outcome = strike(world, unit, target, weapon);
      if (boss?.alive && outcome !== "miss" && outcome !== "dodge" && outcome !== "parry") gainPower(boss, 3);
    }
  }
};

/** His DamageTaken (l.410–418): Frenzy once his health is at 31 % or below. */
export function damageTaken(world: World, _source: Unit, unit: Unit, amount: number): number {
  if (unit.kind !== "boss" || unit.ai.script !== "saurfang") return amount;
  const ai = his(unit);
  if (!ai.frenzied && (unit.hp - amount) / unit.maxHp <= 0.31) {
    ai.frenzied = true;
    addAura(world, unit, S.frenzy, Infinity, unit);
    emit(world, { e: "say", unit: unit.id, text: SAURFANG.texts.frenzy });
  }
  return amount;
}
