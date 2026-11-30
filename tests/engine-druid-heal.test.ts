import { test } from "node:test";
import assert from "node:assert/strict";
import { bonusOf, spellInfo } from "../src/engine/spells/data.ts";
import { applyModF, auraProductF, OP } from "../src/engine/spells/mods.ts";
import { critHeal, healBySpell, healingDone, healingTaken, levelPenalty } from "../src/engine/spells/heal.ts";
import { addAura } from "../src/engine/combat.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { druidLab } from "./druid-helpers.ts";
import { eventsOf } from "../src/engine/stream.ts";

const f = Math.fround;
const HEALING_TOUCH = 48378, REJUVENATION = 48441, NOURISH = 50464;

test("healing done: (amount + healing power × spell_bonus_data's coefficient with BONUS_MULTIPLIER × the level penalty) × the done percent, then SPELLMOD_DAMAGE (U l.9364–9482)", () => {
  const { druid, tank } = druidLab();
  const ht = spellInfo(HEALING_TOUCH);
  // The export holds the database's text (1.61); SpellBonusEntry's field is a float.
  assert.equal(f(bonusOf(HEALING_TOUCH)!.direct), f(1.61));
  // SpellBaseHealingBonusDone (U l.9614–9642): the sheet's healing power (no aura held).
  const power = druid.sheet!.healingPower;
  // ×100, SPELLMOD_BONUS_MULTIPLIER (Empowered Touch +40), ÷100 (l.9446–9450); the level penalty of a level-79 spell is 1 (U l.3248–3266).
  const coeff = f(f(applyModF(druid, ht, OP.BONUS_MULTIPLIER, f(f(1.61) * 100))) / 100);
  assert.equal(levelPenalty(druid, ht), 1);
  const total = Math.trunc(f(f(power * coeff) * 1));
  // DoneTotalMod: MOD_HEALING_DONE_PERCENT of the sheet, Master Shapeshifter's 48422 in Tree form (+4, S3a2 Task 10).
  assert.equal(auraProductF(druid, 136), f(1.04));
  const heal = Math.trunc(applyModF(druid, ht, OP.DAMAGE, f(f(4000 + total) * auraProductF(druid, 136))));
  assert.equal(healingDone(druid, tank, ht, 0, 4000), heal);
});

test("healing done of a HoT (DOT): the dot coefficient, the DOT spell mod, and no MOD_HEALING_DONE_PERCENT with includeDonePct false (SAE l.584–592)", () => {
  const { druid, tank } = druidLab();
  const rejuv = spellInfo(REJUVENATION);
  const coeff = f(f(applyModF(druid, rejuv, OP.BONUS_MULTIPLIER, f(f(0.376) * 100))) / 100);
  const total = Math.trunc(f(f(druid.sheet!.healingPower * coeff) * 1));
  assert.equal(healingDone(druid, tank, rejuv, 0, 338, undefined, { kind: "dot", includeDonePct: false }), Math.trunc(applyModF(druid, rejuv, OP.DOT, f(338 + total))));
});

test("healing taken: the largest positive MOD_HEALING_PCT only (U l.9497–9499): Vampiric Blood's +35 and nothing more", () => {
  const { world, druid, tank } = druidLab();
  addAura(world, tank, 55233, 10_000, tank); // a model's Vampiric Blood: its record's MOD_HEALING_PCT +35
  assert.equal(healingTaken(druid, tank, spellInfo(HEALING_TOUCH), 10_000), Math.trunc(f(10_000 * f(1.35))));
});

test("Nourish's taken ×1.2 needs the caster's own Rejuvenation, Regrowth, Lifebloom or Wild Growth on the target (U l.9512–9530)", () => {
  const { druid, tank, mage } = druidLab();
  const nourish = spellInfo(NOURISH);
  assert.equal(healingTaken(druid, tank, nourish, 10_000), 10_000);
  // Another druid's Rejuvenation does not count; the caster's does.
  tank.auras.push({ spell: REJUVENATION, until: 15_000, source: mage.id, since: 0 });
  assert.equal(healingTaken(druid, tank, nourish, 10_000), 10_000);
  tank.auras.push({ spell: REJUVENATION, until: 15_000, source: druid.id, since: 0 });
  assert.equal(healingTaken(druid, tank, nourish, 10_000), Math.trunc(f(10_000 * f(1.2))));
});

test("a heal's crit: +50 % for a magic heal, then MOD_CRITICAL_HEALING_AMOUNT (U l.9239–9276)", () => {
  const { druid } = druidLab();
  assert.equal(critHeal(druid, spellInfo(HEALING_TOUCH), 5000), 7500);
});

test("the heal log and the stream's heal event carry the overheal (DealHeal U l.7873–7905, SendHealSpellLog U l.8152–8167)", () => {
  const { world, druid, tank } = druidLab(() => null, { enable: true });
  tank.hp = tank.maxHp - 100;
  const gain = healBySpell(world, druid, tank, spellInfo(HEALING_TOUCH), 1000, false, { at: 0 });
  assert.equal(gain, 100);
  assert.deepEqual(casterState(druid)!.heals.at(-1), { spell: HEALING_TOUCH, target: tank.id, at: 0, heal: 1000, gain: 100, overheal: 900, crit: false, tick: false });
  const event = eventsOf(world.events, "heal").at(-1)!;
  assert.equal(event.amount, 100);
  assert.equal(event.overheal, 900);
  tank.hp = 0 + 1;
  healBySpell(world, druid, tank, spellInfo(HEALING_TOUCH), 500, false, { at: 0 });
  assert.equal(eventsOf(world.events, "heal").at(-1)!.overheal, undefined, "no overheal: no field");
});
