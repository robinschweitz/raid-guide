// Deathbringer Saurfang's boss module: what the engine reads about him. His fight itself is script.ts.
// The acceptance test of the boss module (spec §1): his change set should touch only this folder, his
// playbook and his texts; anything else is a boundary finding (docs/NIGHT-REPORT.md).
// He fights at the top of his stairs (deathbringerPos), not at his spawn inside the doorway.
// The triggers: a Blood Beast stands; his Frenzy (at 30 %). The reflexes: the bodies kill the beasts
// (the ranged first, the melee when one is in reach); the tanks swap on Rune of Blood (the playbook's
// taunt-at-stacks at 1); Blood Nova is answered by the playbook's spread, not by a reflex.

import { passage } from "../../roomObjects.ts";
import type { BossModule } from "../../boss.ts";
import type { World } from "../../types.ts";
import { eventsOf } from "../../stream.ts";
import texts from "./texts.json" with { type: "json" };
import { ground } from "./ground.ts";
import { intro, outro, rides } from "./scene.ts";
import { alerts } from "./alerts.ts";
import { EVENT_RUNE_OF_BLOOD, EVENT_SUMMON_BLOOD_BEAST, SAURFANG, beastPursuits, beastsAI, damageTaken, died, engage, saurfangAI, spawnSaurfang } from "./script.ts";

const S = SAURFANG.spells;
const players = (world: World) => new Set(world.units.filter((u) => u.kind === "player").map((u) => u.id));

