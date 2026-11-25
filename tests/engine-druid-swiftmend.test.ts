import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { canCast, casterState } from "../src/engine/spells/runner.ts";
import { applyModF, auraProductF, OP } from "../src/engine/spells/mods.ts";
import { healingTaken } from "../src/engine/spells/heal.ts";
import { castSequence } from "./dk-helpers.ts";
import { druidLab, druidSheet } from "./druid-helpers.ts";

const f = Math.fround;
const REJUVENATION = 48441, REGROWTH = 48443, SWIFTMEND = 18562, GLYPH = 54824;

test("Swiftmend needs AURA_STATE_SWIFTMEND on the target (SI l.1850–1851): refused without a Rejuvenation or Regrowth", () => {
  const { world, druid, tank } = druidLab(() => null, { enable: true });
  assert.deepEqual(spellInfo(SWIFTMEND).cast.auraStates, [0, 15, 0, 0]);
  assert.equal(canCast(world, druid, { spell: SWIFTMEND, target: tank.id }, 0), "aura");
});

test("Swiftmend heals 4 Rejuvenation ticks (the tick × done percent, taken DOT), + 1, × Genesis's DAMAGE; the glyph keeps the HoT (SE l.1577–1635)", () => {
  const lab = druidLab(castSequence([{ spell: REJUVENATION, target: 1 }, { spell: SWIFTMEND, target: 1 }]), { enable: true });
  const { world, druid, tank, systems } = lab;
  run(world, 2000, systems);
  const held = tank.auras.find((a) => a.spell === REJUVENATION)!;
  const tick = healingTaken(druid, tank, spellInfo(REJUVENATION), Math.trunc(f(f(held.periodic!.amount) * auraProductF(druid, 136))), { kind: "dot" });
  const expected = Math.trunc(applyModF(druid, spellInfo(SWIFTMEND), OP.DAMAGE, 1 + tick * 4));
  const heal = casterState(druid)!.heals.find((h) => h.spell === SWIFTMEND)!;
  assert.ok(heal, "Swiftmend heals");
  assert.ok(heal.heal === expected || (heal.crit && heal.heal === expected + Math.trunc(expected / 2)), `${heal.heal} vs ${expected}`);
  assert.ok(tank.auras.some((a) => a.spell === REJUVENATION), "the Glyph of Swiftmend keeps it");
});

test("without the glyph Swiftmend consumes the shortest of the caster's Rejuvenation and Regrowth (SE l.1583–1605, l.1633–1635)", () => {
  const full = druidSheet([]);
  const sheet = { ...full, auras: full.auras.filter((id) => id !== GLYPH), auraEffects: full.auraEffects.filter((e) => e.spell !== GLYPH) };
  const lab = druidLab(castSequence([{ spell: REGROWTH, target: 1 }, { spell: REJUVENATION, target: 1 }, { spell: SWIFTMEND, target: 1 }]), { enable: true, sheet });
  const { world, druid, tank, systems } = lab;
  run(world, 6000, systems);
  assert.ok(casterState(druid)!.heals.some((h) => h.spell === SWIFTMEND && !h.tick), "Swiftmend heals");
  // Regrowth (27 s from about 1.5 s) outlasts Rejuvenation (18 s from about 2.6 s): Rejuvenation goes, 4 ticks.
  assert.ok(!tank.auras.some((a) => a.spell === REJUVENATION));
  assert.ok(tank.auras.some((a) => a.spell === REGROWTH));
});

test("Swiftmend takes another druid's Rejuvenation when the caster has none on the target (SE l.1588–1598; the state is not per caster)", () => {
  const full = druidSheet([]);
  const sheet = { ...full, auras: full.auras.filter((id) => id !== GLYPH), auraEffects: full.auraEffects.filter((e) => e.spell !== GLYPH) };
  const lab = druidLab(castSequence([{ spell: SWIFTMEND, target: 1 }]), { enable: true, sheet });
  const { world, druid, tank, mage, systems } = lab;
  // A Rejuvenation entry of another caster (the mage stands in for a second druid: the aura's caster is any unit).
  tank.auras.push({ spell: REJUVENATION, until: 18_000, source: mage.id, since: 0, periodic: { amount: 1000, every: 3000, next: 3000, effect: 0, crit: 0, tick: 0, total: 6, old: 1000, kind: 8 } });
  run(world, 100, systems);
  const heal = casterState(druid)!.heals.find((h) => h.spell === SWIFTMEND)!;
  assert.ok(heal, "Swiftmend heals");
  assert.ok(!tank.auras.some((a) => a.spell === REJUVENATION), "the other's Rejuvenation goes");
});
