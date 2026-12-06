import { test } from "node:test";
import assert from "node:assert/strict";
import data from "../src/generated/characters.json" with { type: "json" };
import { addUnit, createWorld } from "../src/engine/world.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { SPECS } from "../src/engine/character/specs.ts";
import type { Role } from "../src/engine/types.ts";
import { frostSheet } from "./frost-helpers.ts";

// S12a1 Task 1: Kalexand's premade sheet, its enchants and the runner's refusal of the weapon enchant procs.

const ITEMS = (data as unknown as { items: Record<string, { flags: number }> }).items;
/** ITEM_FLAG_UNIQUE_EQUIPPABLE (ItemTemplate.h l.166). */
const UNIQUE_EQUIPPABLE = 0x80000;

test("both hands hold a weapon; the off hand's factor is 0.5 × Nerves of Cold Steel's MOD_OFFHAND_DAMAGE_PCT +25 % (U l.11808–11844)", () => {
  const s = frostSheet();
  assert.ok(s.mainHand && s.offHand, "two one-handers (the weapons fix on main)");
  // The weapons fix (efb4987) put Havoc's Call 50012 in both hands: one item twice, which it may be because it is not unique-equippable
  // (P l.14202; tests/gear-unique.test.ts checks every premade).
  assert.equal(s.mainHand.entry, s.offHand.entry);
  assert.equal((ITEMS[s.offHand.entry]!.flags & UNIQUE_EQUIPPABLE), 0);
  assert.ok(Math.abs(s.offHand.totalPct / s.mainHand.totalPct - 0.625) < 1e-6, `${s.offHand.totalPct} / ${s.mainHand.totalPct}`);
});

test("expertise per hand: Tundra Stalker's MOD_EXPERTISE +5 on both (50130 e1, no item class)", () => {
  const s = frostSheet();
  assert.equal(s.meleeExpertise[0], s.meleeExpertise[1]);
  assert.ok(s.auraEffects.some((e) => e.spell === 50130 && e.aura === 240 && e.amount === 5));
});

test("Heroic Presence 28878, Improved Icy Talons' self haste 55610, Runic Power Mastery's 1300 maximum are on the sheet", () => {
  const s = frostSheet();
  assert.ok(s.auras.includes(28878));
  assert.ok(s.auraEffects.some((e) => e.spell === 55610));
  assert.equal(s.maxRunicPower, 1300);
});

test("type-1 enchants are carried per hand (Razorice on the main hand, Fallen Crusader on the off hand), not read as stats", () => {
  const s = frostSheet(undefined, { enhancements: true });
  assert.deepEqual(s.weaponEnchantProcs.map((p) => [p.hand, p.enchant, p.spell, p.amount]), [[0, 3370, 50401, 100], [0, 3370, 51714, 100], [1, 3368, 53365, 0]]);
  assert.deepEqual(frostSheet().weaponEnchantProcs, [], "no enchants without the enhancements");
});

test("every premade's sheet builds with its gems and enchants, with and without the ICC buffs (no unread enchant type; Fable Q1)", () => {
  // A race each class may be: training/Looks.ts's character of the spec where one exists (Kalexand 11, Khaonan 4, Almaamanar 7, Durgur 3).
  const RACE: Record<string, number> = { deathknight: 11, druid: 4, mage: 7, paladin: 3, priest: 1, warrior: 1, rogue: 1, hunter: 3, shaman: 11, warlock: 1 };
  for (const key of Object.keys(SPECS)) {
    const [cls, role] = key.split(":") as [string, Role];
    assert.ok(RACE[cls], `a race for ${cls}`);
    for (const icc of [false, true]) assert.doesNotThrow(() => sheetOf({ cls, role, race: RACE[cls]!, icc, enhancements: true }), `${key}, icc ${icc}`);
  }
});

test("a runner holding the list is refused at enable with the S12a2 message (Player::CastItemCombatSpell; Fable Q1)", () => {
  const sheet = frostSheet([], { enhancements: true });
  const world = createWorld({ seed: 1, difficulty: "10n" });
  const dk = addUnit(world, { kind: "player", name: "Kalexand", cls: "deathknight", role: "melee", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  assert.throws(() => enableCaster(dk), /50401, 51714, 53365 \(Player::CastItemCombatSpell, P l\.7430–7604\) are not built \(S12a2\)/);
});