export const saurfang: BossModule = {
  id: "saurfang",
  room: {
    map: 631,
    facing: SAURFANG.facing,
    // Where the raid comes onto his platform: its west side, facing him.
    entrance: { x: -545, y: 2211.1 },
    floor: 541.1,
    probe: 545,
    cut: { top: 14, view: 22 },
    lines: [],
    castBarHeight: 4,
    sounds: { ambience: 499, music: 542 },
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
    ground,
    // gameobject / gameobject_template of AzerothCore's world database; doors by DoorData (instance_icecrown_citadel.cpp).
    objects: [
      { entry: 201825, display: 9124, pos: [-469.62, 2211.3, 541.14], facing: Math.PI, size: 0.59, state: passage },
    ],
  },
  // His Berserk at 8 min (10N, l.377): a fight still going then ends within a minute; the pull adds its countdown.
  cap: 560,
  alerts,
  show: {
    casts: [S.bloodNovaCast, S.markOfTheFallenChampion],
    swings: [],
    hud: [S.bloodPower, S.runeOfBlood, S.boilingBlood, S.bloodNova, S.markOfTheFallenChampion, S.frenzy, S.berserk],
    timeline: [
      { spell: S.summonBloodBeast, mark: "icon", icon: "beast" },
      { spell: S.bloodNovaCast, mark: "bar", color: "#d04040" },
    ],
    icons: { beast: S.summonBloodBeast, rune: S.runeOfBlood, trap: 13809, defensive: 48792 },
    zones: [],
  },
  checks: [
    {
      id: "marks", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:72293}: players marked", deDE: "{spell:72293}: Spieler gezeichnet" },
      measure: (world) => eventsOf(world.events, "aura").filter((e) => e.spell === S.markOfTheFallenChampion && e.on).length,
    },
    {
      id: "novaSplash", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:72380}: players hit beside its target", deDE: "{spell:72380}: Spieler neben dem Ziel getroffen" },
      measure: (world) => {
        const p = players(world);
        const targets = new Map(eventsOf(world.events, "spell").filter((e) => e.spell === S.bloodNova).map((e) => [e.t, e.target]));
        return eventsOf(world.events, "damage").filter((e) => e.spell === S.bloodNova && p.has(e.unit) && targets.get(e.t) !== e.unit).length;
      },
    },
    {
      id: "beastHits", show: "count", batch: "sum",
      label: { enGB: "{unit:38508}: hits on players", deDE: "{unit:38508}: Treffer auf Spieler" },
      measure: (world) => {
        const p = players(world);
        return eventsOf(world.events, "damage").filter((e) => p.has(e.unit) && world.units[e.source]?.kind === "beast").length;
      },
    },
    {
      id: "runeSwaps", show: "count", batch: "sum",
      label: { enGB: "{spell:72410}: tank swaps", deDE: "{spell:72410}: Tankwechsel" },
      measure: (world) => eventsOf(world.events, "target").filter((e) => world.units[e.unit]?.kind === "boss" && e.target !== null && world.units[e.target]?.role === "tank").length - 1,
    },
  ],
  texts: { names: texts.names, yells: texts.texts },
  spells: SAURFANG.spells,
  // creature_template 37813 / 38508 and their creature_template_model displays.
  units: {
    // Blood Power is his energy (Reset: SetPower(POWER_ENERGY, 0)).
    boss: { entry: 37813, display: 30790, attackable: true, staysDead: true, power: "energy" },
    muradin: { entry: 37200, display: 30582, attackable: false, staysDead: false, inert: true },
    marine: { entry: 37830, display: 30598, looks: [30599, 30600, 30601], attackable: false, staysDead: false, inert: true },
    // The ending's: he carries his son (creature_template VehicleId 599).
    overlord: { entry: 37187, display: 30583, vehicle: 599, attackable: false, staysDead: false, inert: true },
    varian: { entry: 37879, display: 28127, attackable: false, staysDead: false, inert: true },
    jaina: { entry: 37188, display: 30865, attackable: false, staysDead: false, inert: true },
    stormwindPortal: { entry: 37880, display: 27653, attackable: false, staysDead: false, inert: true },
    beast: { entry: 38508, display: 31107, looks: [31163, 31164], attackable: true, staysDead: false, places: [
      { enGB: "at his right", deDE: "rechts von ihm" }, { enGB: "at his left", deDE: "links von ihm" },
      { enGB: "behind him, left", deDE: "hinten links" }, { enGB: "behind him, right", deDE: "hinten rechts" }, { enGB: "in front of him", deDE: "vor ihm" }] },
  },
  // His Blood Beasts' timer, for the hunters' trap and the playbook's triggers.
  // and his Rune of Blood's, for the tank swap (the free tank keeps his taunt for it).
  timers: { beasts: EVENT_SUMMON_BLOOD_BEAST, rune: EVENT_RUNE_OF_BLOOD },
  conditionLabels: { timers: { beasts: { enGB: "{spell:72172}", deDE: "{spell:72172}" }, rune: { enGB: "{spell:72410}", deDE: "{spell:72410}" } }, counters: {} },
  counters: {},
  intro,
  outro,
  rides,
  spawn: (world, at, facing) => spawnSaurfang(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by),
  systems: { ai: [saurfangAI, beastsAI], effects: [] },
  hooks: { damage: damageTaken, died },
  triggers: [
    { id: "beasts", label: { enGB: "A {unit:38508} stands", deDE: "Eine {unit:38508} steht" }, when: { alive: "beast" } },
    { id: "frenzy", edge: true, label: { enGB: "He is in {spell:72737} (30 %)", deDE: "Er ist in {spell:72737} (30 %)" }, when: { aura: "frenzy" } },
  ],
  zones: () => [],
  marks: () => [],
  pursuits: beastPursuits,
  incapacitating: [],
  charms: [],
  // The default kill order: the Blood Beasts before him, the ranged and hunters first; the melee only
  // when one comes into their reach (the guides: never face-tank them).
  targets: [{ unit: "beast", roles: ["ranged", "hunter", "melee"] }],
  mechanics: {
    "defensive-blood-power": {
      rule: "defensive-at-power", icon: "defensive",
      label: {
        enGB: "From this much {spell:72371} on (his damage +1 % per point), the tank of these slots who holds him uses his next defensive cooldown.",
        deDE: "Ab so viel {spell:72371} (sein Schaden +1 % je Punkt) zieht der Tank dieser Gruppen, der ihn hält, seinen nächsten Defensiv-Cooldown.",
      },
    },
    "reach-beast": {
      rule: "reach", units: ["beast"],
      label: {
        enGB: "A {unit:38508} out of these slots' reach from their spot: they go into reach, kill it and go back.",
        deDE: "Eine {unit:38508} außerhalb der Reichweite dieser Gruppen: Sie gehen in Reichweite, töten sie und gehen zurück.",
      },
    },
    "trap-beasts": {
      rule: "trap", timer: "beasts", icon: "trap",
      label: {
        enGB: "So many seconds before the {unit:38508}s come, these slots' hunters lay a {spell:13809} at him, so the beasts are slowed, then Disengage back to their spot.",
        deDE: "So viele Sekunden bevor die {unit:38508}n kommen, legen die Jäger dieser Gruppen eine {spell:13809} an ihm, damit die Bestien verlangsamt sind, und springen dann per Rückzug zurück auf ihren Platz.",
      },
    },
    "taunt-beast": {
      rule: "taunt-near", units: ["beast"], icon: "beast",
      label: {
        enGB: "A {unit:38508} within this many yards of a player it runs at: a tank of these slots taunts it to himself.",
        deDE: "Eine {unit:38508}, die so viele Meter an einen Spieler herankommt, den sie angreift: Ein Tank dieser Gruppen spottet sie zu sich.",
      },
    },
    "swap-rune": {
      rule: "taunt-at-stacks", aura: "runeOfBlood", timer: "rune", icon: "rune",
      label: {
        enGB: "{spell:72410} on the tank who holds him: at this many stacks (1: at once) the other tank of these slots taunts him off.",
        deDE: "{spell:72410} auf dem Tank, der ihn hält: Ab so vielen Stapeln (1: sofort) spottet ihn der andere Tank dieser Gruppen ab.",
      },
    },
  },
  reactions: {
    "flee-beast": { capability: "flee", on: "pursuit", label: { enGB: "Run from the {unit:38508}", deDE: "Vor der {unit:38508} weglaufen" } },
  },
  starts: [],
};
