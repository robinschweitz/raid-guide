// The Blood-Queen's round room, baked at 1 yd from map 631 (src/tactics/groundBake.ts;
// tacticsBake("lanathel", { map: 631, x0: 4530, y0: 2700, step: 1, nx: 145, ny: 140, zLow: 395, zHigh: 412 })). The module's RoomDef.ground.

import data from "./ground.json" with { type: "json" };
import { heightField } from "../../heightField.ts";

export const ground = heightField(data).at;
