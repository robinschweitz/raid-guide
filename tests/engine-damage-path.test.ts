import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { addAura, dealDamage } from "../src/engine/combat.ts";
import { damageTaken } from "../src/engine/spells/damage.ts";
import { strike } from "../src/engine/spells/cast.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { mageSheet } from "./spell-helpers.ts";

// A Fire Mage's Fireball on the Blood Death Knight (Frost Presence 48263: MOD_DAMAGE_PERCENT_TAKEN −8, misc 127).
function setup() {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "marrowgar";
  const mage = addUnit(world, { kind: "player", name: "Mage", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, sheet: mageSheet() });
  const sheet = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false });
  const dk = addUnit(world, { kind: "player", name: "DK", cls: "deathknight", role: "tank", pos: { x: 10, y: 0 }, maxHp: sheet.maxHealth, sheet });
  return { world, mage, dk };
}

test("the runner's damage on a player counts its taken modifiers once (Frost Presence −8 %)", () => {
  const { world, mage, dk } = setup();
  const fireball = spellInfo(42833);
  // SpellDamageBonusTaken (U l.8710–8810): trunc(10 000 × 0.92f). The old path took 8 % off again (8464).
  const taken = damageTaken(mage, dk, fireball, 10_000, "direct");
  assert.equal(taken, 9200);
  const before = dk.hp;
  strike(world, mage, dk, fireball, taken, {});
  assert.equal(before - dk.hp, 9200);
});

test("the modules' damage keeps its one taken step: takenModifier (Icebound Fortitude −30 %, Frost Presence −8 %)", () => {
  const { world, mage, dk } = setup();
  addAura(world, dk, 48792, 12_000, dk);
  const before = dk.hp;
  dealDamage(world, mage, dk, 0, 10_000);
  assert.equal(before - dk.hp, Math.round(10_000 * 0.7 * 0.92));
});

test("the runner's damage on a unit holding a modelled defensive is an error, not a silent miss of its −30 %", () => {
  const { world, mage, dk } = setup();
  addAura(world, dk, 48792, 12_000, dk);
  assert.throws(() => damageTaken(mage, dk, spellInfo(42833), 10_000, "direct"), /modelled defensive 48792/);
});
