import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf, ATTACK_BUTTON } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { POWER } from "../src/engine/spells/data.ts";
import { comboPointsOf } from "../src/engine/spells/combo.ts";
import { sheetOf, totalAttackPower } from "../src/engine/character/sheet.ts";
import { assignedSlots } from "../src/engine/director.ts";
import { absorbDamage } from "../src/engine/spells/absorb.ts";

function cat(behind = true) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Krallenpfote", cls: "druid", role: "melee" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "melee", controlledClass: "druid" });
  const me = world.units.find(u => u.ai.controlled)!;
  me.target = 0;
  const dummy = world.units[0]!;
  // Behind the dummy (it faces dummy.facing): 2 yd on the far side of its back.
  const back = dummy.facing + Math.PI * (behind ? 1 : 0);
  me.pos = { x: dummy.pos.x + 2 * Math.cos(back), y: dummy.pos.y + 2 * Math.sin(back) };
  me.facing = Math.atan2(dummy.pos.y - me.pos.y, dummy.pos.x - me.pos.x);
  const bar = barOf("druid:melee");
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  const hits = (spell: number) => world.events.filter(e => e.e === "damage" && e.source === me.id && e.spell === spell);
  return { world, systems, me, dummy, press, hits };
}

test("the cat's sheet: 1.0 s swings of the level-60 form damage, the feral attack power of the staff (getFeralBonus) and Predatory Strikes", () => {
  const s = sheetOf({ cls: "druid", role: "melee", race: 4, icc: false, enhancements: false, buffs: [] });
  assert.equal(s.form, 1);
  assert.ok(Math.abs(s.mainHand!.attackTime - 1000) <= 1, `SpellShapeshiftForm.dbc attackSpeed of cat: ${s.mainHand!.attackTime}`);
  assert.equal(s.mainHand!.formLevel, 60);
  assert.equal(s.offHand, null);
  // Staff 51022: (748 + 1123) × 500 / 3500 = 267.29 DPS → int32(× 14) − 767 = 2974 feral attack power, in the base value.
  assert.ok(s.attackPowerFields.base > 2974 + s.stats[0]! * 2 + s.stats[1]! - 20, `base ${s.attackPowerFields.base}`);
  // The form's weapon range: (60 × 0.85 … 60 × 1.25) × 1.0 + AP / 14, × the physical damage done percent.
  const ap = totalAttackPower(s);
  const pct = s.mainHand!.totalPct;
  assert.ok(Math.abs(s.mainHand!.minDamage - Math.fround((51 + ap / 14) * pct)) < 0.01, `min ${s.mainHand!.minDamage}`);
  assert.ok(Math.abs(s.mainHand!.maxDamage - Math.fround((75 + ap / 14) * pct)) < 0.01, `max ${s.mainHand!.maxDamage}`);
});

test("a cat has 100 energy, Mangle gives a combo point and its bleed debuff, and Rip spends them on a bleed of the attack power share", () => {
  const { world, systems, me, dummy, press, hits } = cat();
  assert.equal(casterState(me)!.powerType, POWER.ENERGY);
  assert.equal(me.maxPower, 100);
  press(ATTACK_BUTTON);
  for (let i = 0; i < 10 && comboPointsOf(me, dummy) < 5; i++) { me.power = 100; press(48566); run(world, 1100, systems); }
  assert.ok(dummy.auras.some(a => a.spell === 48566), "Mangle's debuff on the dummy");
  assert.ok(comboPointsOf(me, dummy) >= 3, `combo points ${comboPointsOf(me, dummy)}`);
  me.power = 100;
  assert.deepEqual(press(49800), []);
  run(world, 1100, systems);
  const rip = dummy.auras.find(a => a.spell === 49800 && a.source === me.id);
  assert.ok(rip, "Rip on the dummy");
  assert.equal(comboPointsOf(me, dummy), 0, "the finisher spent them");
  run(world, 4000, systems);
  assert.ok(hits(49800).length >= 1, "Rip ticks");
});

test("Shred needs the cat behind its target (SPELL_FAILED_NOT_BEHIND) and hits from there", () => {
  const front = cat(false);
  front.me.power = 100;
  front.press(48572);
  run(front.world, 100, front.systems);
  assert.ok(front.world.events.some(e => e.e === "castFailed" && e.unit === front.me.id && e.spell === 48572 && e.reason === "behind"), "refused: not behind");
  assert.equal(front.hits(48572).length, 0);
  const back = cat(true);
  back.me.power = 100;
  assert.deepEqual(back.press(48572), []);
  run(back.world, 1100, back.systems);
  assert.equal(back.hits(48572).length, 1);
});

