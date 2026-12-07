// S12a2 Task 10: Deathbringer's Will 71519 (spell_item_deathbringers_will_normal): one of the Death Knight's three buffs, picked at random;
// held MOD_STAT, MOD_RATING of crit and haste (character/held.ts), TRANSFORM held and inert.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { recordOf } from "../src/engine/spells/data.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { auraScripts } from "../src/engine/spells/hooks.ts";
import { getAttackTime, startAttack, swingTime } from "../src/engine/spells/swing.ts";
import { sheetMemo } from "../src/engine/character/sheet.ts";
import { frostLab, heldOf, scripted } from "./frost-helpers.ts";

const DBW = 71519, TAUNKA = 71484, DWARVES = 71491, VRYKUL = 71492;
const BUFFS = [TAUNKA, DWARVES, VRYKUL];

test("the Death Knight's list in order, picked by one draw after the proc roll (ITM l.5319, l.5333–5334; Fable Q7)", () => {
  for (const [draw, buff] of [[0, TAUNKA], [0.34, DWARVES], [0.67, VRYKUL]] as const) {
    const lab = frostLab(() => null, { keep: [DBW], enable: true });
    lab.dk.rng = scripted(draw, 32);
    const call = { world: lab.world, holder: lab.dk, caster: lab.dk, spell: DBW, record: recordOf(DBW)!, held: null, amount: () => 0,
      ev: { actor: lab.dk, target: lab.dummy, typeMask: 0x4, spellTypeMask: 1, phase: 2, hitMask: 1, spell: null, school: 1, cast: null, damage: 1000, hand: 0 as const, at: 0 } };
    assert.equal(auraScripts["spell_item_deathbringers_will_normal"]!.effectProc![0]!(call), "prevent");
    assert.deepEqual(BUFFS.filter((b) => heldOf(lab.dk, b)), [buff]);
  }
});

test("a proc gives one of the three for 30 s; none again within 105 s (spell_proc 71519 final SP 2026_02_18_01 l.252)", () => {
  const lab = frostLab(() => null, { seed: 4, keep: [DBW], enable: true });
  startAttack(lab.dk, lab.dummy.id, 0);
  run(lab.world, 200_000, lab.systems);
  const on = eventsOf(lab.world.events, "aura").filter((e) => e.on && BUFFS.includes(e.spell));
  assert.ok(on.length >= 1);
  for (let i = 1; i < on.length; i++) assert.ok(on[i]!.t - on[i - 1]!.t >= 105_000);
});

test("Strength of the Taunka: +600 strength (MOD_STAT, held); its TRANSFORM is held and inert [Q2]", () => {
  const lab = frostLab(() => null, { enable: true });
  const before = lab.dk.sheet!;
  castTriggered(lab.world, lab.dk, lab.dk, TAUNKA, 0);
  assert.deepEqual(lab.dk.sheet!.stats, sheetMemo({ ...before.input, held: [{ spell: TAUNKA, mask: 0b10, amounts: { 1: 600 } }] }).stats);
});

test("Aim of the Iron Dwarves: +600 crit rating into the melee crit (CR_CRIT_MELEE, PU l.653–660) [I: 45.906 rating per 1 % at 80]", () => {
  const lab = frostLab(() => null, { enable: true });
  const before = lab.dk.sheet!.meleeCrit;
  castTriggered(lab.world, lab.dk, lab.dk, DWARVES, 0);
  assert.ok(Math.abs(lab.dk.sheet!.meleeCrit - before - 600 / 45.906) < 0.05, `${before} → ${lab.dk.sheet!.meleeCrit}`);
});

// GetAttackTime is the field over the percent (Unit.h l.923–927), both of which ApplyAttackTimePercentMod scales alike (U l.13134–13151):
// it stays; the swing, resetAttackTimer's GetAttackTime × m_modAttackSpeedPct (U l.769–772), is what the haste moves. (The plan compared
// GetAttackTime; AzerothCore's code leaves it, so the swing time is compared.)
test("Speed of the Vrykul: +600 haste rating on both hands' swings (Player::ApplyRatingMod P l.5448–5477) [I: 25.22 rating per 1 % for a DK]", () => {
  const lab = frostLab(() => null, { enable: true });
  const before = [swingTime(lab.dk, 0), swingTime(lab.dk, 1)], attackTime = [getAttackTime(lab.dk, 0), getAttackTime(lab.dk, 1)];
  // ApplyRatingMod takes the old rating's percent off and puts the new one's on (P l.5460–5464): the gear's haste rating is in both.
  const gear = lab.dk.sheet!.ratings[17]! / 25.22;
  castTriggered(lab.world, lab.dk, lab.dk, VRYKUL, 0);
  for (const hand of [0, 1] as const) {
    const expected = (before[hand]! * (100 + gear)) / (100 + gear + 600 / 25.22);
    assert.ok(Math.abs(swingTime(lab.dk, hand) - expected) <= 3, `hand ${hand}: ${before[hand]} → ${swingTime(lab.dk, hand)}, expected ${expected}`);
    assert.ok(Math.abs(getAttackTime(lab.dk, hand) - attackTime[hand]!) <= 1, `hand ${hand}: GetAttackTime ${attackTime[hand]} → ${getAttackTime(lab.dk, hand)}`);
  }
});
