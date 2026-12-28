// The Lich King's boss module: what the engine reads about him. His fight is script.ts. The outer ring of his platform falls and comes back
// (footing), and whoever Frostmourne takes is in a room of its own for a while (elsewhere).

import type { BossModule } from "../../boss.ts";
import type { World } from "../../types.ts";
import { eventsOf } from "../../stream.ts";
import { alerts } from "./alerts.ts";
import texts from "./texts.json" with { type: "json" };
import { ground } from "./ground.ts";
import { frozenTirion, intro, outro } from "./scene.ts";
import { fronts,
  ADDS, burning, damageLands, defiling, died, elsewhere, engage, EVENT_DEFILE, EVENT_GHOULS, EVENT_HARVEST, EVENT_HORROR, EVENT_INFEST, EVENT_PLAGUE, EVENT_QUAKE, EVENT_REAPER, EVENT_TRAP, EVENT_VALKYR,
  EVENT_VILE, footing, healFirst, hunts, rides, skies, LICH_KING, lichKingAI, over, phaseOf, placed, plagued, plagueWaits, route, spared, spawnLichKing, swordOpen, terenasHealth, wardenHealth, ripping, valkyrsNear, winter, ringOf, ringUp, shardsStand, arming, arrival, links,
} from "./script.ts";

const S = LICH_KING.spells;
const players = (world: World) => new Set(world.units.filter((u) => u.kind === "player").map((u) => u.id));
const hits = (...spells: number[]) => (world: World) => { const p = players(world); return eventsOf(world.events, "damage").filter((e) => spells.includes(e.spell) && p.has(e.unit)).length; };

