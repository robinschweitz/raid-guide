// S8a1 Task 9: Hunter's Mark (its corrections SIC l.664–668; +500 RAP for ranged attackers, U l.8661–8676, l.9993–10018), Marked for Death
// (U l.8379–8388, l.10096–10106).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { ATTR, hasAttr, spellInfo } from "../src/engine/spells/data.ts";
import { damageDone } from "../src/engine/spells/damage.ts";
import { weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { castSequence } from "./dk-helpers.ts";
import { drawFor, scripted } from "./scripted-rng.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";

const MARK = 53338, STEADY = 49052, AIMED = 49050;
const f = Math.fround;

test("Hunter's Mark 53338: magic damage class, always hits (SIC l.664–668)", () => {
  const s = spellInfo(MARK);
  assert.equal(s.cast.dmgClass, 1);
  assert.ok(hasAttr(s, ATTR.ALWAYS_HIT));
});

function marked() {
  const l = hunterLab(castSequence([MARK]), { enable: true });
  run(l.world, 1000, l.systems);
  assert.ok(heldOf(l.dummy, MARK, l.hunter), "the Mark is on the dummy");
  return l;
}

test("Steady Shot at a marked target: 0.1 × (500 + 5576) = 607, and Marked for Death's 5 %", () => {
  const l = marked();
  const done = damageDone(l.world, l.hunter, l.dummy, spellInfo(STEADY), 0, 1214, "direct", 1, { spell: STEADY, applied: [] });
  const mod = f(f(1.05) + f(f(f(1.05) * 5) / 100));
  assert.equal(done, Math.trunc(f(f(1214 + 607) * mod)));
  assert.equal(done, 2007);
});

test("Aimed Shot at a marked target: (k + int32(408 × 1.05) + int32(500 / 14 × 2.8)) (MeleeDamageBonusDone's flat, U l.9993–10018), × 1.05 Marked for Death, × 1.12 Barrage", () => {
  const l = marked();
  const d = weaponEffectDamage(l.world, l.hunter, l.dummy, spellInfo(AIMED), { spell: AIMED, applied: [] }, scripted([drawFor(2162, 2435, 2162)]));
  assert.equal(d, 3163);
});
