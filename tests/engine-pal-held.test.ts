import { test } from "node:test";
import assert from "node:assert/strict";
import { palLab } from "./paladin-helpers.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { unitRng } from "../src/engine/rng.ts";
import { avoidanceSheet } from "../src/engine/spells/avoidance.ts";
import { totalAttackPower } from "../src/engine/character/sheet.ts";
import { auraEffectsOf, AURA } from "../src/engine/spells/mods.ts";

const REDOUBT_BUFF = 20132, LIBRAM_STRENGTH = 67371, DELIVERANCE = 70760;

test("a held MOD_BLOCK_PERCENT (Redoubt's 20132, +30) folds into the sheet's block, and goes with the aura (SS l.633–656)", () => {
  const { world, pal } = palLab(() => null, { enable: true });
  const before = pal.sheet!.block;
  const aura = applyAura(world, pal, pal, spellInfo(REDOUBT_BUFF), 0, unitRng(world, pal));
  assert.equal(pal.sheet!.block, before + 30);
  assert.equal(avoidanceSheet(pal).block, before + 30);
  removeAuraEntry(world, pal, aura, "default", 100);
  assert.equal(pal.sheet!.block, before);
});

test("held strength (the Libram's 67371) moves attack power, block value and spell power through the sheet (SAE l.4225–4255, SS l.539–542)", () => {
  const { world, pal } = palLab(() => null, { enable: true });
  const s0 = pal.sheet!;
  applyAura(world, pal, pal, spellInfo(LIBRAM_STRENGTH), 0, unitRng(world, pal));
  const s1 = pal.sheet!;
  assert.ok(s1.stats[0]! > s0.stats[0]!, "strength");
  assert.ok(totalAttackPower(s1) > totalAttackPower(s0), "attack power");
  assert.ok(s1.blockValue > s0.blockValue, "block value");
  assert.ok(s1.spellPower > s0.spellPower, "spell power (Touched by the Light)");
  assert.equal(s1.maxHealth, s0.maxHealth, "strength moves no health");
});

test("a held MOD_DODGE_PERCENT (Deliverance 70760) folds into the real dodge", () => {
  const { world, pal } = palLab(() => null, { enable: true });
  const before = pal.sheet!.realDodge;
  applyAura(world, pal, pal, spellInfo(DELIVERANCE), 0, unitRng(world, pal));
  assert.ok(pal.sheet!.realDodge > before);
});

test("the held aura's effects join the sheet's numbers, never its proc candidates (sheet.auras) nor its auraEffects (no double count)", () => {
  const { world, pal } = palLab(() => null, { enable: true, keep: [] });
  const auras = pal.sheet!.auras;
  applyAura(world, pal, pal, spellInfo(REDOUBT_BUFF), 0, unitRng(world, pal));
  assert.ok(!pal.sheet!.auras.includes(REDOUBT_BUFF));
  // The lab's candidate list (palSheet's keep filter) stays: held changes no candidate.
  assert.deepEqual(pal.sheet!.auras, auras);
  assert.equal(auraEffectsOf(pal).filter((e) => e.spell === REDOUBT_BUFF && e.aura === AURA.MOD_BLOCK_PERCENT).length, 1);
});
