import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { frostLab, heldOf } from "./frost-helpers.ts";
import type { Aura } from "../src/engine/types.ts";

const RIME = 59057, FREEZING_FOG = 59052, CHILL = 50115, TOT = 66192, OBLITERATE = 51425, HOWLING_BLAST = 51411, BLOOD_STRIKE = 49930;

test("Rime: an Obliterate hit can reset Howling Blast's cooldown and give Freezing Fog (both scripts' hooks run)", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const lab = frostLab(castSequence([OBLITERATE]), { seed, enable: true, keep: [RIME, TOT] });
    casterState(lab.dk)!.cooldowns[HOWLING_BLAST] = 60_000;
    run(lab.world, 100, lab.systems);
    if (!heldOf(lab.dk, FREEZING_FOG)) continue;
    assert.equal(casterState(lab.dk)!.cooldowns[HOWLING_BLAST] ?? 0, 0, "RemoveSpellCooldown (DK l.2742–2747, P l.3705)");
    return;
  }
  assert.fail("200 seeds without a Rime proc (15 %)");
});

test("Rime procs from Obliterate only (spell_proc −49188's mask w1 0x20000), never from Blood Strike", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const lab = frostLab(castSequence([BLOOD_STRIKE]), { seed, enable: true, keep: [RIME] });
    run(lab.world, 100, lab.systems);
    assert.equal(heldOf(lab.dk, FREEZING_FOG), undefined);
  }
});

test("Freezing Fog: Howling Blast costs no rune, still gives 15 runic power (S l.5674–5676, l.5728–5731), and spends the charge", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const lab = frostLab(castSequence([HOWLING_BLAST]), { seed, enable: true });
    lab.dk.auras.push({ spell: FREEZING_FOG, until: 15_000, source: lab.dk.id, since: 0, charges: 1 } as Aura);
    run(lab.world, 100, lab.systems);
    if (eventsOf(lab.world.events, "miss").some((e) => e.spell === HOWLING_BLAST)) continue;
    assert.ok(casterState(lab.dk)!.runes!.runes.every((r) => r.readyAt <= lab.world.time), "no rune spent (every rune ready)");
    assert.equal(lab.dk.power, 150);
    assert.equal(heldOf(lab.dk, FREEZING_FOG), undefined);
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("Chill of the Grave: Obliterate's hit gives 5 more runic power (50480); the off-hand strike does not (triggered)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const lab = frostLab(castSequence([OBLITERATE]), { seed, enable: true, keep: [CHILL, TOT] });
    run(lab.world, 100, lab.systems);
    if (eventsOf(lab.world.events, "miss").some((e) => e.spell === OBLITERATE)) continue;
    assert.equal(lab.dk.power, 200);
    return;
  }
  assert.fail("40 seeds without a hit");
});
