// S7a1 Task 4: Borrowed Time 52800 → 59891 (spell_proc −52795, −59887 via spell_ranks; procFlags 0x14000 at the CAST phase, cast-time spells
// only: SAE l.1249–1253) and Renewed
// Hope's crit part (U l.9037–9041; 63506's DUMMY misc 7997 is not read) [Fable, 6 Dec 2026, Q9, Q10; corrections 1 and 5].
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { critChance } from "../src/engine/spells/rolls.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { procCast } from "../src/engine/spells/procs.ts";
import { unitRng } from "../src/engine/rng.ts";
import { castSequence } from "./dk-helpers.ts";
import { heldOf, priestLab, priestSheet } from "./priest-helpers.ts";

const PWS = 48066, BORROWED_TIME = 52800, BT_BUFF = 59891, WEAKENED_SOUL = 6788, FLASH_HEAL = 48071, GREATER_HEAL = 48063, RENEWED_HOPE = 57472;

// AzerothCore differs from the plan and the spec's reading here: AuraEffect::CheckEffectProc skips an event whose proc spell has no cast time
// for MOD_CASTING_SPEED_NOT_STACK ("skip melee hits and instant cast spells", SAE l.1249–1253; procs.ts checkEffectProc). So an instant
// PW:S does not consume 59891; the next cast-time magic spell does, at its CAST phase. S7a follows the code [Fable, 6 Dec 2026, Q10].

test("PW:S gives her 59891 (6 s, +25 % cast speed); a second PW:S (instant) does not consume it, it refreshes it (SAE l.1249–1253)", () => {
  const l = priestLab(() => null, { enable: true, keep: [BORROWED_TIME, BT_BUFF] });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }]));
  run(l.world, 100, l.systems);
  const bt = heldOf(l.priest, BT_BUFF)!;
  assert.ok(bt, "59891 on her");
  assert.equal(bt.until - bt.since!, 6000);
  assert.equal(bt.amounts![0], 25);
  assert.equal(bt.charges, 1);
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.model.id }]));
  run(l.world, 1600, l.systems);
  const now = heldOf(l.priest, BT_BUFF)!;
  assert.ok(now, "still held after the instant PW:S");
  assert.equal(now.charges, 1, "no charge spent by an instant");
  const second = heldOf(l.model, PWS, l.priest)!;
  assert.ok(second && second.since! > 0, "the second PW:S landed");
  assert.equal(now.until, second.since! + 6000, "refreshed by the second PW:S's proc");
});

test("Borrowed Time is consumed by a cast-time magic spell's CAST phase; not by an instant, nor by a DMG_CLASS_NONE spell (procFlags 0x14000)", () => {
  // procs.ts procCast is the CAST phase (S l.4106–4145). Icebound Fortitude 48792 is of damage class 0 and its positivity is checked
  // (procs.ts POSITIVITY_CHECKED); it stands in for a non-magic spell of hers, which the priest kit lacks: the matcher reads only the event.
  const l = priestLab(() => null, { enable: true, keep: [BORROWED_TIME, BT_BUFF] });
  applyAura(l.world, l.priest, l.priest, spellInfo(BT_BUFF), 0, unitRng(l.world, l.priest));
  assert.equal(spellInfo(48792).cast.dmgClass, 0);
  procCast(l.world, l.priest, spellInfo(48792), { spell: 48792, applied: [], castTime: 1500 }, false, 0);
  assert.ok(heldOf(l.priest, BT_BUFF), "still held after a DMG_CLASS_NONE cast");
  assert.equal(spellInfo(FLASH_HEAL).cast.dmgClass, 1);
  procCast(l.world, l.priest, spellInfo(FLASH_HEAL), { spell: FLASH_HEAL, applied: [], castTime: 0 }, false, 0);
  assert.ok(heldOf(l.priest, BT_BUFF), "still held after an instant magic cast (GetCastTime 0)");
  procCast(l.world, l.priest, spellInfo(FLASH_HEAL), { spell: FLASH_HEAL, applied: [], castTime: 1125 }, false, 0);
  assert.equal(heldOf(l.priest, BT_BUFF), undefined, "consumed by a cast-time magic cast");
});

// Renewed Hope 57472's effect 0 mask is [0x1000, 0x10000, 0] (Spell.dbc EffectSpellClassMask, no correction in SpellInfoCorrections.cpp):
// Greater Heal 48063 (family flags [0x1000, 0, 0]) and Penance's heals (47750, 52983–52985: [0, 0x10000, 0]), not Flash Heal 48071
// ([0x800, 0, 0]). The data differs from the plan's Flash Heal; the code reads the data (AuraEffect::IsAffectedOnSpell).
test("Renewed Hope: +4 % crit for Greater Heal at a target under Weakened Soul (case 7998); Flash Heal is outside its mask; Improved Flash Heal's misc 7997 DUMMY adds nothing", () => {
  const l = priestLab(() => null, { enable: true, keep: [] });
  const gh = spellInfo(GREATER_HEAL), fh = spellInfo(FLASH_HEAL);
  l.tank.hp = Math.trunc(l.tank.maxHp * 0.4); // at or below 50 %: Improved Flash Heal's condition, which AzerothCore does not read
  const ghBefore = critChance(l.priest, l.tank, gh, undefined, true), fhBefore = critChance(l.priest, l.tank, fh, undefined, true);
  applyAura(l.world, l.priest, l.tank, spellInfo(WEAKENED_SOUL), 0, unitRng(l.world, l.priest));
  assert.equal(critChance(l.priest, l.tank, gh, undefined, true), ghBefore + 4);
  assert.equal(critChance(l.priest, l.tank, fh, undefined, true), fhBefore, "Flash Heal: not in 57472's mask, and 63506's DUMMY is not read");
  assert.ok(priestSheet().auraEffects.some((e) => e.spell === RENEWED_HOPE && e.aura === 112 && e.misc === 7998));
});

test("Renewed Hope's crit is for its class mask only: PW:S's chance does not move under Weakened Soul", () => {
  const l = priestLab(() => null, { enable: true });
  const pws = spellInfo(PWS);
  const before = critChance(l.priest, l.tank, pws, undefined, true);
  applyAura(l.world, l.priest, l.tank, spellInfo(WEAKENED_SOUL), 0, unitRng(l.world, l.priest));
  assert.equal(critChance(l.priest, l.tank, pws, undefined, true), before);
});
