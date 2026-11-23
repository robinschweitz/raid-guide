// S1c Task 2: the decider's view (spells/view.ts): what a player knows, without the launch's rolls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { step } from "../src/engine/world.ts";
import { casterState, type Decider } from "../src/engine/spells/runner.ts";
import { casterView } from "../src/engine/spells/view.ts";
import { auraDurations } from "../src/engine/spells/auras.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { travelTime } from "../src/engine/spells/cast.ts";
import { casts, lab } from "./spell-helpers.ts";

const FIREBALL = 42833, PYROBLAST = 42891, LIVING_BOMB = 55360, HOT_STREAK = 48108, IGNITE = 12654, IGNITE_TALENT = 12848;
const KIT = [FIREBALL, PYROBLAST, 42859, 42873, LIVING_BOMB, 12051];
const once = (spell: number): Decider => { let n = 0; return (_w, unit) => (n++ === 0 ? { spell, target: unit.target! } : null); };

test("own buffs with their remaining time and stacks; the sheet's passive auras have no end", () => {
  const { world, mage, dummy } = lab(() => null);
  mage.auras.push({ spell: HOT_STREAK, until: 7000, source: mage.id, since: 0 });
  const view = casterView(world, mage, dummy.id, 2000, KIT);
  assert.deepEqual(view.buffs.find((b) => b.spell === HOT_STREAK), { spell: HOT_STREAK, remains: 5000, stacks: 1 });
  assert.deepEqual(view.buffs.find((b) => b.spell === IGNITE_TALENT), { spell: IGNITE_TALENT, remains: null, stacks: 1 });
});

test("the target's debuffs from this caster only", () => {
  const { world, mage, dummy } = lab(() => null);
  dummy.auras.push({ spell: LIVING_BOMB, until: 12_000, source: mage.id, since: 0 }, { spell: 99, until: 9000, source: dummy.id });
  const view = casterView(world, mage, dummy.id, 1000, KIT);
  assert.deepEqual(view.debuffs, [{ spell: LIVING_BOMB, remains: 11_000, stacks: 1 }]);
  assert.equal(view.targetHp, 100);
});

test("a cast under way: its spell, target and end; its debuff is pending with the duration it will have", () => {
  const { world, mage, dummy, systems } = lab(once(PYROBLAST));
  step(world, systems);
  const state = casterState(mage)!;
  const view = casterView(world, mage, dummy.id, world.time, KIT);
  assert.deepEqual(view.casting, { spell: PYROBLAST, target: dummy.id, ends: state.casting!.ends });
  const lands = state.casting!.ends + travelTime(mage, dummy, spellInfo(PYROBLAST));
  assert.deepEqual(view.pending, [{ spell: PYROBLAST, remains: lands - world.time + auraDurations(mage, spellInfo(PYROBLAST)).duration, stacks: 1 }]);
  assert.equal(view.castable[FIREBALL], "casting");
});

test("a missile in flight: spell, target and landing time, never its rolls; its debuff is pending", () => {
  const { world, mage, dummy, systems } = lab(once(PYROBLAST));
  const state = casterState(mage)!;
  for (let i = 0; i < 200 && state.missiles.length === 0; i++) step(world, systems);
  const missile = state.missiles[0]!;
  const view = casterView(world, mage, dummy.id, world.time, KIT);
  assert.deepEqual(view.missiles, [{ spell: PYROBLAST, target: dummy.id, lands: missile.lands }]);
  assert.ok(!/"(miss|damage|crit|amounts)"/.test(JSON.stringify(view)), "the view holds no launch roll");
  assert.deepEqual(view.pending, [{ spell: PYROBLAST, remains: missile.lands - world.time + auraDurations(mage, spellInfo(PYROBLAST)).duration, stacks: 1 }]);
});

test("a queued Ignite: spell, target and time, not its amounts; its debuff is pending", () => {
  const { world, mage, dummy, systems } = lab(casts(FIREBALL));
  const state = casterState(mage)!;
  for (let i = 0; i < 1200 && state.queue.length === 0; i++) step(world, systems);
  assert.ok(state.queue.length > 0, "no Fireball crit in 60 s: pick a seed that crits and say so");
  const queued = state.queue[0]!;
  const view = casterView(world, mage, dummy.id, world.time, KIT);
  assert.deepEqual(view.queued[0], { spell: IGNITE, target: dummy.id, at: queued.at });
  assert.deepEqual(view.pending.find((p) => p.spell === IGNITE), { spell: IGNITE, remains: queued.at - world.time + auraDurations(mage, spellInfo(IGNITE)).duration, stacks: 1 });
});

test("cooldowns and GCD as ms left; castability for each spell asked", () => {
  const { world, mage, dummy, systems } = lab(once(LIVING_BOMB));
  step(world, systems);
  const state = casterState(mage)!;
  const view = casterView(world, mage, dummy.id, world.time, KIT);
  assert.equal(view.gcd[133], state.gcd[133]! - world.time);
  assert.equal(view.castable[FIREBALL], "gcd");
  assert.deepEqual(Object.keys(view.castable).map(Number).sort((a, b) => a - b), [...KIT].sort((a, b) => a - b));
  assert.equal(view.mana, mage.power);
  assert.equal(view.moving, false);
});

test("no target: every spell aimed at a unit is refused for its target; a self spell is not", () => {
  const { world, mage } = lab(() => null);
  const view = casterView(world, mage, null, 0, KIT);
  assert.equal(view.castable[FIREBALL], "target");
  assert.equal(view.castable[12051], null);
  assert.equal(view.targetHp, null);
});
