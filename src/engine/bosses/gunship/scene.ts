// Before the ships meet (boss_icecrown_gunship_battle.cpp, npc_muradin_bronzebeard_igb): Muradin's lines from the start of the engines (l.1132–1141)
// and, once Orgrim's Hammer is alongside, the two captains' (ACTION_ENEMY_GUNSHIP_TALK l.1156, l.1307–1312). The crews fight from that moment
// on, so its two later lines fall into the fight (script.ts).

import type { SceneDef } from "../../scene.ts";

/** [I] The Hammer lies alongside from the start here; in the game it flies up between the lines at 28 s and about 60 s. */
export const intro: SceneDef = {
  length: 58000,
  actors: [],
  acts: [
    { at: 5000, who: "muradin", say: 0 }, { at: 10000, who: "muradin", say: 1 },
    { at: 33000, who: "muradin", say: 2 }, { at: 39000, who: "muradin", say: 3 }, { at: 45000, who: "muradin", say: 4 },
  ],
};
