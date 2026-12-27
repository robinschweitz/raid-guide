// Muradin and his marines before Deathbringer Saurfang (boss_deathbringer_saurfang.cpp, npc_muradin_bronzebeard_icc, the Alliance's intro):
// ACTION_START_EVENT l.985–1016, MovementInform l.1096–1105, UpdateAI l.1130–1165; the places l.267–289.

import { arrives, type Place, type SceneAct, type SceneActor, type SceneDef, type SceneStart } from "../../scene.ts";
import type { World } from "../../types.ts";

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

// ---- The Alliance's ending (npc_muradin_bronzebeard_icc ACTION_START_OUTRO l.1022–1037, UpdateAI's EVENT_OUTRO_* l.1159–1500; npc_saurfang_event
// l.1607–1665; the places l.295–321): his father comes for the body.

const FALL = 539.2917, RUN_MURADIN = 12, RUN_MARINE = 10; // creature_template speed_run 1.71429 and 1.42857
const READY1H = 333, READY2H = 375, DROWNED = 383, TALK = 1, CRY = 18, SALUTE = 66, KNEEL = 8, TELEPORTED = 12980;
/** [x, y, z, facing] of the script's Positions. */
type Spot = readonly [number, number, number, number];
const MOURNS: Spot = [-528.6855, 2212.4653, 539.2772, 1.6580628], POST: Spot = [-522.441, 2227.066, 539.2767, 1.166], ASIDE: Spot = [-528.3924, 2225.5903, 539.2769, 0.2094395];
const LINE: readonly Spot[] = [
  [-527.3128, 2224.8762, 539.2769, 1.516627], [-524.3242, 2225.1377, 539.2767, 1.8044972], [-521.3356, 2225.3992, 539.2805, 1.6580628],
  [-518.6803, 2225.0977, 539.2797, 1.6309766], [-515.7, 2225, 539.279, 1.6],
];
const LINE_ASIDE: readonly Spot[] = [
  [-534.7246, 2229.2915, 539.2773, 0.132378], [-534.8294, 2226.2935, 539.2773, 6.0318213], [-534.934, 2223.2952, 539.2773, 6.2482786],
  [-535.0387, 2220.2969, 539.2773, 6.2558422], [-535.15, 2217.3, 539.2773, 6.26],
];
const LANDING: Spot = [-521.6962, 2248.8108, 539.3757, 4.7298422], MEETS: Spot = [-522.2356, 2233.0625, 539.2769, 4.7298422], EXIT: Spot = [-526.4601, 2246.0347, 539.2776, 1.7061962];
const PORTAL: Spot = [-529.5122, 2229.8923, 539.3734, 0], VARIAN: Spot = [-527.3386, 2230.573, 539.3734, 5.9515729], JAINA: Spot = [-527.9063, 2228.6372, 539.373, 6.2657318];
const BY_VARIAN: Spot = [-524.2362, 2229.7102, 539.2769, 2.8703434];

const place = (s: Spot | Place): Place => [s[0], s[1], s[2]];
const toward = (from: Spot | Place, to: Spot | Place): number => Math.atan2(to[1] - from[1], to[0] - from[0]);
/** WalkTimeTo (l.324–327): flat, and 300 ms for the spline to settle. */
const walkTime = (from: Spot | Place, to: Spot | Place): number => Math.round((Math.hypot(to[0] - from[0], to[1] - from[1]) / WALK) * 1000) + 300;

/**
 * Not shown: the zeppelin that brings the High Overlord (gameobject 201834, launched at 7.3 s; its way of 40 yd/s to the rise takes about these
 * 50 s) and the words of his one Orcish line (37187 group 8), which no Alliance player reads: its voice is heard.
 */
