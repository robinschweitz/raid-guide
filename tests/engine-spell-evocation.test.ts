import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { castSpeedOf, gcdOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState, type Decider } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { kill } from "../src/engine/combat.ts";
import { auraScripts } from "../src/engine/spells/hooks.ts";
import data from "../src/generated/characters.json" with { type: "json" };
import { casts, lab } from "./spell-helpers.ts";

const f = Math.fround;
const evocate: Decider = (_w, unit) => (unit.ai.evocated ? null : ((unit.ai.evocated = true), { spell: 12051, target: unit.target! }));
const gains = (events: Parameters<typeof eventsOf>[0]) => eventsOf(events, "power").filter((e) => e.spell === 12051);

test("Evocation: cast at its first spell update, 15 % of max mana per tick, hasted duration and amplitude (S l.3628, l.4243–4266, l.3307–3309, SAE l.645–653)", () => {
  const w = lab(evocate);
  w.mage.power = 1_000;
  const speed = castSpeedOf(w.mage);
  const every = Math.trunc(f(2000 * speed)), duration = Math.trunc(f(8000 * speed));
  run(w.world, 12_000, w.systems);
  const got = gains(w.world.events);
  assert.equal(got.length, Math.trunc(duration / every));
  for (const g of got.slice(0, -1)) assert.equal(g.amount, Math.trunc((15 * w.mage.maxPower!) / 100));
  // Prepared at 0 (the GCD), cast at the spell event 1 ms on (the channel container is not cast in prepare, S l.3817):
  // the cooldown from the cast (SendSpellCooldown in _cast, S l.4082), the channel and the aura from 1 ms.
  const state = casterState(w.mage)!;
  assert.equal(state.cooldowns[12051], 1 + 240_000);
  assert.equal(state.gcd[133], gcdOf(w.mage, spellInfo(12051)));
  assert.ok(gcdOf(w.mage, spellInfo(12051)) >= 1000);
  const spellAt = eventsOf(w.world.events, "spell").find((e) => e.spell === 12051)!;
  const channel = eventsOf(w.world.events, "cast").find((e) => e.spell === 12051)!;
  assert.equal(channel.ms, duration);
  assert.equal(spellAt.target, w.mage.id, "the self channel drops the unit target (InitExplicitTargets, S l.773–783)");
  assert.equal(state.casting, null);
  assert.ok(!w.mage.auras.some((a) => a.spell === 12051));
});

test("the channel holds the caster until its end; the decider is asked again at its end", () => {
  let asked = -1;
  const decide: Decider = (_w, unit, at) => {
    if (!unit.ai.evocated) { unit.ai.evocated = true; return { spell: 12051, target: unit.target! }; }
    if (asked < 0) asked = at;
    return null;
  };
  const w = lab(decide);
  const duration = Math.trunc(f(8000 * castSpeedOf(w.mage)));
  run(w.world, 4_000, w.systems);
  const held = w.mage.auras.find((a) => a.spell === 12051)!;
  assert.deepEqual([held.since, held.until], [1, 1 + duration]);
  assert.equal(casterState(w.mage)!.casting!.channel, "casting");
  assert.equal(w.mage.cast!.until, 1 + duration);
  run(w.world, 12_000, w.systems);
  assert.equal(asked, 1 + duration);
});

test("moving cancels the channel: its aura goes, no more ticks, the GCD stays (S l.3853–3878, U l.5268–5280)", () => {
  const w = lab(evocate);
  w.mage.power = 1_000;
  run(w.world, 4_500, w.systems);
  const before = gains(w.world.events).length;
  assert.ok(before > 0);
  w.mage.move = { kind: "point", to: { x: 5, y: 0 }, speed: 7, id: 1 };
  run(w.world, 6_000, w.systems);
  assert.equal(gains(w.world.events).length, before);
  assert.ok(!w.mage.auras.some((a) => a.spell === 12051));
  assert.equal(casterState(w.mage)!.casting, null);
  assert.equal(w.mage.cast, null);

  // Moving at once: the GCD from the prepare is not taken back (CancelGlobalCooldown is the PREPARING state's only).
  const v = lab(evocate);
  run(v.world, 100, v.systems);
  v.mage.move = { kind: "point", to: { x: 5, y: 0 }, speed: 7, id: 1 };
  run(v.world, 150, v.systems);
  const state = casterState(v.mage)!;
  assert.equal(state.casting, null);
  assert.ok(!v.mage.auras.some((a) => a.spell === 12051));
  assert.equal(state.gcd[133], gcdOf(v.mage, spellInfo(12051)));
  assert.equal(state.cooldowns[12051], 1 + 240_000, "the cooldown stays: Evocation's does not start on its event");
});

