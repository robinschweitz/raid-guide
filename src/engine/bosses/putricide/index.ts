// Professor Putricide's boss module: what the engine reads about him. His fight itself is script.ts.
// The triggers: his three phases and the changes between them. The rules: everyone shares the Volatile Ooze's eruption, whom the Gas Cloud
// follows runs, the Unbound Plague is handed on (oozes.ts), and the tanks swap at Mutated Plague. The reflexes: out of the slime puddles,
// Malleable Goo and the gas bombs (zones).

import { roomDoor } from "../../roomObjects.ts";
import type { BossModule, Mark } from "../../boss.ts";
import type { World } from "../../types.ts";
import { inWorld } from "../../world.ts";
import { eventsOf } from "../../stream.ts";
import { alerts } from "./alerts.ts";
import texts from "./texts.json" with { type: "json" };
import {
  EVENT_CHOKING_GAS_BOMB, EVENT_MALLEABLE_GOO, EVENT_MUTATED_PLAGUE, EVENT_SLIME_PUDDLE, EVENT_UNBOUND_PLAGUE, EVENT_UNSTABLE_EXPERIMENT, PUTRICIDE, abominationAI, burning,
  changingFor, damageTaken, died, drive, elsewhere, engage, ground, harmless, oozesArriving, oozeGap, oozesNow, oozePursuits, oozesAI, mutatedStacks, phaseOf, plagueAge, putricideAI, spawnPutricide, links, use,
} from "./script.ts";

const S = PUTRICIDE.spells;
const players = (world: World) => new Set(world.units.filter((u) => u.kind === "player").map((u) => u.id));
const hits = (spell: number) => (world: World) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => e.spell === spell && p.has(e.unit)).length; };
/** How often a spell with an area went off at someone: its hits within a second count once. */
const bursts = (spell: number) => (world: World) => {
  let n = 0, last = -Infinity;
  for (const e of eventsOf(world.events, "damage")) if (e.spell === spell) { if (e.t - last > 1000) n++; last = e.t; }
  return n;
};

