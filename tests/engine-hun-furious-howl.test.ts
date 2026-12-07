// tests/engine-hun-furious-howl.test.ts
// S8a2 Task 8: the wolf's Furious Howl 64495 (MOD_ATTACK_POWER 99 and MOD_RANGED_ATTACK_POWER 124 +320 at TARGET_UNIT_CASTER_AREA_PARTY 20,
// radius 100, 20 s) [Q 3]. spell_script_names gives -24604 (its rank chain 24604, 64491–64495) spell_hun_target_self_and_pet (HUN l.1341–1362):
// the party search (S l.1341–1424, TARGET_CHECK_PARTY S l.9425–9432) keeps the wolf and its owner alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, run } from "../src/engine/world.ts";
import { castSequence } from "./dk-helpers.ts";
import { hunterLab, hunterSheet } from "./hunter-helpers.ts";

const FURIOUS_HOWL = 64495;

test("the wolf's Furious Howl reaches Ocnan: his RAP field's mods +320 (folded, SAE l.4932–4943) while it lasts, 20 s", () => {
  const l = hunterLab(castSequence([49045]), { pet: true, enable: true });
  const mods = l.hunter.sheet!.rangedAttackPowerFields.mods, melee = l.hunter.sheet!.attackPowerFields.mods;
  for (let t = 0; t < 5000 && !l.hunter.auras.some((a) => a.spell === FURIOUS_HOWL); t += 50) run(l.world, 50, l.systems);
  const howl = l.hunter.auras.find((a) => a.spell === FURIOUS_HOWL)!;
  assert.equal(howl.source, l.pet!.id);
  assert.equal(howl.until - howl.since!, 20000);
  assert.equal(l.hunter.sheet!.rangedAttackPowerFields.mods, mods + 320);
  // MOD_ATTACK_POWER 99 to his melee attack power's TOTAL_VALUE as well (HandleAuraModAttackPower SAE l.4922–4930).
  assert.equal(l.hunter.sheet!.attackPowerFields.mods, melee + 320);
  // The wolf holds it too: its own attack power (petSheet.ts PET_FOLDED).
  assert.ok(l.pet!.auras.some((a) => a.spell === FURIOUS_HOWL));
  run(l.world, howl.until - l.world.time + 50, l.systems);
  assert.equal(l.hunter.auras.some((a) => a.spell === FURIOUS_HOWL), false);
  assert.equal(l.hunter.sheet!.rangedAttackPowerFields.mods, mods);
});

test("a runner member of Ocnan's subgroup and one of another get nothing (the script's filter, not the party)", () => {
  const l = hunterLab(castSequence([49045]), { pet: true, enable: true });
  const sheet = hunterSheet([]);
  const same = addUnit(l.world, { kind: "player", name: "Same", cls: "hunter", role: "hunter", pos: { x: 1, y: 3 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const other = addUnit(l.world, { kind: "player", name: "Other", cls: "hunter", role: "hunter", pos: { x: -1, y: 3 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 1 });
  run(l.world, 3000, l.systems);
  assert.ok(l.hunter.auras.some((a) => a.spell === FURIOUS_HOWL));
  for (const u of [same, other]) assert.equal(u.auras.some((a) => a.spell === FURIOUS_HOWL), false, u.name);
});
