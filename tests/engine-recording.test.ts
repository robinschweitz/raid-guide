import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkValue, frameOf, simulate } from "../src/engine/recording.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;

test("a recording keeps a frame every 250 ms with every unit, the stage and the bots' orders", () => {
  const r = simulate({ profile: "azerothcore", playbook, seed: 3, start: "storm", difficulty: "10n", seconds: 20 });
  assert.equal(r.frames.length, 20000 / 250 + 1);
  const last = r.frames.at(-1)!;
  assert.equal(last.t, 20000);
  assert.equal(last.units.filter((u) => u.kind === "player").length, 10);
  assert.ok(last.stage);
  assert.ok(Object.values(last.orders).some((o) => o !== null));
});

test("the same plan and seed give the same recording; the storm start's first charge is the off tank's in 10N", () => {
  const a = simulate({ profile: "azerothcore", playbook, seed: 5, start: "storm", difficulty: "10n", seconds: 30 });
  const b = simulate({ profile: "azerothcore", playbook, seed: 5, start: "storm", difficulty: "10n", seconds: 30 });
  assert.deepEqual(a.summary, b.summary);
  assert.equal((checkValue(a.summary, "charges") as readonly { slot: string | null }[])[0]?.slot, "ot");
});

test("a changed plan changes the result: the off tank's storm spot moved into the stack loses him charge 1", () => {
  const moved = structuredClone(playbook);
  for (const phase of moved.phases) if (phase.places["ot"]) phase.places["ot"] = { mode: "boss", distance: 4.6, angle: 180 };
  const r = simulate({ profile: "azerothcore", playbook: moved, seed: 5, start: "storm", difficulty: "10n", seconds: 30 });
  assert.notEqual((checkValue(r.summary, "charges") as readonly { slot: string | null }[])[0]?.slot, "ot");
});

test("a pull start: everyone starts on their pull-timer spot; the main tank on his pull spot, which a moved entrance moves; his facing stays", () => {
  const moved = structuredClone(playbook);
  moved.entrance = [-340, 2190];
  const run = simulate({ profile: "azerothcore", playbook: moved, seed: 3, start: "pull", difficulty: "10n", seconds: 1 });
  const first = run.frames[0]!;
  // Each one stands on its own pull-timer order from the first frame on (decided 22 Nov 2026).
  for (const u of first.units.filter((u) => u.kind === "player")) {
    const order = run.frames[1]!.orders[u.id]!;
    assert.ok(Math.hypot(u.x - order.x, u.y - order.y) < 0.5, `${u.name} (${u.slot}) at ${u.x}, ${u.y}, order ${order.x}, ${order.y}`);
  }
  // The main tank's pull spot lies on the line from where he stands towards the new entrance (the tanks run in from there, 29 Dec 2026).
  const mt = first.units.find((u) => u.slot === "mt")!;
  const spot = run.frames[1]!.orders[mt.id]!;
  const his = first.units.find((u) => u.kind === "boss")!;
  const towards = Math.atan2(2190 - his.y, -340 - his.x);
  assert.ok(Math.abs(Math.atan2(spot.y - his.y, spot.x - his.x) - towards) < 0.01);
  // He keeps his spawn's facing (acore_world.creature guid 200992, orientation 0).
  assert.equal(first.bossFrame, 0);
});

test("a pull start: a slot with no spot of its own in the pull timer (stay) waits in the rows at the entrance", () => {
  const staying = structuredClone(playbook);
  for (const place of Object.values(staying.phases.find((p) => p.when === "countdown")!.places)) { place.mode = "stay"; delete place.at; }
  const first = simulate({ profile: "azerothcore", playbook: staying, seed: 3, start: "pull", difficulty: "10n", seconds: 1 }).frames[0]!;
  const players = first.units.filter((u) => u.kind === "player");
  const centre = players.reduce((c, u) => ({ x: c.x + u.x / players.length, y: c.y + u.y / players.length }), { x: 0, y: 0 });
  assert.ok(Math.hypot(centre.x + 331, centre.y - 2211.1) < 6, JSON.stringify(centre));
});

