// S3c1 Task 2: healTarget, mod-playerbots' PartyMemberToHeal::Calculate (PB Ai/Base/Value/PartyMemberToHeal.cpp l.77–146) inside the pool.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { distance2d, healTarget, HEALTH_TIERS } from "../src/engine/healTarget.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld } from "../src/engine/world.ts";
import { addAura } from "../src/engine/combat.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { boss } from "../src/engine/director.ts";
import type { HealPoolMember, Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";

/** The 10n raid at the pull, every player at full health on Khaonan's spot; `place(name, yd, pct)` moves one along x and hurts it. */
function raid(pool?: HealPoolMember[], bossName = "marrowgar") {
  const book = JSON.parse(readFileSync(`server/playbooks/${bossName}.json`, "utf8")) as Playbook;
  if (pool) book.slots.find((s) => s.id === "healers")!.healPool = pool;
  const { world } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: book, casters: false });
  const players = inWorld(world).filter((u) => u.kind === "player");
  const by = (name: string): Unit => players.find((u) => u.name === name)!;
  const khaonan = by("Khaonan");
  for (const u of players) { u.pos = { ...khaonan.pos }; u.hp = u.maxHp; }
  const place = (name: string, yd: number, pct: number): Unit => {
    const u = by(name);
    u.pos = { x: khaonan.pos.x + yd + u.combatReach + khaonan.combatReach, y: khaonan.pos.y };
    u.hp = Math.round((u.maxHp * pct) / 100);
    return u;
  };
  return { world, khaonan, by, place };
}

test("nobody hurt: no target (MinValueCalculator calc(100), l.45)", () => {
  const { world, khaonan } = raid();
  assert.equal(healTarget(world, khaonan), null);
});

test("the lowest health percent plus distance / 10 wins (l.87–95)", () => {
  const { world, khaonan, place } = raid();
  place("Stellena", 30, 50);  // 50 + 3.0
  const teresa = place("Teresa", 5, 52); // 52 + 0.5
  assert.equal(healTarget(world, khaonan), teresa);
});

test("beyond HealDistance 38.5 yd: health + 30 (PBC l.422)", () => {
  const { world, khaonan, place } = raid();
  place("Stellena", 45, 60);  // 90
  const teresa = place("Teresa", 5, 85); // 85.5
  assert.equal(healTarget(world, khaonan), teresa);
});

test("beyond 77 yd (HealDistance × 2, Check l.144–145): never", () => {
  const { world, khaonan, place } = raid();
  place("Stellena", 80, 10);
  assert.equal(healTarget(world, khaonan), null);
});

test("dead and charmed members are not chosen (l.82, Check l.144)", () => {
  const { world, khaonan, place } = raid(undefined, "deathwhisper");
  const stellena = place("Stellena", 5, 10);
  addAura(world, stellena, bossOf("deathwhisper").charms[0]!, 10000, boss(world)!);
  const teresa = place("Teresa", 5, 50);
  teresa.alive = false;
  const ocnan = place("Ocnan", 5, 70);
  assert.equal(healTarget(world, khaonan), ocnan);
});

test("ties: the first in the raid's order (strict <, l.103)", () => {
  const { world, khaonan, place, by } = raid();
  const ocnan = place("Ocnan", 5, 50);
  place("Teresa", 5, 50);
  assert.ok(ocnan.id < by("Teresa").id);
  assert.equal(healTarget(world, khaonan), ocnan);
});

test("the healer counts himself (the group's loop, l.77–106)", () => {
  const { world, khaonan } = raid();
  khaonan.hp = Math.round(khaonan.maxHp * 0.4);
  assert.equal(healTarget(world, khaonan), khaonan);
});

test("inside the pool only: tanks, the main tank, a group", () => {
  const tanks = raid(["tanks"]);
  tanks.place("Stellena", 5, 10);
  const durgur = tanks.place("Durgur", 5, 80);
  assert.equal(healTarget(tanks.world, tanks.khaonan), durgur);
  const main = raid(["mainTank"]);
  main.place("Durgur", 5, 10);
  const valdris = main.place("Valdris", 5, 90);
  assert.equal(healTarget(main.world, main.khaonan), valdris);
  main.world.run!.mainTank = main.by("Durgur").id;
  assert.equal(healTarget(main.world, main.khaonan), main.by("Durgur"));
  const g2 = raid(["group:2"]);
  g2.place("Valdris", 5, 10);
  const yegos = g2.place("Yegos", 5, 90);
  assert.equal(healTarget(g2.world, g2.khaonan), yegos);
});

test("distance2d: the 2D distance less both combat reaches, at least 0 (O l.1322–1326)", () => {
  const { khaonan, place } = raid();
  assert.ok(Math.abs(distance2d(khaonan, place("Teresa", 12, 50)) - 12) < 1e-4);
  assert.equal(distance2d(khaonan, khaonan), 0);
});

test("the health tiers are mod-playerbots' (PBC l.445–448)", () => {
  assert.deepEqual(HEALTH_TIERS, { critical: 25, low: 45, medium: 65, almostFull: 85 });
});
