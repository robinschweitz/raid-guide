// S1c Task 6: the caster's decider (casters.ts): holds, the threat share, the decision event, replay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, restore, run, snapshot } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { casterDecider, setAim } from "../src/engine/casters.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { lab } from "./spell-helpers.ts";

function rotationLab(opts: { distance?: number; seed?: number } = {}) {
  const l = lab(casterDecider, opts);
  l.mage.ai.rotation = structuredClone(ROTATIONS["mage:ranged"]!);
  setAim(l.mage, { target: l.dummy.id });
  return l;
}
const decisions = (world: { events: Parameters<typeof eventsOf>[0] }, unit: number) => eventsOf(world.events, "decision").filter((e) => e.unit === unit);

test("a hold casts nothing and is noted once", () => {
  const { world, mage, systems } = rotationLab();
  setAim(mage, { hold: "fight" });
  run(world, 5000, systems);
  assert.equal(casterState(mage)!.log.length, 0);
  assert.deepEqual(decisions(world, mage.id).map((d) => [d.entry, d.hold, d.above]), [[null, "fight", []]]);
});

test("the first decision: Living Bomb at 0 ms, its trace above it, at the cast's exact ms", () => {
  const { world, mage, dummy, systems } = rotationLab();
  run(world, 100, systems);
  const first = decisions(world, mage.id)[0]!;
  assert.deepEqual([first.at, first.entry, first.spell, first.target], [0, "living-bomb", 55360, dummy.id]);
  // Flamestrike's entry (be31a7b) and Blizzard's (22 Dec 2026) wait for 3 enemies near the target: the dummy stands alone (0).
  assert.deepEqual(first.above, [{ entry: "hot-streak", cond: 0, value: false }, { entry: "flamestrike-aoe", cond: 0, value: 0 },
    { entry: "blizzard-aoe", cond: 0, value: 0 }]);
  assert.equal(casterState(mage)!.log[0]!.launched, first.at);
});

test("every cast has its decision, and only casts do while nothing blocks", () => {
  const { world, mage, systems } = rotationLab();
  run(world, 30_000, systems);
  const cast = decisions(world, mage.id).filter((d) => d.spell !== undefined);
  // The log holds landed casts (cast.ts land: a missile is logged as it lands); a cast still under way at the window's end has its decision
  // but no launch yet, a missile still in flight its launch but no landing.
  const state = casterState(mage)!;
  assert.equal(cast.length, state.log.length + state.missiles.length + (state.casting ? 1 : 0));
  assert.ok(decisions(world, mage.id).every((d) => d.spell !== undefined), "a free caster at a dummy never waits");
});

test("waiting is noted once: moving, out of Fire Blast's range, after the instant Living Bomb and Mirror Image", () => {
  const { world, mage, systems } = rotationLab();
  mage.move = { kind: "point", to: { x: -50, y: 0 }, speed: 7, id: 1 };
  run(world, 3000, systems);
  const all = decisions(world, mage.id);
  assert.deepEqual(all.map((d) => d.entry), ["living-bomb", "mirror-image", null]);
  assert.deepEqual(all[2]!.above.slice(-2), [{ entry: "fireball", refused: "moving" }, { entry: "fire-blast-moving", refused: "range" }]);
});

test("threat above 90 % of the holding tank's: the caster holds (bots.ts's share; mod-playerbots' is 80 %)", () => {
  const { world, mage, dummy, systems } = rotationLab();
  const tank = addUnit(world, { kind: "player", name: "Tank", role: "tank", pos: { x: 28, y: 0 } });
  dummy.target = tank.id;
  dummy.threat[tank.id] = 1000;
  dummy.threat[mage.id] = 950;
  run(world, 2000, systems);
  assert.equal(casterState(mage)!.log.length, 0);
  assert.equal(decisions(world, mage.id)[0]!.hold, "threat");
});

test("the decision events are plain JSON, and a rewind replays them", () => {
  const { world, systems } = rotationLab();
  run(world, 10_000, systems);
  const snap = snapshot(world);
  run(world, 10_000, systems);
  const back = restore(snap);
  run(back, 10_000, systems);
  assert.equal(JSON.stringify(back.events), JSON.stringify(world.events));
  const events = eventsOf(world.events, "decision");
  assert.deepEqual(JSON.parse(JSON.stringify(events)), events);
});
