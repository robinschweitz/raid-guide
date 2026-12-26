// What stands in a boss's room besides the fight: doors, ice walls, the Frozen Throne's platform, creatures that only look on. The map's own
// files do not hold them (AzerothCore's gameobject and creature tables do), and some change with the fight. The engine only names their state;
// the views draw them (training/props.ts).

import { bossUnit as findBoss } from "./world.ts";
import type { Unit, World } from "./types.ts";
import { scenePlace } from "./scene.ts";
import type { BossModule } from "./boss.ts";

export interface RoomObject {
  /** gameobject_template or creature_template entry. */
  entry: number;
  /** A game object's GameObjectDisplayInfo.dbc id (an M2). */
  display?: number;
  /** A building instead: its WMO. */
  model?: string;
  /** A creature that takes no part instead: its display. */
  creature?: number;
  /** The auras that show on the creature, by its state. */
  auras?: readonly (readonly number[])[];
  pos: readonly [number, number, number];
  facing: number;
  size?: number;
  /** The phase it stands in (Unit.phase); absent: the ordinary one. */
  phase?: number;
  /**
   * A game object's GOState: 0 active (a door open), 1 ready (closed), 2 destroyed. A creature's: the row of `auras`. Null: it is not there.
   * Absent: 1 for a game object, 0 for a creature.
   */
  state?: (world: World) => number | null;
}

/** Each object's state now, −1 for one that is not there (the frame's record). */
export const roomStates = (objects: readonly RoomObject[], world: World): number[] =>
  objects.map((o) => (o.state ? o.state(world) ?? -1 : o.creature === undefined ? 1 : 0));

/** Where the views show a boss who is still on his way in (BossModule.arrival); null: where he stands. */
export function arriving(module: BossModule, world: World, unit: Unit): { pos: { x: number; y: number }; z: number; facing: number; speed?: number } | null {
  const run = world.run;
  // The talk before the fight has him on its own way (scene.ts).
  if (unit.kind === "boss" && run?.scene?.which === "intro" && !run.scene.over) return scenePlace(world, module, unit);
  if (!module.arrival || unit.kind !== "boss" || !run?.counting || run.start !== "pull") return null;
  return module.arrival(Math.max(0, run.countdownEnd - world.time));
}

const fighting = (world: World): boolean => world.combatStart !== null && findBoss(world)?.alive === true;

// InstanceScript::UpdateDoorState by DoorType (GO_STATE_ACTIVE 0 open, READY 1 closed):
/** DOOR_TYPE_ROOM: closed while the fight lasts. */
export const roomDoor = (world: World): number => (fighting(world) ? 1 : 0);
/** DOOR_TYPE_PASSAGE: closed until the boss is dead. */
export const passage = (world: World): number => (findBoss(world)?.alive === false ? 0 : 1);
/** DOOR_TYPE_SPAWN_HOLE: open while the fight lasts. */
export const spawnHole = (world: World): number => (fighting(world) ? 0 : 1);
