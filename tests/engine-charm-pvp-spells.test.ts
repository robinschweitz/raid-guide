// Charmed runners Task 5: a player is an enemy of a player only through a charm (_IsValidAttackTarget U l.10554–10684; GetReactionTo
// U l.6894–7012): a charmed member may be targeted by the raid's hostile spells and areas and may target them; nobody else changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { isEnemyOf } from "../src/engine/spells/friendly.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { targetFits } from "../src/engine/spells/castable.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { charmWorld, withCharms } from "./charm-helpers.ts";

const AVENGERS_SHIELD = 48827, CONSECRATION = 48819;

test("isEnemyOf: no player is the enemy of a player without a charm; a charmed one is, both ways; two under one charmer are not", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const [a, b, c] = [unit("Durgur"), unit("Valdris"), unit("Almaamanar")];
  assert.equal(isEnemyOf(world, a, b), false);
  assert.equal(isEnemyOf(world, a, boss), true);
  applyDominateMind(world, boss, a);
  assert.equal(isEnemyOf(world, a, b), true);
  assert.equal(isEnemyOf(world, b, a), true);
  applyDominateMind(world, boss, c);
  assert.equal(isEnemyOf(world, a, c), false);
  assert.equal(isEnemyOf(world, a, boss), false, "the charmer is his friend");
  // 20 Dec 2026: her side's reaction to the raid (friendly.ts): a charmed player has her faction, the others are her enemies; another creature is not built.
  assert.equal(isEnemyOf(world, boss, a), false);
  assert.equal(isEnemyOf(world, boss, b), true);
  assert.throws(() => isEnemyOf(world, boss, boss), /not built/);
}));

test("isEnemyOf: a raid pet is an enemy of a charmed player only, his own too", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  // Not one of Valdris's own (his Army of the Dead's ghouls, before the pull): he is the uncharmed member the test asks about.
  const pet = inWorld(world).find((u) => u.kind === "pet" && world.units[u.owner!]?.name !== "Valdris");
  assert.ok(pet, "a raid pet");
  const owner = world.units[pet.owner!]!;
  assert.equal(isEnemyOf(world, unit("Valdris"), pet), false);
  applyDominateMind(world, boss, owner);
  assert.equal(isEnemyOf(world, owner, pet), true);
  assert.equal(isEnemyOf(world, unit("Valdris"), pet), false);
}));

test("a hostile spell at a player: refused without a charm, not refused for its target at a charmed player", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const [durgur, valdris] = [unit("Durgur"), unit("Valdris")];
  durgur.pos = { ...valdris.pos, x: valdris.pos.x + 5 };
  // castable.ts targetFits (CheckExplicitTarget SI l.1884–1900), the check canCast makes after the GCD's.
  assert.equal(targetFits(world, durgur, spellInfo(AVENGERS_SHIELD), valdris), false);
  applyDominateMind(world, boss, valdris);
  assert.equal(targetFits(world, durgur, spellInfo(AVENGERS_SHIELD), valdris), true);
  assert.equal(targetFits(world, valdris, spellInfo(AVENGERS_SHIELD), durgur), true, "and the charmed one at the raid");
  assert.equal(targetFits(world, valdris, spellInfo(AVENGERS_SHIELD), boss), false, "not at his charmer");
}));

test("the raid's Consecration hits a charmed member in it and no uncharmed one (area.ts inArea)", () => withCharms(() => {
  const { world, systems, unit, boss } = charmWorld();
  const [durgur, valdris] = [unit("Durgur"), unit("Valdris")];
  const hits = (from: number, victim: number) => eventsOf(world.events.slice(from), "damage").filter((e) => e.source === durgur.id && e.spell === CONSECRATION && e.unit === victim);
  // Without a charm: Durgur's Consecration hits no player in 8 s.
  let from = world.events.length;
  run(world, 8000, systems);
  for (const p of inWorld(world).filter((u) => u.kind === "player")) assert.equal(hits(from, p.id).length, 0, `${p.name} untouched`);
  // Valdris charmed, held at Durgur's feet; Durgur asked for a Consecration at his next decision: its ticks take him.
  applyDominateMind(world, boss, valdris);
  from = world.events.length;
  for (let t = 0; t < 10_000; t += world.step) {
    valdris.pos = { ...durgur.pos };
    const state = casterState(durgur)!;
    if (!state.areas.some((a) => a.spell === CONSECRATION) && !state.requests.length) requestCast(durgur, { spell: CONSECRATION, target: durgur.id }, Math.max(world.time, state.readyAt), { first: true });
    run(world, world.step, systems);
  }
  assert.ok(hits(from, valdris.id).length > 0, "Valdris took Consecration ticks while charmed");
  for (const p of inWorld(world).filter((u) => u.kind === "player" && u !== valdris)) assert.equal(hits(from, p.id).length, 0, `${p.name} untouched`);
}));
