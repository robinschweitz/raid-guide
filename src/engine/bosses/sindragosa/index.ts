// Sindragosa's boss module: what the engine reads about her. Her fight itself is script.ts. The rules (shelter.ts): whom she marks goes to a
// place of his own, and everyone hides behind the tombs from her bombs and her Mystic Buffet.

import { roomDoor } from "../../roomObjects.ts";
import type { BossModule } from "../../boss.ts";
import type { World } from "../../types.ts";
import { eventsOf } from "../../stream.ts";
import { alerts } from "./alerts.ts";
import texts from "./texts.json" with { type: "json" };
import { ground } from "./ground.ts";
import {
  airborne, bombs, cold, covers, damageLands, died, engage, entombed, EVENT_AIR_PHASE, EVENT_CLEAVE, EVENT_FROST_BREATH, EVENT_ICE_TOMB, EVENT_ICY_GRIP, EVENT_TAIL_SMASH,
  EVENT_UNCHAINED_MAGIC, inLastPhase, inSight, shelter, SINDRAGOSA, sindragosaAI, spared, spawnSindragosa, arrival
} from "./script.ts";

const S = SINDRAGOSA.spells;
const players = (world: World) => new Set(world.units.filter((u) => u.kind === "player").map((u) => u.id));
const hits = (...spells: number[]) => (world: World) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => spells.includes(e.spell) && p.has(e.unit)).length; };
/** Blistering Cold's circle for the bots: its 25 yd and a player's reach. */
const COLD = SINDRAGOSA.coldRadius + 1.5;

