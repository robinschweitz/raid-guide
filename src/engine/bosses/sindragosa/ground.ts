// Sindragosa's lair, baked at 1 yd from map 631 (src/tactics/groundBake.ts;
// tacticsBake("sindragosa", { map: 631, x0: 4290, y0: 2380, step: 1, nx: 270, ny: 210, zLow: 195, zHigh: 226 })). The module's RoomDef.ground.

import data from "./ground.json" with { type: "json" };
import { heightField } from "../../heightField.ts";

export const ground = heightField(data).at;
