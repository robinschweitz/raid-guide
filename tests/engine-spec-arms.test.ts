// The Arms Warrior (spec key warrior:melee:arms, 17 Dec 2026): the premade's sheet, the kit on the bar, the bot on the training dummy, and
// the mechanics this spec adds: Rend's amount (spell_warr_rend), Overpower's combo point on a dodge (U l.12506–12517) and its 5 s end
// (U l.13038–13043), Taste for Blood and Sudden Death's ABILITY_IGNORE_AURASTATE (S l.5978–5990, U l.7469–7472), Execute's Sudden Death
// rage (spell_warr_execute), Sweeping Strikes (spell_warr_sweeping_strikes) and Juggernaut (spell_warr_charge).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { assignedSlots } from "../src/engine/director.ts";
import { run } from "../src/engine/world.ts";
import { simulate } from "../src/engine/recording.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { procMelee } from "../src/engine/spells/procs.ts";
import { addPct } from "../src/engine/spells/mods.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { comboPointsOf } from "../src/engine/spells/combo.ts";
import { KITS, SPECS, specsOf } from "../src/engine/character/specs.ts";
import { ROTATION_SOURCES } from "../src/engine/rotations.ts";
import { charmRowOf } from "../src/engine/spells/data.ts";
import { secondDummy } from "./dk-helpers.ts";

const KEY = "warrior:melee:arms";
const REND = 47465, OVERPOWER = 7384, MORTAL_STRIKE = 47486, EXECUTE = 47471, EXECUTE_DAMAGE = 20647, SWEEPING = 12328, SWEEPING_HIT = 12723;
const TASTE_FOR_BLOOD = 60503, SUDDEN_DEATH = 52437, CHARGE = 11578, JUGGERNAUT_BUFF = 65156;

function lab() {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Probe", cls: "warrior", role: "melee", spec: "arms" }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0])!;
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot, controlledClass: "warrior" });
  const me = world.units.find((u) => u.ai.controlled)!;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + 2, y: dummy.pos.y };
  me.facing = Math.PI;
  const bar = barOf(KEY);
  const press = (spell: number, target = dummy.id) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    me.target = target;
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  const fresh = (rage = 1000) => { me.power = rage; const s = casterState(me)!; s.cooldowns = {}; s.gcd = {}; };
  const casts = (spell: number, from = 0) => world.events.slice(from).filter((e) => e.e === "spell" && e.unit === me.id && e.spell === spell);
  return { world, systems, me, dummy, press, fresh, casts };
}

test("the spec: its key, Battle Stance held, the premade's polearm, and hit and expertise against a level 83 boss", () => {
  assert.equal(SPECS[KEY]!.spec, "arms");
  assert.deepEqual(specsOf("warrior", "melee"), ["fury", "arms"]);
  const { me } = lab();
  assert.equal(me.sheet!.spec, "arms");
  assert.equal(me.sheet!.form, 17, "Battle Stance (FORM_BATTLESTANCE 17)");
  assert.equal(me.sheet!.mainHand!.entry, 50425, "Oathbinder, the BiS list's polearm");
  assert.equal(me.sheet!.mainHand!.subclass, 6, "a polearm: Poleaxe Specialization's weapon");
  // The gear's 171 hit rating (5.215 %) and the race's 1 %; 125 expertise rating (15) and Strength of Arms' 4. Both below the caps
  // (8 % melee hit, 26 expertise for dodge): docs/GAPS.md records the shortfall.
  assert.ok(Math.abs(me.sheet!.meleeHit - 6.215) < 0.001, `melee hit ${me.sheet!.meleeHit}`);
  assert.equal(me.sheet!.expertise, 19);
  assert.ok(me.sheet!.meleeHit < 8 && me.sheet!.expertise < 26);
});

