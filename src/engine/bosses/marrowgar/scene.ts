// What Lord Marrowgar says when the raid comes in (boss_lord_marrowgar.cpp l.299: the first player within 100 yd).

import type { SceneDef } from "../../scene.ts";

/** creature_text 36612: SAY_ENTER_ZONE. The raid stands before him already, so at once. */
export const intro: SceneDef = { length: 0, actors: [], acts: [{ at: 1000, who: "boss", say: 0 }] };
