// Lord Marrowgar, ported from AzerothCore's script
// (.pb-build/src/server/scripts/Northrend/IcecrownCitadel/boss_lord_marrowgar.cpp, "l." below) with the
// spell data from Spell.dbc (tools/spell-dump.ts) and AzerothCore's SpellInfoCorrections.cpp.
// Figures marked [I] are inferred and wait for calibration (AzerothCore runs, Rising Gods logs).

import { addUnit, despawn, despawnSummons, emit, inWorld, type System } from "../../world.ts";
import type { Unit, World } from "../../types.ts";
import { is25, isHeroic } from "../../types.ts";
import { schedule, cancel, due } from "../../timers.ts";
import { next, shuffle } from "../../rng.ts";
import { angleTo, dist, offset, type Vec } from "../../geometry.ts";
import { addAura, addThreat, ENGAGE, aggroRange, dealDamage, expireAuras, hasAura, isUnattackable, kill, removeAura, strike, threatUpdates, victim } from "../../combat.ts";
import { movePoint, movement, stopMoving } from "../../movement.ts";
import { creatureAttackPower, endCast, melee, rollWeapon, startCast, updateVictim } from "../../creature.ts";
import { raidUnits, zoneUnits } from "../../pet.ts";

export const MARROWGAR = {
  entry: 36612,
  level: 83,
  /**
   * His hitbox: creature_model_info 31119 CombatReach × creature_template_model scale 1. The server
   * takes it as his size in every range check (Object.cpp WorldObject::GetObjectSize returns the
   * combat reach) and in melee range (Unit.cpp GetMeleeRange: both reaches + 4/3, at least 5).
   */
  combatReach: 20.25,
  /** His body: creature_model_info 31119 BoundingRadius × scale 1 (Creature.cpp sets UNIT_FIELD_BOUNDINGRADIUS). */
  boundingRadius: 4.5,
  /**
   * creature_classlevelstats level 83 class 1 basehp2 13945 × creature_template HealthModifier by difficulty: 500 (36612),
   * 1700 (37957), 750 (37958), 2250 (37959) (data/sql/base/db_world/creature_template.sql l.28374, l.29169–29171).
   */
  health: { "10n": 13945 * 500, "25n": 13945 * 1700, "10h": 13945 * 750, "25h": 13945 * 2250 } as Record<World["difficulty"], number>,
  /** 7 yd/s × creature_template speed_run 1.21429. */
  runSpeed: 7 * 1.21429,
  /** creature_template BaseAttackTime. */
  attackTime: 1000,
  /**
   * creature_template DamageModifier by difficulty: 112, 234, 177.82, 352 (the same rows). A swing rolls between
   * (damage_exp2 177.074 + attack power 805 / 14) × modifier and (177.074 × 1.5 + 805 / 14) × modifier (Creature.cpp l.1553–1556:
   * the weapon is base to base × 1.5; StatSystem.cpp l.1163–1171 Creature::CalculateMinMaxDamage with BaseVariance 1 and attack time
   * 1000; creature_classlevelstats level 83 class 1, creature_classlevelstats.sql l.381; Unit.cpp l.3245 urand of the truncated
   * bounds). World.profile "rising-gods" changes 10N's and 25N's (RISING_GODS).
   */
  damageModifier: { "10n": 112, "25n": 234, "10h": 177.82, "25h": 352 } as Record<World["difficulty"], number>,
  /** His spawn, the middle of the rune circle (the module's CIRCLE_MIDDLE). */
  home: { x: -401.4, y: 2211.1 } as Vec,
  /** His spawn's facing, towards the main gate (acore_world.creature guid 200992: orientation 0). */
  facing: 0,
  /** The main gate: nobody east of it is a target (l.90, l.310). */
  gateX: -337,
  spells: {
    boneSlice: 69055,          // Bone Slice (guides call it Saber Lash): 200 % weapon damage (25-man 70814: 300 %), up to 2 targets within 5 yd (SpellInfoCorrections), split (l.641)
    boneStorm: 69076,          // 3 s cast; aura ticks 69075 every 2 s
    boneStormDamage: 69075,    // 6000 (by difficulty: STORM_DAMAGE), 100 yd (SpellInfoCorrections), divided by sqrt(distance − 9) (l.612)
    boneSpikeGraveyard: 69057, // 3 s cast
    impale: 69062,             // 9000 damage and the spike (36619)
    impaled: 69065,            // 10 % of maximum health every second until the spike dies
    coldflame: 69140,          // the line's head
    coldflameStorm: 72705,     // four heads on the diagonals
    coldflameDamage: 69146,    // ground effect: 6000 a second (by difficulty: COLDFLAME_DAMAGE) within 3 yd (corrected from 5), 3 s
    berserk: 26662,            // +500 % damage, +150 % haste, 5 min
  },
  /** creature_template 36619 and its difficulty entries 38233, 38459, 38460: basehp2 12600 × HealthModifier 3.1, 5.1, 9, 9 (the other two spikes of 25 players, 38712 and 38711: 5 in 38970 and 38973). */
  spikeHealth: { "10n": 12600 * 3.1, "25n": 12600 * 5.1, "10h": 12600 * 9, "25h": 12600 * 9 },
  texts: { aggro: 1, boneStorm: 2, boneSpike: 3, kill: 4, berserk: 6, emoteBoneStorm: 7 },
} as const;

