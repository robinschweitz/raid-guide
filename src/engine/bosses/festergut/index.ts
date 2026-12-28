// Festergut's boss module: what the engine reads about him. His fight itself is script.ts.
// The triggers: he casts Pungent Blight; a player holds a Gas Spore. The reflexes: the raid gathers around the spores (the playbook's
// gather-spores rule, gather.ts) and spreads again after them for Vile Gas (its places); the tanks swap at nine Gastric Bloats (ten
// explode); whoever stands where a Malleable Goo will land steps out (zones).

import { roomDoor } from "../../roomObjects.ts";
import type { BossModule, Mark, Zone } from "../../boss.ts";
import type { World } from "../../types.ts";
import { eventsOf } from "../../stream.ts";
import { stacksOf } from "../../combat.ts";
import { alerts } from "./alerts.ts";
import texts from "./texts.json" with { type: "json" };
import { PROFESSOR, professorAI } from "../professor.ts";
import {
  EVENT_FESTERGUT_GOO, EVENT_GASTRIC_BLOAT, EVENT_GAS_SPORE, EVENT_INHALE_BLIGHT, EVENT_VILE_GAS, FESTERGUT, died, engage, festergutAI, gooPlaces, spawnFestergut, gasThinness
} from "./script.ts";

const S = FESTERGUT.spells;
const players = (world: World) => new Set(world.units.filter((u) => u.kind === "player").map((u) => u.id));

/** Where a Malleable Goo will land (heroic): seen from its throw on, as its missile and its mark on the floor show it in the game. */
const zones = (world: World): Zone[] => gooPlaces(world).map((g) => ({ id: g.id, pos: { x: g.x, y: g.y }, facing: 0, radius: FESTERGUT.gooRadius, spell: S.malleableGooHit }));
const marks = (world: World): Mark[] => zones(world).map((z): Mark => ({ kind: "zone", id: z.id, x: z.pos.x, y: z.pos.y, radius: z.radius, spell: z.spell }));

