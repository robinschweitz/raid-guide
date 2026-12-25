// Halion's boss module: what the engine reads about him. His fight is script.ts. He stands in two realms: each player fights the one on his side
// (bossFor), and the portals between them are the rules "enter" and "leave".

import type { BossModule } from "../../boss.ts";
import type { World } from "../../types.ts";
import { eventsOf } from "../../stream.ts";
import texts from "./texts.json" with { type: "json" };
import { ground } from "./ground.ts";
import {
  ADDS, beamLines, beamZones, bodyOf, bossFor, burning, damageLands, died, engage, enterGate, EVENT_BREATH, EVENT_COMBUSTION, EVENT_METEOR, footing, GATE_PLACES, gateOf, gateSafe, gates, HALION, halion, halionAI, inRealm, keepOff, phaseOf,
  spawnHalion, waitsForDistance, wheel,
} from "./script.ts";

const S = HALION.spells;
const players = (world: World) => new Set(world.units.filter((u) => u.kind === "player").map((u) => u.id));
const hits = (...spells: number[]) => (world: World) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => spells.includes(e.spell) && p.has(e.unit)).length; };

export const halionModule: BossModule = {
  id: "halion",
  room: {
    map: 724,
    facing: HALION.facing,
    // The raid comes from the west.
    entrance: { x: 3103, y: 533 },
    floor: 72.9,
    probe: 76,
    cut: { top: 40, view: 70 },
    lines: [],
    castBarHeight: 16,
    loadingScreen: "Interface\\Glues\\LoadingScreens\\loadscreenrubysanctum",
    ground,
  },
  // Berserk after 8 minutes.
  cap: 540,
  show: {
    casts: [S.flameBreath, S.darkBreath, S.phasing, S.division],
    swings: [S.cleave],
    hud: [S.combustion, S.combustionMark, S.consumption, S.consumptionMark, S.combustionBurn, S.meteor, S.cutter, S.realm, S.dusk],
    timeline: [
      { spell: S.meteor, mark: "icon", icon: "meteor" },
      { spell: S.combustion, mark: "icon", icon: "combustion" },
      { spell: S.consumption, mark: "icon", icon: "consumption" },
      { spell: S.cutter, mark: "icon", icon: "cutter" },
      { spell: S.phasing, mark: "icon", icon: "realm" },
      { spell: S.division, mark: "icon", icon: "division" },
      { spell: S.flameBreath, mark: "bar", color: "#ff7a2a" },
      { spell: S.darkBreath, mark: "bar", color: "#a05ad8" },
    ],
    icons: { meteor: S.meteor, combustion: S.combustion, consumption: S.consumption, cutter: S.cutter, realm: S.realm, leave: S.leaveRealm, division: S.division, portal: S.realm, inferno: S.blazing },
    zones: [S.meteor, S.flame, S.combustionGround, S.consumptionGround, S.cutterHit],
  },
  checks: [
    { id: "cutterHits", show: "count", bad: 1, batch: "sum", label: { enGB: "{spell:74768}: hits on players", deDE: "{spell:74768}: Treffer auf Spieler" }, measure: hits(S.cutterHit) },
    { id: "meteorHits", show: "count", bad: 1, batch: "sum", label: { enGB: "{spell:74648}: hits on players", deDE: "{spell:74648}: Treffer auf Spieler" }, measure: hits(S.meteorHit) },
    { id: "flameHits", show: "count", batch: "sum", label: { enGB: "{spell:74717}: flames on players", deDE: "{spell:74717}: Flammentreffer auf Spieler" }, measure: hits(S.flame, S.meteorFire) },
    { id: "blastHits", show: "count", batch: "sum", label: { enGB: "{spell:74562} and {spell:74792}: hits of the blast", deDE: "{spell:74562} und {spell:74792}: Treffer der Explosion" }, measure: hits(S.combustionBlast, S.consumptionBlast) },
    { id: "poolHits", show: "count", batch: "sum", label: { enGB: "{spell:74630} and {spell:74802}: ground hits on players", deDE: "{spell:74630} und {spell:74802}: Bodentreffer auf Spieler" }, measure: hits(S.combustionGround, S.consumptionGround) },
  ],
  texts: { names: texts.names, yells: texts.texts },
  spells: HALION.spells,
  units: {
    boss: { entry: HALION.entry, display: 31952, attackable: true, staysDead: true, faction: 14 },
    twilight: { entry: HALION.twilightEntry, display: 31952, attackable: true, staysDead: true, faction: 14 },
    inferno: { entry: ADDS.inferno.entry, display: 12129, attackable: true, staysDead: false, faction: 834 },
    ember: { entry: ADDS.ember.entry, display: 1070, attackable: true, staysDead: false, faction: 834 },
    // The portals are game objects (202794–202796); [I] shown as the portal creature of Valithria's fight.
    portal: { entry: 37945, display: 30844, attackable: false, staysDead: false, inert: true },
  },
  lords: ["twilight"],
  timers: { breath: EVENT_BREATH, meteor: EVENT_METEOR, combustion: EVENT_COMBUSTION },
  conditionLabels: {
    timers: {
      breath: { enGB: "{spell:74525}", deDE: "{spell:74525}" },
      meteor: { enGB: "{spell:74648}", deDE: "{spell:74648}" },
      combustion: { enGB: "{spell:74562}", deDE: "{spell:74562}" },
    },
    counters: {
      phase: { enGB: "His phase (1, 2 or 3)", deDE: "Seine Phase (1, 2 oder 3)" },
      body: { enGB: "His share of the physical realm in percent", deDE: "Sein Anteil in der physischen Welt in Prozent" },
    },
  },
  counters: { phase: (world) => { const b = halion(world); return b ? phaseOf(b) : 1; }, body: (world) => { const b = halion(world); return b ? bodyOf(b) : 50; } },
  spawn: (world, at, facing) => spawnHalion(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by),
  bossFor,
  systems: { ai: [halionAI], effects: [] },
  hooks: { damage: damageLands, died },
  triggers: [
    { id: "phase-three", edge: true, label: { enGB: "Phase 3: both realms", deDE: "Phase 3: beide Welten" }, when: { counter: "phase", atLeast: 3 } },
    { id: "phase-two", edge: true, label: { enGB: "Phase 2: the Twilight Realm", deDE: "Phase 2: das Zwielichtreich" }, when: { counter: "phase", atLeast: 2 } },
  ],
  zones: (world) => [...burning(world).map((z) => ({ id: z.id, pos: z.pos, facing: 0, radius: z.radius, spell: z.spell, phase: z.phase, ...(z.spell === S.meteor ? { lands: true as const } : {}) })), ...beamZones(world)],
  marks: (world) => [
    ...burning(world).map((z) => ({ kind: "zone" as const, id: z.id, x: z.pos.x, y: z.pos.y, radius: z.radius, spell: z.spell })),
    ...beamLines(world).map((l) => ({ kind: "line" as const, ...l, target: null })),
  ],
  footing,
  staysInRange: true,
  wheel: (world, unit) => (inRealm(unit) ? wheel(world) : null),
  keepOff,
  tankSlides: true,
  // Out of the group first, then the cure: its end bursts on whoever stands beside him.
  cureWaits: (world, unit, aura) => ([S.combustion, S.combustionMark] as number[]).includes(aura.spell) ? waitsForDistance(world, unit, true, 8000)
    : ([S.consumption, S.consumptionMark] as number[]).includes(aura.spell) && waitsForDistance(world, unit, false, 8000),
  portals: {
    spell: S.realm,
    now: (world) => gates(world).map((unit) => ({ unit, opens: gateOf(unit).opens, until: Infinity })),
    enter: enterGate,
    places: GATE_PLACES,
    safe: gateSafe,
    travels: () => false,
    goals: () => [],
    leads: (gate) => (gateOf(gate).into ? "in" : "out"),
  },
  pursuits: () => [],
  incapacitating: [],
  charms: [],
  targets: [
    // Its Blazing Aura burns 15 yd round it: the melee stay with him.
    { unit: "inferno", roles: ["tank", "ranged", "hunter"] },
    { unit: "ember", roles: ["tank", "melee", "ranged", "hunter"] },
  ],
  mechanics: {
    "enter": {
      rule: "cross", way: "in", after: ["inferno", "ember"], icon: "realm",
      label: { enGB: "Go through the portal into the Twilight Realm: the tank first, and only once the adds are dead.", deDE: "Durch das Portal ins Zwielichtreich gehen: der Tank zuerst, und erst wenn die Adds tot sind." },
    },
    "leave": {
      rule: "cross", way: "out", icon: "leave",
      label: { enGB: "In phase 3: go back through a portal and fight him in the physical realm.", deDE: "In Phase 3: durch ein Portal zurückgehen und ihn in der physischen Welt bekämpfen." },
    },
    "cutters": {
      rule: "wheel", distance: 15, lead: 8, flank: 24, icon: "cutter",
      label: { enGB: "Before {spell:74768}: stand where no line of the orbs passes: just behind one, and go on with it as far as needed.", deDE: "Vor {spell:74768}: dort stehen, wo keine Linie der Kugeln vorbeikommt: knapp hinter einer, und so weit wie nötig mitgehen." },
    },
    "carry-fire": {
      rule: "outward", auras: ["combustion"], distance: 43, icon: "combustion",
      label: { enGB: "Who has {spell:74562} runs to the edge; there he is dispelled.", deDE: "Wer {spell:74562} hat, läuft an den Rand; dort wird es entfernt." },
    },
    // Nearer than the orbs, which pulse 10 yd round them.
    "carry-dark": {
      rule: "outward", auras: ["consumption"], distance: 29, aside: 45, icon: "consumption",
      label: { enGB: "Who has {spell:74792} runs aside, not into the orbs; there he is dispelled.", deDE: "Wer {spell:74792} hat, läuft zur Seite, aber nicht in die Kugeln; dort wird es entfernt." },
    },
  },
  reactions: {},
  starts: [],
};
