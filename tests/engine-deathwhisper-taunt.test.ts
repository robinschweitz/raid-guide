// S2c1 Task 13 [Fable, 23 Nov 2026]: heroic Lady Deathwhisper's taunt immunity is her creature_immunities row's (−287: MOD_TAUNT,
// ATTACK_ME), held from her spawn (Creature.cpp l.700); the module's tauntImmune is derived from it, not set by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "../src/engine/world.ts";
import { spawnDeathwhisper } from "../src/engine/bosses/deathwhisper/script.ts";
import { templateTauntImmune } from "../src/engine/spells/data.ts";

test("the row: heroic (38296, 38297) taunt-immune, normal (36855, 38106) not", () => {
  assert.deepEqual((["10n", "25n", "10h", "25h"] as const).map((d) => templateTauntImmune(36855, d)), [false, false, true, true]);
});

test("spawned: heroic Deathwhisper is taunt-immune from her spawn, in phase one; normal is not", () => {
  for (const difficulty of ["10n", "25n", "10h", "25h"] as const) {
    const world = createWorld({ profile: "azerothcore", seed: 1, difficulty });
    world.boss = "deathwhisper";
    const her = spawnDeathwhisper(world);
    assert.equal(her.tauntImmune === true, difficulty.endsWith("h"), difficulty);
  }
});
