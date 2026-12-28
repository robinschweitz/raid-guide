// Rotface's boss module: what the engine reads about him. His fight itself is script.ts.
// The reflexes: the second tank draws the Big Ooze round the room (the playbook's kite-ooze rule, kite.ts); who has Mutated Infection or a
// Little Ooze after him brings it there (lead-ooze); everyone steps out of Slime Spray's cone (fronts), off the flooded quarter, the puddles
// and the places where the explosion comes down (zones); the healers cure Mutated Infection with their rotations' disease dispels.

import { PROFESSOR, professorAI } from "../professor.ts";
import { roomDoor } from "../../roomObjects.ts";
import type { BossModule, Mark } from "../../boss.ts";
import type { World } from "../../types.ts";
import { eventsOf } from "../../stream.ts";
import { alerts } from "./alerts.ts";
import texts from "./texts.json" with { type: "json" };
import {
  EVENT_MUTATED_INFECTION, EVENT_ROTFACE_OOZE_FLOOD, EVENT_ROTFACE_VILE_GAS, EVENT_SLIME_SPRAY, ROTFACE, burning, burnsNext, cureWaits, died, engage, oozePursuits, oozesAI, rotfaceAI,
  spawnRotface, spraying, stacksOnOozes,
} from "./script.ts";

const S = ROTFACE.spells;
const players = (world: World) => new Set(world.units.filter((u) => u.kind === "player").map((u) => u.id));
const hits = (spell: number) => (world: World) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => e.spell === spell && p.has(e.unit)).length; };

const marks = (world: World): Mark[] => [
  ...burning(world).map((z): Mark => ({ kind: "zone", id: z.id, x: z.pos.x, y: z.pos.y, radius: z.radius, spell: z.spell })),
  // Slime Spray's cone: its two edges.
  ...spraying(world).flatMap((f): Mark[] => [-1, 1].map((side) => ({
    kind: "line", from: f.pos, to: { x: f.pos.x + 40 * Math.cos(f.facing + side * f.half), y: f.pos.y + 40 * Math.sin(f.facing + side * f.half) }, target: null,
  }))),
];

