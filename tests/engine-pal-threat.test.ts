import { test } from "node:test";
import assert from "node:assert/strict";
import { palLab } from "./paladin-helpers.ts";
import { schoolThreatFactor } from "../src/engine/spells/threat.ts";
import { threatOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { swing } from "../src/engine/spells/melee.ts";

const f = Math.fround;
const RIGHTEOUS_FURY = 25780, CONSECRATION = 48819, HOLY = 2, NORMAL = 1;

test("Righteous Fury is the sheet's self buff: MOD_THREAT +80 for holy (misc 2)", () => {
  const { pal } = palLab();
  const e = pal.sheet!.auraEffects.find((x) => x.spell === RIGHTEOUS_FURY && x.i === 0)!;
  assert.equal(e.aura, 10);
  assert.equal(e.misc, HOLY);
  assert.equal(e.amount, 80);
});

test("the school factor: holy × 1.8, physical × 1 (TM l.733–753, l.836–841)", () => {
  const { pal } = palLab();
  assert.equal(schoolThreatFactor(pal, HOLY), f(1.8));
  assert.equal(schoolThreatFactor(pal, NORMAL), 1);
});

test("a holy spell's damage threat is × 1.8 under Righteous Fury (TM l.716–770)", () => {
  const { pal } = palLab();
  assert.equal(threatOf(pal, spellInfo(CONSECRATION), 1000), f(f(1000) * f(1.8)));
});

test("a white swing's threat is × 1 under Righteous Fury: physical (meleeThreat, TM l.716–768 with no spell)", () => {
  let hits = 0;
  for (let seed = 1; seed <= 20 && hits < 3; seed++) {
    const { world, pal, dummy } = palLab(() => null, { enable: true, keep: [], seed });
    delete dummy.keepsHealth; // a creature that takes damage, so DealDamage adds the threat (U l.1277–1280)
    const before = dummy.threat[pal.id] ?? 0;
    const r = swing(world, pal, dummy, 0, world.time);
    if (r.damage <= 0) continue;
    hits++;
    assert.equal(f((dummy.threat[pal.id] ?? 0) - before), f(r.damage));
  }
  assert.ok(hits > 0, "no swing hit");
});

test("Improved Righteous Fury: 25780 effect 1 (MOD_DAMAGE_PERCENT_TAKEN) at −6 through the talent's SPELLMOD_EFFECT2 (20470 rank 3)", () => {
  const { pal } = palLab();
  const e = pal.sheet!.auraEffects.find((x) => x.spell === RIGHTEOUS_FURY && x.i === 1)!;
  assert.equal(e.aura, 87);
  assert.equal(e.amount, -6);
});
