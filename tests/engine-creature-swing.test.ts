// S2c1 Task 6: a creature's white swing at a player: CalculateMeleeDamage (U l.1684–2022) on creatureTable, the absorbs, parry
// haste and the procs (AttackerStateUpdate U l.2766–2874). The creature is the lab's Heroic Training Dummy, the player Valdris.
import { test } from "node:test";
import assert from "node:assert/strict";
import { armorReduced, calculateCreatureSwing, creatureSwing, creatureTable, meleeDamageTaken, AUTO_ATTACK, type MeleeTable } from "../src/engine/spells/melee.ts";
import { getAttackTime } from "../src/engine/spells/swing.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { creatureCombatOf } from "../src/engine/spells/data.ts";
import { strike, takenModifier } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { drawFor, scripted } from "./scripted-rng.ts";
import { dkLab } from "./dk-helpers.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { addUnit } from "../src/engine/world.ts";

const f = Math.fround;
const RUNE_STRIKE_WINDOW = 56817;
/** The table roll that lands in each band (meleeOutcome's order: miss, dodge, parry, block, crushing, crit, normal). */
function bands(t: MeleeTable): Record<"miss" | "dodge" | "parry" | "crushing" | "crit" | "normal", number> {
  const dodgeEnd = t.miss + t.dodge - t.skillBonus, parryEnd = dodgeEnd + t.parry - t.skillBonus;
  const crushingEnd = parryEnd + (t.crushing ?? 0);
  return { miss: 0, dodge: t.miss, parry: dodgeEnd, crushing: parryEnd, crit: crushingEnd, normal: crushingEnd + t.crit };
}
const tableDraw = (roll: number): number => drawFor(0, 10000, roll);

test("a parry: a miss event with its outcome, Rune Strike's 56817 window, parry haste on Valdris (DealMeleeDamage U l.2044–2075)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const m = casterState(dk)!.melee;
  const time = getAttackTime(dk, 0);
  // Valdris's main-hand timer at 70 % of his attack time: above 60 %, it loses 2 × 20 %.
  m.main = world.time + Math.trunc(time * 0.7);
  const before = m.main - world.time;
  dummy.rng = scripted([tableDraw(bands(creatureTable(world, dummy, dk, 0)).parry)]);
  const r = creatureSwing(world, dummy, dk, 10_000, world.time);
  assert.equal(r.outcome, "parry");
  assert.deepEqual(eventsOf(world.events, "miss").at(-1), { t: world.time, e: "miss", source: dummy.id, unit: dk.id, spell: AUTO_ATTACK, outcome: "parry" });
  assert.equal(eventsOf(world.events, "damage").length, 0);
  assert.ok(dk.auras.some((a) => a.spell === RUNE_STRIKE_WINDOW), "Rune Strike's window (56816's proc on a parry)");
  assert.equal(m.main - world.time, Math.trunc(f(f(before) - f(2 * f(f(time) * f(0.2))))));
});

test("a hit: MeleeDamageBonusTaken (the runner's), then armour; the damage event's amount is Auto Attack 6603's", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  dummy.rng = scripted([tableDraw(bands(creatureTable(world, dummy, dk, 0)).normal)]);
  const r = creatureSwing(world, dummy, dk, 10_000.4, world.time);
  const expected = armorReduced(world, dummy, dk, meleeDamageTaken(world, dummy, dk, 10_000, 0, null, 1));
  assert.equal(r.outcome, "normal");
  // Valdris takes less than the module's figure: Frost Presence's −8 % physical, then his armour against a level-83 attacker.
  assert.ok(expected < 10_000 * 0.92 && expected > 0);
  const hit = eventsOf(world.events, "damage").at(-1)!;
  assert.deepEqual([hit.source, hit.unit, hit.spell, hit.amount + (hit.absorbed ?? 0)], [dummy.id, dk.id, AUTO_ATTACK, expected]);
});

