import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { castSpeedOf } from "../src/engine/spells/damage.ts";
import { healingDone, healingTaken } from "../src/engine/spells/heal.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";

const TRANQUILITY = 48447, TICK = 48445;

test("Tranquility: 4 ticks, every 2 s of the channel (hasted: SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC), on the caster's party within 30 yd only (S l.9425–9430)", () => {
  const lab = druidLab(castOnce(TRANQUILITY, () => lab.druid), { enable: true });
  const { world, druid, tank, mage, systems } = lab;
  druid.group = 1; tank.group = 1; mage.group = 2;
  run(world, 9000, systems);
  const heals = casterState(druid)!.heals.filter((h) => h.spell === TICK);
  const every = Math.trunc(Math.fround(2000 * castSpeedOf(druid)));
  // The channel starts at its first spell update, 1 ms after the decision (runner.ts: SPELL_STATE_PREPARING, S l.3628, l.3817).
  assert.deepEqual([...new Set(heals.map((h) => h.at))], [1, 2, 3, 4].map((n) => 1 + n * every));
  assert.ok(heals.some((h) => h.target === tank.id));
  assert.ok(heals.some((h) => h.target === druid.id), "the caster is in its own party");
  assert.ok(!heals.some((h) => h.target === mage.id), "another group");
  // Each heal: 3035, done (coefficient 0.538) and taken, by the druid (the triggered cast's caster: NeedsToBeTriggeredByCaster, SI l.1111–1121).
  const first = heals.find((h) => h.target === tank.id)!;
  const heal = healingTaken(druid, tank, spellInfo(TICK), healingDone(druid, tank, spellInfo(TICK), 0, 3035));
  assert.equal(first.heal, first.crit ? heal + Math.trunc(heal / 2) : heal);
});

test("Tranquility's area aura (effect 0, APPLY_AREA_AURA_PARTY of a DUMMY) is on the party while the channel lasts, and goes with it", () => {
  const lab = druidLab(castOnce(TRANQUILITY, () => lab.druid), { enable: true });
  const { world, druid, tank, mage, systems } = lab;
  druid.group = 1; tank.group = 1; mage.group = 2;
  run(world, 1000, systems);
  assert.ok(druid.auras.some((a) => a.spell === TRANQUILITY && a.area === undefined), "the caster holds the aura");
  assert.ok(tank.auras.some((a) => a.spell === TRANQUILITY && a.area === druid.id), "the party's application");
  assert.ok(!mage.auras.some((a) => a.spell === TRANQUILITY));
  run(world, 8000, systems);
  assert.ok(!world.units.some((u) => u.auras.some((a) => a.spell === TRANQUILITY)));
  // The Tree of Life aura's applications stay (another owned area).
  assert.ok(tank.auras.some((a) => a.spell === 34123 && a.area === druid.id));
});

test("moving ends Tranquility: no tick after the move (ChannelInterruptFlags AURA_INTERRUPT_FLAG_MOVE), its area aura goes", () => {
  const lab = druidLab(castOnce(TRANQUILITY, () => lab.druid), { enable: true });
  const { world, druid, tank, systems } = lab;
  druid.group = 1; tank.group = 1; lab.mage.group = 2;
  run(world, 2500, systems);
  druid.move = { kind: "point", to: { x: 5, y: 0 }, speed: 7, id: 1 };
  run(world, 6000, systems);
  const every = Math.trunc(Math.fround(2000 * castSpeedOf(druid)));
  assert.equal(new Set(casterState(druid)!.heals.filter((h) => h.spell === TICK).map((h) => h.at)).size, Math.floor((2450 - 1) / every));
  assert.ok(!tank.auras.some((a) => a.spell === TRANQUILITY));
});
