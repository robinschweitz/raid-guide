// Lady Deathwhisper's boss module: what the engine reads about her. Her fight itself is script.ts.
// The triggers: her Mana Barrier holds; a wave within the phase's lead; a cultist stands (any kind it
// becomes); the barrier broke. The reflexes: Death and Decay (8 yd) and a Dark Martyrdom being cast
// (15 yd) are burning ground; the bodies kill the cultists before her, each by the school that hurts it.

import { roomDoor } from "../../roomObjects.ts";
import type { BossModule, Mark, Zone } from "../../boss.ts";
import type { World } from "../../types.ts";
import { inWorld } from "../../world.ts";
import { eventsOf } from "../../stream.ts";
import texts from "./texts.json" with { type: "json" };
import { ground } from "./ground.ts";
import { intro } from "./scene.ts";
import { alerts } from "./alerts.ts";
import { ADHERENTS, DEATHWHISPER, EVENT_SUMMON_WAVE_P1, FANATICS, burning, cleaving, cultistsAI, damageTaken, deathwhisperAI, died, deathwhisperGround, engage, shadePursuits, shadesAI, shadesIn, spawnDeathwhisper, waveAgo, waveIn } from "./script.ts";

const S = DEATHWHISPER.spells;
const zones = (world: World): Zone[] => burning(world).map((z) => ({ ...z, facing: 0 }));
const marks = (world: World): Mark[] => zones(world).map((z): Mark => ({ kind: "zone", id: z.id, x: z.pos.x, y: z.pos.y, radius: z.radius, spell: z.spell }));
/** The fight's zero (her engage), ms of the run. */
const zero = (world: World) => eventsOf(world.events, "combat").find((e) => e.on)?.t ?? 0;
const CULTIST_KINDS: readonly string[] = [...FANATICS, ...ADHERENTS];
const players = (world: World) => new Set(world.units.filter((u) => u.kind === "player").map((u) => u.id));

