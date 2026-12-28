// Blood-Queen Lana'thel's boss module: what the engine reads about her. Her fight itself is script.ts. The rules (blood.ts): a thirsty
// vampire bites the next player in the owner's order, whom the Pact binds run together, whom the Swarming Shadows follow runs along the wall.

import { passage, roomDoor } from "../../roomObjects.ts";
import type { BossModule } from "../../boss.ts";
import type { World } from "../../types.ts";
import { eventsOf } from "../../stream.ts";
import { alerts } from "./alerts.ts";
import texts from "./texts.json" with { type: "json" };
import { ground } from "./ground.ts";
import {
  airborne, bitable, bite, damageLands, died, done, engage, EVENT_AIR_PHASE, EVENT_DELIRIOUS_SLASH, EVENT_PACT, EVENT_SWARMING_SHADOWS, EVENT_TWILIGHT_BLOODBOLT,
  inBiteRange, LANATHEL, lanathelAI, patches, spawnLanathel, spreads, thirsts, vampireCount, links,
} from "./script.ts";

const S = LANATHEL.spells;
const players = (world: World) => new Set(world.units.filter((u) => u.kind === "player").map((u) => u.id));
const hits = (...spells: number[]) => (world: World) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => spells.includes(e.spell) && p.has(e.unit)).length; };