export const putricide: BossModule = {
  id: "putricide",
  room: {
    map: 631,
    facing: PUTRICIDE.facing,
    // The passage from the Plagueworks, on the far side of his table.
    entrance: { x: 4356, y: 3150 },
    floor: 389.4,
    probe: 394,
    cut: { top: 14, view: 22 },
    lines: [],
    castBarHeight: 7,
    sounds: { ambience: 501, music: 557 },
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
    ground,
    // gameobject / gameobject_template of AzerothCore's world database; doors by DoorData (instance_icecrown_citadel.cpp).
    objects: [
      { entry: 201372, display: 9173, pos: [4356.76, 3155.91, 388.31], facing: -Math.PI / 2, size: 3.33, state: roomDoor },
      { entry: 201584, display: 9188, pos: [4356.6, 3269.24, 390.94], facing: -Math.PI / 2 },
      { entry: 201846, display: 9202, pos: [4389.44, 3159.79, 390.75], facing: 1.13, size: 4.1 },
      { entry: 201847, display: 9202, pos: [4324.7, 3160.28, 390.69], facing: 1.75, size: 3.97 },
      { entry: 201617, display: 9203, pos: [4313.16, 3041.35, 356.59], facing: Math.PI },
      { entry: 201618, display: 9204, pos: [4400.8, 3043.07, 355.31], facing: Math.PI },
    ],
  },
  stands: {
    // Growing Ooze Puddle 37690: its scale is 1 + 0.2 a stack of Grow Stacker (its radius 2.5 yd times that, and the half yard of burning()).
    [S.slimePuddleHit]: { entry: 37690, display: 24719, auras: [70343, 70345], size: (radius) => (radius - 0.5) / 2.5 },
    // Choking Gas Bomb 38159: the flask that lies there until it bursts.
    [S.gasBombBlast]: { entry: 38159, display: 27823, auras: [71259] },
  },
  // Berserk after 10 minutes.
  cap: 640,
  alerts,
  show: {
    casts: [S.unstableExperiment, S.adhesive, S.bloat, S.tearGas, S.createConcoction, S.guzzlePotions],
    swings: [],
    hud: [S.adhesive, S.bloat, S.unboundPlague, S.plagueSickness, S.mutatedPlague, S.malleableGooHit, S.slimePuddleHit, S.gasBombBlast, S.oozeVariable, S.gasVariable, S.transformation],
    timeline: [
      { spell: S.unstableExperiment, mark: "bar", color: "#7fae3a" },
      { spell: S.tearGas, mark: "bar", color: "#b0b040" },
      { spell: S.createConcoction, mark: "bar", color: "#8a6fc0" },
      { spell: S.guzzlePotions, mark: "bar", color: "#8a6fc0" },
      { spell: S.slimePuddle, mark: "icon", icon: "puddle" },
      { spell: S.malleableGoo, mark: "icon", icon: "goo" },
      { spell: S.gasBomb, mark: "icon", icon: "bomb" },
      { spell: S.unboundPlague, mark: "icon", icon: "plague" },
      { spell: S.mutatedPlague, mark: "icon", icon: "mutatedPlague" },
    ],
    icons: { puddle: S.slimePuddleHit, goo: S.malleableGooHit, bomb: S.gasBombBlast, plague: S.unboundPlague, mutatedPlague: S.mutatedPlague, volatileOoze: S.adhesive, gasCloud: S.bloat, abomination: S.transformation },
    zones: [S.slimePuddleHit, S.malleableGooHit, S.gasBombBlast],
  },
  checks: [
    {
      id: "puddleHits", show: "count", bad: 10, batch: "sum",
      label: { enGB: "{spell:70346}: hits on players", deDE: "{spell:70346}: Treffer auf Spieler" },
      measure: hits(S.slimePuddleHit),
    },
    {
      id: "gooHits", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:70853}: players hit", deDE: "{spell:70853}: getroffene Spieler" },
      measure: hits(S.malleableGooHit),
    },
    {
      id: "bombHits", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:71279}: players hit", deDE: "{spell:71279}: getroffene Spieler" },
      measure: hits(S.gasBombBlast),
    },
    {
      id: "eruptions", show: "count", batch: "sum",
      label: { enGB: "{spell:70492}: how often", deDE: "{spell:70492}: wie oft" },
      measure: bursts(S.eruption),
    },
    {
      id: "expunged", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:70701}: how often", deDE: "{spell:70701}: wie oft" },
      measure: bursts(S.expungedGas),
    },
  ],
  texts: { names: texts.names, yells: texts.texts },
  spells: PUTRICIDE.spells,
  // creature_template entries and their creature_template_model displays.
  units: {
    boss: { entry: 36678, display: 30881, attackable: true, staysDead: true },
    volatileOoze: { entry: 37697, display: 30491, attackable: true, staysDead: false },
    gasCloud: { entry: 37562, display: 30707, auras: [70215], attackable: true, staysDead: false },
    abomination: { entry: 37672, display: 31008, vehicle: 591, attackable: false, staysDead: false, power: "energy" },
  },
  timers: {
    puddle: EVENT_SLIME_PUDDLE, experiment: EVENT_UNSTABLE_EXPERIMENT, unboundPlague: EVENT_UNBOUND_PLAGUE, goo: EVENT_MALLEABLE_GOO, bomb: EVENT_CHOKING_GAS_BOMB,
    mutatedPlague: EVENT_MUTATED_PLAGUE,
  },
  fixed: [
    { enGB: "The off tank runs to the table at the pull, drinks the potion and becomes {unit:37672}.", deDE: "Der Offtank läuft beim Pull zum Tisch, trinkt den Trank und wird zu {unit:37672}.", in: ["one"] },
    { enGB: "Whoever cannot harm an ooze in the heroic phase does not attack it.", deDE: "Wer in der heroischen Phase einem Schlamm nichts anhaben kann, greift ihn nicht an.", in: ["changing"] },
    { enGB: "They go towards the oozes before they appear.", deDE: "Sie gehen den Schlämmen schon entgegen, bevor sie erscheinen.", in: ["one", "two"] },
  ],
  chapters: [
    {
      id: "one", label: { enGB: "Phase 1", deDE: "Phase 1" }, stages: ["normal"],
      signs: ["volatileOoze", "gasCloud", "unstableExperiment", "experiment", "adhesive", "bloat", "oozes", "oozeGap", "unboundPlague", "plagueAge", "drinkMe"], counts: { phase: 1 },
    },
    {
      id: "changing", label: { enGB: "Between two phases", deDE: "Zwischen zwei Phasen" }, stages: ["changing"],
      signs: ["changing", "tearGas", "createConcoction", "guzzlePotions", "volatileOoze", "gasCloud", "oozes", "oozeGap"],
    },
    {
      id: "two", label: { enGB: "Phase 2", deDE: "Phase 2" }, stages: ["phase-two"],
      signs: ["volatileOoze", "gasCloud", "unstableExperiment", "experiment", "adhesive", "bloat", "oozes", "oozeGap", "malleableGoo", "goo", "gasBomb", "bomb", "unboundPlague", "plagueAge"], counts: { phase: 2 },
    },
    {
      id: "three", label: { enGB: "Phase 3", deDE: "Phase 3" }, stages: ["phase-three"],
      signs: ["mutatedPlague", "mutatedStrength", "mutated", "malleableGoo", "goo", "gasBomb", "bomb", "unboundPlague", "plagueAge"], counts: { phase: 3 },
    },
  ],
  conditionLabels: {
    timers: {
      puddle: { enGB: "{spell:70346}", deDE: "{spell:70346}" },
      experiment: { enGB: "{spell:70351}", deDE: "{spell:70351}" },
      unboundPlague: { enGB: "{spell:70911}", deDE: "{spell:70911}" },
      goo: { enGB: "{spell:70853}", deDE: "{spell:70853}" },
      bomb: { enGB: "{spell:71255}", deDE: "{spell:71255}" },
      mutatedPlague: { enGB: "{spell:72451}", deDE: "{spell:72451}" },
    },
    counters: {
      phase: { enGB: "Phase", deDE: "Phase" },
      changing: { enGB: "Seconds since a phase ended (0: he fights)", deDE: "Sekunden seit dem Phasenende (0: er kämpft)" },
      oozes: { enGB: "Oozes alive or on their way", deDE: "Schlamme, die leben oder gleich kommen" },
      oozeGap: { enGB: "Yards between {unit:37697} and whom it holds (999: nobody)", deDE: "Meter zwischen {unit:37697} und seinem Opfer (999: niemand)" },
      plagueAge: { enGB: "Seconds {spell:70911} is on its bearer", deDE: "Sekunden, die der Träger {spell:70911} hat" },
      mutated: { enGB: "Stacks of {spell:72451} on all players together", deDE: "Stapel {spell:72451} auf allen Spielern zusammen" },
    },
  },
  counters: { phase: (_world, boss) => phaseOf(boss), changing: changingFor, oozes: oozesNow, oozeGap: (world) => oozeGap(world), plagueAge: (_world, boss) => plagueAge(boss), mutated: mutatedStacks },
  spawn: (world, at, facing) => spawnPutricide(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by),
  systems: { ai: [putricideAI, oozesAI, abominationAI], effects: [] },
  hooks: { died, damage: damageTaken },
  triggers: [
    { id: "changing", edge: true, label: { enGB: "Between two phases", deDE: "Zwischen zwei Phasen" }, when: { counter: "changing", atLeast: 1 } },
    { id: "phase-three", edge: true, label: { enGB: "Phase 3", deDE: "Phase 3" }, when: { counter: "phase", atLeast: 3 } },
    { id: "phase-two", edge: true, label: { enGB: "Phase 2", deDE: "Phase 2" }, when: { counter: "phase", atLeast: 2 } },
  ],
  zones: burning,
  // The driver sits in the abomination, unseen (70308; its seat hides him).
  rides: (world) => Object.fromEntries(inWorld(world).filter((u) => u.kind === "abomination" && u.alive && u.summoner !== undefined).map((u) => [u.summoner!, u.id])),
  leadsClear: true,
  links,
  marks: (world) => burning(world).map((z): Mark => ({ kind: "zone", id: z.id, x: z.pos.x, y: z.pos.y, radius: z.radius, spell: z.spell })),
  pursuits: oozePursuits,
  harmless,
  arriving: oozesArriving,
  // To the table of potions and until he has turned.
  elsewhere,
  drive,
  use,
  // The potion's buff has no SPELL_ATTR0_NO_AURA_CANCEL (Attributes 0x800).
  clickedOff: [S.drinkMe],
  staysInRange: true,
  healFirst: (_world, unit) => (unit.auras.some((a) => a.spell === S.bloat) ? 60 : unit.auras.some((a) => a.spell === S.adhesive) ? 40 : 0),
  // Tear Gas's stun, and the driver, who sits in the abomination.
  incapacitating: [S.tearGasAura, S.transformation],
  charms: [],
  targets: [
    { unit: "volatileOoze", roles: ["melee", "ranged"] },
    { unit: "gasCloud", roles: ["melee", "ranged"] },
  ],
  mechanics: {
    "pass-plague": {
      rule: "pass", aura: "unboundPlague", age: "plagueAge", had: "plagueSickness", busy: ["adhesive", "bloat"], icon: "plague",
      label: {
        enGB: "Who has {spell:70911} stands off from the others and hands it on after this many seconds to the nearest one without {spell:70953}.",
        deDE: "Wer {spell:70911} hat, stellt sich abseits und gibt sie nach so vielen Sekunden an den Nächsten ohne {spell:70953} weiter.",
      },
    },
    "outrun-cloud": {
      rule: "outrun", hunters: ["gasCloud"], icon: "gasCloud",
      label: { enGB: "Whom {unit:37562} follows runs from it.", deDE: "Wen {unit:37562} verfolgt, der läuft vor ihr weg." },
    },
    "share-eruption": {
      rule: "share", aura: "adhesive", hunters: ["volatileOoze"], icon: "volatileOoze",
      label: { enGB: "Everyone runs to whoever {spell:70447} holds and shares {spell:70492}.", deDE: "Alle laufen zu dem, den {spell:70447} festhält, und teilen sich {spell:70492}." },
    },
    "reach-ooze": {
      rule: "reach", units: ["volatileOoze", "gasCloud"], inOrder: true,
      label: { enGB: "Into reach of {unit:37697} and {unit:37562}, and back once they are dead.", deDE: "In Reichweite von {unit:37697} und {unit:37562}, und zurück, wenn sie tot sind." },
    },
    "taunt-mutated-plague": {
      rule: "taunt-at-stacks", aura: "mutatedPlague", timer: "mutatedPlague", icon: "mutatedPlague",
      label: { enGB: "The other tank taunts at this many stacks of {spell:72451}.", deDE: "Der andere Tank spottet bei so vielen Stapeln {spell:72451}." },
    },
  },
  reactions: {},
  starts: [],
};
