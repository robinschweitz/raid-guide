import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { unitRng } from "../src/engine/rng.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { pctOfMaxHealth } from "../src/engine/spells/heal.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence, dkLab, secondDummy } from "./dk-helpers.ts";

const f = Math.fround;
const BLOOD_STRIKE = 49930, HEART_STRIKE = 55262, DEATH_STRIKE = 49924, PLAGUE_STRIKE = 49921, ICY_TOUCH = 49909, BLOOD_PLAGUE = 55078, FROST_FEVER = 55095;

/** The dummy with `n` of the DK's diseases on it (held as the runner would leave them). */
function diseased(n: 0 | 1 | 2) {
  const lab = dkLab(() => null, { enable: true });
  for (const spell of [BLOOD_PLAGUE, FROST_FEVER].slice(0, n)) lab.dummy.auras.push({ spell, until: 15_000, source: lab.dk.id, since: 0, amounts: { 0: 100 } });
  return lab;
}

/** The mean of many launch damages of a strike (its rolls in the DK's stream). */
function mean(n: 0 | 1 | 2, spell: number): number {
  const { world, dk, dummy } = diseased(n);
  const rng = unitRng(world, dk);
  let sum = 0;
  for (let i = 0; i < 2000; i++) sum += weaponEffectDamage(world, dk, dummy, spellInfo(spell), { spell, applied: [] }, rng);
  return sum / 2000;
}

test("Heart Strike: + 10 % a disease (SE l.3765–3774: Effects[EFFECT_2].CalcValue() is 10)", () => {
  const none = mean(0, HEART_STRIKE), two = mean(2, HEART_STRIKE);
  assert.ok(Math.abs(two / none - 1.2) < 0.01, `${two / none}`);
});

test("Blood Strike: + 12.5 % a disease (SE l.3716–3730: 25 × diseases / 2)", () => {
  const none = mean(0, BLOOD_STRIKE), one = mean(1, BLOOD_STRIKE);
  assert.ok(Math.abs(one / none - 1.125) < 0.01, `${one / none}`);
});

test("Heart Strike through the runner: its target and a second within 10 yd, the second at half", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dummy, systems } = dkLab(castSequence([HEART_STRIKE]), { seed, enable: true });
    const other = secondDummy(world, { x: 6, y: 0 });
    run(world, 100, systems);
    const hits = eventsOf(world.events, "damage").filter((e) => e.spell === HEART_STRIKE && !e.crit && !e.blocked);
    if (hits.length === 2) { assert.deepEqual(hits.map((e) => e.unit).sort(), [dummy.id, other.id].sort()); return; }
  }
  assert.fail("40 seeds without both targets hit");
});

test("Death Strike heals 5 % a disease × 1.5 (Improved Death Strike) through 45470, cast not triggered, before its damage (DK l.1638–1665)", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const { world, dk, systems } = dkLab(castSequence([PLAGUE_STRIKE, ICY_TOUCH, DEATH_STRIKE]), { seed, enable: true });
    dk.hp = 1000;
    run(world, 5000, systems);
    if (eventsOf(world.events, "miss").some((e) => [PLAGUE_STRIKE, ICY_TOUCH, DEATH_STRIKE].includes(e.spell))) continue;
    const heal = eventsOf(world.events, "heal").find((e) => e.spell === 45470)!;
    const bp = 2 * pctOfMaxHealth(dk, 5);
    // AddPct(bp, 50) on the int32: bp + int32(float(bp) × 50 / 100) (Util.h l.52–61).
    assert.equal(heal.amount, bp + Math.trunc(f(f(bp * 50) / 100)));
    const order = world.events.filter((e) => (e.e === "heal" && e.spell === 45470) || (e.e === "damage" && e.spell === DEATH_STRIKE)).map((e) => e.e);
    assert.deepEqual(order, ["heal", "damage"]);
    return;
  }
  assert.fail("60 seeds without three hits");
});

test("Death Strike without diseases heals nothing (count 0: bp 0)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, systems } = dkLab(castSequence([DEATH_STRIKE]), { seed, enable: true });
    dk.hp = 1000;
    run(world, 100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === DEATH_STRIKE)) continue;
    assert.ok(!eventsOf(world.events, "heal").some((e) => e.spell === 45470 && e.amount > 0));
    assert.equal(dk.hp, 1000);
    return;
  }
  assert.fail("40 seeds without a hit");
});
