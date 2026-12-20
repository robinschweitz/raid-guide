// S8a1 Task 10: Aspect of the Dragonhawk held from the build (+300 RAP folded, SS l.335–420); Quick Shots 6150 (10 % on Auto Shot, +15 %
// ranged haste: SAE l.4859–4868, U l.13136–13152); Aspect of the Viper (one aspect per caster; −50 % done; HUN l.389–447's 505 mana).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { castTimeOf, damageDone } from "../src/engine/spells/damage.ts";
import { swingTime } from "../src/engine/spells/swing.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { unitRng } from "../src/engine/rng.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";

const DRAGONHAWK = 61847, QUICK_SHOTS = 6150, VIPER = 34074, VIPER_MANA = 34075, ARCANE = 49045, STEADY = 49052, AUTO = 75;

test("a runner hunter holds Dragonhawk from the build: RAP 5576 with it", () => {
  const l = hunterLab(() => null, { enable: true, keep: [DRAGONHAWK] });
  assert.ok(heldOf(l.hunter, DRAGONHAWK, l.hunter));
  assert.ok(!l.hunter.sheet!.auras.includes(DRAGONHAWK), "not a sheet passive on a runner");
  assert.equal(l.hunter.sheet!.rangedAttackPower, 5576);
});

test("Quick Shots: the timer int32(3000 × 0.95098603 × (100 / 115)²) = 2157 and Steady Shot 1438 while it is held (Advantaged State 34082 and Quick Shots)", () => {
  const l = hunterLab(() => null, { enable: true, keep: [DRAGONHAWK] });
  applyAura(l.world, l.hunter, l.hunter, spellInfo(QUICK_SHOTS), 0, unitRng(l.world, l.hunter));
  assert.ok(heldOf(l.hunter, QUICK_SHOTS, l.hunter));
  assert.equal(swingTime(l.hunter, 2), 2157);
  assert.equal(castTimeOf(l.hunter, spellInfo(STEADY)), 1438);
});

test("Quick Shots procs from Auto Shot at 10 % (spell_proc 61847, Improved Aspect of the Hawk's CHANCE_OF_SUCCESS)", () => {
  const l = hunterLab(castSequence([AUTO]), { enable: true, keep: [DRAGONHAWK], seed: 7 });
  const from = l.world.events.length;
  run(l.world, 600 * 2480, l.systems);
  const shots = eventsOf(l.world.events.slice(from), "spell").filter((e) => e.spell === AUTO && e.unit === l.hunter.id).length;
  const procs = eventsOf(l.world.events.slice(from), "aura").filter((e) => e.spell === QUICK_SHOTS && e.on && e.unit === l.hunter.id).length;
  assert.ok(shots > 500, `${shots} shots`);
  assert.ok(procs > 0.05 * shots && procs < 0.15 * shots, `${procs} of ${shots}`);
});

test("Viper replaces Dragonhawk (SPELL_SPECIFIC_ASPECT): RAP 5276, Arcane 673 (−50 %)", () => {
  const l = hunterLab(castSequence([VIPER]), { enable: true, keep: [DRAGONHAWK, VIPER] });
  run(l.world, 100, l.systems);
  assert.equal(heldOf(l.hunter, DRAGONHAWK), undefined);
  assert.ok(heldOf(l.hunter, VIPER, l.hunter));
  assert.equal(l.hunter.sheet!.rangedAttackPower, 5276);
  assert.equal(damageDone(l.world, l.hunter, l.dummy, spellInfo(ARCANE), 0, 492, "direct", 1, { spell: ARCANE, applied: [] }), 673);
});

test("Viper's proc on a shot gives CalculatePct(max mana, 3000 / 1000) mana (34075)", () => {
  const l = hunterLab(castSequence([VIPER, AUTO]), { enable: true, keep: [DRAGONHAWK, VIPER] });
  l.hunter.power = 1000;
  const from = l.world.events.length;
  run(l.world, 1000, l.systems);
  const gain = eventsOf(l.world.events.slice(from), "power").find((e) => e.spell === VIPER_MANA);
  assert.ok(gain, "a 34075 energize");
  assert.equal(gain!.amount, Math.trunc((l.hunter.maxPower! * 3) / 100));
});

test("Aspect of the Viper 34074: effect 2 is an APPLY_AURA DUMMY on the caster (SIC l.1338–1343)", () => {
  const e = spellInfo(VIPER).effects.find((x) => x.i === 2)!;
  assert.equal(e.effect, 6);
  assert.equal(e.aura, 4);
  assert.equal(e.target, 1);
});
