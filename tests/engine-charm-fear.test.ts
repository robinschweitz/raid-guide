// Charmed runners Task 8: a feared player flees (FleeingMovementGenerator l.104–216): away from the fear's caster when nearer than 28 yd,
// a new point after each arrival plus urand(800, 1500) ms, no casts or plan moves meanwhile; it stops with the aura.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fleePointFor } from "../src/engine/movement.ts";
import { createRng, range } from "../src/engine/rng.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { unitRng } from "../src/engine/rng.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { dist } from "../src/engine/geometry.ts";
import { run } from "../src/engine/world.ts";
import { charmWorld, withCharms, holds } from "./charm-helpers.ts";

const PSYCHIC_SCREAM = 10890;

test("GetPoint within 28 yd: away from the caster, 0.4–1.3 × (28 − distance), ±π/8 (FMG l.202–206)", () => {
  const rng = createRng(1);
  for (let i = 0; i < 200; i++) {
    const p = fleePointFor({ x: 0, y: 0 }, 0, { x: -10, y: 0 }, 0, 0, rng);
    const d = Math.hypot(p.x, p.y), a = Math.atan2(p.y, p.x);
    assert.ok(d >= 0.4 * 18 - 1e-4 && d <= 1.3 * 18 + 1e-4, `distance ${d}`);
    assert.ok(Math.abs(a) <= Math.PI / 8 + 1e-6, `angle ${a}`);
  }
});

test("GetPoint's bands: the object sizes count (GetDistance O l.1304–1308); between 28 and 43 anywhere at 0.6–1.2 × 15; beyond 43 at 0.4–1.0 × 15", () => {
  const rng = createRng(2);
  // 30 yd centre to centre less 1.5 + 1.5: 27 yd, still the near band: 0.4–1.3 × 1.
  for (let i = 0; i < 50; i++) {
    const d = Math.hypot(...Object.values(fleePointFor({ x: 0, y: 0 }, 0, { x: -30, y: 0 }, 1.5, 1.5, rng)) as [number, number]);
    assert.ok(d >= 0.4 - 1e-4 && d <= 1.3 + 1e-4, `near band ${d}`);
  }
  for (let i = 0; i < 50; i++) {
    const d = Math.hypot(...Object.values(fleePointFor({ x: 0, y: 0 }, 0, { x: -35, y: 0 }, 0, 0, rng)) as [number, number]);
    assert.ok(d >= 0.6 * 15 - 1e-4 && d <= 1.2 * 15 + 1e-4, `quiet band ${d}`);
  }
  for (let i = 0; i < 50; i++) {
    const d = Math.hypot(...Object.values(fleePointFor({ x: 0, y: 0 }, 0, { x: -50, y: 0 }, 0, 0, rng)) as [number, number]);
    assert.ok(d >= 0.4 * 15 - 1e-4 && d <= 15 + 1e-4, `far band ${d}`);
  }
});

// The fear's own path, the aura applied as the cast's hit applies it (auras.ts applyAura); the cast's target pick is the next test's.
test("Psychic Scream's aura from a charmed Stalorent: Almaamanar flees, casts nothing, and his plan resumes when the fear ends", () => withCharms(() => {
  const { world, systems, unit, boss } = charmWorld();
  const [stalorent, mage] = [unit("Stalorent"), unit("Almaamanar")];
  applyDominateMind(world, boss, stalorent);
  stalorent.pos = { x: mage.pos.x + 4, y: mage.pos.y };
  const from = world.events.length;
  applyAura(world, stalorent, mage, spellInfo(PSYCHIC_SCREAM), world.time, unitRng(world, stalorent));
  assert.ok(holds(mage, PSYCHIC_SCREAM), "the scream's fear on him");
  assert.equal(mage.move.kind, "flee");
  assert.equal(casterState(mage)!.melee.target, null, "his swing stopped (SetControlled l.14016–14017)");
  const start = dist(mage.pos, stalorent.pos);
  run(world, 3000, systems);
  assert.ok(dist(mage.pos, stalorent.pos) > start + 3, `fled: ${start} → ${dist(mage.pos, stalorent.pos)}`);
  const fear = mage.auras.find((a) => a.spell === PSYCHIC_SCREAM)!;
  const casts = eventsOf(world.events.slice(from), "cast").filter((e) => e.unit === mage.id);
  assert.deepEqual(casts.map((e) => e.spell), [], "no casts while feared");
  // The fear runs out: the flee move ends, the bot walks his plan again.
  run(world, fear.until - world.time + 500, systems);
  assert.ok(!holds(mage, PSYCHIC_SCREAM));
  assert.notEqual(mage.move.kind, "flee");
}));

