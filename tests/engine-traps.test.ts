// The hunter's traps cast by their object (17 Dec 2026; spells/traps.ts, cast.ts castFromObject, area.ts): Explosive Trap 49067 (49065's
// impact at the enemies around the object and its burning ground, a persistent area of the hunter's), Frost Trap 13809 (63487's triggers:
// 67035 at the unit and Frost Trap Aura 13810's ice slick, a persistent area of three effects whose MOD_DECREASE_SPEED the units in it hold as
// dynamic entries), and the shared trap categories (Freezing and Frost Trap 411, Immolation and Explosive Trap 1250).
import assert from "node:assert/strict";
import { test } from "node:test";
import { run } from "../src/engine/world.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { planCast } from "../src/engine/spells/castable.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { pace } from "../src/engine/movement.ts";
import { objectShape } from "../src/engine/spells/cast.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import type { Decider } from "../src/engine/spells/runner.ts";

const EXPLOSIVE_TRAP = 49067, EXPLOSIVE_TRAP_EFFECT = 49065, FROST_TRAP = 13809, FROST_TRAP_SPELL = 63487, FROST_TRAP_SLOW = 67035,
  FROST_TRAP_AURA = 13810, DUMMY_TRIGGER = 18350, FREEZING_TRAP = 14311, IMMOLATION_TRAP = 49056;

/** A decider that asks for each cast once, in order, at the first ask at or after its time. */
function once(casts: { at: number; spell: number; target: () => number }[]): Decider {
  let next = 0;
  return (_w, u, at) => {
    const c = casts[next];
    if (!c || u.kind !== "player" || at < c.at) return null;
    next++;
    return { spell: c.spell, target: c.target() };
  };
}

test("the trap objects' spells have the shapes castFromObject builds", () => {
  assert.equal(objectShape(spellInfo(EXPLOSIVE_TRAP_EFFECT)), "area");
  assert.equal(objectShape(spellInfo(FROST_TRAP_SPELL)), "triggers");
  assert.equal(objectShape(spellInfo(FROST_TRAP_AURA)), "dest");
  assert.equal(objectShape(spellInfo(FROST_TRAP_SLOW)), "unit");
  assert.equal(spellInfo(EXPLOSIVE_TRAP_EFFECT).cast.dmgClass, 1, "SPELL_DAMAGE_CLASS_MAGIC after SIC l.670–681");
});

test("Explosive Trap: the impact at the enemies within 10 yd of the object (no target reach from a GameObject), the burning ground at the object, the hunter's", () => {
  let hunterId = 0;
  const lab = hunterLab(once([{ at: 0, spell: EXPLOSIVE_TRAP, target: () => hunterId }]), { enable: true, distance: 3 });
  hunterId = lab.hunter.id;
  const { world, hunter, dummy, systems } = lab;
  // A second dummy 10.5 yd from the object (2 yd before the hunter): beyond the impact's 10 yd (the object's cast adds no target reach,
  // S l.9503–9508), within the dynamic object's 10 yd plus its combat reach (AnyAoETargetUnitInObjectRangeCheck, area.ts).
  const far = dummyModule.spawn(world, { x: 12.5, y: 0 }, Math.PI);
  assert.ok(far.combatReach > 0.5, `the dummy's combat reach ${far.combatReach}`);
  hunter.power = hunter.maxPower!;
  run(world, 5000, systems);
  const on = world.events.find((e) => e.e === "object" && e.on && e.spell === EXPLOSIVE_TRAP);
  assert.ok(on && on.e === "object" && Math.abs(on.pos.x - 2) < 1e-4, "the trap 2 yd before him");
  const cast = world.events.find((e) => e.e === "spell" && e.spell === EXPLOSIVE_TRAP_EFFECT);
  assert.ok(cast && cast.e === "spell" && cast.unit === hunter.id, "Explosive Trap Effect, the hunter's");
  assert.ok(cast.t - on.t >= 1000, "armed a second after (startDelay in combat)");
  const impact = world.events.filter((e) => e.e === "damage" && e.spell === EXPLOSIVE_TRAP_EFFECT && !e.tick);
  assert.deepEqual(impact.map((e) => e.e === "damage" && e.unit), [dummy.id], "the impact at the near dummy only");
  const area = casterState(hunter)!.areas.find((a) => a.spell === EXPLOSIVE_TRAP_EFFECT);
  assert.ok(area, "the burning ground in the hunter's areas");
  assert.ok(Math.abs(area.pos.x - 2) < 1e-4 && Math.abs(area.pos.y) < 1e-4, `at the object: ${JSON.stringify(area.pos)}`);
  assert.equal(area.every, 2000);
  assert.equal(area.total, 10, "20 s of 2 s ticks");
  assert.deepEqual([...area.targets].sort(), [dummy.id, far.id].sort(), "both dummies in the dynamic object's range");
  const ticks = world.events.filter((e) => e.e === "damage" && e.spell === EXPLOSIVE_TRAP_EFFECT && e.tick);
  assert.ok(ticks.some((e) => e.e === "damage" && e.unit === far.id) && ticks.some((e) => e.e === "damage" && e.unit === dummy.id), "the ground burns both");
  assert.equal(hunter.objects?.length ?? 0, 0, "the object gone (trap type 1)");
  run(world, 20000, systems);
  assert.ok(!casterState(hunter)!.areas.some((a) => a.spell === EXPLOSIVE_TRAP_EFFECT), "the ground gone after 20 s");
});

