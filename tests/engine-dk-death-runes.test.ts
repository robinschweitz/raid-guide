import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { RUNE } from "../src/engine/spells/runes.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const DEATH_STRIKE = 49924, DRM = 50034;

test("Death Rune Mastery: Death Strike's hit turns its unholy and frost runes into death runes; 30 s after the proc they go back", () => {
  for (let seed = 1; seed <= 40; seed++) {
    // Death Strike at 5 000 ms: the proc resets the passive's 30 s timer (enabled at 0, so unreset it would tick at 30 000).
    let cast = false;
    const { world, dk, systems } = dkLab((_w, u, at) => (at >= 5000 && !cast ? ((cast = true), { spell: DEATH_STRIKE, target: u.target! }) : null), { seed, enable: true, keep: [DRM] });
    run(world, 5100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === DEATH_STRIKE)) continue;
    const runes = casterState(dk)!.runes!.runes;
    // Slots 2 (unholy) and 4 (frost) went on cooldown at 5 000 (P l.13819–13827's order) and are death runes now.
    assert.deepEqual(runes.map((r) => r.type), [RUNE.BLOOD, RUNE.BLOOD, RUNE.DEATH, RUNE.UNHOLY, RUNE.DEATH, RUNE.FROST]);
    // run() counts a duration: 5 100 + 29 800 = 34 900 ms, past the unreset 30 000 and before the reset 35 000; then past it.
    run(world, 29_800, systems);
    assert.equal(runes[2]!.type, RUNE.DEATH);
    run(world, 300, systems);
    assert.deepEqual(runes.map((r) => r.type), [RUNE.BLOOD, RUNE.BLOOD, RUNE.UNHOLY, RUNE.UNHOLY, RUNE.FROST, RUNE.FROST]);
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("a missed Death Strike converts nothing: its runes' 1 500 ms is not the base cooldown, and a miss does not proc", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const { world, dk, systems } = dkLab(castSequence([DEATH_STRIKE]), { seed, enable: true, keep: [DRM] });
    run(world, 100, systems);
    if (!eventsOf(world.events, "miss").some((e) => e.spell === DEATH_STRIKE)) continue;
    assert.ok(!casterState(dk)!.runes!.runes.some((r) => r.type === RUNE.DEATH));
    return;
  }
  assert.fail("60 seeds without a miss");
});

test("a death rune spent on a hit goes back to its base type (RestoreBaseRune: a passive converter)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, systems } = dkLab(castSequence([DEATH_STRIKE, 49930, 49930, 49930]), { seed, enable: true, keep: [DRM] });
    run(world, 10_500, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === DEATH_STRIKE || e.spell === 49930)) continue;
    // Two Blood Strikes (1 500, 3 000 ms) spend both blood runes; the third waits for a rune and takes the first death rune
    // ready (slot 2, at 10 000 ms, before blood slot 0 at 11 500), in TakeRunePower's second pass; a hit restores it to unholy.
    const runes = casterState(dk)!.runes!.runes;
    assert.deepEqual([runes[2]!.type, runes[4]!.type], [RUNE.UNHOLY, RUNE.DEATH]);
    return;
  }
  assert.fail("40 seeds without four hits");
});