test("damage breaks the fear past its amount (CalculateAmount SAE l.490–522: 12600 / 4.75 = 2652; HandleBreakableCCAuraProc l.6925–6933)", () => withCharms(() => {
  const { world, systems, unit, boss } = charmWorld();
  const [stalorent, valdris] = [unit("Stalorent"), unit("Valdris")];
  applyDominateMind(world, boss, stalorent);
  applyAura(world, stalorent, valdris, spellInfo(PSYCHIC_SCREAM), world.time, unitRng(world, stalorent));
  const fear = valdris.auras.find((a) => a.spell === PSYCHIC_SCREAM)!;
  assert.equal(fear.amounts![0], 2652);
  const from = world.events.length;
  // Marrowgar's swings at his tank: the first hit of 2652 or more ends it, with the fleeing move.
  for (let t = 0; t < 8000 && holds(valdris, PSYCHIC_SCREAM); t += world.step) run(world, world.step, systems);
  assert.ok(!holds(valdris, PSYCHIC_SCREAM), "broken before its 8 s");
  const end = eventsOf(world.events.slice(from), "aura").find((e) => e.unit === valdris.id && e.spell === PSYCHIC_SCREAM && !e.on)!;
  const hits = eventsOf(world.events.slice(from), "damage").filter((e) => e.unit === valdris.id && e.t <= end.t);
  assert.ok(hits.reduce((a, e) => a + e.amount, 0) >= 2652);
  assert.notEqual(valdris.move.kind, "flee");
}));

test("Psychic Scream's cast from a charmed Stalorent: 5 of the raid in 8 yd, picked by RandomResize on his stream (S l.1413–1418, Containers.h l.79–109) [Fable, 7 Dec 2026, Q1]", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const stalorent = unit("Stalorent");
  applyDominateMind(world, boss, stalorent);
  const near = ["Almaamanar", "Khaonan", "Durgur", "Valdris", "Ocnan", "Teresa", "Stellena"].map(unit);
  near.forEach((u, k) => { u.pos = { x: stalorent.pos.x + 3 * Math.cos(k), y: stalorent.pos.y + 3 * Math.sin(k) }; });
  // The candidates in the engine's order (raid order, then unit id [I]), every living enemy of his within 8 yd; RandomResize keeps each
  // with one urand(1, left) <= keep on a copy of his stream taken before the cast.
  for (const u of world.present.map((id) => world.units[id]!)) if (u.kind === "player" && u !== stalorent && !near.includes(u) && dist(u.pos, stalorent.pos) <= 12) u.pos = { x: stalorent.pos.x + 30, y: stalorent.pos.y };
  const others = world.present.map((id) => world.units[id]!).filter((u) => !near.includes(u) && u !== stalorent && u !== boss && u.alive && dist(u.pos, stalorent.pos) <= 12);
  assert.deepEqual(others.map((u) => u.name), [], "no one else near him");
  const candidates = [...near].sort((a, b) => a.id - b.id);
  const copy = { ...unitRng(world, stalorent) };
  const expected: string[] = [];
  let keep = 5, left = candidates.length;
  for (const u of candidates) { if (range(copy, 1, left) <= keep) { expected.push(u.name); keep--; } left--; }
  castTriggered(world, stalorent, stalorent, PSYCHIC_SCREAM, world.time);
  const feared = near.filter((u) => holds(u, PSYCHIC_SCREAM)).map((u) => u.name);
  assert.equal(feared.length, 5, feared.join(", "));
  assert.deepEqual([...feared].sort(), [...expected].sort());
  assert.ok(!holds(boss, PSYCHIC_SCREAM), "not his charmer");
}));
