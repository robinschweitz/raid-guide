// S12a2 Task 9: Death's Verdict 67702 (spell_item_death_choice): Paragon of strength 67708 or of agility 67703, whichever stat is higher.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { deathChoiceSpell } from "../src/engine/spells/scripts/items.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import { castSequence } from "./dk-helpers.ts";
import { frostLab } from "./frost-helpers.ts";

const VERDICT = 67702, PARAGON_STR = 67708, PARAGON_AGI = 67703, FROST_STRIKE = 55268;

test("the normal trinket casts 67708 when strength > agility, else 67703 (ITM l.4603–4608)", () => {
  assert.equal(deathChoiceSpell(VERDICT, 2000, 1000), PARAGON_STR);
  assert.equal(deathChoiceSpell(VERDICT, 1000, 1000), PARAGON_AGI, "not greater: agility");
  assert.equal(deathChoiceSpell(VERDICT, 900, 1000), PARAGON_AGI);
});

test("the heroic trinket 67771 casts its own pair: 67773 when strength > agility, else 67772 (ITM l.4609–4614)", () => {
  assert.equal(deathChoiceSpell(67771, 2000, 1000), 67773);
  assert.equal(deathChoiceSpell(67771, 1000, 1000), 67772);
  assert.throws(() => deathChoiceSpell(71402, 1, 0));
});

test("Kalexand's procs give Paragon of strength (67708: +450, MOD_STAT 0) for 15 s, at least 45 s apart (spell_proc 67702 final SP 2026_02_18_01 l.1018: cooldown 45 000)", () => {
  let procs = 0;
  for (let seed = 1; seed <= 5; seed++) {
    const lab = frostLab(() => null, { seed, keep: [VERDICT], enable: true });
    startAttack(lab.dk, lab.dummy.id, 0);
    run(lab.world, 120_000, lab.systems);
    const on = eventsOf(lab.world.events, "aura").filter((e) => e.on && (e.spell === PARAGON_STR || e.spell === PARAGON_AGI));
    assert.ok(on.every((e) => e.spell === PARAGON_STR));
    // Each lasts 15 s (67708's duration) unless the run ends first.
    const off = eventsOf(lab.world.events, "aura").filter((e) => !e.on && e.spell === PARAGON_STR);
    for (const e of on) if (e.t + 15_000 <= 120_000) assert.ok(off.some((o) => o.t - e.t >= 14_900 && o.t - e.t <= 15_100), `on at ${e.t}`);
    for (let i = 1; i < on.length; i++) assert.ok(on[i]!.t - on[i - 1]!.t >= 45_000);
    procs += on.length;
  }
  assert.ok(procs >= 5);
});

test("a frost hit does not proc it (SchoolMask 1)", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const lab = frostLab(castSequence([FROST_STRIKE]), { seed, keep: [VERDICT], enable: true });
    lab.dk.power = 1000;
    run(lab.world, 100, lab.systems);
    assert.equal(eventsOf(lab.world.events, "aura").filter((e) => e.spell === PARAGON_STR).length, 0);
  }
});