const S = MARROWGAR.spells;

// The AI's events (l.53–64).
/**
 * The spells' variants by difficulty (SpellDifficulty.dbc; SpellMgr::GetSpellIdForDifficulty, SpellMgr.cpp l.564–568, falls
 * back from a heroic mode without its own entry to the normal one of its size). Spell.dbc base points: Bone Slice 69055/70814
 * (200/300 % weapon damage, no heroic entries), Bone Storm 69075/70834/70835/70836, Coldflame 69146/70823/70824/70825. Rising
 * Gods' 25N logs show 70814, 70834 and 70823, with Coldflame ticks up to 8820 (tests/fixtures/uwu/lord-marrowgar). The stream
 * names the 10-normal id, as Deathwhisper's does.
 */
/**
 * Rising Gods' differences from AzerothCore (World.profile "rising-gods"), from 24 kills of November and December 2026
 * (tests/fixtures/uwu/lord-marrowgar: 6 in each mode; tools/uwu-fetch.ts) [Fable, 12 Dec 2026]:
 * - firstSpikes: the first Impaled lands at 18.0–18.1 s in 23 of 24 kills (one 10H at 18.6), so Bone Spike Graveyard is cast
 *   at a fixed 15 s (AzerothCore: 10–15 s, l.118). The later intervals, 15.3–19.9 s, match its 15–20 s.
 * - storm: every complete storm lasts 20.0 s in 10N and 25N (11 ticks a player; Bone Slice is back 11.3–12.8 s after the last
 *   tick, so the storm really ends there) and 30.0 s in 10H and 25H: by mode, not AzerothCore's by size (20/30, l.205).
 * - damageModifier, calibrated (tools/uwu-calibrate.ts, 36 evenings of December 2026 on uwu-logs: each creature's own swings
 *   (asked for by its guid) before mitigation, over its tank's share of a physical hit from Saurfang's Blood Nova that evening (no
 *   armour guessed), over the weapon's mean at the attack power its debuffs leave (Vindication −574; a swing under a
 *   talent-dependent AP debuff, two of them, or an aura change within 100 ms is left out; whole absorbs too), divided by its own
 *   damage buffs (Vampiric Might ×1.25, Dark Transformation ×2, Saurfang's Blood Power): the value is the median of the tanks'
 *   medians; it replaces AzerothCore's with 3 tanks or more, 10 swings or more and AzerothCore's outside the tanks' medians (with 6
 *   tanks or more the farthest one left out) [Fable, 13 Dec 2026]): 10N 127.2 (the tanks' medians 118.5–135.8; 31 swings, 6 tanks), 25N
 *   203.6 (194.4–208.0; 24, 4); 10H 214.0 (175.0–222.8; 17, 3) and 25H 351.1 (316.6–364.5; 44, 6) keep AzerothCore's 177.82 and
 *   352, which lie inside.
 * - stormTargets: he charges the farthest player, with 25 as with 10 (AzerothCore: with 25 a random one of the two farthest). A tick of the storm
 *   falls with the distance, so the logs show whom he stands at: in 21 storms with 25 players the first charge went to a lone player far away (often
 *   a hunter) in all but one, and later he only passed the stack (one tick) and never stayed in it, where the second farthest would have been every
 *   other time in a raid with one bait a side [I, 29 Dec 2026; the owner sees the same in the game].
 * - coldflame25h: a 25H tick most often 12589 (138 of 448), 25N's most often 7760 = 8000 × 0.97 and 10H's 9000 = its base:
 *   12589 / 0.97 ≈ 13000, where Spell.dbc 70825 has 11000 (no taken modifier lifts 11000 to 12589 in so many ticks).
 */
