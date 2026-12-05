import { test } from "node:test";
import assert from "node:assert/strict";
import { palLab } from "./paladin-helpers.ts";
import { castSequence, secondDummy } from "./dk-helpers.ts";
import { apMultiplier, blockValueCapped, hammerOfTheRighteousBonus, shieldOfRighteousnessBonus } from "../src/engine/spells/melee.ts";
import { getAttackTime } from "../src/engine/spells/swing.ts";
import { weaponDamageRange } from "../src/engine/character/sheet.ts";
import { effectPoints, spellInfo } from "../src/engine/spells/data.ts";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";

const f = Math.fround;
const SOR = 61411, HOTR = 53595, HOLY_VENGEANCE = 31803;

test("GetShieldBlockValue(soft, hard) (Unit.h l.1190–1201): at or above the hard cap the mean of both; above the soft cap half the excess", () => {
  assert.equal(blockValueCapped(2000, 2360, 2760), 2000);
  assert.equal(blockValueCapped(2560, 2360, 2760), 2360 + 100);
  assert.equal(blockValueCapped(3000, 2360, 2760), (2360 + 2760) / 2);
  assert.equal(blockValueCapped(2561, 2360, 2760), 2360 + 100); // uint32 halving
});

test("Shield of Righteousness: + CalculatePct(the capped block value, Effects[EFFECT_1] = 100) at level 80 (SE l.663–671)", () => {
  const { pal } = palLab(() => null, { enable: true });
  const pct = effectPoints(spellInfo(SOR), 1).points;
  assert.equal(pct, 100);
  const bv = blockValueCapped(pal.sheet!.blockValue, Math.trunc(f(80 * 29.5)), Math.trunc(f(80 * 34.5)));
  assert.equal(shieldOfRighteousnessBonus(pal, spellInfo(SOR)), Math.trunc(f(f(bv * pct) / 100)));
});

test("Hammer of the Righteous: + effect 2's count × int32(the main hand's mean without TOTAL_PCT × 1000) / its attack time (SE l.641–660)", () => {
  const { pal } = palLab(() => null, { enable: true });
  const mh = pal.sheet!.mainHand!;
  const count = effectPoints(spellInfo(HOTR), 2).points;
  assert.equal(count, 4);
  // CalculateMinMaxDamage(BASE_ATTACK, normalized false, addTotalPct false) of damage slot 0; slot 1 is the item's second damage (none).
  const [min, max] = weaponDamageRange(pal.sheet!, mh, apMultiplier(mh, false), false);
  const mean = f(f(min + max) / 2);
  assert.equal(hammerOfTheRighteousBonus(pal, spellInfo(HOTR)), Math.trunc((count * Math.trunc(f(mean * 1000))) / getAttackTime(pal, 0)));
});

test("Hammer of the Righteous through the runner: its target and a chained one, one Holy Vengeance stack each (icon 3023, PAL l.1952–1956)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dummy, systems } = palLab(castSequence([HOTR]), { seed, enable: true, keep: [31801] });
    const other = secondDummy(world, { x: 5, y: 0 });
    run(world, 200, systems);
    const hits = eventsOf(world.events, "damage").filter((e) => e.spell === HOTR);
    if (hits.length < 2) continue;
    assert.deepEqual(hits.map((e) => e.unit).sort(), [dummy.id, other.id].sort());
    assert.ok(dummy.auras.some((a) => a.spell === HOLY_VENGEANCE) || eventsOf(world.events, "miss").some((e) => e.spell === HOLY_VENGEANCE && e.unit === dummy.id));
    return;
  }
  assert.fail("no chained hit in 40 seeds");
});

test("Shield of Righteousness through the runner: one hit at the target", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dummy, systems } = palLab(castSequence([SOR]), { seed, enable: true, keep: [] });
    run(world, 200, systems);
    const hits = eventsOf(world.events, "damage").filter((e) => e.spell === SOR);
    if (!hits.length) continue;
    assert.deepEqual(hits.map((e) => e.unit), [dummy.id]);
    return;
  }
  assert.fail("no hit in 40 seeds");
});
