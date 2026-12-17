// The Combat Rogue's full bar (17 Dec 2026): stealth and its break rules (spells/stealth.ts), Vanish, the facing rules, Shiv, Blind, Sap,
// and the taken-damage break of the crowd controls (combat.ts applyDamage).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { comboPointsOf } from "../src/engine/spells/combo.ts";
import { planCast, type RefusalDetail } from "../src/engine/spells/castable.ts";
import { hasStealthAura, heldForm } from "../src/engine/spells/stealth.ts";
import { applyDamage } from "../src/engine/combat.ts";
import { getAttackTime } from "../src/engine/spells/swing.ts";
import { unitDef } from "../src/engine/units.ts";
import { creatureOf } from "../src/engine/spells/melee.ts";

const STEALTH = 1784, VANISH = 26889, VANISH_BUFF = 26888, AMBUSH = 48691, GARROTE = 48676, CHEAP_SHOT = 1833, BACKSTAB = 48657, GOUGE = 1776,
  BLIND = 2094, SHIV = 5938, SINISTER_STRIKE = 48638, SAP = 51724;

function rogue(behind = false) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Schatten", cls: "rogue", role: "melee" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "melee", controlledClass: "rogue" });
  const me = world.units.find(u => u.ai.controlled)!;
  me.target = 0;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + 2, y: dummy.pos.y };
  me.facing = Math.PI;
  // The dummy turned away from the rogue: she stands behind it.
  dummy.facing = behind ? Math.PI : 0;
  const bar = barOf("rogue:melee");
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  const refusal = (spell: number, target = dummy.id) => {
    const detail: RefusalDetail = {};
    const plan = planCast(world, me, { spell, target }, world.time, detail);
    return typeof plan === "string" ? { refusal: plan, result: detail.result } : null;
  };
  return { world, systems, me, dummy, bar, press, refusal };
}

test("the rogue's full bar holds the stealth openers, Vanish, the controls (Sap since the crowd control stage), Shiv and Fan of Knives", () => {
  const { bar } = rogue();
  for (const id of [STEALTH, VANISH, AMBUSH, GARROTE, CHEAP_SHOT, BACKSTAB, GOUGE, BLIND, SHIV, 51723, SAP]) assert.ok(bar.spells.includes(id), `${id} on the bar`);
});

test("Stealth gives FORM_STEALTH and MOD_STEALTH; the openers need it (ONLY_STEALTHED, the form's Stances, S l.5960–5966)", () => {
  const { world, systems, me, press, refusal } = rogue(true);
  assert.equal(refusal(AMBUSH)?.refusal, "shapeshift", "Ambush without stealth");
  me.power = 100;
  press(STEALTH);
  run(world, 50, systems);
  assert.ok(hasStealthAura(me), "stealthed");
  assert.equal(heldForm(me), 30, "FORM_STEALTH");
  // Ambush needs a dagger (HasItemFitToSpellRequirements in CheckItems, S l.7595–7602): the premade's axes (Gear.ts, 17 Dec 2026) refuse it.
  assert.deepEqual(refusal(AMBUSH), { refusal: "items", result: "SPELL_FAILED_EQUIPPED_ITEM_CLASS" }, "Ambush with axes");
  assert.equal(refusal(GARROTE), null, "Garrote from behind in stealth");
});

test("an opener takes the rogue's stealth at its cast (AURA_INTERRUPT_FLAG_CAST, S l.3775–3788); Ambush and Backstab need her behind (S l.6117–6119) before their dagger (CheckItems, S l.6245)", () => {
  const front = rogue(false);
  front.me.power = 100;
  front.press(STEALTH);
  run(front.world, 50, front.systems);
  assert.equal(front.refusal(AMBUSH)?.refusal, "behind", "Ambush from the front");
  assert.equal(front.refusal(BACKSTAB)?.refusal, "behind", "Backstab from the front");
  const { world, systems, me, dummy, press } = rogue(true);
  me.power = 100;
  press(STEALTH);
  run(world, 1100, systems);
  me.power = 100;
  const before = world.events.length;
  press(GARROTE);
  run(world, 50, systems);
  const fresh = world.events.slice(before);
  assert.ok(fresh.some(e => e.e === "aura" && e.unit === me.id && e.spell === STEALTH && !e.on), "stealth gone");
  assert.ok(fresh.some(e => (e.e === "aura" && e.unit === dummy.id && e.spell === GARROTE) || (e.e === "miss" && e.source === me.id && e.spell === GARROTE)), "Garrote cast");
  assert.ok(!hasStealthAura(me));
  void dummy;
});

test("Gouge needs the target facing the rogue (SPELL_FAILED_NOT_INFRONT, S l.6121–6123)", () => {
  const { refusal } = rogue(true);
  assert.deepEqual(refusal(GOUGE), { refusal: "facing", result: "SPELL_FAILED_NOT_INFRONT" });
  assert.equal(rogue(false).refusal(GOUGE), null);
});

test("a swing takes the stealth (AURA_INTERRUPT_FLAG_MELEE_ATTACK, AttackerStateUpdate U l.2791)", () => {
  const { world, systems, me, press } = rogue(true);
  me.power = 100;
  press(STEALTH);
  run(world, 50, systems);
  assert.ok(hasStealthAura(me));
  press(6603);
  run(world, 3000, systems);
  assert.ok(!hasStealthAura(me), "the first swing broke it");
});

