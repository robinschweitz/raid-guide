import { test } from "node:test";
import assert from "node:assert/strict";
import { formFlagsOf, moduleCastOf, procConditionsOf, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { DRUID_S3A_DATA, HUMAN_SPECS, KITS } from "../src/engine/character/specs.ts";
import { druidLab } from "./druid-helpers.ts";

test("the druid's kit key exists and grows task by task from the S3a kit's data; the human plays through the runner as the DK, the mage, the druid since S3c2, the paladin since S6c2 and the priest since S7c2", () => {
  // Empty at Task 1; each task adds its spells, all of them from DRUID_S3A_DATA (exported ahead as data only).
  // The full bar's spells (all classes goal, 17 Dec 2026: specs.ts KITS) came after it.
  const fullBar = [2893, 33786, 53308, 770, 48463, 48461, 9634, 18658, 48477]; // + Hibernate (the crowd control stage, 17 Dec 2026), Rebirth (23 Dec 2026)
  assert.ok(KITS["druid:healer"]!.every((id) => DRUID_S3A_DATA.includes(id) || fullBar.includes(id)));
  // Manual play first (Dec 2026): the Frost DK, the hunter and the warlock play through the runner with their bars, before their bots.
  assert.deepEqual([...HUMAN_SPECS].sort(), ["deathknight:melee", "deathknight:melee:unholy", "deathknight:tank", "druid:healer", "druid:melee", "druid:ranged", "druid:tank", "hunter:hunter", "hunter:hunter:beast-mastery", "hunter:hunter:survival", "mage:ranged", "mage:ranged:arcane", "mage:ranged:frost", "paladin:healer", "paladin:melee", "paladin:tank", "priest:healer", "priest:healer:holy", "priest:ranged", "rogue:melee", "rogue:melee:assassination", "rogue:melee:subtlety", "shaman:healer", "shaman:melee", "shaman:ranged", "warlock:ranged", "warlock:ranged:demonology", "warlock:ranged:destruction", "warrior:melee", "warrior:melee:arms", "warrior:tank"]);
});

test("a cast record carries its friendly maximum range (SpellRange.dbc field 4, GetSpellMaxRangeForTarget O l.3974–3986)", () => {
  // Fireball 42833: range index 35 (SpellRange.dbc, read 25 Nov 2026: 35 yd both ways; the plan's "index 5, 40 yd" is the heals' row).
  assert.equal(spellInfo(42833).cast.rangeIndex, 35);
  assert.equal(spellInfo(42833).cast.rangeFriendly, 35);
});

test("SpellShapeshiftForm's flags1: Tree of Life acts as a stance (SHAPESHIFT_FLAG_STANCE, SI l.1489–1494)", () => {
  assert.equal(formFlagsOf(2), 2257);
  assert.equal(formFlagsOf(2) & 0x1, 0x1);
});

test("Revitalize's proc condition: the action target must not hold Mutated Abomination 70405 (CONDITION_AURA, negated)", () => {
  assert.deepEqual(procConditionsOf(48545), [{ target: 1, type: 1, value1: 70405, value2: 0, negative: true, elseGroup: 0 }]);
});

test("a module cast carries its dispel type: Curse of Torpor is a curse (DISPEL_CURSE 2)", () => {
  assert.equal(moduleCastOf(71237).dispel, 2);
});

// Swiftmend 18562 (the premade's talent, exported from Task 1 on) in place of Rejuvenation 48441, which the export carries only once
// it joins the kit (Task 4); both have Stances 0x2 and StancesNot 0x40000000 in Spell.dbc.
test("a spell record carries its Stances and StancesNot (Swiftmend: Tree of Life's bit, Moonkin's not)", () => {
  const r = recordOf(18562)!;
  assert.deepEqual([r.stances, r.stancesNot], [0x2, 0x40000000]);
});

test("the druid lab: Khaonan in Tree of Life, a hurt Valdris and a mage, a dummy that threatens Valdris", () => {
  const { druid, tank, mage, dummy } = druidLab();
  assert.equal(druid.sheet!.form, 2);
  assert.ok(tank.hp < tank.maxHp && mage.hp < mage.maxHp);
  assert.ok(dummy.threat[tank.id]! > 0);
});
