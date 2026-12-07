// Charmed runners Task 2: a charmed model strikes the nearest player at CHARMED_STRIKE × the charm's MOD_DAMAGE_PERCENT_DONE; a model
// healer strikes too (no "heal the boss": PU l.1977–2194 has no healing branch) [Fable, 6 Dec 2026, Q8, Q9].
import { test } from "node:test";
import assert from "node:assert/strict";
import { charmWorld, withCharms } from "./charm-helpers.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { CHARMED_STRIKE } from "../src/engine/models.ts";
import { charmedDoneFactor } from "../src/engine/bots.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { inWorld, run } from "../src/engine/world.ts";

test("CHARMED_STRIKE gives every role a figure above 0, the healer's marked [I]", () => {
  for (const [role, dps] of Object.entries(CHARMED_STRIKE)) assert.ok(dps > 0, role);
});

test("the charm's factor is AddPct(1, 200) = 3 from 71289's effect 1", () => withCharms(() => {
  const { world, boss } = charmWorld();
  const model = inWorld(world).find((u) => u.kind === "player" && u.alive && !casterState(u))!;
  assert.equal(charmedDoneFactor(model), 1);
  applyDominateMind(world, boss, model);
  assert.equal(charmedDoneFactor(model), 3);
}));

test("a charmed model healer heals nobody and strikes a player", () => withCharms(() => {
  const { world, systems, unit, boss } = charmWorld();
  // The golden raid's healers are all runner units (Stalorent, Khaonan): the model druid Yegos stands in as a model healer for this test.
  const healer = unit("Yegos");
  assert.equal(casterState(healer), undefined, "a model unit");
  healer.role = "healer";
  applyDominateMind(world, boss, healer);
  const from = world.events.length;
  run(world, 6000, systems);
  const events = world.events.slice(from);
  assert.deepEqual(eventsOf(events, "heal").filter((e) => e.source === healer.id), [], "no heal at all");
  assert.ok(eventsOf(events, "damage").some((e) => e.source === healer.id && world.units[e.unit]!.kind === "player"), "a strike at a player");
}));