test("Stealth is refused in combat (SPELL_ATTR0_NOT_IN_COMBAT_ONLY_PEACEFUL: SPELL_FAILED_AFFECTING_COMBAT)", () => {
  const { world, systems, me, press, refusal } = rogue(false);
  me.power = 100;
  press(SINISTER_STRIKE);
  run(world, 1100, systems);
  assert.notEqual(world.combatStart, null, "the fight began");
  assert.deepEqual(refusal(STEALTH, me.id), { refusal: "aura", result: "SPELL_FAILED_AFFECTING_COMBAT" });
});

test("Vanish in combat: its buff, the threat at 0 (EffectSanctuary SE l.4236–4240) and Stealth cast triggered (spell_rog_vanish ROG l.766–784)", () => {
  const { world, systems, me, dummy, press } = rogue(false);
  me.power = 100;
  press(SINISTER_STRIKE);
  run(world, 1100, systems);
  assert.notEqual(world.combatStart, null);
  dummy.threat[me.id] = 5000;
  me.power = 100;
  press(VANISH);
  run(world, 50, systems);
  assert.ok(me.auras.some(a => a.spell === VANISH_BUFF), "Vanish's buff 26888");
  assert.ok(me.auras.some(a => a.spell === STEALTH), "Stealth from the script");
  assert.equal(dummy.threat[me.id], 0, "threat scaled to 0");
  assert.equal(heldForm(me), 30);
  assert.ok((casterState(me)!.cooldowns[VANISH] ?? 0) > world.time, "Vanish's cooldown");
});

test("Shiv costs 20 + the off hand's speed / 100 (SPELL_ATTR4_WEAPON_SPEED_COST_SCALING, SI l.2882–2896) and casts 5940 (spell_rog_shiv)", () => {
  const { world, systems, me, dummy, press } = rogue(false);
  assert.equal(powerCostOf(me, spellInfo(SHIV)), 20 + Math.trunc(getAttackTime(me, 1) / 100));
  me.power = 100;
  const before = world.events.length, points = comboPointsOf(me, dummy);
  press(SHIV);
  run(world, 50, systems);
  const fresh = world.events.slice(before);
  assert.ok(fresh.some(e => e.e === "spell" && e.unit === me.id && e.spell === 5940), "5940 cast");
  if (fresh.some(e => e.e === "damage" && e.source === me.id && e.spell === 5940)) assert.equal(comboPointsOf(me, dummy), Math.min(points + 1, 5));
});

test("Blind confuses the inert dummy and damage takes it (AURA_INTERRUPT_FLAG_TAKE_DAMAGE, DealDamage U l.1037–1048)", () => {
  const { world, systems, me, dummy, press } = rogue(false);
  me.power = 100;
  for (let i = 0; i < 6 && !dummy.auras.some(a => a.spell === BLIND); i++) { me.power = 100; press(BLIND); run(world, 1100, systems); delete casterState(me)!.cooldowns[BLIND]; }
  assert.ok(dummy.auras.some(a => a.spell === BLIND), "Blind on the dummy");
  applyDamage(world, me, dummy, SINISTER_STRIKE, 100);
  assert.ok(!dummy.auras.some(a => a.spell === BLIND), "damage broke Blind");
});

test("Sap (the crowd control stage): stealthed, out of combat, at a humanoid (TargetCreatureType 71); the mechanical dummy and a target in combat refused", () => {
  const { world, systems, me, dummy, press, refusal } = rogue(true);
  me.power = 100;
  press(STEALTH);
  run(world, 50, systems);
  assert.ok(hasStealthAura(me));
  assert.equal(world.combatStart, null, "before the fight");
  // CheckTarget's creature type (SI l.1819–1825): the Heroic Training Dummy is CREATURE_TYPE_MECHANICAL 9, not in 71 (beast, dragonkin,
  // demon, humanoid).
  assert.deepEqual(refusal(SAP), { refusal: "target", result: "SPELL_FAILED_BAD_TARGETS" });
  // The same dummy as a humanoid (its creature data a test's own, boss.ts UnitDef.creature): Sap lands, 60 s on a creature that does not
  // diminish as a player (U l.11469–11478), and damage takes it (AURA_INTERRUPT_FLAG_TAKE_DAMAGE in its 0x480002).
  const def = unitDef(world, dummy)!, before = def.creature;
  def.creature = { ...creatureOf(world, dummy), type: 7 };
  try {
    assert.equal(refusal(SAP), null);
    press(SAP);
    run(world, 50, systems);
    const sap = dummy.auras.find((a) => a.spell === SAP);
    assert.ok(sap, "Sap on the humanoid");
    assert.equal(sap.until - sap.since!, 60_000);
    applyDamage(world, me, dummy, SINISTER_STRIKE, 100);
    assert.ok(!dummy.auras.some((a) => a.spell === SAP), "damage broke Sap");
    // A target in combat (SPELL_ATTR1_ONLY_PEACEFUL_TARGETS, SI l.1694–1695): every trained target once the fight is on.
    world.combatStart = world.time;
    casterState(me)!.gcd = {};
    assert.deepEqual(refusal(SAP), { refusal: "target", result: "SPELL_FAILED_TARGET_AFFECTING_COMBAT" });
  } finally {
    if (before) def.creature = before; else delete def.creature;
  }
});
