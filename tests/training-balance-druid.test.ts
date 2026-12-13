import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { assignedSlots } from "../src/engine/director.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { scriptState } from "../src/engine/spells/scripts/common.ts";

function balance() {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Mondlicht", cls: "druid", role: "ranged" }, { name: "Valdris", cls: "deathknight", role: "tank" }, { name: "Almaamanar", cls: "mage", role: "ranged" }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0]);
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot!, controlledClass: "druid" });
  const me = world.units.find(u => u.ai.controlled)!;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + 20, y: dummy.pos.y };
  me.facing = Math.PI;
  const bar = barOf("druid:ranged");
  const press = (spell: number, target: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    me.target = target;
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  return { world, systems, me, dummy, press };
}

test("the Balance Druid starts in Moonkin Form and Starfire hits the dummy", () => {
  const { world, systems, me, dummy, press } = balance();
  assert.ok(me.sheet?.auraEffects.some(e => e.spell === 24858 && e.aura === 36 && e.misc === 31), "Moonkin Form held (FORM_MOONKIN 31)");
  press(48465, dummy.id);
  run(world, 4000, systems);
  assert.ok(world.events.some(e => (e.e === "damage" || e.e === "miss") && e.source === me.id && e.unit === dummy.id && e.spell === 48465), "Starfire landed");
});

test("Starfall's stars hit the dummy and its splash leaves the star's own target out (spell_dru_starfall_dummy, _aoe)", () => {
  const { world, systems, me, dummy, press } = balance();
  press(53201, me.id);
  run(world, 10_500, systems);
  const stars = world.events.filter(e => e.e === "damage" && e.source === me.id && e.unit === dummy.id && e.spell === 53195);
  assert.ok(stars.length >= 5, `stars on the dummy (${stars.length})`);
  const splashOnDummy = world.events.filter(e => e.e === "damage" && e.source === me.id && e.unit === dummy.id && e.spell === 53190);
  assert.equal(splashOnDummy.length, 0, "the splash spares the star's target");
});

test("Eclipse procs Solar after Starfire and sets its own 30 s cooldown (spell_dru_eclipse)", () => {
  const { world, systems, me, dummy, press } = balance();
  for (let i = 0; i < 12 && !me.auras.some(a => a.spell === 48517); i++) {
    press(48465, dummy.id);
    run(world, 3200, systems);
  }
  const solar = me.auras.some(a => a.spell === 48517);
  assert.ok(solar, "Eclipse (Solar) after Starfire crits");
  const until = scriptState(me)["eclipse:solar"];
  assert.ok(until !== undefined && until > world.time && until <= world.time + 30_000, "the solar side's cooldown");
});

test("the Glyph of Starfire extends Moonfire by 3 s per Starfire, up to 9 s", () => {
  const { world, systems, me, dummy, press } = balance();
  press(48463, dummy.id);
  run(world, 1600, systems);
  const moonfire = dummy.auras.find(a => a.spell === 48463 && a.source === me.id)!;
  assert.ok(moonfire, "Moonfire on the dummy");
  const max0 = moonfire.max!;
  let hits = 0;
  for (let i = 0; i < 4; i++) {
    const before = world.events.length;
    press(48465, dummy.id);
    run(world, 3200, systems);
    if (world.events.slice(before).some(e => e.e === "damage" && e.source === me.id && e.spell === 48465)) hits++;
  }
  const extended = moonfire.max! - max0;
  assert.equal(extended, Math.min(hits, 3) * 3000, `extended by ${extended} after ${hits} Starfire hits`);
});
