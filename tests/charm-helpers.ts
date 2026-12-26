// A world with a charm for the charmed-runners tests: Marrowgar 10N from the frozen golden playbook, 20 s into the fight, with the
// module's charms set to Dominate Mind for the test's duration (the stand-in test's pattern, tests/engine-charmed-stand-in.test.ts).
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";
import { REFERENCE_ROTATIONS } from "./reference-rotations.ts";

export const DOMINATE_MIND = 71289, SCALE_AURA = 73261;

export function charmWorld(seed = 1, seconds = 20_000) {
  const playbook = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
  // The golden raid's bots: the reference rotations (tests/reference-rotations.ts), as the golden playbook is frozen.
  const { world, systems } = buildScenario({ profile: "azerothcore", seed, start: "pull", difficulty: "10n", playbook, rotations: REFERENCE_ROTATIONS });
  // These tests are about the charms, not the pull: he waits on his place in the plan, where the raid fights him (at the pull he stands at his
  // spawn point since 26 Dec 2026, which moves every draw after it).
  world.units[0]!.pos = { x: playbook.middle[0], y: playbook.middle[1] };
  run(world, seconds, systems);
  const unit = (name: string): Unit => { const u = inWorld(world).find((x) => x.name === name); if (!u) throw new Error(`no ${name}`); return u; };
  const boss = inWorld(world).find((u) => u.kind === "boss")!;
  return { world, systems, unit, boss };
}

/** Runs `body` with Marrowgar's module charming by Dominate Mind (restored after, also on a throw). */
export function withCharms<T>(body: () => T): T {
  const module = bossOf("marrowgar") as { charms: readonly number[] };
  const before = module.charms;
  module.charms = [DOMINATE_MIND];
  try { return body(); } finally { module.charms = before; }
}

export const holds = (u: Unit, spell: number): boolean => u.auras.some((a) => a.spell === spell);
export type { World, Unit };