export const RISING_GODS = {
  firstSpikes: 15000,
  storm: { "10n": 20000, "25n": 20000, "10h": 30000, "25h": 30000 },
  damageModifier: { "10n": 127.2, "25n": 203.6 } as Partial<Record<World["difficulty"], number>>,
  stormTargets: 1,
  coldflame25h: 13000,
} as const;

/** His DamageModifier on this run (MARROWGAR.damageModifier, RISING_GODS). */
function damageModifier(world: World): number {
  const d = world.difficulty;
  return (world.profile === "rising-gods" ? RISING_GODS.damageModifier[d] : undefined) ?? MARROWGAR.damageModifier[d];
}

/** One roll of his weapon damage before armour (MARROWGAR.damageModifier's formula), at the attack power his debuffs leave. */
function weaponRoll(world: World, boss: Unit): number {
  return rollWeapon(world.rng, { base: 177.074, attackPower: creatureAttackPower(boss, 805), damageModifier: damageModifier(world), attackTime: 1000 });
}

/** Bone Storm's length: _boneStormDuration RAID_MODE(20000, 30000, 20000, 30000) (l.205), Rising Gods' by mode (RISING_GODS.storm). */
function stormDuration(world: World): number {
  if (world.profile === "rising-gods") return RISING_GODS.storm[world.difficulty];
  return is25(world) ? 30000 : 20000;
}

export const SLICE_PCT: Record<World["difficulty"], number> = { "10n": 200, "25n": 300, "10h": 200, "25h": 300 };
/**
 * Bone Slice's MaxAffectedTargets (Spell.dbc 69055: 2, 70814: 3; read 21 Dec 2026, tools/spell-dump.ts): the victim and the nearest
 * others within 5 yd share it. Before, two in every mode: in 25 the third share fell on nobody and two tanks took 150 % each.
 */
export const SLICE_TARGETS: Record<World["difficulty"], number> = { "10n": 2, "25n": 3, "10h": 2, "25h": 3 };
export const STORM_DAMAGE: Record<World["difficulty"], number> = { "10n": 6000, "25n": 6000, "10h": 12000, "25h": 14000 };
export const COLDFLAME_DAMAGE: Record<World["difficulty"], number> = { "10n": 6000, "25n": 8000, "10h": 9000, "25h": 11000 };
/** A Coldflame tick on this run (Spell.dbc 69146/70823/70824/70825; RISING_GODS.coldflame25h). */
export function coldflameDamage(world: World): number {
  return world.profile === "rising-gods" && world.difficulty === "25h" ? RISING_GODS.coldflame25h : COLDFLAME_DAMAGE[world.difficulty];
}

export const EVENT_ENABLE_BONE_SLICE = 1, EVENT_SPELL_BONE_SPIKE_GRAVEYARD = 2, EVENT_SPELL_COLDFLAME = 3,
  EVENT_SPELL_COLDFLAME_BONE_STORM = 4, EVENT_WARN_BONE_STORM = 5, EVENT_BEGIN_BONE_STORM = 6,
  EVENT_BONE_STORM_MOVE = 7, EVENT_END_BONE_STORM = 8, EVENT_ENRAGE = 9;

/** The boss AI's state in unit.ai. */
interface MarrowgarState {
  script: "marrowgar";
  engaged: boolean;
  timers: { id: number; at: number }[];
  boneSlice: boolean;
  lastSliceTargets: number[];
  arrived?: number;
  /** The next Bone Storm damage tick (the aura's 2 s period). */
  stormTickAt?: number;
  /** Charges that arrived in this storm, and the player the current one runs at (for the director's
   * "storm-first" and the Disengage reaction, as the module's StormChargesArrived/StormChargeTarget). */
  stormCharges: number;
  chargeTarget: number | null;
  /** REACT_PASSIVE from Bone Storm's warning to its end (l.197, l.243): no victim, no chase. */
  passive?: boolean;
}

