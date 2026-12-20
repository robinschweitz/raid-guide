// S8a1 Task 11: Rapid Fire (+40 % ranged haste, its cooldown −120 s by Rapid Killing), Readiness (spell_hun_readiness HUN l.669–719),
// Rapid Killing's kill proc (Unit::Kill U l.13760–13778; PROC_ATTR_REQ_EXP_OR_HONOR SM l.894–897, Player::isHonorOrXPTarget
// P l.13006–13020) [Q 2].
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { castTimeOf, damageDone } from "../src/engine/spells/damage.ts";
import { getAttackTime, swingTime } from "../src/engine/spells/swing.ts";
import { creatureOf } from "../src/engine/spells/melee.ts";
import { isHonorOrXPTarget } from "../src/engine/spells/procs.ts";
import { castSequence, secondDummy } from "./dk-helpers.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";

const RAPID_FIRE = 3045, READINESS = 23989, AIMED = 49050, ARCANE = 49045, STEADY = 49052, RAPID_KILLING = 34949, RK_BUFF = 35099;

test("Rapid Fire: the timer int32(3000 × 0.95098603 × (100 / 115) × (100 / 140)) = 1771, Steady Shot 1181; its cooldown 300000 − 120000 (Rapid Killing)", () => {
  const l = hunterLab(castSequence([RAPID_FIRE]), { enable: true });
  run(l.world, 10, l.systems);
  assert.ok(heldOf(l.hunter, RAPID_FIRE, l.hunter));
  assert.equal(swingTime(l.hunter, 2), 1771);
  assert.equal(castTimeOf(l.hunter, spellInfo(STEADY)), 1181);
  assert.equal(casterState(l.hunter)!.cooldowns[RAPID_FIRE], 180000);
});

test("Readiness ends Rapid Fire's and Aimed Shot's cooldowns, not its own (HUN l.688–715)", () => {
  const l = hunterLab(castSequence([RAPID_FIRE, AIMED, READINESS]), { enable: true });
  run(l.world, 5000, l.systems);
  const state = casterState(l.hunter)!;
  assert.ok(state.log.some((x) => x.spell === READINESS), "Readiness was cast");
  const cd = state.cooldowns;
  assert.equal(cd[RAPID_FIRE], undefined);
  assert.equal(cd[AIMED], undefined);
  assert.ok((cd[READINESS] ?? 0) > 5000);
});

test("Readiness after Chimera Shot (category 0, CategoryRecoveryTime 6000) keeps its own cooldown: category 0 is no category (DBCStores.cpp l.436–438)", () => {
  const CHIMERA = 53209;
  const l = hunterLab(castSequence([CHIMERA, READINESS]), { enable: true });
  run(l.world, 5000, l.systems);
  const state = casterState(l.hunter)!;
  assert.ok(state.log.some((x) => x.spell === CHIMERA) && state.log.some((x) => x.spell === READINESS), "both were cast");
  assert.equal(state.cooldowns[CHIMERA], undefined, "Chimera Shot's cooldown ended");
  assert.ok((state.cooldowns[READINESS] ?? 0) > 5000, "Readiness keeps its own");
});

test("a player without a ranged weapon has the base ranged attack time 2000 (Player.cpp l.5494, Unit.h l.43)", () => {
  const l = hunterLab(() => null, { enable: true });
  const unarmed = { ...l.hunter, sheet: { ...l.hunter.sheet!, ranged: null } } as typeof l.hunter;
  assert.equal(getAttackTime(unarmed, 2), 2000);
});

test("Rapid Killing: killing the dummy (level 83, not NO_XP) gives 35099; the next Arcane Shot is × 1.2: int32(f(1328 × 1.05) × 1.2) = 1673", () => {
  const l = hunterLab(castSequence([AIMED]), { enable: true, keep: [RAPID_KILLING] });
  assert.equal(creatureOf(l.world, l.dummy).flagsExtra & 0x40, 0, "creature_template 31146 flags_extra 262144: not NO_XP");
  delete l.dummy.keepsHealth;
  l.dummy.hp = 1;
  run(l.world, 2000, l.systems);
  assert.equal(l.dummy.alive, false);
  assert.ok(heldOf(l.hunter, RK_BUFF, l.hunter), "35099 on the killer");
  const ctx = { spell: ARCANE, applied: [] as string[] };
  assert.equal(damageDone(l.world, l.hunter, l.dummy, spellInfo(ARCANE), 0, 492, "direct", 1, ctx), 1673);
});

test("Rapid Killing's 35099 goes with the Arcane Shot it modified (1 charge, PROC_ATTR_REQ_SPELLMOD: P l.10264–10275)", () => {
  const sequence: (number | { spell: number; target: number })[] = [AIMED];
  const l = hunterLab(castSequence(sequence), { enable: true, keep: [RAPID_KILLING] });
  const other = secondDummy(l.world, { x: 30, y: 0 });
  delete l.dummy.keepsHealth;
  l.dummy.hp = 1;
  run(l.world, 2000, l.systems);
  assert.ok(heldOf(l.hunter, RK_BUFF, l.hunter), "35099 after the kill");
  // castSequence reads its list as it goes: the Arcane Shot at the other dummy comes next.
  sequence.push({ spell: ARCANE, target: other.id });
  run(l.world, 3000, l.systems);
  assert.ok(casterState(l.hunter)!.log.some((x) => x.spell === ARCANE), "Arcane Shot was cast");
  assert.equal(heldOf(l.hunter, RK_BUFF, l.hunter), undefined);
});

test("no kill, no Rapid Killing: the dummy that keeps its health never dies", () => {
  const l = hunterLab(castSequence([AIMED]), { enable: true, keep: [RAPID_KILLING] });
  l.dummy.hp = 1;
  run(l.world, 2000, l.systems);
  assert.equal(heldOf(l.hunter, RK_BUFF, l.hunter), undefined);
});

test("isHonorOrXPTarget: the gray level at 80 is 71 (Acore::XP::GetGrayLevel, Formulas.h l.46–61)", () => {
  const l = hunterLab();
  assert.equal(isHonorOrXPTarget(l.world, l.hunter, l.dummy), true);
  l.dummy.level = 71;
  assert.equal(isHonorOrXPTarget(l.world, l.hunter, l.dummy), false);
  l.dummy.level = 72;
  assert.equal(isHonorOrXPTarget(l.world, l.hunter, l.dummy), true);
});
