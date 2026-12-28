import { is25, isHeroic } from "../../types.ts";
// Valithria Dreamwalker's boss module: what the engine reads about her. Her fight itself is script.ts: she is healed, not killed, so she is no
// target (attackable false, Unit.raidUnit), the fight is over when she is whole (`over`), and the healers fly through the dream for its clouds
// (`portals`, dream.ts).

import { passage, roomDoor, spawnHole } from "../../roomObjects.ts";
import type { BossModule } from "../../boss.ts";
import type { World } from "../../types.ts";
import { eventsOf } from "../../stream.ts";
import { DREAM_STATE, dreaming } from "../../dream.ts";
import { alerts } from "./alerts.ts";
import texts from "./texts.json" with { type: "json" };
import { ground } from "./ground.ts";
import {
  ADD_KINDS, ADDS, attacked, burning, clouds, damageLands, died, engage, EVENT_ABOMINATION, EVENT_ARCHMAGE, EVENT_PORTALS, EVENT_SKELETON, EVENT_SUPPRESSER, EVENT_ZOMBIE,
  over, portals, spawnValithria, spraying, stepThrough, VALITHRIA, valithriaAI, type AddKind, links,
} from "./script.ts";

const S = VALITHRIA.spells;
const DISPLAYS: Record<AddKind, number> = { skeleton: 22773, suppresser: 25592, archmage: 7919, abomination: 7858, rotWorm: 12346, zombie: 22124 };
const LICH_KING = 38153;
const players = (world: World) => new Set(world.units.filter((u) => u.kind === "player").map((u) => u.id));
const hits = (...spells: number[]) => (world: World) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => spells.includes(e.spell) && p.has(e.unit)).length; };
const add = (kind: AddKind) => ({ enGB: `{unit:${ADDS[kind].entry}}`, deDE: `{unit:${ADDS[kind].entry}}` });
/** The Lich King's yell comes out of the air: his own creature's text, spoken under his name by whoever emits it. */
const yells = texts.texts.map((t) => (t.creature === LICH_KING
  ? { ...t, creature: VALITHRIA.entry, group: VALITHRIA.texts.lichKing, speaker: texts.names[LICH_KING] } : t));