const state = (boss: Unit): MarrowgarState => boss.ai as unknown as MarrowgarState;

export function spawnMarrowgar(world: World, at: Vec = MARROWGAR.home, facing = 0): Unit {
  return addUnit(world, {
    kind: "boss", name: "Lord Marrowgar", level: MARROWGAR.level, pos: at, facing,
    combatReach: MARROWGAR.combatReach, runSpeed: MARROWGAR.runSpeed, maxHp: MARROWGAR.health[world.difficulty],
    ai: { script: "marrowgar", engaged: false, timers: [], boneSlice: false, lastSliceTargets: [], stormCharges: 0, chargeTarget: null },
  });
}

/**
 * The pull (JustEngagedWith, l.131, with Reset's timers, l.113–129). `start` is the training's start
 * recipe (the module's Start::Storm / Start::Spikes): Bone Storm or the spikes 5 s after the pull.
 */
export function engage(world: World, boss: Unit, by: Unit, start = "pull"): void {
  const ai = state(boss);
  if (ai.engaged) return;
  ai.engaged = true;
  world.combatStart = world.time;
  addThreat(boss, by, 1, ENGAGE);
  for (const unit of zoneUnits(world)) addThreat(boss, unit, 0); // DoZoneInCombat (l.135; CAI l.142–158: each player, then its pet)
  const t = world.time, rng = world.rng, timers = ai.timers;
  schedule(timers, rng, t, EVENT_ENABLE_BONE_SLICE, 10000);
  if (start === "spikes") schedule(timers, rng, t, EVENT_SPELL_BONE_SPIKE_GRAVEYARD, 5000);
  else if (world.profile === "rising-gods") schedule(timers, rng, t, EVENT_SPELL_BONE_SPIKE_GRAVEYARD, RISING_GODS.firstSpikes);
  else schedule(timers, rng, t, EVENT_SPELL_BONE_SPIKE_GRAVEYARD, 10000, 15000);
  schedule(timers, rng, t, EVENT_SPELL_COLDFLAME, 5000);
  if (start === "storm") schedule(timers, rng, t, EVENT_WARN_BONE_STORM, 5000);
  else schedule(timers, rng, t, EVENT_WARN_BONE_STORM, 45000, 50000);
  schedule(timers, rng, t, EVENT_ENRAGE, 600000);
  emit(world, { e: "combat", on: true });
  emit(world, { e: "say", unit: boss.id, text: MARROWGAR.texts.aggro });
  boss.swingAt = world.time + MARROWGAR.attackTime;
}

/** The storm's charge count and current charge target (the module's training AI accessors). */
export const stormCharges = (boss: Unit): number => state(boss).stormCharges;
export const chargeTarget = (boss: Unit): number | null => state(boss).chargeTarget;

const players = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "player" && u.alive);
/**
 * The living units an area spell of his reaches and his aggro sees (S8a2 Task 5): the raid's players and their pets (pet.ts raidUnits). His
 * script's own player lists stay players: BoneStormMoveTargetSelector (l.75–98: IsPlayer), Coldflame's SelectTarget(…, true, …) (l.487–497:
 * playerOnly), Bone Spike Graveyard's map players (l.537–571). A player
 * holding MOD_UNATTACKABLE (combat.ts isUnattackable: Spirit of Redemption) is none of them: no valid attack target (_IsValidAttackTarget
 * U l.10593), no acceptable one (Creature::_IsTargetAcceptable CR l.2629), offline on the list SelectTarget reads (UnitAI.h l.290–308). Bone Spike Graveyard's map players are not
 * threat-list ones (IsAlive alone, l.550): it keeps her.
 */
const units = (world: World): Unit[] => raidUnits(world).filter((u) => u.alive && !isUnattackable(u));

