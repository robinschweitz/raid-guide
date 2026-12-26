// The Heroic Training Dummy (stage S1d, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md "The lab and the
// editor"): the rotation lab's target, its own entry in the tactics editor's boss list. AzerothCore's npc_training_dummy
// (.pb-build/src/server/scripts/World/npcs_special.cpp l.310–356) is a NullCreatureAI: it never attacks, casts or moves, and its DamageTaken sets each hit's damage to 0 after the combat log has it (l.319–321), so its health
// never moves (Unit.keepsHealth) while the meter sees every hit.
// creature_template 31146: level 83, rank 3 (boss), exp 2, unit_class 1, HealthModifier 1721.76, speed_run 1, unit_flags
// 131072 (UNIT_FLAG_PACIFIED, Entities/Unit/UnitDefines.h l.274: it cannot attack), type_flags 4
// (CREATURE_TYPE_FLAG_BOSS_MOB, shared/SharedDefines.h l.2691), type 9 (mechanical), flags_extra 0x40000
// (CREATURE_FLAG_EXTRA_NO_SKILL_GAINS, CreatureData.h l.64), ArmorModifier 1; creature_classlevelstats 83/1 BaseArmor
// 10643 (its armour, stage S2a1's melee); its health ceil(basehp2 13945 × 1721.76)
// (creature_classlevelstats 83/1, BaseHealth by exp 2; CreatureData.h l.313–316 GenerateHealth); display 27510
// (creature_template_model, scale 1), creature_model_info 27510 CombatReach 2.5, BoundingRadius 0.75. Its melee data is the
// export's (data.ts creatureCombatOf), no longer written here.
// It stands where Lord Marrowgar does, in his room (map 631): the sheets have Chill of the Throne, which touches only
// dodge. The lab's run is ten minutes after the pull timer (cap).
// Its combat ends 5 s after an attacker's last direct hit (stage S2c1): a timer per attacker, set at JustEnteredCombat
// (l.314–317) and again by each DamageTaken that is not a DOT (l.319–332); an attacker whose timer ran out leaves combat with
// it (l.335–352). Open point: AzerothCore ends each attacker's combat reference, the engine's combat is the fight's
// (world.combatStart), so the fight ends once no attacker's timer is left. Not built: a pet's owner's timer (l.327–330; no
// pets). A lab target (BossModule.lab): the raid needs no tank.

import type { BossModule, BossText } from "../../boss.ts";
import type { Unit, World } from "../../types.ts";
import type { Vec } from "../../geometry.ts";
import type { System } from "../../world.ts";
import type { DamageExtra } from "../../combat.ts";
import { addUnit, emit } from "../../world.ts";
import { addThreat, ENGAGE } from "../../combat.ts";
import { marrowgar } from "../marrowgar/index.ts";
import texts from "./texts.json" with { type: "json" };

export const DUMMY = {
  entry: 31146,
  display: 27510,
  level: 83,
  health: Math.ceil(13945 * 1721.76),
  combatReach: 2.5,
  /** 7 yd/s × creature_template speed_run 1 (it never moves). */
  runSpeed: 7,
} as const;

/** It has no spawn point in this hall: it stands in the playbook's middle. */
const middle = (world: World): Vec => { const [x, y] = world.playbook!.middle; return { x, y }; };
function spawn(world: World, at: Vec | undefined, facing: number): Unit {
  return addUnit(world, {
    kind: "boss", name: "Heroic Training Dummy", level: DUMMY.level, pos: at ?? middle(world), facing,
    combatReach: DUMMY.combatReach, runSpeed: DUMMY.runSpeed, maxHp: DUMMY.health, keepsHealth: true,
    // NullCreatureAI: it never has a victim, whoever leads its threat list (spells/threat.ts taunt).
    ai: { script: "dummy", engaged: false, attacksNobody: true },
  });
}

/** Each attacker's combat timer: the ms at which it leaves combat without another direct hit (l.346–352). */
const timersOf = (dummy: Unit): Record<number, number> => (dummy.ai["combatTimers"] ??= {}) as Record<number, number>;
/** The time an attacker stays in combat without a direct hit (l.316, l.326). */
const COMBAT_TIMER = 5000;
/** The white swing's spell id (melee.ts AUTO_ATTACK). */
const AUTO_ATTACK = 6603;

