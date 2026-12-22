// S2c1 Task 12 [Fable, 24 Nov 2026]: a runner tank's taunt-back, mod-playerbots' "lose aggro" → "dark command"
// (PB Ai/Class/Dk/Strategy/BloodDKStrategy.cpp l.132–138; LoseAggroTrigger GenericTriggers.cpp l.109–115; HasAggroValue
// AttackerCountValues.cpp l.13–32), cast through the runner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, inWorld } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { losesAggro } from "../src/engine/bots.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";

const DARK_COMMAND = 56222;
const blood = loadRotation(JSON.parse(readFileSync("tests/golden/server/rotations/blood-dk.json", "utf8")));
const rotations = { ...ROTATIONS, "deathknight:tank": blood };

function scenario(boss: string, withValdris = true) {
  const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
  // Without his rotation Valdris fights by MODELS (casters.ts: a spec without a rotation is not enabled).
  const s = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook, rotations: withValdris ? rotations : { "mage:ranged": ROTATIONS["mage:ranged"]! } });
  const units = inWorld(s.world);
  const valdris = units.find((u) => u.name === "Valdris")!;
  const other = units.find((u) => u.kind === "player" && u.role === "tank" && u !== valdris)!;
  const dps = units.find((u) => u.kind === "player" && u.role !== "tank" && u.role !== "healer")!;
  return { ...s, valdris, other, dps, boss: units.find((u) => u.kind === "boss")! };
}

test("losesAggro is !HasAggroValue: no victim, the bot, or (not the main tank) any tank holds aggro", () => {
  const { world, valdris, other, dps, boss } = scenario("saurfang");
  const run = world.run!;
  run.mainTank = valdris.id;
  boss.target = null;
  assert.equal(losesAggro(world, run, valdris, boss), false, "no victim (Bone Storm): nothing fires");
  boss.target = valdris.id;
  assert.equal(losesAggro(world, run, valdris, boss), false, "the victim is the bot");
  boss.target = other.id;
  assert.equal(losesAggro(world, run, valdris, boss), true, "the explicit main tank: only himself counts");
  assert.equal(losesAggro(world, run, other, boss), false, "not the main tank: the victim is the other tank");
  boss.target = dps.id;
  assert.equal(losesAggro(world, run, valdris, boss), true, "a damage dealer");
  assert.equal(losesAggro(world, run, other, boss), true, "a damage dealer, for the off tank too");
  assert.equal(losesAggro(world, run, valdris, dps), false, "a player target: no threat list, never (GenericTriggers.cpp l.112–113)");
});

test("Marrowgar 10n: a damage dealer above Valdris's threat; Valdris casts Dark Command through the runner and takes him back", () => {
  const { world, systems, valdris, boss } = scenario("marrowgar");
  run(world, 20000, systems);
  // His Dark Command ready, and Marrowgar on him (an earlier taunt-back of the run may still cool down: since S2c2's off-GCD
  // decisions seed 1 has one at 16.75 s).
  while ((casterState(valdris)!.cooldowns[DARK_COMMAND] ?? 0) > world.time || boss.target !== valdris.id) run(world, 50, systems);
  assert.equal(boss.target, valdris.id);
  // A damage dealer that keeps his threat: the fire mage's Mirror Image (55342, since d7332c3 in his rotation) holds MOD_TOTAL_THREAT
  // −90,000,000 while it lasts (combat.ts threatValue), and since 20 Dec 2026 the hunter, rogue, warlock, priest, druid and paladin drop
  // theirs over the hold (threatDrops.ts: the hunter's Feign Death 5384 here), each before Valdris would taunt.
  const keeps = (u: Unit) => !["mage", "hunter", "rogue", "warlock", "priest", "druid", "paladin"].includes(u.cls ?? "");
  const dps = inWorld(world).find((u) => u.kind === "player" && u.role !== "tank" && u.role !== "healer" && keeps(u))!;
  assert.ok(dps, "a warrior, death knight or shaman dealing damage");
  boss.threat[dps.id] = (boss.threat[valdris.id] ?? 0) * 2;
  const from = world.events.length;
  run(world, 3000, systems);
  const casts = eventsOf(world.events.slice(from), "spell").filter((e) => e.unit === valdris.id && e.spell === DARK_COMMAND);
  assert.equal(casts.length, 1, "one Dark Command (its 8 s cooldown)");
  assert.equal(casts[0]!.target, boss.id);
  assert.ok((casterState(valdris)!.cooldowns[DARK_COMMAND] ?? 0) > world.time, "its cooldown is the runner's");
  // Since S6c1 Task 9 Durgur is a runner off tank with the same taunt-back (TankPaladinStrategy's "lose aggro" → Hand of Reckoning,
  // l.115–122; losesAggro counts a damage dealer for the off tank too): both taunt in the same ms, and the later in unit order
  // (Durgur's) holds Marrowgar. The boss is back on a tank.
  const durgur = world.units.find((u) => u.name === "Durgur")!;
  assert.ok(eventsOf(world.events.slice(from), "spell").some((e) => e.unit === durgur.id && e.spell === 62124), "Durgur's Hand of Reckoning too");
  assert.ok(boss.target === valdris.id || boss.target === durgur.id, "the taunts landed: Marrowgar is back on a tank");
});

test("an immune target (the module's tauntImmune): no Dark Command is asked", () => {
  const { world, systems, valdris, dps, boss } = scenario("marrowgar");
  run(world, 20000, systems);
  boss.tauntImmune = true;
  boss.threat[dps.id] = (boss.threat[valdris.id] ?? 0) * 2;
  const from = world.events.length;
  run(world, 3000, systems);
  assert.equal(eventsOf(world.events.slice(from), "spell").filter((e) => e.unit === valdris.id && e.spell === DARK_COMMAND).length, 0);
});

test("a model tank does not taunt back (the old model path is unchanged)", () => {
  const { world, systems, valdris, dps, boss } = scenario("marrowgar", false);
  assert.equal(casterState(valdris), undefined);
  run(world, 20000, systems);
  boss.threat[dps.id] = (boss.threat[valdris.id] ?? 0) * 2;
  const from = world.events.length;
  run(world, 3000, systems);
  assert.equal(eventsOf(world.events.slice(from), "spell").filter((e) => e.unit === valdris.id && e.spell === DARK_COMMAND).length, 0);
});