/** BoneStormMoveTargetSelector (l.75–98): players within 175 yd, west of the gate, not his victim. */
function stormTarget(world: World, boss: Unit): Unit | null {
  // BoneStormMoveTargetSelector (l.74–96) leaves out GetVictim(), but while he is passive UpdateVictim
  // has stopped his attack (CreatureAI.cpp l.377–378, AttackStop), so he has none and the main tank
  // can be charged like anyone else.
  const victimId = victim(world, boss);
  const candidates = players(world)
    .filter((p) => dist(p.pos, boss.pos) <= 175 && p.pos.x <= MARROWGAR.gateX && p.id !== boss.target && !isUnattackable(p))
    .sort((a, b) => dist(b.pos, boss.pos) - dist(a.pos, boss.pos) || a.id - b.id);
  // SelectTargetList(…, Is25ManRaid() ? 2 : 1, MaxDistance) and a random one of them (l.221–225); Rising Gods: RISING_GODS.stormTargets.
  const top = candidates.slice(0, world.profile === "rising-gods" ? RISING_GODS.stormTargets : is25(world) ? 2 : 1);
  if (top.length) return top.length === 1 ? top[0]! : top[Math.floor(next(world.rng) * top.length)]!;
  const fallback = victimId === null ? null : world.units[victimId]!;
  return fallback && fallback.pos.x <= MARROWGAR.gateX ? fallback : null;
}

/**
 * spell_marrowgar_coldflame (l.487–497): SelectTarget(Random, 0, -1.0f, true, false, -SPELL_IMPALED),
 * a random target on his threat list farther than his object size and not impaled; with none, a random
 * one of any distance.
 */
function coldflameTarget(world: World, boss: Unit): Unit | null {
  const listed = players(world).filter((p) => boss.threat[p.id] !== undefined && !isUnattackable(p));
  const outside = listed.filter((p) => dist(p.pos, boss.pos) > boss.combatReach && !hasAura(p, S.impaled));
  const pool = outside.length ? outside : listed;
  return pool.length ? pool[Math.floor(next(world.rng) * pool.length)]! : null;
}

/**
 * A Coldflame head (npc_coldflame, l.319–362): every 450 ms it leaves a burning patch and steps 5 yd; 12 s. He summons it
 * (69138 and the storm's, SPELL_EFFECT_SUMMON 36672), so it is in his summons (BossAI::JustSummoned, ScriptedCreature.cpp
 * l.729–733) and his death despawns it (`died`).
 */
function spawnColdflame(world: World, boss: Unit, at: Vec, facing: number): void {
  addUnit(world, {
    kind: "coldflame", name: "Coldflame", pos: at, facing, maxHp: 1, summoner: boss.id,
    ai: { head: true, born: world.time, nextStep: world.time + 450, until: world.time + 12000, source: boss.id },
  });
}

/**
 * The burning patch (69147 → 69146): COLDFLAME_DAMAGE a second within 3 yd, three ticks. The head casts 69147, whose TRIGGER_SPELL 69146
 * (Spell.dbc) makes the dynamic object, so the head is the ticks' caster (`tickCaster`: their hit roll, combat.ts dealDamage; `ai.caster` is the runner's state); the module
 * deals the damage as his (`source`).
 */
function spawnPatch(world: World, head: Unit): void {
  addUnit(world, {
    kind: "coldflame", name: "Coldflame", pos: head.pos, facing: head.facing, maxHp: 1,
    ai: { patch: true, born: world.time, nextTick: world.time + 1000, until: world.time + 3000, source: head.ai.source, tickCaster: head.id },
  });
}

function castSpell(world: World, boss: Unit, spell: number, ms: number, target: number | null): void {
  startCast(world, boss, spell, ms, target);
}

/** Bone Spike Graveyard's hit (spell_marrowgar_bone_spike_graveyard, l.537–571). */
function boneSpikes(world: World, boss: Unit): void {
  const ai = state(boss);
  const victimId = victim(world, boss);
  const valid = players(world).filter((p) =>
    dist(p.pos, boss.pos) < 150 && !hasAura(p, S.impaled) && p.id !== victimId && !ai.lastSliceTargets.includes(p.id));
  const count = is25(world) ? 3 : 1;
  for (const target of shuffle(world.rng, valid).slice(0, count)) {
    emit(world, { e: "spell", unit: target.id, spell: S.impale, target: target.id }); // he casts it himself (boss_lord_marrowgar.cpp l.566)
    dealDamage(world, boss, target, S.impale, 9000);
    if (!target.alive) continue;
    addAura(world, target, S.impaled, Infinity, boss);
    stopMoving(world, target);
    addUnit(world, { kind: "spike", name: "Bone Spike", level: 80, pos: target.pos, maxHp: Math.ceil(MARROWGAR.spikeHealth[world.difficulty]), ai: { impaled: target.id, nextTick: world.time + 1000 } });
  }
  if (count && valid.length) emit(world, { e: "say", unit: boss.id, text: MARROWGAR.texts.boneSpike });
}

