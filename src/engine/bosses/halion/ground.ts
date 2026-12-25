// Halion's place in the Ruby Sanctum, baked at 1 yd from map 724 (src/tactics/groundBake.ts;
// tacticsBake("halion", { map: 724, x0: 3090, y0: 468, step: 1, nx: 160, ny: 132, zLow: 62, zHigh: 92 }) → ground.json). The Twilight Realm is the
// same place in another phase.

import data from "./ground.json" with { type: "json" };
import { heightField } from "../../heightField.ts";
import type { Vec } from "../../geometry.ts";

const at = heightField(data).at;

/** The controller's place (acore_world creature 247102), the middle of the ring. */
export const CENTRE: Vec = { x: 3156.04, y: 533.266 };
/** Past the fight's ring lies the way in; the raid waits there before the pull. */
const REACH = 62;

export const ground = (x: number, y: number, nearZ: number): number | undefined => (Math.hypot(x - CENTRE.x, y - CENTRE.y) > REACH ? undefined : at(x, y, nearZ));
