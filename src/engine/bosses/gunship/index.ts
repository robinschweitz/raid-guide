// The Icecrown Gunship Battle's boss module: what the engine reads about it. The fight is script.ts, the two decks ground.ts. The boss is Orgrim's
// Hammer; on its own deck the raid meets High Overlord Saurfang (bossFor). A place on the other ship is reached with the rocket pack
// (portals.side), the cannons are manned by the rule "man-cannons".

import type { BossModule } from "../../boss.ts";
import type { World } from "../../types.ts";
import { eventsOf } from "../../stream.ts";
import { intro } from "./scene.ts";
import texts from "./texts.json" with { type: "json" };
import { ground, HAMMER, shipAt, SKYBREAKER } from "./ground.ts";
import { alerts } from "./alerts.ts";
import { bossFor, burning, damageLands, died, engage, EVENT_BOARD, EVENT_MAGE, freezing, GUNSHIP, gunshipAI, links, over, pads, rides, seats, skybreaker, spawnShips, use } from "./script.ts";

const S = GUNSHIP.spells, C = GUNSHIP.crew;
const hits = (...spells: number[]) => (world: World) => { const p = new Set(world.units.filter((u) => u.kind === "player").map((u) => u.id)); return eventsOf(world.events, "damage").filter((e) => spells.includes(e.spell) && p.has(e.unit)).length; };
// The crew lies 15 s (boss_icecrown_gunship_battle.cpp l.449: TEMPSUMMON_CORPSE_TIMED_DESPAWN, 15000).
const crew = { attackable: true, staysDead: false, corpse: 15000, faction: 83 } as const;