function execute(world: World, boss: Unit, event: number): void {
  const ai = state(boss), timers = ai.timers, t = world.time, rng = world.rng;
  const storm = hasAura(boss, S.boneStorm);
  switch (event) {
    case EVENT_ENABLE_BONE_SLICE:
      ai.boneSlice = true;
      break;
    case EVENT_SPELL_BONE_SPIKE_GRAVEYARD: // l.175–181
      if (isHeroic(world) || !storm) castSpell(world, boss, S.boneSpikeGraveyard, storm ? 0 : 3000, null);
      schedule(timers, rng, t, EVENT_SPELL_BONE_SPIKE_GRAVEYARD, 15000, 20000);
      break;
    case EVENT_SPELL_COLDFLAME: { // l.183–187
      if (!storm) {
        const target = coldflameTarget(world, boss);
        if (target) {
          // HandleScriptEffect (l.499–519): half his object size out towards the target; he turns to it.
          const angle = angleTo(boss.pos, target.pos);
          boss.facing = angle;
          emit(world, { e: "spell", unit: boss.id, spell: S.coldflame, target: target.id });
          spawnColdflame(world, boss, offset(boss.pos, angle, boss.combatReach / 2), angle);
        }
      }
      schedule(timers, rng, t, EVENT_SPELL_COLDFLAME, 5000);
      break;
    }
    case EVENT_SPELL_COLDFLAME_BONE_STORM: // spell_marrowgar_coldflame_bonestorm (l.583–600)
      emit(world, { e: "spell", unit: boss.id, spell: S.coldflameStorm, target: null });
      for (let i = 0; i < 4; i++) {
        const angle = Math.PI / 4 + i * (Math.PI / 2);
        spawnColdflame(world, boss, offset(boss.pos, angle, 2.5), angle);
      }
      break;
    case EVENT_WARN_BONE_STORM: // l.191–202
      ai.boneSlice = false;
      emit(world, { e: "say", unit: boss.id, text: MARROWGAR.texts.emoteBoneStorm });
      emit(world, { e: "say", unit: boss.id, text: MARROWGAR.texts.boneStorm });
      stopMoving(world, boss);
      castSpell(world, boss, S.boneStorm, 3000, null);
      ai.passive = true; // SetReactState(REACT_PASSIVE), l.197
      schedule(timers, rng, t, EVENT_WARN_BONE_STORM, 90000, 95000);
      schedule(timers, rng, t, EVENT_BEGIN_BONE_STORM, 3050);
      break;
    case EVENT_BEGIN_BONE_STORM: { // l.203–211
      const duration = stormDuration(world);
      const aura = boss.auras.find((a) => a.spell === S.boneStorm);
      if (aura) aura.until = t + duration;
      schedule(timers, rng, t, EVENT_BONE_STORM_MOVE, 0);
      schedule(timers, rng, t, EVENT_END_BONE_STORM, duration + 1);
      ai.stormCharges = 0;
      break;
    }
    case EVENT_BONE_STORM_MOVE: { // l.212–238
      if (boss.move.kind === "point") { schedule(timers, rng, t, EVENT_BONE_STORM_MOVE, world.step); break; }
      schedule(timers, rng, t, EVENT_BONE_STORM_MOVE, 5000);
      const target = stormTarget(world, boss);
      if (target) { movePoint(world, boss, target.pos, 25, 1337, target.id); ai.chargeTarget = target.id; }
      break;
    }
    case EVENT_END_BONE_STORM: // l.240–249
      ai.passive = false; // SetReactState(REACT_AGGRESSIVE), l.243
      stopMoving(world, boss);
      cancel(timers, EVENT_BONE_STORM_MOVE);
      ai.chargeTarget = null;
      schedule(timers, rng, t, EVENT_ENABLE_BONE_SLICE, 10000);
      if (!isHeroic(world)) { cancel(timers, EVENT_SPELL_BONE_SPIKE_GRAVEYARD); schedule(timers, rng, t, EVENT_SPELL_BONE_SPIKE_GRAVEYARD, 15000, 20000); }
      break;
    case EVENT_ENRAGE: // l.250–253
      addAura(world, boss, S.berserk, 300000, boss);
      emit(world, { e: "say", unit: boss.id, text: MARROWGAR.texts.berserk });
      break;
  }
}

