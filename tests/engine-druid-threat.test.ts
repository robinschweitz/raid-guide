import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { threatOf } from "../src/engine/spells/damage.ts";
import { addThreat } from "../src/engine/combat.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";

const f = Math.fround;
const HEALING_TOUCH = 48378;

test("a heal's threat is split over the two creatures that threaten Valdris: each 0.5 × gain / 2 with Subtlety, + SpellLevel 79 / 2 forwarded", () => {
  const lab = druidLab(castOnce(HEALING_TOUCH, () => lab.tank), { enable: true });
  const { world, druid, tank, dummy, systems } = lab;
  const second = dummyModule.spawn(world, { x: 13, y: 2 }, Math.PI);
  second.ai["engaged"] = true;
  addThreat(second, tank, 500, { ignoreModifiers: true });
  run(world, 4000, systems);
  const heal = casterState(druid)!.heals.find((h) => h.spell === HEALING_TOUCH)!;
  assert.ok(heal && heal.gain > 0, "Healing Touch heals");
  const spell = spellInfo(HEALING_TOUCH);
  assert.equal(spell.cast.spellLevel, 79);
  // HandleThreatSpells first (S l.5803–5832): SpellLevel 79, one unique target, forwarded with the modifiers over the two creatures.
  const level = threatOf(druid, spell, f(79 / 2));
  const gain = threatOf(druid, spell, f(f(heal.gain * 0.5) / 2));
  for (const c of [dummy, second]) assert.ok(Math.abs((c.threat[druid.id] ?? 0) - f(level + gain)) < 0.01, `${c.threat[druid.id]} vs ${f(level + gain)}`);
  // Subtlety 17120 effect 0: SPELLMOD_THREAT −30 % on the druid's heals.
  assert.equal(threatOf(druid, spell, 100), f(70));
});

test("a controlled creature takes no share; it gets 0 and the druid on its list (TM l.779–797)", () => {
  const lab = druidLab(castOnce(HEALING_TOUCH, () => lab.tank), { enable: true });
  const { world, druid, tank, dummy, systems } = lab;
  const sheep = dummyModule.spawn(world, { x: 13, y: 2 }, Math.PI);
  addThreat(sheep, tank, 500, { ignoreModifiers: true });
  sheep.auras.push({ spell: 12826, until: 60_000, source: tank.id }); // a modelled Polymorph (mods.ts MODELLED_CONTROL)
  run(world, 4000, systems);
  assert.equal(sheep.threat[druid.id], 0);
  assert.ok((dummy.threat[druid.id] ?? 0) > 0);
});
