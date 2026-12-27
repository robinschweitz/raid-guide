// Muradin and his marines before Deathbringer Saurfang (boss_deathbringer_saurfang.cpp, npc_muradin_bronzebeard_icc, the Alliance's intro):
// ACTION_START_EVENT l.985–1016, MovementInform l.1096–1105, UpdateAI l.1130–1165; the places l.267–289.

import { arrives, type Place, type SceneActor, type SceneDef } from "../../scene.ts";

/** creature guid 201122: where he stands before he comes to his door; deathbringerPos. */
const HALL: Place = [-461.512, 2211.11, 541.197], DOOR: Place = [-496.3542, 2211.33, 541.1138];
/** Muradin's place (guid 200982) and the marines' (guids 200907, 200944, 201034, 201069, 201184), whose Horde entries the instance changes (l.492, l.518). */
const CAMP: Place = [-556.007, 2211.42, 539.371];
const GUARDS: readonly Place[] = [[-557.304, 2208.2, 539.37], [-557.264, 2215.06, 539.37], [-559.167, 2211.43, 539.369], [-561.049, 2207.88, 539.368], [-560.901, 2214.58, 539.368]];
const STEP: Place = [-541.3177, 2211.365, 539.2921];
const CHARGE: readonly Place[] = [
  [-509.6505, 2211.377, 539.2872], [-508.748, 2211.897, 539.287], [-509.2929, 2211.411, 539.287], [-506.6607, 2211.367, 539.287], [-506.1137, 2213.306, 539.287], [-509.004, 2211.743, 539.287],
];
const CHOKE: readonly Place[] = [
  [-514.4834, 2211.334, 549.2887], [-510.1081, 2211.592, 546.3773], [-513.321, 2211.396, 551.2882], [-507.3684, 2210.353, 545.7497], [-507.0486, 2212.999, 545.5512], [-510.7041, 2211.069, 546.5298],
];
const GRIP = 70572, WALK = 2.5;

const walk = { from: 24500, to: STEP, speed: WALK };
/** Muradin has made his first step: everything after hangs on it (POINT_FIRST_STEP). */
const A = Math.round(arrives({ id: "muradin", at: CAMP, ways: [walk] }, { at: CAMP, facing: 0 }));
// The grip flies at 20 yd/s and lifts them at their run speed [I].
const gripped = (i: number) => ({ from: A + 8600 + 600, to: CHOKE[i]!, speed: 7, glides: true as const });

const people: SceneActor[] = [
  { id: "boss", at: HALL, facing: Math.PI, ways: [{ from: 0, to: DOOR, speed: 8 }], faces: [{ at: 6000, facing: Math.PI }] },
  { id: "muradin", kind: "muradin", stays: true, at: CAMP, facing: 0, ways: [walk, { from: A + 6000, to: CHARGE[0]!, speed: 8.5 }, gripped(0)] },
  ...GUARDS.map((at, i): SceneActor => ({ id: `marine${i + 1}`, kind: "marine", stays: true, at, facing: 0, ways: [{ from: A + 6000, to: CHARGE[i + 1]!, speed: 13 }, gripped(i + 1)] })),
];
const all = people.slice(1).map((p) => p.id);

export const intro: SceneDef = {
  length: A + 15600,
  untouchable: true,
  attacks: true, // EVENT_INTRO_FINISH: he goes for the nearest player (l.1156)
  actors: people,
  acts: [
    { at: 0, who: "muradin", say: 0 },
    { at: 1000, who: "boss", say: 0 },
    { at: 18400, who: "boss", say: 1 },
    // ACTION_READY_WEAPONS (EMOTE_STATE_READY1H).
    ...all.map((who) => ({ at: 24500, who, shows: { emote: who === "muradin" ? 0 : 333 } })),
    { at: A, who: "muradin", say: 1 },
    { at: A + 6000, who: "muradin", say: 2 },
    ...all.map((who) => ({ at: A + 8600, who: "boss", spell: GRIP, target: who })),
    ...all.map((who) => ({ at: A + 9200, who, aura: GRIP, on: true })),
    { at: A + 11300, who: "boss", say: 2 },
  ],
};
