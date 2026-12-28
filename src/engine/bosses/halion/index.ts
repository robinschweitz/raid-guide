// Halion's boss module: what the engine reads about him. His fight is script.ts. He stands in two realms: each player fights the one on his side
// (bossFor), and the portals between them are the rules "enter" and "leave".

import type { BossModule } from "../../boss.ts";
import type { World } from "../../types.ts";
import { eventsOf } from "../../stream.ts";
import { alerts } from "./alerts.ts";
import texts from "./texts.json" with { type: "json" };
import { ground } from "./ground.ts";
import { FIRST_TREES, intro, SECOND_TREES } from "./scene.ts";
import {
  ADDS, beamLines, beamZones, bodyOf, bossFor, burning, damageLands, died, engage, enterGate, EVENT_BREATH, EVENT_COMBUSTION, EVENT_METEOR, footing, GATE_PLACES, gateOf, gateSafe, gates, HALION, halion, halionAI, inRealm, keepOff, phaseOf,
  spawnHalion, waitsForDistance, wheel, REALM, links, orbMarks,
} from "./script.ts";

const S = HALION.spells;
/** A tree by the ring: whole (1) until the scene's fire reaches it, burnt (0) from then on, so in a run without the scene. */
const burntFrom = (at: number) => (world: World): number => {
  const scene = world.run?.scene;
  return scene?.which === "intro" && !scene.over && world.time - scene.from < at ? 1 : 0;
};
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
    // The Twilight Realm's ambience: 74807's screen effect 747 names it (ScreenEffect.dbc field 8, Wow.exe 0x4f7020 → 0x4c8fa0) and no music (field 9): the area's goes on.
    sounds: { ambience: 363, music: 566, realms: { twilight: { ambience: 505, music: 566 } } },
    loadingScreen: "Interface\\Glues\\LoadingScreens\\loadscreenrubysanctum",
    ground,
    // gameobject / gameobject_template of AzerothCore's world database; doors by DoorData (instance_icecrown_citadel.cpp).
    objects: [
      { entry: 203007, display: 9482, pos: [3154.99, 535.64, 72.89], facing: Math.PI, size: 1.6, state: (world) => (world.combatStart === null ? 0 : 1) },
      { entry: 203624, display: 9624, pos: [3157.37, 534, 72.89], facing: 1.03, size: 1.6, phase: 32, state: (world) => (world.combatStart === null ? 0 : 1) },
      { entry: 203034, display: 9490, pos: [3187.96, 586.77, 73.56], facing: -3.09, size: 2.2, state: burntFrom(SECOND_TREES) },
      { entry: 203035, display: 9490, pos: [3190.34, 486.56, 71.12], facing: 1.63, size: 2.2, state: burntFrom(SECOND_TREES) },
      { entry: 203036, display: 9490, pos: [3117.12, 589.13, 71.32], facing: 2.26, size: 2.2, state: burntFrom(FIRST_TREES) },
      { entry: 203037, display: 9490, pos: [3108.75, 484.34, 71.66], facing: -2.24, size: 2.2, state: burntFrom(FIRST_TREES) },
    ],
  },
  stands: {
    // The orbs (40083 and its likes, display 32754, hovering) at the ends of the Twilight Cutter.
    [S.pulse]: { entry: 40083, display: 32754, auras: [], aloft: true },
    // The meteor's mark on the ground until it lands (l.239).
    [S.meteor]: { entry: 40029, display: 11686, auras: [74641] },
    // What stands on its place afterwards and burns (74713, l.837).
    [S.meteorFire]: { entry: 40029, display: 11686, auras: [74713] },
    [S.flame]: { entry: 40041, display: 11686, auras: [74718] },
    [S.combustionGround]: { entry: 40001, display: 16946, auras: [74629], size: (radius) => radius / 6 },
    [S.consumptionGround]: { entry: 40135, display: 16946, auras: [74803], size: (radius) => radius / 6 },
  },
  realms: [
    { id: "physical", label: { enGB: "Physical Realm", deDE: "Physische Welt" } },
    { id: "twilight", label: { enGB: "Twilight Realm", deDE: "Zwielichtreich" }, phase: 32,
      // 74807's SCREEN_EFFECT 747 (ScreenEffect.dbc: "Ruby Sanctum - Twilight Shift").
      screen: { light: 4, color: 0xf57e5eda, fade: 4, grey: 0 } },
  ],
  // Berserk after 8 minutes.
  cap: 540,
  alerts,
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
    zones: [S.meteor, S.meteorFire, S.flame, S.combustionGround, S.consumptionGround, S.cutterHit],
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
    // An ember lies 1 s (boss_halion.cpp l.244).
    ember: { entry: ADDS.ember.entry, display: 1070, attackable: true, staysDead: false, corpse: 1000, faction: 834 },
    // npc_halion_controller 40146, a trigger: the pillar and the blast he comes with (scene.ts).
    controller: { entry: 40146, display: 11686, attackable: false, staysDead: false, inert: true },
    // The portals are game objects (display 1327): the one he leaves by, 202794 (74809), of size 5, the four of the last phase of size 2. `display` marks the unit as one to draw.
    portal: { entry: 202795, display: 1327, object: { display: 1327 }, size: (unit) => (gateOf(unit).first ? 5 : 2), attackable: false, staysDead: false, inert: true },
  },
  lords: ["twilight"],
  timers: { breath: EVENT_BREATH, meteor: EVENT_METEOR, combustion: EVENT_COMBUSTION },
  fixed: [
    { enGB: "Everyone fights {unit:39863} in their own realm.", deDE: "Jeder kämpft gegen {unit:39863} in seiner eigenen Welt.", in: ["three"] },
    { enGB: "The tank only steps aside on the line to the boss, so that he does not turn.", deDE: "Der Tank weicht nur auf der Linie zum Boss aus, damit dieser sich nicht dreht." },
  ],
  chapters: [
    {
      id: "one", label: { enGB: "Phase 1: the Physical Realm", deDE: "Phase 1: die physische Welt" }, stages: ["normal"],
      signs: ["flameBreath", "meteor", "combustion", "combustionMark", "inferno", "ember", "cleave", "tailLash"], counts: { phase: 1 },
    },
    {
      id: "two", label: { enGB: "Phase 2: the Twilight Realm", deDE: "Phase 2: das Zwielichtreich" }, stages: ["phase-two"],
      signs: ["darkBreath", "consumption", "consumptionMark", "cutter", "twilight", "phasing", "realm", "dusk", "cleave", "tailLash"], counts: { phase: 2 },
    },
    {
      id: "three", label: { enGB: "Phase 3: both realms", deDE: "Phase 3: beide Welten" }, stages: ["phase-three"],
      signs: ["flameBreath", "meteor", "combustion", "combustionMark", "inferno", "ember", "darkBreath", "consumption", "consumptionMark", "cutter", "twilight", "leaveRealm", "division", "corporeality", "body", "cleave", "tailLash"], counts: { phase: 3 },
    },
  ],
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
  intro,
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
  links,
  marks: (world) => [
    ...burning(world).map((z) => ({ kind: "zone" as const, id: z.id, x: z.pos.x, y: z.pos.y, radius: z.radius, spell: z.spell, phase: z.phase })),
    ...orbMarks(world),
    ...beamLines(world).map((l) => ({ kind: "line" as const, ...l, target: null, phase: REALM })),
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
