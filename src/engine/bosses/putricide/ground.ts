// Professor Putricide's laboratory: a flat floor (389.4) with two alcoves of benches, baked at 0.5 yd from map 631
// (src/tactics/groundBake.ts; tacticsBake("putricide", { map: 631, x0: 4290, y0: 3145, step: 0.5, nx: 261, ny: 261, zLow: 380, zHigh: 400 })).
// His module's RoomDef.ground: whoever runs from the Gas Cloud, and whoever an Ooze Eruption throws, stays in it.

import data from "./ground.json" with { type: "json" };
import { heightField } from "../../heightField.ts";

export const ground = heightField(data).at;
