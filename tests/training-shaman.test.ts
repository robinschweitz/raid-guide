import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { assignedSlots } from "../src/engine/director.ts";

function shaman(profile: "azerothcore" | "rising-gods" = "azerothcore") {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Wolkenruf", cls: "shaman", role: "ranged" }];
  const { world, systems } = buildScenario({ profile, seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "ranged", controlledClass: "shaman" });
  const me = world.units.find(u => u.ai.controlled)!;
  me.target = 0;
  const bar = barOf("shaman:ranged");
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    assert.deepEqual(applyInputs(world, me, bar, [{ kind: "action", n }], []), []);
  };
  return { world, systems, me, bar, press };
}

test("the Elemental Shaman's bar: every damage spell lands on the dummy; Elemental Mastery, the shields and Wind Shear cast", () => {
  const { world, systems, me, press } = shaman();
  for (const spell of [49233, 60043, 49238, 49271, 49231, 16166, 57960, 49281, 57994]) { press(spell); run(world, 3500, systems); }
  press(49236); run(world, 3000, systems);
  for (const spell of [49238, 49271, 49233, 60043, 49231, 49236])
    assert.ok(world.events.some(e => e.e === "damage" && e.source === me.id && e.unit === 0 && e.spell === spell && e.amount > 0), `damage from ${spell}`);
  for (const spell of [16166, 57960, 49281]) assert.ok(world.events.some(e => e.e === "spell" && e.unit === me.id && e.spell === spell), `cast ${spell}`);
});

test("Lava Burst on her Flame Shock always crits (U l.9096–9103) and the T10 4-piece extends the Flame Shock by its amount", () => {
  const { world, systems, me, press } = shaman();
  assert.ok(me.sheet!.auras.includes(70817), "the premade wears the T10 4-piece");
  press(49233); run(world, 1600, systems);
  const fs = world.units[0]!.auras.find(a => a.spell === 49233 && a.source === me.id)!;
  assert.ok(fs, "Flame Shock on the dummy");
  const before = fs.until;
  for (let i = 0; i < 4; i++) {
    const cd = casterState(me)!.cooldowns[60043] ?? 0;
    if (cd > world.time) run(world, cd - world.time + 50, systems);
    press(60043); run(world, 2600, systems);
  }
  const bursts = world.events.filter(e => e.e === "damage" && e.source === me.id && e.spell === 60043);
  assert.ok(bursts.length >= 2, "Lava Bursts landed");
  assert.ok(bursts.every(e => e.e === "damage" && e.crit), "every Lava Burst on Flame Shock crits");
  assert.ok(fs.until > before, "Flame Shock's end moved by the 4-piece");
});

test("Lightning Overload copies some Lightning Bolts at half their damage (SHA l.1405–1460)", () => {
  const { world, systems, me, press } = shaman();
  for (let i = 0; i < 40; i++) { press(49238); run(world, 2600, systems); }
  const bolts = world.events.filter(e => e.e === "damage" && e.source === me.id && e.spell === 49238);
  const copies = world.events.filter(e => e.e === "damage" && e.source === me.id && e.spell === 45284);
  assert.ok(bolts.length >= 20, `bolts: ${bolts.length}`);
  assert.ok(copies.length > 0 && copies.length < bolts.length, `overloads: ${copies.length} of ${bolts.length}`);
});

test("On Rising Gods the overload is 49240 with its own points, and overloads again; an extended Flame Shock ticks to its end (uwu-logs, December 2026)", () => {
  const { world, systems, me, press } = shaman("rising-gods");
  for (let i = 0; i < 80; i++) { press(49238); run(world, 2600, systems); }
  const damage = world.events.filter(e => e.e === "damage" && e.source === me.id), of = (spell: number) => damage.filter(e => e.e === "damage" && e.spell === spell);
  const bolts = of(49238), copies = of(49240);
  assert.equal(of(45284).length, 0, "AzerothCore's copy is not cast");
  assert.ok(copies.length / bolts.length > 0.3 && copies.length / bolts.length < 0.75, `overloads: ${copies.length} of ${bolts.length}`);
  // A chain of two or more: after one bolt, two copies land before the next one.
  const order = damage.filter(e => e.e === "damage" && (e.spell === 49238 || e.spell === 49240)).map(e => e.e === "damage" ? e.spell : 0).join(" ");
  assert.match(order, /49240 49240/, "an overload overloads again");
  press(49233); run(world, 1600, systems);
  const start = world.time;
  for (let i = 0; i < 3; i++) {
    const cd = casterState(me)!.cooldowns[60043] ?? 0;
    if (cd > world.time) run(world, cd - world.time + 50, systems);
    press(60043); run(world, 2600, systems);
  }
  const held = world.units[0]!.auras.find(a => a.spell === 49233 && a.source === me.id)!, until = held.until, every = held.periodic!.every;
  run(world, until - world.time + 100, systems);
  const ticks = world.events.filter(e => e.e === "damage" && e.source === me.id && e.spell === 49233 && e.tick && e.t > start).map(e => e.t);
  assert.ok(until - ticks.at(-1)! <= every + 100, `the last tick ${until - ticks.at(-1)!} ms before the end`);
  for (let i = 1; i < ticks.length; i++) assert.ok(ticks[i]! - ticks[i - 1]! <= every + 100, "no pause between the ticks");
});

function restoShaman() {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Wellenruf", cls: "shaman", role: "healer" }, { name: "Valdris", cls: "deathknight", role: "tank" }, { name: "Almaamanar", cls: "mage", role: "ranged" }, { name: "Stellena", cls: "warlock", role: "ranged" }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0]);
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot!, controlledClass: "shaman" });
  const me = world.units.find(u => u.ai.controlled)!;
  const bar = barOf("shaman:healer");
  const byName = (name: string) => world.units.find(u => u.name === name)!;
  // Everyone at the shaman's side, inside every jump (the bots walk to their spots: called just before a cast lands).
  const gather = () => { for (const u of world.units) if (u.kind === "player" && u !== me) u.pos = { x: me.pos.x + 2, y: me.pos.y + (u.id % 3) }; };
  const press = (spell: number, target: number) => {
    me.target = target;
    assert.deepEqual(applyInputs(world, me, bar, [{ kind: "action", n: bar.spells.indexOf(spell) + 1 }], []), []);
  };
  return { world, systems, me, press, byName, gather };
}

test("Chain Heal jumps by the largest health deficit (S l.2258–2272) and eats her Riptide on its first target for × 1.25 (SHA spell_sha_chain_heal)", () => {
  const { world, systems, me, press, byName, gather } = restoShaman();
  const tank = byName("Valdris"), mage = byName("Almaamanar"), lock = byName("Stellena");
  run(world, 11000, systems);
  gather();
  press(61301, tank.id); run(world, 1600, systems);
  assert.ok(tank.auras.some(a => a.spell === 61301 && a.source === me.id), "Riptide on the tank");
  const from = world.events.length;
  press(55459, tank.id); run(world, 1500, systems);
  gather();
  tank.hp = tank.maxHp - 20000; mage.hp = mage.maxHp - 3000; lock.hp = lock.maxHp - 9000;
  run(world, 1500, systems);
  const heals = world.events.slice(from).filter(e => e.e === "heal" && e.source === me.id && e.spell === 55459);
  assert.deepEqual(heals.map(e => e.e === "heal" ? e.unit : -1), [tank.id, lock.id, mage.id], "the tank, then the larger deficit");
  assert.ok(!tank.auras.some(a => a.spell === 61301 && a.source === me.id), "Riptide consumed");
});
