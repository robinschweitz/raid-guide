// S2b Task 3: a creature's white swing at a player, Unit::RollMeleeOutcomeAgainst (Unit.cpp l.2990–3189) with a player
// victim, built as melee.ts creatureTable and tested by direct calls; no fight calls it yet (S2c wires it with its own
// declared golden renewal). Valdris is the lab's premade (tests/dk-helpers.ts), the creature the Heroic Training Dummy.

import { test } from "node:test";
import assert from "node:assert/strict";
import { creatureTable, meleeOutcome } from "../src/engine/spells/melee.ts";
import { creatureCombatOf } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { dkLab, secondDummy } from "./dk-helpers.ts";

const f = Math.fround;
const pct = (chance: number): number => Math.trunc(f(chance * 100));

/** The expected table at Valdris from the front, each band from its line. */
function expected(s: { missFromDefense: number; realDodge: number; realParry: number; defense: number; resilience: number }, attackerLevel: number) {
  const skill = attackerLevel * 5; // GetUnitMeleeSkill(victim) (Unit.h l.1205): getLevelForTarget × 5
  const victimMax = 80 * 5; // victim->GetMaxSkillValueForLevel(this) (Unit.h l.1219): a player's own level × 5
  // GetUnitMissChance (U l.3591–3604): 5 + GetMissPercentageFromDefence; MeleeSpellMissChance (U l.14949–14996) for a player
  // victim: diff = −(skill − victimMax), diff × 0.04 above 0, else × 0.02 (l.14966–14968); no hit chance mods here.
  const diff = -(skill - victimMax);
  const miss = f(f(5 + f(s.missFromDefense)) + (diff > 0 ? f(diff * f(0.04)) : f(diff * f(0.02))));
  // GetUnitCriticalChance (U l.3629–3691) for a creature: 5, ApplyResilience (l.14909–14912), GetCritChanceFromSkillDiff for a
  // player victim (U l.3693–3698): −(defence − attacker's max skill) × 0.04.
  const crit = f(f(5 - f(s.resilience)) + f(-(s.defense - skill) * f(0.04)));
  return {
    miss: pct(miss),
    // GetUnitDodgeChance and GetUnitParryChance of a player (U l.3546–3589): m_realDodge, m_realParry (after diminishing
    // returns, StatSystem.cpp l.827), not the PLAYER_DODGE_PERCENTAGE the character sheet shows (l.830–837).
    dodge: pct(f(s.realDodge)),
    parry: pct(f(s.realParry)),
    block: 0, // GetUnitBlockChance (U l.3606–3627): no shield
    glancing: null, // a creature never glances (l.3130–3133)
    crushing: null,
    crit: pct(crit < 0 ? 0 : crit),
    skillBonus: 4 * (skill - victimMax), // l.3029
  };
}

test("the Heroic Training Dummy in front of Valdris: each band from its line", () => {
  const { world, dk, dummy } = dkLab();
  const s = dk.sheet!;
  const table = creatureTable(world, dummy, dk, 0);
  assert.deepEqual(table, expected(s, 83));
  // The numbers, read once (the premade's sheet; defence 400 + int32(GetRatingBonusValue(CR_DEFENSE_SKILL)) = 503).
  assert.equal(s.defense, 503);
  assert.deepEqual([table.miss, table.dodge, table.parry, table.crit, table.skillBonus], [809, 2441, 1895, 148, 60]);
  // A world boss is the target's level + 3 (Creature.cpp l.3226–3237): never 4 above, so never a crushing blow (l.3153).
  assert.equal(table.crushing, null);
});

test("from behind: a player neither dodges (l.3047–3049) nor parries nor blocks (l.3081–3084); miss and crit stay", () => {
  const { world, dk, dummy } = dkLab();
  const behind = secondDummy(world, { x: -3, y: 0 });
  behind.facing = 0;
  const front = creatureTable(world, dummy, dk, 0);
  assert.deepEqual(creatureTable(world, behind, dk, 0), { ...front, dodge: 0, parry: 0, block: 0 });
});

test("a casting victim neither dodges, parries nor blocks (IsNonMeleeSpellCast, l.3065, l.3096, l.3112)", () => {
  const { world, dk, dummy } = dkLab();
  const front = creatureTable(world, dummy, dk, 0);
  dk.cast = { spell: 49930, until: 1500, target: dummy.id, started: 0 };
  assert.deepEqual(creatureTable(world, dummy, dk, 0), { ...front, dodge: 0, parry: 0, block: 0 });
});

test("crushing: a creature 4 levels above in its level for the target, 2 % a point past 15 over the capped defence (l.3153–3175)", () => {
  const { world, dk, dummy } = dkLab();
  // A test's own creature (UnitDef.creature) over the dummy's export, removed after.
  const def = dummyModule.units.boss!;
  const creature = creatureCombatOf(def.entry, 0);
  try {
    def.creature = { ...creature, worldBoss: false };
    dummy.level = 84;
    // tmp = min(503, 400) (defence above the maximum has no effect); 420 − 400 = 20 ≥ 15: 20 × 200 − 1 500.
    assert.equal(creatureTable(world, dummy, dk, 0).crushing, 2500);
    def.creature = { ...creature, worldBoss: false, flagsExtra: creature.flagsExtra | 0x20 }; // CREATURE_FLAG_EXTRA_NO_CRUSHING_BLOWS
    assert.equal(creatureTable(world, dummy, dk, 0).crushing, null);
    dummy.level = 83;
    def.creature = { ...creature, worldBoss: false };
    assert.equal(creatureTable(world, dummy, dk, 0).crushing, null);
    // CREATURE_FLAG_EXTRA_NO_CRIT (l.3182–3185): a crit roll lands in normal, the same as no crit band (the band is last).
    def.creature = { ...creature, flagsExtra: creature.flagsExtra | 0x00020000 };
    assert.equal(creatureTable(world, dummy, dk, 0).crit, 0);
  } finally {
    delete def.creature;
  }
});

test("the table rolls through meleeOutcome, the one roll both tables share (U l.3031–3189)", () => {
  const { world, dk, dummy } = dkLab();
  const t = creatureTable(world, dummy, dk, 0);
  const dodgeEnd = t.miss + t.dodge - t.skillBonus, parryEnd = dodgeEnd + t.parry - t.skillBonus;
  assert.equal(meleeOutcome(0, t), "miss");
  assert.equal(meleeOutcome(t.miss - 1, t), "miss");
  assert.equal(meleeOutcome(t.miss, t), "dodge");
  assert.equal(meleeOutcome(dodgeEnd - 1, t), "dodge");
  assert.equal(meleeOutcome(dodgeEnd, t), "parry");
  assert.equal(meleeOutcome(parryEnd, t), "crit");
  assert.equal(meleeOutcome(parryEnd + t.crit, t), "normal");
});

test("errors, never silent: no sheet, a held aura that changes the avoidance the sheet holds, an off-hand swing, a player attacker", () => {
  const { world, dk, dummy } = dkLab();
  assert.throws(() => creatureTable(world, dummy, dk, 1), /off-hand/);
  assert.throws(() => creatureTable(world, dk, dummy, 0), /creature's swing at a player/);
  // 55133's MOD_DODGE_PERCENT held in the fight (the sheet holds it as a passive only).
  dk.auras.push({ spell: 55133, until: Infinity, source: dk.id, since: 0 });
  assert.throws(() => creatureTable(world, dummy, dk, 0), /aura 55133/);
  dk.auras.pop();
  const { sheet: _sheet, ...bare } = dk;
  assert.throws(() => creatureTable(world, dummy, bare, 0), /sheet/);
});
