import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { next, unitRng } from "../src/engine/rng.ts";
import { defineSpellForTest, procOf, recordOf } from "../src/engine/spells/data.ts";
import { auraScripts, type AuraScript } from "../src/engine/spells/hooks.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { frostLab, frostSheet, heldOf } from "./frost-helpers.ts";

const RIME = 59057, FREEZING_FOG = 59052, OBLITERATE = 51425, MADE_UP = 990301;

/**
 * Rime's record and proc entry under a made-up id, at chance 100, with two made-up scripts (A, B), on Kalexand's sheet; Obliterate is
 * cast on seeds until it hits. Returns the lab after the run, or throws what the run threw.
 */
function withPair(t: { after: (f: () => void) => void }, a: AuraScript, b: AuraScript) {
  auraScripts["test_pair_a"] = a;
  auraScripts["test_pair_b"] = b;
  t.after(() => { delete auraScripts["test_pair_a"]; delete auraScripts["test_pair_b"]; });
  t.after(defineSpellForTest(MADE_UP, recordOf(RIME)!, { ...procOf(RIME)!, chance: 100 }, undefined, ["test_pair_a", "test_pair_b"]));
  for (let seed = 1; seed <= 40; seed++) {
    const sheet = frostSheet([]);
    const lab = frostLab(castSequence([OBLITERATE]), { seed, enable: true, sheet: { ...sheet, auras: [...sheet.auras, MADE_UP] } });
    run(lab.world, 100, lab.systems);
    if (eventsOf(lab.world.events, "miss").some((e) => e.spell === OBLITERATE)) continue;
    return lab;
  }
  throw new Error("40 seeds without a hit");
}

test("every check hook is called even after one returned false (SA l.2758–2772: result &= …, no short cut); the aura does not proc", (t) => {
  const calls = { a: 0, b: 0 };
  const lab = withPair(t, { casts: [], checkProc: () => (calls.a++, false) }, { casts: [], checkProc: () => (calls.b++, true) });
  assert.ok(calls.a >= 1);
  assert.equal(calls.b, calls.a);
  assert.equal(heldOf(lab.dk, FREEZING_FOG), undefined);
});

test("both checks passing: the aura procs (Freezing Fog, its default trigger)", (t) => {
  const lab = withPair(t, { casts: [], checkProc: () => true }, { casts: [], checkProc: () => true });
  assert.ok(heldOf(lab.dk, FREEZING_FOG));
});

test("two scripts of one aura that both draw in one kind of hook: an error, no order picked [I]", (t) => {
  const draw: AuraScript = { casts: [], checkProc: (c) => (next(unitRng(c.world, c.holder)), true) };
  assert.throws(() => withPair(t, draw, { ...draw }), /order of .*scripts/);
});

test("two scripts that both prevent the default: an error, no order picked [I]", (t) => {
  const prevent: AuraScript = { casts: [], effectProc: { 1: () => "prevent" } };
  assert.throws(() => withPair(t, prevent, { ...prevent }), /order of .*scripts/);
});
