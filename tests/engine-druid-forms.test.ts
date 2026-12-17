// A druid's forms in the fight (all classes goal, 17 Dec 2026): stance.ts setStance (HandleAuraModShapeshift SAE l.2009–2270), the kept
// powers (spells/power.ts), the client's toggle and autoUnshift (clientInput.ts, Wow.exe 0x80da80, 0x80ac90), HandleCancelAuraOpcode
// (spellQueue.ts handleCancelAura) and a Death Knight's presence swap, through the human's bar (actionBar.ts, inputs.ts).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf, buttonStates } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { POWER } from "../src/engine/spells/data.ts";
import { stanceOf } from "../src/engine/stance.ts";

function human(cls: string, role: string, name: string) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name, cls, role }];
  const slot = role === "tank" ? "mt" : role === "healer" ? "healers" : role;
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot, controlledClass: cls });
  const me = world.units.find((u) => u.ai.controlled)!;
  me.target = 0;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x - 2, y: dummy.pos.y };
  me.facing = 0;
  const bar = barOf(`${cls}:${role}`);
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  return { world, systems, me, dummy, bar, press };
}

test("cat to dire bear and back: rage from 0, energy kept beside it, the form's mana cost from the kept mana, Furor's energy on the way back", () => {
  const { world, systems, me, press } = human("druid", "melee", "Krallenpfote");
  const state = casterState(me)!;
  assert.equal(me.sheet!.form, 1);
  assert.equal(state.powerType, POWER.ENERGY);
  const mana = state.kept!.mana!.value;
  assert.ok(mana > 0 && mana <= me.sheet!.maxMana, `kept mana ${mana}`);
  assert.deepEqual(press(9634), []);
  run(world, 100, systems);
  assert.equal(stanceOf(me), 9634);
  assert.equal(me.sheet!.form, 8);
  assert.equal(state.powerType, POWER.RAGE);
  assert.equal(me.maxPower, 1000);
  assert.ok(state.kept!.energy, "the energy is kept beside rage");
  // Dire Bear Form's cost: 35% of the base mana (ManaCostPercentage), taken from the mana field (Spell::TakePower S l.5560).
  assert.ok(state.kept!.mana!.value < mana, `mana ${state.kept!.mana!.value} after the form's cost`);
  // Furor 3/5 (17059: 60%) rolls the rage of 17057 (urand(0, 99) < 60): 0 or 100.
  assert.ok(me.power === 0 || me.power === 100, `rage ${me.power}`);
  run(world, 1500, systems);
  assert.deepEqual(press(768), []);
  run(world, 100, systems);
  assert.equal(stanceOf(me), 768);
  assert.equal(state.powerType, POWER.ENERGY);
  assert.equal(me.maxPower, 100);
  // SetPower(POWER_ENERGY, 0), then 17099 with min(the energy before, Furor's 60) (SAE l.2128–2134): the kept energy was full; 100 ms of
  // regeneration since (10 a second) add one.
  assert.equal(me.power, 61);
  assert.ok(state.kept!.mana && !state.kept!.energy);
});

test("the form's button is lit and its press takes the druid to her caster form (CMSG_CANCEL_AURA); Innervate from cat cancels the form first (autoUnshift)", () => {
  const { world, systems, me, bar, press } = human("druid", "melee", "Krallenpfote");
  const state = casterState(me)!;
  const lit = () => buttonStates(world, me, bar, world.time)[bar.spells.indexOf(768)]!.lit;
  assert.equal(lit(), true);
  assert.deepEqual(press(768), []);
  run(world, 100, systems);
  assert.equal(stanceOf(me), 0);
  assert.equal(me.sheet!.form, 0);
  assert.equal(state.powerType, POWER.MANA);
  assert.equal(me.maxPower, me.sheet!.maxMana);
  assert.equal(lit(), false);
  // Back to cat, then Innervate: the client cancels the form and sends the cast (0x80ac90 → 0x726ce0).
  assert.deepEqual(press(768), []);
  run(world, 1600, systems);
  assert.equal(stanceOf(me), 768);
  assert.deepEqual(press(29166), []);
  run(world, 100, systems);
  assert.equal(stanceOf(me), 0);
  assert.ok(me.auras.some((a) => a.spell === 29166), "Innervate cast after the form went");
});

test("a Tree of Life druid presses Wrath: out of the form by autoUnshift, Wrath cast; Tree of Life again puts her back in the form", () => {
  const { world, systems, me, press } = human("druid", "healer", "Khaonan");
  assert.equal(stanceOf(me), 33891);
  // Wrath's StancesNot 0x2 names the tree (form 2): the client's check (0x72bac0) fails with 0x44 SPELL_FAILED_NOT_SHAPESHIFT, and with
  // autoUnshift on and Tree of Life's flags1 2257 without SHAPESHIFT_FLAG_DONT_AUTO_UNSHIFT the form is cancelled and the cast sent.
  assert.deepEqual(press(48461), []);
  run(world, 3000, systems);
  assert.equal(stanceOf(me), 0);
  assert.ok(world.events.some((e) => e.e === "damage" && e.source === me.id && e.spell === 48461), "Wrath landed");
  assert.deepEqual(press(33891), []);
  run(world, 1600, systems);
  assert.equal(stanceOf(me), 33891);
  assert.equal(me.sheet!.form, 2);
});

test("a Death Knight swaps presences: Frost to Blood takes the presence's sheet; pressing the held presence changes nothing (NO_AURA_CANCEL)", () => {
  const { world, systems, me, press } = human("deathknight", "tank", "Valdris");
  assert.equal(stanceOf(me), 48263);
  const maxHp = me.maxHp;
  assert.deepEqual(press(48263), []);
  run(world, 100, systems);
  assert.equal(stanceOf(me), 48263);
  assert.deepEqual(press(48266), []);
  run(world, 100, systems);
  assert.equal(stanceOf(me), 48266);
  assert.ok(!me.sheet!.auras.includes(48263) && !me.sheet!.auras.includes(61261), "Frost Presence and its stamina 61261 gone");
  assert.ok(me.maxHp < maxHp, `Frost Presence's health gone: ${me.maxHp} < ${maxHp}`);
});
