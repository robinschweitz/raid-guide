import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { POWER } from "../src/engine/spells/data.ts";

function ret() {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Lichtbringer", cls: "paladin", role: "melee" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "melee", controlledClass: "paladin" });
  const me = world.units.find(u => u.ai.controlled)!;
  me.target = 0;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + 2, y: dummy.pos.y };
  me.facing = Math.PI;
  const bar = barOf("paladin:melee");
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  return { world, systems, me, dummy, press };
}

test("a Retribution Paladin's judgement needs a seal; with Seal of Vengeance it hits and Judgements of the Wise gives 25 % of the base mana and Replenishment", () => {
  const { world, systems, me, press } = ret();
  assert.equal(casterState(me)!.powerType, POWER.MANA);
  press(20271);
  run(world, 100, systems);
  assert.ok(world.events.some(e => e.e === "castFailed" && e.unit === me.id && e.spell === 20271 && e.reason === "aura"), "refused without a seal");
  run(world, 1500, systems);
  press(31801);
  run(world, 1600, systems);
  press(20271);
  run(world, 1600, systems);
  assert.ok(world.events.some(e => e.e === "damage" && e.source === me.id && e.spell === 31804), "Judgement of Vengeance's damage 31804");
  const mana = world.events.find(e => e.e === "power" && e.unit === me.id && e.spell === 31930);
  assert.ok(mana && mana.e === "power", "Judgements of the Wise's mana");
  // EffectEnergize's case (SE l.2024–2028): int32(CalculatePct(GetCreateMana(), 25)).
  assert.equal(mana.amount, Math.trunc(Math.fround(Math.fround(me.sheet!.baseMana * 25) / 100)));
  assert.ok(me.auras.some(a => a.spell === 57669), "Replenishment on the paladin");
  const tick = world.events.find(e => e.e === "power" && e.unit === me.id && e.spell === 57669);
  assert.ok(tick && tick.e === "power" && tick.amount === Math.trunc(Math.fround(me.maxPower! * Math.fround(0.002))), "Replenishment's 0.2 % of the maximum mana");
});

test("Divine Storm hits the dummy and heals the raid in reach for 25 % of its damage, shared (spell_pal_divine_storm, _dummy)", () => {
  const { world, systems, me, press } = ret();
  press(53385);
  run(world, 1600, systems);
  const hit = world.events.find(e => e.e === "damage" && e.source === me.id && e.spell === 53385);
  assert.ok(hit && hit.e === "damage" && hit.amount > 0, "Divine Storm's damage");
  const heal = world.events.find(e => e.e === "heal" && e.source === me.id && e.spell === 54172);
  assert.ok(heal && heal.e === "heal", "the heal 54172");
  // One raid member in reach (the paladin alone): the whole 25 %.
  assert.equal(heal.amount + (heal.overheal ?? 0), Math.trunc((hit.amount * 25) / 100));
});

test("Avenging Wrath brings Sanctified Wrath 57318 with the talent's amount, and takes it away with it", () => {
  const { world, systems, me, press } = ret();
  press(31884);
  run(world, 100, systems);
  const wrath = me.auras.find(a => a.spell === 31884);
  assert.ok(wrath, "Avenging Wrath");
  assert.ok(me.auras.some(a => a.spell === 57318), "Sanctified Wrath 57318");
  run(world, 21000, systems);
  assert.ok(!me.auras.some(a => a.spell === 31884), "Avenging Wrath ran out");
  assert.ok(!me.auras.some(a => a.spell === 57318), "Sanctified Wrath went with it");
});

test("Crusader Strike hits, and its Righteous Vengeance DoT follows a crit", () => {
  const { world, systems, me, press } = ret();
  for (let i = 0; i < 8; i++) { me.power = me.maxPower!; press(35395); run(world, 1600, systems); press(53385); run(world, 1600, systems); }
  assert.ok(world.events.some(e => e.e === "damage" && e.source === me.id && e.spell === 35395), "Crusader Strike's damage");
  const crit = world.events.some(e => e.e === "damage" && e.source === me.id && e.crit && (e.spell === 35395 || e.spell === 53385));
  if (crit) assert.ok(world.events.some(e => e.e === "aura" && e.spell === 61840 && e.on), "Righteous Vengeance 61840 after a crit");
});
