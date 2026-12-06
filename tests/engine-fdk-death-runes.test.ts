import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { RUNE } from "../src/engine/spells/runes.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { frostLab } from "./frost-helpers.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";

const BOTN = 54637, BLOOD_STRIKE = 49930, PESTILENCE = 50842, PLAGUE_STRIKE = 49921, ICY_TOUCH = 49909;

test("Blood of the North: Blood Strike's hit turns the blood rune it spent into a death rune (DK l.2696–2709, icon 3041)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, systems } = frostLab(castSequence([BLOOD_STRIKE]), { seed, enable: true, keep: [BOTN] });
    run(world, 100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === BLOOD_STRIKE)) continue;
    assert.deepEqual(casterState(dk)!.runes!.runes.map((r) => r.type), [RUNE.DEATH, RUNE.BLOOD, RUNE.UNHOLY, RUNE.UNHOLY, RUNE.FROST, RUNE.FROST]);
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("Pestilence procs it too (w1 0x10000)", () => {
  // The diseases are the DK's own casts (as engine-dk-pestilence's): the Glyph of Disease refreshes them, which needs runner auras
  // (a maximum duration), not diseased()'s placed ones. Plague Strike takes an unholy rune, Icy Touch a frost one, Pestilence blood rune 0.
  for (let seed = 1; seed <= 60; seed++) {
    const lab = frostLab(castSequence([PLAGUE_STRIKE, ICY_TOUCH, PESTILENCE]), { seed, enable: true, keep: [BOTN] });
    run(lab.world, 3100, lab.systems);
    if (eventsOf(lab.world.events, "miss").length) continue;
    assert.ok(eventsOf(lab.world.events, "spell").some((e) => e.spell === PESTILENCE));
    assert.equal(casterState(lab.dk)!.runes!.runes[0]!.type, RUNE.DEATH);
    return;
  }
  assert.fail("60 seeds without three hits");
});

test("a missed Blood Strike converts nothing (the rune's miss cooldown is not its base cooldown)", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { world, dk, systems } = frostLab(castSequence([BLOOD_STRIKE]), { seed, enable: true, keep: [BOTN] });
    run(world, 100, systems);
    if (!eventsOf(world.events, "miss").some((e) => e.spell === BLOOD_STRIKE)) continue;
    assert.ok(!casterState(dk)!.runes!.runes.some((r) => r.type === RUNE.DEATH));
    return;
  }
  assert.fail("200 seeds without a miss");
});

test("the kit so far enables with every S12a1 proc kept (the S12a2 ones out)", () => {
  const lab = frostLab(() => null, { keep: [BOTN, 51130, 51124, 59057, 66192, 50115, 50887] });
  enableCaster(lab.dk);
});
