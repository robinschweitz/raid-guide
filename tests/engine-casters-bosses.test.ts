// S1c Task 7: the Fire Mage bot in the boss fights: its targets, its stops, the other bots and the human unchanged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { aimOf } from "../src/engine/casters.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { charmRowOf } from "../src/engine/spells/data.ts";
import { goldenPlaybook } from "../tools/golden.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";
import { REFERENCE_ROTATIONS } from "./reference-rotations.ts";
import { specKeyOf } from "../src/engine/character/specs.ts";

const book = (boss: string): Playbook => JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
const mageOf = (world: World) => world.units.find((u) => u.cls === "mage" && u.role === "ranged")!;

test("every unit a ranged bot can be sent to is one the raid fights (unitDef attackable), in all three modules", () => {
  for (const [boss, playbook] of [["marrowgar", book("marrowgar")], ["deathwhisper", book("deathwhisper")], ["saurfang", book("saurfang")], ["marrowgar", goldenPlaybook()]] as const) {
    const module = bossOf(boss);
    const kinds = new Set(["boss", ...module.targets.map((t) => t.unit), ...(playbook.targets ?? []).map((t) => t.unit)]);
    for (const kind of kinds) assert.equal(module.units[kind]?.attackable, true, `${boss}: ${kind}`);
  }
});

test("with casters false nobody casts through the runner", () => {
  const { world } = buildScenario({ profile: "azerothcore", playbook: book("marrowgar"), seed: 1, start: "pull", difficulty: "10n", casters: false });
  assert.ok(world.units.every((u) => !casterState(u)));
});

test("with casters, the Fire Mage casts through the runner at the kill order's target, Valdris, Khaonan, Durgur and Stalorent too (S2c1 Task 12, S3c1 Task 11, S6c1 Task 9, S7c1 Task 13), the others keep their models", () => {
  // The five reference rotations (tests/reference-rotations.ts): the test is about them; the bots of 13 Dec 2026 have their own tests.
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book("marrowgar"), seed: 1, start: "pull", difficulty: "10n", casters: true, rotations: REFERENCE_ROTATIONS });
  const mage = mageOf(world);
  assert.ok(casterState(mage) && mage.ai.rotation, "the mage is enabled");
  const valdris = world.units.find((u) => u.name === "Valdris")!;
  assert.ok(casterState(valdris) && valdris.ai.rotation, "Valdris is enabled (deathknight:tank, blood-dk.json)");
  const khaonan = world.units.find((u) => u.name === "Khaonan")!;
  assert.ok(casterState(khaonan) && khaonan.ai.rotation, "Khaonan is enabled (druid:healer, resto-druid.json)");
  const durgur = world.units.find((u) => u.name === "Durgur")!;
  assert.ok(casterState(durgur) && durgur.ai.rotation, "Durgur is enabled (paladin:tank, prot-paladin.json)");
  const stalorent = world.units.find((u) => u.name === "Stalorent")!;
  assert.ok(casterState(stalorent) && stalorent.ai.rotation, "Stalorent is enabled (priest:healer, disc-priest.json, S7c1)");
  assert.ok(world.units.filter((u) => u.kind === "player" && u !== mage && u !== valdris && u !== khaonan && u !== durgur && u !== stalorent).every((u) => !casterState(u)), "nobody else is");
  run(world, 40_000, systems);
  const mine = eventsOf(world.events, "damage").filter((e) => e.source === mage.id);
  assert.ok(mine.length > 0 && mine.every((e) => e.spell !== 0), "the mage's damage is its spells', never the model's");
  assert.ok(eventsOf(world.events, "damage").some((e) => e.source !== mage.id && world.units[e.source]?.role === "ranged" && e.spell === 0), "the other ranged keep MODELS");
  assert.ok(eventsOf(world.events, "decision").some((e) => e.unit === mage.id && e.spell !== undefined));
  const aim = aimOf(mage);
  if ("target" in aim) assert.ok(world.units[aim.target]!.alive);
});

test("the human's character casts through the runner with its kit but no rotation: never decided for (S2c2 Task 4)", () => {
  const { world } = buildScenario({ profile: "azerothcore", playbook: book("deathwhisper"), seed: 1, start: "pull", difficulty: "10n", casters: true, controlled: "ranged" });
  const mage = mageOf(world);
  assert.equal(mage.ai.controlled, true, "the ranged slot's first member is the mage (DEFAULT_RAID)");
  assert.ok(casterState(mage));
  assert.equal(mage.ai.rotation, undefined);
});

/** Runs until the mage has a cast with a cast time under way (at most 60 s). */
function untilCasting(world: World, systems: Parameters<typeof step>[1]) {
  const mage = mageOf(world);
  for (let i = 0; i < 1200; i++) {
    step(world, systems);
    const casting = casterState(mage)!.casting;
    if (casting && !casting.channel) return mage;
  }
  throw new Error("the mage never cast with a cast time in 60 s");
}

// Since charmed runners Task 12 the charm's start (charmAi.ts's aura listener) stops the cast once, and the charm AI then casts his table's
// spells (tests/engine-charm-run.test.ts); his rotation stays held.
test("charmed: the cast under way stops and the caster holds (Unit::SetCharmedBy → CastStop)", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book("deathwhisper"), seed: 1, start: "pull", difficulty: "10n", casters: true });
  const mage = untilCasting(world, systems);
  const her = world.units.find((u) => u.kind === "boss")!;
  applyDominateMind(world, her, mage);
  assert.equal(casterState(mage)!.casting, null);
  step(world, systems);
  assert.deepEqual(aimOf(mage), { hold: "charmed" });
  const from = world.events.length;
  run(world, 2000, systems);
  const table = new Set(Object.values(charmRowOf(specKeyOf(mage)).slots).filter(Boolean));
  for (const e of eventsOf(world.events.slice(from), "cast").filter((x) => x.unit === mage.id)) assert.ok(table.has(e.spell), `a charmed caster began ${e.spell}, not of his charm table`);
  assert.deepEqual(eventsOf(world.events.slice(from), "decision").filter((x) => x.unit === mage.id && x.spell !== undefined), [], "no rotation decision");
});

test("impaled: the cast under way stops and the caster holds", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book("marrowgar"), seed: 1, start: "pull", difficulty: "10n", casters: true });
  const mage = untilCasting(world, systems);
  const him = world.units.find((u) => u.kind === "boss")!;
  mage.auras.push({ spell: bossOf("marrowgar").incapacitating[0]!, until: world.time + 10_000, source: him.id });
  step(world, systems);
  assert.equal(casterState(mage)!.casting, null);
  assert.deepEqual(aimOf(mage), { hold: "incapacitated" });
});