test("every kit spell is on the bar, the spec's charm row is exported, and its rotation is registered", () => {
  for (const id of KITS[KEY]!) assert.ok(barOf(KEY).spells.includes(id), `${id} on the bar`);
  for (const id of [REND, OVERPOWER, MORTAL_STRIKE, 46924, SWEEPING, 47475, EXECUTE]) assert.ok(KITS[KEY]!.includes(id), `${id} in the kit`);
  assert.ok(charmRowOf(KEY).slots);
  assert.equal((ROTATION_SOURCES["arms-warrior"] as { spec: string }).spec, KEY);
  // enableCaster checks the kit (runner.ts checkKit) when the lab is built.
  lab();
});

test("the bot on the dummy: a minute of Rend, Overpower, Mortal Strike, Slam and Execute's Sudden Death, all damage, no error", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Probe", cls: "warrior", role: "melee", spec: "arms" }];
  const r = simulate({ profile: "azerothcore", playbook, seed: 1, start: "pull", difficulty: "10n", seconds: 60, toEnd: true, every: 5000 });
  const me = r.frames[0]!.units.find((u) => u.kind === "player")!;
  const dealt = eventsOf(r.events, "damage").filter((e) => e.source === me.id);
  const by = (spell: number) => dealt.filter((e) => e.spell === spell);
  for (const spell of [6603, REND, OVERPOWER, MORTAL_STRIKE, 50783, EXECUTE_DAMAGE]) assert.ok(by(spell).length > 0, `${spell} dealt damage`);
  assert.ok(dealt.reduce((s, e) => s + e.amount, 0) > 200000, "real damage");
  assert.ok(eventsOf(r.events, "decision").some((e) => e.unit === me.id && e.spell === MORTAL_STRIKE), "the rotation decides");
  assert.equal(eventsOf(r.events, "notBuilt").length, 0, "nothing unbuilt reached");
});

test("Rend's amount: the weapon part, and 35 % more on a target above 75 % health (spell_warr_rend, WAR l.572–611)", () => {
  const { world, systems, me, dummy, press, fresh } = lab();
  const rendOn = () => dummy.auras.find((a) => a.spell === REND && a.source === me.id);
  const land = () => {
    for (let i = 0; i < 6 && !rendOn(); i++) { fresh(); press(REND); run(world, 1600, systems); }
    const aura = rendOn();
    assert.ok(aura, "Rend landed");
    // The tick amount after the done bonuses, where DoEffectCalcAmount runs for a DoT (SAE l.556–578; auras.ts periodicOf).
    return aura.periodic!.amount;
  };
  // A first Rend: its hit procs Death's Verdict's Paragon 67708 (15 s of strength), so both measured ones see the same attack power.
  land();
  dummy.auras = dummy.auras.filter((a) => a.spell !== REND);
  const high = land();
  dummy.auras = dummy.auras.filter((a) => a.spell !== REND);
  dummy.hp = Math.trunc(dummy.maxHp / 2);
  const low = land();
  assert.ok(low > 300, `the weapon part added to the base points 76 (${low})`);
  assert.equal(high, addPct(low, 35, true));
});

test("Overpower needs the combo point of a dodge, which ends after 5 s (U l.12506–12517, l.13038–13043); the cast takes it", () => {
  const { world, systems, me, dummy, press, fresh, casts } = lab();
  fresh();
  press(OVERPOWER);
  run(world, 100, systems);
  assert.equal(casts(OVERPOWER).length, 0, "no combo point: refused");
  procMelee(world, me, dummy, 0, { outcome: "dodge", damage: 0, blocked: 0 }, 1, world.time);
  assert.equal(comboPointsOf(me, dummy), 1, "a dodge gives one");
  run(world, 5100, systems);
  assert.equal(comboPointsOf(me, dummy), 0, "gone after REACTIVE_TIMER_START");
  procMelee(world, me, dummy, 0, { outcome: "dodge", damage: 0, blocked: 0 }, 1, world.time);
  fresh();
  press(OVERPOWER);
  run(world, 100, systems);
  assert.equal(casts(OVERPOWER).length, 1);
  assert.equal(comboPointsOf(me, dummy), 0, "the finish clears it");
});

