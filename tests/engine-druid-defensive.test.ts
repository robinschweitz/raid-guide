import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageTaken } from "../src/engine/spells/damage.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { castSequence } from "./dk-helpers.ts";
import { druidLab } from "./druid-helpers.ts";

const NATURES_SWIFTNESS = 17116, HEALING_TOUCH = 48378, BARKSKIN = 22812;

test("Nature's Swiftness makes the next Healing Touch instant, and its charge goes at that cast (PROC_ATTR_REQ_SPELLMOD)", () => {
  const lab = druidLab(castSequence([{ spell: NATURES_SWIFTNESS, target: 0 }, { spell: HEALING_TOUCH, target: 1 }]), { enable: true, keep: [NATURES_SWIFTNESS] });
  const { world, druid, systems } = lab;
  // No GCD of its own (StartRecoveryTime 0): Healing Touch begins at once, instant.
  run(world, 100, systems);
  const ht = casterState(druid)!.heals.find((h) => h.spell === HEALING_TOUCH);
  assert.ok(ht, "healed at once: instant");
  assert.equal(ht!.at, 0);
  assert.ok(!druid.auras.some((a) => a.spell === NATURES_SWIFTNESS), "its one charge went at the cast");
  assert.equal(casterState(druid)!.cooldowns[NATURES_SWIFTNESS], 180_000);
});

test("Nature's Swiftness stays for a spell it does not affect (its class mask): Rejuvenation does not take the charge", () => {
  const lab = druidLab(castSequence([{ spell: NATURES_SWIFTNESS, target: 0 }, { spell: 48441, target: 1 }]), { enable: true, keep: [NATURES_SWIFTNESS] });
  run(lab.world, 100, lab.systems);
  assert.ok(lab.tank.auras.some((a) => a.spell === 48441));
  assert.ok(lab.druid.auras.some((a) => a.spell === NATURES_SWIFTNESS));
});

test("Barkskin: −20 % damage taken of every school (MOD_DAMAGE_PERCENT_TAKEN misc 127), off the GCD", () => {
  const lab = druidLab(castSequence([{ spell: BARKSKIN, target: 0 }]), { enable: true });
  const before = damageTaken(lab.dummy, lab.druid, spellInfo(42833), 10_000, "direct");
  run(lab.world, 100, lab.systems);
  assert.ok(lab.druid.auras.some((a) => a.spell === BARKSKIN));
  assert.equal(damageTaken(lab.dummy, lab.druid, spellInfo(42833), 10_000, "direct"), Math.trunc(Math.fround(before * Math.fround(0.8))));
  assert.equal(casterState(lab.druid)!.gcd[spellInfo(BARKSKIN).cast.gcdCategory] ?? 0, 0);
});

test("Barkskin's end removes the Glyph of Barkskin's trigger 63058 (spell_dru_barkskin, D l.337–340)", () => {
  const lab = druidLab(castSequence([{ spell: BARKSKIN, target: 0 }]), { enable: true });
  run(lab.world, 100, lab.systems);
  lab.druid.auras.push({ spell: 63058, until: 20_000, source: lab.druid.id });
  run(lab.world, 12_000, lab.systems);
  assert.ok(!lab.druid.auras.some((a) => a.spell === BARKSKIN));
  assert.ok(!lab.druid.auras.some((a) => a.spell === 63058));
});
