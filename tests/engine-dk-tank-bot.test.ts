// S2c1 Task 11: a runner tank in a fight: its swing at its aim, its taunts as Dark Command requests through the runner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, inWorld } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { addAura } from "../src/engine/combat.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";
import type { System } from "../src/engine/world.ts";

const DARK_COMMAND = 56222, AUTO_ATTACK = 6603;
const blood = loadRotation(JSON.parse(readFileSync("tests/golden/server/rotations/blood-dk.json", "utf8")));
const rotations = { ...ROTATIONS, "deathknight:tank": blood };
const book = (boss: string) => JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;

/**
 * The scenario with the blood rotation. Valdris keeps his whole sheet: the Runestrike relic 71228's Precognition 71229 (MOD_RATING
 * of the dodge rating, held in the fight) reaches the creature table through spells/avoidance.ts since S2c1 Task 12.
 */
function scenario(boss: string) {
  const s = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: book(boss), rotations });
  const valdris = inWorld(s.world).find((u) => u.name === "Valdris")!;
  return { ...s, valdris, boss: inWorld(s.world).find((u) => u.kind === "boss")! };
}

/** Runs step by step for `ms`, calling `each` after every step. */
function runWatching(world: World, systems: readonly System[], ms: number, each: () => void): void {
  const end = world.time + ms;
  while (world.time < end) { run(world, world.step, systems); each(); }
}

test("Marrowgar 10n pull: Valdris swings at him through the runner (Auto Attack 6603 events from Valdris)", () => {
  const { world, systems, valdris, boss: marrowgar } = scenario("marrowgar");
  assert.ok(casterState(valdris));
  run(world, 30000, systems);
  const swings = eventsOf(world.events, "damage").filter((e) => e.source === valdris.id && e.spell === AUTO_ATTACK);
  const misses = eventsOf(world.events, "miss").filter((e) => e.source === valdris.id && e.spell === AUTO_ATTACK);
  assert.ok(swings.length + misses.length >= 4, `${swings.length} swings, ${misses.length} misses`);
  assert.equal(casterState(valdris)!.melee.target, marrowgar.id);
});

test("Saurfang 10n: the rune swap's taunt is Dark Command cast by the runner (its cooldown set, no model taunt)", () => {
  const { world, systems, valdris, boss: saurfang } = scenario("saurfang");
  let cooled = false;
  runWatching(world, systems, 120000, () => { if ((casterState(valdris)!.cooldowns[DARK_COMMAND] ?? 0) > world.time) cooled = true; });
  const casts = eventsOf(world.events, "spell").filter((e) => e.unit === valdris.id && e.spell === DARK_COMMAND);
  assert.ok(casts.some((e) => e.target === saurfang.id), `a Dark Command from Valdris at Saurfang (targets ${casts.map((e) => e.target).join(", ")})`);
  assert.ok(cooled, "its cooldown set by the runner");
  // The model's taunt kept an 8 s tauntReady; the runner's does not.
  assert.equal(valdris.ai.tauntReady, undefined);
});

test("charmed: the swing stops (Unit::SetCharmedBy's AttackStop, U l.14346); the charm gone, it attacks again", () => {
  const { world, systems, valdris, boss: marrowgar } = scenario("marrowgar");
  run(world, 15000, systems);
  assert.equal(casterState(valdris)!.melee.target, marrowgar.id);
  // A charm of the module's list on him (bots.ts charmed): Marrowgar's module has none, so the test lends him one.
  const module = bossOf("marrowgar") as { charms: readonly number[] };
  const charms = module.charms;
  module.charms = [71289];
  try {
    // Dominate Mind as the runner aura Deathwhisper's script applies (charmed runners Task 1: its record's 12 s; a module aura without
    // `since` would hold its physical +200 % unfolded, which melee.ts checkHeldMeleeStats refuses).
    applyDominateMind(world, marrowgar, valdris);
    run(world, world.step, systems);
    assert.equal(casterState(valdris)!.melee.target, null);
    run(world, 12_000, systems);
  } finally { module.charms = charms; }
  run(world, 3000, systems);
  assert.equal(casterState(valdris)!.melee.target, marrowgar.id);
});

test("incapacitated (Impaled, a vehicle passenger): the swing goes on (_EnterVehicle has no AttackStop, U l.15338–15350)", () => {
  const { world, systems, valdris, boss: marrowgar } = scenario("marrowgar");
  run(world, 15000, systems);
  const impaled = bossOf("marrowgar").incapacitating[0]!;
  addAura(world, valdris, impaled, 2000, marrowgar);
  run(world, world.step, systems);
  assert.equal(casterState(valdris)!.melee.target, marrowgar.id);
});

test("out of the fight (the boss dead), the swing stops", () => {
  const { world, systems, valdris } = scenario("marrowgar");
  run(world, 15000, systems);
  world.combatStart = null;
  run(world, world.step, systems);
  assert.equal(casterState(valdris)!.melee.target, null);
});
