// A boss's pace: a slow he is immune to does not slow him, though the spell's damage lands (movement.ts pace; the application's effect mask).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { pace } from "../src/engine/movement.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";

const MIND_FLAY = 48156;

for (const boss of ["marrowgar", "saurfang", "dummy"]) test(`${boss}: under the shadow priest's Mind Flay he ${boss === "dummy" ? "is slowed to half (no snare immunity)" : "keeps his pace (creature_immunities: MECHANIC_SNARE)"}`, () => {
  const playbook = JSON.parse(readFileSync(new URL(`../server/playbooks/${boss}.json`, import.meta.url), "utf8")) as Playbook;
  if (boss === "dummy") playbook.raid = [{ name: "Orsolde", cls: "priest", role: "ranged" }, { name: "Valdris", cls: "deathknight", role: "tank" }];
  const { world, systems } = buildScenario({ profile: "rising-gods", seed: 7, difficulty: boss === "dummy" ? "10n" : "25n", start: "pull", playbook });
  const his = world.units.find((u) => u.kind === "boss" || boss === "dummy")!;
  const paces: number[] = [];
  while (world.time < 60000 && paces.length < 8) {
    run(world, 250, systems);
    if (his.auras.some((a) => a.spell === MIND_FLAY)) paces.push(pace(his));
  }
  assert.ok(paces.length >= 8, `${paces.length} moments under Mind Flay`);
  assert.deepEqual([...new Set(paces)], [boss === "dummy" ? 0.5 : 1]);
});
