// S7a2 Task 7: Hymn of Hope 64901 [Fable, 6 Dec 2026, Q4]: four ticks of 64904 (SIC l.1215–1226): 3 % of maximum mana and +20 % maximum
// mana for 8 s (SAE l.4554–4580) to the 3 raid members with mana and the lowest mana percent (PRI l.338–368); models hold no mana [I].
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, run } from "../src/engine/world.ts";
import { enableCaster, spellRunner } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, heldOf, priestLab, priestSheet } from "./priest-helpers.ts";

const HYMN = 64901, HYMN_TICK = 64904;
const f = Math.fround;

test("on her alone (the only runner with mana in the lab): +3 % mana a tick, four ticks; her maximum mana × 1.2 while held", () => {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  l.priest.power = Math.trunc(l.priest.maxPower! / 2);
  const max = l.priest.maxPower!;
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: HYMN, target: l.priest.id }])));
  const from = l.world.events.length;
  run(l.world, 2100, l.systems);
  assert.ok(heldOf(l.priest, HYMN_TICK, l.priest));
  const raised = l.priest.maxPower!;
  assert.equal(raised, Math.trunc(max * 1.2), "the sheet's maximum mana with TOTAL_PCT × 1.2 (UpdateMaxPower)");
  run(l.world, 8000, l.systems);
  const gains = eventsOf(l.world.events.slice(from), "power").filter((e) => e.spell === HYMN_TICK && e.unit === l.priest.id);
  assert.equal(gains.length, 4);
  // Effect 1's aura applies before effect 2's energize (HIT_TARGET in effect order, DoSpellHitOnUnit S l.3105–3112), so even the first
  // tick's 3 % is of the raised maximum (EffectEnergizePct SE l.2119: CalculatePct(GetMaxPower, 3)).
  for (const g of gains) assert.equal(g.amount, Math.trunc(f(f(raised * 3) / 100)));
  assert.equal(heldOf(l.tank, HYMN_TICK), undefined, "Valdris runs on runic power (PowerCheck)");
  assert.equal(heldOf(l.model, HYMN_TICK), undefined, "Teresa, a model, holds no mana [I]");
});

test("after 8 s her maximum mana is back; her mana is cut to it if above", () => {
  const l = priestLab(() => null, { enable: true });
  const max = l.priest.maxPower!;
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: HYMN, target: l.priest.id }])));
  run(l.world, 9000, l.systems);
  assert.ok(heldOf(l.priest, HYMN_TICK, l.priest), "held 8 s from the last tick");
  l.priest.power = l.priest.maxPower!;
  assert.ok(l.priest.power > max);
  run(l.world, 11_000, l.systems);
  assert.equal(heldOf(l.priest, HYMN_TICK), undefined);
  assert.equal(l.priest.maxPower, max);
  assert.equal(l.priest.power, max, "cut to the lower maximum (SetMaxPower U l.12183–12184)");
});

test("more than 3 with mana: the 3 lowest by mana percent (PowerPctOrderPred), in effect 1's and effect 2's selections alike", () => {
  const l = priestLab(() => null, { enable: true });
  const others = [0.2, 0.9, 0.4].map((p, k) => {
    const sheet = priestSheet([]);
    const u = addUnit(l.world, { kind: "player", name: `Kleriker${k}`, cls: "priest", role: "healer", pos: { x: 3 + k, y: -3 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 1 });
    enableCaster(u, 0, l.world);
    u.power = Math.trunc(u.maxPower! * p);
    return u;
  });
  l.priest.power = Math.trunc(l.priest.maxPower! * 0.6);
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: HYMN, target: l.priest.id }])));
  const from = l.world.events.length;
  run(l.world, 2100, l.systems);
  const lowest = [others[0]!, others[2]!, l.priest];
  for (const u of lowest) assert.ok(heldOf(u, HYMN_TICK, l.priest), u.name);
  assert.equal(heldOf(others[1]!, HYMN_TICK), undefined, "90 % is the highest");
  const gains = eventsOf(l.world.events.slice(from), "power").filter((e) => e.spell === HYMN_TICK);
  assert.deepEqual(gains.map((e) => e.unit).sort(), lowest.map((u) => u.id).sort());
});
