// tests/engine-pri-mana.test.ts
// S7a2 Task 12: her costs (SpellInfo::CalcPowerCost: the base-mana share, then the COST spell mods, then the school multiplier) and her
// regeneration in and out of the five-second rule (Player::Regenerate P l.1886–2026; Meditation 14777: 50 % while casting).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { castSequence } from "./dk-helpers.ts";
import { priestLab } from "./priest-helpers.ts";

const cost = (l: ReturnType<typeof priestLab>, id: number) => powerCostOf(l.priest, spellInfo(id), { spell: id, applied: [] });

test("the costs: Penance, PoM, PW:S (Soul Warding, Mental Agility), Flash Heal (Improved Flash Heal, its glyph)", () => {
  const l = priestLab(() => null, { enable: true });
  // Her base mana: player_class_stats class 5 level 80 BaseMana 3863 (GetCreateMana). Each figure is
  // trunc(3863 × ManaCostPercentage / 100) (SI l.2852), then ApplySpellMod COST (P l.10041–10113: the percents add, × (1 + sum)),
  // truncated to int32; no MOD_POWER_COST_SCHOOL(_PCT) aura on her.
  assert.equal(l.priest.sheet!.baseMana, 3863);
  // Penance 53007: 16 % → 618. Mental Agility 14781 (mask [2470560111, 371, 8192]) misses its flags [0, 0x800000, 0]: no mod.
  assert.equal(cost(l, 53007), 618);
  // Prayer of Mending 48113: 15 % → 579, −10 % Mental Agility (flags [0, 32, 1024], mask word 1 has 32) → trunc(521.1) = 521.
  assert.equal(cost(l, 48113), 521);
  // Power Word: Shield 48066: 23 % → 888, −10 % Mental Agility (word 0 bit 1), −15 % Soul Warding 63574 → 888 × 0.75 = 666.
  assert.equal(cost(l, 48066), 666);
  // Flash Heal 48071: 18 % → 695, −15 % Improved Flash Heal 63506, −10 % Glyph of Flash Heal 55679 (both mask [2048, 0, 0]);
  // not an instant, Mental Agility misses it → trunc(695 × 0.75) = trunc(521.25) = 521.
  assert.equal(cost(l, 48071), 521);
});

test("regeneration: in the five-second rule her spirit regeneration is 50 % (Meditation); outside 100 %", () => {
  const l = priestLab(() => null, { enable: true });
  l.priest.power = 1000;
  l.systems[0] = spellRunner(castSequence([{ spell: 48071, target: l.tank.id }]));
  run(l.world, 1600, l.systems); // one Flash Heal: the rule starts
  const a = l.priest.power!; run(l.world, 2000, l.systems); const inside = l.priest.power! - a;
  run(l.world, 5000, l.systems);
  const b = l.priest.power!; run(l.world, 2000, l.systems); const outside = l.priest.power! - b;
  assert.ok(inside > 0 && inside < outside, `${inside} ${outside}`);
  assert.ok(Math.abs(inside / outside - l.priest.sheet!.mp5Casting / l.priest.sheet!.mp5Resting) < 0.02);
});
