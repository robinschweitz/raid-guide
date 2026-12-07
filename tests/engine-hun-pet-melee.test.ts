// S8a2 Task 4: the wolf's white swing (RollMeleeOutcomeAgainst U l.3013–3189; GetUnitCriticalChance l.3635–3705; MeleeSpellMissChance
// l.14949–15000), its swing time (Cobra Reflexes) and its damage (UNIT_FIELD_MINDAMAGE/MAXDAMAGE, CalculateDamage l.3224–3227).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { startAttack, swingTime } from "../src/engine/spells/swing.ts";
import { creatureOf, playerTable } from "../src/engine/spells/melee.ts";
import { hunterLab } from "./hunter-helpers.ts";

const f = Math.fround;

test("the wolf's table at the level-83 dummy from behind: no miss, no parry or block, 24 % glancing, crit 14 − 4.8", () => {
  const l = hunterLab(() => null, { pet: true, enable: true });
  l.pet!.pos = { x: l.dummy.pos.x + 3, y: 0 };            // behind the dummy (it faces π)
  assert.equal(l.dummy.level, 83);
  const t = playerTable(l.world, l.pet!, l.dummy, 0);
  // Miss: 5 + 1 + (15 − 10) × 0.4 = 8, less the 9 % hit (61017): 0.
  assert.equal(t.miss, 0);
  // Dodge: GetUnitDodgeChance (5.85 for a world boss, else 5) × 100, less MOD_EXPERTISE 29 × 25 = 725.
  const dodge = Math.trunc(f(f(creatureOf(l.world, l.dummy).worldBoss ? 5.85 : 5) * 100)) - 725;
  assert.equal(t.dodge, dodge);
  assert.equal(t.parry, 0);
  assert.equal(t.block, 0);
  // Glancing: 600 + (415 − 400) × 120 (U l.3138–3150: "24% against a +3 boss").
  assert.equal(t.glancing, 2400);
  assert.equal(t.crushing, null);
  // Crit: 5 + 9 (Spider's Bite) − (15 × 0.12 + 3) suppression.
  assert.equal(t.crit, Math.trunc(f(f(14 - f(f(15 * f(0.12)) + 3)) * 100)));
  assert.equal(t.skillBonus, -60);
});

test("the wolf swings every 1538 ms (Cobra Reflexes) once in reach, each swing from its stored damage", () => {
  const l = hunterLab(() => null, { pet: true, enable: true });
  assert.equal(swingTime(l.pet!, 0), 1538);
  l.pet!.pos = { x: l.dummy.pos.x + 3, y: 0 };
  startAttack(l.pet!, l.dummy.id, 0);
  run(l.world, 3100, l.systems);
  const swings = l.world.events.filter((e) => (e.e === "damage" || e.e === "miss") && e.source === l.pet!.id && e.spell === 6603);
  assert.equal(swings.length, 3);                           // 0, 1538, 3076
  const w = l.pet!.sheet!.mainHand!;
  for (const s of swings) if (s.e === "damage" && !("crit" in s) && !("glancing" in s)) assert.ok(s.amount <= Math.trunc(w.maxDamage));
});

test("out of reach the wolf's timer waits for the next step, then swings", () => {
  const l = hunterLab(() => null, { pet: true, enable: true, autocast: false });
  startAttack(l.pet!, l.dummy.id, 0);                       // at its follow spot, 25 yd away
  run(l.world, 500, l.systems);
  assert.equal(l.world.events.filter((e) => e.e === "damage" && e.source === l.pet!.id).length, 0);
  l.pet!.pos = { x: l.dummy.pos.x + 3, y: 0 };
  run(l.world, 100, l.systems);
  assert.equal(l.world.events.filter((e) => (e.e === "damage" || e.e === "miss") && e.source === l.pet!.id).length, 1);
});
