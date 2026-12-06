// S12a2 Task 8: the Sigil of the Hanged Man 71226 and its Indomitable 71227, a held MOD_STAT of strength that stacks to 3.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { sheetMemo } from "../src/engine/character/sheet.ts";
import type { Aura } from "../src/engine/types.ts";
import { castSequence } from "./dk-helpers.ts";
import { frostLab, heldOf } from "./frost-helpers.ts";

const SIGIL = 71226, INDOMITABLE = 71227, OBLITERATE = 51425, FROST_STRIKE = 55268;

test("each Obliterate hit adds a stack of +73 strength (spell_proc 71226 final SP 2026_02_18_01 l.1047: Obliterate's w1 0x20000, phase HIT); the off-hand strike none", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const lab = frostLab(castSequence([OBLITERATE]), { seed, keep: [SIGIL], enable: true });
    const before = lab.dk.sheet!;
    run(lab.world, 100, lab.systems);
    if (eventsOf(lab.world.events, "miss").some((e) => e.spell === OBLITERATE)) continue;
    const held = heldOf(lab.dk, INDOMITABLE)!;
    assert.equal(held.stacks ?? 1, 1, "the triggered off-hand Obliterate does not proc it");
    assert.deepEqual(lab.dk.sheet!.stats, sheetMemo({ ...before.input, held: [{ spell: INDOMITABLE, mask: 1, amounts: { 0: 73 } }] }).stats);
    return;
  }
  assert.fail("60 seeds without an Obliterate hit");
});

test("at most 3 stacks (219 strength), refreshed to 15 s", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const lab = frostLab(castSequence([OBLITERATE]), { seed, keep: [SIGIL], enable: true });
    lab.dk.auras.push({ spell: INDOMITABLE, until: 5_000, source: lab.dk.id, since: 0, stacks: 3 } as Aura);
    run(lab.world, 100, lab.systems);
    if (eventsOf(lab.world.events, "miss").some((e) => e.spell === OBLITERATE)) continue;
    const held = heldOf(lab.dk, INDOMITABLE)!;
    assert.equal(held.stacks, 3);
    assert.ok(held.until >= 15_000);
    return;
  }
  assert.fail("60 seeds without an Obliterate hit");
});

test("Frost Strike does not proc it (not in the mask)", () => {
  const lab = frostLab(castSequence([FROST_STRIKE]), { keep: [SIGIL], enable: true });
  lab.dk.power = 1000;
  run(lab.world, 100, lab.systems);
  assert.equal(heldOf(lab.dk, INDOMITABLE), undefined);
});
