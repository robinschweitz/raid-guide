// S8a2 Task 16: the premade's item and aspect procs, the last of Ocnan's sheet auras: the T10 2P 70727 (Exploit Weakness 70728 on Auto Shot, at
// him and his pet: SIC l.414–421) and 4P 70730 (Stinger 71007 on Serpent Sting's ticks), Whispering Fanged Skull 71402 (Icy Rage 71401),
// Deathbringer's Will 71519 (the hunter's list, I l.5316), Aspect of the Dragonhawk's 61848 (Monkey Speed 60798 on a dodge) and the Glyph of
// Mend Pet 57870 (never met without Mend Pet [Q 6]).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { procOf, recordOf } from "../src/engine/spells/data.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { auraScripts } from "../src/engine/spells/hooks.ts";
import { auraEffectsOf } from "../src/engine/spells/mods.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { canCast } from "../src/engine/spells/castable.ts";
import { creatureSwing, creatureTable } from "../src/engine/spells/melee.ts";
import type { Decider } from "../src/engine/spells/runner.ts";
import { scripted } from "./frost-helpers.ts";
import { hunterLab, hunterSheet } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";

const T10_2P = 70727, EXPLOIT_WEAKNESS = 70728, T10_4P = 70730, STINGER = 71007, SKULL = 71402, ICY_RAGE = 71401, DBW = 71519;
const DRAGONHAWK_PROC = 61848, MONKEY_SPEED = 60798, GLYPH_OF_MEND_PET = 57870;
const AGILITY = 71485, AIM = 71491, POWER = 71486;
const AUTO_SHOT = 75, SERPENT = 49001;

/** Auto Shot on, Serpent Sting whenever the dummy lacks his: the procs' events. */
const shooter: Decider = (w, u, at) => {
  const state = casterState(u)!;
  if (!state.autoRepeat && canCast(w, u, { spell: AUTO_SHOT, target: u.target! }, at) === null) return { spell: AUTO_SHOT, target: u.target! };
  const dummy = w.units[u.target!]!;
  if (!heldOf(dummy, SERPENT, u) && canCast(w, u, { spell: SERPENT, target: dummy.id }, at) === null) return { spell: SERPENT, target: dummy.id };
  return null;
};
const onAt = (l: ReturnType<typeof hunterLab>, spell: number, unit: number) => eventsOf(l.world.events, "aura").filter((e) => e.on && e.spell === spell && e.unit === unit).map((e) => e.t);

test("the whole premade with the wolf passes the kit check (no aura left out)", () => {
  const l = hunterLab(() => null, { sheet: hunterSheet(), enable: true, pet: true });
  for (const id of [T10_2P, T10_4P, SKULL, DBW, GLYPH_OF_MEND_PET]) assert.ok(l.hunter.sheet!.auras.includes(id), `aura ${id} on the sheet`);
});

test("four minutes of Auto Shot and Serpent Sting: Exploit Weakness on Ocnan and the wolf, Stinger, Icy Rage 45 s apart, one Deathbringer's Will buff 105 s apart", () => {
  const l = hunterLab(shooter, { sheet: hunterSheet(), enable: true, pet: true, seed: 3 });
  run(l.world, 240_000, l.systems);
  const weakness = onAt(l, EXPLOIT_WEAKNESS, l.hunter.id);
  assert.ok(weakness.length > 0, "Exploit Weakness procs");
  // The corrected targets (TARGET_UNIT_CASTER with TARGET_UNIT_PET): the wolf gets it with each proc.
  assert.deepEqual(onAt(l, EXPLOIT_WEAKNESS, l.pet!.id), weakness);
  assert.ok(onAt(l, STINGER, l.hunter.id).length > 0, "Stinger procs");
  const rage = onAt(l, ICY_RAGE, l.hunter.id);
  assert.ok(rage.length > 0, "Icy Rage procs");
  for (let i = 1; i < rage.length; i++) assert.ok(rage[i]! - rage[i - 1]! >= procOf(SKULL)!.cooldown);
  const will = [AGILITY, AIM, POWER].flatMap((b) => onAt(l, b, l.hunter.id)).sort((a, b) => a - b);
  assert.ok(will.length > 0, "a Deathbringer's Will buff");
  for (let i = 1; i < will.length; i++) assert.ok(will[i]! - will[i - 1]! >= procOf(DBW)!.cooldown);
  // No Mend Pet, no glyph proc.
  assert.equal(eventsOf(l.world.events, "aura").filter((e) => e.spell === 57894).length, 0);
});

test("Exploit Weakness: +15 % damage done (MOD_DAMAGE_PERCENT_DONE, all schools) held by Ocnan and the wolf", () => {
  const l = hunterLab(() => null, { enable: true, pet: true });
  castTriggered(l.world, l.hunter, l.hunter, EXPLOIT_WEAKNESS, 0);
  for (const u of [l.hunter, l.pet!]) {
    assert.ok(heldOf(u, EXPLOIT_WEAKNESS, l.hunter), u.name);
    assert.ok(auraEffectsOf(u).some((e) => e.spell === EXPLOIT_WEAKNESS && e.aura === 79 && e.amount === 15 && e.misc === 127), u.name);
  }
});