/** Attacked, it enters combat (JustEnteredCombat, l.314–317: the attacker's timer of 5 s); the engine's fight is the world's. */
function engage(world: World, dummy: Unit, by: Unit): void {
  if (dummy.ai["engaged"]) return;
  dummy.ai["engaged"] = true;
  dummy.ai["combatTimers"] = { [by.id]: world.time + COMBAT_TIMER };
  world.combatStart = world.time;
  addThreat(dummy, by, 1, ENGAGE);
  emit(world, { e: "combat", on: true });
}

/**
 * DamageTaken (l.319–332) on the dummy: a hit that is not a DOT sets its attacker's timer to 5 s again, first engaging it when
 * it is out of combat. DealDamage calls it also for an absorbed hit's 0 (U l.990–1002); a white swing without damage, absorb
 * or resist (a full block) never reaches DealDamage (DealMeleeDamage U l.2081–2084). The damage itself: Unit.keepsHealth.
 */
function damageTaken(world: World, source: Unit, unit: Unit, landed: number, extra: DamageExtra, spell: number): number {
  if (unit.ai["script"] !== "dummy" || extra.tick) return landed;
  if (spell === AUTO_ATTACK && landed === 0 && !extra.absorbed && !extra.resisted) return landed;
  if (!unit.ai["engaged"]) engage(world, unit, source);
  timersOf(unit)[source.id] = world.time + COMBAT_TIMER;
  return landed;
}

/**
 * AtTargetAttacked or a spell's SetInCombatWith (hooks.ts AttackHook): a swing at any outcome, a spell hit or missed. A new
 * combat reference calls JustEnteredCombat (l.314–317): out of combat the dummy is engaged with the attacker (only with the
 * spell's initial aggro); engaged, an attacker without a timer gets its 5 s. An attacker with a timer keeps it: only a direct
 * hit sets it again (DamageTaken, l.323–326).
 */
function attackedBy(world: World, attacker: Unit, unit: Unit, initialAggro: boolean): void {
  if (unit.ai["script"] !== "dummy") return;
  if (!unit.ai["engaged"]) { if (initialAggro) engage(world, unit, attacker); return; }
  const timers = timersOf(unit);
  if (timers[attacker.id] === undefined) timers[attacker.id] = world.time + COMBAT_TIMER;
}

/**
 * UpdateAI (l.335–352): an attacker whose timer ran out leaves combat with it. With no attacker's timer left the fight's combat
 * ends (EndCombat): out of combat, its threat list emptied.
 */
const dummyCombat: System = (world) => {
  for (const unit of world.units) {
    if (unit.ai["script"] !== "dummy" || !unit.ai["engaged"]) continue;
    const timers = timersOf(unit);
    for (const id of Object.keys(timers)) if (timers[Number(id)]! <= world.time) delete timers[Number(id)];
    if (Object.keys(timers).length) continue;
    unit.ai["engaged"] = false;
    world.combatStart = null;
    unit.threat = [];
    emit(world, { e: "combat", on: false });
  }
};

export const dummy: BossModule = {
  id: "dummy",
  lab: true,
  // Lord Marrowgar's room, without his Bone Storm line.
  room: { ...marrowgar.room, lines: [] },
  // The pull timer (10 s) and the lab's ten minutes.
  cap: 610,
  show: { casts: [], swings: [], hud: [], timeline: [], icons: {}, zones: [] },
  texts: { names: texts.names, yells: texts.texts as BossText[] },
  spells: {},
  units: { boss: { entry: DUMMY.entry, display: DUMMY.display, attackable: true, staysDead: true, inert: true } },
  timers: {},
  conditionLabels: { timers: {}, counters: {} },
  counters: {},
  triggers: [],
  zones: () => [],
  pursuits: () => [],
  marks: () => [],
  checks: [],
  incapacitating: [],
  charms: [],
  targets: [],
  mechanics: {},
  reactions: {},
  spawn,
  engage,
  hooks: { damage: damageTaken, attacked: attackedBy },
  systems: { ai: [dummyCombat], effects: [] },
  starts: [],
};
