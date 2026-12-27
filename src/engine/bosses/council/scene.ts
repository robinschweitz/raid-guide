// Blood-Queen Lana'thel wakes the Blood Princes (npc_blood_queen_lana_thel, boss_blood_prince_council.cpp l.1111–1165): she speaks, the orb
// sinks onto the three dead, at 14 s they stand up and she flies away.

import type { SceneDef } from "../../scene.ts";

const FEIGN = 71598, ORB = 70934;
const PRINCES = ["boss", "keleseth", "taldaram"] as const;

export const intro: SceneDef = {
  length: 22000,
  untouchable: true,
  actors: [
    // creature guid 201252; introFinalPos.
    { id: "queen", kind: "queen", at: [4686.46, 2769.38, 377.477], facing: Math.PI, leaves: 21500, ways: [{ from: 14000, to: [4660.49, 2769.2, 430], speed: 8, glides: true }] },
    // triggerPos to triggerEndPos at 0.15 of the run speed; gone after 15 s.
    { id: "orb", kind: "bloodOrb", at: [4680.231, 2769.134, 379.9256], facing: Math.PI, leaves: 15000, ways: [{ from: 0, to: [4680.18, 2769.15, 365.5], speed: 7 * 0.15, glides: true }] },
  ],
  acts: [
    ...PRINCES.map((who) => ({ at: 0, who, shows: { lies: true } })),
    // The pool under each (WORLD_TRIGGER's 71598, despawned as they stand up).
    ...PRINCES.map((who) => ({ at: 0, who, aura: FEIGN, on: true })),
    { at: 0, who: "orb", aura: ORB, on: true },
    { at: 0, who: "queen", say: 0 },
    { at: 14000, who: "queen", say: 1 },
    ...PRINCES.map((who) => ({ at: 14000, who, shows: { lies: false } })),
    ...PRINCES.map((who) => ({ at: 14000, who, aura: FEIGN, on: false })),
    // StandUpEvent: EMOTE_ONESHOT_ROAR a second later.
    ...PRINCES.map((who) => ({ at: 15000, who, emote: 15 })),
  ],
};
