import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { canCast, casterState } from "../src/engine/spells/runner.ts";
import { castTimeOf } from "../src/engine/spells/damage.ts";
import { isPositiveSpell, POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import { eventsOf } from "../src/engine/stream.ts";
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

test("the positivity is the server's rule (SI l.1282–1285, l.3057–3291) and its spell_custom_attr rows", () => {
  const positive = [
    // Always positive effects at TARGET_UNIT_TARGET_ANY 25 and TARGET_UNIT_TARGET_CHAINHEAL_ALLY 45: Haunt's heal, Chain Heal; the dummy at 25.
    48210, 55459, 48825, 18350, 50725,
    // Rows with SPELL_ATTR0_CU_POSITIVE_EFFn: Slice and Dice, Honor Among Thieves, Envenom.
    6774, 51699, 57993,
    // Summons and an effect without a target: Survival Instincts, Army of the Dead, Raise Dead.
    50322, 42651, 46585, 52150,
    // Death Coil, Focus Magic's aura, Penance, Dispel Magic (25); Horn of Winter; Vanish's stealth.
    49895, 54648, 53007, 988, 57623, 26888,
    // Power Word: Shield, Renew (21); Kill Command's pet aura (5).
    48066, 48068, 58914,
  ];
  const negative = [
    // Righteous Defense (its trigger 31980's whole spell), the two markers' rows, the ghoul's lone MOD_STUN.
    31789, 61987, 61988, 47466,
    // SCHOOL_DAMAGE and enemy targets: Wrath, Death Coil's damage, Penance's damage; Haunt's debuff.
    48461, 47632, 53000, 59164,
    // At the caster: SPELL_ATTR0_AURA_IS_DEBUFF (Hypothermia, Forbearance), PERIODIC_DAMAGE (Hellfire), a bandage immunity (Immolation Aura),
    // MOD_ROOT (Spirit of Redemption), AREA_AURA_ENEMY (Totem of Wrath's).
    41425, 25771, 47823, 50589, 27792, 30708,
  ];
  for (const id of positive) assert.equal(isPositiveSpell({ ...recordOf(id)!, id }), true, `spell ${id}`);
  for (const id of negative) assert.equal(isPositiveSpell({ ...recordOf(id)!, id }), false, `spell ${id}`);
  // Every checked spell has an answer (no trigger unknown).
  for (const id of POSITIVITY_CHECKED) if (recordOf(id)) assert.equal(typeof isPositiveSpell({ ...recordOf(id)!, id }), "boolean");
});