export const lichkingModule: BossModule = {
  id: "lichking",
  room: {
    map: 631,
    facing: LICH_KING.facing,
    // Where the teleporter sets the raid down, in the east.
    entrance: { x: 529, y: -2124.7 },
    floor: 840.9,
    probe: 842,
    cut: { top: 25, view: 60 },
    lines: [],
    castBarHeight: 14,
    // The Frozen Throne has neither of its own; inside Frostmourne (WMOAreaTable.dbc 5642).
    sounds: { ambience: 0, music: 0, realms: { frostmourne: { ambience: 504, music: 544 } } },
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
    ground,
    // gameobject / gameobject_template of AzerothCore's world database; doors by DoorData (instance_icecrown_citadel.cpp).
    objects: [
      // The precipice and the platform, whose outer ring falls after each Quake and comes back in the next winter (instance_icecrown_citadel.cpp
      // l.2112–2137, l.2270–2282); its WMOs are the intact, the damaged and the destroyed one.
      { entry: 202078, model: "world\\wmo\\dungeon\\icecrownraid\\icecrownraid_arthas_precipice.wmo", pos: [503.62, -2124.66, 836.61], facing: Math.PI },
      { entry: 202161, model: "world\\wmo\\dungeon\\icecrownraid\\icecrownraid_arthas_precipice_phase0.wmo", pos: [503.62, -2124.66, 836.61], facing: Math.PI, state: (world) => (ringOf(world) === "whole" || ringOf(world) === "breaking" ? 1 : null) },
      { entry: 202161, model: "world\\wmo\\dungeon\\icecrownraid\\icecrownraid_arthas_precipice_phase1.wmo", pos: [503.62, -2124.66, 836.61], facing: Math.PI, state: (world) => (ringOf(world) === "broken" ? 1 : null) },
      { entry: 202161, model: "world\\wmo\\dungeon\\icecrownraid\\icecrownraid_arthas_precipice_phase2.wmo", pos: [503.62, -2124.66, 836.61], facing: Math.PI, state: (world) => (ringOf(world) === "rebuilding" ? 1 : null) },
      { entry: 202189, display: 9286, pos: [503.62, -2124.66, 836.61], facing: Math.PI, state: (world) => (ringUp(world) ? 1 : 0) },
      { entry: 202188, display: 9260, pos: [503.62, -2124.66, 836.61], facing: Math.PI, state: (world) => (ringUp(world) ? 0 : 1) },
      { entry: 202190, display: 9287, pos: [503.62, -2124.66, 840.52], facing: Math.PI, state: (world) => (ringOf(world) === "breaking" ? 0 : 1) },
      // The four ice shards: shut until his first winter opens them, which shatters them (the model's Open, 5 s).
      { entry: 202141, display: 9227, pos: [473.75, -2096.48, 840.86], facing: Math.PI, state: (world) => (shardsStand(world) ? 1 : 0) },
      { entry: 202142, display: 9227, pos: [473.75, -2152.83, 840.86], facing: -Math.PI / 2, state: (world) => (shardsStand(world) ? 1 : 0) },
      { entry: 202143, display: 9227, pos: [533.56, -2152.83, 840.86], facing: 0, state: (world) => (shardsStand(world) ? 1 : 0) },
      { entry: 202144, display: 9227, pos: [533.56, -2096.48, 840.86], facing: Math.PI / 2, state: (world) => (shardsStand(world) ? 1 : 0) },
      // Bolvar in his chains above the throne.
      { entry: 202436, display: 9331, pos: [426.56, -2123.86, 864.89], facing: -3.12 },
      { entry: 202437, display: 9332, pos: [425.09, -2123.31, 858.67], facing: 0, size: 2.75 },
      // Tirion, whom he froze before the fight (Ice Lock 71614, where scene.ts has it stop him); in a scene he is a unit.
      {
        entry: 38995, creature: 31286, auras: [[71614]], pos: [...frozenTirion.pos], facing: frozenTirion.facing,
        state: (world) => (world.present.some((id) => world.units[id]!.kind === "tirion") ? null : 0),
      },
    ],
  },
  stands: {
    [S.defileHit]: { entry: 38757, display: 11686, auras: [72743], size: (radius) => (radius - 1.5) / LICH_KING.defileRadius },
    // While it arms, then armed (73530, 73525).
    [S.shadowTrap]: { entry: 39137, display: 11686, auras: [73525] },
    [S.trapArming]: { entry: 39137, display: 11686, auras: [73530] },
    [S.explosion]: { entry: 39189, display: 11686, auras: [73572] },
  },
  realms: [
    { id: "platform", label: { enGB: "Frozen Throne", deDE: "Frostthron" } },
    // The inside of the sword is another place of the same map.
    { id: "frostmourne", label: { enGB: "Frostmourne", deDE: "Frostgram" }, phase: 32, at: { x: 495.708, y: -2523.76, z: 1050 }, reach: 80 },
  ],
  // Berserk after 15 minutes.
  cap: 960,
  alerts,
  show: {
    casts: [S.ghouls, S.horror, S.infest, S.winter, S.quake, S.pain, S.defile, S.vileSpirits, S.soulShriek, S.shockwave, S.enrage, S.lifeSiphon, S.soulRip],
    swings: [S.soulReaper],
    hud: [S.plague, S.infest, S.pain, S.soulReaper, S.defile, S.carry, S.harvestSoul, S.harvestSouls, S.soulRip, S.plagueSiphon, S.harvestedSoul],
    timeline: [
      { spell: S.winter, mark: "bar", color: "#5fb8ff" },
      { spell: S.quake, mark: "icon", icon: "quake" },
      { spell: S.plague, mark: "icon", icon: "plague" },
      { spell: S.defile, mark: "icon", icon: "defile" },
      { spell: S.valkyr, mark: "icon", icon: "valkyr" },
      { spell: S.soulReaper, mark: "icon", icon: "reaper" },
      { spell: S.vileSpirits, mark: "icon", icon: "vile" },
      { spell: S.harvestSoul, mark: "icon", icon: "harvest" },
      { spell: S.harvestSouls, mark: "icon", icon: "harvest" },
    ],
    icons: {
      plague: S.plague, infest: S.infest, winter: S.winter, quake: S.quake, defile: S.defile, valkyr: S.valkyr, reaper: S.soulReaper, vile: S.vileSpirits, harvest: S.harvestSoul, trap: S.shadowTrap,
      sphere: S.iceBurst, rip: S.soulRip,
    },
    zones: [S.defileHit, S.shadowTrap, S.explosion],
  },
  checks: [
    {
      id: "defileHits", show: "count", bad: 1, batch: "sum",
      label: { enGB: "{spell:72762}: hits on players", deDE: "{spell:72762}: Treffer auf Spieler" },
      measure: hits(S.defileHit),
    },
    {
      id: "trapHits", show: "count", bad: 1, batch: "sum",
      label: { enGB: "{spell:73539}: hits on players", deDE: "{spell:73539}: Treffer auf Spieler" },
      measure: hits(S.shadowTrapHit),
    },
    {
      id: "burstHits", show: "count", batch: "sum",
      label: { enGB: "{spell:69108}: hits on players", deDE: "{spell:69108}: Treffer auf Spieler" },
      measure: hits(S.iceBurst),
    },
    {
      id: "spiritHits", show: "count", batch: "sum",
      label: { enGB: "{spell:70503}: hits on players", deDE: "{spell:70503}: Treffer auf Spieler" },
      measure: hits(S.spiritBurst),
    },
    {
      id: "winterHits", show: "count", batch: "sum",
      label: { enGB: "{spell:68981}: hits on players", deDE: "{spell:68981}: Treffer auf Spieler" },
      measure: hits(S.winterHit),
    },
  ],
  texts: { names: texts.names, yells: texts.texts },
  spells: LICH_KING.spells,
  units: {
    boss: { entry: LICH_KING.entry, display: 30721, attackable: true, staysDead: true, faction: 974 },
    // The people of his scenes (scene.ts): Tirion, the broken blade (NPC_FROSTMOURNE_TRIGGER) and Terenas, free (creature_template_addon: 72372).
    tirion: { entry: 38995, display: 31286, attackable: false, staysDead: false, inert: true },
    brokenBlade: { entry: 38584, display: 11686, attackable: false, staysDead: false, inert: true },
    terenasFree: { entry: 38579, display: 31021, auras: [72372], attackable: false, staysDead: false, inert: true },
    // His dead lie 5 s (boss_the_lich_king.cpp l.901-906), a Wicked Spirit not at all (l.3500).
    horror: { entry: ADDS.horror.entry, display: 25297, attackable: true, staysDead: false, corpse: 5000, faction: 21, controlled: true },
    ghoul: { entry: ADDS.ghoul.entry, display: 24999, attackable: true, staysDead: false, corpse: 5000, faction: 21, controlled: true },
    // 69197 and 69198 (l.2228-2239): the ghostly copy of the one he took it from.
    ragingSpirit: { entry: ADDS.ragingSpirit.entry, display: 16946, auras: [69197, 69198], wears: (unit) => (unit.ai as { prey?: number }).prey, attackable: true, staysDead: false, corpse: 5000, faction: 14, controlled: true },
    sphere: { entry: ADDS.sphere.entry, display: 30243, auras: [69090], attackable: true, staysDead: false, corpse: 5000, faction: 14, controlled: true },
    valkyr: { entry: ADDS.valkyr.entry, display: 25452, flies: true, vehicle: 532, attackable: true, staysDead: false, corpse: 5000, faction: 14, controlled: true },
    vileSpirit: { entry: ADDS.vileSpirit.entry, display: 10701, flies: true, attackable: true, staysDead: false, corpse: 5000, faction: 14, controlled: true },
    wickedSpirit: { entry: ADDS.wickedSpirit.entry, display: 10701, flies: true, attackable: true, staysDead: false, corpse: 0, faction: 14, controlled: true },
    warden: { entry: ADDS.warden.entry, display: 31471, attackable: true, staysDead: false, faction: 14, controlled: true },
    terenas: { entry: ADDS.terenas.entry, display: 31021, auras: [72372], attackable: false, helped: true, staysDead: false, faction: 1665 },
  },
  timers: {
    horror: EVENT_HORROR, ghouls: EVENT_GHOULS, infest: EVENT_INFEST, plague: EVENT_PLAGUE, trap: EVENT_TRAP, quake: EVENT_QUAKE, valkyr: EVENT_VALKYR, reaper: EVENT_REAPER, defile: EVENT_DEFILE,
    vile: EVENT_VILE, harvest: EVENT_HARVEST,
  },
  fixed: [
    { enGB: "At {spell:72262} everyone runs in from the outer ring.", deDE: "Bei {spell:72262} laufen alle vom äußeren Ring nach innen.", in: ["winter"] },
    { enGB: "When he casts {spell:72762} everyone steps aside.", deDE: "Wirkt er {spell:72762}, treten alle zur Seite.", in: ["two", "three"] },
    { enGB: "During {spell:68981} everyone walks round it, not through.", deDE: "Bei {spell:68981} laufen alle außen herum und nicht durch ihn.", in: ["winter"] },
    { enGB: "In the sword they stand by the warden or where no bomb falls.", deDE: "Im Schwert stehen sie beim Wächter oder dort, wo keine Bombe fällt.", in: ["three"] },
    { enGB: "They leave {unit:36609} below half health alone in heroic mode.", deDE: "{unit:36609} unter halbem Leben lassen sie im heroischen Modus in Ruhe.", in: ["two"] },
  ],
  frontsHitAll: true,
  chapters: [
    {
      id: "one", label: { enGB: "Phase 1", deDE: "Phase 1" }, stages: ["normal"],
      signs: ["ghoul", "ghouls", "horror", "infest", "plague", "plagueSiphon", "plagued", "shadowTrap", "trap", "enrage", "shockwave"], counts: { phase: 1 },
    },
    {
      id: "winter", label: { enGB: "Between the phases: {spell:68981}", deDE: "Zwischen den Phasen: {spell:68981}" }, stages: ["outside", "edge"],
      signs: ["winter", "quake", "pain", "ragingSpirit", "sphere", "iceSphere", "icePulse", "soulShriek"],
    },
    {
      id: "two", label: { enGB: "Phase 2", deDE: "Phase 2" }, stages: ["phase-two", "defile-soon"],
      signs: ["infest", "valkyr", "carry", "noValkyrs", "lifeSiphon", "soulReaper", "reaper", "defile", "defiling"], counts: { phase: 2 },
    },
    {
      id: "three", label: { enGB: "Phase 3", deDE: "Phase 3" }, stages: ["phase-three", "defile-soon"],
      signs: ["defile", "defiling", "soulReaper", "reaper", "vile", "vileSpirits", "vileSpirit", "harvest", "harvestSoul", "harvestSouls", "inSword", "sword", "warden", "terenas", "ripping", "soulRip", "wickedSpirit"], counts: { phase: 3 },
    },
  ],
  conditionLabels: {
    timers: {
      horror: { enGB: "{unit:37698}", deDE: "{unit:37698}" },
      ghouls: { enGB: "{unit:37695}", deDE: "{unit:37695}" },
      infest: { enGB: "{spell:70541}", deDE: "{spell:70541}" },
      plague: { enGB: "{spell:70337}", deDE: "{spell:70337}" },
      trap: { enGB: "{spell:73539}", deDE: "{spell:73539}" },
      quake: { enGB: "{spell:72262}", deDE: "{spell:72262}" },
      valkyr: { enGB: "{unit:36609}", deDE: "{unit:36609}" },
      reaper: { enGB: "{spell:69409}", deDE: "{spell:69409}" },
      defile: { enGB: "{spell:72762}", deDE: "{spell:72762}" },
      vile: { enGB: "{spell:70498}", deDE: "{spell:70498}" },
      harvest: { enGB: "{spell:68980}", deDE: "{spell:68980}" },
    },
    counters: {
      phase: { enGB: "His phase (1, 2 or 3)", deDE: "Seine Phase (1, 2 oder 3)" },
      winter: { enGB: "{spell:68981}: none (0), the outer ring is missing (1), the outer ring stands (2)", deDE: "{spell:68981}: keiner (0), der äußere Ring fehlt (1), der äußere Ring steht (2)" },
      plagued: { enGB: "Bearers of {spell:70337}", deDE: "Träger von {spell:70337}" },
      defiling: { enGB: "He casts {spell:72762} (1) or not (0)", deDE: "Er wirkt {spell:72762} (1) oder nicht (0)" },
      noValkyrs: { enGB: "No {unit:36609} is here or comes in the next 7 s (1), else 0", deDE: "Keine {unit:36609} ist da oder kommt in den nächsten 7 s (1), sonst 0" },
      sword: { enGB: "Someone is inside Frostmourne (1) or not (0)", deDE: "Jemand ist in Frostgram (1) oder nicht (0)" },
      terenas: { enGB: "Health of {unit:36823} in percent while he fights in Frostmourne, else 0", deDE: "Leben von {unit:36823} in Prozent, solange er in Frostgram kämpft, sonst 0" },
      warden: { enGB: "Health of {unit:36824} in percent in Frostmourne, else 100", deDE: "Leben von {unit:36824} in Prozent in Frostgram, sonst 100" },
      ripping: { enGB: "{unit:36824} casts {spell:69397} (1) or not (0)", deDE: "{unit:36824} wirkt {spell:69397} (1) oder nicht (0)" },
    },
  },
  counters: {
    phase: (_world, boss) => phaseOf(boss),
    winter: (_world, boss) => winter(boss),
    plagued: (_world, boss) => plagued(boss),
    defiling: (_world, boss) => Number(defiling(boss)),
    noValkyrs: (world, boss) => Number(!valkyrsNear(world, boss)),
    sword: (_world, boss) => Number(swordOpen(boss)),
    terenas: (world) => terenasHealth(world),
    warden: (world) => wardenHealth(world),
    ripping: (world) => Number(ripping(world)),
  },
  arrival,
  skies,
  intro,
  outro,
  spawn: (world, at, facing) => spawnLichKing(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by),
  over,
  systems: { ai: [lichKingAI], effects: [] },
  hooks: { damage: damageLands, died },
  triggers: [
    { id: "outside", edge: true, label: { enGB: "{spell:68981}, the outer ring stands", deDE: "{spell:68981}, der äußere Ring steht" }, when: { counter: "winter", atLeast: 2 } },
    { id: "edge", edge: true, label: { enGB: "{spell:68981}, the outer ring is missing", deDE: "{spell:68981}, der äußere Ring fehlt" }, when: { counter: "winter", atLeast: 1 } },
    {
      id: "defile-soon", label: { enGB: "The seconds before {spell:72762}", deDE: "Die Sekunden vor {spell:72762}" },
      // With Val'kyrs about the raid stays together longer [I: 3 s, enough for 20 yd]; a camp that is still on one point feeds the Defile up to
      // its whole size in its first ticks.
      when: { all: [{ counter: "phase", atLeast: 2 }, { any: [{ all: [{ timer: "defile", within: "lead" }, { counter: "noValkyrs", atLeast: 1 }] }, { timer: "defile", within: 3 }, { counter: "defiling", atLeast: 1 }] }] },
    },
    { id: "phase-three", edge: true, label: { enGB: "Phase 3", deDE: "Phase 3" }, when: { counter: "phase", atLeast: 3 } },
    { id: "phase-two", edge: true, label: { enGB: "Phase 2", deDE: "Phase 2" }, when: { counter: "phase", atLeast: 2 } },
  ],
  zones: (world) => burning(world).map((z) => ({ id: z.id, pos: z.pos, facing: 0, radius: z.radius, spell: z.spell, ...(z.spell === S.defileHit ? { grows: true as const } : {}) })),
  links,
  rides,
  marks: (world) => burning(world).map((z) => ({ kind: "zone" as const, id: z.id, x: z.pos.x, y: z.pos.y, radius: z.spell === S.shadowTrap ? 3 : z.radius, spell: z.spell === S.shadowTrap && arming(world, z.id) ? S.trapArming : z.spell })),
  footing,
  elsewhere,
  placed,
  // A healer takes about a second and a half from the choice to the cure.
  cureWaits: (world, unit, aura) => aura.spell === S.plague && plagueWaits(world, unit, 1800),
  harmless: (bot, unit, world) => spared(bot, unit, world),
  fronts,
  route,
  healFirst: (_world, unit) => healFirst(unit),
  pursuits: (world) => hunts(world).map((h) => ({ key: h.unit.id, source: h.unit.id, target: h.prey })),
  incapacitating: [S.carry, S.harvestSoul, S.harvestSouls],
  charms: [],
  targets: [
    { unit: "warden", roles: ["melee", "ranged", "hunter", "tank"] },
    { unit: "wickedSpirit", roles: ["ranged", "hunter"] },
    { unit: "valkyr", roles: ["melee", "ranged", "hunter"], shared: true },
    { unit: "sphere", roles: ["ranged", "hunter"] },
    { unit: "vileSpirit", roles: ["ranged", "hunter"], inTurn: 3 },
    { unit: "ragingSpirit", roles: ["tank", "melee", "ranged", "hunter"], tanksOnly: true },
    { unit: "horror", roles: ["tank", "melee", "ranged", "hunter"], offMain: true },
    { unit: "ghoul", roles: ["tank", "melee"], untaunted: true },
  ],
  mechanics: {
    "plague": {
      rule: "lead", aura: "plague", hunters: [], to: ["horror", "ghoul"], near: 5, icon: "plague",
      label: {
        enGB: "Who has {spell:70337} brings it to {unit:37698}, else away from the others; there it is dispelled.",
        deDE: "Wer {spell:70337} hat, bringt sie zu {unit:37698}, sonst weg von den anderen; dort wird sie entfernt.",
      },
    },
    "defile": {
      rule: "stand", aura: "defile", nearest: true, icon: "defile",
      label: { enGB: "At whom he casts {spell:72762}, runs to the nearest of these places and drops it there.", deDE: "Auf wen er {spell:72762} wirkt, der läuft zum nächsten dieser Plätze und legt sie dort ab." },
    },
    "swap": {
      rule: "taunt-at-stacks", aura: "soulReaper", timer: "reaper", icon: "reaper",
      label: { enGB: "When the tank has {spell:69409}, the other tank taunts him.", deDE: "Hat der Tank {spell:69409}, spottet der andere Tank ihn ab." },
    },
    "reach-valkyrs": {
      rule: "reach", units: ["valkyr"],
      label: { enGB: "Follow {unit:36609} that fly out of range.", deDE: "{unit:36609} hinterherlaufen, die aus der Reichweite fliegen." },
    },
    "reach-adds": {
      rule: "reach", units: ["valkyr", "ragingSpirit"], inOrder: true,
      label: {
        enGB: "Go to {unit:36609} and {unit:36701} that are out of reach.",
        deDE: "Zu {unit:36609} und {unit:36701} laufen, die außer Reichweite sind.",
      },
    },
    "reach-spirits": {
      rule: "reach", units: ["ragingSpirit"], loose: true,
      label: { enGB: "Go to a {unit:36701} that no tank has and bring it back to your place.", deDE: "Zu einem {unit:36701} gehen, den kein Tank hat, und ihn zum eigenen Platz holen." },
    },
    "interrupt-rip": {
      rule: "interrupt", spells: ["soulRip"], icon: "rip",
      label: { enGB: "Inside Frostmourne: interrupt {spell:69397}.", deDE: "In Frostgram: {spell:69397} unterbrechen." },
    },
  },
  reactions: {
    "flee-spirit": { capability: "flee", on: "pursuit", label: { enGB: "Run from the {unit:37799}", deDE: "Vor {unit:37799} weglaufen" } },
  },
  starts: [],
};
