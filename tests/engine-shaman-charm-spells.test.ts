// The shamans' charm-table spells (17 Dec 2026): Thunderstorm 59159 (the Elemental's instant1) and Ghost Wolf 2645 (every shaman's fast
// run), cast through the runner by a shaman on the training dummy's scenario.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { planCast } from "../src/engine/spells/castable.ts";
import { pace } from "../src/engine/movement.ts";
import { removeForms } from "../src/engine/charmAi.ts";
import { eventsOf } from "../src/engine/stream.ts";

const THUNDERSTORM = 59159, GLYPH_OF_THUNDERSTORM = 62132, GHOST_WOLF = 2645, GHOST_WOLF_BOOST = 67116, LIGHTNING_BOLT = 49238, FORM_GHOSTWOLF = 16;

function shaman(role: "ranged" | "melee") {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Wolkenruf", cls: "shaman", role }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: role, controlledClass: "shaman" });
  const me = world.units.find((u) => u.ai.controlled)!;
  const dummy = world.units[0]!;
  const state = casterState(me)!;
  state.cooldowns = {}; state.gcd = {};
  return { world, systems, me, dummy, state };
}

test("Thunderstorm with its glyph: damage to the dummy within 10 yd, 10 % mana to the caster (8 + the glyph's 2, SE l.2087–2121), no knockback (SHA l.1253–1268)", () => {
  const { world, systems, me, dummy } = shaman("ranged");
  assert.ok(me.sheet!.auras.includes(GLYPH_OF_THUNDERSTORM), "the Elemental premade holds the Glyph of Thunderstorm");
  // The dummy within the radius (10 yd, from the caster: TARGET_SRC_CASTER 22 and TARGET_UNIT_SRC_AREA_ENEMY 15).
  me.pos = { x: dummy.pos.x + 5, y: dummy.pos.y };
  if (dummy.z !== undefined) me.z = dummy.z;
  me.power = Math.trunc(me.maxPower! / 2);
  const before = me.power, posBefore = { ...dummy.pos };
  const from = world.events.length;
  requestCast(me, { spell: THUNDERSTORM, target: me.id }, world.time);
  run(world, 500, systems);
  const events = world.events.slice(from);
  assert.ok(eventsOf(events, "spell").some((e) => e.unit === me.id && e.spell === THUNDERSTORM), "cast");
  const hits = eventsOf(events, "damage").filter((e) => e.source === me.id && e.unit === dummy.id && e.spell === THUNDERSTORM);
  assert.equal(hits.length, 1, "one hit on the dummy");
  assert.ok(hits[0]!.amount > 0);
  const gains = eventsOf(events, "power").filter((e) => e.unit === me.id && e.spell === THUNDERSTORM);
  assert.equal(gains.length, 1, "the caster's ENERGIZE_PCT, once");
  assert.equal(gains[0]!.amount, Math.trunc((me.maxPower! * 10) / 100));
  assert.ok(me.power! >= before + gains[0]!.amount - 1000, "the gain reached the caster's mana");
  assert.ok(!eventsOf(events, "power").some((e) => e.unit === dummy.id && e.spell === THUNDERSTORM), "the dummy gains no mana");
  assert.deepEqual(dummy.pos, posBefore, "no knockback");
});

test("Ghost Wolf held: a 2 s cast, then form 16 on the sheet, 40 % speed and its boost 67116; Lightning Bolt refused (SPELL_FAILED_NOT_SHAPESHIFT, SI l.1468–1520)", () => {
  const { world, systems, me, state } = shaman("melee");
  assert.equal(me.sheet!.form, 0);
  assert.equal(planCast(world, me, { spell: LIGHTNING_BOLT, target: 0 }, world.time) === "shapeshift", false, "Lightning Bolt castable before");
  const base = pace(me);
  requestCast(me, { spell: GHOST_WOLF, target: me.id }, world.time);
  run(world, 100, systems);
  assert.equal(state.casting?.spell, GHOST_WOLF, "a cast with its time");
  run(world, 2100, systems);
  assert.ok(me.auras.some((a) => a.spell === GHOST_WOLF && a.source === me.id), "the aura held");
  assert.equal(me.sheet!.form, FORM_GHOSTWOLF, "SetShapeshiftForm (SAE l.2157) through the held sheet");
  assert.ok(me.sheet!.auras.includes(GHOST_WOLF_BOOST), "HandleShapeshiftBoosts' 67116 (SAE l.1433–1435)");
  assert.equal(pace(me), Math.max(base * 1.4, 1), "MOD_INCREASE_SPEED 40");
  state.gcd = {};
  const detail: { result?: string } = {};
  assert.equal(planCast(world, me, { spell: LIGHTNING_BOLT, target: 0 }, world.time, detail), "shapeshift");
  assert.equal(planCast(world, me, { spell: GHOST_WOLF, target: me.id }, world.time), "shapeshift", "Ghost Wolf's own SPELL_ATTR0_NOT_SHAPESHIFTED");
  // The charm's removal (U l.14486–14488) takes the held form and its boost.
  removeForms(world, me, world.time);
  assert.ok(!me.auras.some((a) => a.spell === GHOST_WOLF));
  assert.equal(me.sheet!.form, 0);
  assert.ok(!me.sheet!.auras.includes(GHOST_WOLF_BOOST));
  assert.notEqual(planCast(world, me, { spell: LIGHTNING_BOLT, target: 0 }, world.time), "shapeshift");
});

test("Ghost Wolf's minimum speed (67116, MOD_MINIMUM_SPEED 100: U l.11097–11103) floors a slow at the base speed", () => {
  const { world, systems, me } = shaman("melee");
  requestCast(me, { spell: GHOST_WOLF, target: me.id }, world.time);
  run(world, 2300, systems);
  assert.equal(me.sheet!.form, FORM_GHOSTWOLF);
  // A model aura's slow of 50 % (an aura entry's `speed`): 1.4 × 0.5 = 0.7, floored at 1.0.
  me.auras.push({ spell: 0, source: me.id, until: world.time + 10_000, speed: -50 } as (typeof me.auras)[number]);
  assert.equal(pace(me), 1);
});
