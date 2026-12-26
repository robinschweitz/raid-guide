// Professor Putricide over the rooms of Festergut and Rotface (boss_professor_putricide.cpp): at their pull he flies from his laboratory to his
// place on the balcony (l.473, l.483: MoveCharge at 15 yd/s) and faces the room (l.431, l.447); there he speaks, opens the valves and throws, and
// says his word some seconds after their death (l.475–487, l.495–519). He is nobody's target; the two modules' scripts cast through him.

import { addUnit, emit, inWorld } from "../world.ts";
import type { Unit, World } from "../types.ts";
import type { UnitDef } from "../boss.ts";

/** creature guid 201294. */
const LABORATORY = { x: 4356.19, y: 3262.9, z: 389.482, facing: 1.48353 } as const;
/** festergutWatchPos, rotfaceWatchPos (l.150–151). */
export const WATCH = {
  festergut: { x: 4324.82, y: 3166.03, z: 389.3831, facing: 3.316126 },
  rotface: { x: 4390.371, y: 3164.5, z: 389.389, facing: 5.497787 },
} as const;
const SPEED = 15;

export const PROFESSOR: UnitDef = { entry: 36678, display: 30881, attackable: false, inert: true, staysDead: false };

interface Flight { script: "professor"; room: keyof typeof WATCH; from: number; until: number; word: { text: number; at: number } | null }

const flight = (unit: Unit): Flight => unit.ai as unknown as Flight;
const him = (world: World): Unit | undefined => inWorld(world).find((u) => u.kind === "professor");

/** He sets out at the pull. */
export function professorComes(world: World, room: keyof typeof WATCH): void {
  const to = WATCH[room], way = Math.hypot(to.x - LABORATORY.x, to.y - LABORATORY.y, to.z - LABORATORY.z);
  const unit = addUnit(world, {
    kind: "professor", name: "Professor Putricide", level: 83, pos: { x: LABORATORY.x, y: LABORATORY.y }, z: LABORATORY.z, facing: Math.atan2(to.y - LABORATORY.y, to.x - LABORATORY.x),
    combatReach: 0, runSpeed: SPEED, maxHp: 1, ai: { script: "professor", room, from: world.time, until: world.time + (way / SPEED) * 1000, word: null } satisfies Flight as unknown as Record<string, unknown>,
  });
  unit.fly = true;
}

/** Who casts his spells: himself, or while he is not there the boss. */
export const professorOr = (world: World, boss: Unit): number => him(world)?.id ?? boss.id;

export function professorSays(world: World, text: number, after = 0): void {
  const unit = him(world);
  if (!unit) return;
  if (after > 0) flight(unit).word = { text, at: world.time + after };
  else emit(world, { e: "say", unit: unit.id, text });
}

/** His way to the balcony, and a word that is due. */
export const professorAI = (world: World): void => {
  const unit = him(world);
  if (!unit) return;
  const ai = flight(unit), to = WATCH[ai.room], t = world.time;
  if (t < ai.until) {
    const f = (t - ai.from) / (ai.until - ai.from);
    unit.pos = { x: LABORATORY.x + (to.x - LABORATORY.x) * f, y: LABORATORY.y + (to.y - LABORATORY.y) * f };
    unit.z = LABORATORY.z + (to.z - LABORATORY.z) * f;
  } else if (unit.facing !== to.facing) {
    unit.pos = { x: to.x, y: to.y };
    unit.z = to.z;
    unit.facing = to.facing;
  }
  if (ai.word && t >= ai.word.at) { emit(world, { e: "say", unit: unit.id, text: ai.word.text }); ai.word = null; }
};
