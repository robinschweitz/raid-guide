// tests/engine-hun-pet-ai.test.ts
// S8a2 Task 6: PetAI (PAI l.148–373, l.472–489, l.493–553, l.627–674), the angled chase (TMG l.47–62, l.320–405), the follow (TMG
// l.566–750), focus (U l.12196; Pet.cpp l.736–743; Creature.cpp l.986–1050).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { dist } from "../src/engine/geometry.ts";
import { kill } from "../src/engine/combat.ts";
import { castSequence } from "./dk-helpers.ts";
import { hunterLab } from "./hunter-helpers.ts";

const ARCANE = 49045;

/** The angle of `unit` from `target`'s facing, off its back (0: right behind). */
function offBack(target: { pos: { x: number; y: number }; facing: number }, unit: { pos: { x: number; y: number } }): number {
  const a = Math.atan2(unit.pos.y - target.pos.y, unit.pos.x - target.pos.x) - target.facing;
  return Math.abs(((a - Math.PI) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
}

test("the owner's shot sends the wolf (OwnerAttacked); it chases behind the dummy and bites", () => {
  const l = hunterLab(castSequence([ARCANE]), { pet: true, enable: true });
  run(l.world, 6000, l.systems);
  assert.equal(l.pet!.target, l.dummy.id);
  assert.equal(casterState(l.pet!)!.melee.target, l.dummy.id);
  assert.ok(offBack(l.dummy, l.pet!) <= Math.PI / 4 + 1e-6, `behind: ${offBack(l.dummy, l.pet!)}`);
  // At the dummy's combat reach + CONTACT_DISTANCE 0.5 (GetNearPoint with searcher size maxTarget − chase range, TMG l.384).
  assert.ok(Math.abs(dist(l.pet!.pos, l.dummy.pos) - (l.dummy.combatReach + 0.5)) < 1e-6);
  assert.ok(l.world.events.some((e) => e.e === "damage" && e.source === l.pet!.id && e.unit === l.dummy.id), "its white swings land");
});

test("without a shot of its owner's the defensive wolf stays at his side (no target of its own, PAI l.193–210)", () => {
  const l = hunterLab(() => null, { pet: true, enable: true });
  // Summoned at GetClosePoint (both combat reaches + PET_FOLLOW_DIST 2); the follow's first update has no last target position
  // (TMG l.568–569) and moves it to its own combat reach + 2 at his facing + π/2 (MovePositionToFirstCollision, TMG l.700).
  const spotOf = (x: number) => ({ x: x + Math.cos(Math.PI / 2) * (2 + l.pet!.combatReach), y: Math.sin(Math.PI / 2) * (2 + l.pet!.combatReach) });
  assert.ok(Math.abs(dist(l.pet!.pos, l.hunter.pos) - (2 + l.pet!.combatReach + l.hunter.combatReach)) < 1e-6);
  run(l.world, 3000, l.systems);
  assert.equal(l.pet!.target, null);
  assert.equal(casterState(l.pet!)!.melee.target, null);
  assert.ok(dist(l.pet!.pos, spotOf(0)) < 1e-3, `at ${l.pet!.pos.x}, ${l.pet!.pos.y}`);
  assert.equal(l.pet!.facing, l.hunter.facing, "on arrival it faces as he does (TMG l.661)");
  // He walks off: it follows.
  l.hunter.pos = { x: -10, y: 0 };
  run(l.world, 3000, l.systems);
  assert.ok(dist(l.pet!.pos, spotOf(-10)) < 1e-3, `at ${l.pet!.pos.x}, ${l.pet!.pos.y}`);
});

test("its victim dies by its owner's hand: KilledUnit, nothing next, back to him (PAI l.413–436, l.555–606)", () => {
  const l = hunterLab(castSequence([ARCANE]), { pet: true, enable: true });
  run(l.world, 6000, l.systems);
  kill(l.world, l.dummy, l.hunter);
  assert.equal(casterState(l.pet!)!.melee.target, null);
  assert.equal(l.pet!.move.kind, "follow");
});

test("focus: 24 every 4 s up to 100 (Creature::Regenerate, PET_FOCUS_REGEN_INTERVAL)", () => {
  const l = hunterLab(() => null, { pet: true, enable: true });
  // Out of combat the wolf autocasts none of its buffs (PAI l.266–273) and has no victim for Bite: its focus only regenerates.
  l.world.combatStart = null;
  assert.equal(l.pet!.maxPower, 100);
  l.pet!.power = 0;
  run(l.world, 3950, l.systems);
  assert.equal(l.pet!.power, 0);
  run(l.world, 50, l.systems);
  assert.equal(l.pet!.power, 24);
  run(l.world, 4000, l.systems);
  assert.equal(l.pet!.power, 48);
  l.pet!.power = 90;
  run(l.world, 4000, l.systems);
  assert.equal(l.pet!.power, 100);
});
