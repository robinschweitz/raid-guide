// S3a2 Task 19: the relic, the two trinkets, the meta gem; held MOD_POWER_REGEN.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { healingDone } from "../src/engine/spells/heal.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { druidLab, druidSheet } from "./druid-helpers.ts";

const f = Math.fround;
const REJUVENATION = 48441, HEALING_TOUCH = 48378;

test("the relic 71178: every Rejuvenation tick adds a stack of Soothing 71184, +32 healing power a stack, up to 8", () => {
  const lab = druidLab(castSequence([{ spell: REJUVENATION, target: 1 }]), { enable: true, keep: [71178] });
  const { world, druid, tank, systems } = lab;
  run(world, 19_000, systems);
  const soothing = druid.auras.find((a) => a.spell === 71184)!;
  assert.ok(soothing, "Soothing");
  // Rejuvenation's 6 ticks over 18 s (Nature's Splendor), one stack each.
  assert.equal(soothing.stacks, 6);
  // SpellBaseHealingBonusDone (U l.9614–9642) reads the held MOD_HEALING_DONE: as the sheet's healing power + 6 × 32.
  const ht = spellInfo(HEALING_TOUCH);
  const without = { ...druid, auras: druid.auras.filter((a) => a.spell !== 71184), sheet: { ...druid.sheet!, healingPower: druid.sheet!.healingPower + 32 * 6 } };
  assert.equal(healingDone(druid, tank, ht, 0, 4000), healingDone(without, tank, ht, 0, 4000));
  assert.ok(healingDone(druid, tank, ht, 0, 4000) > healingDone({ ...druid, auras: without.auras }, tank, ht, 0, 4000));
});

test("the relic's stacks stop at 8 (StackAmount)", () => {
  // Two Rejuvenations (Valdris, the mage): 12 ticks in 18 s.
  const lab = druidLab(castSequence([{ spell: REJUVENATION, target: 1 }, { spell: REJUVENATION, target: 2 }]), { enable: true, keep: [71178] });
  run(lab.world, 19_000, lab.systems);
  assert.equal(lab.druid.auras.find((a) => a.spell === 71184)!.stacks, 8);
});

test("Althor's Abacus 71611: a heal's 30 % (cooldown 45 s) heals the raid's lowest percent within 40 yd of the healed unit (spell_item.cpp l.1897–1918)", () => {
  let procs = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const lab = druidLab(castSequence([{ spell: HEALING_TOUCH, target: 1 }, { spell: HEALING_TOUCH, target: 1 }]), { enable: true, seed, keep: [71611] });
    lab.mage.hp = Math.trunc(lab.mage.maxHp * 0.2);
    run(lab.world, 8000, lab.systems);
    const echoes = eventsOf(lab.world.events, "heal").filter((e) => e.spell === 71610);
    assert.ok(echoes.length <= 1, "its 45 s cooldown");
    for (const e of echoes) assert.equal(e.unit, lab.mage.id, "the lowest by health percent");
    procs += echoes.length;
  }
  // n = 30 seeds × 2 casts, about 15 procs expected.
  assert.ok(procs > 0);
});

test("the Coliseum trinket 67698: a mana spell's cast adds Energized 67696; the regeneration gains 16 mp5 a stack while casting (SS l.954–969)", () => {
  const lab = druidLab(castSequence([REJUVENATION, REJUVENATION, REJUVENATION].map((spell) => ({ spell, target: 1 }))), { enable: true, keep: [67698] });
  const { world, druid, systems } = lab;
  druid.power = Math.trunc(druid.maxPower! / 2);
  run(world, 4000, systems);
  const energized = druid.auras.find((a) => a.spell === 67696)!;
  assert.equal(energized.stacks, 3);
  const at = druid.power!;
  run(world, 1000, systems);
  const s = druid.sheet!;
  assert.ok(Math.abs(druid.power! - at - f(f(s.mp5Casting + 16 * 3) / 5)) <= 1, `${druid.power! - at}`);
});

test("the meta gem 55381 (the guide's gems): 5 % of spell casts (cooldown 15 s) give 600 mana", () => {
  let procs = 0, casts = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const lab = druidLab((_w, _u) => ({ spell: REJUVENATION, target: 1 }), { enable: true, seed, sheet: druidSheet([55381], { enhancements: true }) });
    assert.ok(lab.druid.sheet!.auras.includes(55381));
    run(lab.world, 14_000, lab.systems);
    casts += eventsOf(lab.world.events, "spell").filter((e) => e.spell === REJUVENATION).length;
    const gains = eventsOf(lab.world.events, "power").filter((e) => e.spell === 55382);
    assert.ok(gains.every((e) => e.amount === 600 && e.unit === lab.druid.id));
    assert.ok(gains.length <= 1, "its 15 s cooldown");
    procs += gains.length;
  }
  // n ≈ 60 seeds × 10 casts.
  assert.ok(procs > 0 && procs < casts * 0.05 + 4 * Math.sqrt(casts * 0.05), `${procs} of ${casts}`);
});