export const sindragosaModule: BossModule = {
  id: "sindragosa",
  room: {
    map: 631,
    facing: SINDRAGOSA.facing,
    // The head of the stairs in the west.
    entrance: { x: 4358, y: 2486 },
    floor: 203.4,
    probe: 212,
    cut: { top: 20, view: 40 },
    lines: [],
    castBarHeight: 14,
    sounds: { ambience: 466, music: 560 },
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
    ground,
    // gameobject / gameobject_template of AzerothCore's world database; doors by DoorData (instance_icecrown_citadel.cpp).
    objects: [
      { entry: 201373, display: 9172, pos: [4274.2, 2484.56, 210.46], facing: Math.PI, size: 3.33, state: roomDoor },
      { entry: 202396, display: 9214, pos: [4309.69, 2491.27, 211.17], facing: 0.21, size: 2, state: roomDoor },
      { entry: 201369, display: 9172, pos: [4356.76, 2394.81, 219.6], facing: -Math.PI / 2, size: 3.33 },
      { entry: 201379, display: 9172, pos: [4356.76, 2438.04, 357.83], facing: -Math.PI / 2, size: 3.33 },
    ],
  },
  stands: { [S.frostBomb]: { entry: 37186, display: 15880, auras: [70022] } },
  // Berserk after 10 minutes.
  cap: 660,
  alerts,
  show: {
    casts: [S.frostBreath, S.frostBreath2, S.tailSmash, S.blisteringCold],
    swings: [S.cleave],
    hud: [S.frostBeacon, S.iceTomb, S.asphyxiation, S.unchainedMagic, S.instability, S.chilled, S.buffetStack, S.frostBreath, S.frostBreath2],
    timeline: [
      { spell: S.blisteringCold, mark: "bar", color: "#5fb8ff" },
      { spell: S.icyGrip, mark: "icon", icon: "icyGrip" },
      { spell: S.frostBeacon, mark: "icon", icon: "beacon" },
      { spell: S.unchainedMagic, mark: "icon", icon: "unchained" },
      { spell: S.frostBomb, mark: "icon", icon: "bomb" },
    ],
    icons: { icyGrip: S.icyGrip, beacon: S.frostBeacon, unchained: S.unchainedMagic, bomb: S.frostBomb, buffet: S.buffetStack, tomb: S.iceTomb },
    zones: [S.blisteringCold, S.frostBomb],
  },
  checks: [
    {
      id: "coldHits", show: "count", bad: 1, batch: "sum",
      label: { enGB: "{spell:70123}: hits on players", deDE: "{spell:70123}: Treffer auf Spieler" },
      measure: hits(S.blisteringCold),
    },
    {
      id: "bombHits", show: "count", bad: 1, batch: "sum",
      label: { enGB: "{spell:69845}: hits on players", deDE: "{spell:69845}: Treffer auf Spieler" },
      measure: hits(S.frostBomb),
    },
    {
      id: "frozen", show: "count", batch: "sum",
      label: { enGB: "{spell:70157}: players frozen", deDE: "{spell:70157}: eingefrorene Spieler" },
      measure: hits(S.iceTomb),
    },
    {
      id: "backlashHits", show: "count", batch: "sum",
      label: { enGB: "{spell:69770}: hits on players", deDE: "{spell:69770}: Treffer auf Spieler" },
      measure: hits(S.backlash),
    },
    {
      id: "asphyxiated", show: "count", batch: "sum",
      label: { enGB: "{spell:71665}: ticks on frozen players", deDE: "{spell:71665}: Ticks auf Eingefrorenen" },
      measure: hits(S.asphyxiation),
    },
  ],
  texts: { names: texts.names, yells: texts.texts },
  spells: SINDRAGOSA.spells,
  units: {
    boss: { entry: SINDRAGOSA.entry, display: 30362, attackable: true, staysDead: true, faction: 2068 },
    // Lies 5 s (boss_sindragosa.cpp l.731).
    tomb: { entry: SINDRAGOSA.tomb.entry, display: 30890, attackable: true, staysDead: false, corpse: 5000, faction: 14 },
  },
  timers: {
    cleave: EVENT_CLEAVE, tail: EVENT_TAIL_SMASH, breath: EVENT_FROST_BREATH, unchained: EVENT_UNCHAINED_MAGIC, grip: EVENT_ICY_GRIP, air: EVENT_AIR_PHASE, beacon: EVENT_ICE_TOMB,
  },
  fixed: [
    { enGB: "In the air phase ice tombs are left while bombs are still to come.", deDE: "In der Luftphase bleiben Eisblöcke stehen, solange noch Bomben kommen.", in: ["air"] },
    { enGB: "In the last phase a tomb is left for up to 14 s while someone behind it still loses stacks.", deDE: "In der letzten Phase bleibt ein Eisblock bis zu 14 s stehen, wenn dahinter noch jemand Stapel verliert.", in: ["last"] },
  ],
  chapters: [
    {
      id: "ground", label: { enGB: "On the ground", deDE: "Am Boden" }, stages: ["normal"],
      signs: ["cleave", "tailSmash", "frostBreath", "unchainedMagic", "instability", "icyGrip", "blisteringCold", "chilled", "permeatingChill"],
    },
    {
      id: "air", label: { enGB: "In the air", deDE: "In der Luft" }, stages: ["air"],
      signs: ["airborne", "frostBeacon", "tomb", "iceTomb", "inTheIce", "asphyxiation", "frostBomb", "frostBombThrown"],
    },
    {
      id: "last", label: { enGB: "The last phase, below 35 %", deDE: "Die letzte Phase, unter 35 %" }, stages: ["last"],
      signs: ["lastPhase", "mysticBuffet", "buffetStack", "frostBreath2", "frostBeacon", "tomb", "iceTomb", "inTheIce", "asphyxiation", "cleave", "tailSmash", "unchainedMagic", "instability", "icyGrip", "blisteringCold", "chilled", "permeatingChill"],
    },
  ],
  conditionLabels: {
    timers: {
      cleave: { enGB: "{spell:19983}", deDE: "{spell:19983}" },
      tail: { enGB: "{spell:71077}", deDE: "{spell:71077}" },
      breath: { enGB: "{spell:69649}", deDE: "{spell:69649}" },
      unchained: { enGB: "{spell:69762}", deDE: "{spell:69762}" },
      grip: { enGB: "{spell:70117}", deDE: "{spell:70117}" },
      air: { enGB: "She takes off", deDE: "Sie hebt ab" },
      beacon: { enGB: "{spell:70126} in the last phase", deDE: "{spell:70126} in der letzten Phase" },
    },
    counters: {
      airborne: { enGB: "She is in the air (1) or not (0)", deDE: "Sie ist in der Luft (1) oder nicht (0)" },
      lastPhase: { enGB: "The last phase runs (1) or not (0)", deDE: "Die letzte Phase läuft (1) oder nicht (0)" },
    },
  },
  counters: {
    airborne: (_world, boss) => Number(airborne(boss)),
    lastPhase: (_world, boss) => Number(inLastPhase(boss)),
  },
  arrival,
  spawn: (world, at, facing) => spawnSindragosa(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by),
  systems: { ai: [sindragosaAI], effects: [] },
  hooks: { damage: damageLands, died },
  triggers: [
    { id: "air", edge: true, label: { enGB: "She is in the air", deDE: "Sie ist in der Luft" }, when: { counter: "airborne", atLeast: 1 } },
    { id: "last", edge: true, label: { enGB: "The last phase, below 35 %", deDE: "Die letzte Phase, unter 35 %" }, when: { counter: "lastPhase", atLeast: 1 } },
  ],
  zones: (world) => { const b = cold(world); return b ? [{ id: 2_000_000, pos: b.pos, facing: 0, radius: COLD, spell: S.blisteringCold }] : []; },
  marks: (world) => {
    const b = cold(world);
    return [
      ...(b ? [{ kind: "zone" as const, id: 2_000_000, x: b.pos.x, y: b.pos.y, radius: SINDRAGOSA.coldRadius, spell: S.blisteringCold }] : []),
      // The bomb's marker on the floor; it hurts everyone in sight.
      ...bombs(world).map((x) => ({ kind: "zone" as const, id: x.id, x: x.x, y: x.y, radius: 3, spell: S.frostBomb })),
    ];
  },
  covers,
  inSight: (world, a, b) => a === b || (!entombed(b) && inSight(world, a, b)),
  shelter,
  harmless: (bot, unit, world) => spared(world, bot, unit),
  pursuits: () => [],
  incapacitating: [S.iceTomb],
  charms: [],
  targets: [{ unit: "tomb", roles: ["melee", "ranged", "hunter"] }],
  mechanics: {
    "beacon": {
      rule: "stand", aura: "frostBeacon", icon: "beacon",
      label: { enGB: "Whom {spell:70126} marks goes to a place of his own and is frozen there.", deDE: "Wen {spell:70126} markiert, der geht auf einen eigenen Platz und wird dort eingefroren." },
    },
    "unchained": {
      rule: "stand", aura: "unchainedMagic", icon: "unchained",
      label: { enGB: "Who has {spell:69762} goes to a place away from the others.", deDE: "Wer {spell:69762} hat, geht auf einen Platz weg von den anderen." },
    },
    "shelter": {
      rule: "shelter", aura: "buffetStack", icon: "tomb",
      label: {
        enGB: "Hide behind an {unit:36980}: from each {spell:69845}, and in the last phase from these stacks of {spell:70127} on until they are gone.",
        deDE: "Hinter einem {unit:36980} verstecken: vor jeder {spell:69845} und in der letzten Phase ab so vielen Stapeln {spell:70127}, bis sie weg sind.",
      },
    },
    "swap": {
      rule: "taunt-at-stacks", aura: "buffetStack", icon: "buffet",
      label: { enGB: "At these stacks of {spell:70127} on the tank the other tank taunts her.", deDE: "Ab so vielen Stapeln {spell:70127} auf dem Tank spottet der andere Tank sie ab." },
    },
  },
  reactions: {},
  starts: [],
};
