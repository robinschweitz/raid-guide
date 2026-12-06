import { test } from "node:test";
import assert from "node:assert/strict";
import data from "../src/generated/characters.json" with { type: "json" };
import { GEAR, JEWELRY } from "../src/training/Gear.ts";

// A premade the reference server could not equip is no premade: every premade's items (Gear.ts GEAR and JEWELRY, by slot)
// against item_template's limits, as tools/character-data.ts exports them.
// - ITEM_FLAG_UNIQUE_EQUIPPABLE 0x80000 (ItemTemplate.h l.166): Player::CanEquipUniqueItem refuses a second copy
//   (Player.cpp l.14202).
// - maxcount: Player::CanTakeMoreSimilarItems refuses more copies than it (PlayerStorage.cpp l.818–828).
// - ItemLimitCategory: limited per ItemLimitCategory.dbc (Player.cpp l.14210); not read here, so a worn pair is refused.
const ITEMS = (data as unknown as { items: Record<string, { name: string; flags: number; maxCount: number; itemLimitCategory: number }> }).items;
const ITEM_FLAG_UNIQUE_EQUIPPABLE = 0x80000;
/**
 * Known faults, open with Fable (6 Dec 2026): the Enhancement Shaman's two MACE (50050, Cudgel of Furious Justice, Flags 0x80000;
 * Gear.ts calls it the Bonebreaker Scepter). No raid or golden run has that premade. Each must still be a fault, so a fix
 * removes it here.
 */
const OPEN = ["shaman:melee: 2 × 50050 Cudgel of Furious Justice (unique-equippable)"];

test("no premade wears a unique-equippable item, or more than its maxcount, twice", () => {
  const faults: string[] = [];
  for (const [key, visible] of Object.entries(GEAR)) {
    const slots = { ...visible, ...JEWELRY[key] };
    const counts = new Map<number, number>();
    for (const entry of Object.values(slots)) counts.set(entry, (counts.get(entry) ?? 0) + 1);
    for (const [entry, count] of counts) {
      const item = ITEMS[entry];
      if (!item) throw new Error(`characters.json has no item ${entry} (${key}); run node tools/character-data.ts`);
      if (item.flags === undefined || item.maxCount === undefined || item.itemLimitCategory === undefined) {
        throw new Error(`characters.json's item ${entry} has no flags, maxCount or itemLimitCategory; run node tools/character-data.ts`);
      }
      if (count < 2) continue;
      if (item.flags & ITEM_FLAG_UNIQUE_EQUIPPABLE) faults.push(`${key}: ${count} × ${entry} ${item.name} (unique-equippable)`);
      if (item.maxCount > 0 && count > item.maxCount) faults.push(`${key}: ${count} × ${entry} ${item.name} (maxcount ${item.maxCount})`);
      if (item.itemLimitCategory) faults.push(`${key}: ${count} × ${entry} ${item.name} (ItemLimitCategory ${item.itemLimitCategory})`);
    }
  }
  for (const open of OPEN) assert.ok(faults.includes(open), `${open} is no fault any more: remove it from OPEN`);
  assert.deepEqual(faults.filter((f) => !OPEN.includes(f)), []);
});

test("Kalexand's weapons: Havoc's Call 50012 in both hands, two copies allowed (Flags 0, maxcount 0)", () => {
  const gear = GEAR["deathknight:melee"]!;
  assert.equal(gear[16], 50012);
  assert.equal(gear[17], 50012);
  const item = ITEMS[50012]!;
  assert.equal(item.name, "Havoc's Call, Blade of Lordaeron Kings");
  assert.equal(item.flags & ITEM_FLAG_UNIQUE_EQUIPPABLE, 0);
  assert.equal(item.maxCount, 0);
  assert.equal(item.itemLimitCategory, 0);
});
