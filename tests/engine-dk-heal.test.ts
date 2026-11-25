import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { defineSpellForTest, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import { critChance } from "../src/engine/spells/rolls.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { critHeal, healingDone, healingTaken } from "../src/engine/spells/heal.ts";
import { cooldownOf, threatOf } from "../src/engine/spells/damage.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const f = Math.fround;
const RUNE_TAP = 48982;

test("Rune Tap: 10 % of the maximum health, + 100 % (Improved Rune Tap's SPELLMOD_DAMAGE), its cooldown 60 s − 30 s", () => {
  const { world, dk, systems } = dkLab(castSequence([RUNE_TAP]), { enable: true });
  dk.hp = 1000;
  run(world, 100, systems);
  const heal = eventsOf(world.events, "heal").find((e) => e.spell === RUNE_TAP)!;
  // CountPctFromMaxHealth(10) (uint32 of maxHp × 10.0f / 100), the DAMAGE mod on the float, uint32 (U l.9474–9480).
  const base = Math.trunc(applyModF(dk, spellInfo(RUNE_TAP), OP.DAMAGE, f(Math.trunc(f(f(dk.maxHp * 10) / 100)))));
  assert.equal(base, 2 * Math.trunc(f(f(dk.maxHp * 10) / 100)));
  // A crit adds half (SpellCriticalHealingBonus U l.9250–9251).
  assert.ok(heal.amount === base || (heal.crit && heal.amount === base + Math.trunc(base / 2)), `${heal.amount} vs ${base}`);
  assert.equal(dk.hp, 1000 + heal.amount);
  assert.equal(cooldownOf(dk, spellInfo(RUNE_TAP)), 30_000);
  assert.equal(casterState(dk)!.runes!.runes[0]!.readyAt, 10_000);
});

test("a heal fills at most the missing health; the event gives the gain (DealHeal U l.7873–7905)", () => {
  const { world, dk, systems } = dkLab(castSequence([RUNE_TAP]), { enable: true });
  dk.hp = dk.maxHp - 10;
  run(world, 100, systems);
  assert.equal(eventsOf(world.events, "heal").find((e) => e.spell === RUNE_TAP)!.amount, 10);
  assert.equal(dk.hp, dk.maxHp);
});

test("Rune Tap never crits (SPELL_ATTR2_CANT_CRIT, AttributesEx2 0x20000000); without it, a heal crits at the sheet's school spell crit for +50 % (U l.8892–9198, l.9239–9275)", (t) => {
  // Rune Tap without CANT_CRIT: a positive magic heal, its crit chance the done part's (no attacker auras, no level penalty).
  const record = structuredClone(recordOf(RUNE_TAP)!);
  const ex = [...record.cast!.attributesEx];
  ex[1] = ex[1]! & ~0x20000000;
  t.after(defineSpellForTest(991201, { ...record, attributesEx: ex, cast: { ...record.cast!, attributesEx: ex } }));
  POSITIVITY_CHECKED.add(991201);
  t.after(() => POSITIVITY_CHECKED.delete(991201));
  const crits: Record<number, number> = { [RUNE_TAP]: 0, 991201: 0 };
  for (let seed = 1; seed <= 200; seed++) for (const id of [RUNE_TAP, 991201]) {
    const { world, dk, systems } = dkLab(castSequence([id]), { seed, enable: true });
    dk.hp = 1000;
    run(world, 100, systems);
    if (eventsOf(world.events, "heal").find((e) => e.spell === id)!.crit) crits[id]!++;
  }
  assert.equal(crits[RUNE_TAP], 0);
  const { dk } = dkLab(() => null, { enable: true });
  const chance = critChance(dk, dk, spellInfo(991201), undefined, true);
  assert.equal(chance, applyModF(dk, spellInfo(991201), OP.CRITICAL_CHANCE, f(dk.sheet!.spellCritBySchool[5]!)));
  // 200 rolls at p: within 4 standard deviations.
  const p = chance / 100, sd = Math.sqrt(200 * p * (1 - p));
  assert.ok(chance > 0 && Math.abs(crits[991201]! - 200 * p) <= 4 * sd + 1, `${crits[991201]} crits at ${chance} %`);
  assert.equal(critHeal(dk, spellInfo(991201), 1001), 1001 + 500);
});

test("a heal's threat: gain × 0.5, split over the creatures that threaten the healed, with the healer's threat modifiers (S l.2862–2865, TM l.772–798)", () => {
  const { world, dk, dummy, systems } = dkLab(castSequence([RUNE_TAP]), { enable: true });
  dummy.threat[dk.id] = 0;
  dk.hp = 1000;
  run(world, 100, systems);
  const gain = eventsOf(world.events, "heal").find((e) => e.spell === RUNE_TAP)!.amount;
  assert.ok(gain > 0);
  // Frost Presence's MOD_THREAT counts (threatOf); the dummy takes no damage threat, so all of it is the heal's.
  assert.equal(dummy.threat[dk.id], threatOf(dk, spellInfo(RUNE_TAP), f(f(gain * 0.5) / 1)));
  assert.ok(dummy.threat[dk.id]! > gain * 0.5);
});

test("SpellHealingBonusTaken: AddPct of the largest positive MOD_HEALING_PCT (U l.9494–9501)", () => {
  const { dk } = dkLab(() => null, { enable: true });
  // Vampiric Blood's +35 % (55233 effect 0, MOD_HEALING_PCT 118), held.
  dk.auras.push({ spell: 55233, until: 10_000, source: dk.id, since: 0, amounts: { 0: 35 } });
  assert.equal(healingTaken(dk, dk, spellInfo(RUNE_TAP), 1000), Math.trunc(f(1000 * f(1 + f(35 / 100)))));
});

test("SpellHealingBonusDone of a DAMAGE_CLASS_NONE spell without a row is its amount (U l.9436–9440)", () => {
  const { dk } = dkLab(() => null, { enable: true });
  // Death Strike's heal 45470: class NONE, no spell_bonus_data row.
  assert.equal(healingDone(dk, dk, spellInfo(45470), 0, 1234), 1234);
});
