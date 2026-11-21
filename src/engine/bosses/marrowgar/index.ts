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

import type { BossModule } from "../../boss.ts";
import texts from "./texts.json" with { type: "json" };
import { inWorld } from "../../world.ts";
import { EVENT_WARN_BONE_STORM, MARROWGAR, chargeTarget, engage, marrowgarAI, marrowgarHazards, spawnMarrowgar, stormCharges } from "./script.ts";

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
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
  },
  // His Berserk at 10 min (l.110, EVENT_ENRAGE 600000; +500 % damage): a fight still going then ends
  // within a minute; the pull start adds its countdown.
  cap: 700,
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
  },
  texts: { names: texts.names, yells: texts.texts },
  spells: MARROWGAR.spells,
  // creature_template 36612 / 36619 / 36672 (npc_coldflame, an invisible trigger) and their
  // creature_template_model displays (31119, 31124).
  units: {
    boss: { entry: 36612, display: 31119, attackable: true, staysDead: true },
    spike: { entry: 36619, display: 31124, attackable: true, staysDead: false },
    coldflame: { entry: 36672, attackable: false, staysDead: false },
  },
  timers: { warnBoneStorm: EVENT_WARN_BONE_STORM },
  counters: { charges: (_world, boss) => stormCharges(boss) },
  spawn: (world, at, facing) => spawnMarrowgar(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by, world.run?.start ?? "pull"),
  systems: { ai: [marrowgarAI], effects: [marrowgarHazards] },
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
  zones: (world) => inWorld(world)
    .filter((u) => u.kind === "coldflame" && u.alive && u.ai["patch"])
    .map((u) => ({ id: u.id, pos: u.pos, facing: u.facing, radius: 3, spell: MARROWGAR.spells.coldflameDamage })),
  pursuits: (world) => {
    const boss = inWorld(world).find((u) => u.kind === "boss");
    const target = boss ? chargeTarget(boss) : null;
    return boss && target !== null ? [{ key: stormCharges(boss), source: boss.id, target }] : [];
  },
  incapacitating: [MARROWGAR.spells.impaled],
  targets: [{ unit: "spike", roles: ["healer", "melee", "ranged", "hunter"] }],
  mechanics: {
    "far-spike": {
      rule: "reach", unit: "spike",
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