export const gunshipModule: BossModule = {
  id: "gunship",
  room: {
    map: 631,
    facing: HAMMER.facing,
    entrance: { x: -392.66, y: 2064.89 },
    floor: GUNSHIP.z,
    probe: 477,
    // Both decks lie at 462–470 yd; from 18 yd above, the sails and balloons no longer hide them, nor the camera within one. [I]
    cut: { top: 18, view: 18 },
    lines: [],
    castBarHeight: 8,
    sounds: { ambience: 499, music: 0 },
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
    ground,
    buildings: [SKYBREAKER, HAMMER],
  },
  // [I] No berserk of its own: the crew's ranks end it.
  cap: 600,
  alerts,
  show: {
    casts: [S.axe, S.rocket, S.belowZero],
    swings: [S.cleave, S.wound],
    hud: [S.belowZero, S.rocketMark, S.wound, S.bladestorm, S.fury, S.taste, S.rend, S.experienced, S.veteran, S.elite, S.berserk, S.rocketPack, S.overheat, S.ride],
    timeline: [
      { spell: S.belowZero, mark: "icon", icon: "freeze" },
      { spell: S.bladestorm, mark: "icon", icon: "bladestorm" },
      { spell: S.incinerate, mark: "icon", icon: "incinerate" },
    ],
    icons: { freeze: S.belowZero, bladestorm: S.bladestorm, incinerate: S.incinerate, cannon: S.blast, rocket: S.rocketMark, pad: S.rocketPack, mage: S.belowZero, axe: S.axe, rocketeer: S.rocketMark, sergeant: S.bladestorm, reaver: S.resolve, captain: S.fury },
    zones: [S.rocketMark, S.bladestorm],
  },
  checks: [
    { id: "rocketHits", show: "count", bad: 1, batch: "sum", label: { enGB: "{spell:69679}: hits on players", deDE: "{spell:69679}: Treffer auf Spieler" }, measure: hits(S.explosion) },
    { id: "stormHits", show: "count", batch: "sum", label: { enGB: "{spell:69652}: hits on players", deDE: "{spell:69652}: Treffer auf Spieler" }, measure: hits(S.bladestormHit) },
    { id: "freezes", show: "count", batch: "sum", label: { enGB: "{spell:69705}: times the cannons froze", deDE: "{spell:69705}: so oft froren die Kanonen ein" }, measure: (world) => eventsOf(world.events, "cast").filter((e) => e.spell === S.belowZero).length },
    { id: "ownShip", show: "count", label: { enGB: "{unit:37540}: health left in percent", deDE: "{unit:37540}: verbliebene Gesundheit in Prozent" }, measure: (world) => { const own = skybreaker(world); return own ? Math.round((own.hp / own.maxHp) * 100) : null; } },
  ],
  texts: { names: texts.names, yells: texts.texts, encounter: { enGB: "Icecrown Gunship Battle", deDE: "Kanonenschiffsschlacht von Eiskrone" } }, // DungeonEncounter.dbc 847
  spells: GUNSHIP.spells,
  units: {
    // The hulls are only shot at with the cannons; the ships themselves are the room's buildings, so the units draw nothing.
    boss: { entry: GUNSHIP.entry, attackable: false, staysDead: true, faction: 83 },
    skybreaker: { entry: 37540, attackable: false, staysDead: true, inert: true },
    captain: { entry: GUNSHIP.captain.entry, display: 30416, attackable: true, staysDead: true, faction: 83 },
    muradin: { entry: 36948, display: 30508, attackable: false, staysDead: true },
    cannon: { entry: 36838, display: 29488, vehicle: 554, attackable: false, staysDead: false },
    mage: { entry: C.mage.entry, display: 30741, looks: [30742, 30743, 30744], ...crew },
    channeler: { entry: C.mage.entry, display: 30741, looks: [30742, 30743, 30744], attackable: false, staysDead: false, inert: true },
    axe: { entry: C.axe.entry, display: 30739, looks: [30740], ...crew },
    rocketeer: { entry: C.rocketeer.entry, display: 30748, looks: [30749], ...crew },
    reaver: { entry: C.reaver.entry, display: 30750, looks: [30751, 30752], ...crew },
    sergeant: { entry: C.sergeant.entry, display: 30745, looks: [30746, 30747], ...crew },
    // [I] Where the bots leap from one ship to the other; shown as the portal creature of Valithria's fight.
    pad: { entry: 37945, display: 30844, attackable: false, staysDead: false, inert: true },
  },
  timers: { boarders: EVENT_BOARD, mage: EVENT_MAGE },
  fixed: [
    { enGB: "Everyone fights what is on their ship: over there the captain, here the enemy ship.", deDE: "Jeder kämpft gegen das, was auf seinem Schiff ist: drüben gegen den Hauptmann, hier gegen das feindliche Schiff." },
  ],
  chapters: [
    {
      id: "firing", label: { enGB: "The cannons fire", deDE: "Die Kanonen schießen" }, stages: ["normal"],
      signs: ["blast", "incinerate", "overheat", "axe", "rocketeer", "sergeant", "reaver"],
    },
    {
      id: "frozen", label: { enGB: "The cannons are frozen", deDE: "Die Kanonen sind eingefroren" }, stages: ["frozen"],
      signs: ["mage", "belowZero", "axe", "rocketeer", "sergeant", "reaver"],
    },
  ],
  conditionLabels: {
    timers: { boarders: { enGB: "The next boarding party", deDE: "Der nächste Entertrupp" }, mage: { enGB: "{unit:37117} (freezes the cannons)", deDE: "{unit:37117} (friert die Kanonen ein)" } },
    counters: { frozen: { enGB: "The cannons are frozen (1) or not (0)", deDE: "Die Kanonen sind eingefroren (1) oder nicht (0)" } },
  },
  counters: { frozen: (world) => (freezing(world) ? 1 : 0) },
  intro,
  links,
  spawn: (world) => spawnShips(world),
  engage: (world, boss) => engage(world, boss),
  bossFor,
  over,
  systems: { ai: [gunshipAI], effects: [] },
  hooks: { damage: damageLands, died },
  triggers: [
    { id: "frozen", edge: true, label: { enGB: "{spell:69705}: the cannons are frozen", deDE: "{spell:69705}: die Kanonen sind eingefroren" }, when: { counter: "frozen", atLeast: 1 } },
  ],
  zones: (world) => burning(world).map((z) => ({ facing: 0, ...z })),
  rides,
  marks: (world) => burning(world).map((z) => ({ kind: "zone" as const, id: z.id, x: z.pos.x, y: z.pos.y, radius: z.radius, spell: z.spell })),
  portals: {
    spell: S.rocketPack,
    now: (world) => pads(world).map((unit) => ({ unit, opens: 0, until: Infinity })),
    enter: use,
    travels: () => false,
    goals: () => [],
    side: shipAt,
    seats,
  },
  pursuits: () => [],
  incapacitating: [S.ride],
  charms: [],
  targets: [
    { unit: "mage", roles: ["melee", "ranged", "hunter"] },
    { unit: "sergeant", roles: ["tank", "melee", "ranged", "hunter"] },
    { unit: "reaver", roles: ["tank", "melee", "ranged", "hunter"] },
    { unit: "rocketeer", roles: ["ranged", "hunter"] },
    { unit: "axe", roles: ["ranged", "hunter"] },
  ],
  mechanics: {
    "man-cannons": {
      rule: "man", icon: "cannon",
      label: { enGB: "Man the cannons: the first of these players, one to a cannon, until {spell:69705} throws them out.", deDE: "Die Kanonen besetzen: die ersten dieser Spieler, je einer pro Kanone, bis {spell:69705} sie hinauswirft." },
    },
  },
  reactions: {},
  starts: [],
};
