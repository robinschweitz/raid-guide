import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState, enableCaster } from "../src/engine/spells/runner.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { powerCostOf, threatOf } from "../src/engine/spells/damage.ts";
import { addThreat } from "../src/engine/combat.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";

const f = Math.fround;
const REJUVENATION = 48441, INNERVATE = 29166;
/** int32(CalculatePct(3496, 225) / GetTotalTicks 10) (D l.623–628). */
const INNERVATE_TICK = Math.trunc(Math.trunc(f(f(3496 * 225) / 100)) / 10);

test("Rejuvenation's cost: int32(3496 × 18 / 100) with the COST mods, Moonglow and Tree of Life's 5420 (SI l.2852, l.2891–2893)", () => {
  const { druid } = druidLab(() => null, { enable: true });
  assert.equal(druid.sheet!.baseMana, 3496);
  const base = Math.trunc(f(f(3496 * spellInfo(REJUVENATION).cast.manaCostPct) / 100));
  assert.equal(spellInfo(REJUVENATION).cast.manaCostPct, 18);
  assert.equal(powerCostOf(druid, spellInfo(REJUVENATION)), Math.trunc(applyModF(druid, spellInfo(REJUVENATION), OP.COST, base)));
  assert.ok(powerCostOf(druid, spellInfo(REJUVENATION)) < base, "Moonglow and Tree of Life lower it");
});

test("the sheet's regeneration against the reference server: Intensity's 50 % while casting (fixture druid-healer)", () => {
  const fx = JSON.parse(readFileSync("tests/fixtures/sheets/druid-healer.json", "utf8"));
  // Master Shapeshifter's Tree buff 48422 (MOD_HEALING_DONE_PERCENT 136 only: no regeneration) is exported with its rules in S3a2 Task 10.
  const buffs = (fx.buffs as number[]).filter((id) => id !== 48422);
  const sheet = sheetOf({ cls: "druid", role: "healer", race: 4, icc: false, buffs, enhancements: false });
  assert.ok(Math.abs(sheet.mp5Casting - fx.stats.mp5Casting) < 0.01, `${sheet.mp5Casting}`);
  assert.ok(Math.abs(sheet.mp5Resting - fx.stats.mp5Resting) < 0.01, `${sheet.mp5Resting}`);
});

test("the five-second rule: the casting rate for 5000 ms after a spend, then the resting rate, at every update (P l.1920–1928)", () => {
  const lab = druidLab(castOnce(REJUVENATION, () => lab.tank), { enable: true });
  const { world, druid, systems } = lab;
  // Half mana: from the full bar the 436 spent come back within 5 s (the plan's test started full and capped).
  druid.power = Math.trunc(druid.maxPower! / 2);
  run(world, 100, systems);
  const after = druid.power!;
  assert.ok(after < druid.maxPower!, "the cast spent mana");
  run(world, 4900, systems);
  const casting = druid.power! - after;
  const s = druid.sheet!;
  // The update at 5000 ms credits its 50 ms at the resting rate: getMSTimeDiff(lastManaUse, now) < 5000 is false then (U l.13330–13333),
  // so 4850 ms casting and 50 ms resting.
  assert.ok(Math.abs(casting - (s.mp5Casting / 5 * 4.85 + s.mp5Resting / 5 * 0.05)) <= 1, `${casting}`);
  run(world, 5000, systems);
  assert.ok(Math.abs(druid.power! - after - casting - s.mp5Resting / 5 * 5) <= 2 || druid.power === druid.maxPower);
});

test("Innervate: 225 % of the caster's base mana over 10 one-second ticks, int32 each (D l.623–628), at its holder", () => {
  const lab = druidLab(castOnce(INNERVATE, () => lab.druid), { enable: true });
  const { world, druid, systems } = lab;
  druid.power = 0;
  casterState(druid)!.lastSpend = 0;
  run(world, 11_000, systems);
  const ticks = eventsOf(world.events, "power").filter((e) => e.spell === INNERVATE);
  assert.equal(ticks.length, 10);
  assert.ok(ticks.every((e) => e.amount === INNERVATE_TICK), `${ticks.map((e) => e.amount)}`);
  assert.equal(INNERVATE_TICK, 786);
});

test("Innervate at the mage: the druid's base mana's share; its threat 0.5 × the gain, forwarded without modifiers (SAE l.6873)", () => {
  const lab = druidLab(castOnce(INNERVATE, () => lab.mage), { enable: true });
  const { world, druid, mage, dummy, systems } = lab;
  // The mage on the runner too (a runner unit's mana: cast.ts's energize needs its power type), on the dummy's list.
  enableCaster(mage);
  mage.power = 0;
  addThreat(dummy, mage, 1, { ignoreModifiers: true });
  const before = dummy.threat[druid.id] ?? 0;
  run(world, 11_000, systems);
  const ticks = eventsOf(world.events, "power").filter((e) => e.spell === INNERVATE && e.unit === mage.id);
  assert.equal(ticks.length, 10);
  assert.ok(ticks.every((e) => e.amount === INNERVATE_TICK));
  // The energize ticks' threat (the mage's gain, never capped here) without modifiers, plus Innervate's SpellLevel 40 with them.
  const gained = ticks.reduce((a, e) => a + e.amount, 0);
  const expected = f(before + f(gained * 0.5) + threatOf(druid, spellInfo(INNERVATE), 40));
  assert.ok(Math.abs((dummy.threat[druid.id] ?? 0) - expected) < 1, `${dummy.threat[druid.id]} vs ${expected}`);
});

test("Innervate at a Death Knight: its ONLY_IN_SPELLBOOK_UNTIL_LEARNED attribute passes the active power (SAE l.6848), his maximum mana 0 stops it (l.6851)", () => {
  const lab = druidLab(castOnce(INNERVATE, () => lab.tank), { enable: true });
  const { world, tank, systems } = lab;
  enableCaster(tank);
  assert.equal(tank.sheet!.maxMana, 0);
  run(world, 11_000, systems);
  assert.equal(tank.power, 0, "no mana into his runic power");
  assert.equal(eventsOf(world.events, "power").filter((e) => e.spell === INNERVATE).length, 0);
  assert.ok(tank.auras.some((a) => a.spell === INNERVATE) || eventsOf(world.events, "aura").some((e) => e.spell === INNERVATE && e.unit === tank.id));
});