export const festergut: BossModule = {
  id: "festergut",
  room: {
    map: 631,
    facing: FESTERGUT.facing,
    // The passage from the Plagueworks, on the side he faces.
    entrance: { x: 4268, y: 3075 },
    // A flat floor over the whole round room (baked from map 631 on 24 Dec 2026: 360.4 everywhere), so no height field.
    floor: 360.4,
    probe: 364,
    cut: { top: 14, view: 31 },
    lines: [],
    castBarHeight: 7,
    sounds: { ambience: 501, music: 557 },
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
    // gameobject / gameobject_template of AzerothCore's world database; doors by DoorData (instance_icecrown_citadel.cpp).
    objects: [
      { entry: 201371, display: 9173, pos: [4267.71, 3085.06, 359.45], facing: -Math.PI / 2, size: 3.51, state: roomDoor },
      { entry: 201616, display: 9202, pos: [4280.84, 3090.88, 362.33], facing: Math.PI / 2, size: 5.25 },
      // The gas on the floor: Gas Dummy 36659 with Gaseous Blight's look, thinner with each inhale (69126, 69152, 69154); none after the third.
      { entry: 36659, creature: 11686, pos: [4267.87, 3137.33, 360.5], facing: 0, auras: [[69126], [69152], [69154]], state: gasThinness },
    ],
  },
  // His Berserk at 5 min (l.125): a fight still going then ends within a minute; the pull adds its countdown.
  cap: 380,
  alerts,
  show: {
    casts: [S.inhaleBlight, S.pungentBlight],
    swings: [],
    hud: [S.inhaledBlight, S.pungentBlight, S.gasSporeAura, S.inoculated, S.blightedSpores, S.vileGas, S.gastricBloat, S.malleableGooHit, S.berserk],
    timeline: [
      { spell: S.gasSpore, mark: "icon", icon: "spore" },
      { spell: S.inhaleBlight, mark: "bar", color: "#7fae3a" },
      { spell: S.pungentBlight, mark: "bar", color: "#d04040" },
      { spell: S.vileGas, mark: "icon", icon: "vileGas" },
      { spell: S.malleableGoo, mark: "icon", icon: "goo" },
    ],
    icons: { spore: S.gasSporeAura, vileGas: S.vileGas, bloat: S.gastricBloat, goo: S.malleableGooHit },
    zones: [S.malleableGooHit],
  },
  checks: [
    {
      id: "notInoculated", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:69195}: players without three {spell:69291}", deDE: "{spell:69195}: Spieler ohne dreimal {spell:69291}" },
      measure: (world) => {
        // The stacks each player held as it landed, from the aura events before it.
        const p = players(world), held = new Map<number, number>();
        const hits = eventsOf(world.events, "damage").filter((e) => e.spell === S.pungentBlight && p.has(e.unit));
        const auras = eventsOf(world.events, "aura").filter((e) => e.spell === S.inoculated);
        let i = 0, short = 0;
        for (const hit of hits) {
          for (; i < auras.length && auras[i]!.t < hit.t; i++) held.set(auras[i]!.unit, auras[i]!.on ? auras[i]!.stacks ?? 1 : 0);
          if ((held.get(hit.unit) ?? 0) < 3) short++;
        }
        return short;
      },
    },
    {
      id: "vileGasHits", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:69240}: players hit by a neighbour", deDE: "{spell:69240}: Spieler von einem Nachbarn getroffen" },
      measure: (world) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => e.spell === S.vileGasSpew && p.has(e.unit)).length; },
    },
    {
      id: "bloatSwaps", show: "count", batch: "sum",
      label: { enGB: "{spell:72219}: tank swaps", deDE: "{spell:72219}: Tankwechsel" },
      measure: (world) => eventsOf(world.events, "target").filter((e) => world.units[e.unit]?.kind === "boss" && e.target !== null && world.units[e.target]?.role === "tank").length - 1,
    },
    {
      id: "gooHits", show: "count", bad: 0, batch: "sum", only: { heroic: true },
      label: { enGB: "{spell:72297}: players hit", deDE: "{spell:72297}: Spieler getroffen" },
      measure: (world) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => e.spell === S.malleableGooHit && p.has(e.unit)).length; },
    },
  ],
  texts: { names: texts.names, yells: texts.texts },
  spells: FESTERGUT.spells,
  // creature_template 36626 and its creature_template_model display.
  units: { boss: { entry: 36626, display: 31006, attackable: true, staysDead: true }, professor: PROFESSOR },
  timers: { inhale: EVENT_INHALE_BLIGHT, spores: EVENT_GAS_SPORE, vileGas: EVENT_VILE_GAS, bloat: EVENT_GASTRIC_BLOAT, goo: EVENT_FESTERGUT_GOO },
  conditionLabels: {
    timers: {
      inhale: { enGB: "{spell:69165} or {spell:69195}", deDE: "{spell:69165} oder {spell:69195}" },
      spores: { enGB: "{spell:69278}", deDE: "{spell:69278}" },
      vileGas: { enGB: "{spell:69240}", deDE: "{spell:69240}" },
      bloat: { enGB: "{spell:72219}", deDE: "{spell:72219}" },
      goo: { enGB: "{spell:72297}", deDE: "{spell:72297}" },
    },
    counters: {
      inhales: { enGB: "{spell:69165} since the last {spell:69195}", deDE: "{spell:69165} seit der letzten {spell:69195}" },
      sporeHolders: { enGB: "Players with {spell:69278}", deDE: "Spieler mit {spell:69278}" },
    },
  },
  counters: {
    inhales: (_world, boss) => boss.ai.inhales as number,
    sporeHolders: (world) => world.units.filter((u) => u.kind === "player" && u.alive && u.auras.some((a) => a.spell === S.gasSporeAura)).length,
  },
  spawn: (world, at, facing) => spawnFestergut(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by),
  systems: { ai: [festergutAI, professorAI], effects: [] },
  // Gastric Bloat: +10 % damage a stack for its holder (72219 effect 1).
  hooks: { died, done: (unit) => 1 + 0.1 * stacksOf(unit, S.gastricBloat) },
  triggers: [
    { id: "pungent", edge: true, label: { enGB: "He casts {spell:69195}", deDE: "Er wirkt {spell:69195}" }, when: { casting: "pungentBlight" } },
  ],
  zones,
  marks,
  pursuits: () => [],
  // 6 s of retching (69240's MOD_CONFUSE 5).
  incapacitating: [S.vileGas],
  charms: [],
  targets: [],
  mechanics: {
    "gather-spores": {
      rule: "gather", aura: "gasSporeAura", icon: "spore",
      label: {
        enGB: "While players hold {spell:69278}, these groups gather, each at its place and with a spore of its own, for {spell:69291}. A group without one gets it from a group with two.",
        deDE: "Solange Spieler {spell:69278} haben, sammeln sich diese Gruppen, jede an ihrem Platz und mit einer eigenen Spore, für {spell:69291}. Eine Gruppe ohne Spore bekommt sie von einer Gruppe mit zweien.",
      },
    },
    "swap-bloat": {
      rule: "taunt-at-stacks", aura: "gastricBloat", icon: "bloat",
      label: {
        enGB: "{spell:72219} on the tank who holds him: at this many stacks the other tank of these slots taunts him off. The tenth explodes.",
        deDE: "{spell:72219} auf dem Tank, der ihn hält: Ab so vielen Stapeln spottet ihn der andere Tank dieser Gruppen ab. Der zehnte explodiert.",
      },
    },
  },
  reactions: {},
  starts: [],
};
