// Lord Marrowgar's boss module: what the engine reads about him. His fight itself is script.ts.
// The triggers are the module's TriggerHolds (MarrowgarTraining.cpp) as conditions:
// - storm-soon: his Bone Storm cast, or its warning timer within the phase's lead while the storm is
//   not on him (StormInMs);
// - storm-cast, storm-first (no charge has arrived yet), storm: switch at once;
// - after-storm: the 10 s after the storm left him; spikes: a Bone Spike stands.
// The reflexes: his Coldflame patches burn 3 yd (script.ts, 69146 corrected from 5); the storm's charge
// runs at one player (BoneStormMoveTargetSelector, MovementInform counts the charges); Impaled holds
// its victim; the bodies hit spikes before him (mod-playerbots' "icc spike"); the playbook's far-spike
// rule; no walk back to his spot during the storm (he is passive, l.197).

import { passage, roomDoor } from "../../roomObjects.ts";
import type { BossModule, Mark, Zone } from "../../boss.ts";
import type { World } from "../../types.ts";
import { hasAura } from "../../combat.ts";
import { eventsOf } from "../../stream.ts";
import texts from "./texts.json" with { type: "json" };
import { inWorld } from "../../world.ts";
import { intro } from "./scene.ts";
import { alerts } from "./alerts.ts";
import { EVENT_WARN_BONE_STORM, MARROWGAR, chargeTarget, died, engage, marrowgarAI, marrowgarHazards, spawnMarrowgar, stormCharges } from "./script.ts";

/** His burning ground: the Coldflame patches (69146, 3 yd). */
const zones = (world: World): Zone[] => inWorld(world)
  .filter((u) => u.kind === "coldflame" && u.alive && u.ai["patch"])
  .map((u) => ({ id: u.id, pos: u.pos, facing: u.facing, radius: 3, spell: MARROWGAR.spells.coldflameDamage }));

/** The zones as marks, and Bone Storm's charge under way as a line to where he charges, at whom. */
function marks(world: World): Mark[] {
  const all: Mark[] = zones(world).map((z): Mark => ({ kind: "zone", id: z.id, x: z.pos.x, y: z.pos.y, radius: z.radius, spell: z.spell }));
  const boss = inWorld(world).find((u) => u.kind === "boss");
  if (boss && hasAura(boss, MARROWGAR.spells.boneStorm) && boss.move.kind === "point" && boss.move.speed === 25)
    all.push({ kind: "line", from: { x: boss.pos.x, y: boss.pos.y }, to: { x: boss.move.to.x, y: boss.move.to.y }, target: chargeTarget(boss) });
  return all;
}

/** The fight's zero (his engage), ms of the run. */
const zero = (world: World) => eventsOf(world.events, "combat").find((e) => e.on)?.t ?? 0;
/** The slots that stand together in the stack (owner's decision 8: kept in his check until playbook v3). */
const STACK = new Set(["melee", "ranged", "healers"]);