test("Taste for Blood lets Overpower go without a combo point and keeps the points (S l.5978–5990, l.4421–4425)", () => {
  const { world, systems, me, dummy, press, fresh, casts } = lab();
  for (let i = 0; i < 6 && !me.auras.some((a) => a.spell === TASTE_FOR_BLOOD); i++) { fresh(); if (!dummy.auras.some((a) => a.spell === REND)) press(REND); run(world, 3100, systems); }
  assert.ok(me.auras.some((a) => a.spell === TASTE_FOR_BLOOD), "Rend's tick gave Taste for Blood (56638)");
  procMelee(world, me, dummy, 0, { outcome: "dodge", damage: 0, blocked: 0 }, 1, world.time);
  assert.equal(comboPointsOf(me, dummy), 1);
  const from = world.events.length;
  fresh();
  press(OVERPOWER);
  run(world, 100, systems);
  assert.equal(casts(OVERPOWER, from).length, 1);
  assert.ok(!me.auras.some((a) => a.spell === TASTE_FOR_BLOOD), "its charge spent");
  assert.equal(comboPointsOf(me, dummy), 1, "m_needComboPoints false: the dodge's point kept");
});

test("Sudden Death: Execute above 20 % health, and the rage kept at the talent's 10 (spell_warr_execute, WAR l.382–443)", () => {
  const { world, systems, me, dummy, press, fresh, casts } = lab();
  fresh();
  press(EXECUTE);
  run(world, 100, systems);
  assert.equal(casts(EXECUTE).length, 0, "the dummy is above 20 %");
  castTriggered(world, me, me, SUDDEN_DEATH, world.time);
  assert.ok(me.auras.some((a) => a.spell === SUDDEN_DEATH));
  const from = world.events.length;
  fresh(200);
  press(EXECUTE);
  run(world, 20, systems);
  assert.equal(casts(EXECUTE, from).length, 1);
  assert.ok(world.events.slice(from).some((e) => (e.e === "damage" || e.e === "miss") && e.unit === dummy.id && e.spell === EXECUTE_DAMAGE), "its damage spell 20647");
  assert.ok(!me.auras.some((a) => a.spell === SUDDEN_DEATH), "its charge spent");
  assert.equal(me.power, 100, "10 rage kept");
});

test("Sweeping Strikes copies a Mortal Strike's damage to a second enemy as 12723 (spell_warr_sweeping_strikes, WAR l.633–717)", () => {
  const { world, systems, me, dummy, press, fresh, casts } = lab();
  const other = secondDummy(world, { x: me.pos.x - 1, y: me.pos.y + 1.5 });
  fresh();
  press(SWEEPING, me.id);
  run(world, 1600, systems);
  assert.equal(casts(SWEEPING).length, 1);
  let copied = false;
  for (let i = 0; i < 6 && !copied; i++) {
    const from = world.events.length;
    fresh();
    press(MORTAL_STRIKE);
    run(world, 1600, systems);
    const hit = world.events.slice(from).find((e) => e.e === "damage" && e.unit === dummy.id && e.spell === MORTAL_STRIKE);
    copied = !!hit && world.events.slice(from).some((e) => e.e === "damage" && e.unit === other.id && e.spell === SWEEPING_HIT && e.amount > 0);
  }
  assert.ok(copied, "12723 on the second dummy");
});

test("Juggernaut: Charge in combat, and its buff 65156 after it (spell_warr_charge, WAR l.303–305)", () => {
  const { world, systems, me, dummy, press, fresh, casts } = lab();
  me.pos = { x: dummy.pos.x + 15, y: dummy.pos.y };
  fresh();
  press(CHARGE);
  run(world, 1600, systems);
  assert.equal(casts(CHARGE).length, 1, "in combat (the lab's pull), Juggernaut lifts NOT_IN_COMBAT_ONLY_PEACEFUL");
  assert.ok(me.auras.some((a) => a.spell === JUGGERNAUT_BUFF), "65156");
});