test("Stinger: +20 % attack power and ranged attack power (MOD_ATTACK_POWER_PCT 166, MOD_RANGED_ATTACK_POWER_PCT 167)", () => {
  const l = hunterLab(() => null, { enable: true });
  const before = l.hunter.sheet!;
  castTriggered(l.world, l.hunter, l.hunter, STINGER, 0);
  const after = l.hunter.sheet!;
  assert.ok(Math.abs(after.attackPowerFields.multiplier - before.attackPowerFields.multiplier - 0.2) < 1e-6);
  assert.ok(Math.abs(after.rangedAttackPowerFields.multiplier - before.rangedAttackPowerFields.multiplier - 0.2) < 1e-6);
});

test("Icy Rage: +1100 attack power and ranged attack power (MOD_ATTACK_POWER 99, MOD_RANGED_ATTACK_POWER 124) for 15 s", () => {
  const l = hunterLab(() => null, { enable: true });
  const before = l.hunter.sheet!;
  castTriggered(l.world, l.hunter, l.hunter, ICY_RAGE, 0);
  const after = l.hunter.sheet!;
  assert.equal(after.attackPowerFields.mods - before.attackPowerFields.mods, 1100);
  assert.equal(after.rangedAttackPowerFields.mods - before.rangedAttackPowerFields.mods, 1100);
  assert.equal(heldOf(l.hunter, ICY_RAGE, l.hunter)!.until, 15_000);
});

test("Deathbringer's Will: the hunter's list in order (Agility of the Vrykul, Aim of the Iron Dwarves, Power of the Taunka), one draw (I l.5316, l.5333–5334)", () => {
  for (const [draw, buff] of [[0, AGILITY], [0.34, AIM], [0.67, POWER]] as const) {
    const l = hunterLab(() => null, { keep: [DBW], enable: true });
    l.hunter.rng = scripted(draw, 32);
    const call = { world: l.world, holder: l.hunter, caster: l.hunter, spell: DBW, record: recordOf(DBW)!, held: null, amount: () => 0,
      ev: { actor: l.hunter, target: l.dummy, typeMask: 0x40, spellTypeMask: 1, phase: 2, hitMask: 1, spell: null, school: 1, cast: null, damage: 1000, hand: 0 as const, at: 0 } };
    assert.equal(auraScripts["spell_item_deathbringers_will_normal"]!.effectProc![0]!(call), "prevent");
    assert.deepEqual([AGILITY, AIM, POWER].filter((b) => heldOf(l.hunter, b)), [buff]);
  }
});

test("Agility of the Vrykul +600 agility, Power of the Taunka +1200 attack power and ranged attack power (held)", () => {
  const l = hunterLab(() => null, { enable: true });
  const before = l.hunter.sheet!;
  castTriggered(l.world, l.hunter, l.hunter, POWER, 0);
  assert.equal(l.hunter.sheet!.attackPowerFields.mods - before.attackPowerFields.mods, 1200);
  assert.equal(l.hunter.sheet!.rangedAttackPowerFields.mods - before.rangedAttackPowerFields.mods, 1200);
  const m = hunterLab(() => null, { enable: true });
  const agility = m.hunter.sheet!.stats[1]!;
  castTriggered(m.world, m.hunter, m.hunter, AGILITY, 0);
  assert.ok(m.hunter.sheet!.stats[1]! - agility >= 600, `${agility} → ${m.hunter.sheet!.stats[1]}`);
});

test("Aspect of the Dragonhawk's 61848 at a dodged swing: Monkey Speed as its chance gives it (spell_proc hitMask DODGE, the DBC's ProcChance)", () => {
  const l = hunterLab(() => null, { keep: [DRAGONHAWK_PROC], enable: true });
  assert.ok(heldOf(l.hunter, DRAGONHAWK_PROC, l.hunter) || l.hunter.sheet!.auras.includes(DRAGONHAWK_PROC));
  const t = creatureTable(l.world, l.dummy, l.hunter, 0);
  // urand(0, 10000) in the dodge band (after the miss, U l.3037–3072): a draw at its middle.
  l.dummy.rng = scripted((t.miss + t.dodge / 2) / 10001, 8);
  const r = creatureSwing(l.world, l.dummy, l.hunter, 1000, 0);
  assert.equal(r.outcome, "dodge");
  // SpellMgr::LoadSpellProcs (SM l.2124–2125): spell_proc's chance 0 takes the DBC's ProcChance, 0 for 61848; CalcProcChance (SA l.2398–2440)
  // adds the CHANCE_OF_SUCCESS spell mods (none in the premade for it): the dodge never gives Monkey Speed.
  assert.equal(procOf(DRAGONHAWK_PROC)!.chance, 0);
  assert.equal(recordOf(DRAGONHAWK_PROC)!.procChance, 0);
  assert.equal(heldOf(l.hunter, MONKEY_SPEED, l.hunter), undefined);
});

test("the Glyph of Mend Pet's proc entry meets Mend Pet's periodic heal only (spell_proc family mask 0x800000, DONE_PERIODIC) [Q 6]", () => {
  const p = procOf(GLYPH_OF_MEND_PET)!;
  assert.deepEqual([p.family, p.familyMask[0], p.procFlags], [9, 0x800000, 0x40000]);
});
