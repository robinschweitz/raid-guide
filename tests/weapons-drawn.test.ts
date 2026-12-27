import assert from "node:assert/strict";
import { test } from "node:test";
import type { StreamEvent } from "../src/engine/stream.ts";
import { WeaponsDrawn } from "../src/training/weaponsDrawn.ts";

const SHOT = 75, HEAL = 48071;
const events = [
  { t: 0, e: "spell", unit: 1, spell: HEAL, target: 2 },
  { t: 1, e: "damage", source: 2, unit: 9, spell: 6603 },
  { t: 2, e: "spell", unit: 3, spell: SHOT, target: 9 },
  { t: 3, e: "miss", source: 3, unit: 9, spell: 6603, outcome: "dodge" },
] as unknown as StreamEvent[];

test("a swing draws the melee weapons, a shot the ranged one, a heal none; a step back is read anew", () => {
  const weapons = new WeaponsDrawn((spell) => (spell === SHOT ? 0x2 : 0));
  weapons.read(events, 4);
  assert.deepEqual([1, 2, 3].map((unit) => weapons.of(unit)), [undefined, 1, 1]);
  weapons.read(events, 3);
  assert.deepEqual([1, 2, 3].map((unit) => weapons.of(unit)), [undefined, 1, 2]);
  weapons.read(events, 1);
  assert.deepEqual([1, 2, 3].map((unit) => weapons.of(unit)), [undefined, undefined, undefined]);
});

test("a shot whose record comes later counts once it is there", () => {
  let known = false;
  const weapons = new WeaponsDrawn(() => (known ? 0x2 : undefined));
  weapons.read(events, 3);
  assert.equal(weapons.of(3), undefined);
  known = true;
  assert.equal(weapons.of(3), 2);
});
