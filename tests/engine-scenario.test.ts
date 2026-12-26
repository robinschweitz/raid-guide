import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, snapshot, restore } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { dist } from "../src/engine/geometry.ts";
import { MARROWGAR } from "../src/engine/bosses/marrowgar/script.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const playbook: Playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8"));
const spot = { x: playbook.middle[0], y: playbook.middle[1] };
const slotOf = (world: { run?: { slotOf: (string | null)[] } }, id: number) => world.run!.slotOf[id];

test("a pull: a 10 s countdown from his own spawn point, the taunt from just outside 23 yd, and he comes nearer to his spot", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 3, start: "pull", difficulty: "10n", playbook });
  assert.deepEqual(world.units[0]!.pos, MARROWGAR.home);
  run(world, 25000, systems);
  const countdown = eventsOf(world.events, "countdown").map((e) => e.left);
  assert.deepEqual(countdown, [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  const pulled = eventsOf(world.events, "combat").find((e) => e.on)!;
  assert.ok(pulled.t >= 10000 && pulled.t <= 13000, `pulled at ${pulled.t}`);
  const taunt = eventsOf(world.events, "spell").find((e) => e.target === 0 && e.unit !== 0)!;
  assert.equal(slotOf(world, taunt.unit), "mt");
  // His spot is 9.4 yd from his spawn point, and he stops as soon as the tank is in reach (his combat reach is 20 yd): "near his spot", as the
  // playbook's note on the pull says. A placement's holdBoss would bring him onto it.
  assert.ok(dist(world.units[0]!.pos, spot) < dist(MARROWGAR.home, spot) - 2, `${dist(world.units[0]!.pos, spot).toFixed(1)} yd off`);
});

test("a storm start: everyone on the spots of the moment, the off tank takes charge 1 (NH)", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, start: "storm", difficulty: "10n", playbook });
  const ot = world.units.find((u) => slotOf(world, u.id) === "ot")!;
  assert.ok(dist(ot.pos, { x: -390, y: 2179.3 }) < 0.01, "the off tank starts on the right bait spot");
  run(world, 20000, systems);
  const charge = eventsOf(world.events, "move").find((e) => e.unit === 0 && e.speed === 25)!;
  assert.equal(charge.target, ot.id);
  assert.ok(eventsOf(world.events, "stage").some((e) => e.stage === "storm-soon-nh"));
});

test("a heroic storm start: the hunter bait takes charge 1 and leaps out with Disengage", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, start: "storm", difficulty: "10h", playbook });
  run(world, 20000, systems);
  const charge = eventsOf(world.events, "move").find((e) => e.unit === 0 && e.speed === 25)!;
  assert.equal(slotOf(world, charge.target!), "bait1");
  assert.ok(eventsOf(world.events, "spell").some((e) => e.spell === 781 && e.unit === charge.target));
});

test("the stages of a pull come in the module's order without flicker", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 4, start: "pull", difficulty: "10n", playbook });
  run(world, 90000, systems);
  const stages = eventsOf(world.events, "stage").map((e) => e.stage);
  // His Bone Storm cast is a stage of its own (the raid takes its storm spots during the 3 s cast).
  assert.deepEqual(stages.slice(0, 7), ["countdown", "pull", "normal", "storm-soon-nh", "storm-cast-nh", "storm", "normal"]);
});

test("criterion 1: the same seed gives an identical log", () => {
  const a = buildScenario({ profile: "azerothcore", seed: 42, start: "pull", difficulty: "10n", playbook });
  const b = buildScenario({ profile: "azerothcore", seed: 42, start: "pull", difficulty: "10n", playbook });
  run(a.world, 120000, a.systems);
  run(b.world, 120000, b.systems);
  assert.equal(JSON.stringify(a.world.events), JSON.stringify(b.world.events));
});

// Criterion 2 (a 30 s scenario in under 1 s) is measured alone, after the parallel suite: tests/engine-speed.perf.ts.

test("criterion 3: rewinding 10 s replays the same future", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 5, start: "storm", difficulty: "10h", playbook });
  run(world, 20000, systems);
  const snap = snapshot(world);
  run(world, 10000, systems);
  const back = restore(snap);
  run(back, 10000, systems);
  assert.equal(JSON.stringify(back.events), JSON.stringify(world.events));
});

test("in a room with a floor everyone stands on it from the start; in a flat room no one has a height", () => {
  const flat = buildScenario({ profile: "azerothcore", playbook: JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook, seed: 1, start: "pull", difficulty: "10n" });
  assert.ok(flat.world.units.every((u) => u.z === undefined));
  const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  const { world } = buildScenario({ profile: "azerothcore", playbook: book, seed: 1, start: "pull", difficulty: "10n" });
  const her = world.units.find((u) => u.kind === "boss")!;
  assert.ok(Math.abs(her.z! - 51.55) < 0.2, `she stands at ${her.z}`);
  for (const p of world.units.filter((u) => u.kind === "player")) assert.ok(p.z !== undefined && p.z > 45 && p.z < 64, `${p.name} at ${p.z}`);
});
