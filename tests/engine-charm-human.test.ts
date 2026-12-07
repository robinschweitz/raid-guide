// Charmed runners Task 13: the human's runner character under the charm. SetCharmedBy's SetClientControl(false) (U l.14417): the client's
// inputs do nothing (inputs.ts applyInputs drops them; main.ts's mover follows the engine's place), the charm AI plays the character
// (bots.ts's charmed branch runs before the `controlled` skip) [Fable, Q11], and the control is back at the end.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyInputs } from "../src/training/inputs.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { run } from "../src/engine/world.ts";
import { charmWorld, withCharms, DOMINATE_MIND } from "./charm-helpers.ts";

test("a controlled runner under the charm: inputs dropped, the AI decides, control back after", () => withCharms(() => {
  const { world, systems, unit, boss } = charmWorld();
  const me = unit("Khaonan");
  me.ai.controlled = true;
  // The human holds no rotation (scenario.ts; casters.ts decideFor refuses a controlled unit with one, combo trainer T1).
  delete me.ai.rotation;
  const bar = barOf("druid:healer");
  applyDominateMind(world, boss, me);
  const before = casterState(me)!.requests.length;
  assert.deepEqual(applyInputs(world, me, bar, [{ kind: "tab" }, { kind: "action", n: 1 }], [DOMINATE_MIND]), []);
  assert.equal(casterState(me)!.requests.length, before, "no press reached the runner");
  const from = world.events.length;
  run(world, 3000, systems);
  const decisions = eventsOf(world.events.slice(from), "charmAi").filter((e) => e.unit === me.id);
  assert.ok(decisions.length >= 2, `${decisions.length} decisions`);
  assert.equal(decisions[0]!.act, "target");
  run(world, 10_000, systems);
  assert.ok(!me.auras.some((a) => a.spell === DOMINATE_MIND));
  assert.equal(me.ai.charmAi, undefined);
  // The control is his again: a Tab press picks a target through the client's handling.
  me.target = null;
  applyInputs(world, me, bar, [{ kind: "tab" }], [DOMINATE_MIND]);
  assert.notEqual(me.target, null, "Tab works after the charm");
}));
