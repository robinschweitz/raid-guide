import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { createRng, range } from "../src/engine/rng.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { rollMelee } from "../src/engine/combat.ts";
import { meleeOutcome, playerTable, type MeleeTable } from "../src/engine/spells/melee.ts";
import type { Unit, World } from "../src/engine/types.ts";
import { dkLab } from "./dk-helpers.ts";
import { marrowgar } from "../src/engine/bosses/marrowgar/index.ts";

const f = Math.fround;

// The boss's table as it stood before S2a1 (combat.ts at 00087e0), kept here as the reference it must equal.
function legacy(world: World, attacker: Unit, victim: Unit): string {
  const sheet = victim.sheet!;
  const attackerSkill = attacker.level * 5, victimMax = sheet.level * 5;
  const skillDiff = attackerSkill - victimMax, diff = -skillDiff;
  const miss = 5 + sheet.missFromDefense - sheet.attackerMeleeHit + (diff > 0 ? diff * 0.04 : diff * 0.02);
  const skillBonus = 4 * skillDiff;
  const roll = range(world.rng, 0, 10000);
  let sum = 0;
  const step = (chance: number) => chance > 0 && roll < (sum += chance);
  if (step(Math.trunc(miss * 100))) return "miss";
  if (step(Math.trunc(sheet.realDodge * 100) - skillBonus)) return "dodge";
  if (step(Math.trunc(sheet.realParry * 100) - skillBonus)) return "parry";
  if (sheet.block > 0 && step(Math.trunc(sheet.block * 100) - skillBonus)) return "block";
  if (attacker.level >= sheet.level + 4) {
    const gap = attackerSkill - Math.min(sheet.defense, victimMax);
    if (gap >= 15 && step(gap * 200 - 1500)) return "crushing";
  }
  const crit = Math.max(0, 5 - sheet.resilience - (sheet.defense - attackerSkill) * 0.04);
  if (step(Math.trunc(crit * 100))) return "crit";
  return "normal";
}

test("the boss's rollMelee through meleeOutcome equals the old table, roll for roll (attackers of level 80–83)", () => {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const victims = (["deathknight:tank", "paladin:tank", "mage:ranged", "druid:healer"] as const).map((key) => {
    const [cls, role] = key.split(":") as [string, "tank" | "ranged" | "healer"];
    return addUnit(world, { kind: "player", name: key, cls, role, pos: { x: 0, y: 0 }, sheet: sheetOf({ cls, role, race: cls === "druid" ? 4 : 1, icc: true }) });
  });
  for (const level of [80, 81, 82, 83]) {
    const boss = addUnit(world, { kind: "boss", name: `B${level}`, level, pos: { x: 1, y: 0 } });
    for (const victim of victims) for (let seed = 1; seed <= 2500; seed++) {
      world.rng = createRng(seed);
      const ours = rollMelee(world, boss, victim);
      world.rng = createRng(seed);
      assert.equal(ours, legacy(world, boss, victim), `${victim.name} against level ${level}, seed ${seed}`);
    }
  }
});

test("meleeOutcome walks the bands in AzerothCore's order, each after the skill bonus (U l.3012–3189)", () => {
  // A level-80 player against a +3 boss, as Task 5 computes it with no hit, no expertise and 5 % crit.
  const t: MeleeTable = { miss: 800, dodge: 585, parry: 1340, block: 500, glancing: 2400, crushing: null, crit: 19, skillBonus: -60 };
  const at = (roll: number) => meleeOutcome(roll, t);
  assert.deepEqual([at(0), at(799), at(800), at(1444), at(1445), at(2844), at(2845), at(3404), at(3405), at(5804), at(5805), at(5823), at(5824), at(10000)],
    ["miss", "miss", "dodge", "dodge", "parry", "parry", "block", "block", "glancing", "glancing", "crit", "crit", "normal", "normal"]);
  // A band at 0 or below is skipped before the skill bonus (tmp > 0 first): expertise past the dodge removes it.
  assert.equal(meleeOutcome(800, { ...t, dodge: -65 }), "parry");
  // Crushing has no `tmp > 0` check; a creature's crushing band (Δ skill 15: 1500) sits before crit.
  assert.equal(meleeOutcome(0, { miss: 0, dodge: 0, parry: 0, block: 0, glancing: null, crushing: 1500, crit: 500, skillBonus: 60 }), "crushing");
});

test("a level-80 player against the dummy (+3, 415 defence) without hit, expertise or crit beyond 5 %: miss 8 %, dodge 6.45 %, parry 14 %, block 5.6 %, glancing 24 %, crit 0.19 %", () => {
  const { world, dk, dummy } = dkLab();
  dk.sheet = { ...dk.sheet!, meleeHit: 0, meleeExpertise: [0, 0], meleeCrit: 5 };
  // Miss: 5 + 1 + (15 − 10) × 0.4 (U l.14967–14970). Dodge 5.85, parry 13.4 (a world boss, U l.3546–3585), block 5
  // (l.3606–3622), each + 0.6 from the skill bonus 4 × (400 − 415). Glancing: 600 + (415 − 400) × 120 (l.3141).
  // Crit: 5 − (15 × 0.12 + 3) = 0.19999981 in float32, 19 hundredths (U l.3693–3705).
  assert.deepEqual(playerTable(world, dk, dummy, 0), { miss: 800, dodge: 585, parry: 1340, block: 500, glancing: 2400, crushing: null, crit: 19, skillBonus: -60 });
});

test("the premade's hit and expertise: miss 8 % − hit, dodge less int32(m_Expertise / 4 × 100), parry likewise", () => {
  const { world, dk, dummy } = dkLab();
  const s = dk.sheet!;
  const exp = Math.trunc(f(f(s.meleeExpertise[0] / 4) * 100));
  const t = playerTable(world, dk, dummy, 0);
  assert.equal(t.miss, Math.trunc(f(f(8 - f(s.meleeHit)) * 100)));
  assert.equal(t.dodge, 585 - exp);
  assert.equal(t.parry, 1340 - exp);
});

test("from behind the dummy parries and blocks nothing but still dodges (U l.3081–3084); while it casts it does none of them", () => {
  const { world, dk, dummy } = dkLab();
  dk.sheet = { ...dk.sheet!, meleeExpertise: [0, 0] };
  dummy.facing = 0;
  const behind = playerTable(world, dk, dummy, 0);
  assert.deepEqual([behind.dodge, behind.parry, behind.block], [585, 0, 0]);
  dummy.facing = Math.PI;
  dummy.cast = { spell: 1, until: 1000, target: null };
  const casting = playerTable(world, dk, dummy, 0);
  assert.deepEqual([casting.dodge, casting.parry, casting.block], [0, 0, 0]);
});

test("a creature reads its entry's export (S2c1 Task 1); one outside the modules is an error, not a guessed table", () => {
  const { world, dk } = dkLab();
  world.boss = "marrowgar";
  const boss = (world.units.find((u) => u.kind === "boss"))!;
  // Lord Marrowgar 36612 10N: a world boss, so 5.85 % dodge (GetUnitDodgeChance U l.3546–3561) before the DK's expertise.
  assert.ok(playerTable(world, dk, boss, 0).dodge >= 0);
  const def = marrowgar.units.boss!, entry = def.entry;
  try {
    (def as { entry: number }).entry = 1;
    assert.throws(() => playerTable(world, dk, boss, 0), /not in src\/engine\/bosses\/entries\.ts/);
  } finally {
    (def as { entry: number }).entry = entry;
  }
});
