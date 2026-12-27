// Halion comes (npc_halion_controller, boss_halion.cpp l.622–650): a pillar of fire, twice the flames spread to the trees, the blast, and there he
// is. The trees 3 and 4 burn at EVENT_INTRO_PROGRESS_1, 1 and 2 five seconds later (doors of the kind passage: instance_ruby_sanctum.cpp l.41-44).

import type { Place, SceneDef } from "../../scene.ts";

const PILLAR = 76006, BLAST = 76010;
/** creature guid 247101. */
const HOME: Place = [3156, 533.811, 72.9882];
/** [I] He is invisible until the blast; the scene has him below the ground so long. */
const HIDDEN: Place = [3156, 533.811, -400];

/** When the trees catch fire. */
export const FIRST_TREES = 7000, SECOND_TREES = 12000;

export const intro: SceneDef = {
  length: 17000,
  untouchable: true,
  actors: [
    { id: "boss", at: HIDDEN, facing: 3.15905, ways: [{ from: 16500, to: HOME, speed: 1e6, glides: true }] },
    { id: "controller", kind: "controller", at: HOME, facing: 0 },
  ],
  acts: [
    { at: 2000, who: "controller", spell: PILLAR },
    { at: 2000, who: "controller", aura: PILLAR, on: true },
    { at: 16000, who: "controller", aura: PILLAR, on: false },
    { at: 16000, who: "controller", spell: BLAST },
    { at: 16500, who: "boss", say: 1 },
  ],
};
