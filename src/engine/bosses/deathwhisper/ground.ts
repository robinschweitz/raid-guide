// Lady Deathwhisper's room, the Oratory of the Damned: its floor, rim, stairs and landing, baked at
// 0.5 yd from map 631 (src/tactics/groundBake.ts; tacticsBake("deathwhisper", { map: 631, x0: -675,
// y0: 2125, step: 0.5, nx: 381, ny: 351, zLow: 44, zHigh: 76 })). Her module's RoomDef.ground.

import data from "./ground.json" with { type: "json" };
import { heightField } from "../../heightField.ts";

export const ground = heightField(data).at;
