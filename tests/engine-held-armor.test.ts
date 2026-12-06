// S12a2 Task 1: melee.ts armorOf reads the armour that character/held.ts folded into a runner's sheet (Inner Fire's MOD_RESISTANCE,
// S7a2 Task 10) instead of refusing it. A creature's melee hit on a runner priest under Inner Fire threw before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { armorReduced } from "../src/engine/spells/melee.ts";
import { removeAura } from "../src/engine/combat.ts";
import { priestLab } from "./priest-helpers.ts";

const INNER_FIRE = 48168;

// A runner priest holds Inner Fire from the build (S7a2 Task 10), so the lab without it removes the held aura: held.ts makes her sheet
// again without its armour (auraHooks → refreshHeld).
test("a creature's hit on a runner priest under Inner Fire reads her folded armour (no throw, less damage)", () => {
  const fire = priestLab(() => null, { enable: true, keep: [INNER_FIRE] });
  const plain = priestLab(() => null, { enable: true, keep: [INNER_FIRE] });
  removeAura(plain.world, plain.priest, INNER_FIRE);
  assert.ok(plain.priest.sheet!.armor < fire.priest.sheet!.armor, "the sheet without the held aura has less armour");
  const without = armorReduced(plain.world, plain.dummy, plain.priest, 10_000);
  const withFire = armorReduced(fire.world, fire.dummy, fire.priest, 10_000);
  assert.ok(withFire < without, `${withFire} against ${without}`);
});