test("a channel does not begin while moving (SPELL_INTERRUPT_FLAG_MOVEMENT, S l.3688–3698): no GCD, no cooldown", () => {
  const w = lab(evocate);
  w.mage.move = { kind: "point", to: { x: 5, y: 0 }, speed: 7, id: 1 };
  run(w.world, 1_000, w.systems);
  const state = casterState(w.mage)!;
  assert.equal(state.casting, null);
  assert.equal(state.gcd[133], undefined);
  assert.equal(state.cooldowns[12051], undefined);
  assert.ok(!w.mage.auras.some((a) => a.spell === 12051));
});

/** Spies on the removal modes of Evocation's aura: a test script name in the exported data (the rule is AzerothCore's). */
function spyModes(t: { after(fn: () => void): void }): string[] {
  const modes: string[] = [];
  const scripts = (data as unknown as { spellScripts: Record<string, string[]> }).spellScripts;
  scripts[12051] = ["test_evocation_modes"];
  auraScripts["test_evocation_modes"] = { casts: [], afterRemove: { 0: (_w, _h, _a, mode) => { modes.push(mode); } } };
  t.after(() => { delete scripts[12051]; delete auraScripts["test_evocation_modes"]; });
  return modes;
}

test("death mid-channel cancels it before the death removals: its aura by cancel, no more ticks, the cooldown stays (U l.11200–11205, S l.3854–3878)", (t) => {
  const w = lab(evocate);
  w.mage.power = 1_000;
  run(w.world, 3_000, w.systems);
  assert.equal(casterState(w.mage)!.casting!.channel, "casting");
  const before = gains(w.world.events).length, gcd = casterState(w.mage)!.gcd[133];
  const modes = spyModes(t);
  const from = w.world.events.length;
  kill(w.world, w.mage);
  const after = w.world.events.slice(from);
  const off = after.findIndex((e) => e.e === "aura" && e.spell === 12051 && !e.on), death = after.findIndex((e) => e.e === "death");
  assert.ok(off >= 0 && off < death, "the channel's aura goes before the death event");
  assert.deepEqual(modes, ["cancel"]);
  run(w.world, 12_000, w.systems);
  assert.equal(gains(w.world.events).length, before);
  const state = casterState(w.mage)!;
  assert.equal(state.casting, null);
  assert.equal(state.cooldowns[12051], 1 + 240_000);
  assert.equal(state.gcd[133], gcd);
});

test("death while the channel prepares: the GCD goes back, no cooldown, no aura, no ticks (S l.3841–3842)", () => {
  const w = lab((_w, unit, at) => (at < 100 || unit.ai.evocated ? null : ((unit.ai.evocated = true), { spell: 12051, target: unit.target! })));
  w.mage.power = 1_000;
  run(w.world, 100, w.systems);
  const state = casterState(w.mage)!;
  assert.equal(state.casting!.channel, "preparing");
  assert.ok(state.gcd[133]! > 100);
  kill(w.world, w.mage);
  assert.equal(state.casting, null);
  assert.equal(state.gcd[133], 100);
  run(w.world, 10_000, w.systems);
  assert.equal(state.cooldowns[12051], undefined);
  assert.ok(!w.mage.auras.some((a) => a.spell === 12051));
  assert.equal(gains(w.world.events).length, 0);
  assert.ok(!eventsOf(w.world.events, "spell").some((e) => e.spell === 12051));
});

test("death mid-Fireball: no cost, no launch, the GCD goes back", () => {
  const w = lab(casts(42833));
  run(w.world, 500, w.systems);
  const state = casterState(w.mage)!;
  assert.equal(state.casting!.spell, 42833);
  const power = w.mage.power;
  kill(w.world, w.mage);
  assert.equal(state.casting, null);
  assert.equal(w.mage.cast, null);
  assert.equal(state.gcd[133], 500);
  run(w.world, 5_000, w.systems);
  assert.equal(w.mage.power, power);
  assert.ok(!eventsOf(w.world.events, "spell").some((e) => e.spell === 42833));
  assert.equal(state.missiles.length, 0);
  assert.equal(state.log.length, 0);
});
