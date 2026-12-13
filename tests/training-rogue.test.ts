import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { POWER, spellInfo } from "../src/engine/spells/data.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { comboPointsOf } from "../src/engine/spells/combo.ts";

function rogue() {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Schatten", cls: "rogue", role: "melee" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "melee", controlledClass: "rogue" });
  const me = world.units.find(u => u.ai.controlled)!;
  me.target = 0;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + 2, y: dummy.pos.y };
  me.facing = Math.PI;
  const bar = barOf("rogue:melee");
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  /** Sinister Strike until the dummy carries `points` combo points. */
  const build = (points: number) => {
    for (let i = 0; i < 20 && comboPointsOf(me, dummy) < points; i++) { me.power = 100; press(48638); run(world, 1100, systems); }
    assert.ok(comboPointsOf(me, dummy) >= points, `${points} combo points built`);
  };
  return { world, systems, me, dummy, bar, press, build };
}

test("a Combat Rogue has 100 energy and regenerates 10 a second, ×1.25 with Vitality's MOD_POWER_REGEN_PERCENT (Player::Regenerate)", () => {
  const { world, systems, me } = rogue();
  assert.equal(casterState(me)!.powerType, POWER.ENERGY);
  assert.equal(me.power, 100);
  assert.equal(me.maxPower, 100);
  assert.ok(me.sheet!.auras.includes(61329), "Vitality 61329 learned");
  // Out of the fight's reach, no swing, no Combat Potency: only the regeneration.
  me.target = null as unknown as number;
  me.pos = { x: me.pos.x + 60, y: me.pos.y };
  run(world, 100, systems);
  me.power = 0;
  run(world, 2000, systems);
  assert.equal(me.power, 25);
});

test("Sinister Strike costs 40 (Improved Sinister Strike) on a hit with a combo point, at most a quarter on a miss (TakePower S l.5519–5563)", () => {
  const { world, systems, me, dummy, press } = rogue();
  assert.equal(powerCostOf(me, spellInfo(48638)), 40);
  let hits = 0, misses = 0;
  for (let i = 0; i < 20 && (hits < 2 || misses < 1); i++) {
    const before = world.events.length, points = comboPointsOf(me, dummy);
    me.power = 100;
    press(48638);
    run(world, 50, systems);
    const fresh = world.events.slice(before);
    const hit = fresh.some(e => e.e === "damage" && e.source === me.id && e.spell === 48638);
    const miss = fresh.some(e => e.e === "miss" && e.source === me.id && e.spell === 48638);
    // The cost is taken at the cast, before any swing or Combat Potency of that ms: the first energy update after the press.
    const update = fresh.find(e => e.e === "powerUpdate" && e.unit === me.id);
    if (hit) {
      hits++;
      assert.ok(update && update.e === "powerUpdate" && update.value === 60, "40 taken on a hit");
      assert.equal(comboPointsOf(me, dummy), Math.min(points + 1, 5) , "a combo point on the dummy");
    } else if (miss) {
      misses++;
      assert.ok(!update || (update.e === "powerUpdate" && update.value >= 90), "at most 10 taken on a miss");
      assert.equal(comboPointsOf(me, dummy), points, "no combo point on a miss");
    }
    run(world, 1050, systems);
  }
  assert.ok(hits >= 2 && misses >= 1, `hits ${hits}, misses ${misses}`);
});

test("a finishing move without combo points is refused, and Eviscerate spends them (Ruthlessness may give one back)", () => {
  const { world, systems, me, dummy, press, build } = rogue();
  press(48668);
  run(world, 100, systems);
  assert.ok(world.events.some(e => e.e === "castFailed" && e.unit === me.id && e.spell === 48668 && e.reason === "combo"), "refused without points");
  build(3);
  me.power = 100;
  press(48668);
  run(world, 1100, systems);
  const evis = world.events.find(e => (e.e === "damage" || e.e === "miss") && e.source === me.id && e.spell === 48668);
  assert.ok(evis, "Eviscerate cast");
  if (evis.e === "damage") assert.ok(comboPointsOf(me, dummy) <= 1, "the points spent");
});

test("Rupture lasts 6 s + 10 s × points / 5 (CalcSpellDuration), + 4 s from the Glyph of Rupture", () => {
  const { world, systems, me, dummy, press, build } = rogue();
  assert.ok(me.sheet!.auras.includes(56801), "Glyph of Rupture 56801");
  build(2);
  const points = comboPointsOf(me, dummy);
  me.power = 100;
  press(48672);
  run(world, 100, systems);
  const rupture = dummy.auras.find(a => a.spell === 48672);
  assert.ok(rupture, "Rupture on the dummy");
  assert.equal(rupture.max, 6000 + Math.trunc(10000 * points / 5) + 4000);
  assert.ok(rupture.periodic?.amount && rupture.periodic.amount > 0, "a tick amount");
});
