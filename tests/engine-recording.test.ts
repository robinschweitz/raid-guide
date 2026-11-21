import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkValue, frameOf, simulate } from "../src/engine/recording.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;

test("a recording keeps a frame every 250 ms with every unit, the stage and the bots' orders", () => {
  const r = simulate({ playbook, seed: 3, start: "storm", difficulty: "10n", seconds: 20 });
  assert.equal(r.frames.length, 20000 / 250 + 1);
  const last = r.frames.at(-1)!;
  assert.equal(last.t, 20000);
  assert.equal(last.units.filter((u) => u.kind === "player").length, 10);
  assert.ok(last.stage);
  assert.ok(Object.values(last.orders).some((o) => o !== null));
});

test("the same plan and seed give the same recording; the storm start's first charge is the off tank's in 10N", () => {
  const a = simulate({ playbook, seed: 5, start: "storm", difficulty: "10n", seconds: 30 });
  const b = simulate({ playbook, seed: 5, start: "storm", difficulty: "10n", seconds: 30 });
  assert.deepEqual(a.summary, b.summary);
  assert.equal((checkValue(a.summary, "charges") as readonly { slot: string | null }[])[0]?.slot, "ot");
});

test("a changed plan changes the result: the off tank's storm spot moved into the stack loses him charge 1", () => {
  const moved = structuredClone(playbook);
  for (const phase of moved.phases) if (phase.places["ot"]) phase.places["ot"] = { mode: "boss", distance: 4.6, angle: 180 };
  const r = simulate({ playbook: moved, seed: 5, start: "storm", difficulty: "10n", seconds: 30 });
  assert.notEqual((checkValue(r.summary, "charges") as readonly { slot: string | null }[])[0]?.slot, "ot");
});

test("a moved entrance moves where the raid waits and the pull spot, but not his facing", () => {
  const moved = structuredClone(playbook);
  moved.entrance = [-340, 2190];
  const before = simulate({ playbook, seed: 3, start: "pull", difficulty: "10n", seconds: 1 }).frames[0]!;
  const run = simulate({ playbook: moved, seed: 3, start: "pull", difficulty: "10n", seconds: 1 });
  const after = run.frames[0]!;
  const players = (f: typeof before) => f.units.filter((u) => u.kind === "player");
  const centre = (f: typeof before) => players(f).reduce((c, u) => ({ x: c.x + u.x / 10, y: c.y + u.y / 10 }), { x: 0, y: 0 });
  // The rows stand behind the entrance, on the side away from him.
  assert.ok(Math.hypot(centre(after).x + 340, centre(after).y - 2190) < 6, JSON.stringify(centre(after)));
  assert.ok(Math.hypot(centre(before).x + 331, centre(before).y - 2211.1) < 6, JSON.stringify(centre(before)));
  // The main tank's pull spot lies on the line from his spot towards the new entrance.
  const mt = after.units.find((u) => u.slot === "mt")!;
  const spot = run.frames[1]!.orders[mt.id]!;
  const towards = Math.atan2(2190 - moved.middle[1], -340 - moved.middle[0]);
  assert.ok(Math.abs(Math.atan2(spot.y - moved.middle[1], spot.x - moved.middle[0]) - towards) < 0.01);
  // He keeps his spawn's facing (acore_world.creature guid 200992, orientation 0).
  assert.equal(after.bossFrame, 0);
});

test("a run to the end stops a few seconds after his death; without it the run keeps its length", async () => {
  const { END_TAIL } = await import("../src/engine/recording.ts");
  const r = simulate({ playbook, seed: 7, start: "pull", difficulty: "10n", seconds: 700, toEnd: true, every: 1000 });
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
  const fixed = simulate({ playbook, seed: 7, start: "storm", difficulty: "10n", seconds: 20 });
  assert.equal(fixed.seconds, 20);
  assert.equal(fixed.summary.over, null);
});

test("a frame carries a unit's power only when it has some (her mana; no one of Marrowgar's fight)", () => {
  const book = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  const { world } = buildScenario({ playbook: book, seed: 1, start: "pull", difficulty: "10n" });
  assert.ok(frameOf(world).units.every((u) => !("power" in u) && !("maxPower" in u)));
  const boss = world.units.find((u) => u.kind === "boss")!;
  boss.power = 1200; boss.maxPower = 3000;
  const unit = frameOf(world).units.find((u) => u.id === boss.id)!;
  assert.deepEqual([unit.power, unit.maxPower], [1200, 3000]);
});
