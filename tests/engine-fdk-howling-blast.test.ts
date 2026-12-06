import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageDone } from "../src/engine/spells/damage.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence, secondDummy } from "./dk-helpers.ts";
import { diseased, frostLab, frostSheet, without } from "./frost-helpers.ts";

const HOWLING_BLAST = 51411, MERCILESS = 49538, TUNDRA = 50130, GLACIER_ROT = 49791;

test("Howling Blast hits its target and the enemies within 10 yd of it, not those farther (53/16 at the target's place)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, dummy, systems } = frostLab(castSequence([HOWLING_BLAST]), { seed, enable: true, distance: 15 });
    const near = secondDummy(world, { x: 15, y: 8 }), far = secondDummy(world, { x: 15, y: 13 });
    run(world, 100, systems);
    const hits = eventsOf(world.events, "damage").filter((e) => e.spell === HOWLING_BLAST && e.source === dk.id).map((e) => e.unit);
    const missed = eventsOf(world.events, "miss").filter((e) => e.spell === HOWLING_BLAST).map((e) => e.unit);
    if (missed.length) continue;
    assert.deepEqual(hits.sort(), [dummy.id, near.id].sort());
    assert.ok(!hits.includes(far.id));
    return;
  }
  assert.fail("40 seeds without two hits");
});

test("Howling Blast: 8 s cooldown, one frost and one unholy rune, 15 runic power", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, systems } = frostLab(castSequence([HOWLING_BLAST]), { seed, enable: true });
    run(world, 100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === HOWLING_BLAST)) continue;
    const state = casterState(dk)!;
    // The lab casts it in its first step, at 0 (the step's events carry its end, 50): the cooldown runs from the cast (as engine-dk-blood-tap's 60_000).
    assert.equal(state.cooldowns[HOWLING_BLAST], 8000);
    // Runes 2 (unholy) and 4 (frost) spent (rune order blood 0–1, unholy 2–3, frost 4–5).
    const runes = eventsOf(world.events, "runes").find((e) => e.spell === HOWLING_BLAST)!;
    assert.deepEqual(runes.passed.map((p) => p.rune), [2, 4]);
    assert.equal(dk.power, 150);
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("its spell path takes Merciless Combat, Tundra Stalker and Glacier Rot (U l.8345–8362, l.8525–8529)", () => {
  const all = frostLab(), none = frostLab(() => null, { sheet: [MERCILESS, TUNDRA, GLACIER_ROT].reduce((s, id) => without(s, id), frostSheet([])) });
  for (const l of [all, none]) { l.dummy.hp = Math.trunc(l.dummy.maxHp * 0.3); diseased(l, 2); }
  const of = (l: typeof all) => damageDone(l.world, l.dk, l.dummy, spellInfo(HOWLING_BLAST), 1, 100_000, "direct");
  assert.ok(Math.abs(of(all) / of(none) - 1.12 * 1.15 * 1.2) < 1e-3);
});
