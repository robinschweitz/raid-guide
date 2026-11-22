import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { POSITIVITY_CHECKED, procHit } from "../src/engine/spells/procs.ts";
import { defineSpellForTest, spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { castTriggered, queueCast, queueTime } from "../src/engine/spells/cast.ts";
import { auraKey } from "../src/engine/spells/mods.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { lab } from "./spell-helpers.ts";

const IGNITE = 12654;
const crit = (w: ReturnType<typeof lab>, damage: number, at: number) =>
  procHit(w.world, w.mage, w.dummy, spellInfo(42833), { spell: 42833, applied: [] }, { damage, crit: true, miss: false }, at);
/** Each Ignite tick before resist (amount + resisted) and its step time. */
const ticks = (w: ReturnType<typeof lab>) => eventsOf(w.world.events, "damage").filter((e) => e.spell === IGNITE).map((e) => ({ t: e.t, value: e.amount + (e.resisted ?? 0) }));
const applied = (w: ReturnType<typeof lab>) => eventsOf(w.world.events, "aura").filter((e) => e.spell === IGNITE && e.on).map((e) => e.t);
/** int32(CalculatePct(damage, 40) / 2) (MAGE l.748–750). */
const share = (damage: number) => Math.trunc(Math.trunc(Math.fround(Math.fround(damage * 40) / 100)) / 2);

test("the actor's queue slot (EventProcessor::CalculateQueueTime, EventProcessor.cpp l.164–167): the next multiple of 400 of its clock", () => {
  const w = lab(() => null);
  const state = casterState(w.mage)!;
  assert.deepEqual([0, 1, 399, 400, 1_000, 1_200].map((at) => queueTime(state, 400, at)), [400, 400, 400, 800, 1_200, 1_600]);
  state.eventOffset = 150;
  assert.deepEqual([0, 249, 250, 1_000].map((at) => queueTime(state, 400, at)), [250, 250, 650, 1_050]);
});

test("a crit of 10 000: Ignite at the actor's next 400 ms queue slot, two ticks of int32(10 000 × 40 / 100 / 2) = 2000 (MAGE l.744–756, U l.15957–15959)", () => {
  const w = lab(() => null);
  run(w.world, 1_000, w.systems);
  crit(w, 10_000, 1_000);          // 1000 + 400 − 1000 % 400 = 1200
  run(w.world, 6_000, w.systems);
  assert.deepEqual(applied(w), [1_200]);
  assert.deepEqual(ticks(w), [{ t: 3_200, value: 2_000 }, { t: 5_200, value: 2_000 }]);
});

test("a second crit adds the unticked rest of the running Ignite, taken at the proc (U l.15935–15946); the refresh restarts the timer", () => {
  const w = lab(() => null);
  run(w.world, 1_000, w.systems);
  crit(w, 10_000, 1_000);          // 2000 per tick from 1200: ticks at 3200 (and 5200)
  run(w.world, 3_000, w.systems);  // to 4000: one tick done
  crit(w, 5_000, 4_000);           // 1000 + 2000 × (2 − 1) / 2 = 2000, applied at 4400, timer restarted
  const queued = casterState(w.mage)!.queue;
  assert.deepEqual(queued.map((q) => [q.at, q.amounts]), [[4_400, { 0: 2_000 }]], "the rest is in the queued amount before the cast");
  run(w.world, 6_000, w.systems);
  assert.deepEqual(ticks(w), [{ t: 3_200, value: 2_000 }, { t: 6_400, value: 2_000 }, { t: 8_400, value: 2_000 }]);
});

test("munching: two crits in one queue slot take the same old Ignite; the second replaces the first", () => {
  const w = lab(() => null);
  run(w.world, 1_000, w.systems);
  crit(w, 10_000, 1_000);
  crit(w, 10_000, 1_000);          // the same ms: both see no running Ignite
  run(w.world, 6_000, w.systems);
  assert.deepEqual(ticks(w), [{ t: 3_200, value: 2_000 }, { t: 5_200, value: 2_000 }], "4000 in all, not 8000");
});

test("munching goes by the slot, not by 400 ms: 1150 and 1250 do not munch, 1250 and 1550 do", () => {
  const w = lab(() => null);
  run(w.world, 1_150, w.systems);
  crit(w, 10_000, 1_150);          // slot 1200
  run(w.world, 100, w.systems);    // Ignite 2000 × 2 applied at 1200, no tick yet
  crit(w, 10_000, 1_250);          // slot 1600: 2000 + 2000 × 2 / 2 = 4000
  run(w.world, 300, w.systems);    // to 1550: still queued
  crit(w, 10_000, 1_550);          // slot 1600 too, against the same Ignite of 1200: also 4000
  assert.deepEqual(casterState(w.mage)!.queue.map((q) => [q.at, q.amounts![0]]), [[1_600, 4_000], [1_600, 4_000]]);
  run(w.world, 5_000, w.systems);
  assert.deepEqual(applied(w), [1_200]);
  assert.deepEqual(ticks(w), [{ t: 3_600, value: 4_000 }, { t: 5_600, value: 4_000 }], "8000 in all, not 12 000");
});

test("Ignite takes no spell power and no done modifiers (SPELL_ATTR6 on a DoT, SI l.1655–1677): Playing with Fire, Molten Fury", () => {
  const w = lab(() => null);
  crit(w, 1_234, 0);
  run(w.world, 5_000, w.systems);
  assert.deepEqual(ticks(w).map((x) => x.value), [share(1_234), share(1_234)]);

  // Molten Fury's AURA_STATE_HEALTHLESS_35_PERCENT bonus (U l.8279–8287) passes the same filter.
  const low = lab(() => null);
  low.dummy.hp = Math.trunc(low.dummy.maxHp / 10);
  crit(low, 1_234, 0);
  run(low.world, 5_000, low.systems);
  assert.deepEqual(ticks(low).map((x) => x.value), [share(1_234), share(1_234)]);
});

test("Ignite's ticks take partial resists (CalcAbsorbResist U l.2359: 12654 is neither binary nor NO_CAST_LOG)", () => {
  const w = lab(() => null, { seed: 5 });
  for (let i = 0; i < 40; i++) { crit(w, 10_000, w.world.time); run(w.world, 4_400, w.systems); }
  const resisted = eventsOf(w.world.events, "damage").filter((e) => e.spell === IGNITE && e.resisted);
  assert.ok(resisted.length > 0, "a level-83 target resists part of some ticks");
});

test("Empowered Fire: each Ignite tick gives int32(base mana × 2 / 100) mana (MAGE l.1106–1115)", () => {
  const w = lab(() => null);
  w.mage.power = 1_000;
  crit(w, 10_000, 0);
  run(w.world, 5_000, w.systems);
  const gains = eventsOf(w.world.events, "power").filter((e) => e.spell === 67545).map((e) => e.amount);
  const mana = Math.trunc(Math.fround(Math.fround(w.mage.sheet!.baseMana * 2) / 100));
  assert.deepEqual(gains, [mana, mana]);
});

test("the queued Ignite carries its triggering aura entry, the running Ignite on the target (U l.15916, l.15958)", () => {
  const w = lab(() => null);
  run(w.world, 1_000, w.systems);
  crit(w, 10_000, 1_000);
  run(w.world, 300, w.systems);    // Ignite of 1200 held
  crit(w, 10_000, 1_300);          // queued for 1600 with that entry as its trigger
  const held = w.dummy.auras.find((a) => a.spell === IGNITE)!;
  assert.deepEqual(casterState(w.mage)!.queue.map((q) => [q.triggeredBy, q.trigger]), [[IGNITE, { holder: w.dummy.id, key: auraKey(w.dummy.id, held), effect: 0 }]]);
});

test("a dead caster's queued cast (Spell::CheckCast S l.5877): fails with its triggering aura held, goes through without one or once it is gone", (t) => {
  // Ignite itself has SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD (0x00800000): a dead mage's queued Ignite always lands.
  assert.equal(spellInfo(IGNITE).attributes & 0x00800000, 0x00800000);
  const dead = lab(() => null);
  run(dead.world, 1_000, dead.systems);
  crit(dead, 10_000, 1_000);
  run(dead.world, 300, dead.systems);
  crit(dead, 6_000, 1_300);        // 1200 + 2000 × 2 / 2 = 3200, with the held Ignite as trigger
  dead.mage.alive = false;
  dead.mage.hp = 0;
  run(dead.world, 300, dead.systems);
  assert.deepEqual(applied(dead), [1_200], "refreshed, not new");
  assert.equal(dead.dummy.auras.find((a) => a.spell === IGNITE)!.periodic!.amount, 3_200);

  // The rule on a made-up copy of Ignite without that attribute; the rule is AzerothCore's, only the input is made up.
  const copy = 990_654, base = spellInfo(IGNITE);
  t.after(defineSpellForTest(copy, { ...base, attributes: base.attributes & ~0x00800000 }));
  POSITIVITY_CHECKED.add(copy);
  t.after(() => { POSITIVITY_CHECKED.delete(copy); });
  const outcome = (trigger: "held" | "gone" | "none"): boolean => {
    const w = lab(() => null);
    castTriggered(w.world, w.mage, w.dummy, IGNITE, 0, { amounts: { 0: 100 } });
    const held = w.dummy.auras.find((a) => a.spell === IGNITE)!;
    queueCast(w.mage, { at: 400, spell: copy, target: w.dummy.id, amounts: { 0: 100 },
      ...(trigger === "none" ? {} : { triggeredBy: IGNITE, trigger: { holder: w.dummy.id, key: auraKey(w.dummy.id, held), effect: 0 } }) });
    if (trigger === "gone") removeAuraEntry(w.world, w.dummy, held, "default", 0);
    w.mage.alive = false;
    w.mage.hp = 0;
    run(w.world, 500, w.systems);
    return w.dummy.auras.some((a) => a.spell === copy);
  };
  assert.equal(outcome("held"), false, "SPELL_FAILED_CASTER_DEAD");
  assert.equal(outcome("gone"), true, "the entry was forgotten: triggered without a triggering aura");
  assert.equal(outcome("none"), true);
});
