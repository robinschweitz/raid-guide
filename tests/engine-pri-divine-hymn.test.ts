// S7a2 Task 6: Divine Hymn 64843: four ticks of 64844 at 2 s (hasted), each healing the 3 raid members with the lowest health percent
// within 40 yd (spell_pri_divine_hymn PRI l.239–261) and giving them +10 % healing taken for 8 s.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, run } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { HUMAN, byPriest, heldOf, priestLab } from "./priest-helpers.ts";

const HYMN = 64843, HYMN_TICK = 64844;

function hymnLab() {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  const s = sheetOf({ cls: "warrior", role: "melee", race: HUMAN, icc: false, enhancements: false });
  const fourth = addUnit(l.world, { kind: "player", name: "Kord", cls: "warrior", role: "melee", pos: { x: 2, y: 2 }, facing: 0, maxHp: s.maxHealth, sheet: s, group: 0 });
  l.priest.hp = Math.trunc(l.priest.maxHp * 0.9);
  l.tank.hp = Math.trunc(l.tank.maxHp * 0.3);
  l.model.hp = Math.trunc(l.model.maxHp * 0.5);
  fourth.hp = Math.trunc(fourth.maxHp * 0.6);
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: HYMN, target: l.priest.id }])));
  return { ...l, fourth };
}

// No SPELL_ATTR5_EXTRA_INITIAL_PERIOD on 64843 (SharedDefines.h l.564; AttributesEx5 is 0x2000 only), so the first tick is one amplitude
// (2000 ms, less with haste) after the channel's start: 2100 ms covers exactly one tick.
test("four ticks; each heals the three lowest by health percent (Valdris, Teresa, Kord), not her at 90 %", () => {
  const l = hymnLab();
  const from = l.world.events.length;
  run(l.world, 2100, l.systems);
  const first = eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === HYMN_TICK);
  assert.deepEqual(first.map((e) => e.unit).sort(), [l.tank.id, l.model.id, l.fourth.id].sort());
  run(l.world, 8000, l.systems);
  assert.equal(eventsOf(l.world.events.slice(from), "spell").filter((e) => e.spell === HYMN_TICK).length, 4);
});

test("the healed hold 64844's +10 % healing taken from her for 8 s", () => {
  const l = hymnLab();
  run(l.world, 2100, l.systems);
  for (const u of [l.tank, l.model, l.fourth]) {
    const held = heldOf(u, HYMN_TICK, l.priest);
    assert.ok(held, u.name);
    assert.equal(held.until! - held.since!, 8000, u.name);
  }
  assert.equal(heldOf(l.priest, HYMN_TICK), undefined);
});

test("three or fewer in range: all of them, no sort", () => {
  const l = hymnLab();
  l.fourth.pos = { x: 60, y: 0 };
  l.priest.pos = { x: 0, y: 0 };
  const from = l.world.events.length;
  run(l.world, 2100, l.systems);
  assert.equal(eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === HYMN_TICK).length, 3, "her, Valdris, Teresa");
});

test("by health percent, not by health missing: Valdris at 72 % misses more than her at 70 %, and she is healed, not he", () => {
  const l = hymnLab();
  l.priest.hp = Math.trunc(l.priest.maxHp * 0.7);
  l.tank.hp = Math.trunc(l.tank.maxHp * 0.72);
  l.model.hp = Math.trunc(l.model.maxHp * 0.4);
  l.fourth.hp = Math.trunc(l.fourth.maxHp * 0.5);
  // The case only tells the two orders apart while his missing health is the larger.
  assert.ok(l.tank.maxHp - l.tank.hp > l.priest.maxHp - l.priest.hp, "Valdris misses more health than she does");
  const from = l.world.events.length;
  run(l.world, 2100, l.systems);
  const first = eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === HYMN_TICK);
  assert.deepEqual(first.map((e) => e.unit).sort(), [l.priest.id, l.model.id, l.fourth.id].sort());
});