export const rotface: BossModule = {
  id: "rotface",
  room: {
    map: 631,
    facing: ROTFACE.facing,
    // The passage from the Plagueworks, on the side he faces.
    entrance: { x: 4446, y: 3075 },
    // A flat floor over the whole round room (as Festergut's, its twin), so no height field.
    floor: 360.4,
    probe: 364,
    cut: { top: 14, view: 31 },
    lines: [],
    castBarHeight: 7,
    sounds: { ambience: 501, music: 557 },
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
    // gameobject / gameobject_template of AzerothCore's world database; doors by DoorData (instance_icecrown_citadel.cpp).
    objects: [
      { entry: 201370, display: 9173, pos: [4445.72, 3085.06, 359.45], facing: -Math.PI / 2, size: 3.48, state: roomDoor },
      { entry: 201615, display: 9202, pos: [4432.27, 3090.88, 362.25], facing: Math.PI / 2, size: 4.93 },
    ],
  },
  stands: {
    // The puddle's creature 37006 and the pipes' floor stalkers 37013: their auras 69776 and 69785 draw the slime.
    [S.stickyOozeHit]: { entry: 37006, display: 11686, auras: [69776] },
    [S.oozeFloodHit]: { entry: 37013, display: 11686, auras: [69785] },
  },
  // He has no Berserk: a fight this long is lost.
  cap: 480,
  alerts,
  show: {
    casts: [S.slimeSpray, S.unstableExplosion, S.stickyOoze],
    swings: [],
    hud: [S.mutatedInfection, S.vileGas, S.oozeFloodHit, S.stickyOozeHit, S.unstableOoze],
    timeline: [
      { spell: S.slimeSpray, mark: "bar", color: "#7fae3a" },
      { spell: S.unstableExplosion, mark: "bar", color: "#d04040" },
      { spell: S.mutatedInfection, mark: "icon", icon: "infection" },
      { spell: S.oozeFlood, mark: "icon", icon: "flood" },
      { spell: S.vileGas, mark: "icon", icon: "vileGas" },
    ],
    icons: { infection: S.mutatedInfection, flood: S.oozeFloodHit, vileGas: S.vileGas, ooze: S.unstableOoze },
    zones: [S.oozeFloodHit, S.stickyOozeHit, S.unstableExplosionHit],
  },
  checks: [
    {
      id: "sprayHits", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:69508}: hits on players", deDE: "{spell:69508}: Treffer auf Spieler" },
      measure: hits(S.slimeSprayHit),
    },
    {
      id: "explosionHits", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:69839}: hits on players", deDE: "{spell:69839}: Treffer auf Spieler" },
      measure: hits(S.unstableExplosionHit),
    },
    {
      id: "floodHits", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:69789}: hits on players", deDE: "{spell:69789}: Treffer auf Spieler" },
      measure: hits(S.oozeFloodHit),
    },
    {
      id: "vileGasHits", show: "count", bad: 0, batch: "sum", only: { heroic: true },
      label: { enGB: "{spell:69240}: players hit by a neighbour", deDE: "{spell:69240}: Spieler von einem Nachbarn getroffen" },
      measure: hits(S.vileGasSpew),
    },
    {
      id: "oozeSwings", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{unit:36899}: swings that hit", deDE: "{unit:36899}: Nahkampftreffer" },
      measure: (world) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => p.has(e.unit) && (e.spell === 0 || e.spell === 6603) && world.units[e.source]?.kind === "bigOoze").length; },
    },
  ],
  texts: { names: texts.names, yells: texts.texts },
  spells: ROTFACE.spells,
  // creature_template entries and their creature_template_model displays.
  units: {
    boss: { entry: 36627, display: 31005, attackable: true, staysDead: true },
    littleOoze: { entry: 36897, display: 12349, attackable: true, staysDead: false },
    bigOoze: { entry: 36899, display: 30491, attackable: true, staysDead: false },
    professor: PROFESSOR,
  },
  timers: { spray: EVENT_SLIME_SPRAY, infection: EVENT_MUTATED_INFECTION, flood: EVENT_ROTFACE_OOZE_FLOOD, vileGas: EVENT_ROTFACE_VILE_GAS },
  fixed: [
    { enGB: "Whoever moves also avoids ground that floods next, where possible.", deDE: "Wer sich bewegt, meidet möglichst auch Boden, der als Nächstes überflutet wird." },
  ],
  frontsHitAll: true,
  conditionLabels: {
    timers: {
      spray: { enGB: "{spell:69508}", deDE: "{spell:69508}" },
      infection: { enGB: "{spell:69674}", deDE: "{spell:69674}" },
      flood: { enGB: "{spell:69789}", deDE: "{spell:69789}" },
      vileGas: { enGB: "{spell:69240}", deDE: "{spell:69240}" },
    },
    counters: {
      stacks: { enGB: "{spell:69558} on {unit:36899}", deDE: "{spell:69558} auf {unit:36899}" },
      infected: { enGB: "Players with {spell:69674}", deDE: "Spieler mit {spell:69674}" },
    },
  },
  counters: {
    stacks: stacksOnOozes,
    infected: (world) => world.units.filter((u) => u.kind === "player" && u.alive && u.auras.some((a) => a.spell === S.mutatedInfection)).length,
  },
  spawn: (world, at, facing) => spawnRotface(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by),
  systems: { ai: [rotfaceAI, oozesAI, professorAI], effects: [] },
  hooks: { died },
  triggers: [
    { id: "explosion", edge: true, label: { enGB: "{unit:36899} casts {spell:69839}", deDE: "{unit:36899} wirkt {spell:69839}" }, when: { counter: "stacks", atLeast: 5 } },
  ],
  zones: burning,
  burnsNext,
  apart: ROTFACE.vileGasRadius,
  cureWaits,
  fronts: spraying,
  marks,
  pursuits: oozePursuits,
  // 6 s of retching (69240's MOD_CONFUSE 5).
  incapacitating: [S.vileGas],
  charms: [],
  targets: [],
  mechanics: {
    "kite-ooze": {
      rule: "kite", units: ["bigOoze", "littleOoze"], ending: "unstableExplosion", icon: "ooze",
      label: {
        enGB: "A tank of these slots draws {unit:36899} round the outside of the room, ahead of {spell:69789}, and keeps out of its reach.",
        deDE: "Ein Tank dieser Gruppen zieht {unit:36899} außen durch den Raum, vor {spell:69789} her, und bleibt außer Reichweite.",
      },
    },
    "lead-ooze": {
      rule: "lead", aura: "mutatedInfection", hunters: ["littleOoze"], to: ["bigOoze", "littleOoze"], ending: "unstableExplosion", icon: "infection",
      label: {
        enGB: "Who has {spell:69674} or {unit:36897} after them brings it to {unit:36899}, or to the next {unit:36897}, and then goes back.",
        deDE: "Wer {spell:69674} hat oder von {unit:36897} verfolgt wird, bringt ihn zu {unit:36899} oder zum nächsten {unit:36897} und geht dann zurück.",
      },
    },
  },
  reactions: {},
  starts: [],
};
