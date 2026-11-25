import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState, enableCaster } from "../src/engine/spells/runner.ts";
import { startAttack, stopAttack } from "../src/engine/spells/swing.ts";
import { AUTO_ATTACK, playerTable } from "../src/engine/spells/melee.ts";
import { defineSpellForTest, POWER, recordOf, type SpellRecord } from "../src/engine/spells/data.ts";
import { POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import type { Decider } from "../src/engine/spells/runner.ts";
import { dkLab } from "./dk-helpers.ts";

const f = Math.fround;
const swings = (events: readonly StreamEvent[]) => events.filter((e) => (e.e === "damage" || e.e === "miss") && e.spell === AUTO_ATTACK && e.source === 0);
const once = (spell: number, at = 0): Decider => { let done = false; return (w, u) => (done || w.time < at ? null : ((done = true), { spell, target: u.target! })); };
function variant(t: TestContext, id: number, change: (r: SpellRecord) => SpellRecord): void {
  t.after(defineSpellForTest(id, change(structuredClone(recordOf(49930)!))));
  POSITIVITY_CHECKED.add(id);
  t.after(() => POSITIVITY_CHECKED.delete(id));
}
/** Blood Strike as a runic-power spell without runes (40 runic power), with `extra` attributes or cast fields. */
const spender = (attributes = 0, cast: Partial<NonNullable<SpellRecord["cast"]>> = {}) => (r: SpellRecord): SpellRecord => {
  const { runeCost: _runes, ...rest } = r.cast!;
  return { ...r, attributes: r.attributes | attributes, cast: { ...rest, powerType: POWER.RUNIC_POWER, manaCost: 400, ...cast } };
};

test("a melee spec swings at once, then every int32(GetAttackTime × m_modAttackSpeedPct) ms", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  startAttack(dk, dummy.id, 0);
  run(world, 36_000, systems);
  const swing = dk.sheet!.mainHand!.swing;
  assert.equal(swings(world.events).length, Math.floor(36_000 / swing) + 1);
});

test("out of melee range the swing is retried every 100 ms (PU l.177–184) and comes on the first retry in reach", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true, distance: 10 });
  startAttack(dk, dummy.id, 0);
  run(world, 1000, systems);
  assert.equal(swings(world.events).length, 0);
  dk.pos = { x: 7, y: 0 };
  run(world, 1000, systems);
  // The retry at 1 000 found it out of reach (the step moved it after); the next is 1 100.
  assert.equal(swings(world.events)[0]!.t, 1100);
});

test("facing away it is retried every 100 ms too (PU l.186–193)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  dk.facing = Math.PI;
  startAttack(dk, dummy.id, 0);
  run(world, 3000, systems);
  assert.equal(swings(world.events).length, 0);
  dk.facing = 0;
  run(world, 200, systems);
  assert.equal(swings(world.events).length, 1);
});

test("within the victim's boundary radius, max(BoundingRadius 0.75, MIN_MELEE_REACH 2) yd, the facing does not count (IsWithinBoundaryRadius U l.828–836)", () => {
  const near = dkLab(() => null, { enable: true, distance: 1.9 });
  near.dk.facing = Math.PI;
  startAttack(near.dk, near.dummy.id, 0);
  run(near.world, 50, near.systems);
  assert.equal(swings(near.world.events).length, 1);
  const edge = dkLab(() => null, { enable: true, distance: 2 });
  edge.dk.facing = Math.PI;
  startAttack(edge.dk, edge.dummy.id, 0);
  run(edge.world, 50, edge.systems);
  assert.equal(swings(edge.world.events).length, 0, "IsInDist is strict: < 2 yd");
});

test("a cast with a cast time and SPELL_INTERRUPT_FLAG_INTERRUPT: no swing during it, the timer reset at its end (S l.4179–4196)", (t) => {
  variant(t, 990901, spender(0, { castTime: 1500, interruptFlags: 0x8, gcd: 0, gcdCategory: 0 }));
  const { world, dk, dummy, systems } = dkLab(once(990901, 1000), { enable: true });
  dk.power = 1000;
  startAttack(dk, dummy.id, 0);
  const swing = dk.sheet!.mainHand!.swing;
  run(world, 2500 + swing - 50, systems);
  assert.equal(swings(world.events).length, 1, "only the swing at 0");
  run(world, 100, systems);
  assert.equal(swings(world.events).length, 2, "the next at the cast's end + a swing");
});

test("an instant without the interrupt flag (Blood Strike, InterruptFlags 0) leaves the swing timer alone", () => {
  const { world, dk, dummy, systems } = dkLab(once(49930, 1000), { enable: true });
  startAttack(dk, dummy.id, 0);
  const swing = dk.sheet!.mainHand!.swing;
  run(world, swing + 50, systems);
  assert.equal(swings(world.events).length, 2);
});

