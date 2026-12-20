// AuraEffect::CalcPeriodicCritChance (SpellAuraEffects.cpp l.1060–1091; 20 Dec 2026): which ticks crit and by which crit chance. The kit
// parity saw it on the reference server (Rip 7 of 8 ticks, Rupture 5 of 15), Rising Gods' logs the same (Rip 73 %, Rupture 54 %).
import assert from "node:assert/strict";
import { test } from "node:test";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetMemo } from "../src/engine/character/sheet.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { auraEffectsOf } from "../src/engine/spells/mods.ts";
import { periodicCritChance, weaponCritDoneChance } from "../src/engine/spells/rolls.ts";
import { playerCritPercentage } from "../src/engine/spells/melee.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import type { Role } from "../src/engine/types.ts";

function unit(cls: string, role: Role, race: number) {
  const sheet = sheetMemo({ cls, role, race, icc: false, enhancements: false, buffs: [] });
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const me = addUnit(world, { kind: "player", name: "Crit", cls, role, pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  enableCaster(me, 0, world);
  return (spell: number) => ({ chance: periodicCritChance(me, spellInfo(spell), auraEffectsOf(me)), weapon: weaponCritDoneChance(me, spellInfo(spell), false), sheet: playerCritPercentage(me) });
}

test("Rupture's ticks crit without any aura for it, at the rogue's melee crit; Deadly Poison's never do", () => {
  const rogue = unit("rogue", "melee", 1);
  const rupture = rogue(48672);
  assert.equal(rupture.chance, rupture.weapon);
  assert.ok(rupture.chance >= rupture.sheet && rupture.sheet > 20, `${rupture.chance} of ${rupture.sheet}`);
  assert.equal(rogue(57970).chance, 0);
});

test("a cat's Rip crits at her melee crit by Primal Gore, not at a physical spell's 0", () => {
  const cat = unit("druid", "melee", 4);
  const rip = cat(49800);
  assert.equal(rip.chance, rip.weapon);
  assert.ok(rip.chance >= rip.sheet && rip.sheet > 20, `${rip.chance} of ${rip.sheet}`);
});
