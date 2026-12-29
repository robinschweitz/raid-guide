// How a fight begins (29 Dec 2026, the owner): where the raid pulls the boss itself, both tanks wait outside his aggro range and run in together; he
// goes for the main tank as he comes into it, at the end of the pull timer. Where an event begins the fight, they stand ready as before.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { aggroRange } from "../src/engine/combat.ts";
import { dist } from "../src/engine/geometry.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import type { Unit } from "../src/engine/types.ts";
import { run } from "../src/engine/world.ts";

const book = (boss: string): Playbook => JSON.parse(readFileSync(new URL(`../server/playbooks/${boss}.json`, import.meta.url), "utf8")) as Playbook;
const PULLED = ["marrowgar", "deathwhisper", "festergut", "rotface", "putricide", "council", "lanathel", "halion"];

for (const boss of PULLED) for (const difficulty of ["10n", "25h"] as const) test(`${boss} ${difficulty}: the tanks wait outside his aggro range, run in, and he is pulled at 0 by the main tank in it`, () => {
  const { world, systems } = buildScenario({ profile: "rising-gods", seed: 5, difficulty, start: "pull", playbook: book(boss) });
  const his = world.units.find((u) => u.kind === "boss")!, state = world.run!, end = state.countdownEnd;
  const mt = world.units[state.puller!]!;
  // Putricide's off tank stands by the table he runs to.
  const tanks = world.units.filter((u) => u.role === "tank" && (boss !== "putricide" || u === mt));
  const past = (u: Unit) => dist(u.pos, his.pos) - aggroRange(his, u);
  while (world.time < end - 2000) {
    for (const u of tanks) assert.ok(past(u) >= 4, `${u.name} waits ${past(u).toFixed(1)} yd outside at ${world.time}`);
    run(world, 250, systems);
  }
  const from = tanks.map(past);
  while (world.combatStart === null && world.time < end + 3000) run(world, 50, systems);
  assert.ok(world.combatStart! - end <= 100, `pulled ${world.combatStart! - end} ms after the timer`);
  assert.ok(past(mt) <= 0.5 && past(mt) > -4, `he is ${past(mt).toFixed(1)} yd past the edge`);
  tanks.forEach((u, i) => assert.ok(past(u) < from[i]! - 3, `${u.name} ran in too`));
});

test("the player who tanks pulls as he runs in, also a second before the timer is up", () => {
  const { world, systems } = buildScenario({ profile: "rising-gods", seed: 5, difficulty: "10n", start: "pull", playbook: book("festergut"), controlled: "mt" });
  const his = world.units.find((u) => u.kind === "boss")!, me = world.units.find((u) => u.ai.controlled)!, end = world.run!.countdownEnd;
  run(world, end - 1000 - world.time, systems);
  assert.equal(world.combatStart, null);
  me.pos = { x: his.pos.x, y: his.pos.y - aggroRange(his, me) + 1 };
  run(world, 300, systems);
  assert.ok(world.combatStart !== null && world.combatStart < end, `pulled at ${world.combatStart}, the timer ends at ${end}`);
});

test("where an event begins the fight the tank stands ready: the Lich King as before", () => {
  const place = book("lichking").phases.find((p) => p.when === "countdown")!.places["mt"]!;
  assert.deepEqual([place.mode, place.distance], ["pull", undefined]);
});
