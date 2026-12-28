// The Blood Prince Council's boss module: what the engine reads about the three princes. Their fight itself is script.ts.
// The triggers: which prince the Blood Orb empowers, and Valanar's empowered Shock Vortex about to go off. The rules: a tank collects the
// Dark Nuclei for Keleseth (collect.ts), whom a ball of flame is after runs from it (oozes.ts), the bombs' slots walk into reach of a
// Kinetic Bomb that comes down. The reflexes: out of the Shock Vortices (zones), and out of Glittering Sparks' cone for the melee (fronts).

import { passage, roomDoor } from "../../roomObjects.ts";
import type { BossModule } from "../../boss.ts";
import type { World } from "../../types.ts";
import { inWorld } from "../../world.ts";
import { eventsOf } from "../../stream.ts";
import { alerts } from "./alerts.ts";
import texts from "./texts.json" with { type: "json" };
import { ground } from "./ground.ts";
import { intro } from "./scene.ts";
import {
  COUNCIL, EVENT_FLAME, EVENT_INVOCATION, EVENT_KINETIC_BOMB, EVENT_SHADOW_RESONANCE, EVENT_SHOCK_VORTEX, EVENT_SPARKS, ballPursuits, burning, councilAI, damageTaken, died,
  empowered, engage, harmless, lowestBomb, marks, nucleiOnTank, sparkFront, spawnCouncil, vortexIn, links,
} from "./script.ts";

const S = COUNCIL.spells;
const players = (world: World) => new Set(world.units.filter((u) => u.kind === "player").map((u) => u.id));
const hits = (...spells: number[]) => (world: World) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => spells.includes(e.spell) && p.has(e.unit)).length; };
const prince = { attackable: true, staysDead: true } as const;

