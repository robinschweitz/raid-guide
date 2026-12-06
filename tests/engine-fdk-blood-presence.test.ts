// S12a2 Task 2: Blood Presence's heal aura 63611 (spell_dk_improved_blood_presence_triggered, DK l.499–528) with
// PROC_ATTR_REQ_EXP_OR_HONOR (SM l.893–897 → Player::isHonorOrXPTarget P l.13006–13020).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { checkProcAura, grayLevel, xpOrHonorTarget } from "../src/engine/spells/procs.ts";
import { auraScripts } from "../src/engine/spells/hooks.ts";
import { creatureCombatOf, recordOf } from "../src/engine/spells/data.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import { frostLab, scripted } from "./frost-helpers.ts";

const HEAL_AURA = 63611, HEAL = 50475, AUTO_ATTACK = 6603;

test("Acore::XP::GetGrayLevel (Formulas l.46–61)", () => {
  assert.deepEqual([1, 5, 6, 10, 39, 40, 59, 60, 80].map(grayLevel), [0, 0, 1, 4, 31, 31, 47, 51, 71]);
});

test("Player::isHonorOrXPTarget (P l.13006–13020): above the gray level, not a critter, not a NO_XP creature; a player by level only", () => {
  // Step 0: the export of creature_template 31146 (read 6 Dec 2026): type 9 (mechanical), flags_extra 0x40000
  // (CREATURE_FLAG_EXTRA_NO_SKILL_GAINS only), level 83: it gives experience, so the heal fires against the training dummy.
  const dummy = creatureCombatOf(31146, 0);
  assert.equal(dummy.type, 9);
  assert.equal(dummy.flagsExtra, 0x40000);
  assert.equal(xpOrHonorTarget(80, 83, dummy), true, "the training dummy 31146");
  assert.equal(xpOrHonorTarget(80, 71, { type: 7, flagsExtra: 0 }), false, "v_level <= k_grey");
  assert.equal(xpOrHonorTarget(80, 72, { type: 7, flagsExtra: 0 }), true);
  assert.equal(xpOrHonorTarget(80, 83, { type: 8, flagsExtra: 0 }), false, "CREATURE_TYPE_CRITTER");
  assert.equal(xpOrHonorTarget(80, 83, { type: 7, flagsExtra: 0x40 }), false, "CREATURE_FLAG_EXTRA_NO_XP");
  assert.equal(xpOrHonorTarget(80, 80, null), true, "a player");
});

/** Kalexand swinging for 3 s with every roll high: ordinary hits, no heal crits; 1000 health so that every heal lands. */
function swinging(level?: number) {
  const lab = frostLab(() => null, { keep: [HEAL_AURA], enable: true });
  if (level !== undefined) lab.dummy.level = level;
  lab.dk.hp = 1000;
  lab.dk.rng = scripted(0.99, 1024);
  startAttack(lab.dk, lab.dummy.id, 0);
  run(lab.world, 3000, lab.systems);
  return lab;
}

test("a swing that deals damage heals 4 % of it through 50475 (spell_dk_improved_blood_presence_triggered, DK l.513–520)", () => {
  const lab = swinging();
  const pct = lab.dk.sheet!.auraEffects.find((e) => e.spell === HEAL_AURA && e.i === 1)!.amount;
  assert.equal(pct, 4);
  const swings = eventsOf(lab.world.events, "damage").filter((e) => e.source === lab.dk.id && e.spell === AUTO_ATTACK && e.amount > 0);
  const heals = eventsOf(lab.world.events, "heal").filter((e) => e.spell === HEAL);
  assert.ok(swings.length >= 2, "both hands swung");
  assert.equal(heals.length, swings.length);
  // CalculatePct(int32 damage, amount) (Util l.52–55) as BASE_POINT0 of 50475.
  for (let i = 0; i < swings.length; i++) assert.equal(heals[i]!.amount, Math.trunc(Math.fround(Math.fround(swings[i]!.amount * pct) / 100)));
});

test("PROC_ATTR_REQ_EXP_OR_HONOR (SM l.893–897): no heal from a swing at a gray-level victim", () => {
  const lab = swinging(71);
  assert.ok(eventsOf(lab.world.events, "damage").some((e) => e.spell === AUTO_ATTACK && e.amount > 0));
  assert.equal(eventsOf(lab.world.events, "heal").filter((e) => e.spell === HEAL).length, 0);
});

test("the script prevents effect 1's default trigger 1206 on every path, so the kit check does not ask for it [Q4]", () => {
  const script = auraScripts["spell_dk_improved_blood_presence_triggered"]!;
  assert.deepEqual(script.prevents, [1]);
  assert.deepEqual(checkProcAura(HEAL_AURA, true, true), []);
  const lab = frostLab();
  const call = { world: lab.world, holder: lab.dk, caster: lab.dk, spell: HEAL_AURA, record: recordOf(HEAL_AURA)!, held: null, amount: () => 4,
    ev: { actor: lab.dk, target: lab.dummy, typeMask: 0x4, spellTypeMask: 1, phase: 2, hitMask: 1, spell: null, school: 1, cast: null, damage: null, hand: 0 as const, at: 0 } };
  assert.equal(script.effectProc![1]!(call), "prevent", "without a damage info too");
});
