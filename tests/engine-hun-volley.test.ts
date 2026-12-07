// S8a2 Task 13: Volley 58434: a channel at a destination (effect 0 the dynamic object's DUMMY area, effect 1 PERIODIC_TRIGGER_SPELL of 58433 on
// the hunter); SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC hastes the channel and the amplitude (S l.4255–4258, SAE l.648–651) but not the dynamic
// object's aura (Aura::Aura SA l.370–371); the tick 58433 hits the enemies within 8 yd of the channel's destination (SelectImplicitChannelTargets
// S l.1121–1123). Its SPELL_ATTR2_DO_NOT_RESET_COMBAT_TIMERS holds the ranged timer while the channel is active (Unit::Update U l.592–633).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { castSpeedOf, damageDone } from "../src/engine/spells/damage.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { cancelCast } from "../src/engine/spells/cast.ts";
import { autoShotDue } from "../src/engine/spells/autoRepeat.ts";
import { swingTime } from "../src/engine/spells/swing.ts";
import { castSequence, secondDummy } from "./dk-helpers.ts";
import { hunterLab } from "./hunter-helpers.ts";

const VOLLEY = 58434, TICK = 58433, AUTO_SHOT = 75;
const f = Math.fround;

test("one tick's done damage: (353 + int32(0.0837 × 5576)) × Barrage's 1.12 × Ranged Weapon Specialization's 1.05 = 963", () => {
  const l = hunterLab();
  assert.equal(damageDone(l.world, l.hunter, l.dummy, spellInfo(TICK), 0, 353, "direct", 1, { spell: TICK, applied: [] }), 963);
});

test("the channel lasts int32(6000 × cast speed), ticks every int32(1000 × cast speed): six ticks at the dummy and one beside it, none beyond 8 yd", () => {
  const l = hunterLab(castSequence([VOLLEY]), { enable: true });
  const near = secondDummy(l.world, { x: 30, y: 0 }), far = secondDummy(l.world, { x: 25, y: 12 });
  run(l.world, 50, l.systems);
  const casting = casterState(l.hunter)!.casting!;
  const speed = castSpeedOf(l.hunter);
  assert.equal(casting.channel, "casting");
  assert.equal(casting.ends - casting.started, Math.trunc(f(6000 * speed)));
  const every = Math.trunc(f(1000 * speed));
  run(l.world, 7000, l.systems);
  for (const unit of [l.dummy, near]) {
    const ticks = eventsOf(l.world.events, "damage").filter((e) => e.spell === TICK && e.unit === unit.id).map((e) => e.t);
    assert.equal(ticks.length, 6, `${unit.name}`);
  }
  assert.equal(eventsOf(l.world.events, "damage").filter((e) => e.spell === TICK && e.unit === far.id).length, 0);
  // The ticks' casts at started + k × every (the stream stamps each step's end).
  const casts = eventsOf(l.world.events, "spell").filter((e) => e.spell === TICK).map((e) => e.t);
  assert.deepEqual(casts, [1, 2, 3, 4, 5, 6].map((k) => Math.ceil((casting.started + k * every) / 50) * 50));
});

test("the dynamic object's DUMMY aura: on the dummy for the unhasted 6 s, no tick of its own", () => {
  const l = hunterLab(castSequence([VOLLEY]), { enable: true });
  run(l.world, 50, l.systems);
  const started = casterState(l.hunter)!.casting!.started;
  run(l.world, 7000, l.systems);
  const marks = eventsOf(l.world.events, "aura").filter((e) => e.spell === VOLLEY && e.unit === l.dummy.id).map((e) => [e.on, e.t]);
  assert.deepEqual(marks, [[true, 50], [false, Math.ceil((started + 6000) / 50) * 50]]);
});

test("the ranged timer stands still while the channel is active: the next Auto Shot comes the channel's length later", () => {
  const l = hunterLab(castSequence([AUTO_SHOT, VOLLEY]), { enable: true });
  run(l.world, 50, l.systems);
  const state = casterState(l.hunter)!;
  const casting = state.casting!;
  const due = state.melee.ranged;
  assert.ok(due > casting.started, "the shot at 0 reset the timer");
  assert.equal(state.melee.rangedHeld, casting.started);
  assert.equal(autoShotDue(l.world, l.hunter, state), null);
  run(l.world, casting.ends - l.world.time + 50, l.systems);
  assert.equal(state.melee.rangedHeld, undefined);
  assert.equal(state.melee.ranged, due + (casting.ends - casting.started));
  const shots = eventsOf(l.world.events, "spell").filter((e) => e.spell === AUTO_SHOT).map((e) => e.t);
  assert.equal(shots.length, 1, "no Auto Shot inside the channel");
  run(l.world, 4000, l.systems);
  // The second shot at the released timer (the stream stamps the step's end).
  assert.equal(eventsOf(l.world.events, "spell").filter((e) => e.spell === AUTO_SHOT)[1]!.t, Math.ceil((due + casting.ends - casting.started) / 50) * 50);
});

test("a cancel releases the timer by the time held and takes the dynamic object at once (Spell::cancel's RemoveDynObject, S l.3886–3891)", () => {
  const l = hunterLab(castSequence([AUTO_SHOT, VOLLEY]), { enable: true });
  run(l.world, 50, l.systems);
  const state = casterState(l.hunter)!;
  const started = state.casting!.started, due = state.melee.ranged;
  run(l.world, 1950, l.systems);
  cancelCast(l.world, l.hunter, 2000);
  assert.equal(state.melee.ranged, due + (2000 - started));
  assert.equal(state.areas.length, 0);
  assert.deepEqual(eventsOf(l.world.events, "aura").filter((e) => e.spell === VOLLEY && e.unit === l.dummy.id).map((e) => e.on), [true, false]);
});

test("a timer at 0 when the channel starts stays ready (the channel blocks no Auto Shot, U l.4061): the shot comes, its new timer stands still", () => {
  const l = hunterLab(castSequence([AUTO_SHOT, VOLLEY]), { enable: true });
  run(l.world, 50, l.systems);
  const state = casterState(l.hunter)!;
  const casting = state.casting!;
  // As if the timer had reached 0 just before the channel's start (the shot then comes at that ms, already past).
  state.melee.ranged = casting.started - 1;
  run(l.world, 50, l.systems);
  const shots = eventsOf(l.world.events, "spell").filter((e) => e.spell === AUTO_SHOT);
  assert.equal(shots.length, 2, "the second shot inside the channel");
  // The shot's time from its reset timer (resetAttackTimer: the shot's ms + the ranged swing time); the hold starts again there.
  const shotAt = state.melee.ranged - swingTime(l.hunter, 2);
  assert.equal(shotAt, casting.started - 1);
  assert.equal(state.melee.rangedHeld, shotAt);
  const due = state.melee.ranged;
  run(l.world, casting.ends - l.world.time + 50, l.systems);
  assert.equal(state.melee.ranged, due + (casting.ends - shotAt));
});

test("spell_hun_volley_trigger (HUN l.1165–1212): the first tick sends the wolf at the first unit of its area list", () => {
  const l = hunterLab(castSequence([VOLLEY]), { enable: true, pet: true, autocast: false });
  // A Volley at a point is no unit target: the cast itself sends nobody (Spell::_cast S l.3966–3976 needs a unit).
  run(l.world, 50, l.systems);
  assert.equal(casterState(l.pet!)!.melee.target, null);
  run(l.world, 1000, l.systems);
  assert.equal(casterState(l.pet!)!.melee.target, l.dummy.id);
});