export const outro = (world: World, start: SceneStart): SceneDef => {
  const boss = Object.values(world.units).find((u) => u.kind === "boss")!;
  /** GetClosePoint: his own reach in front of him. */
  const reach = boss.combatReach, corpse: Place = [start.at[0] + Math.cos(start.facing) * reach, start.at[1] + Math.sin(start.facing) * reach, start.at[2]];
  const lands = 57700, halt = lands + 6400, demand = halt + 8500, yields = demand + 9600, portal = yields + 7800, royals = portal + 3700;
  const down = royals + 3600, aside = down + 6100, lower = aside + 4100, leaves = lower + 1200;
  const kneels = leaves + walkTime(MEETS, corpse), orcish = kneels + 1800, lifts = orcish + 6000;
  const meets = lifts + walkTime(corpse, BY_VARIAN), thanks = meets + 1800, eulogy = thanks + 9800, goes = eulogy + 23100;
  const gone = goes + walkTime(BY_VARIAN, EXIT), acknowledged = gone + 35900, dismissed = gone + 42400;
  const mourned = 15300 + Math.round((Math.hypot(MOURNS[0] - CHOKE[0]![0], MOURNS[1] - CHOKE[0]![1]) / WALK) * 1000);
  const falls = (i: number) => ({ from: 6100, to: [CHOKE[i]![0], CHOKE[i]![1], FALL] as const, speed: 10, glides: true as const });
  const carries = [{ from: lifts, to: place(BY_VARIAN), speed: WALK }, { from: goes, to: place(EXIT), speed: WALK }];
  const guards = GUARDS.map((_, i) => `marine${i + 1}`);
  const runs = (from: Spot | Place, to: Spot, speed: number) => Math.round((Math.hypot(to[0] - from[0], to[1] - from[1]) / speed) * 1000);
  const muradinHome = { ...arrivesHome(CAMP, ASIDE, RUN_MURADIN, dismissed) };
  const acts: SceneAct[] = [
    ...["muradin", ...guards].map((who) => ({ at: 0, who, aura: GRIP, on: true })),
    ...["muradin", ...guards].map((who) => ({ at: 6100, who, aura: GRIP, on: false })),
    ...guards.map((who) => ({ at: 6100, who, shows: { emote: READY1H } })),
    { at: 9300, who: "muradin", say: 3 },
    { at: 9700, who: "muradin", shows: { stand: KNEEL } },
    ...guards.map((who) => ({ at: 13300, who, shows: { emote: 0, stand: KNEEL } })),
    { at: 15300, who: "muradin", shows: { stand: 0 } },
    { at: mourned, who: "muradin", say: 4 },
    { at: 27500, who: "muradin", say: 5 },
    { at: 40800, who: "muradin", say: 7 },
    ...guards.map((who) => ({ at: 40800, who, shows: { stand: 0 } })),
    { at: 43600, who: "muradin", shows: { emote: READY1H } },
    ...guards.map((who, i) => ({ at: 45600 + runs(CHOKE[i + 1]!, LINE[i]!, RUN_MARINE), who, shows: { emote: READY1H } })),
    { at: halt, who: "muradin", say: 9 },
    { at: demand, who: "overlord", say: 6 },
    { at: demand + 3700, who: "overlord", shows: { emote: READY2H } },
    { at: yields, who: "muradin", say: 10 },
    { at: royals, who: "varian", spell: TELEPORTED, target: "varian" }, { at: royals, who: "jaina", spell: TELEPORTED, target: "jaina" },
    { at: down, who: "varian", say: 0 },
    // The ready stance would cover the run; it comes back on arrival.
    ...["muradin", ...guards].map((who) => ({ at: aside, who, shows: { emote: 0 } })),
    { at: aside + runs(POST, ASIDE, RUN_MURADIN), who: "muradin", shows: { emote: READY1H } },
    ...guards.map((who, i) => ({ at: aside + runs(LINE[i]!, LINE_ASIDE[i]!, RUN_MARINE), who, shows: { emote: READY1H } })),
    { at: lower, who: "overlord", shows: { emote: 0 } },
    { at: kneels, who: "overlord", shows: { stand: KNEEL } },
    { at: orcish, who: "overlord", sound: 17096 },
    { at: lifts, who: "overlord", shows: { stand: 0 } },
    // Alive again for the vehicle's sake (l.1360–1366), limp on his shoulder.
    { at: lifts, who: "boss", shows: { lies: false, emote: DROWNED } },
    { at: thanks, who: "overlord", say: 10 },
    { at: eulogy, who: "varian", say: 1 },
    { at: eulogy + 3000, who: "varian", emote: TALK }, { at: eulogy + 6600, who: "varian", emote: TALK }, { at: eulogy + 10500, who: "varian", emote: SALUTE },
    { at: eulogy + 19000, who: "overlord", say: 19 },
    { at: gone, who: "boss", shows: { gone: true } },
    { at: gone, who: "jaina", say: 0 },
    { at: gone + 2400, who: "jaina", emote: CRY },
    { at: gone + 3600, who: "varian", say: 2 },
    { at: gone + 6500, who: "jaina", emote: CRY },
    { at: gone + 10300, who: "jaina", say: 2 },
    { at: gone + 12700, who: "jaina", say: 1 },
    { at: gone + 22400, who: "varian", say: 3 },
    { at: acknowledged, who: "muradin", say: 12 },
    ...["muradin", ...guards].map((who) => ({ at: acknowledged, who, shows: { emote: 0 } })),
  ];
  const actors: SceneActor[] = [
    // He is on his father's shoulder from then on: his place goes with him.
    { id: "boss", ways: [{ from: lifts, to: corpse, speed: 1000, glides: true }, ...carries.map((w) => ({ ...w, glides: true as const }))] },
    {
      id: "muradin", kind: "muradin", at: CHOKE[0]!, facing: 0,
      ways: [falls(0), { from: 15300, to: place(MOURNS), speed: WALK }, { from: 31100, to: place(POST), speed: RUN_MURADIN }, { from: aside, to: place(ASIDE), speed: RUN_MURADIN }, muradinHome.way],
      faces: [{ at: 27500, facing: MOURNS[3] }, { at: aside + runs(POST, ASIDE, RUN_MURADIN), facing: ASIDE[3] }, { at: acknowledged, facing: toward(ASIDE, VARIAN) }, { at: muradinHome.at, facing: 0 }],
    },
    ...GUARDS.map((home, i): SceneActor => {
      const back = arrivesHome(home, LINE_ASIDE[i]!, RUN_MARINE, acknowledged);
      return {
        id: `marine${i + 1}`, kind: "marine", at: CHOKE[i + 1]!, facing: 0,
        ways: [falls(i + 1), { from: 45600, to: place(LINE[i]!), speed: RUN_MARINE }, { from: aside, to: place(LINE_ASIDE[i]!), speed: RUN_MARINE }, back.way],
        faces: [{ at: 45600 + runs(CHOKE[i + 1]!, LINE[i]!, RUN_MARINE), facing: LINE[i]![3] }, { at: aside + runs(LINE[i]!, LINE_ASIDE[i]!, RUN_MARINE), facing: LINE_ASIDE[i]![3] }, { at: back.at, facing: 0 }],
      };
    }),
    {
      id: "overlord", kind: "overlord", at: place(LANDING), facing: LANDING[3], appears: lands, leaves: gone,
      ways: [{ from: lands, to: place(MEETS), speed: WALK }, { from: leaves, to: corpse, speed: WALK }, ...carries],
      faces: [{ at: kneels, facing: start.facing + Math.PI }, { at: meets, facing: toward(BY_VARIAN, VARIAN) }],
    },
    { id: "portal", kind: "stormwindPortal", at: place(PORTAL), facing: PORTAL[3], appears: portal, leaves: portal + 9800 },
    {
      id: "varian", kind: "varian", at: place(VARIAN), facing: VARIAN[3], appears: royals, leaves: dismissed,
      faces: [{ at: aside, facing: toward(VARIAN, MEETS) }, { at: meets, facing: toward(VARIAN, BY_VARIAN) }, { at: gone + 2400, facing: toward(VARIAN, JAINA) }, { at: gone + 25800, facing: toward(VARIAN, ASIDE) }],
    },
    { id: "jaina", kind: "jaina", at: place(JAINA), facing: JAINA[3], appears: royals, leaves: dismissed, faces: [{ at: gone + 8900, facing: toward(JAINA, VARIAN) }] },
  ];
  return { length: muradinHome.at + 500, actors, acts: acts.sort((a, b) => a.at - b.at) };
};

/** The way back to where he stood before the fight, and when he is there. */
const arrivesHome = (home: Place, from: Spot, speed: number, at: number) => ({ way: { from: at, to: home, speed }, at: at + Math.round((Math.hypot(home[0] - from[0], home[1] - from[1], home[2] - from[2]) / speed) * 1000) });

/** From when his father has him on his shoulder (BossModule.rides). */
export const rides = (world: World): Record<number, number> => {
  const scene = world.run?.scene, boss = scene?.which === "outro" ? Object.values(world.units).find((u) => u.kind === "boss") : undefined;
  return boss?.shows?.emote === DROWNED && scene!.units.overlord !== undefined ? { [boss.id]: scene!.units.overlord } : {};
};
