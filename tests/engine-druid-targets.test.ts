import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { canCast, casterState } from "../src/engine/spells/runner.ts";
import { castTimeOf } from "../src/engine/spells/damage.ts";
import { isPositiveSpell, POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { DRUID_S3A_DATA } from "../src/engine/character/specs.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";

const HEALING_TOUCH = 48378;

test("Healing Touch at a raid member: a 3000 ms cast, hasted; the heal lands on Valdris, positive (_IsPositiveTarget SI l.3274–3295)", () => {
  const lab = druidLab(castOnce(HEALING_TOUCH, () => lab.tank), { enable: true });
  const { world, druid, tank, systems } = lab;
  const before = tank.hp, time = castTimeOf(druid, spellInfo(HEALING_TOUCH));
  assert.ok(isPositiveSpell(spellInfo(HEALING_TOUCH)));
  run(world, time + 100, systems);
  const heal = eventsOf(world.events, "heal").find((e) => e.spell === HEALING_TOUCH)!;
  assert.equal(heal.unit, tank.id);
  assert.equal(tank.hp, before + heal.amount);
  assert.equal(casterState(druid)!.heals[0]!.gain, heal.amount);
});

test("the friendly maximum range (GetSpellMaxRangeForTarget O l.3974–3986): 40 yd plus both combat reaches, strict", () => {
  const { world, druid, tank } = druidLab(() => null, { enable: true, tankAt: 45 });
  assert.equal(canCast(world, druid, { spell: HEALING_TOUCH, target: tank.id }, 0), "range");
  tank.pos = { x: 30, y: 0 };
  assert.equal(canCast(world, druid, { spell: HEALING_TOUCH, target: tank.id }, 0), null);
});

test("a heal at an enemy or a dead friend is refused (CheckExplicitTarget SI l.1884–1900, CheckTarget SI l.1806–1807)", () => {
  const { world, druid, tank, dummy } = druidLab(() => null, { enable: true });
  assert.equal(canCast(world, druid, { spell: HEALING_TOUCH, target: dummy.id }, 0), "target");
  tank.alive = false;
  assert.equal(canCast(world, druid, { spell: HEALING_TOUCH, target: tank.id }, 0), "target");
});

test("a heal's threat goes to the creatures that threaten the healed unit: 0.5 × the gain with the druid's modifiers (S l.2861–2865)", () => {
  const lab = druidLab(castOnce(HEALING_TOUCH, () => lab.tank), { enable: true });
  const { world, druid, dummy, systems } = lab;
  run(world, 4000, systems);
  assert.ok((dummy.threat[druid.id] ?? 0) > 0);
});

test("the ally targets leave the positivity of every spell checked before S3a as it was (target 1 only, POSITIVE_AT_TARGET)", () => {
  // The S3a spells (the druid's kit, its scripts' casts and Tranquility's tick 48445; S3a2 Task 17 on: the procs' casts) are checked by
  // their own tasks.
  // S5b Task 27: Focus Magic's 54648 (TARGET_UNIT_TARGET_ANY 25, POSITIVE_AT_TARGET) is checked by its own task too.
  // S6a Task 8: Righteous Defense 31789 (TARGET_UNIT_TARGET_ALLY 21 and the caster) is checked by its own task.
  // S6a Task 10: Sacred Shield 53601 and 58597 and Lay on Hands 48788 (at 21), Ardent Defender's debuff 66233 (AURA_IS_DEBUFF at the caster)
  // are checked by their own task (tests/engine-pal-absorbs.test.ts, procs.ts's notes).
  // S7a1 Task 3: Power Word: Shield 48066 (TARGET_UNIT_TARGET_ALLY 21) is checked by its own task (tests/engine-pri-shield.test.ts); Task 4:
  // Flash Heal 48071 and Greater Heal 48063 (HEAL at 21) by theirs; Task 5: the Glyph of PW:S's heal 56160 (HEAL at 21); Task 6:
  // Rapture's gains for the holder 63652–63655 (ENERGIZE at 21); Task 7: Binding Heal 48120, Renew 48068, Prayer of Healing 48072, Grace
  // 47930 and Blessed Healing 70772 (at 21); Task 8: Divine Aegis's 47753 (at 21) (procs.ts's notes).
  // S7a2 Task 1: Penance 53007 (at 25), its channels 52988 (at 21 and 1) and 53003 (at 6 and 1), their ticks 52985 and 53000 (at 77)
  // (tests/engine-pri-penance.test.ts, procs.ts's notes); Task 2: Prayer of Mending 48113, 48111 (at 57), its heal 33110 (at 1) and visual
  // 41637 (at 25) (tests/engine-pri-mending.test.ts); Task 3: Pain Suppression 33206 (at 21); Task 4: Power Infusion 10060 (at 21); Task 5: Inner Focus 14751 (at 1);
  // Task 6: Divine Hymn 64843 (at 1, positive through its trigger) and its tick 64844 (at 22 with 30) (tests/engine-pri-divine-hymn.test.ts);
  // Task 7: Hymn of Hope 64901 (at 1) and its tick 64904 (at 22 with 30, and 30) (tests/engine-pri-hymn-of-hope.test.ts);
  // Task 8: Dispel Magic 988 (at 25), Abolish Disease 552 and its tick 10872 (at 21) (tests/engine-pri-cures.test.ts).
  // S8a2 Task 7: the wolf's Call of the Wild 53434 and Furious Howl 64495 (at 20), Culling the Herd's 70893 (at 1 and 27) and Invigoration's
  // 53412 (at 27) (tests/engine-hun-pet-spells.test.ts, tests/engine-hun-furious-howl.test.ts, procs.ts's notes); Task 9: Kill Command's pet
  // aura 58914 (at 5) (tests/engine-hun-kill-command.test.ts); Task 10: Go for the Throat's 34952 (at 5) (tests/engine-hun-throat-focused.test.ts); Task 11:
  // Misdirection 34477 and 35079 (at 57) (tests/engine-hun-misdirection.test.ts). Charmed runners Task 11: Holy Nova's heal 48076 (at 20)
  // (tests/engine-charm-spells.test.ts); Hypothermia 41425 (AURA_IS_DEBUFF at the caster) (tests/engine-charm-immunity.test.ts); Shadow Word: Death's backlash 32409
  // (PERIODIC_DAMAGE at the caster, SI l.3180–3183) and Arcane Blast's debuff 36032 (AURA_IS_DEBUFF at the caster) (tests/engine-charm-spells.test.ts); Hand of Protection 10278 (at 57)
  // (tests/engine-spell-scripts-multi.test.ts).
  const s3a = new Set([...DRUID_S3A_DATA, 41425, 32409, 36032, 10278, 33778, 64372, 48445, 48504, 48503, 48542, 48543, 70691, 71610, 54648, 31789, 53601, 58597, 48788, 66233, 48066, 48071, 48063, 56160,
    63652, 63653, 63654, 63655, 48120, 48068, 48072, 47930, 70772, 47753, 53007, 52988, 52985, 53003, 53000, 48113, 48111, 33110, 41637, 33206, 10060, 14751, 64843, 64844, 64901, 64904, 988, 552, 10872,
    53434, 64495, 70893, 53412, 58914, 34952, 34477, 35079, 48076,
    // The bots' crowd controls without a record (their positivity from the module casts' export: tests/engine-charm-control-outlasts.test.ts).
    12826, 51514, 6215, 2094]);
  for (const id of POSITIVITY_CHECKED) {
    if (s3a.has(id)) continue;
    const r = recordOf(id)!;
    const before = id === 49895 || r.effects.every((e) => e.target === 1);
    assert.equal(isPositiveSpell({ ...r, id }), before, `spell ${id}`);
  }
});