export const councilModule: BossModule = {
  id: "council",
  room: {
    map: 631,
    facing: COUNCIL.facing,
    // The west end of the hall, opposite the dais.
    entrance: { x: 4594, y: 2769 },
    floor: 361.2,
    probe: 368,
    cut: { top: 14, view: 22 },
    lines: [],
    castBarHeight: 5,
    sounds: { ambience: 502, music: 561 },
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
    ground,
    // gameobject / gameobject_template of AzerothCore's world database; doors by DoorData (instance_icecrown_citadel.cpp).
    objects: [
      { entry: 201376, display: 9124, pos: [4581.03, 2769.33, 361.21], facing: Math.PI, size: 0.85, state: roomDoor },
      { entry: 201377, display: 9124, pos: [4658.27, 2709.65, 361.22], facing: -Math.PI / 2, state: passage },
      { entry: 201378, display: 9124, pos: [4658.27, 2828.9, 361.22], facing: -Math.PI / 2, state: passage },
      { entry: 201741, display: 8365, pos: [4573.8, 2854.84, 384.68], facing: 1.94, size: 1.5 },
      { entry: 201741, display: 8365, pos: [4522.76, 2769.22, 351.1], facing: -3.11, size: 1.5 },
      { entry: 201741, display: 8365, pos: [4574.18, 2683.47, 384.68], facing: -0.59, size: 1.5 },
    ],
  },
  stands: { [S.shockVortexHit]: { entry: 38422, display: 23258, auras: [72633] } },
  // Berserk after 10 minutes.
  cap: 640,
  alerts,
  show: {
    casts: [S.shadowLance, S.empoweredShadowLance, S.conjureFlame, S.conjureEmpoweredFlame, S.kineticBombTarget, S.shockVortex, S.empoweredShockVortex],
    swings: [],
    hud: [S.nucleusResist, S.shadowPrisonDamage, S.glitteringSparksHit, S.shockVortexHit, S.invocationValanar, S.invocationKeleseth, S.invocationTaldaram],
    timeline: [
      { spell: S.empoweredShockVortex, mark: "bar", color: "#7a9ad0" },
      { spell: S.conjureEmpoweredFlame, mark: "bar", color: "#d07030" },
      { spell: S.conjureFlame, mark: "bar", color: "#a07040" },
      { spell: S.shockVortex, mark: "icon", icon: "vortex" },
      { spell: S.kineticBombTarget, mark: "icon", icon: "kineticBomb" },
      { spell: S.shadowResonance, mark: "icon", icon: "darkNucleus" },
      { spell: S.glitteringSparks, mark: "icon", icon: "sparks" },
    ],
    icons: { vortex: S.shockVortexHit, kineticBomb: S.kineticBombTarget, darkNucleus: S.shadowResonance, sparks: S.glitteringSparksHit, flameBall: S.conjureFlame, infernoBall: S.conjureEmpoweredFlame },
    zones: [S.shockVortexHit],
  },
  checks: [
    {
      id: "bombHits", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{unit:38454}: on the floor", deDE: "{unit:38454}: am Boden explodiert" },
      measure: (world) => eventsOf(world.events, "spell").filter((e) => e.spell === S.kineticBomb).length,
    },
    {
      id: "vortexHits", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:72037}: hits on players", deDE: "{spell:72037}: Treffer auf Spieler" },
      measure: hits(S.shockVortexHit),
    },
    {
      id: "empoweredVortexHits", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:72039}: players hit by a neighbour", deDE: "{spell:72039}: Spieler von einem Nachbarn getroffen" },
      measure: hits(S.empoweredShockVortexHit),
    },
    {
      id: "flameHits", show: "count", batch: "sum",
      label: { enGB: "{spell:71393}: hits on players", deDE: "{spell:71393}: Treffer auf Spieler" },
      measure: hits(S.flames),
    },
    {
      id: "lanceMax", show: "count", batch: "sum",
      label: { enGB: "{spell:71815}: the hardest hit", deDE: "{spell:71815}: der härteste Treffer" },
      measure: (world) => Math.max(0, ...eventsOf(world.events, "damage").filter((e) => e.spell === S.empoweredShadowLance).map((e) => e.amount)),
    },
  ],
  texts: { names: texts.names, yells: texts.texts, encounter: { enGB: "Blood Council", deDE: "Rat des Blutes" } }, // DungeonEncounter.dbc 852
  spells: COUNCIL.spells,
  // creature_template entries and their creature_template_model displays.
  units: {
    boss: { entry: 37970, display: 30858, ...prince },
    keleseth: { entry: 37972, display: 30857, ...prince },
    taldaram: { entry: 37973, display: 30856, ...prince },
    // Who wakes them (scene.ts); her bytes1 50331648 is the flying tier. The orb is a trigger, NPC_FLOATING_TRIGGER, with display 11686.
    queen: { entry: 38004, display: 31093, flies: true, attackable: false, staysDead: false, inert: true },
    bloodOrb: { entry: 30298, display: 11686, flies: true, attackable: false, staysDead: false, inert: true },
    darkNucleus: { entry: 38369, display: 31196, attackable: true, staysDead: false },
    flameBall: { entry: 38332, display: 26767, flies: true, auras: [71706], attackable: false, staysDead: false },
    infernoBall: { entry: 38451, display: 26767, flies: true, auras: [71706, 71709], attackable: false, staysDead: false },
    kineticBomb: { entry: 38454, display: 31095, flies: true, auras: [72054], attackable: true, staysDead: false },
  },
  timers: { invocation: EVENT_INVOCATION, bomb: EVENT_KINETIC_BOMB, vortex: EVENT_SHOCK_VORTEX, nucleus: EVENT_SHADOW_RESONANCE, sparks: EVENT_SPARKS, flame: EVENT_FLAME },
  fixed: [
    { enGB: "No damage dealer attacks a prince who takes no damage at the time.", deDE: "Kein Schadensausteiler greift einen Prinzen an, der gerade keinen Schaden nimmt." },
    { enGB: "{unit:38454}: two ranged at a time hit it, and only once it is low.", deDE: "{unit:38454}: Es schlagen immer zwei Fernkämpfer darauf, und erst wenn sie tief ist." },
    { enGB: "The melee keep out of {spell:71806}.", deDE: "Der Nahkampf bleibt aus {spell:71806} heraus." },
  ],
  conditionLabels: {
    timers: {
      invocation: { enGB: "{spell:70952}: the next prince", deDE: "{spell:70952}: der nächste Prinz" },
      bomb: { enGB: "{unit:38454}", deDE: "{unit:38454}" },
      vortex: { enGB: "{spell:72037}", deDE: "{spell:72037}" },
      nucleus: { enGB: "{spell:71943}", deDE: "{spell:71943}" },
      sparks: { enGB: "{spell:71807}", deDE: "{spell:71807}" },
      flame: { enGB: "{spell:71718}", deDE: "{spell:71718}" },
    },
    counters: {
      valanar: { enGB: "{unit:37970} is empowered (1) or not (0)", deDE: "{unit:37970} ist ermächtigt (1) oder nicht (0)" },
      keleseth: { enGB: "{unit:37972} is empowered (1) or not (0)", deDE: "{unit:37972} ist ermächtigt (1) oder nicht (0)" },
      taldaram: { enGB: "{unit:37973} is empowered (1) or not (0)", deDE: "{unit:37973} ist ermächtigt (1) oder nicht (0)" },
      nuclei: { enGB: "{unit:38369} on the tank of {unit:37972}", deDE: "{unit:38369} auf dem Tank von {unit:37972}" },
      bombHeight: { enGB: "Height of the lowest {unit:38454} in yards", deDE: "Höhe der tiefsten {unit:38454} in Metern" },
      vortexIn: { enGB: "Seconds to the empowered {spell:72039}", deDE: "Sekunden bis zum mächtigen {spell:72039}" },
    },
  },
  counters: {
    valanar: (world) => Number(empowered(world) === "boss"),
    keleseth: (world) => Number(empowered(world) === "keleseth"),
    taldaram: (world) => Number(empowered(world) === "taldaram"),
    nuclei: nucleiOnTank,
    bombHeight: lowestBomb,
    vortexIn,
  },
  intro,
  spawn: (world, at, facing) => spawnCouncil(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by),
  systems: { ai: [councilAI], effects: [] },
  hooks: { damage: damageTaken, died },
  triggers: [
    { id: "vortex", edge: true, label: { enGB: "The empowered {spell:72039} comes within 5 s", deDE: "Der mächtige {spell:72039} kommt in 5 s" }, when: { counter: "vortexIn", below: 5 } },
    { id: "valanar", edge: true, label: { enGB: "{unit:37970} is empowered", deDE: "{unit:37970} ist ermächtigt" }, when: { counter: "valanar", atLeast: 1 } },
    { id: "keleseth", edge: true, label: { enGB: "{unit:37972} is empowered", deDE: "{unit:37972} ist ermächtigt" }, when: { counter: "keleseth", atLeast: 1 } },
    { id: "taldaram", edge: true, label: { enGB: "{unit:37973} is empowered", deDE: "{unit:37973} ist ermächtigt" }, when: { counter: "taldaram", atLeast: 1 } },
  ],
  zones: burning,
  apart: COUNCIL.empoweredVortex.radius,
  fronts: sparkFront,
  links,
  marks,
  pursuits: ballPursuits,
  harmless,
  lords: ["keleseth", "taldaram"],
  // Whom the Ball of Inferno Flame is after bears most of its flares, up to 1500 every 0.2 s, and then its Flames [I].
  healFirst: (world, unit) => (inWorld(world).some((u) => u.kind === "infernoBall" && u.alive && u.target === unit.id) ? 40 : 0),
  incapacitating: [],
  charms: [],
  targets: [],
  mechanics: {
    "collect-nuclei": {
      rule: "collect", burden: "shadowPrisonDamage", unit: "darkNucleus", of: "keleseth", icon: "darkNucleus",
      label: {
        enGB: "The tank of these slots draws every {unit:38369} onto himself, up to six, and goes back to {unit:37972}.",
        deDE: "Der Tank dieser Gruppen zieht jeden {unit:38369} auf sich, bis zu sechs, und geht zurück zu {unit:37972}.",
      },
    },
    "reach-bomb": {
      rule: "reach", units: ["kineticBomb"],
      label: { enGB: "Into range of a {unit:38454} that comes down, and keep it in the air.", deDE: "In Reichweite einer {unit:38454}, die herunterkommt, und sie in der Luft halten." },
    },
    "lure-ball": {
      rule: "lure", hunters: ["infernoBall"], stacks: "infernoStacks", burns: COUNCIL.ball.flare, bursts: COUNCIL.ball.flames, icon: "infernoBall",
      label: { enGB: "Whom {unit:38451} is after leads it past the raid and away from the others: it shrinks with everyone it burns on its way.", deDE: "Wen {unit:38451} verfolgt, der führt sie am Schlachtzug vorbei und von den anderen weg: Sie schrumpft mit jedem, den sie unterwegs verbrennt." },
    },
  },
  reactions: {},
  starts: [],
};
