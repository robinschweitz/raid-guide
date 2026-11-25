import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { isAbsentSpell } from "../src/engine/spells/data.ts";
import { RUNE } from "../src/engine/spells/runes.ts";
import { dkLab } from "./dk-helpers.ts";

const ERW = 47568, RUNE_TEST = 47804;

test("Empower Rune Weapon readies every rune, with a grace of 1 in combat, and gains 25 runic power (SE l.6088–6162, SpellRuneCost 1144)", () => {
  let cast = false;
  const { world, dk, systems } = dkLab((_w, u, at) => (at >= 1000 && !cast ? ((cast = true), { spell: ERW, target: u.id }) : null), { enable: true });
  const runes = casterState(dk)!.runes!.runes;
  // Every slot cooling, one of them a death rune of base frost.
  for (const r of runes) { r.readyAt = 9000; r.cycled = true; }
  runes[4]!.type = RUNE.DEATH;
  run(world, 1050, systems);
  assert.ok(runes.every((r) => r.readyAt === 1000 && r.grace === 1));
  assert.equal(runes[4]!.type, RUNE.DEATH);
  assert.equal(dk.power, 250);
  // 47804 once: effect 0 casts it, effect 1 returns before (l.6146–6148).
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.spell === RUNE_TEST).length, 1);
  assert.equal(casterState(dk)!.cooldowns[ERW], 1000 + 300_000);
  assert.deepEqual(casterState(dk)!.gcd, {});
});

test("at count 2 a blood pair is both readied; a ready rune stays as it was (GetRuneCooldown 0)", () => {
  let cast = false;
  const { world, dk, systems } = dkLab((_w, u, at) => (at >= 1000 && !cast ? ((cast = true), { spell: ERW, target: u.id }) : null), { enable: true });
  const runes = casterState(dk)!.runes!.runes;
  runes[0]!.readyAt = 9000; runes[0]!.cycled = true;
  runes[2]!.readyAt = 9000; runes[2]!.cycled = true;
  runes[3]!.grace = 300;
  run(world, 1050, systems);
  assert.deepEqual(runes.map((r) => r.readyAt), [1000, 0, 1000, 0, 0, 0]);
  assert.equal(runes[3]!.grace, 300);
});

test("its trigger 53258 is in no store: EffectTriggerSpell does nothing (SE l.931–937), and the kit check passes it", () => {
  assert.ok(isAbsentSpell(53258));
  const { world, systems } = dkLab((_w, u, at) => (at === 0 ? { spell: ERW, target: u.id } : null), { enable: true });
  assert.doesNotThrow(() => run(world, 50, systems));
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.spell === 53258).length, 0);
});
