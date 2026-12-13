// S7a2 Task 10: Inner Fire 48168 held from the build for a runner priest [Fable, 6 Dec 2026, Q5]: 32 charges (Improved Inner Fire +12), 30 min,
// armour 2440 × 1.45 through held.ts (HandleAuraModResistance SAE l.4127–4143), spell power read at use time; one charge per melee or
// ranged hit taken (spell_proc −588 final at 2026_02_18_01 l.1314; procFlags 0x2a8). A model priest keeps it on the sheet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { healingPowerOf } from "../src/engine/spells/heal.ts";
import { HUMAN, heldOf, priestLab, priestSheet } from "./priest-helpers.ts";

const INNER_FIRE = 48168, FLASH_HEAL = 48071;

test("a runner priest holds Inner Fire from the build: 32 charges, 30 min, her own", () => {
  const l = priestLab(() => null, { enable: true, keep: [INNER_FIRE] });
  const aura = heldOf(l.priest, INNER_FIRE, l.priest)!;
  assert.ok(aura);
  assert.equal(aura.charges, 32);
  assert.equal(aura.until! - aura.since!, 1_800_000);
  assert.ok(!l.priest.sheet!.auras.includes(INNER_FIRE), "not on her sheet as well");
});

test("her armour and healing power equal the model sheet's with Inner Fire (one source each, no double count)", () => {
  const model = priestSheet([INNER_FIRE]);
  assert.ok(model.auras.includes(INNER_FIRE), "the model sheet holds it");
  const l = priestLab(() => null, { enable: true, keep: [INNER_FIRE] });
  assert.equal(l.priest.sheet!.armor, model.armor);
  assert.equal(healingPowerOf(l.priest, spellInfo(FLASH_HEAL)), model.healingPower);
});

test("a melee hit takes one charge; 32 hits remove it, and her armour falls by 2440 × 1.45", () => {
  const l = priestLab(() => null, { enable: true, keep: [INNER_FIRE] });
  const armour = l.priest.sheet!.armor;
  dealDamage(l.world, l.dummy, l.priest, 0, 10);
  assert.equal(heldOf(l.priest, INNER_FIRE)!.charges, 31);
  for (let k = 0; k < 31; k++) { l.world.time += 10; dealDamage(l.world, l.dummy, l.priest, 0, 10); }
  assert.equal(heldOf(l.priest, INNER_FIRE), undefined);
  assert.equal(armour - l.priest.sheet!.armor, Math.trunc(2440 * 1.45), "the amount with Improved Inner Fire's ALL_EFFECTS +45 %");
});

test("enableCaster without the world, for a spec with held self buffs: an error", () => {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const sheet = sheetOf({ cls: "priest", role: "healer", race: HUMAN, icc: false, enhancements: false });
  const priest = addUnit(world, { kind: "player", name: "Stalorent", cls: "priest", role: "healer", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  assert.throws(() => enableCaster(priest), /held self buffs need the world/);
});

test("a model priest keeps Inner Fire on the sheet (SPECS.self)", () => {
  assert.ok(sheetOf({ cls: "priest", role: "healer", race: HUMAN, icc: false, enhancements: false }).auras.includes(INNER_FIRE));
});