test("Savage Roar puts on its damage buff 62071 and takes it off with itself; Tiger's Fury's +80 joins the weapon (held)", () => {
  const { world, systems, me, dummy, press } = cat();
  for (let i = 0; i < 6 && comboPointsOf(me, dummy) < 1; i++) { me.power = 100; press(48566); run(world, 1100, systems); }
  me.power = 100;
  assert.deepEqual(press(52610), []);
  run(world, 200, systems);
  const roar = me.auras.find(a => a.spell === 52610);
  assert.ok(roar, "Savage Roar");
  assert.ok(me.auras.some(a => a.spell === 62071), "its buff 62071");
  run(world, 1200, systems);
  const before = me.sheet!.mainHand!.totalValue;
  me.power = 100;
  assert.deepEqual(press(50213), []);
  run(world, 100, systems);
  assert.equal(me.sheet!.mainHand!.totalValue, before + 80, "Tiger's Fury's MOD_DAMAGE_DONE folded into the weapon");
  run(world, (roar!.until - world.time) + 100, systems);
  assert.ok(!me.auras.some(a => a.spell === 62071), "the buff goes with Savage Roar");
});

test("Ferocious Bite takes up to 30 more energy into its damage", () => {
  const { world, systems, me, dummy, press, hits } = cat();
  for (let i = 0; i < 6 && comboPointsOf(me, dummy) < 2; i++) { me.power = 100; press(48566); run(world, 1100, systems); }
  me.power = 100;
  assert.deepEqual(press(48577), []);
  run(world, 50, systems);
  assert.equal(hits(48577).length, 1);
  // 100 − its cost (35, Ferocious Bite's base, less the talents' reduction) − 30 more.
  assert.ok(me.power! <= 100 - 30 - 25, `energy left ${me.power}`);
});

function bear() {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Tatze", cls: "druid", role: "tank" }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0])!;
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot, controlledClass: "druid" });
  const me = world.units.find(u => u.ai.controlled)!;
  me.target = 0;
  const bar = barOf("druid:tank");
  const press = (spell: number) => {
    const n = spell === ATTACK_BUTTON ? 1 : bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  return { world, systems, me, press };
}

test("a bear has rage, from 0 at the pull (Unit::setPowerType); Enrage gives it and, with the T10 Feral 4P, Enraged Defense 70725", () => {
  const { world, systems, me, press } = bear();
  assert.equal(me.sheet!.form, 8);
  assert.equal(casterState(me)!.powerType, POWER.RAGE);
  assert.equal(me.maxPower, 1000);
  assert.equal(me.power, 0);
  assert.ok(me.sheet!.auras.includes(62600), "Savage Defense, a class passive of the bear forms");
  assert.deepEqual(press(5229), []);
  run(world, 200, systems);
  assert.ok(me.power! >= 200, `rage after Enrage ${me.power}`);
  assert.ok(me.auras.some(a => a.spell === 5229));
  assert.equal(me.auras.some(a => a.spell === 70725), me.sheet!.auras.includes(70726), "Enraged Defense with the T10 4P bonus only");
});

test("Enrage takes 59 % of Dire Bear Form's armour bonus off the sheet without the T10 4P bonus (spell_dru_bear_form_passive)", () => {
  const input = { cls: "druid", role: "tank", race: 4, icc: false, enhancements: false, buffs: [] } as const;
  const plain = sheetOf({ ...input, without: [70726] });
  const enraged = sheetOf({ ...input, without: [70726], held: [{ spell: 5229, mask: 1, amounts: { 0: 0 } }] });
  assert.ok(enraged.armor < plain.armor, `${enraged.armor} < ${plain.armor}`);
  const withT10 = sheetOf(input);
  if (withT10.auras.includes(70726)) assert.equal(sheetOf({ ...input, held: [{ spell: 5229, mask: 1, amounts: { 0: 0 } }] }).armor, withT10.armor);
});

test("Savage Defense: a crit puts on 62606, which absorbs a share of the attack power once", () => {
  const { world, systems, me, press } = bear();
  press(ATTACK_BUTTON);
  for (let i = 0; i < 30 && !me.auras.some(a => a.spell === 62606); i++) { me.power = 1000; press(48480); run(world, 2600, systems); }
  assert.ok(me.auras.some(a => a.spell === 62606), "Savage Defense from a crit");
  const { damage, absorbed } = absorbDamage(world, world.units[0]!, me, 100000, 1, null, "melee", world.time);
  // CalculatePct(GetTotalAttackPowerValue(BASE), Effects[EFFECT_0].CalcValue()): 62606's 25 %.
  assert.equal(absorbed, Math.trunc(Math.fround(Math.fround(Math.fround(totalAttackPower(me.sheet!)) * 25) / 100)));
  assert.ok(absorbed > 0 && damage === 100000 - absorbed);
  assert.ok(!me.auras.some(a => a.spell === 62606), "one absorb ends it");
});

test("Frenzied Regeneration turns up to 10 rage a second into health; Survival Instincts raises the maximum health", () => {
  const { world, systems, me, press } = bear();
  const before = me.maxHp;
  assert.deepEqual(press(61336), []);
  run(world, 100, systems);
  assert.ok(me.maxHp > before * 1.29, `${me.maxHp} from ${before}`);
  me.hp = Math.trunc(me.maxHp / 2);
  me.power = 1000;
  run(world, 1600, systems);
  const hp = me.hp;
  assert.deepEqual(press(22842), []);
  run(world, 3100, systems);
  assert.ok(world.events.some(e => e.e === "heal" && e.spell === 22845), "its heal 22845");
  assert.ok(me.hp > hp, `${me.hp} > ${hp}`);
  assert.ok(me.power! <= 1000 - 300 + 100, `rage spent: ${me.power}`);
});