test("the next-melee slot: the main-hand swing casts the queued spell instead of the white hit (U l.2814–2840)", (t) => {
  variant(t, 990902, spender(0x4, { gcd: 0, gcdCategory: 0 }));
  const { world, dk, dummy, systems } = dkLab(once(990902), { enable: true });
  dk.power = 1000;
  startAttack(dk, dummy.id, 0);
  const swing = dk.sheet!.mainHand!.swing;
  // At 0 the white swing comes first (SWING before DECISION in the ms); the decision queues the spell for the next.
  run(world, swing + 50, systems);
  assert.equal(swings(world.events).length, 1);
  assert.ok(world.events.some((e) => e.e === "spell" && e.spell === 990902));
  assert.ok(dk.power! < 1000 || world.events.some((e) => e.e === "miss" && e.spell === 990902));
  assert.equal(casterState(dk)!.melee.next, null);
});

test("the slot empties at AttackStop (InterruptSpell(CURRENT_MELEE_SPELL) U l.7284) and at a switch to another target (U l.7187), not at the same target again", (t) => {
  variant(t, 990904, spender(0x4, { gcd: 0, gcdCategory: 0 }));
  const queued = () => {
    const l = dkLab(once(990904), { enable: true });
    l.dk.power = 1000;
    startAttack(l.dk, l.dummy.id, 0);
    run(l.world, 50, l.systems);
    assert.equal(casterState(l.dk)!.melee.next?.spell, 990904);
    return l;
  };
  const stop = queued();
  stopAttack(stop.dk);
  assert.equal(casterState(stop.dk)!.melee.next, null);
  // Attacking again finds no spell: the next swing is white.
  startAttack(stop.dk, stop.dummy.id, 50);
  run(stop.world, stop.dk.sheet!.mainHand!.swing, stop.systems);
  assert.ok(!stop.world.events.some((e) => e.e === "spell" && e.spell === 990904));
  assert.equal(swings(stop.world.events).length, 2);
  const again = queued();
  startAttack(again.dk, again.dummy.id, 50);
  assert.equal(casterState(again.dk)!.melee.next?.spell, 990904);
  startAttack(again.dk, again.dk.id + 100, 60);
  assert.equal(casterState(again.dk)!.melee.next, null);
});

test("the slot's spell short of power: the white hit anyway (U l.2826–2830); refused otherwise (its cooldown): no swing at all", (t) => {
  variant(t, 990903, spender(0x4, { gcd: 0, gcdCategory: 0 }));
  const poor = dkLab(once(990903), { enable: true });
  poor.dk.power = 400;
  startAttack(poor.dk, poor.dummy.id, 0);
  run(poor.world, 50, poor.systems);
  poor.dk.power = 0;
  run(poor.world, poor.dk.sheet!.mainHand!.swing, poor.systems);
  assert.equal(swings(poor.world.events).length, 2);
  assert.ok(!poor.world.events.some((e) => e.e === "spell" && e.spell === 990903));
  const cooling = dkLab(once(990903), { enable: true });
  cooling.dk.power = 1000;
  startAttack(cooling.dk, cooling.dummy.id, 0);
  run(cooling.world, 50, cooling.systems);
  casterState(cooling.dk)!.cooldowns[990903] = 1e9;
  run(cooling.world, cooling.dk.sheet!.mainHand!.swing, cooling.systems);
  assert.equal(swings(cooling.world.events).length, 1);
  assert.ok(!cooling.world.events.some((e) => e.e === "spell" && e.spell === 990903));
});

test("dual wield: a white swing misses 19 % more (U l.14958–14961); a new attack's off hand waits half the main hand's base attack time (Unit::Attack U l.7254–7257)", () => {
  const { world, dk, dummy } = dkLab();
  const single = playerTable(world, dk, dummy, 0).miss;
  // A made-up second weapon (the main hand's copy): only the hands' count is the test's.
  dk.sheet = { ...dk.sheet!, offHand: { ...dk.sheet!.mainHand! } };
  assert.equal(playerTable(world, dk, dummy, 0).miss, single + 1900);
  const lab = dkLab();
  lab.dk.sheet = { ...lab.dk.sheet!, offHand: { ...lab.dk.sheet!.mainHand! } };
  enableCaster(lab.dk);
  startAttack(lab.dk, lab.dummy.id, 0);
  // int32(CalculatePct(UNIT_FIELD_BASEATTACKTIME, 50)) on the main hand's timer, 0 at a fresh attack.
  const delay = Math.trunc(f(f(lab.dk.sheet!.mainHand!.baseAttackTime * 50) / 100));
  assert.equal(casterState(lab.dk)!.melee.off, delay);
  run(lab.world, delay + 50, lab.systems);
  // The events carry their step's time: the main hand in the first step, the off hand in the step holding `delay`.
  assert.deepEqual(swings(lab.world.events).map((e) => e.t), [50, Math.ceil(delay / 50) * 50]);
});
