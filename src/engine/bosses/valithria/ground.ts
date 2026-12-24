// Valithria Dreamwalker's hall with its four side passages, baked at 1 yd from map 631 (src/tactics/groundBake.ts;
// tacticsBake("valithria", { map: 631, x0: 4110, y0: 2370, step: 1, nx: 215, ny: 230, zLow: 355, zHigh: 380 })). The module's RoomDef.ground.

import data from "./ground.json" with { type: "json" };
import { heightField } from "../../heightField.ts";

export const ground = heightField(data).at;
