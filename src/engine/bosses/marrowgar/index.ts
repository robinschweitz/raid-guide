// Lord Marrowgar's boss module: what the engine reads about him. His fight itself is script.ts.
// The triggers are the module's TriggerHolds (MarrowgarTraining.cpp) as conditions:
// - storm-soon: his Bone Storm cast, or its warning timer within the phase's lead while the storm is
//   not on him (StormInMs);
// - storm-cast, storm-first (no charge has arrived yet), storm: switch at once;
// - after-storm: the 10 s after the storm left him; spikes: a Bone Spike stands.

import type { BossModule } from "../../boss.ts";
import { EVENT_WARN_BONE_STORM, MARROWGAR, engage, marrowgarAI, marrowgarHazards, spawnMarrowgar, stormCharges } from "./script.ts";

export const marrowgar: BossModule = {
  id: "marrowgar",
  room: { facing: MARROWGAR.facing },
  spells: MARROWGAR.spells,
  timers: { warnBoneStorm: EVENT_WARN_BONE_STORM },
  counters: { charges: (_world, boss) => stormCharges(boss) },
  spawn: (world, at, facing) => spawnMarrowgar(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by, world.run?.start ?? "pull"),
  systems: { ai: [marrowgarAI], effects: [marrowgarHazards] },
  triggers: [
    {
      id: "storm-soon", lead: 5,
      when: { any: [{ casting: "boneStorm" }, { all: [{ not: { aura: "boneStorm" } }, { engaged: true }, { timer: "warnBoneStorm", within: "lead" }] }] },
    },
    { id: "storm-cast", edge: true, when: { casting: "boneStorm" } },
    { id: "storm-first", edge: true, when: { all: [{ aura: "boneStorm" }, { counter: "charges", below: 1 }] } },
    { id: "storm", edge: true, when: { aura: "boneStorm" } },
    { id: "after-storm", when: { all: [{ not: { aura: "boneStorm" } }, { ended: "boneStorm", within: 10 }] } },
    { id: "spikes", when: { alive: "spike" } },
  ],
  // The storm start stands the raid as "storm-soon" has it through its countdown.
  starts: [{ id: "storm", holds: "storm-soon" }, { id: "spikes" }],
};
