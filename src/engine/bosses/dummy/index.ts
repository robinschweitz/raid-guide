// The Heroic Training Dummy (stage S1d, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md "The lab and the
// editor"): the rotation lab's target, its own entry in the tactics editor's boss list. AzerothCore's npc_training_dummy
// (.pb-build/src/server/scripts/World/npcs_special.cpp l.310–356) is a NullCreatureAI: it never attacks, casts or moves
// (no systems here), and its DamageTaken sets each hit's damage to 0 after the combat log has it (l.319–321), so its health
// never moves (Unit.keepsHealth) while the meter sees every hit.
// creature_template 31146: level 83, rank 3 (boss), exp 2, unit_class 1, HealthModifier 1721.76, speed_run 1, unit_flags
// 131072 (UNIT_FLAG_PACIFIED, Entities/Unit/UnitDefines.h l.274: it cannot attack), type_flags 4
// (CREATURE_TYPE_FLAG_BOSS_MOB, shared/SharedDefines.h l.2691); its health ceil(basehp2 13945 × 1721.76)
// (creature_classlevelstats 83/1, BaseHealth by exp 2; CreatureData.h l.313–316 GenerateHealth); display 27510
// (creature_template_model, scale 1), creature_model_info 27510 CombatReach 2.5.
// It stands where Lord Marrowgar does, in his room (map 631): the sheets have Chill of the Throne, which touches only
// dodge. The lab's run is ten minutes after the pull timer (cap).
// Not built: its combat ending 5 s after a player's last direct hit (l.314–317, l.323–332, l.335–352); the bots never
// stop within the run. A lab target (BossModule.lab): the raid needs no tank.

import type { BossModule, BossText } from "../../boss.ts";
import type { Unit, World } from "../../types.ts";
import type { Vec } from "../../geometry.ts";
import { addUnit, emit } from "../../world.ts";
import { addThreat } from "../../combat.ts";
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

function spawn(world: World, at: Vec, facing: number): Unit {
  return addUnit(world, {
    kind: "boss", name: "Heroic Training Dummy", level: DUMMY.level, pos: at, facing,
    combatReach: DUMMY.combatReach, runSpeed: DUMMY.runSpeed, maxHp: DUMMY.health, keepsHealth: true,
    ai: { script: "dummy", engaged: false },
  });
}

/** Attacked, it enters combat (JustEnteredCombat, l.314–317); the engine's fight is the world's. */
function engage(world: World, dummy: Unit, by: Unit): void {
  if (dummy.ai["engaged"]) return;
  dummy.ai["engaged"] = true;
  world.combatStart = world.time;
  addThreat(dummy, by, 1);
  emit(world, { e: "combat", on: true });
}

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
  units: { boss: { entry: DUMMY.entry, display: DUMMY.display, attackable: true, staysDead: true } },
  timers: {},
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
  systems: { ai: [], effects: [] },
  starts: [],
};
