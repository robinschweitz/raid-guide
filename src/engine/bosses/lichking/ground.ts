// The Frozen Throne and the room inside Frostmourne, baked at 1 yd from map 631 (src/tactics/groundBake.ts;
// tacticsBake("lichking", { map: 631, x0: 400, y0: -2225, step: 1, nx: 205, ny: 201, zLow: 832, zHigh: 850 }) → ground.json;
// tacticsBake("lichking", { map: 631, x0: 450, y0: -2570, step: 1, nx: 92, ny: 92, zLow: 1040, zHigh: 1062 }) → frostmourne.json).
// The module's RoomDef.ground: the two lie 400 yd apart, so the place alone says which one is meant.

import throne from "./ground.json" with { type: "json" };
import sword from "./frostmourne.json" with { type: "json" };
import { heightField } from "../../heightField.ts";

const platform = heightField(throne).at, inside = heightField(sword).at;

/** The middle of the platform (CenterPosition, boss_the_lich_king.cpp) and how far its floor goes; past it only bits of the spire are baked. */
export const CENTRE = { x: 503.6282, y: -2124.655 } as const;
const PLATFORM = 72;
/** South of this lies Frostmourne's room. */
const SWORD_SOUTH = -2400;

export function ground(x: number, y: number, nearZ: number): number | undefined {
  if (y < SWORD_SOUTH) return inside(x, y, Math.max(nearZ, 1052));
  return Math.hypot(x - CENTRE.x, y - CENTRE.y) > PLATFORM ? undefined : platform(x, y, nearZ);
}
