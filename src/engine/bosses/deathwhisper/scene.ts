// Lady Deathwhisper's sermon (boss_lady_deathwhisper.cpp l.551–566, UpdateAI's EVENT_INTRO_2–7): seven lines, over at 58 s. The pull
// timer follows [I]: in the game the raid pulls when it likes, also into her words.

import type { SceneDef } from "../../scene.ts";

export const intro: SceneDef = {
  length: 60000,
  actors: [],
  acts: [0, 11000, 21000, 31500, 39500, 48500, 58000].map((at, say) => ({ at: at + 1000, who: "boss", say })),
};
