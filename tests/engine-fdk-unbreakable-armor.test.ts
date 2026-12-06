// S12a2 Task 1: Unbreakable Armor 51271 in the Frost kit. Its e0 MOD_RESISTANCE_PCT 101 of armour (+25 %) and e1 MOD_TOTAL_STAT_PERCENTAGE 137
// of strength (+20 %) are held on the runner and folded into its sheet by character/held.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { armorReduced } from "../src/engine/spells/melee.ts";
import { sheetMemo } from "../src/engine/character/sheet.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { castSequence } from "./dk-helpers.ts";
import { frostLab, heldOf } from "./frost-helpers.ts";

const UA = 51271;
const cast = () => {
  const lab = frostLab(castSequence([UA]), { enable: true });
  const before = lab.dk.sheet!;
  run(lab.world, 100, lab.systems);
  return { lab, before };
};

test("Unbreakable Armor is in the kit", () => { assert.ok(KITS["deathknight:melee"]!.includes(UA)); });

test("held 101 (+25 % armour, HandleModResistancePercent SAE l.4166–4186) and 137 (+20 % strength, HandleModTotalPercentStat SAE l.4366–4400) move the sheet", () => {
  const { lab, before } = cast();
  assert.ok(heldOf(lab.dk, UA));
  const after = lab.dk.sheet!;
  // The sheet made with the held aura as one more input (held.ts), and its numbers by the TOTAL_PCT rule.
  const made = sheetMemo({ ...before.input, held: [{ spell: UA, mask: 0b11, amounts: { 0: 25, 1: 20 } }] });
  assert.deepEqual(after.stats, made.stats);
  assert.equal(after.armor, made.armor);
  assert.equal(after.attackPower, made.attackPower);
  assert.ok(Math.abs(after.stats[0]! - before.stats[0]! * 1.2) <= 1, `strength ${before.stats[0]} → ${after.stats[0]}`);
  assert.ok(Math.abs(after.armor - before.armor * 1.25) <= 1, `armour ${before.armor} → ${after.armor}`);
  assert.ok(after.attackPower > before.attackPower);
});

test("it ends after 20 s and the sheet is the one before", () => {
  const { lab, before } = cast();
  run(lab.world, 20_200, lab.systems);
  assert.equal(heldOf(lab.dk, UA), undefined);
  assert.deepEqual(lab.dk.sheet!.stats, before.stats);
  assert.equal(lab.dk.sheet!.armor, before.armor);
});

test("one frost rune, 10 runic power gained, 60 s cooldown", () => {
  const { lab } = cast();
  const state = casterState(lab.dk)!;
  assert.equal(state.runes!.runes.filter((r) => r.readyAt > 100).length, 1);
  assert.equal(lab.dk.power, 100);
  assert.ok(state.cooldowns[UA]! >= 60_000);
});

test("a creature's hit reads the folded armour (armorOf accepts what held.ts folded)", () => {
  const plain = frostLab();
  const { lab } = cast();
  const without = armorReduced(plain.world, plain.dummy, plain.dk, 10_000);
  const withUa = armorReduced(lab.world, lab.dummy, lab.dk, 10_000);
  assert.ok(withUa < without);
});