export const deathwhisper: BossModule = {
  id: "deathwhisper",
  room: {
    map: 631,
    facing: DEATHWHISPER.facing,
    // The Oratory's east door, on the landing above the stairs (where the way from Marrowgar's hall comes in).
    entrance: { x: -512, y: 2211.9 },
    floor: 51.6,
    probe: 64,
    cut: { top: 12, view: 20 },
    lines: [],
    castBarHeight: 4,
    sounds: { ambience: 500, music: 552 },
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
    ground,
    // gameobject / gameobject_template of AzerothCore's world database; doors by DoorData (instance_icecrown_citadel.cpp).
    objects: [
      { entry: 201563, display: 9174, pos: [-520.44, 2211.47, 63.14], facing: Math.PI, size: 0.74, state: roomDoor },
      { entry: 202220, display: 9248, pos: [-644.4, 2211.56, 51.9], facing: Math.PI },
    ],
  },
  // Her Berserk at 10 min (l.284): a fight still going then ends within a minute; the pull adds its countdown.
  cap: 700,
  alerts,
  show: {
    casts: [S.shadowBolt, S.frostbolt, S.darkMartyrdomFanatic, S.darkMartyrdomAdherent, S.darkTransformation, S.darkEmpowerment, S.deathchillBolt, S.deathchillBlast, S.curseOfTorpor],
    swings: [],
    hud: [S.manaBarrier, S.shadowBolt, S.deathAndDecay, S.berserk, S.darkMartyrdomFanatic, S.darkMartyrdomAdherent, S.frostbolt, S.frostboltVolley, S.touchOfInsignificance, S.dominateMind],
    timeline: [{ spell: S.deathAndDecay, mark: "icon", icon: "dnd" }, { spell: S.frostbolt, mark: "bar", color: "#7fb6ff" }],
    icons: {
      dnd: S.deathAndDecay, frostbolt: S.frostbolt, touch: S.touchOfInsignificance, shade: S.vengefulBlast, dominateMind: S.dominateMind,
      fanatic: S.necroticStrike, deformedFanatic: S.darkTransformation, reanimatedFanatic: S.fanaticsDetermination,
      adherent: S.deathchillBolt, empoweredAdherent: S.darkEmpowerment, reanimatedAdherent: S.adherentsDetermination,
      fallenFanatic: S.darkMartyrdomFanatic, fallenAdherent: S.darkMartyrdomAdherent,
    },
    zones: [S.deathAndDecay, S.darkMartyrdomFanatic, S.darkMartyrdomAdherent],
  },
  checks: [
    {
      id: "barrier", show: "seconds", only: { start: "pull" },
      label: { enGB: "{spell:70842}: broken after the pull", deDE: "{spell:70842}: gebrochen nach dem Pull" },
      measure: (world) => {
        const off = eventsOf(world.events, "aura").find((e) => e.spell === S.manaBarrier && !e.on);
        return off ? off.t - zero(world) : null;
      },
    },
    {
      id: "cultistsKilled", show: "count", batch: "sum",
      label: { enGB: "Cultists killed", deDE: "Kultisten getötet" },
      measure: (world) => eventsOf(world.events, "death").filter((e) => CULTIST_KINDS.includes(world.units[e.unit]!.kind)).length,
    },
    {
      id: "dndHits", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:71001}: hits", deDE: "{spell:71001}: Treffer" },
      measure: (world) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => e.spell === S.deathAndDecay && p.has(e.unit)).length; },
    },
    {
      id: "frostbolts", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:71420}: hits", deDE: "{spell:71420}: Treffer" },
      measure: (world) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => e.spell === S.frostbolt && p.has(e.unit)).length; },
    },
    {
      id: "interrupts", show: "count", batch: "sum",
      label: { enGB: "{spell:71420}: interrupted", deDE: "{spell:71420}: unterbrochen" },
      measure: (world) => eventsOf(world.events, "interrupt").filter((e) => e.spell === S.frostbolt).length,
    },
    {
      id: "shadeHits", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:71544}: hits", deDE: "{spell:71544}: Treffer" },
      measure: (world) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => e.spell === S.vengefulBlast && p.has(e.unit)).length; },
    },
    {
      id: "charmed", show: "count", only: { heroic: true }, batch: "sum",
      label: { enGB: "{spell:71289}: players", deDE: "{spell:71289}: Spieler" },
      measure: (world) => eventsOf(world.events, "aura").filter((e) => e.spell === S.dominateMind && e.on).length,
    },
    {
      id: "controlled", show: "count", only: { heroic: true }, batch: "sum",
      label: { enGB: "Mind-controlled players crowd-controlled", deDE: "Gedankenkontrollierte Spieler kontrolliert" },
      measure: (world) => {
        const charmed = new Set(eventsOf(world.events, "aura").filter((e) => e.spell === S.dominateMind && e.on).map((e) => e.unit));
        return eventsOf(world.events, "aura").filter((e) => e.on && charmed.has(e.unit) && [12826, 33786, 51514, 6215, 2094].includes(e.spell)).length;
      },
    },
    {
      id: "martyrdomHits", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:71236}: hits", deDE: "{spell:71236}: Treffer" },
      measure: (world) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => (e.spell === S.darkMartyrdomFanatic || e.spell === S.darkMartyrdomAdherent) && p.has(e.unit)).length; },
    },
  ],
  texts: { names: texts.names, yells: texts.texts },
  spells: DEATHWHISPER.spells,
  // creature_template entries and creature_template_model displays; a fallen cultist (feigning death
  // after Dark Martyrdom, UNIT_FLAG_NOT_SELECTABLE) is not fought.
  // Factions: creature_template.faction, acore_world read 7 Dec 2026 (spells/friendly.ts isEnemyOf): 21 (Scourge), the Shade 974.
  // `controlled`: every cultist's AI asks its control state (script.ts cultistsAI; the crowd control on the cultists, 17 Dec 2026); a fallen
  // one (the same npc_cult_fanatic or npc_cult_adherent, feigning death) is not selectable, and its controls go as it falls (its debuffs
  // cleared, l.762, l.883: their removal is spells/creatureControl.ts's).
  units: {
    boss: { entry: 36855, display: 30893, attackable: true, staysDead: true, faction: 21 },
    fanatic: { entry: 37890, display: 30967, attackable: true, staysDead: false, faction: 21, controlled: true },
    deformedFanatic: { entry: 38135, display: 22124, attackable: true, staysDead: false, faction: 21, controlled: true },
    reanimatedFanatic: { entry: 38009, display: 30968, attackable: true, staysDead: false, faction: 21, controlled: true },
    adherent: { entry: 37949, display: 30965, attackable: true, staysDead: false, faction: 21, controlled: true },
    empoweredAdherent: { entry: 38136, display: 30965, attackable: true, staysDead: false, faction: 21, controlled: true },
    reanimatedAdherent: { entry: 38010, display: 30966, attackable: true, staysDead: false, faction: 21, controlled: true },
    fallenFanatic: { entry: 37890, display: 30967, attackable: false, staysDead: false, faction: 21, controlled: true },
    fallenAdherent: { entry: 37949, display: 30965, attackable: false, staysDead: false, faction: 21, controlled: true },
    // npc_vengeful_shade 38222: unit_flags 0x2000002 (not attackable, not selectable).
    shade: { entry: 38222, display: 31553, attackable: false, staysDead: false, faction: 974 },
  },
  timers: { wave: EVENT_SUMMON_WAVE_P1 },
  fixed: [
    { enGB: "The melee keep out of {spell:70670} while \"Melee step behind their target\" is on.", deDE: "Der Nahkampf bleibt aus {spell:70670} heraus, solange „Nahkampf geht hinter sein Ziel“ an ist.", in: ["one", "two"] },
    { enGB: "Shortly before {unit:38222} comes no rogue begins {spell:51690}.", deDE: "Kurz bevor {unit:38222} kommt, beginnt kein Schurke {spell:51690}.", in: ["two"] },
  ],
  chapters: [
    {
      id: "one", label: { enGB: "Phase 1: {spell:70842}", deDE: "Phase 1: {spell:70842}" }, stages: ["normal", "barrier", "adds", "wave-soon"],
      signs: ["manaBarrier", "shadowBolt", "fanatic", "deformedFanatic", "reanimatedFanatic", "fallenFanatic", "adherent", "empoweredAdherent", "reanimatedAdherent", "fallenAdherent", "wave", "leftWaveIn", "rightWaveIn", "leftWaveAgo", "rightWaveAgo", "dominateMind", "deathAndDecay"],
    },
    {
      id: "two", label: { enGB: "Phase 2", deDE: "Phase 2" }, stages: ["phase-two"],
      signs: ["shade", "summonShade", "vengefulBlast", "frostbolt", "frostboltVolley", "touchOfInsignificance", "fanatic", "deformedFanatic", "reanimatedFanatic", "fallenFanatic", "adherent", "empoweredAdherent", "reanimatedAdherent", "fallenAdherent", "wave", "leftWaveIn", "rightWaveIn", "leftWaveAgo", "rightWaveAgo", "dominateMind", "deathAndDecay"],
    },
  ],
  conditionLabels: {
    timers: { wave: { enGB: "the next add wave", deDE: "die nächste Add-Welle" } },
    counters: {
      leftWaveIn: { enGB: "seconds until the next wave at the left doors", deDE: "Sekunden bis zur nächsten Welle an den linken Türen" },
      rightWaveIn: { enGB: "seconds until the next wave at the right doors", deDE: "Sekunden bis zur nächsten Welle an den rechten Türen" },
      leftWaveAgo: { enGB: "seconds since the last wave at the left doors", deDE: "Sekunden seit der letzten Welle an den linken Türen" },
      rightWaveAgo: { enGB: "seconds since the last wave at the right doors", deDE: "Sekunden seit der letzten Welle an den rechten Türen" },
    },
  },
  // The wave doors (script.ts waveIn, waveAgo): the left ones are AzerothCore's "Left Door" 1–3 (SummonPositions l.200–203).
  counters: {
    leftWaveIn: (world, boss) => waveIn(world, boss, 0),
    rightWaveIn: (world, boss) => waveIn(world, boss, 1),
    leftWaveAgo: (world, boss) => waveAgo(world, boss, 0),
    rightWaveAgo: (world, boss) => waveAgo(world, boss, 1),
  },
  intro,
  // CHANNELING her Shadow Channeling 43897 until she is engaged (boss_lady_deathwhisper.cpp l.259, l.293).
  links: (world) => inWorld(world).filter((u) => u.kind === "boss" && u.alive && world.combatStart === null).map((u) => ({ from: u.id, to: [], spell: 43897, kit: "channel" as const })),
  spawn: (world, at, facing) => spawnDeathwhisper(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by),
  systems: { ai: [deathwhisperAI, cultistsAI, shadesAI], effects: [deathwhisperGround] },
  hooks: { damage: damageTaken, died },
  triggers: [
    { id: "barrier", label: { enGB: "{spell:70842} holds", deDE: "{spell:70842} hält" }, when: { aura: "manaBarrier" } },
    {
      id: "wave-soon", lead: 5,
      label: { enGB: "The seconds before a wave of cultists", deDE: "Die Sekunden vor einer Welle von Kultisten" },
      when: { all: [{ aura: "manaBarrier" }, { timer: "wave", within: "lead" }] },
    },
    {
      id: "adds", label: { enGB: "A cultist stands", deDE: "Ein Kultist steht" },
      when: { any: CULTIST_KINDS.map((kind) => ({ alive: kind })) },
    },
    { id: "phase-two", edge: true, label: { enGB: "{spell:70842} is broken", deDE: "{spell:70842} ist gebrochen" }, when: { all: [{ engaged: true }, { not: { aura: "manaBarrier" } }] } },
  ],
  zones,
  fronts: cleaving,
  marks,
  pursuits: shadePursuits,
  huntersIn: shadesIn,
  incapacitating: [],
  charms: [S.dominateMind],
  // The default kill order (a playbook's own replaces it): every cultist before her, each by the
  // school that hurts it (the reanimated ones' Determination); the tanks take them all.
  targets: [
    { unit: "reanimatedFanatic", roles: ["ranged", "tank"] },
    { unit: "reanimatedAdherent", roles: ["melee", "hunter", "tank"] },
    ...["adherent", "empoweredAdherent", "fanatic", "deformedFanatic"].map((unit) => ({ unit, roles: ["tank", "melee", "ranged", "hunter"] as const })),
  ],
  mechanics: {
    "interrupt-frostbolt": {
      rule: "interrupt", spells: ["frostbolt"], icon: "frostbolt",
      label: {
        enGB: "Her {spell:71420} (phase 2, on her tank): these slots interrupt it with their class interrupt, whoever has it ready and in reach first.",
        deDE: "Ihren {spell:71420} (Phase 2, auf ihren Tank) unterbrechen diese Gruppen mit ihrer Unterbrechung, wer sie zuerst bereit und in Reichweite hat.",
      },
    },
    "control-mind": {
      rule: "crowd-control", auras: ["dominateMind"], icon: "dominateMind",
      label: {
        enGB: "A player under her {spell:71289} (heroic): these slots crowd-control them with their class's control (Polymorph, Cyclone, Fear, …), never kill them.",
        deDE: "Einen Spieler unter ihrer {spell:71289} (heroisch) kontrollieren diese Gruppen mit der Kontrolle ihrer Klasse (Verwandlung, Wirbelsturm, Furcht, …), töten ihn aber nie.",
      },
    },
    "swap-touch": {
      rule: "taunt-at-stacks", aura: "touchOfInsignificance", icon: "touch",
      label: {
        enGB: "{spell:71204} on the tank who holds her: at this many stacks the other tank of these slots taunts her off. In heroic she cannot be taunted: both tanks play for threat and she turns to the other as the stacks lower the first one's.",
        deDE: "{spell:71204} auf dem Tank, der sie hält: Ab so vielen Stapeln spottet sie der andere Tank dieser Gruppen ab. Heroisch ist sie nicht spottbar: Beide Tanks spielen auf Bedrohung, und sie wechselt zum anderen, wenn die Stapel die Bedrohung des ersten senken.",
      },
    },
    "reach-physical": {
      rule: "reach", units: ["fanatic", "deformedFanatic", "adherent", "empoweredAdherent", "reanimatedAdherent"],
      label: {
        enGB: "A cultist that physical damage hurts, out of these slots' reach from their spot: they go into reach, kill it and go back.",
        deDE: "Ein Kultist, dem körperlicher Schaden schadet, außerhalb der Reichweite dieser Gruppen: Sie gehen in Reichweite, töten ihn und gehen zurück.",
      },
    },
    "reach-magic": {
      rule: "reach", units: ["fanatic", "deformedFanatic", "adherent", "empoweredAdherent", "reanimatedFanatic"],
      label: {
        enGB: "A cultist that magic hurts, out of these slots' reach from their spot: they go into reach, kill it and go back.",
        deDE: "Ein Kultist, dem Magie schadet, außerhalb der Reichweite dieser Gruppen: Sie gehen in Reichweite, töten ihn und gehen zurück.",
      },
    },
  },
  reactions: {
    "flee-shade": { capability: "flee", on: "pursuit", label: { enGB: "Run from the {unit:38222}", deDE: "Vor dem {unit:38222} weglaufen" } },
  },
  // The training's starts (spec step 10): a wave with the raid in place, and phase 2 from the pull on.
  starts: [
    { id: "wave", label: { words: { enGB: "A wave of cultists", deDE: "Eine Welle von Kultisten" } }, countdown: 3000, holds: "wave-soon" },
    { id: "phase-two", label: { words: { enGB: "Phase 2", deDE: "Phase 2" } }, countdown: 3000, holds: "phase-two" },
  ],
};