export const lanathelModule: BossModule = {
  id: "lanathel",
  room: {
    map: 631,
    facing: LANATHEL.facing,
    // The west door of her round room.
    entrance: { x: 4561, y: 2769 },
    floor: 400.6,
    probe: 408,
    cut: { top: 14, view: 24 },
    lines: [],
    castBarHeight: 6,
    sounds: { ambience: 500, music: 561 },
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
    ground,
    // gameobject / gameobject_template of AzerothCore's world database; doors by DoorData (instance_icecrown_citadel.cpp).
    objects: [
      { entry: 201746, display: 9213, pos: [4534.99, 2769.85, 403.65], facing: Math.PI, state: roomDoor },
      { entry: 201755, display: 9216, pos: [4522.51, 2769.28, 403.64], facing: Math.PI, state: passage },
    ],
  },
  stands: { [S.swarmingPatch]: { entry: 38163, display: 11686, auras: [71267] } },
  // Berserk after 5:30.
  cap: 400,
  alerts,
  show: {
    casts: [],
    swings: [S.deliriousSlash],
    hud: [S.essence, S.essenceBiter, S.bloodthirst, S.frenzy, S.vampiricBite, S.bloodMirror, S.bloodMirrorDamage, S.deliriousSlash, S.pact, S.swarmingShadows, S.inciteTerror, S.bloodboltWhirl],
    timeline: [
      { spell: S.bite, mark: "icon", icon: "bite" },
      { spell: S.vampiricBite, mark: "icon", icon: "bite" },
      { spell: S.pact, mark: "icon", icon: "pact" },
      { spell: S.swarmingShadows, mark: "icon", icon: "swarmingShadows" },
      { spell: S.inciteTerror, mark: "icon", icon: "terror" },
      { spell: S.bloodboltWhirl, mark: "icon", icon: "whirl" },
    ],
    icons: { bite: S.vampiricBite, pact: S.pact, swarmingShadows: S.swarmingShadows, terror: S.inciteTerror, whirl: S.bloodboltWhirl },
    zones: [S.swarmingPatch],
  },
  checks: [
    {
      id: "frenzied", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:70923}: players lost to her", deDE: "{spell:70923}: an sie verlorene Spieler" },
      measure: (world) => eventsOf(world.events, "spell").filter((e) => e.spell === S.frenzy).length,
    },
    {
      id: "bites", show: "count", batch: "sum",
      label: { enGB: "{spell:70946}: bites by players", deDE: "{spell:70946}: Bisse von Spielern" },
      measure: (world) => eventsOf(world.events, "spell").filter((e) => e.spell === S.vampiricBite).length,
    },
    {
      id: "pactHits", show: "count", batch: "sum",
      label: { enGB: "{spell:71340}: hits on players", deDE: "{spell:71340}: Treffer auf Spieler" },
      measure: hits(S.pactDamage),
    },
    {
      id: "shadowHits", show: "count", batch: "sum",
      label: { enGB: "{spell:71264}: hits on players", deDE: "{spell:71264}: Treffer auf Spieler" },
      measure: hits(S.swarmingPatch),
    },
    {
      id: "splashHits", show: "count", batch: "sum",
      label: { enGB: "{spell:71447}: neighbours hit", deDE: "{spell:71447}: getroffene Nachbarn" },
      measure: hits(S.twilightSplash),
    },
  ],
  texts: { names: texts.names, yells: texts.texts },
  spells: LANATHEL.spells,
  units: { boss: { entry: LANATHEL.entry, display: 31165, attackable: true, staysDead: true, faction: 16 } },
  timers: { slash: EVENT_DELIRIOUS_SLASH, pact: EVENT_PACT, shadows: EVENT_SWARMING_SHADOWS, bolt: EVENT_TWILIGHT_BLOODBOLT, air: EVENT_AIR_PHASE },
  chapters: [
    {
      id: "ground", label: { enGB: "On the ground", deDE: "Am Boden" }, stages: ["normal"],
      signs: ["pact", "swarmingShadows", "deliriousSlash", "bloodMirror", "twilightBolt", "bloodthirst", "bite", "vampiricBite", "essence", "slash", "shadows", "bolt", "vampires"],
    },
    {
      id: "air", label: { enGB: "In the air", deDE: "In der Luft" }, stages: ["air"],
      signs: ["inciteTerror", "bloodboltWhirl", "whirlBolt", "airborne", "spreads", "air", "bloodthirst", "bite", "vampiricBite", "essence", "vampires"],
    },
  ],
  conditionLabels: {
    timers: {
      slash: { enGB: "{spell:71623}", deDE: "{spell:71623}" },
      pact: { enGB: "{spell:71340}", deDE: "{spell:71340}" },
      shadows: { enGB: "{spell:71264}", deDE: "{spell:71264}" },
      bolt: { enGB: "{spell:71818}", deDE: "{spell:71818}" },
      air: { enGB: "She takes off", deDE: "Sie hebt ab" },
    },
    counters: {
      spreads: { enGB: "She takes off within 6 s or is in the air (1) or not (0)", deDE: "Sie hebt in 6 s ab oder ist in der Luft (1) oder nicht (0)" },
      airborne: { enGB: "She is on her way up, in the air or coming down (1) or not (0)", deDE: "Sie steigt auf, ist in der Luft oder landet (1) oder nicht (0)" },
      vampires: { enGB: "Vampires in the raid", deDE: "Vampire im Schlachtzug" },
    },
  },
  counters: {
    spreads: (world, boss) => Number(spreads(world, boss)),
    airborne: (_world, boss) => Number(airborne(boss)),
    vampires: vampireCount,
  },
  spawn: (world, at, facing) => spawnLanathel(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by),
  systems: { ai: [lanathelAI], effects: [] },
  hooks: { damage: damageLands, died, done },
  triggers: [
    { id: "air", edge: true, label: { enGB: "She takes off within 6 s", deDE: "Sie hebt in 6 s ab" }, when: { counter: "spreads", atLeast: 1 } },
  ],
  zones: (world) => patches(world).map((p) => ({ id: p.id, pos: { x: p.x, y: p.y }, facing: 0, radius: LANATHEL.patchRadius, spell: S.swarmingPatch })),
  apart: LANATHEL.splashRadius,
  links,
  marks: (world) => patches(world).map((p) => ({ kind: "zone", id: p.id, x: p.x, y: p.y, radius: LANATHEL.patchRadius, spell: S.swarmingPatch })),
  pursuits: () => [],
  incapacitating: [],
  charms: [S.frenzy],
  bites: { spell: S.vampiricBite, thirsts, may: bitable, inRange: inBiteRange, bite },
  targets: [],
  mechanics: {
    "bite": {
      rule: "bite", busy: ["pact", "swarmingShadows"], icon: "bite",
      label: {
        enGB: "Who has {spell:70877} bites the next player who is no vampire yet, in the order of these slots.",
        deDE: "Wer {spell:70877} hat, beißt den nächsten Spieler, der noch kein Vampir ist, in der Reihenfolge dieser Gruppen.",
      },
    },
    "pact": {
      rule: "meet", aura: "pact", icon: "pact",
      label: { enGB: "Whom {spell:71340} binds run together until it ends.", deDE: "Wen {spell:71340} verbindet, die laufen zusammen, bis er endet." },
    },
    "shadows": {
      rule: "trail", aura: "swarmingShadows", radius: 35, icon: "swarmingShadows",
      label: { enGB: "Whom {spell:71264} follow runs to the wall and along it, away from the others.", deDE: "Wem {spell:71264} folgen, der läuft zur Wand und an ihr entlang, weg von den anderen." },
    },
  },
  reactions: {},
  starts: [],
};
