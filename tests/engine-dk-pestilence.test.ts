import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { castSequence, dkLab, dkSheet, secondDummy } from "./dk-helpers.ts";

const PLAGUE_STRIKE = 49921, ICY_TOUCH = 49909, PESTILENCE = 50842, BLOOD_PLAGUE = 55078, FROST_FEVER = 55095, ICY_TALONS_BUFF = 58578;

test("Pestilence's record: three effects with three targets (SIC l.840–844), its script, both glyphs in the premade", () => {
  const spell = spellInfo(PESTILENCE);
  assert.deepEqual(spell.effects.map((e) => [e.i, e.effect, e.target, e.targetB]), [[0, 3, 6, 0], [1, 3, 47, 0], [2, 77, 53, 16]]);
  assert.equal(spell.effects[2]!.radius, 10);
  const sheet = dkSheet();
  assert.ok(sheet.auras.includes(63334), "the Glyph of Disease");
  const { dk } = dkLab();
  assert.equal(applyModF(dk, spell, OP.RADIUS, 10), 15, "the Glyph of Pestilence's +5 yd");
});

test("Pestilence spreads the explicit target's diseases to the enemies within 15 yd (10 + the Glyph of Pestilence's 5) of it", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const { world, dk, dummy, systems } = dkLab(castSequence([PLAGUE_STRIKE, ICY_TOUCH, PESTILENCE]), { seed, enable: true });
    const near = secondDummy(world, { x: 3, y: 14 });
    const far = secondDummy(world, { x: 3, y: 40 });
    run(world, 3100, systems);
    if (eventsOf(world.events, "miss").length) continue;
    const of = (u: typeof dk, spell: number) => u.auras.some((a) => a.spell === spell && a.source === dk.id);
    assert.ok(of(near, BLOOD_PLAGUE) && of(near, FROST_FEVER), "spread to the near dummy (14 yd + its combat reach)");
    assert.ok(!of(far, BLOOD_PLAGUE) && !of(far, FROST_FEVER));
    assert.ok(of(dummy, BLOOD_PLAGUE));
    return;
  }
  assert.fail("60 seeds without three hits and two spreads");
});

test("with the Glyph of Disease the explicit target's diseases are refreshed: full duration, ticks from 0; Icy Talons' buff with Frost Fever", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const { world, dk, dummy, systems } = dkLab(castSequence([PLAGUE_STRIKE, ICY_TOUCH, 49930, PESTILENCE]), { seed, enable: true });
    run(world, 4600, systems);
    if (eventsOf(world.events, "miss").length) continue;
    const plague = dummy.auras.find((a) => a.spell === BLOOD_PLAGUE && a.source === dk.id)!;
    // The cast's exact ms (the runner's log; a stream event carries its step's time).
    const at = casterState(dk)!.log.find((l) => l.spell === PESTILENCE)!.launched;
    // RefreshDuration: until = the cast's ms + the aura's max duration (with Epidemic's spell mod, kept at its apply).
    assert.equal(plague.until, at + plague.max!);
    assert.ok(plague.max! > 15_000, "Blood Plague's 15 s with the caster's duration mod (Epidemic)");
    assert.equal(plague.periodic!.tick, 0);
    // The script's CastSpell of the held Icy Talons rank's trigger refreshes the buff (20 s from the cast; a refresh logs no aura event).
    assert.equal(dk.auras.find((a) => a.spell === ICY_TALONS_BUFF)!.until, at + 20_000);
    return;
  }
  assert.fail("60 seeds without four hits");
});

test("Pestilence at a target without the caster's diseases does nothing but its cost (one blood rune, 10 runic power)", () => {
  const { world, dk, systems } = dkLab(castSequence([PESTILENCE]), { enable: true });
  const near = secondDummy(world, { x: 3, y: 8 });
  run(world, 50, systems);
  assert.equal(near.auras.length, 0);
  if (!eventsOf(world.events, "miss").length) assert.equal(dk.power, 100);
});
