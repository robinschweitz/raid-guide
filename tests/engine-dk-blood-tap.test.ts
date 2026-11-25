import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { canCast, casterState } from "../src/engine/spells/runner.ts";
import { RUNE } from "../src/engine/spells/runes.ts";
import { EFFECT, POWER, spellInfo } from "../src/engine/spells/data.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const BLOOD_TAP = 45529, BLOOD_STRIKE = 49930, RUNE_TEST = 47804;

test("47804 Rune Test Spell after SIC l.778–784: effects 1 and 2 gone, RuneCostID 442 (no runes, no runic power)", () => {
  const spell = spellInfo(RUNE_TEST);
  assert.deepEqual(spell.effects.map((e) => [e.i, e.effect, e.target]), [[0, EFFECT.DUMMY, 1]]);
  assert.deepEqual(spell.cast.runeCost, [0, 0, 0, 0]);
});

test("Blood Tap's cost is 6 % of base health: int32(CalculatePct(8 121, 6)) = 487 (SI l.2853–2856)", () => {
  const { dk } = dkLab(() => null, { enable: true });
  assert.equal(spellInfo(BLOOD_TAP).cast.powerType, POWER.HEALTH);
  assert.equal(powerCostOf(dk, spellInfo(BLOOD_TAP)), 487);
});

test("Blood Tap at full runes: no rune to ready; it turns the first ready blood rune (slot 0) into a death rune for 20 s", () => {
  const { world, dk, systems } = dkLab(castSequence([BLOOD_TAP]), { enable: true });
  const hp = dk.hp;
  run(world, 50, systems);
  const runes = casterState(dk)!.runes!.runes;
  assert.deepEqual(runes.map((r) => r.type), [RUNE.DEATH, RUNE.BLOOD, RUNE.UNHOLY, RUNE.UNHOLY, RUNE.FROST, RUNE.FROST]);
  // ModifyHealth(−487) (S l.5547–5552); 10 runic power (ENERGIZE 100).
  assert.equal(hp - dk.hp, 487);
  assert.equal(dk.power, 100);
  // 47804 "Rune Test Spell" is cast once (SE l.6161); Blood Tap's 60 s cooldown; no GCD.
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.spell === RUNE_TEST).length, 1);
  assert.equal(casterState(dk)!.cooldowns[BLOOD_TAP], 60_000);
  assert.deepEqual(casterState(dk)!.gcd, {});
  // RemoveRunesByAuraEffect at the aura's end (SAE l.5828–5829, P l.13759–13769).
  run(world, 20_000, systems);
  assert.equal(runes[0]!.type, RUNE.BLOOD);
  assert.equal(runes[0]!.convertedBy, null);
});

test("both blood runes cooling: Blood Tap readies the one with less cooldown left, then converts it (SE l.6124–6140)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, systems } = dkLab(castSequence([BLOOD_STRIKE, BLOOD_STRIKE, BLOOD_TAP]), { seed, enable: true, keep: [] });
    run(world, 3100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === BLOOD_STRIKE)) continue;
    const runes = casterState(dk)!.runes!.runes;
    // Slot 0 went at 0, slot 1 at 1 500 (the GCD): at 3 000 slot 0 has less left; it is ready and death, with a grace of 1 in combat.
    assert.deepEqual([runes[0]!.type, runes[0]!.readyAt, runes[1]!.type, runes[1]!.readyAt], [RUNE.DEATH, 3000, RUNE.BLOOD, 11_500]);
    assert.equal(runes[0]!.grace, 1);
    return;
  }
  assert.fail("40 seeds without two hits");
});

test("a death rune of base blood that cools is readied first (MiscValue DEATH, MiscValueB BLOOD)", () => {
  const { world, dk, systems } = dkLab(castSequence([BLOOD_TAP]), { enable: true });
  const runes = casterState(dk)!.runes!.runes;
  runes[1]!.type = RUNE.DEATH;
  runes[1]!.readyAt = 5000;
  run(world, 50, systems);
  // Slot 1 ready at the cast's ms (0); the aura then converts the first ready blood rune, slot 0.
  assert.equal(runes[1]!.readyAt, 0);
  assert.deepEqual([runes[0]!.type, runes[1]!.type], [RUNE.DEATH, RUNE.DEATH]);
});

test("out of combat a readied rune has no grace (SetGracePeriod(i, IsInCombat()))", () => {
  const { world, dk, systems } = dkLab(castSequence([BLOOD_TAP]), { enable: true });
  world.combatStart = null;
  const runes = casterState(dk)!.runes!.runes;
  runes[1]!.type = RUNE.DEATH;
  runes[1]!.readyAt = 5000;
  runes[1]!.grace = 700;
  run(world, 50, systems);
  assert.deepEqual([runes[1]!.readyAt, runes[1]!.grace], [0, 0]);
});

test("CheckPower of a health cost: health at or below the cost refuses with \"health\" (S l.7463–7468)", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  dk.hp = 487;
  assert.equal(canCast(world, dk, { spell: BLOOD_TAP, target: dk.id }, 0), "health");
  dk.hp = 488;
  assert.equal(canCast(world, dk, { spell: BLOOD_TAP, target: dk.id }, 0), null);
});

test("the premade's T10 tank 4P bonus 70652 procs from Blood Tap (spell_proc family 15, mask 0x8): Blood Armor 70654, −12 % damage taken for 10 s", () => {
  const { world, dk, systems } = dkLab(castSequence([BLOOD_TAP]), { enable: true });
  assert.ok(dk.sheet!.auras.includes(70652));
  run(world, 50, systems);
  const armor = dk.auras.find((a) => a.spell === 70654);
  assert.ok(armor, "Blood Armor is held");
  assert.equal(armor.until, 10_000);
  run(world, 10_000, systems);
  assert.ok(!dk.auras.some((a) => a.spell === 70654));
});