export const valithriaModule: BossModule = {
  id: "valithria",
  room: {
    map: 631,
    facing: VALITHRIA.facing,
    // The east door of the hall.
    entrance: { x: 4281, y: 2484.4 },
    floor: VALITHRIA.z,
    probe: 372,
    cut: { top: 14, view: 40 },
    lines: [],
    castBarHeight: 5,
    sounds: { ambience: 500, music: 559 },
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
    ground,
    // gameobject / gameobject_template of AzerothCore's world database; doors by DoorData (instance_icecrown_citadel.cpp).
    objects: [
      { entry: 201375, display: 9174, pos: [4292.61, 2484.49, 366.3], facing: Math.PI, state: roomDoor },
      { entry: 201374, display: 9174, pos: [4112.66, 2484.49, 366.3], facing: Math.PI, phase: 17, state: passage },
      { entry: 201380, display: 9175, pos: [4166.02, 2549.49, 364.87], facing: -Math.PI / 2, phase: 17, state: (world) => (is25(world) ? spawnHole(world) : 1) },
      { entry: 201381, display: 9175, pos: [4241.35, 2549.49, 364.87], facing: -Math.PI / 2, phase: 17, state: spawnHole },
      { entry: 201382, display: 9175, pos: [4241.35, 2419.49, 364.87], facing: -Math.PI / 2, phase: 17, state: spawnHole },
      { entry: 201383, display: 9175, pos: [4166.02, 2419.49, 364.87], facing: -Math.PI / 2, phase: 17, state: (world) => (is25(world) ? spawnHole(world) : 1) },
      // Her image in the dream (creature 37950, phase 20).
      { entry: 37950, creature: 30318, pos: [4202.85, 2484.92, 383.84], facing: 0, phase: 16 },
    ],
  },
  stands: {
    [S.columnOfFrost]: { entry: 37918, display: 11686, auras: [70715] },
    [S.manaVoid]: { entry: 38068, display: 11686, auras: [71085] },
    [S.emeraldVigor]: { entry: 37985, display: 30877, auras: [70876] },
    [S.twistedNightmares]: { entry: 38421, display: 31088, auras: [71939, 71970] },
  },
  realms: [
    { id: "world", label: { enGB: "Hall", deDE: "Halle" } },
    { id: "dream", label: { enGB: "Emerald Dream", deDE: "Smaragdgrüner Traum" }, phase: 16, up: 20 },
  ],
  cap: 600,
  alerts,
  show: {
    casts: [S.frostboltVolley, S.fireball, S.suppression, S.acidBurst, S.dreamSlip, S.dreamwalkersRage],
    swings: [],
    hud: [S.corruption, S.suppression, S.dreamPortal, DREAM_STATE, S.emeraldVigor, S.twistedNightmares, S.nightmares, S.frostboltVolley, S.manaVoid, S.manaBurn, S.columnOfFrost, S.columnHit, S.fireball, S.layWaste,
      S.layWasteHit, S.acidBurst, S.corrosion, S.gutSpray, S.fleshRot, S.rotWormSpawner, S.dreamwalkersRage],
    timeline: [
      { spell: S.dreamPortal, mark: "icon", icon: "portal" },
      { spell: S.layWaste, mark: "icon", icon: "layWaste" },
      { spell: S.frostboltVolley, mark: "bar", color: "#5aa9e6" },
      { spell: S.acidBurst, mark: "icon", icon: "burst" },
    ],
    icons: { portal: S.dreamPortal, layWaste: S.layWaste, volley: S.frostboltVolley, burst: S.acidBurst, vigor: S.emeraldVigor },
    zones: [S.columnOfFrost, S.manaVoid, S.acidBurst],
  },
  checks: [
    {
      id: "dreams", show: "count", batch: "sum",
      label: { enGB: "{spell:72224}: steps into the dream", deDE: "{spell:72224}: Schritte in den Traum" },
      measure: (world) => eventsOf(world.events, "spell").filter((e) => e.spell === DREAM_STATE).length,
    },
    {
      id: "clouds", show: "count", batch: "sum",
      label: { enGB: "{spell:70873}: clouds taken", deDE: "{spell:70873}: eingesammelte Wolken" },
      measure: (world) => eventsOf(world.events, "spell").filter((e) => e.spell === S.emeraldVigor || e.spell === S.twistedNightmares).length,
    },
    {
      id: "layWaste", show: "count", batch: "sum",
      label: { enGB: "{spell:69325}: hits on players", deDE: "{spell:69325}: Treffer auf Spieler" },
      measure: hits(S.layWasteHit),
    },
    {
      id: "burst", show: "count", batch: "sum",
      label: { enGB: "{spell:70744}: hits on players", deDE: "{spell:70744}: Treffer auf Spieler" },
      measure: hits(S.acidBurst),
    },
    {
      id: "columns", show: "count", batch: "sum",
      label: { enGB: "{spell:70704}: hits on players", deDE: "{spell:70704}: Treffer auf Spieler" },
      measure: hits(S.columnHit),
    },
  ],
  texts: { names: texts.names, yells },
  spells: VALITHRIA.spells,
  units: {
    // 70904 Corruption, the dark ritual about her (creature_template_addon).
    boss: { entry: VALITHRIA.entry, display: 30318, attackable: false, staysDead: true, auras: [70904] },
    // A suppresser's corpse goes at once (boss_valithria_dreamwalker.cpp l.815: SetCorpseDelay(0)).
    ...Object.fromEntries(ADD_KINDS.map((kind) => [kind, { entry: ADDS[kind].entry, display: DISPLAYS[kind], attackable: true, staysDead: false, controlled: true as const, ...(kind === "suppresser" ? { corpse: 0 } : {}) }])),
    // What stands where a portal is about to open (38186, an invisible one): nothing but its glow.
    portalSoon: { entry: 37945, display: 11686, attackable: false, staysDead: false, inert: true },
    portal: { entry: 37945, display: 30844, attackable: false, staysDead: false, inert: true },
  },
  timers: { portals: EVENT_PORTALS, skeleton: EVENT_SKELETON, suppresser: EVENT_SUPPRESSER, archmage: EVENT_ARCHMAGE, abomination: EVENT_ABOMINATION, zombie: EVENT_ZOMBIE },
  fixed: [
    { enGB: "The melee keep out of the spray of {unit:37886} while \"Melee step behind their target\" is on.", deDE: "Der Nahkampf bleibt aus dem Sprühen von {unit:37886} heraus, solange „Nahkampf geht hinter sein Ziel“ an ist." },
  ],
  conditionLabels: {
    timers: {
      portals: { enGB: "{spell:72224}", deDE: "{spell:72224}" },
      skeleton: add("skeleton"), suppresser: add("suppresser"), archmage: add("archmage"), abomination: add("abomination"), zombie: add("zombie"),
    },
    counters: {
      health: { enGB: "Her health in percent", deDE: "Ihr Leben in Prozent" },
      dreamers: { enGB: "Players in the dream", deDE: "Spieler im Traum" },
    },
  },
  counters: {
    health: (_world, boss) => Math.floor((100 * boss.hp) / boss.maxHp),
    dreamers: (world) => world.units.filter((u) => u.kind === "player" && dreaming(u)).length,
  },
  spawn: (world, at, facing) => spawnValithria(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by),
  systems: { ai: [valithriaAI], effects: [] },
  hooks: { damage: damageLands, attacked, died },
  over,
  portals: { spell: S.dreamPortal, now: portals, enter: stepThrough, travels: dreaming, goals: clouds },
  triggers: [],
  zones: (world) => burning(world).map((z) => ({ ...z, facing: 0 })),
  fronts: spraying,
  links,
  marks: (world) => [
    ...burning(world).map((z) => ({ kind: "zone" as const, id: z.id, x: z.pos.x, y: z.pos.y, radius: z.radius, spell: z.spell, phase: 1 })),
    ...clouds(world).map((c) => ({ kind: "zone" as const, id: 3_000_000 + c.id, x: c.pos.x, y: c.pos.y, z: c.z, phase: 16, radius: 5, spell: isHeroic(world) ? S.twistedNightmares : S.emeraldVigor })),
  ],
  pursuits: (world) => world.units.filter((u) => u.alive && u.kind === "zombie" && u.target !== null && world.present.includes(u.id) && world.units[u.target]?.role !== "tank")
    .map((u) => ({ key: u.id, source: u.id, target: u.target! })),
  incapacitating: [],
  charms: [],
  targets: [
    // The tanks: the Abomination and the Archmages before the rest; a zombie is no tank's.
    { unit: "abomination", roles: ["tank"] },
    { unit: "archmage", roles: ["tank"] },
    { unit: "skeleton", roles: ["tank"] },
    { unit: "rotWorm", roles: ["tank"] },
    { unit: "skeleton", roles: ["melee", "ranged", "hunter"] },
    { unit: "archmage", roles: ["melee", "ranged", "hunter"] },
    { unit: "suppresser", roles: ["melee", "ranged", "hunter"] },
    { unit: "zombie", roles: ["ranged", "hunter"] },
    { unit: "rotWorm", roles: ["melee", "ranged", "hunter"] },
    { unit: "abomination", roles: ["melee", "ranged", "hunter"] },
  ],
  mechanics: {
    "portals": {
      rule: "portal", icon: "portal",
      label: {
        enGB: "These healers each take a {spell:72224} as it opens and fly from cloud to cloud for {spell:70873}.",
        deDE: "Diese Heiler nehmen je ein {spell:72224}, sobald es sich öffnet, und fliegen von Wolke zu Wolke für {spell:70873}.",
      },
    },
    "far-melee": {
      rule: "reach", units: ["skeleton", "archmage", "suppresser", "rotWorm", "abomination"], inOrder: true,
      label: { enGB: "To the scourge out of reach: {unit:36791}, {unit:37868}, {unit:37863}, {unit:37907}, {unit:37886}.", deDE: "Zu Feinden außer Reichweite: {unit:36791}, {unit:37868}, {unit:37863}, {unit:37907}, {unit:37886}." },
    },
    "far-tank": {
      rule: "reach", units: ["abomination", "archmage", "rotWorm", "skeleton"], inOrder: true,
      label: { enGB: "A tank to the scourge out of reach: {unit:37886} first, then {unit:37868}.", deDE: "Ein Tank zu Feinden außer Reichweite: zuerst {unit:37886}, dann {unit:37868}." },
    },
    "far-tank-archmage": {
      rule: "reach", units: ["archmage", "rotWorm", "skeleton", "abomination"], inOrder: true,
      label: { enGB: "A tank to the scourge out of reach: {unit:37868} first, then {unit:37907}.", deDE: "Ein Tank zu Feinden außer Reichweite: zuerst {unit:37868}, dann {unit:37907}." },
    },
    "far-ranged": {
      rule: "reach", units: ["skeleton", "archmage", "suppresser", "zombie", "abomination", "rotWorm"], inOrder: true,
      label: { enGB: "Into range of the scourge out of reach: {unit:36791} first, then {unit:37868}, {unit:37863}, {unit:37934}.", deDE: "In Reichweite entfernter Feinde: zuerst {unit:36791}, dann {unit:37868}, {unit:37863}, {unit:37934}." },
    },
    "interrupt-volley": {
      rule: "interrupt", spells: ["frostboltVolley"], icon: "volley",
      label: { enGB: "Interrupt {spell:70759}.", deDE: "{spell:70759} unterbrechen." },
    },
    "loose-adds": {
      rule: "taunt-near", units: ["skeleton", "archmage", "abomination", "rotWorm"], icon: "layWaste",
      label: { enGB: "A tank taunts what reaches a player who is no tank.", deDE: "Ein Tank spottet, was einen Spieler erreicht, der kein Tank ist." },
    },
  },
  reactions: {
    "flee-zombie": { capability: "flee", on: "pursuit", label: { enGB: "Run from a {unit:37934}", deDE: "Vor einem {unit:37934} weglaufen" } },
  },
  starts: [],
};
