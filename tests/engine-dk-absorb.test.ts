import { test } from "node:test";
import assert from "node:assert/strict";
import { absorbDamage } from "../src/engine/spells/absorb.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { HIT } from "../src/engine/spells/procs.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { strike } from "../src/engine/spells/cast.ts";
import { run } from "../src/engine/world.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const SPELL_DEFLECTION = 49497, WILL_OF_THE_NECROPOLIS = 52286;
const FIREBALL = 42833;

test("Will of the Necropolis: damage that leaves the DK below 35 % has 15 % absorbed; above, nothing (DK l.2397–2406)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true, keep: [WILL_OF_THE_NECROPOLIS] });
  const threshold = Math.trunc(Math.fround(Math.fround(dk.maxHp * 35) / 100));
  dk.hp = threshold + 5000;
  assert.deepEqual(absorbDamage(world, dummy, dk, 4000, 1, null, "melee", 0), { damage: 4000, absorbed: 0 });
  assert.deepEqual(absorbDamage(world, dummy, dk, 6000, 1, null, "melee", 0), { damage: 6000 - 900, absorbed: 900 });
});

test("Spell Deflection: a direct spell hit has 45 % absorbed at the parry chance; a DoT tick and a physical hit never (DK l.2327–2336)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true, keep: [SPELL_DEFLECTION] });
  dk.sheet = { ...dk.sheet!, realParry: 100 };
  const fire = spellInfo(FIREBALL);
  assert.deepEqual(absorbDamage(world, dummy, dk, 1000, 4, fire, "direct", 0), { damage: 550, absorbed: 450 });
  assert.deepEqual(absorbDamage(world, dummy, dk, 1000, 4, fire, "dot", 0), { damage: 1000, absorbed: 0 });
  assert.deepEqual(absorbDamage(world, dummy, dk, 1000, 1, null, "melee", 0), { damage: 1000, absorbed: 0 });
  dk.sheet = { ...dk.sheet!, realParry: 0 };
  assert.deepEqual(absorbDamage(world, dummy, dk, 1000, 4, fire, "direct", 0), { damage: 1000, absorbed: 0 });
});

test("a held SCHOOL_ABSORB with an amount: it absorbs up to it and goes at 0 (AURA_REMOVE_BY_ENEMY_SPELL)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  // 52286's record held with an amount of 300 (pushed, so no DoEffectCalcAmount made it −1): its script's OnEffectAbsorb keeps
  // the default above 35 % health, and the default absorbs min(300, damage), then the aura goes at 0.
  dk.hp = dk.maxHp;
  dk.auras.push({ spell: WILL_OF_THE_NECROPOLIS, until: Infinity, source: dk.id, since: 0, amounts: { 0: 300 } });
  const r = absorbDamage(world, dummy, dk, 1000, 1, null, "melee", 0);
  assert.deepEqual(r, { damage: 700, absorbed: 300 });
  assert.ok(!dk.auras.some((a) => a.spell === WILL_OF_THE_NECROPOLIS));
});

test("a held absorb with more left than the damage keeps the rest (U l.2474–2482)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  dk.hp = dk.maxHp;
  const held = { spell: WILL_OF_THE_NECROPOLIS, until: Infinity, source: dk.id, since: 0, amounts: { 0: 1000 } };
  dk.auras.push(held);
  assert.deepEqual(absorbDamage(world, dummy, dk, 400, 1, null, "melee", 0), { damage: 0, absorbed: 400 });
  assert.equal(held.amounts[0], 600);
  assert.ok(dk.auras.includes(held));
});

test("no absorb on the victim: the damage is left as it is (the dummy, every creature)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  assert.deepEqual(absorbDamage(world, dk, dummy, 1234, 1, null, "melee", 0), { damage: 1234, absorbed: 0 });
});

test("a spell's hit through the runner: the absorb after the resist, in its damage event (U l.1646–1658)", () => {
  const ICY_TOUCH = 49909;
  const { world, dummy, systems } = dkLab(castSequence([ICY_TOUCH]), { enable: true });
  dummy.auras.push({ spell: WILL_OF_THE_NECROPOLIS, until: Infinity, source: dummy.id, since: 0, amounts: { 0: 300 } });
  run(world, 100, systems);
  const hit = eventsOf(world.events, "damage").find((e) => e.spell === ICY_TOUCH)!;
  assert.equal(hit.absorbed, 300);
  assert.ok(!dummy.auras.some((a) => a.spell === WILL_OF_THE_NECROPOLIS));
});

test("a fully absorbed hit still logs its damage event with the absorbed points, and no threat", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  strike(world, dummy, dk, spellInfo(FIREBALL), 0, { absorbed: 500 });
  const ev = eventsOf(world.events, "damage").at(-1)!;
  assert.equal(ev.amount, 0);
  assert.equal(ev.absorbed, 500);
  assert.equal(HIT.ABSORB, 0x400);
});
