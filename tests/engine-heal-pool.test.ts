// S3c1 Task 1: the playbook's healPool on a healer slot (healTarget.ts): its check, its default, the profile it implies, its members.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkHealPools, healPoolOf, healPoolProblem, healProfileOf, inPool, poolOfUnit } from "../src/engine/healTarget.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld } from "../src/engine/world.ts";
import type { HealPoolMember, Playbook } from "../src/engine/playbook.ts";

const book = (): Playbook => JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;

test("a pool is a non-empty list of mainTank, tanks, raid and group:1 to group:5, each once", () => {
  assert.equal(healPoolProblem(["mainTank", "group:2"]), null);
  assert.match(healPoolProblem([])!, /empty/);
  assert.match(healPoolProblem(["group:6"])!, /not boss, mainTank/);
  assert.match(healPoolProblem(["raid", "raid"])!, /twice/);
  assert.match(healPoolProblem("raid")!, /not a list/);
});

test("absent: the whole raid (the spec's declared change from the model's chooser)", () => {
  assert.deepEqual(healPoolOf(undefined), ["raid"]);
  assert.deepEqual(healPoolOf({ id: "healers", who: { role: "healer" } }), ["raid"]);
});

test("the profile: tanks only is tank healing, anything else raid healing (Fable's decision 1)", () => {
  assert.equal(healProfileOf(["mainTank"]), "tank");
  assert.equal(healProfileOf(["mainTank", "tanks"]), "tank");
  assert.equal(healProfileOf(["tanks", "group:2"]), "raid");
  assert.equal(healProfileOf(["raid"]), "raid");
});

test("a pool on a slot that is not a healer slot, or a malformed one, is the playbook's error at the build", () => {
  const b = book();
  b.slots.find((s) => s.id === "melee")!.healPool = ["raid"];
  assert.throws(() => checkHealPools(b), /not a healer slot/);
  const c = book();
  c.slots.find((s) => s.id === "healers")!.healPool = [] as HealPoolMember[];
  assert.throws(() => buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: c }), /empty/);
});

test("the members: mainTank is the run's main tank, tanks every tank, group:N the raid subgroup (Unit.group, five per group)", () => {
  const b = book();
  b.slots.find((s) => s.id === "healers")!.healPool = ["mainTank", "group:2"];
  const { world } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: b, casters: false });
  const players = inWorld(world).filter((u) => u.kind === "player");
  const khaonan = players.find((u) => u.name === "Khaonan")!;
  const pool = poolOfUnit(world, khaonan);
  assert.deepEqual(pool, ["mainTank", "group:2"]);
  const inside = players.filter((u) => inPool(world, u, pool)).map((u) => u.name);
  // The default raid: Valdris, Durgur, Stalorent, Khaonan, Almaamanar in group 1; the main tank is the puller Valdris.
  assert.deepEqual(inside, ["Valdris", "Ocnan", "Teresa", "Naraya", "Kalexand", "Yegos"]);
  const tanks = players.filter((u) => inPool(world, u, ["tanks"])).map((u) => u.name);
  assert.deepEqual(tanks, ["Valdris", "Durgur"]);
});