test("Frost Trap: 67035 at the unit, then the ice slick at the object: its slow held by the units in it (pace 0.5), its 2 s Dummy Trigger, gone after 30 s", () => {
  let hunterId = 0;
  const lab = hunterLab(once([{ at: 0, spell: FROST_TRAP, target: () => hunterId }]), { enable: true, distance: 3 });
  hunterId = lab.hunter.id;
  const { world, hunter, dummy, systems } = lab;
  hunter.power = hunter.maxPower!;
  run(world, 1600, systems);
  const cast = world.events.find((e) => e.e === "spell" && e.spell === FROST_TRAP_SPELL);
  assert.ok(cast && cast.e === "spell" && cast.unit === hunter.id && cast.target === dummy.id, "Frost Trap 63487 at the dummy, the hunter's");
  const slick = world.events.find((e) => e.e === "spell" && e.spell === FROST_TRAP_AURA);
  assert.ok(slick && slick.e === "spell" && slick.target === null && slick.at && Math.abs(slick.at.x - 2) < 1e-4, "Frost Trap Aura at the object's place");
  assert.ok(slick.t === cast.t, "both at the object's activation");
  assert.ok(world.events.some((e) => e.e === "aura" && e.on && e.spell === FROST_TRAP_SLOW && e.unit === dummy.id), "67035 on the dummy");
  const entry = dummy.auras.find((a) => a.spell === FROST_TRAP_AURA);
  assert.ok(entry && entry.dynamic && entry.source === hunter.id, "the dummy's dynamic entry, the hunter's");
  assert.equal(entry.effects, 0b101, "effects 0 (MOD_DECREASE_SPEED) and 2 (MOD_CRIT_CHANCE_FOR_CASTER); the trigger ticks from the area");
  assert.equal(entry.amounts?.[0], -50);
  assert.equal(pace(dummy), 0.5, "half speed (the strongest slow, U l.11092–11095)");
  assert.equal(pace(hunter), 1, "the hunter is no enemy of his own area");
  run(world, 4000, systems);
  const triggers = world.events.filter((e) => e.e === "spell" && e.spell === DUMMY_TRIGGER && e.target === dummy.id);
  assert.equal(triggers.length, 2, "Dummy Trigger at 2 s and 4 s");
  run(world, 26000, systems);
  assert.ok(!dummy.auras.some((a) => a.spell === FROST_TRAP_AURA), "the entry gone with the area");
  assert.equal(pace(dummy), 1);
  assert.ok(world.events.some((e) => e.e === "aura" && !e.on && e.spell === FROST_TRAP_AURA && e.unit === dummy.id), "its aura event off");
});

test("Frost Trap's slick leaves a unit that walks out (the 500 ms target map)", () => {
  let hunterId = 0;
  const lab = hunterLab(once([{ at: 0, spell: FROST_TRAP, target: () => hunterId }]), { enable: true, distance: 3 });
  hunterId = lab.hunter.id;
  const { world, hunter, dummy, systems } = lab;
  hunter.power = hunter.maxPower!;
  run(world, 1600, systems);
  assert.ok(dummy.auras.some((a) => a.spell === FROST_TRAP_AURA));
  dummy.pos = { x: 30, y: 0 };
  run(world, 600, systems);
  assert.ok(!dummy.auras.some((a) => a.spell === FROST_TRAP_AURA), "out of the slick");
  assert.equal(pace(dummy), 1);
});

test("one trap per category: Frost Trap shares Freezing Trap's cooldown (411), Explosive Trap Immolation Trap's (1250)", () => {
  let hunterId = 0;
  const lab = hunterLab(once([{ at: 0, spell: FREEZING_TRAP, target: () => hunterId }, { at: 1600, spell: IMMOLATION_TRAP, target: () => hunterId }]), { enable: true, distance: 25 });
  hunterId = lab.hunter.id;
  const { world, hunter, systems } = lab;
  hunter.power = hunter.maxPower!;
  run(world, 3500, systems);
  assert.equal(hunter.objects?.length, 2, "a Freezing and an Immolation Trap, slots 1 and 2");
  assert.equal(planCast(world, hunter, { spell: FROST_TRAP, target: hunter.id }, world.time), "cooldown");
  assert.equal(planCast(world, hunter, { spell: EXPLOSIVE_TRAP, target: hunter.id }, world.time), "cooldown");
});
