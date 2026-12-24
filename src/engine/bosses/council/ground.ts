// The Crimson Hall's council room: its floor (361.2) and the dais in the east where the princes stand (364.1), baked at 1 yd from map 631
// (src/tactics/groundBake.ts; tacticsBake("council", { map: 631, x0: 4585, y0: 2705, step: 1, nx: 118, ny: 130, zLow: 358, zHigh: 368 })).
// The hall below and behind the dais (354.4) is left out (zLow 358). The module's RoomDef.ground.

import data from "./ground.json" with { type: "json" };
import { heightField } from "../../heightField.ts";

export const ground = heightField(data).at;
