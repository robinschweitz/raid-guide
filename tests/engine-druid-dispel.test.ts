import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { addAura } from "../src/engine/combat.ts";
import { defineSpellForTest, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { canCast, casterState } from "../src/engine/spells/runner.ts";
import { effectDispel } from "../src/engine/spells/dispel.ts";
import { POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import { healingDone, healingTaken } from "../src/engine/spells/heal.ts";
import { calcValue } from "../src/engine/spells/damage.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { unitRng } from "../src/engine/rng.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castOnce, druidLab, threeLifeblooms } from "./druid-helpers.ts";

const f = Math.fround;
const REMOVE_CURSE = 2782, CURSE_OF_TORPOR = 71237, LIFEBLOOM = 48451, BLOOM = 33778, MANA_BACK = 64372;

/** A magic dispel for the tests: Remove Curse's record with DISPEL_MAGIC 1 as its effect's misc. */
function magicDispel(t: { after: (fn: () => void) => void }): number {
  const r = structuredClone(recordOf(REMOVE_CURSE)!);
  r.effects = r.effects.map((e) => ({ ...e, misc: 1 }));
  t.after(defineSpellForTest(991501, r));
  POSITIVITY_CHECKED.add(991501);
  t.after(() => POSITIVITY_CHECKED.delete(991501));
  return 991501;
}

test("Remove Curse at a friend without a curse: SPELL_FAILED_NOTHING_TO_DISPEL (S l.6289–6330)", () => {
  const { world, druid, tank } = druidLab(() => null, { enable: true });
  assert.equal(canCast(world, druid, { spell: REMOVE_CURSE, target: tank.id }, 0), "dispel");
});

test("Remove Curse takes Deathwhisper's Curse of Torpor off Valdris (a module aura, DISPEL_CURSE: no positivity rule for a curse)", () => {
  const lab = druidLab(castOnce(REMOVE_CURSE, () => lab.tank), { enable: true });
  const { world, druid, tank, dummy, systems } = lab;
  addAura(world, tank, CURSE_OF_TORPOR, 15_000, dummy);
  assert.equal(canCast(world, druid, { spell: REMOVE_CURSE, target: tank.id }, 0), null);
  run(world, 100, systems);
  assert.ok(!tank.auras.some((a) => a.spell === CURSE_OF_TORPOR));
  assert.ok(eventsOf(world.events, "aura").some((e) => e.spell === CURSE_OF_TORPOR && !e.on));
  assert.ok(eventsOf(world.events, "dispel").some((e) => e.aura === CURSE_OF_TORPOR && e.source === druid.id && e.unit === tank.id && e.spell === REMOVE_CURSE));
  // The friendly target's assist threat 0 (SE l.2785–2787) and Remove Curse's SpellLevel: the druid is on the dummy's list.
  assert.ok(dummy.threat[druid.id] !== undefined);
});

test("a friend removes no positive magic (U l.5720–5726): a magic dispel at Valdris under the druid's Lifebloom has nothing to dispel", (t) => {
  const id = magicDispel(t);
  const { world, druid, tank, systems } = druidLab(threeLifeblooms(), { enable: true });
  run(world, 4000, systems);
  assert.equal(tank.auras.find((a) => a.spell === LIFEBLOOM)?.stacks, 3);
  assert.equal(canCast(world, druid, { spell: id, target: tank.id }, world.time), "dispel");
});

test("an enemy's magic dispel takes one stack of Lifebloom at 70 % (Subtlety's +30 resist, SA l.1255–1274); a success blooms for 1 stack (D l.681–702)", (t) => {
  const id = magicDispel(t);
  const spell = spellInfo(id);
  let success = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const { world, druid, tank, dummy, systems } = druidLab(threeLifeblooms(), { enable: true, seed });
    run(world, 4000, systems);
    const held = tank.auras.find((a) => a.spell === LIFEBLOOM)!;
    assert.equal(held.stacks, 3);
    if (seed === 1) assert.equal(applyModF(druid, spellInfo(LIFEBLOOM), OP.RESIST_DISPEL_CHANCE, 0), 30);
    const tickBefore = held.periodic!.amount, nextBefore = held.periodic!.next;
    effectDispel(world, dummy, tank, spell, spell.effects[0]!, unitRng(world, dummy), world.time);
    const blooms = casterState(druid)!.heals.filter((h) => h.spell === BLOOM);
    if ((held.stacks as number) === 2) {
      success++;
      assert.equal(blooms.length, 1);
      // SetStackAmount (SA l.1048–1078): the amounts for 2 stacks, the tick timer kept (ChangeAmount, SAE l.713–745).
      assert.equal(held.periodic!.amount, (tickBefore / 3) * 2);
      assert.equal(held.periodic!.next, nextBefore);
      // 776 × 1 removed, done with stack 1, taken (Valdris holds the Tree aura's +6 %).
      const amount = calcValue(druid, { ...recordOf(LIFEBLOOM)!, id: LIFEBLOOM }, 1, unitRng(world, druid));
      const heal = healingTaken(druid, tank, spellInfo(BLOOM), healingDone(druid, tank, spellInfo(BLOOM), 1, amount, undefined, { stack: 1 }));
      assert.ok(blooms[0]!.heal === heal || (blooms[0]!.crit && blooms[0]!.heal === heal + Math.trunc(heal / 2)), `${blooms[0]!.heal} vs ${heal}`);
      // CalculatePct(3496, 28) × 1 / 2: 978 / 2 = 489.
      const back = eventsOf(world.events, "power").filter((e) => e.spell === MANA_BACK).at(-1)!;
      assert.equal(back.amount, Math.trunc(Math.trunc(f(f(3496 * 28) / 100)) / 2));
    } else {
      assert.equal(held.stacks, 3, "a failed dispel leaves it");
      assert.equal(blooms.length, 0);
    }
  }
  // n = 200 seeds; a coarse check (4 sigma of the binomial).
  const p = 0.7, sd = Math.sqrt(200 * p * (1 - p));
  assert.ok(Math.abs(success - 200 * p) < 4 * sd, `${success} of 200`);
});

test("an enemy's dispel of the last stack: the aura goes by AURA_REMOVE_BY_ENEMY_SPELL (no expiry bloom), AfterDispel blooms", (t) => {
  const id = magicDispel(t);
  const spell = spellInfo(id);
  let n = 0;
  const lab = druidLab(() => (n < 1 ? (n++, { spell: LIFEBLOOM, target: 1 }) : null), { enable: true, seed: 3 });
  const { world, druid, tank, dummy, systems } = lab;
  run(world, 500, systems);
  for (let k = 0; k < 20 && tank.auras.some((a) => a.spell === LIFEBLOOM); k++) effectDispel(world, dummy, tank, spell, spell.effects[0]!, unitRng(world, dummy), world.time);
  assert.ok(!tank.auras.some((a) => a.spell === LIFEBLOOM));
  assert.equal(casterState(druid)!.heals.filter((h) => h.spell === BLOOM).length, 1, "one bloom, the dispel's");
  run(world, 10_000, systems);
  assert.equal(casterState(druid)!.heals.filter((h) => h.spell === BLOOM).length, 1, "no expiry bloom later");
});
