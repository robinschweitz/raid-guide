// The charmed stand-in is a charmed model's only (charmed runners Task 12): a model unit has no spells, so bots.ts strikes for it
// (models.ts CHARMED_STRIKE × the charm's +200 %, charmedDoneFactor) and the hit raises no attacker procs [Fable, 6 Dec 2026, S6c1 Q3
// answer B; Q9]. A charmed runner plays Player::UpdateCharmedAI (charmAi.ts, PU l.1977–2194) with his own swing and spells: see
// tests/engine-charm-run.test.ts. The exemption is the stand-in's call site only (combat.ts strike's `charmedStandIn`): every other model
// melee hit by a holder of an attacker proc aura still throws (procs.ts procModelMelee), and a runner never strikes through it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { strike } from "../src/engine/combat.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { charmWorld, withCharms } from "./charm-helpers.ts";

test("the bound: a runner's model melee hit without the stand-in mark still throws (Durgur holds 26016, 31801, 53585, 64571)", () => {
  const { world, unit } = charmWorld();
  const [durgur, valdris] = [unit("Durgur"), unit("Valdris")];
  let threw: unknown = null;
  for (let i = 0; i < 40 && !threw; i++) { try { strike(world, durgur, valdris, 2000); } catch (e) { threw = e; } valdris.hp = valdris.maxHp; }
  assert.match(String(threw), /holds the proc aura .*not built/);
});

test("a runner unit never strikes through the charmed stand-in (charmAi.ts plays him)", () => {
  const { world, unit } = charmWorld();
  const [durgur, valdris] = [unit("Durgur"), unit("Valdris")];
  let threw: unknown = null;
  for (let i = 0; i < 40 && !threw; i++) { try { strike(world, durgur, valdris, 2000, 0, { charmedStandIn: true }); } catch (e) { threw = e; } valdris.hp = valdris.maxHp; }
  assert.match(String(threw), /a runner unit never strikes through the charmed stand-in/);
});

test("the charmed stand-in from a model: Teresa's hits on a runner land, and no attacker proc fires", () => {
  const { world, unit } = charmWorld();
  const [teresa, valdris] = [unit("Teresa"), unit("Valdris")];
  assert.equal(casterState(teresa), undefined, "a model");
  const from = world.events.length;
  for (let i = 0; i < 40; i++) { strike(world, teresa, valdris, 2000, 0, { charmedStandIn: true }); valdris.hp = valdris.maxHp; }
  const events = world.events.slice(from);
  assert.ok(eventsOf(events, "damage").some((e) => e.source === teresa.id && e.unit === valdris.id && e.spell === 0 && e.amount > 0), "a landed hit");
  assert.deepEqual(eventsOf(events, "damage").filter((e) => e.source === teresa.id && e.spell !== 0).map((e) => e.spell), [], "no proc damage");
});

test("bots.ts: a charmed model strikes the nearest raid member through the stand-in, with no throw and no proc", () => withCharms(() => {
  const { world, systems, unit, boss } = charmWorld();
  const [teresa, valdris] = [unit("Teresa"), unit("Valdris")];
  // Next to Valdris, nearer to him than to anyone else, so the stand-in's victim is a runner unit (taken.ts moduleDamage → procModelMelee).
  teresa.pos = { ...valdris.pos, x: valdris.pos.x + 0.5 };
  const from = world.events.length;
  applyDominateMind(world, boss, teresa);
  run(world, 6000, systems);
  const events = world.events.slice(from);
  const hits = eventsOf(events, "damage").filter((e) => e.source === teresa.id && world.units[e.unit]?.kind === "player");
  assert.ok(hits.some((e) => e.spell === 0 && casterState(world.units[e.unit]!) !== undefined && e.amount > 0), "a stand-in hit on a runner unit");
  assert.deepEqual(hits.filter((e) => e.spell !== 0).map((e) => e.spell), [], "no proc damage on the raid");
}));