test("a run to the end stops a few seconds after his death; without it the run keeps its length", async () => {
  const { END_TAIL } = await import("../src/engine/recording.ts");
  const r = simulate({ profile: "azerothcore", playbook, seed: 7, start: "pull", difficulty: "10n", seconds: 700, toEnd: true, every: 1000 });
  const boss = r.frames[0]!.units.find((u) => u.kind === "boss")!.id;
  const death = r.events.find((e) => e.e === "death" && e.unit === boss);
  assert.ok(death, "he dies within the cap");
  assert.equal(r.summary.over, "boss");
  // Once he is dead no stage holds: the last stage change is to none, after his death, and the frames
  // from then on show none.
  const last = r.summary.stages.at(-1)!;
  assert.equal(last.stage, null);
  assert.ok(last.t >= death.t && last.t <= death.t + 250, `stage ended at ${last.t}, he died at ${death.t}`);
  assert.equal(r.frames.at(-1)!.stage, null);
  assert.ok(r.seconds * 1000 >= death.t + END_TAIL && r.seconds * 1000 < death.t + END_TAIL + 1000, `${r.seconds} s for a death at ${death.t} ms`);
  const fixed = simulate({ profile: "azerothcore", playbook, seed: 7, start: "storm", difficulty: "10n", seconds: 20 });
  assert.equal(fixed.seconds, 20);
  assert.equal(fixed.summary.over, null);
});

test("a frame carries a unit's power only when it has some (her mana, the Fire Mage's, Khaonan's, Durgur's and Stalorent's, Valdris's runic power; no one else of Marrowgar's fight)", () => {
  const book = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  const { world } = buildScenario({ profile: "azerothcore", playbook: book, seed: 1, start: "pull", difficulty: "10n" });
  // The Fire Mage casts through the spell runner (S1c's declared change), which gives it its mana (runner.ts enableCaster).
  const mage = world.units.find((u) => u.cls === "mage")!;
  assert.ok(mage.power !== undefined && mage.power > 0, "the mage has mana");
  // Valdris casts through the runner since S2c1 Task 12: his runic power (0 at the start, its maximum from the sheet) is no mana.
  const valdris = world.units.find((u) => u.name === "Valdris")!;
  // Khaonan heals through the runner since S3c1 Task 11: his mana too.
  const khaonan = world.units.find((u) => u.name === "Khaonan")!;
  assert.ok(khaonan.power !== undefined && khaonan.power > 0, "Khaonan has mana");
  // Durgur tanks through the runner since S6c1 Task 9: his mana too.
  const durgur = world.units.find((u) => u.name === "Durgur")!;
  assert.ok(durgur.power !== undefined && durgur.power > 0, "Durgur has mana");
  // Stalorent heals through the runner since S7c1 Task 13: her mana too.
  const stalorent = world.units.find((u) => u.name === "Stalorent")!;
  assert.ok(stalorent.power !== undefined && stalorent.power > 0, "Stalorent has mana");
  for (const u of frameOf(world).units) {
    if (u.id === mage.id) assert.deepEqual([u.power, u.maxPower, u.powerType], [mage.power, mage.maxPower, "mana"]);
    else if (u.id === khaonan.id) assert.deepEqual([u.power, u.maxPower, u.powerType], [khaonan.power, khaonan.maxPower, "mana"]);
    else if (u.id === durgur.id) assert.deepEqual([u.power, u.maxPower, u.powerType], [durgur.power, durgur.maxPower, "mana"]);
    else if (u.id === stalorent.id) assert.deepEqual([u.power, u.maxPower, u.powerType], [stalorent.power, stalorent.maxPower, "mana"]);
    else if (u.id === valdris.id) assert.deepEqual([u.power, u.maxPower, u.powerType], [valdris.power, valdris.maxPower, "runicPower"]);
    // Since 13 Dec 2026 the bot rotations make Ocnan, Stellena, Kalexand and Yegos runners (and their pets): a unit with a power carries it.
    else if (world.units[u.id]!.power !== undefined) assert.deepEqual([u.power, u.maxPower], [world.units[u.id]!.power, world.units[u.id]!.maxPower], `${u.name}'s power`);
    else assert.ok(!("power" in u) && !("maxPower" in u), `${u.name} carries no power`);
  }
  const boss = world.units.find((u) => u.kind === "boss")!;
  boss.power = 1200; boss.maxPower = 3000;
  const unit = frameOf(world).units.find((u) => u.id === boss.id)!;
  assert.deepEqual([unit.power, unit.maxPower], [1200, 3000]);
});
