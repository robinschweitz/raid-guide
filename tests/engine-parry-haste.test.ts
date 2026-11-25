// S2c1 Task 4: parry haste (U l.2044–2075) for a player victim (the runner's swing timer) and a creature victim (a module's).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parryHaste } from "../src/engine/spells/melee.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { getAttackTime, swingTime } from "../src/engine/spells/swing.ts";
import { creatureCombatOf } from "../src/engine/spells/data.ts";
import { melee } from "../src/engine/creature.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { dkLab } from "./dk-helpers.ts";

const f = Math.fround;

test("a player's main hand with more than 60 % left loses 40 % of its attack time", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  const m = casterState(dk)!.melee, at = 1000, time = getAttackTime(dk, 0);
  m.main = at + Math.trunc(time * 0.9);
  parryHaste(world, dk, at);
  const p20 = f(time * f(0.2));
  assert.equal(m.main, at + Math.trunc(f(f(Math.trunc(time * 0.9)) - f(2 * p20))));
});

test("the attack time is GetAttackTime, without the haste (Unit.h l.923–927): Icy Talons' 58578 leaves it, shortens the swing", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  const before = getAttackTime(dk, 0), swing = swingTime(dk, 0);
  dk.auras.push({ spell: 58578, source: dk.id, until: 20_000, since: 0 } as (typeof dk.auras)[number]);
  assert.equal(getAttackTime(dk, 0), before);
  assert.ok(swingTime(dk, 0) < swing);
  void world;
});

test("between 20 % and 60 % left it becomes 20 %; at 20 % or less nothing changes", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  const m = casterState(dk)!.melee, at = 1000, time = getAttackTime(dk, 0);
  m.main = at + Math.trunc(time * 0.5);
  parryHaste(world, dk, at);
  assert.equal(m.main, at + Math.trunc(f(time * f(0.2))));
  m.main = at + Math.trunc(time * 0.1);
  const before = m.main;
  parryHaste(world, dk, at);
  assert.equal(m.main, before);
});

test("a model unit (no runner state) has no swing timer to hasten", () => {
  const { world, dk } = dkLab();
  assert.doesNotThrow(() => parryHaste(world, dk, 1000));
});

test("a creature's module swing (unit.swingAt) is hastened; NO_PARRY_HASTEN stops it", () => {
  const { world, dummy } = dkLab();
  dummy.attackTime = 2000; dummy.swingAt = 1000 + 1800;
  parryHaste(world, dummy, 1000);
  assert.equal(dummy.swingAt, 1000 + 1000); // 1800 − 2 × 400
  // CREATURE_FLAG_EXTRA_NO_PARRY_HASTEN 0x8 (CD l.49) through a test's own creature (UnitDef.creature), removed after.
  const def = dummyModule.units.boss!;
  try {
    def.creature = { ...creatureCombatOf(def.entry, 0), flagsExtra: 0x8 };
    dummy.swingAt = 1000 + 1800;
    parryHaste(world, dummy, 1000);
    assert.equal(dummy.swingAt, 1000 + 1800);
  } finally {
    delete def.creature;
  }
});

test("a creature that never swung (timer 0) is left alone", () => {
  const { world, dummy } = dkLab();
  dummy.attackTime = 2000; dummy.swingAt = 0;
  parryHaste(world, dummy, 1000);
  assert.equal(dummy.swingAt, 0);
});

test("creature.ts melee keeps the creature's attack time, which parry haste reads", () => {
  const { world, dk, dummy } = dkLab();
  melee(world, dummy, dk, 2000);
  assert.equal(dummy.attackTime, 2000);
});