/** A cast that went off (creature.ts endCast): its effect. */
function finishCast(world: World, boss: Unit, spell: number): void {
  if (spell === S.boneStorm) {
    addAura(world, boss, S.boneStorm, 60000, boss); // DBC duration; BEGIN sets 20/30 s
    // 69076 has SPELL_ATTR5_EXTRA_INITIAL_PERIOD (AttributesEx5 0x200, SharedDefines.h l.564): its periodic timer starts at 0, so
    // the first 69075 tick comes at apply, then every 2 s (SpellAuraEffects.cpp l.674–677). Rising Gods: 11 ticks a player in a
    // 20 s storm (tests/fixtures/uwu/lord-marrowgar).
    state(boss).stormTickAt = world.time;
  }
  else if (spell === S.boneSpikeGraveyard) boneSpikes(world, boss);
}

/** One melee swing: Bone Slice once enabled (l.259–268), else a plain hit. */
function swing(world: World, boss: Unit, target: Unit): void {
  const ai = state(boss);
  const berserk = hasAura(boss, S.berserk) ? 6 : 1;
  if (ai.boneSlice) {
    // SLICE_PCT of weapon damage on up to SLICE_TARGETS targets within 5 yd of the victim, split between them (l.636–647).
    const hit = units(world).filter((p) => dist(p.pos, target.pos) <= 5).sort((a, b) => dist(a.pos, target.pos) - dist(b.pos, target.pos) || a.id - b.id).slice(0, SLICE_TARGETS[world.difficulty]);
    ai.lastSliceTargets = hit.map((p) => p.id);
    emit(world, { e: "spell", unit: boss.id, spell: S.boneSlice, target: target.id });
    // [I] Bone Slice rolled on the attack table like a swing (a melee spell can be dodged, parried, blocked).
    for (const p of hit) strike(world, boss, p, (weaponRoll(world, boss) * SLICE_PCT[world.difficulty] / 100 * berserk) / hit.length, S.boneSlice);
  } else {
    ai.lastSliceTargets = [];
    strike(world, boss, target, weaponRoll(world, boss) * berserk);
  }
}

/**
 * His JustDied (l.279–283): BossAI::_JustDied (l.282), whose SummonList::DespawnAll (ScriptedCreature.cpp l.672)
 * despawns the Coldflame heads still running. Not built: his yell (l.281). The Bone Spikes are their victims' summons, not
 * his: each lets its victim go at its next update (marrowgarHazards).
 */
export function died(world: World, unit: Unit): void {
  if (unit.kind !== "boss" || unit.ai.script !== "marrowgar") return;
  despawnSummons(world, unit);
}