test("a crit doubles; a crushing blow adds half; Valdris without a shield never blocks (U l.1826–1944)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const t = creatureTable(world, dummy, dk, 0);
  assert.equal(t.block, 0);
  const normal = armorReduced(world, dummy, dk, meleeDamageTaken(world, dummy, dk, 10_000, 0, null, 1));
  dummy.rng = scripted([tableDraw(bands(t).crit)]);
  const crit = calculateCreatureSwing(world, dummy, dk, 10_000, dummy.rng);
  assert.deepEqual([crit.outcome, crit.damage], ["crit", normal * 2]);
  // A world boss is never 4 levels above (Creature.cpp l.3226–3237): a test's own creature, level 84 and no world boss.
  const def = dummyModule.units.boss!;
  try {
    def.creature = { ...creatureCombatOf(def.entry, 0), worldBoss: false };
    dummy.level = 84;
    const tc = creatureTable(world, dummy, dk, 0);
    assert.equal(tc.crushing, 2500);
    const base = armorReduced(world, dummy, dk, meleeDamageTaken(world, dummy, dk, 10_000, 0, null, 1));
    dummy.rng = scripted([tableDraw(bands(tc).crushing)]);
    const crushing = creatureSwing(world, dummy, dk, 10_000, world.time);
    assert.deepEqual([crushing.outcome, crushing.damage + (crushing.absorbed ?? 0)], ["crushing", base + Math.trunc(base / 2)]);
    assert.equal(eventsOf(world.events, "damage").at(-1)!.crushing, true);
  } finally {
    delete def.creature;
    dummy.level = 83;
  }
});

test("a model victim keeps combat.ts takenModifier at MeleeDamageBonusTaken's place, then armour; no procs, no absorbs", () => {
  const { world, dk, dummy } = dkLab();
  assert.equal(casterState(dk), undefined);
  dummy.rng = scripted([tableDraw(bands(creatureTable(world, dummy, dk, 0)).normal)]);
  const r = creatureSwing(world, dummy, dk, 10_000, world.time);
  const expected = armorReduced(world, dummy, dk, Math.trunc(f(10_000 * takenModifier(dk, 1))));
  assert.deepEqual([r.outcome, r.damage], ["normal", expected]);
  assert.equal(eventsOf(world.events, "damage").at(-1)!.amount, expected);
});

test("combat.ts strike: a creature's swing at a player goes through creatureSwing, from the creature's own stream", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  dummy.rng = scripted([tableDraw(0)]);
  assert.equal(strike(world, dummy, dk, 5000), "miss");
  assert.deepEqual(eventsOf(world.events, "miss").at(-1), { t: world.time, e: "miss", source: dummy.id, unit: dk.id, spell: AUTO_ATTACK });
  assert.throws(() => strike(world, dummy, dummy, 5000), /at a creature is not built/);
});

test("a block takes the player's shield block value (GetShieldBlockValue P l.5275–5282), its crit roll drawn even at 0 % (U l.3331–3336)", () => {
  const { world, dummy } = dkLab();
  const sheet = sheetOf({ cls: "paladin", role: "tank", race: 1, icc: false, enhancements: false });
  const pal = addUnit(world, { kind: "player", name: "Paladin", cls: "paladin", role: "tank", pos: { x: 0, y: 0.5 }, facing: 0, maxHp: sheet.maxHealth, sheet });
  const t = creatureTable(world, dummy, pal, 0);
  assert.ok(t.block > 0 && sheet.blockValue > 0, "a shield");
  const blockAt = t.miss + t.dodge - t.skillBonus + t.parry - t.skillBonus;
  dummy.rng = scripted([tableDraw(blockAt), drawFor(0, 99, 99)]);
  const r = calculateCreatureSwing(world, dummy, pal, 10_000, dummy.rng);
  const full = armorReduced(world, dummy, pal, Math.trunc(f(10_000 * takenModifier(pal, 1))));
  assert.deepEqual([r.outcome, r.blocked, r.damage, r.fullBlock], ["block", Math.min(sheet.blockValue, full), full - Math.min(sheet.blockValue, full), sheet.blockValue > full]);
  assert.deepEqual(dummy.rng.script, []);
});
