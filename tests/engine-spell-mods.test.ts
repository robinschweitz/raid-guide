import { test } from "node:test";
import assert from "node:assert/strict";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import type { Unit } from "../src/engine/types.ts";

const mage = (): Unit => ({ id: 0, kind: "player", name: "M", cls: "mage", role: "ranged", level: 80, pos: { x: 0, y: 0 }, facing: 0, combatReach: 1.5, runSpeed: 7,
  hp: 1, maxHp: 1, alive: true, target: null, move: { kind: "none" }, threat: [], auras: [], cast: null, swingAt: 0, ai: {},
  sheet: sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, enhancements: false }) });

test("cast time: (3500 + Improved Fireball's −500 + Glyph of Fireball's −150) × 1 (P l.10110–10111: CASTING_TIME is (base + flat) × mul)", () => {
  assert.equal(applyModF(mage(), spellInfo(42833), OP.CASTING_TIME, 3500), 2850);
});

test("bonus multiplier: 1.0 as 100 × 1 + Empowered Fire's flat 15 (U l.8693–8697 works in percent)", () => {
  assert.equal(applyModF(mage(), spellInfo(42833), OP.BONUS_MULTIPLIER, 100), 115);
});

test("damage percent mods multiply (P l.10089–10090): Fire Power 10 % × Spell Impact 6 % on Fireball", () => {
  // In float32 as AzerothCore multiplies: totalmul = 1.1f × 1.06f, then 1000 × totalmul.
  const f = Math.fround;
  assert.equal(applyModF(mage(), spellInfo(42833), OP.DAMAGE, 1000), f(1000 * f(f(1.1) * f(1.06))));
});

test("a percent mod on a base of 0 does nothing (P l.10075)", () => {
  assert.equal(applyModF(mage(), spellInfo(42833), OP.DAMAGE, 0), 0);
});