export const marrowgar: BossModule = {
  id: "marrowgar",
  room: {
    map: 631,
    facing: MARROWGAR.facing,
    // The main gate's doorway (the hall's east door).
    entrance: { x: -331, y: 2211.1 },
    floor: 42,
    probe: 47,
    // The top view cuts above his head and under the arches; the 3D view keeps the walls and pillars.
    cut: { top: 10, view: 16 },
    // Bone Storm charges no one east of the gate (l.90, l.310), drawn across his room.
    lines: [{
      from: { x: MARROWGAR.gateX, y: MARROWGAR.home.y + 60 }, to: { x: MARROWGAR.gateX, y: MARROWGAR.home.y - 60 },
      label: { enGB: "Bone Storm charges no one past this line", deDE: "Hinter dieser Linie greift der Knochensturm niemanden an" },
    }],
    castBarHeight: 12,
    sounds: { ambience: 500, music: 551 },
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
    // gameobject / gameobject_template of AzerothCore's world database; doors by DoorData (instance_icecrown_citadel.cpp).
    objects: [
      { entry: 201911, display: 9214, pos: [-407.35, 2147.88, 42.85], facing: 0.92, size: 1.54, state: passage },
      { entry: 201910, display: 9214, pos: [-412.97, 2285.24, 42.01], facing: -0.65, size: 1.71, state: passage },
      { entry: 201857, display: 9174, pos: [-338.09, 2211.47, 42.97], facing: Math.PI, state: roomDoor },
    ],
  },
  // His Berserk at 10 min (l.110, EVENT_ENRAGE 600000; +500 % damage): a fight still going then ends
  // within a minute; the pull start adds its countdown.
  cap: 700,
  alerts,
  // His casts with cast bars; Bone Slice is his melee swing, every swing, not a cast the raid reacts to
  // (l.259–268); the HUD names his casts and the auras it shows (Impaled, Berserk); the timeline marks
  // Bone Storm's cast as a red bar and the spikes' cast with Impale's icon (the spell that raises a spike).
  show: {
    casts: [MARROWGAR.spells.boneStorm, MARROWGAR.spells.boneSpikeGraveyard, MARROWGAR.spells.coldflame, MARROWGAR.spells.coldflameStorm],
    swings: [MARROWGAR.spells.boneSlice],
    hud: [MARROWGAR.spells.boneStorm, MARROWGAR.spells.boneSpikeGraveyard, MARROWGAR.spells.impaled, MARROWGAR.spells.berserk],
    timeline: [
      { spell: MARROWGAR.spells.boneStorm, mark: "bar", color: "#ff6b6b" },
      { spell: MARROWGAR.spells.boneSpikeGraveyard, mark: "icon", icon: "spike" },
    ],
    icons: { spike: MARROWGAR.spells.impale },
    zones: [MARROWGAR.spells.coldflameDamage],
  },
  // The checks the tactics editor's results list (recording.ts summarise had them before plan C2).
  checks: [
    {
      id: "storm", show: "seconds", only: { start: "pull" },
      label: { enGB: "{spell:69076}: cast after the pull", deDE: "{spell:69076}: Wirken nach dem Pull" },
      measure: (world) => {
        const cast = eventsOf(world.events, "cast").find((e) => e.spell === MARROWGAR.spells.boneStorm);
        return cast ? cast.t - zero(world) : null;
      },
    },
    {
      id: "charges", show: "chain", batch: "first-slot",
      label: { enGB: "{spell:69076}: Charges", deDE: "{spell:69076}: Anstürme" },
      measure: (world) => {
        const boss = inWorld(world).find((u) => u.kind === "boss")!;
        return eventsOf(world.events, "move").filter((e) => e.unit === boss.id && e.speed === 25 && e.target !== undefined && e.target !== null)
          .map((e) => ({ unit: e.target!, name: world.units[e.target!]!.name, slot: world.run!.slotOf[e.target!] ?? null }));
      },
    },
    {
      id: "disengages", show: "count", only: { heroic: true },
      label: { enGB: "Disengage used", deDE: "Rückzug benutzt" },
      measure: (world) => eventsOf(world.events, "spell").filter((e) => e.spell === 781).length,
    },
    {
      id: "stackFlame", show: "count", bad: 0, batch: "sum",
      label: { enGB: "{spell:69146}: hits on the stack", deDE: "{spell:69146}: Treffer auf dem Stack" },
      measure: (world) => {
        const stack = new Set(inWorld(world).filter((u) => STACK.has(world.run!.slotOf[u.id] ?? "")).map((u) => u.id));
        return eventsOf(world.events, "damage").filter((e) => e.spell === MARROWGAR.spells.coldflameDamage && stack.has(e.unit)).length;
      },
    },
    {
      id: "spikesKilled", show: "count",
      label: { enGB: "{unit:36619}: killed", deDE: "{unit:36619}: getötet" },
      measure: (world) => eventsOf(world.events, "death").filter((e) => world.units[e.unit]!.kind === "spike").length,
    },
  ],
  texts: { names: texts.names, yells: texts.texts },
  spells: MARROWGAR.spells,
  // creature_template 36612 / 36619 / 36672 (npc_coldflame, an invisible trigger) and their
  // creature_template_model displays (31119, 31124).
  units: {
    boss: { entry: 36612, display: 31119, attackable: true, staysDead: true },
    // Gone as soon as it is dead (boss_lord_marrowgar.cpp l.405, l.408-411).
    spike: { entry: 36619, display: 31124, vehicle: 533, attackable: true, staysDead: false, corpse: 0 },
    coldflame: { entry: 36672, attackable: false, staysDead: false },
  },
  timers: { warnBoneStorm: EVENT_WARN_BONE_STORM },
  fixed: [
    { enGB: "During {spell:69076} the tank does not lead him back to his place.", deDE: "Während {spell:69076} zieht ihn der Tank nicht auf seinen Platz zurück.", in: ["storm"] },
  ],
  chapters: [
    {
      id: "ground", label: { enGB: "Between the storms", deDE: "Zwischen den Stürmen" }, stages: ["normal", "storm-soon"],
      signs: ["spike", "impale", "impaled", "boneSpikeGraveyard", "coldflame", "boneSlice"],
    },
    {
      id: "storm", label: { enGB: "{spell:69076}", deDE: "{spell:69076}" }, stages: ["storm-cast", "storm", "storm-first", "after-storm"],
      signs: ["boneStorm", "boneStormDamage", "coldflameStorm", "spike", "impale", "impaled"],
    },
  ],
  conditionLabels: {
    timers: { warnBoneStorm: { enGB: "{spell:69076}", deDE: "{spell:69076}" } },
    counters: { charges: { enGB: "his charges in this {spell:69076}", deDE: "seine Anstürme in diesem {spell:69076}" } },
  },
  counters: { charges: (_world, boss) => stormCharges(boss) },
  intro,
  spawn: (world, at, facing) => spawnMarrowgar(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by, world.run?.start ?? "pull"),
  systems: { ai: [marrowgarAI], effects: [marrowgarHazards] },
  hooks: { died },
  triggers: [
    {
      id: "storm-soon", lead: 5,
      label: { enGB: "The seconds before his {spell:69076} cast, and the cast", deDE: "Die Sekunden vor seinem Wirken von {spell:69076}, und das Wirken" },
      when: { any: [{ casting: "boneStorm" }, { all: [{ not: { aura: "boneStorm" } }, { engaged: true }, { timer: "warnBoneStorm", within: "lead" }] }] },
    },
    { id: "storm-cast", edge: true, label: { enGB: "He casts {spell:69076}", deDE: "Er wirkt {spell:69076}" }, when: { casting: "boneStorm" } },
    {
      id: "storm-first", edge: true,
      label: { enGB: "{spell:69076} is on him and his first charge has not arrived", deDE: "{spell:69076} ist auf ihm, und sein erster Ansturm ist noch nicht angekommen" },
      when: { all: [{ aura: "boneStorm" }, { counter: "charges", below: 1 }] },
    },
    { id: "storm", edge: true, label: { enGB: "{spell:69076} is on him", deDE: "{spell:69076} ist auf ihm" }, when: { aura: "boneStorm" } },
    {
      id: "after-storm", label: { enGB: "The 10 seconds after {spell:69076}", deDE: "Die 10 Sekunden nach {spell:69076}" },
      when: { all: [{ not: { aura: "boneStorm" } }, { ended: "boneStorm", within: 10 }] },
    },
    { id: "spikes", label: { enGB: "A {unit:36619} stands", deDE: "Ein {unit:36619} steht" }, when: { alive: "spike" } },
  ],
  zones,
  // Whom a spike has impaled rides it (npc_bone_spike IsSummonedBy: SPELL_RIDE_VEHICLE 46598, boss_lord_marrowgar.cpp l.432).
  rides: (world) => Object.fromEntries(inWorld(world).filter((u) => u.kind === "spike" && u.alive && world.units[u.ai.impaled as number]?.alive).map((u) => [u.ai.impaled as number, u.id])),
  marks,
  pursuits: (world) => {
    const boss = inWorld(world).find((u) => u.kind === "boss");
    const target = boss ? chargeTarget(boss) : null;
    return boss && target !== null ? [{ key: stormCharges(boss), source: boss.id, target }] : [];
  },
  incapacitating: [MARROWGAR.spells.impaled],
  charms: [],
  targets: [{ unit: "spike", roles: ["healer", "melee", "ranged", "hunter"] }],
  mechanics: {
    "far-spike": {
      rule: "reach", units: ["spike"],
      label: {
        enGB: "A {unit:36619} these slots cannot hit from their spot: they go into range, kill it and go back. The rule wins over the stage.",
        deDE: "Ein {unit:36619}, den diese Gruppen von ihrem Platz aus nicht treffen: Sie gehen in Reichweite, töten ihn und gehen zurück. Die Regel geht vor der Phase.",
      },
    },
  },
  reactions: { disengage: { capability: "disengage", on: "pursuit", label: { enGB: "Disengage out of the charge", deDE: "Rückzug aus dem Ansturm" } } },
  holdBlocked: { aura: "boneStorm" },
  // His starts (the module's Start::Storm / Start::Spikes): 3 s of countdown, then the pull; his script
  // casts Bone Storm or the spikes 5 s after it (script.ts engage). The storm start stands the raid as
  // "storm-soon" has it through its countdown.
  starts: [
    { id: "storm", label: { spell: MARROWGAR.spells.boneStorm }, countdown: 3000, holds: "storm-soon" },
    { id: "spikes", label: { spell: MARROWGAR.spells.boneSpikeGraveyard }, countdown: 3000 },
  ],
};
