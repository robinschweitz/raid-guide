// 22 Dec 2026: which add a tank turns to (bots.ts tankTarget; mod-playerbots' FindTankTargetSmartStrategy, PB Ai/Base/Value/TankTargetValue.cpp
// l.52–108): one no tank holds first, the nearest; then of his own in his melee reach the one with his lowest threat.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { tankTarget } from "../src/engine/bots.ts";
import type { Unit } from "../src/engine/types.ts";

/** Lady Deathwhisper's first wave stands; its adds are placed by the test. */
function wave() {
  const playbook = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8"));
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, difficulty: "25h", start: "pull", playbook });
  while (world.combatStart === null) run(world, 50, systems);
  run(world, 8000, systems);
  const adds = inWorld(world).filter((u) => u.alive && (u.kind === "fanatic" || u.kind === "adherent")).slice(0, 3);
  assert.equal(adds.length, 3);
  const players = inWorld(world).filter((u) => u.kind === "player");
  const [main, off] = players.filter((u) => u.role === "tank") as [Unit, Unit];
  const healer = players.find((u) => u.role === "healer")!;
  /** The add at `yards` from the main tank, on `victim`, with `threat` of the main tank's. */
  const place = (add: Unit, yards: number, victim: Unit | null, threat: number) => {
    add.pos = { x: main.pos.x + yards, y: main.pos.y };
    if (main.z !== undefined) add.z = main.z;
    add.target = victim?.id ?? null;
    add.threat[main.id] = threat;
  };
  return { world, adds: adds as [Unit, Unit, Unit], main, off, healer, place };
}

test("a loose add before his own, the one in melee reach before a farther one", () => {
  const { world, adds, main, healer, place } = wave();
  const [a, b, c] = adds;
  place(a, 2, main, 10); place(b, 15, healer, 0); place(c, 3, healer, 0);
  assert.equal(tankTarget(world, main, adds), c);
  place(c, 3, main, 50);
  assert.equal(tankTarget(world, main, adds), b, "15 yd away: he turns to it with his spells of range");
  place(b, 40, healer, 0);
  assert.equal(tankTarget(world, main, adds), a, "past 20 yd it is not his: his own with the lowest threat");
});

test("of his own the one with his lowest threat; another tank's add and one without a victim are not his", () => {
  const { world, adds, main, off, place } = wave();
  const [a, b, c] = adds;
  place(a, 2, main, 900); place(b, 3, main, 300); place(c, 1, off, 0);
  assert.equal(tankTarget(world, main, adds), b);
  place(b, 3, main, 1200);
  assert.equal(tankTarget(world, main, adds), a);
  place(a, 2, off, 900); place(b, 3, null, 0);
  assert.equal(tankTarget(world, main, adds), undefined);
});
