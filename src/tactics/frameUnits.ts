// The recorded run at any moment, for the 3D view (spec §3.1): each unit between the two frames around
// t, its position linear, its facing on the shorter arc, its speed from the two frames' positions.
// Players and the boss always show (dead ones lie dead); a spike shows only while it stands (in the
// engine a despawned unit is "not alive" too, so a dead spike is gone, as on the 2D map).

import type { FrameUnit, Recording } from "../engine/recording.ts";
import { bossOf } from "../engine/bosses/index.ts";

export interface UnitAt {
  id: number;
  kind: FrameUnit["kind"];
  name: string;
  slot: string | null;
  cls: string | undefined;
  x: number;
  y: number;
  /** Its height, when the recording has one for it (interpolated). */
  z?: number;
  facing: number;
  /** Yards per second between the two frames around the moment (0 standing). */
  speed: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** Its auras' spells at the nearer frame, and when each runs out (null: never). */
  auras: readonly number[];
  auraEnds: readonly (number | null)[];
  /** Whether the 3D view draws it at all. */
  shown: boolean;
}

const turn = (from: number, to: number, f: number): number => {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return from + d * f;
};

export function unitsAt(recording: Recording, t: number): UnitAt[] {
  const frames = recording.frames;
  if (frames.length === 0) return [];
  const step = frames[1] ? frames[1].t - frames[0]!.t : 250;
  const i = Math.max(0, Math.min(frames.length - 1, Math.floor((t - frames[0]!.t) / step)));
  const a = frames[i]!, b = frames[i + 1] ?? a;
  const f = b === a ? 0 : Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)));
  const later = new Map(b.units.map((u) => [u.id, u]));
  const defs = bossOf(recording.boss).units;
  return a.units.map((u): UnitAt => {
    const v = later.get(u.id) ?? u;
    const moved = Math.hypot(v.x - u.x, v.y - u.y);
    const now = f < 0.5 ? u : v;
    return {
      id: u.id, kind: u.kind, name: u.name, slot: u.slot, cls: u.cls,
      x: u.x + (v.x - u.x) * f, y: u.y + (v.y - u.y) * f,
      ...(u.z !== undefined && v.z !== undefined ? { z: u.z + (v.z - u.z) * f } : {}),
      facing: turn(u.facing, v.facing, f),
      speed: b === a ? 0 : moved / ((b.t - a.t) / 1000),
      hp: now.hp, maxHp: now.maxHp, alive: now.alive, auras: now.auras, auraEnds: now.auraEnds,
      shown: u.kind === "player" || defs[u.kind]?.staysDead === true ? true : now.alive,
    };
  });
}
