// The units the 3D view draws at a moment of a recording: those of its frame, a dead creature as long as its corpse lies
// (UnitDef.corpse, else until it leaves the world), and for two seconds one that has left (world3d/appearing.ts).

import type { Recording } from "../engine/recording.ts";
import { bossOf } from "../engine/bosses/index.ts";
import { FADE_OUT } from "../world3d/appearing.ts";
import { unitsAt, type UnitAt } from "./frameUnits.ts";

export interface DrawnUnit extends UnitAt {
  /** How long ago (ms) it came into the fight, for one that was not there at its start. */
  age?: number;
  /** How long ago (ms) it died, for one that is dead. */
  deadFor?: number;
  /** How long ago (ms) it left. */
  goneFor?: number;
}

interface Comings { came: Map<number, number>; left: Map<number, number>; died: Map<number, number[]>; last: Map<number, UnitAt | undefined>; events: number }
const known = new WeakMap<Recording, Comings>();

/** When each unit came and left, on the frames' times: a unit shows from the first frame that has it to the one that has it no more. */
function comingsOf(recording: Recording): Comings {
  const had = known.get(recording);
  if (had && had.events === recording.events.length) return had;
  const frames = recording.frames, step = frames[1] ? frames[1].t - frames[0]!.t : 250, start = frames[0]?.t ?? 0;
  const frameAfter = (t: number): number => start + Math.ceil((t - start) / step) * step;
  const defs = bossOf(recording.boss).units, kinds = new Map<number, string>();
  const made: Comings = { came: new Map(), left: new Map(), died: new Map(), last: new Map(), events: recording.events.length };
  for (const e of recording.events) {
    if (e.e === "spawn") {
      // A second one is the same creature as another kind (Creature::UpdateEntry: a raised cultist), nothing new in the world.
      if (e.t > start && !kinds.has(e.unit)) made.came.set(e.unit, frameAfter(e.t));
      kinds.set(e.unit, e.kind);
    }
    else if (e.e === "despawn") made.left.set(e.unit, Math.min(made.left.get(e.unit) ?? Infinity, frameAfter(e.t)));
    else if (e.e === "death") {
      const deaths = made.died.get(e.unit);
      if (deaths) deaths.push(e.t); else made.died.set(e.unit, [e.t]);
      const lies = defs[kinds.get(e.unit) ?? ""]?.corpse;
      if (lies !== undefined) made.left.set(e.unit, frameAfter(e.t) + lies);
    }
  }
  known.set(recording, made);
  return made;
}

export function drawnAt(recording: Recording, t: number): DrawnUnit[] {
  const { came, left, died, last } = comingsOf(recording), here: DrawnUnit[] = [];
  const deadFor = (u: UnitAt): { deadFor?: number } => {
    const at = u.alive ? undefined : died.get(u.id)?.findLast((death) => death <= t);
    return at === undefined ? {} : { deadFor: t - at };
  };
  for (const u of unitsAt(recording, t)) {
    const gone = left.get(u.id), since = came.get(u.id);
    if (gone !== undefined && t >= gone) continue;
    here.push({ ...u, shown: true, ...(since !== undefined ? { age: Math.max(0, t - since) } : {}), ...deadFor(u) });
  }
  for (const [id, gone] of left) {
    if (t < gone || t >= gone + FADE_OUT) continue;
    if (!last.has(id)) last.set(id, unitsAt(recording, gone - 1).find((u) => u.id === id));
    const u = last.get(id);
    if (u) here.push({ ...u, shown: true, speed: 0, auras: [], auraEnds: [], ...deadFor(u), goneFor: t - gone });
  }
  return here;
}