/** The boss AI (UpdateAI, l.158–269). */
export const marrowgarAI: System = (world) => {
  for (const boss of inWorld(world)) {
    if (boss.kind !== "boss" || boss.ai.script !== "marrowgar" || !boss.alive) continue;
    const ai = state(boss);
    if (!ai.engaged) {
      // Before the pull: idle through a training countdown; then engaged by whoever hurts or taunts him
      // first, or comes within his aggro range (Creature::GetAggroRange, centre to centre).
      if (!world.run || world.run.counting) continue;
      const attacker = victim(world, boss);
      const near = units(world).find((p) => dist(p.pos, boss.pos) <= aggroRange(boss, p));
      const by = attacker !== null ? world.units[attacker]! : near;
      if (!by) continue;
      engage(world, boss, by, world.run.start);
    }
    // UpdateVictim (CreatureAI.cpp l.350–380): the top of his threat list, but none while passive.
    const victimId = updateVictim(world, boss, !!ai.passive);
    if (victimId === null && !ai.passive) continue;
    if (ai.arrived === 1337) { // MovementInform (l.271–277)
      delete ai.arrived;
      ai.stormCharges++;
      ai.chargeTarget = null;
      schedule(ai.timers, world.rng, world.time, EVENT_SPELL_COLDFLAME_BONE_STORM, 0);
    }
    const done = endCast(world, boss);
    if (done) finishCast(world, boss, done.spell);
    if (!boss.cast) {
      const event = due(ai.timers, world.time);
      if (event !== null) execute(world, boss, event);
    }
    if (boss.cast) continue;
    const storm = hasAura(boss, S.boneStorm);
    if (storm) {
      // The aura's periodic trigger (69076 → 69075 every 2 s), weaker with distance (l.612–618).
      if (ai.stormTickAt !== undefined && world.time >= ai.stormTickAt) {
        ai.stormTickAt += 2000;
        for (const p of units(world)) {
          const d = dist(p.pos, boss.pos);
          if (d > 100) continue;
          dealDamage(world, boss, p, S.boneStormDamage, STORM_DAMAGE[world.difficulty] / Math.max(Math.sqrt(Math.max(d - 9, 0)), 1));
        }
      }
      continue;
    }
    if (victimId === null) continue;
    const target = world.units[victimId]!;
    if (melee(world, boss, target, MARROWGAR.attackTime / (hasAura(boss, S.berserk) ? 2.5 : 1))) swing(world, boss, target);
  }
};

/** Coldflame heads and patches, and the spikes' hold on their victims. */
export const marrowgarHazards: System = (world) => {
  for (const unit of inWorld(world)) {
    if (!unit.alive) continue;
    if (unit.kind === "coldflame") {
      const ai = unit.ai as { head?: boolean; patch?: boolean; nextStep: number; nextTick: number; until: number; source: number; tickCaster: number };
      if (ai.head) {
        if (world.time >= ai.until) { despawn(world, unit); continue; }
        if (world.time >= ai.nextStep) {
          ai.nextStep += 450;
          spawnPatch(world, unit);
          unit.pos = offset(unit.pos, unit.facing, 5);
          emit(world, { e: "move", unit: unit.id, to: { ...unit.pos }, speed: 5 / 0.45 });
        }
      } else if (ai.patch) {
        if (world.time >= ai.nextTick && ai.nextTick <= ai.until) {
          ai.nextTick += 1000;
          const source = world.units[ai.source]!;
          const caster = world.units[ai.tickCaster]!;
          for (const p of units(world)) if (dist(p.pos, unit.pos) <= 3) dealDamage(world, source, p, S.coldflameDamage, coldflameDamage(world), {}, { caster });
        }
        if (world.time >= ai.until) despawn(world, unit);
      }
    } else if (unit.kind === "spike") {
      const ai = unit.ai as { impaled: number; nextTick: number };
      const victimUnit = world.units[ai.impaled]!;
      if (!victimUnit.alive) { kill(world, unit); continue; }
      // npc_bone_spike UpdateAI (l.442–455, l.452): once his encounter is no longer IN_PROGRESS (BossAI::_JustDied sets DONE,
      // ScriptedCreature.cpp l.676), DoAction(-1337) frees its victim (Impaled removed) and despawns it (l.384–406).
      if (!inWorld(world).some((u) => u.kind === "boss" && u.ai.script === "marrowgar" && u.alive)) {
        if (hasAura(victimUnit, S.impaled)) removeAura(world, victimUnit, S.impaled);
        despawn(world, unit);
        continue;
      }
      if (world.time >= ai.nextTick) {
        ai.nextTick += 1000;
        dealDamage(world, unit, victimUnit, S.impaled, victimUnit.maxHp * 0.1);
      }
    }
  }
  // A spike that died frees its victim (npc_bone_spike DoAction -1337, l.384–406).
  for (const spike of inWorld(world)) {
    if (spike.kind !== "spike" || spike.alive || spike.ai.freed) continue;
    spike.ai.freed = true;
    const victimUnit = world.units[spike.ai.impaled as number]!;
    if (hasAura(victimUnit, S.impaled)) removeAura(world, victimUnit, S.impaled);
  }
};

/** The systems a Marrowgar fight needs, in order. */
export const marrowgarSystems: readonly System[] = [threatUpdates, marrowgarAI, marrowgarHazards, expireAuras, movement];
