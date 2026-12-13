import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf, ATTACK_BUTTON } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";

function enhancement() {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Sturmfaust", cls: "shaman", role: "melee" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "melee", controlledClass: "shaman" });
  const me = world.units.find(u => u.ai.controlled)!;
  me.target = 0;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + 2, y: dummy.pos.y };
  me.facing = Math.PI;
  const bar = barOf("shaman:melee");
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  return { world, systems, me, dummy, press };
}

test("the Enhancement Shaman holds Windfury on the main hand and Flametongue on the off hand, and both proc on their hand's swings", () => {
  const { world, systems, me, dummy, press } = enhancement();
  assert.deepEqual(me.sheet?.imbueSlots, { 33757: 16, 58792: 17 });
  press(ATTACK_BUTTON);
  run(world, 60_000, systems);
  const of = (spell: number) => world.events.filter(e => e.e === "damage" && e.source === me.id && e.unit === dummy.id && e.spell === spell).length;
  assert.ok(of(25504) >= 2, `Windfury Attack (main hand) ${of(25504)}`);
  assert.equal(of(25504) % 2, 0, "Windfury's two strikes a proc (SHA l.2163–2164)");
  assert.equal(of(33750), 0, "no off-hand Windfury: the off hand holds Flametongue");
  assert.ok(of(10444) >= 5, `Flametongue Attack from the off hand ${of(10444)}`);
});

test("Windfury's 3 s cooldown (spell_proc 33757): no two procs within 3 s", () => {
  const { world, systems, me, dummy, press } = enhancement();
  press(ATTACK_BUTTON);
  run(world, 90_000, systems);
  const times = world.events.filter(e => e.e === "damage" && e.source === me.id && e.unit === dummy.id && e.spell === 25504).map(e => e.t);
  const procs = times.filter((_t, i) => i % 2 === 0);
  for (let i = 1; i < procs.length; i++) assert.ok(procs[i]! - procs[i - 1]! >= 3000, `procs at ${procs[i - 1]} and ${procs[i]}`);
});

test("Stormstrike strikes with both hands and puts its nature debuff on the dummy; Lava Lash hits", () => {
  const { world, systems, me, dummy, press } = enhancement();
  press(17364);
  run(world, 1600, systems);
  assert.ok(world.events.some(e => e.e === "damage" && e.source === me.id && e.spell === 32175), "the main-hand strike 32175");
  assert.ok(world.events.some(e => e.e === "damage" && e.source === me.id && e.spell === 32176), "the off-hand strike 32176");
  assert.ok(dummy.auras.some(a => a.spell === 17364 && a.source === me.id), "Stormstrike's debuff");
  for (let i = 0; i < 4 && !world.events.some(e => e.e === "damage" && e.source === me.id && e.spell === 60103); i++) { press(60103); run(world, 6100, systems); }
  assert.ok(world.events.some(e => e.e === "damage" && e.source === me.id && e.spell === 60103), "Lava Lash");
});

test("Maelstrom Weapon stacks from melee hits up to 5", () => {
  const { world, systems, me, press } = enhancement();
  press(ATTACK_BUTTON);
  run(world, 40_000, systems);
  const mw = me.auras.find(a => a.spell === 53817);
  assert.ok(mw, "Maelstrom Weapon held");
  assert.ok((mw!.stacks ?? 1) >= 1 && (mw!.stacks ?? 1) <= 5, `stacks ${mw!.stacks}`);
});
