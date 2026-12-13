import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { assignedSlots } from "../src/engine/director.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { plainValue, spellInfo } from "../src/engine/spells/data.ts";

function holy() {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Lichtbringer", cls: "paladin", role: "healer" }, { name: "Valdris", cls: "deathknight", role: "tank" }, { name: "Almaamanar", cls: "mage", role: "ranged" }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0]);
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot!, controlledClass: "paladin" });
  const me = world.units.find(u => u.ai.controlled)!;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + 20, y: dummy.pos.y };
  me.facing = Math.PI;
  const tank = world.units.find(u => u.kind === "player" && u !== me && u.role === "tank")!;
  const mage = world.units.find(u => u.kind === "player" && u !== me && u !== tank)!;
  mage.pos = { x: me.pos.x + 5, y: me.pos.y };
  const bar = barOf("paladin:healer");
  const press = (spell: number, target: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    me.target = target;
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  return { world, systems, me, dummy, tank, mage, press };
}

test("Holy Shock damages an enemy in front (48823) and heals a friend (48821); an enemy behind is refused (spell_pal_holy_shock)", () => {
  const { world, systems, me, dummy, mage, press } = holy();
  press(48825, dummy.id);
  run(world, 1600, systems);
  assert.ok(world.events.some(e => e.e === "damage" && e.source === me.id && e.unit === dummy.id && e.spell === 48823), "the damage rank 7");
  run(world, 6000, systems);
  mage.hp = Math.trunc(mage.hp / 2);
  press(48825, mage.id);
  run(world, 1600, systems);
  assert.ok(world.events.some(e => e.e === "heal" && e.source === me.id && e.unit === mage.id && e.spell === 48821), "the heal rank 7");
  run(world, 6000, systems);
  me.facing = 0;
  const before = world.events.length;
  press(48825, dummy.id);
  run(world, 200, systems);
  assert.ok(world.events.slice(before).some(e => e.e === "castFailed" && e.unit === me.id && e.spell === 48825 && e.reason === "facing"), "not in front");
});

test("Beacon of Light copies a heal on another raid member to the beacon at 100 % of the heal before the taken modifiers", () => {
  const { world, systems, me, tank, mage, press } = holy();
  press(53563, tank.id);
  run(world, 1600, systems);
  assert.ok(tank.auras.some(a => a.spell === 53563 && a.source === me.id), "the beacon");
  assert.ok(me.auras.some(a => a.spell === 53651 && a.source === tank.id), "Light's Beacon around the beacon (its tick, spell_pal_beacon_of_light)");
  tank.hp = Math.trunc(tank.hp / 2);
  mage.hp = Math.trunc(mage.hp / 2);
  press(48785, mage.id);
  run(world, 2000, systems);
  const heal = world.events.find(e => e.e === "heal" && e.source === me.id && e.unit === mage.id && e.spell === 48785);
  const copy = world.events.find(e => e.e === "heal" && e.source === me.id && e.unit === tank.id && e.spell === 53653);
  assert.ok(heal && heal.e === "heal", "Flash of Light");
  assert.ok(copy && copy.e === "heal", "Flash of Light's beacon copy 53653");
  // The mage takes no healing modifier: the heal before the taken modifiers is the heal (with its overheal).
  assert.equal(copy.amount + (copy.overheal ?? 0), heal.amount + (heal.overheal ?? 0));
});

test("a heal on the beacon itself is not copied (spell_pal_light_s_beacon's CheckProc)", () => {
  const { world, systems, me, tank, press } = holy();
  press(53563, tank.id);
  run(world, 1600, systems);
  tank.hp = Math.trunc(tank.hp / 2);
  press(48785, tank.id);
  run(world, 2000, systems);
  assert.ok(world.events.some(e => e.e === "heal" && e.source === me.id && e.unit === tank.id && e.spell === 48785), "Flash of Light on the beacon");
  assert.ok(!world.events.some(e => e.e === "heal" && e.spell === 53653), "no copy");
});

test("Illumination returns the talent's 30 % of the base cost after a critical heal; Judgements of the Pure hastes casts", () => {
  const { world, systems, me, mage, press } = holy();
  for (let i = 0; i < 12 && !world.events.some(e => e.e === "heal" && e.source === me.id && e.crit); i++) {
    mage.hp = 1000;
    press(48785, mage.id);
    run(world, 2000, systems);
  }
  const crit = world.events.find(e => e.e === "heal" && e.source === me.id && e.crit);
  assert.ok(crit && crit.e === "heal", "a critical heal within 12 casts");
  const energize = world.events.find(e => e.e === "power" && e.unit === me.id && e.spell === 20272);
  assert.ok(energize && energize.e === "power", "Illumination's mana 20272");
  const s = spellInfo(crit.spell);
  const cost = s.cast.manaCost + Math.trunc(Math.fround(Math.fround(me.sheet!.baseMana * s.cast.manaCostPct) / 100));
  assert.equal(plainValue(20215, 1), 30);
  assert.equal(energize.amount, Math.trunc(Math.fround(Math.fround(cost * 30) / 100)));
  // Judgements of the Pure (54153): the judgement's haste aura.
  press(20166, me.id);
  run(world, 1600, systems);
  press(20271, 0);
  run(world, 1600, systems);
  assert.ok(me.auras.some(a => a.spell === 54153), "Judgements of the Pure's haste");
});
