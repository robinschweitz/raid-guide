// Deathbringer's Rise, Deathbringer Saurfang's platform: its floor (539.3) and the raised part at his
// spot (541.1), baked at 0.5 yd from map 631 (src/tactics/groundBake.ts; tacticsBake("saurfang",
// { map: 631, x0: -570, y0: 2140, step: 0.5, nx: 241, ny: 291, zLow: 530, zHigh: 560 })). East of
// his spot (x > -457.5) the platform ends: the floor 26 yd below (514.8) is left out (zLow 530).
// His module's RoomDef.ground.

import data from "./ground.json" with { type: "json" };
import { heightField } from "../../heightField.ts";

export const ground = heightField(data).at;
