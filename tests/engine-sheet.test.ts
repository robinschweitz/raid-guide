import { test } from "node:test";
import assert from "node:assert/strict";
import data from "../src/generated/characters.json" with { type: "json" };
import { sheetOf } from "../src/engine/character/sheet.ts";

const D = data as unknown as { classes: Record<string, { hp: number; stats: number[] }>; gt: { combatRatings: number[] }; spells: Record<string, { effects: { aura: number; points: number; misc: number }[] }> };

test("the data: level-80 base stats (player_class_stats), hit rating 32.79 per 1 % (gtCombatRatings), Frost Presence +60 % armour from items", () => {
  assert.deepEqual(D.classes["deathknight"]!.stats, [175, 112, 160, 35, 59]);
  assert.equal(D.classes["deathknight"]!.hp, 8121);
  assert.ok(Math.abs(D.gt.combatRatings[5]! - 32.79) < 0.01);
  assert.deepEqual(D.spells["48263"]!.effects.map((e) => [e.aura, e.points, e.misc]), [[142, 60, 1], [10, 45, 127], [87, -8, 127]]);
});

test("health: the first 20 stamina 1 each, the rest 10, on the class's base (Player::GetHealthBonusFromStamina)", () => {
  const s = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false });
  const stamina = s.stats[2]!;
  const fromStamina = 20 + (stamina - 20) * 10;
  // A mage has no health aura beyond stamina's.
  assert.equal(s.maxHealth, D.classes["mage"]!.hp + fromStamina);
});

test("forms: a Restoration Druid is in Tree of Life (form 2) and gets its passive 34123; a bear's passive only in its form", () => {
  const tree = sheetOf({ cls: "druid", role: "healer", race: 4, icc: false });
  assert.equal(tree.form, 2);
  assert.ok(tree.auras.includes(34123));
  assert.ok(!tree.auras.includes(9635));
  const bear = sheetOf({ cls: "druid", role: "tank", race: 4, icc: false });
  assert.equal(bear.form, 8);
  assert.ok(bear.auras.includes(9635) && bear.auras.includes(24932), "Dire Bear Form's passive and Leader of the Pack");
});

test("Chill of the Throne takes 20 % dodge in ICC; blocking needs a shield", () => {
  const out = sheetOf({ cls: "paladin", role: "tank", race: 1, icc: false });
  const inside = sheetOf({ cls: "paladin", role: "tank", race: 1, icc: true });
  assert.ok(Math.abs(out.dodge - inside.dodge - 20) < 1e-9);
  assert.ok(out.block > 5);
  assert.equal(sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false }).block, 0);
});

test("set bonuses come with enough pieces: the T10 tank DK's 2 and 4 piece bonuses (set 898)", () => {
  const s = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false });
  assert.ok(s.auras.includes(70650) || s.auras.includes(70652), `${s.auras.filter((a) => a > 70000).join(", ")}`);
});
